// =====================================================================
// F16.31 — PROGETTAZIONE: ELABORATI E CONSEGNE (sql/340).
// Una commessa può essere di progettazione (antincendio: tavole, relazione
// tecnica). Titolare e segreteria la segnano dalla scheda della commessa
// (data dell'incarico, ingegnere che firma, esclusioni: SCIA, CPI,
// asseverazioni). Gli elaborati hanno le revisioni: R0 consegnata →
// osservazioni del cliente → R1 → ... → approvata, con le date.
// Dove si vede:
//   - scheda della commessa (pg-commessa-detail, riquadro #cmd-progettazione)
//     per titolare e segreteria;
//   - cruscotto dell'ingegnere (sezione #ing-progettazioni) e finestra
//     m-progettazione: l'ingegnere non apre le commesse, vede solo le
//     progettazioni (RPC elenco_progettazioni e dati_progettazione).
// I file vanno nella cartella documenti della commessa, sottocartella
// "elaborati" (bucket commesse-documenti), solo da qui.
// Il giro controllo → firma → consegna dei documenti finali è F21.5: qui
// niente firma digitale. Senza sql/340 (RPC progettazione_attiva assente)
// nessun riquadro e nessun errore.
// =====================================================================

const RUOLI_PROGETTAZIONE = ['titolare', 'segreteria', 'ingegnere'];
const ESCLUSIONI_PROGETTAZIONE_PREDEFINITE =
  'Sono esclusi dall\'incarico, salvo accordo scritto: presentazione della SCIA antincendio ai Vigili del Fuoco, ' +
  'richiesta e rinnovo del CPI, asseverazioni, certificazioni e dichiarazioni (CERT.REI, DICH.PROD, DICH.IMP), ' +
  'diritti e oneri dei Vigili del Fuoco.';
const MODI_CONSEGNA_ELABORATO = [
  { id: 'pec', nome: 'PEC' },
  { id: 'email', nome: 'Email' },
  { id: 'a_mano', nome: 'A mano' },
  { id: 'portale', nome: 'Portale o piattaforma del cliente' },
  { id: 'altro', nome: 'Altro' }
];
const STATI_ELABORATO = {
  da_consegnare: { nome: 'Da consegnare', classe: 'bgray' },
  consegnato:    { nome: 'Consegnato, in attesa del cliente', classe: 'bblue' },
  osservazioni:  { nome: 'Osservazioni del cliente', classe: 'bwarn' },
  approvato:     { nome: 'Approvato dal cliente', classe: 'bok' }
};

let progettazioneDisponibile = null;
let commesseProgettazioneIds = new Set();
// riquadro aperto: { commessaId, box: 'cmd-progettazione' | 'mpr-corpo', dati }
let progettazioneAperta = null;
// form della finestra m-elaborato: { azione, commessaId, elaboratoId }
let formElaborato = null;

// ── Disponibilità di sql/340 ────────────────────────────────────────
async function verificaProgettazioneDisponibile() {
  if (progettazioneDisponibile !== null) return progettazioneDisponibile;
  const { data, error } = await db.rpc('progettazione_attiva');
  if (!error) {
    progettazioneDisponibile = data === true;
  } else if (error.code === 'PGRST202' || error.code === '42883' || /progettazione_attiva/i.test(error.message || '')) {
    progettazioneDisponibile = false;
  } else {
    return false;
  }
  return progettazioneDisponibile;
}

function ruoloProgettazione() {
  return RUOLI_PROGETTAZIONE.includes(ROLE);
}

function commessaProgettazioneAperta(c) {
  return !!c && c.stato !== 'chiusa' && c.stato !== 'annullata';
}

function puoScrivereProgettazione(c) {
  return ruoloProgettazione() && (ROLE === 'titolare' || commessaProgettazioneAperta(c));
}

function puoImpostareProgettazione(c) {
  return ['titolare', 'segreteria'].includes(ROLE) && (ROLE === 'titolare' || commessaProgettazioneAperta(c));
}

function nomeRevisione(n) {
  return 'R' + (Number(n) || 0);
}

function badgeStatoElaborato(stato) {
  const s = STATI_ELABORATO[stato] || { nome: stato || '—', classe: 'bgray' };
  return `<span class="bx ${s.classe}">${esc(s.nome)}</span>`;
}

function nomeModoConsegna(modo) {
  const m = MODI_CONSEGNA_ELABORATO.find(function(x) { return x.id === modo; });
  return m ? m.nome : (modo || '');
}

// ── Elenco delle commesse: segno «📐 Progettazione» (js/26) ──────────
async function caricaCommesseProgettazione() {
  commesseProgettazioneIds = new Set();
  if (!ruoloProgettazione() || !(await verificaProgettazioneDisponibile())) return;
  const { data, error } = await db.rpc('elenco_progettazioni');
  if (error) { console.warn('Elenco delle progettazioni:', error.message); return; }
  (data || []).forEach(function(p) { commesseProgettazioneIds.add(p.id); });
}

function htmlSegnoProgettazione(commessaId) {
  return commesseProgettazioneIds.has(commessaId)
    ? '<div style="font-size:11px;color:var(--p);margin-top:2px">📐 Progettazione</div>'
    : '';
}

// ── Scheda della commessa (titolare e segreteria) ───────────────────
async function caricaProgettazioneCommessa(commessa) {
  const box = ge('cmd-progettazione');
  if (!box) return;
  box.innerHTML = '';
  if (!commessa || !['titolare', 'segreteria'].includes(ROLE)) return;
  if (!(await verificaProgettazioneDisponibile())) return;

  const dati = await leggiDatiProgettazione(commessa.id);
  if (!dati) return;
  if (commessaApertaId && commessaApertaId !== commessa.id) return; // aperta un'altra commessa
  progettazioneAperta = { commessaId: commessa.id, box: 'cmd-progettazione', dati: dati };
  box.innerHTML = htmlPannelloProgettazione(dati);
}

async function leggiDatiProgettazione(commessaId) {
  const { data, error } = await db.rpc('dati_progettazione', { p_commessa_id: commessaId });
  if (error) {
    toast('Progettazione non letta: ' + (error.message || 'errore'), 'err');
    return null;
  }
  return data;
}

function htmlPannelloProgettazione(dati) {
  const c = dati.commessa || {};
  if (c.tipo !== 'progettazione') {
    if (!puoImpostareProgettazione(c)) return '';
    return `
      <div class="card" style="padding:10px 14px">
        <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;flex-wrap:wrap;font-size:13px;color:var(--m)">
          <span>📐 È un incarico di <b>progettazione</b> (tavole, relazione tecnica) e non di lavori?</span>
          <button class="btn sm" onclick="apriDatiProgettazione('${esc(c.id)}')">📐 Segna come progettazione</button>
        </div>
      </div>
    `;
  }

  const elaborati = dati.elaborati || [];
  const ultime = elaborati.filter(function(e) { return e.ultima; });
  const approvati = ultime.filter(function(e) { return e.stato === 'approvato'; });
  const tuttiApprovati = ultime.length > 0 && approvati.length === ultime.length;
  const ultimaApprovazione = approvati.map(function(e) { return e.approvato_il; }).sort().pop();
  const scrive = puoScrivereProgettazione(c);

  const codici = [];
  elaborati.forEach(function(e) { if (!codici.includes(e.codice)) codici.push(e.codice); });

  return `
    <div class="card">
      <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px">
        <div style="font-size:14px;font-weight:700">📐 Progettazione · elaborati e consegne</div>
        ${puoImpostareProgettazione(c) ? `<button class="btn sm" onclick="apriDatiProgettazione('${esc(c.id)}')">✏️ Dati dell'incarico</button>` : ''}
      </div>
      <div class="g2" style="margin-bottom:10px">
        ${ir('Incarico del', c.incarico_il ? fd(c.incarico_il) : '')}
        ${ir('Ingegnere che firma', c.ingegnere_nome || '')}
      </div>
      ${!c.incarico_il ? '<div class="al2 w">Manca la data dell\'incarico: le date di consegna degli elaborati si contano da lì. La scrivono titolare o segreteria (<b>✏️ Dati dell\'incarico</b>).</div>' : ''}
      ${c.progettazione_esclusioni ? `<div style="font-size:12px;color:var(--m);background:var(--bg);border-radius:var(--rs);padding:8px;margin-bottom:10px"><b>Escluso dall'incarico:</b> ${esc(c.progettazione_esclusioni)}</div>` : ''}
      ${tuttiApprovati
        ? `<div class="al2 ok">✅ Progettazione approvata dal cliente: ${approvati.length === 1 ? 'l\'elaborato è approvato' : 'tutti i ' + approvati.length + ' elaborati sono approvati'}${ultimaApprovazione ? ' (ultimo il ' + esc(fd(ultimaApprovazione)) + ')' : ''}.</div>`
        : ''}
      ${codici.length
        ? codici.map(function(codice) {
            return htmlGruppoElaborato(c, elaborati.filter(function(e) { return e.codice === codice; }), scrive);
          }).join('')
        : '<div style="font-size:13px;color:var(--m);padding:6px 0">Nessun elaborato. Inizia dalla <b>R0</b> di ogni tavola o relazione.</div>'}
      ${scrive ? `<div style="margin-top:10px"><button class="btn p sm" onclick="apriFormElaborato('nuovo', '${esc(c.id)}')">➕ Nuovo elaborato (R0)</button></div>` : ''}
      ${!scrive && ruoloProgettazione() && !commessaProgettazioneAperta(c)
        ? '<div class="al2 i" style="margin-top:8px">Commessa ' + esc(c.stato || '') + ': gli elaborati li cambia solo il titolare.</div>'
        : ''}
    </div>
  `;
}

// un codice (es. TAV-01): revisioni dalla più recente
function htmlGruppoElaborato(c, revisioni, scrive) {
  const ordinate = revisioni.slice().sort(function(a, b) { return b.revisione - a.revisione; });
  const ultima = ordinate[0];
  return `
    <div style="padding:8px 0;border-top:1px solid var(--bo)">
      <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;flex-wrap:wrap">
        <div style="font-weight:700;font-size:13px">${esc(ultima.codice)} · ${esc(ultima.titolo)}</div>
        <div>${esc(nomeRevisione(ultima.revisione))} ${badgeStatoElaborato(ultima.stato)}</div>
      </div>
      ${ordinate.map(function(e) { return htmlRevisioneElaborato(c, e, scrive && e.ultima); }).join('')}
    </div>
  `;
}

function htmlRevisioneElaborato(c, e, azioni) {
  const righe = [];
  if (e.consegnato_il) {
    righe.push('📤 Consegnato il <b>' + esc(fd(e.consegnato_il)) + '</b>' +
      (e.consegna_modo ? ' · ' + esc(nomeModoConsegna(e.consegna_modo)) : '') +
      (e.consegnato_a ? ' a ' + esc(e.consegnato_a) : '') +
      (e.consegna_registrata_da_nome ? ' <span style="color:var(--m)">(registrata da ' + esc(e.consegna_registrata_da_nome) + ')</span>' : ''));
  }
  if (e.osservazioni_il) {
    righe.push('💬 Osservazioni del cliente del <b>' + esc(fd(e.osservazioni_il)) + '</b>: ' + esc(e.osservazioni || ''));
  }
  if (e.approvato_il) {
    righe.push('✅ Approvato il <b>' + esc(fd(e.approvato_il)) + '</b>' + (e.approvato_da ? ' da ' + esc(e.approvato_da) : ''));
  }
  if (e.nota) righe.push('<span style="color:var(--m)">Nota: ' + esc(e.nota) + '</span>');

  const bottoni = [];
  if (e.storage_path) {
    bottoni.push(`<button class="btn sm" data-path="${esc(e.storage_path)}" onclick="scaricaDocumentoCommessa(this.dataset.path)">⬇️ Apri</button>`);
  }
  if (azioni) {
    if (e.stato === 'da_consegnare') {
      bottoni.push(`<button class="btn sm" onclick="apriFormElaborato('allega', '${esc(c.id)}', '${esc(e.id)}')">📎 ${e.storage_path ? 'Cambia file' : 'Allega file'}</button>`);
      bottoni.push(`<button class="btn sm p" onclick="apriFormElaborato('consegna', '${esc(c.id)}', '${esc(e.id)}')">📤 Registra consegna</button>`);
      bottoni.push(`<button class="btn sm" style="color:var(--r)" title="Togli l'elaborato (non ancora consegnato)" onclick="togliElaborato('${esc(e.id)}')">🗑️</button>`);
    } else if (e.stato === 'consegnato') {
      bottoni.push(`<button class="btn sm" onclick="apriFormElaborato('osservazioni', '${esc(c.id)}', '${esc(e.id)}')">💬 Osservazioni del cliente</button>`);
      bottoni.push(`<button class="btn sm p" onclick="apriFormElaborato('approvazione', '${esc(c.id)}', '${esc(e.id)}')">✅ Approvato dal cliente</button>`);
      bottoni.push(`<button class="btn sm" onclick="apriFormElaborato('revisione', '${esc(c.id)}', '${esc(e.id)}')">📝 Nuova revisione ${esc(nomeRevisione(e.revisione + 1))}</button>`);
    } else if (e.stato === 'osservazioni') {
      bottoni.push(`<button class="btn sm p" onclick="apriFormElaborato('revisione', '${esc(c.id)}', '${esc(e.id)}')">📝 Nuova revisione ${esc(nomeRevisione(e.revisione + 1))}</button>`);
    }
  }

  return `
    <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;flex-wrap:wrap;padding:6px 0 0 14px${e.ultima ? '' : ';opacity:.75'}">
      <div style="min-width:0;flex:1;font-size:12px">
        <div style="font-size:13px"><b>${esc(nomeRevisione(e.revisione))}</b>${e.ultima ? '' : ' ' + badgeStatoElaborato(e.stato)}
          ${e.nome_file ? ' · ' + esc(e.nome_file) : ' · <span style="color:var(--a)">senza file</span>'}</div>
        ${righe.map(function(r) { return '<div style="margin-top:2px">' + r + '</div>'; }).join('')}
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">${bottoni.join('')}</div>
    </div>
  `;
}

// ── Dati dell'incarico (titolare e segreteria) ──────────────────────
function apriDatiProgettazione(commessaId) {
  const dati = progettazioneAperta && progettazioneAperta.commessaId === commessaId ? progettazioneAperta.dati : null;
  const c = (dati && dati.commessa) || {};
  const giaProgettazione = c.tipo === 'progettazione';
  const conElaborati = !!(dati && (dati.elaborati || []).length);
  const ingegneri = (dati && dati.ingegneri) || [];

  formElaborato = { azione: 'incarico', commessaId: commessaId };
  ge('mel-titolo').textContent = '📐 ' + (giaProgettazione ? 'Dati dell\'incarico di progettazione' : 'Segna come progettazione');
  ge('mel-corpo').innerHTML = `
    <div style="font-size:13px;color:var(--m);margin-bottom:8px">${esc([c.codice, c.cliente].filter(Boolean).join(' · '))}</div>
    <div class="fr">
      <div class="f">
        <label>Data dell'incarico</label>
        <input type="date" id="mel-incarico" max="${esc(dataLocaleISO())}" value="${esc(c.incarico_il || '')}">
      </div>
      <div class="f">
        <label>Ingegnere che firma</label>
        <select id="mel-ingegnere">
          <option value="">— da scegliere —</option>
          ${ingegneri.map(function(u) {
            return `<option value="${esc(u.id)}"${u.id === c.ingegnere_id ? ' selected' : ''}>${esc(u.nome || 'Ingegnere')}</option>`;
          }).join('')}
        </select>
      </div>
    </div>
    <div class="f">
      <label>Escluso dall'incarico</label>
      <textarea id="mel-esclusioni" style="min-height:80px" maxlength="2000">${esc(giaProgettazione ? (c.progettazione_esclusioni || '') : ESCLUSIONI_PROGETTAZIONE_PREDEFINITE)}</textarea>
    </div>
    ${giaProgettazione && !conElaborati && puoImpostareProgettazione(c)
      ? `<div style="font-size:12px;margin-top:4px">Segnata per sbaglio? <button class="btn sm" onclick="salvaFormElaborato(false)">↩️ Torna commessa di lavori</button></div>`
      : ''}
  `;
  ge('mel-salva').textContent = giaProgettazione ? '💾 Salva' : '📐 Segna come progettazione';
  openM('m-elaborato');
}

// ── Finestra dei passi degli elaborati ──────────────────────────────
function elaboratoAperto(elaboratoId) {
  const dati = progettazioneAperta && progettazioneAperta.dati;
  return ((dati && dati.elaborati) || []).find(function(e) { return e.id === elaboratoId; }) || null;
}

function htmlCampoFileElaborato(etichetta) {
  return `
    <div class="f">
      <label>${esc(etichetta)}</label>
      <input type="file" id="mel-file">
      <div style="font-size:11px;color:var(--m);margin-top:2px">PDF, DWG o altro, massimo 50 MB. Va nella cartella documenti della commessa (Elaborati di progettazione).</div>
    </div>
  `;
}

function apriFormElaborato(azione, commessaId, elaboratoId) {
  const e = elaboratoId ? elaboratoAperto(elaboratoId) : null;
  if (elaboratoId && !e) { toast('Elaborato non trovato: ricarica la pagina', 'err'); return; }
  formElaborato = { azione: azione, commessaId: commessaId, elaboratoId: elaboratoId || null };
  const oggi = dataLocaleISO();
  const nome = e ? e.codice + ' ' + nomeRevisione(e.revisione) + ' · ' + e.titolo : '';
  let titolo = '';
  let corpo = '';
  let bottone = '💾 Salva';

  if (azione === 'nuovo') {
    titolo = '➕ Nuovo elaborato (R0)';
    corpo = `
      <div class="fr">
        <div class="f" style="max-width:160px">
          <label>Codice *</label>
          <input type="text" id="mel-codice" maxlength="30" placeholder="es. TAV-01">
        </div>
        <div class="f">
          <label>Titolo *</label>
          <input type="text" id="mel-titolo-elaborato" maxlength="200" placeholder="es. Pianta piano terra con compartimentazioni e vie d'esodo">
        </div>
      </div>
      ${htmlCampoFileElaborato('File della R0 (si può allegare anche dopo)')}
      <div class="f"><label>Nota (facoltativa)</label><input type="text" id="mel-nota" maxlength="1000"></div>
    `;
    bottone = '➕ Crea la R0';
  } else if (azione === 'revisione') {
    titolo = '📝 Nuova revisione ' + e.codice + ' ' + nomeRevisione(e.revisione + 1);
    corpo = `
      <div style="font-size:13px;margin-bottom:8px">Dalla ${esc(nomeRevisione(e.revisione))}${e.osservazioni ? ', con le osservazioni del cliente: <i>' + esc(e.osservazioni) + '</i>' : ''}</div>
      <div class="f"><label>Titolo</label><input type="text" id="mel-titolo-elaborato" maxlength="200" value="${esc(e.titolo)}"></div>
      ${htmlCampoFileElaborato('File della ' + nomeRevisione(e.revisione + 1) + ' (si può allegare anche dopo)')}
      <div class="f"><label>Cosa cambia (facoltativo)</label><input type="text" id="mel-nota" maxlength="1000" placeholder="es. spostata la porta REI 120 del compartimento C2"></div>
    `;
    bottone = '📝 Crea la ' + nomeRevisione(e.revisione + 1);
  } else if (azione === 'allega') {
    titolo = '📎 File di ' + e.codice + ' ' + nomeRevisione(e.revisione);
    corpo = `
      <div style="font-size:13px;margin-bottom:8px">${esc(nome)}${e.nome_file ? '<br><span style="color:var(--m)">Il file di adesso (' + esc(e.nome_file) + ') viene sostituito.</span>' : ''}</div>
      ${htmlCampoFileElaborato('File *')}
    `;
    bottone = '⬆️ Carica';
  } else if (azione === 'consegna') {
    titolo = '📤 Consegna di ' + e.codice + ' ' + nomeRevisione(e.revisione);
    corpo = `
      <div style="font-size:13px;margin-bottom:8px">${esc(nome)}</div>
      ${!e.storage_path ? '<div class="al2 w">Questo elaborato non ha il file: puoi registrare la consegna lo stesso, ma è meglio allegare quello consegnato (<b>📎 Allega file</b>).</div>' : ''}
      <div class="fr">
        <div class="f"><label>Data della consegna *</label><input type="date" id="mel-data" max="${esc(oggi)}" value="${esc(oggi)}"></div>
        <div class="f">
          <label>Come *</label>
          <select id="mel-modo">
            <option value="">— scegli —</option>
            ${MODI_CONSEGNA_ELABORATO.map(function(m) { return `<option value="${esc(m.id)}">${esc(m.nome)}</option>`; }).join('')}
          </select>
        </div>
      </div>
      <div class="f"><label>A chi (facoltativo)</label><input type="text" id="mel-chi" maxlength="200" placeholder="es. Ufficio tecnico del cliente, ing. Rossi"></div>
      <div class="f"><label>Nota (facoltativa)</label><input type="text" id="mel-nota" maxlength="1000"></div>
    `;
    bottone = '📤 Registra consegna';
  } else if (azione === 'osservazioni') {
    titolo = '💬 Osservazioni del cliente su ' + e.codice + ' ' + nomeRevisione(e.revisione);
    corpo = `
      <div style="font-size:13px;margin-bottom:8px">${esc(nome)} · consegnato il ${esc(fd(e.consegnato_il))}</div>
      <div class="f"><label>Data delle osservazioni *</label><input type="date" id="mel-data" min="${esc(e.consegnato_il || '')}" max="${esc(oggi)}" value="${esc(oggi)}"></div>
      <div class="f"><label>Cosa chiede il cliente *</label><textarea id="mel-testo" style="min-height:90px" maxlength="4000" placeholder="es. spostare la porta REI 120 del compartimento C2, aggiungere un estintore al piano interrato"></textarea></div>
      <div style="font-size:12px;color:var(--m)">Dopo: <b>📝 Nuova revisione</b> con le correzioni.</div>
    `;
    bottone = '💬 Registra osservazioni';
  } else if (azione === 'approvazione') {
    titolo = '✅ Approvazione di ' + e.codice + ' ' + nomeRevisione(e.revisione);
    corpo = `
      <div style="font-size:13px;margin-bottom:8px">${esc(nome)} · consegnato il ${esc(fd(e.consegnato_il))}</div>
      <div class="fr">
        <div class="f"><label>Data dell'approvazione *</label><input type="date" id="mel-data" min="${esc(e.consegnato_il || '')}" max="${esc(oggi)}" value="${esc(oggi)}"></div>
        <div class="f"><label>Chi approva per il cliente (facoltativo)</label><input type="text" id="mel-chi" maxlength="200" placeholder="es. ing. Bianchi, RSPP"></div>
      </div>
      <div class="f"><label>Nota (facoltativa)</label><input type="text" id="mel-nota" maxlength="1000" placeholder="es. approvazione per email del 12/03"></div>
    `;
    bottone = '✅ Registra approvazione';
  } else {
    return;
  }

  ge('mel-titolo').textContent = titolo;
  ge('mel-corpo').innerHTML = corpo;
  ge('mel-salva').textContent = bottone;
  openM('m-elaborato');
}

// carica il file scelto nella cartella elaborati; restituisce { path, nome } o null
async function caricaFileElaborato(commessaId) {
  const input = ge('mel-file');
  const file = input && input.files && input.files[0];
  if (!file) return null;
  const limite = typeof LIMITE_FILE_COMMESSA !== 'undefined' ? LIMITE_FILE_COMMESSA : 50 * 1024 * 1024;
  if (file.size > limite) throw new Error(file.name + ': oltre 50 MB');
  const path = commessaId + '/elaborati/' + Date.now() + '_' + nomeFileSicuroCommessa(file.name);
  const { error } = await db.storage.from('commesse-documenti')
    .upload(path, file, { upsert: false, contentType: file.type || 'application/octet-stream' });
  if (error) throw new Error('file non caricato: ' + error.message);
  return { path: path, nome: file.name };
}

async function togliFileElaborato(path) {
  if (!path) return;
  const { error } = await db.storage.from('commesse-documenti').remove([path]);
  if (error) console.warn('File dell\'elaborato non cancellato:', error.message);
}

// p_progettazione: solo per «Torna commessa di lavori» (false)
async function salvaFormElaborato(progettazione) {
  const f = formElaborato;
  if (!f) return;
  const bottone = ge('mel-salva');
  const testoBottone = bottone ? bottone.textContent : '';
  const blocca = function(si) { if (bottone) { bottone.disabled = si; bottone.textContent = si ? '⏳ Salvataggio...' : testoBottone; } };
  let file = null;

  try {
    if (f.azione === 'incarico') {
      const torna = progettazione === false;
      if (torna && !confirm('La commessa torna di lavori (non di progettazione). Continuare?')) return;
      blocca(true);
      const { error } = await db.rpc('imposta_progettazione_commessa', {
        p_commessa_id: f.commessaId,
        p_progettazione: !torna,
        p_incarico_il: torna ? null : (v('mel-incarico') || null),
        p_ingegnere_id: torna ? null : (v('mel-ingegnere') || null),
        p_esclusioni: torna ? null : ((v('mel-esclusioni') || '').trim() || null)
      });
      if (error) throw new Error(error.message);
      toast(torna ? 'La commessa è di nuovo di lavori' : 'Dati della progettazione salvati', 'ok');
    } else if (f.azione === 'nuovo' || f.azione === 'revisione') {
      const codice = f.azione === 'nuovo' ? (v('mel-codice') || '').trim() : null;
      const titolo = (v('mel-titolo-elaborato') || '').trim();
      if (f.azione === 'nuovo' && (!codice || titolo.length < 2)) { toast('Scrivi codice e titolo dell\'elaborato', 'err'); return; }
      blocca(true);
      file = await caricaFileElaborato(f.commessaId);
      const { error } = await db.rpc('crea_elaborato', {
        p_commessa_id: f.commessaId,
        p_codice: codice,
        p_titolo: titolo || null,
        p_precedente_id: f.azione === 'revisione' ? f.elaboratoId : null,
        p_storage_path: file ? file.path : null,
        p_nome_file: file ? file.nome : null,
        p_nota: (v('mel-nota') || '').trim() || null
      });
      if (error) { await togliFileElaborato(file && file.path); throw new Error(error.message); }
      toast(f.azione === 'nuovo' ? 'Elaborato creato (R0)' : 'Nuova revisione creata', 'ok');
    } else if (f.azione === 'allega') {
      if (!(ge('mel-file') && ge('mel-file').files && ge('mel-file').files.length)) { toast('Scegli il file', 'err'); return; }
      blocca(true);
      file = await caricaFileElaborato(f.commessaId);
      const { data: vecchio, error } = await db.rpc('allega_file_elaborato', {
        p_elaborato_id: f.elaboratoId, p_storage_path: file.path, p_nome_file: file.nome
      });
      if (error) { await togliFileElaborato(file.path); throw new Error(error.message); }
      await togliFileElaborato(vecchio);
      toast('File allegato', 'ok');
    } else {
      const data = v('mel-data');
      if (!data) { toast('Scrivi la data', 'err'); return; }
      if (f.azione === 'consegna' && !v('mel-modo')) { toast('Scegli come è stato consegnato', 'err'); return; }
      if (f.azione === 'osservazioni' && (v('mel-testo') || '').trim().length < 3) { toast('Scrivi le osservazioni del cliente', 'err'); return; }
      const e = elaboratoAperto(f.elaboratoId);
      if (f.azione === 'consegna' && e && !e.storage_path &&
          !confirm('L\'elaborato non ha il file. Registrare lo stesso la consegna?')) return;
      blocca(true);
      const { error } = await db.rpc('registra_passo_elaborato', {
        p_elaborato_id: f.elaboratoId,
        p_passo: f.azione,
        p_data: data,
        p_testo: f.azione === 'osservazioni' ? (v('mel-testo') || '').trim() : ((v('mel-nota') || '').trim() || null),
        p_chi: (v('mel-chi') || '').trim() || null,
        p_modo: f.azione === 'consegna' ? v('mel-modo') : null
      });
      if (error) throw new Error(error.message);
      toast({ consegna: 'Consegna registrata', osservazioni: 'Osservazioni registrate', approvazione: 'Approvazione registrata' }[f.azione] || 'Salvato', 'ok');
    }
  } catch (err) {
    blocca(false);
    toast('Non salvato: ' + (err.message || 'errore'), 'err');
    return;
  }

  blocca(false);
  closeM('m-elaborato');
  formElaborato = null;
  await ricaricaProgettazioneAperta();
}

async function togliElaborato(elaboratoId) {
  const e = elaboratoAperto(elaboratoId);
  if (!e) return;
  if (!confirm('Togliere ' + e.codice + ' ' + nomeRevisione(e.revisione) + ' (non ancora consegnato)' +
      (e.nome_file ? ' e il suo file' : '') + '?')) return;
  const { data: path, error } = await db.rpc('elimina_elaborato', { p_elaborato_id: elaboratoId });
  if (error) { toast('Elaborato non tolto: ' + (error.message || 'errore'), 'err'); return; }
  await togliFileElaborato(path);
  toast('Elaborato tolto', 'ok');
  await ricaricaProgettazioneAperta();
}

async function ricaricaProgettazioneAperta() {
  const aperta = progettazioneAperta;
  if (!aperta) return;
  if (aperta.box === 'cmd-progettazione') {
    // anche la cartella documenti (elaborati) e il segno nell'elenco
    if (commessaApertaId === aperta.commessaId && typeof caricaSchedaCommessa === 'function') await caricaSchedaCommessa(aperta.commessaId);
    return;
  }
  await apriProgettazione(aperta.commessaId);
  if (ROLE === 'ingegnere') await caricaProgettazioniIngegnere();
}

// ── Cruscotto dell'ingegnere ─────────────────────────────────────────
async function caricaProgettazioniIngegnere() {
  const box = ge('ing-progettazioni');
  if (!box) return;
  if (ROLE !== 'ingegnere' || !(await verificaProgettazioneDisponibile())) { box.innerHTML = ''; return; }
  const { data, error } = await db.rpc('elenco_progettazioni');
  if (error) { box.innerHTML = ''; console.warn('Progettazioni:', error.message); return; }
  const aperte = (data || []).filter(function(p) { return p.stato !== 'chiusa'; });
  if (!aperte.length) { box.innerHTML = ''; return; }
  // prima le sue e quelle con qualcosa da fare
  aperte.sort(function(a, b) {
    return (b.mia - a.mia) || ((b.da_consegnare + b.osservazioni) - (a.da_consegnare + a.osservazioni));
  });
  const righe = aperte.map(function(p) {
    const conti = [];
    if (p.da_consegnare) conti.push(p.da_consegnare + ' da consegnare');
    if (p.osservazioni) conti.push(p.osservazioni + ' con osservazioni');
    if (p.consegnati) conti.push(p.consegnati + ' in attesa del cliente');
    if (p.approvati) conti.push(p.approvati + ' approvat' + (p.approvati === 1 ? 'o' : 'i'));
    const tutto = p.totale > 0 && p.approvati === p.totale;
    return `
      <div class="rap-sopr-card" style="margin:0 0 8px">
        <div class="body">
          <div class="cli">📐 ${esc(p.codice)} · ${esc(p.cliente || '')}${p.mia ? ' ⭐' : ''}</div>
          <div class="meta">${esc(p.titolo || '')}${p.incarico_il ? ' · incarico del ' + esc(fd(p.incarico_il)) : ''}</div>
          <div class="meta">${tutto ? '✅ Approvata dal cliente' : (p.totale ? esc(conti.join(' · ')) : 'Nessun elaborato: inizia dalla R0')}</div>
        </div>
        <button class="btn sm p" onclick="apriProgettazione('${esc(p.id)}')">Apri</button>
      </div>
    `;
  });
  box.innerHTML = `
    <div class="rap-section">📐 Progettazioni</div>
    <div class="rap-list-card">${typeof listaCorta === 'function' ? listaCorta(righe, 5) : righe.join('')}</div>
  `;
}

// finestra con il riquadro della progettazione (ingegnere, dal cruscotto)
async function apriProgettazione(commessaId) {
  if (!ruoloProgettazione() || !(await verificaProgettazioneDisponibile())) return;
  const corpo = ge('mpr-corpo');
  if (!corpo) return;
  if (!ge('m-progettazione').classList.contains('on')) {
    corpo.innerHTML = '<div class="load">Caricamento...</div>';
    openM('m-progettazione');
  }
  const dati = await leggiDatiProgettazione(commessaId);
  if (!dati) { closeM('m-progettazione'); return; }
  progettazioneAperta = { commessaId: commessaId, box: 'mpr-corpo', dati: dati };
  const c = dati.commessa || {};
  ge('mpr-titolo').textContent = '📐 ' + [c.codice, c.cliente].filter(Boolean).join(' · ');
  ge('mpr-sottotitolo').textContent = c.titolo || '';
  corpo.innerHTML = htmlPannelloProgettazione(dati);
}
