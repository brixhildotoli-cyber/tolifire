// =====================================================================
// F23.1 — INCASSI: SOLLECITI DA INVIARE E CLIENTE BLOCCATO (con sql/372).
// Caricare dopo js/45 (solleciti), js/98 (promesse), js/166 e js/174
// (accettazione del preventivo) e prima di 19-init.js.
// Decisione D10 di Toli: il gestionale PREPARA l'elenco dei solleciti,
// la segreteria conferma l'invio; NIENTE parte da solo (nessuna mail,
// PEC o SDI inviata dal gestionale). Regola di Erika: nessun blocco
// nuovo, solo avvisi e conferme.
//
// - Pagina Fatture, riquadro «📨 Solleciti da inviare» (fat-solleciti-
//   dovuti-box, creato sopra fat-solleciti-box): righe di
//   solleciti_dovuti() (sollecito 1 a +7 giorni dalla scadenza, sollecito 2
//   a +30, diffida a +60, recupero 15 giorni dopo la diffida: regole
//   sollecito_1/2/3_gg). Le fatture contestate e le rate con un «📅 Paga
//   il…» non ancora passato non ci sono. «✉️ Mail» prepara la mail nel
//   programma di posta (mailto, come js/50: non la manda il gestionale);
//   spunte, «Come l'hai inviato», data, «✅ Conferma invio» = una chiamata
//   registra_sollecito (sql/47) per riga: solo allora la rata è
//   sollecitata. Diffida e recupero: «decide il titolare» (conferma per la
//   segreteria). Cliente con contratto di manutenzione dopo il sollecito
//   2: avviso «lo stop del servizio lo decide il titolare».
//   Lo vedono titolare, segreteria, contabile; confermano quelli di
//   puoSolleciti() (js/45).
// - «Cosa tocca a me»: segreteria «Solleciti da inviare» (urgente se c'è
//   una diffida), titolare «Diffide e recuperi da decidere».
// - Finestra «📞 Registra sollecito» (js/45): fattura contestata = avviso
//   giallo «i solleciti sono fermi» (si può registrare come prima).
// - Accettazione del preventivo (js/18h, finestra m-esito-preventivo):
//   cliente_bloccato(cliente) = rata scaduta da oltre 30 giorni
//   (cliente_bloccato_scaduto_gg): avviso giallo, anticipo proposto al
//   100%; meno del 100% o senza anticipo = conferma (deroga del titolare).
//   accetta_preventivo non cambia.
// Senza sql/372 (solleciti_dovuti_attivo assente) tutto come prima.
// =====================================================================

let sollecitiDovutiAttivi = null;   // null = da verificare (sql/372)
let sollecitiDovutiCorrenti = [];   // righe di solleciti_dovuti() nel riquadro
let clienteBloccatoEsito = null;    // { preventivoId, dati } della finestra m-esito-preventivo

const TIPI_SOLLECITO_DOVUTO = {
  sollecito_1: { badge: 'bwarn', testo: 'Sollecito 1 da inviare', breve: 'sollecito 1' },
  sollecito_2: { badge: 'bwarn', testo: 'Sollecito 2 da inviare', breve: 'sollecito 2' },
  diffida: { badge: 'berr', testo: '⚖️ Diffida: decide il titolare', breve: 'diffida' },
  recupero: { badge: 'berr', testo: '⚖️ Recupero del credito: decide il titolare', breve: 'recupero del credito' }
};

async function verificaSollecitiDovutiDisponibili() {
  if (sollecitiDovutiAttivi !== null) return sollecitiDovutiAttivi;
  const { data, error } = await db.rpc('solleciti_dovuti_attivo');
  if (!error) sollecitiDovutiAttivi = data === true;
  else if (error.code === 'PGRST202' || error.code === '42883' || /solleciti_dovuti_attivo/i.test(error.message || '')) sollecitiDovutiAttivi = false;
  else return false; // errore momentaneo: si riprova la prossima volta
  return sollecitiDovutiAttivi;
}

async function leggiSollecitiDovuti() {
  if (!(await verificaSollecitiDovutiDisponibili())) return null;
  const { data, error } = await db.rpc('solleciti_dovuti');
  if (error) return { errore: error };
  return { righe: data || [] };
}

// ── Pagina Fatture: riquadro «Solleciti da inviare» ─────────────────────
function boxSollecitiDovuti() {
  let box = ge('fat-solleciti-dovuti-box');
  if (box) return box;
  const sotto = ge('fat-solleciti-box');
  if (!sotto || !sotto.parentNode) return null;
  box = document.createElement('div');
  box.id = 'fat-solleciti-dovuti-box';
  box.className = 'card';
  box.style.cssText = 'display:none;margin-bottom:14px';
  sotto.parentNode.insertBefore(box, sotto);
  return box;
}

const loadFatturePrimaSollecitiDovuti = loadFatture;
loadFatture = async function() {
  const r = await loadFatturePrimaSollecitiDovuti.apply(this, arguments);
  try {
    const attivo = document.activeElement && document.activeElement.id === 'fat-fil-search';
    if (!attivo) await caricaSollecitiDovuti();
  } catch (e) { console.warn('Solleciti da inviare:', e); }
  return r;
};

function testoUltimoSollecitoDovuto(x) {
  if (!x.ultimo_livello) return '';
  const esito = x.ultimo_esito === 'risposto' ? 'ha risposto' : (x.ultimo_esito === 'ignorato' ? 'nessuna risposta' : 'in attesa di risposta');
  return 'Ultimo: sollecito n. ' + x.ultimo_livello + ' del ' + fd(x.ultimo_il) + ' · ' + esito;
}

function htmlSollecitoDovuto(x, i, puo) {
  const t = TIPI_SOLLECITO_DOVUTO[x.tipo] || TIPI_SOLLECITO_DOVUTO.sollecito_1;
  const mail = x.email || x.pec;
  const stop = x.contratto_manutenzione && Number(x.solleciti_fatti) >= 2;
  return '<div data-sollecito-dovuto="' + esc(x.scadenza_id) + '" style="display:flex;gap:8px;align-items:flex-start;padding:8px 0;border-top:0.5px solid var(--bo)' + (x.decide_titolare ? ';border-left:3px solid var(--r);padding-left:8px' : '') + '">' +
    (puo ? '<input type="checkbox" class="fat-sd-spunta" data-i="' + i + '" onchange="aggiornaConfermaSollecitiDovuti()" style="width:auto;margin-top:3px" aria-label="Spunta: sollecito inviato">' : '') +
    '<div style="flex:1;min-width:0;overflow-wrap:anywhere">' +
      '<div style="font-size:13px;font-weight:600">' + esc(x.ragione_sociale || '—') + ' <span class="bx ' + t.badge + '">' + esc(t.testo) + '</span></div>' +
      '<div style="font-size:12px;color:var(--m)">Fattura n. <span style="font-family:monospace">' + esc(x.fattura_numero || '') + '</span> · rata ' + esc(x.numero_rata) +
        ' · scadenza ' + esc(fd(x.data_scadenza)) + ' (scaduta da ' + esc(x.giorni_scaduta) + ' gg)</div>' +
      '<div style="font-size:12px">Da incassare <b>' + esc(euroBuono(x.residuo)) + '</b>' + (typeof bsPag === 'function' ? ' ' + bsPag(x.stato_rata) : '') + '</div>' +
      (x.ultimo_livello ? '<div style="font-size:12px;color:var(--m)">' + esc(testoUltimoSollecitoDovuto(x)) + '</div>' : '') +
      (x.promessa_il ? '<div style="font-size:12px;color:var(--r)">📅 Doveva pagare il ' + esc(fd(x.promessa_il)) + ': il pagamento non è arrivato</div>' : '') +
      (stop ? '<div class="al2 w" style="margin-top:6px;font-size:12px">🛑 Cliente con contratto di manutenzione: dopo il sollecito 2 lo <b>stop del servizio</b> lo decide il titolare. Nessun intervento si ferma da solo.</div>' : '') +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">' +
        (puo && mail && x.tipo !== 'recupero' ? '<button class="btn sm" type="button" onclick="apriMailSollecitoDovuto(' + i + ')">✉️ Mail</button>' : '') +
        (canAccessPage('fatture') ? '<button class="btn sm" type="button" data-id="' + esc(x.fattura_id) + '" onclick="apriFatturaDaOvunque(this.dataset.id)">Apri</button>' : '') +
      '</div>' +
    '</div></div>';
}

async function caricaSollecitiDovuti() {
  const box = boxSollecitiDovuti();
  if (!box) return;
  if (typeof puoRiba !== 'function' || !puoRiba() || !(await verificaSollecitiDovutiDisponibili())) { box.style.display = 'none'; return; }
  const r = await leggiSollecitiDovuti();
  if (!r) { box.style.display = 'none'; return; }
  if (r.errore) {
    box.innerHTML = '<div class="al2 e">Solleciti da inviare non leggibili: ' + esc(r.errore.message || 'errore') + '</div>';
    box.style.display = 'block';
    return;
  }
  sollecitiDovutiCorrenti = r.righe;
  const puo = typeof puoSolleciti === 'function' && puoSolleciti();
  const n = r.righe.length;
  const nTit = r.righe.filter(function(x) { return x.decide_titolare; }).length;
  const det = box.querySelector('details');
  const aperto = det ? det.open : n > 0;
  const oggi = dataLocaleISO();
  const mezzoPrima = ge('fat-sd-mezzo') ? ge('fat-sd-mezzo').value : 'email';
  let html = '<details' + (aperto ? ' open' : '') + '><summary style="cursor:pointer;font-size:14px;font-weight:600">📨 Solleciti da inviare' +
      (n ? ' <span class="bx bwarn">' + n + '</span>' : '') + (nTit ? ' <span class="bx berr">' + nTit + ' da decidere col titolare</span>' : '') + '</summary>' +
    '<div style="font-size:12px;color:var(--m);margin:8px 0">Il gestionale prepara l\'elenco, <b>non manda niente da solo</b>. ' +
      'Manda il sollecito (<b>✉️ Mail</b> lo prepara nel tuo programma di posta, oppure telefono, PEC, raccomandata), poi spunta le righe e premi <b>✅ Conferma invio</b>: solo allora la rata risulta sollecitata. ' +
      'Sollecito 1 a 7 giorni dalla scadenza, sollecito 2 a 30, diffida a 60. Le fatture contestate non ci sono.</div>';
  if (!n) {
    html += '<div class="empty" style="padding:10px">✅ Nessun sollecito da inviare oggi</div>';
  } else {
    if (puo) {
      html += '<div style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap;margin-bottom:6px">' +
        '<label style="display:flex;gap:6px;align-items:center;font-size:13px;cursor:pointer;font-weight:400"><input type="checkbox" id="fat-sd-tutti" style="width:auto" onchange="spuntaTuttiSollecitiDovuti(this.checked)"> Tutti</label>' +
        '<div class="f" style="margin:0"><label for="fat-sd-mezzo">Come l\'hai inviato</label><select id="fat-sd-mezzo" style="width:auto">' +
          MEZZI_SOLLECITO.map(function(m) { return '<option value="' + m[0] + '"' + (m[0] === mezzoPrima ? ' selected' : '') + '>' + esc(m[1]) + '</option>'; }).join('') + '</select></div>' +
        '<div class="f" style="margin:0"><label for="fat-sd-data">Inviato il</label><input type="date" id="fat-sd-data" value="' + oggi + '" max="' + oggi + '" style="width:auto"></div>' +
        '<button class="btn sm p" type="button" id="fat-sd-conferma" disabled onclick="confermaSollecitiDovuti()">✅ Conferma invio</button></div>';
    } else {
      html += '<div style="font-size:12px;color:var(--m);margin-bottom:6px">L\'invio lo conferma la segreteria (o il titolare).</div>';
    }
    html += listaCorta(r.righe.map(function(x, i) { return htmlSollecitoDovuto(x, i, puo); }), 5);
  }
  html += '</details>';
  box.innerHTML = html;
  box.style.display = 'block';
  aggiornaConfermaSollecitiDovuti();
}

function righeSpuntateSollecitiDovuti() {
  return Array.from(document.querySelectorAll('#fat-solleciti-dovuti-box .fat-sd-spunta:checked'))
    .map(function(c) { return sollecitiDovutiCorrenti[Number(c.dataset.i)]; }).filter(Boolean);
}

function spuntaTuttiSollecitiDovuti(acceso) {
  document.querySelectorAll('#fat-solleciti-dovuti-box .fat-sd-spunta').forEach(function(c) { c.checked = !!acceso; });
  aggiornaConfermaSollecitiDovuti();
}

function aggiornaConfermaSollecitiDovuti() {
  const b = ge('fat-sd-conferma');
  if (!b) return;
  const n = righeSpuntateSollecitiDovuti().length;
  b.disabled = !n;
  b.textContent = n ? '✅ Conferma invio (' + n + ')' : '✅ Conferma invio';
}

function destinatarioSollecitoDovuto(x, mezzo) {
  if (mezzo === 'email') return x.email || x.pec || null;
  if (mezzo === 'pec') return x.pec || x.email || null;
  if (mezzo === 'telefono') return [x.referente, x.telefono].filter(Boolean).join(' ') || null;
  return x.referente || null;
}

async function confermaSollecitiDovuti() {
  if (typeof puoSolleciti !== 'function' || !puoSolleciti()) { toast('L\'invio lo conferma la segreteria o il titolare', 'err'); return; }
  const righe = righeSpuntateSollecitiDovuti();
  if (!righe.length) { toast('Spunta i solleciti che hai inviato', 'err'); return; }
  const mezzo = v('fat-sd-mezzo');
  const data = v('fat-sd-data');
  const oggi = dataLocaleISO();
  if (!data) { toast('Indica la data dell\'invio', 'err'); return; }
  if (data > oggi) { toast('La data non può essere nel futuro', 'err'); return; }
  const etichetta = (MEZZI_SOLLECITO.find(function(m) { return m[0] === mezzo; }) || [mezzo, mezzo])[1];
  const titolare = righe.filter(function(x) { return x.decide_titolare; });
  if (titolare.length && ROLE !== 'titolare' &&
      !confirm('Diffida e recupero del credito li decide il titolare (' + titolare.length + (titolare.length === 1 ? ' riga' : ' righe') + ').\n\nIl titolare ha deciso di mandarli?')) return;
  if (!confirm('Confermi ' + righe.length + (righe.length === 1 ? ' sollecito inviato' : ' solleciti inviati') + ' il ' + fd(data) + ' (' + etichetta + ')?\nLe rate risulteranno sollecitate.')) return;
  const b = ge('fat-sd-conferma');
  if (b) b.disabled = true;
  let fatti = 0;
  const errori = [];
  for (const x of righe) {
    const t = TIPI_SOLLECITO_DOVUTO[x.tipo] || TIPI_SOLLECITO_DOVUTO.sollecito_1;
    const { error } = await db.rpc('registra_sollecito', {
      p_scadenza_id: x.scadenza_id, p_data: data, p_mezzo: mezzo,
      p_destinatario: destinatarioSollecitoDovuto(x, mezzo),
      p_note: 'Dall\'elenco dei solleciti da inviare: ' + t.breve + ' (scaduta da ' + x.giorni_scaduta + ' gg)'
    });
    if (error) errori.push('fattura ' + (x.fattura_numero || '') + ' rata ' + x.numero_rata + ': ' + (error.message || 'errore'));
    else fatti++;
  }
  if (fatti) toast(fatti + (fatti === 1 ? ' sollecito registrato' : ' solleciti registrati') + ' ✓' + (errori.length ? ' · ' + errori.length + ' non registrati' : ''), errori.length ? 'err' : 'ok');
  else toast('Nessun sollecito registrato: ' + (errori[0] || 'errore'), 'err');
  if (errori.length) console.warn('Solleciti non registrati:', errori);
  await caricaSollecitiDovuti();
  if (typeof caricaSollecitiFatture === 'function' && ge('fat-solleciti-box') && ge('fat-solleciti-box').style.display !== 'none') {
    try { await caricaSollecitiFatture(); } catch (e) { console.warn('Insoluti e solleciti:', e); }
  }
}

// Mail preparata nel programma di posta (come js/50): il gestionale non la manda.
function testoMailSollecitoDovuto(x) {
  const dati = 'la fattura n. ' + (x.fattura_numero || '') + (x.data_emissione ? ' del ' + fd(x.data_emissione) : '') +
    ' (rata ' + x.numero_rata + ', scadenza ' + fd(x.data_scadenza) + ') risulta ancora da saldare per ' + euroBuono(x.residuo) + '.';
  const firma = '\n\nCordiali saluti\nToli Fire - Amministrazione';
  const gia = '\n\nSe ha già pagato, ci mandi per favore la contabile del pagamento e non tenga conto di questo messaggio.';
  if (x.tipo === 'diffida') {
    return {
      oggetto: 'Diffida al pagamento - fattura n. ' + (x.fattura_numero || ''),
      corpo: 'Spettabile ' + (x.ragione_sociale || 'cliente') + ',\n\nnonostante i nostri solleciti, ' + dati +
        '\nLa invitiamo a pagare entro 15 giorni dal ricevimento di questa comunicazione: in mancanza dovremo avviare il recupero del credito.' + gia + firma
    };
  }
  if (x.tipo === 'sollecito_2') {
    return {
      oggetto: 'Secondo sollecito di pagamento - fattura n. ' + (x.fattura_numero || ''),
      corpo: 'Spettabile ' + (x.ragione_sociale || 'cliente') + ',\n\nle abbiamo già scritto' + (x.ultimo_il ? ' il ' + fd(x.ultimo_il) : '') + ': ' + dati +
        '\nLa preghiamo di provvedere al pagamento il prima possibile.' + gia + firma
    };
  }
  return {
    oggetto: 'Sollecito di pagamento - fattura n. ' + (x.fattura_numero || ''),
    corpo: 'Spettabile ' + (x.ragione_sociale || 'cliente') + ',\n\ndai nostri controlli ' + dati +
      '\nLa preghiamo di provvedere al pagamento.' + gia + firma
  };
}

function apriMailSollecitoDovuto(i) {
  const x = sollecitiDovutiCorrenti[i];
  if (!x) return;
  const mail = (x.tipo === 'diffida' ? (x.pec || x.email) : (x.email || x.pec)) || '';
  if (!mail) { toast('Il cliente non ha una mail', 'err'); return; }
  const t = testoMailSollecitoDovuto(x);
  window.location.href = 'mailto:' + encodeURIComponent(mail) +
    '?subject=' + encodeURIComponent(t.oggetto) + '&body=' + encodeURIComponent(t.corpo);
  toast('Mail preparata: dopo averla mandata spunta la riga e premi «Conferma invio»', 'ok');
}

function vaiASollecitiDovuti() {
  if (!canAccessPage('fatture')) return;
  gotoPage('fatture');
  setTimeout(function() {
    const b = ge('fat-solleciti-dovuti-box');
    if (b) { const d = b.querySelector('details'); if (d) d.open = true; b.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  }, 900);
}

// ── «Cosa tocca a me» ───────────────────────────────────────────────────
function sollecitiDovutiTAM(giro) {
  return giro.memo('solleciti-dovuti', async function() {
    if (!(await verificaSollecitiDovutiDisponibili())) return null;
    const r = await leggiSollecitiDovuti();
    if (!r || r.errore) { if (r && r.errore) console.warn('Cosa tocca a me (solleciti da inviare):', r.errore.message); return null; }
    return r.righe;
  });
}

if (typeof registraFonteToccaAMe === 'function') {
  registraFonteToccaAMe({
    id: 'solleciti-da-inviare', ruoli: ['segreteria'], icona: '📨',
    titolo: 'Solleciti da inviare: manda e conferma l\'invio',
    vai: vaiASollecitiDovuti,
    conta: async function(giro) {
      const righe = await sollecitiDovutiTAM(giro);
      if (!righe) return null;
      const tit = righe.filter(function(x) { return x.decide_titolare; }).length;
      return { n: righe.length, nota: tit ? tit + ' da decidere col titolare' : '', livello: tit ? 'urgente' : '' };
    }
  });
  registraFonteToccaAMe({
    id: 'diffide-da-decidere', ruoli: ['titolare'], icona: '⚖️',
    titolo: 'Diffide e recuperi del credito da decidere', livello: 'urgente',
    vai: vaiASollecitiDovuti,
    conta: async function(giro) {
      const righe = await sollecitiDovutiTAM(giro);
      if (!righe) return null;
      const tit = righe.filter(function(x) { return x.decide_titolare; });
      const stop = tit.filter(function(x) { return x.contratto_manutenzione; }).length;
      return { n: tit.length, nota: stop ? stop + ' con contratto di manutenzione (stop del servizio?)' : '' };
    }
  });
}

// ── Finestra «Registra sollecito»: fattura contestata = solo avviso ─────
if (typeof apriSollecito === 'function') {
  const apriSollecitoPrimaContestata = apriSollecito;
  apriSollecito = async function(scadenzaId) {
    const r = await apriSollecitoPrimaContestata.apply(this, arguments);
    try {
      const a = typeof sollecitoAperto !== 'undefined' ? sollecitoAperto : null;
      const el = ge('msl-riepilogo');
      if (!a || !a.fattura || !el || !(await verificaSollecitiDovutiDisponibili())) return r;
      const { data } = await db.from('fatture').select('contestata,contestata_motivo').eq('id', a.fattura.id).maybeSingle();
      if (data && data.contestata && sollecitoAperto === a && !ge('msl-contestata')) {
        el.insertAdjacentHTML('beforeend', '<div class="al2 w" id="msl-contestata" style="margin-top:8px">⚠️ <b>Fattura contestata</b>' +
          (data.contestata_motivo ? ': ' + esc(data.contestata_motivo) : '') + '. I solleciti sono fermi finché il titolare non toglie «contestata»: registralo solo se serve davvero.</div>');
      }
    } catch (e) { console.warn('Sollecito (contestata):', e); }
    return r;
  };
}

// ── Accettazione del preventivo: cliente bloccato ───────────────────────
function boxClienteBloccatoEsito() {
  let box = ge('mep-anticipo-bloccato');
  if (box) return box;
  const ant = ge('mep-box-anticipo');
  if (!ant) return null;
  box = document.createElement('div');
  box.id = 'mep-anticipo-bloccato';
  box.className = 'al2 w';
  box.style.cssText = 'display:none;margin-bottom:10px';
  ant.insertBefore(box, ant.firstChild);
  return box;
}

if (typeof preparaAnticipoEsitoPreventivo === 'function') {
  const preparaAnticipoPrimaBloccato = preparaAnticipoEsitoPreventivo;
  preparaAnticipoEsitoPreventivo = async function(preventivoId, accetta) {
    const r = await preparaAnticipoPrimaBloccato.apply(this, arguments);
    clienteBloccatoEsito = null;
    const box = boxClienteBloccatoEsito();
    if (box) { box.style.display = 'none'; box.innerHTML = ''; }
    try {
      if (!accetta || !box || typeof anticipoEsitoAttivo === 'undefined' || !anticipoEsitoAttivo) return r;
      if (!(await verificaSollecitiDovutiDisponibili())) return r;
      const { data: p } = await db.from('preventivi').select('id,cliente_id').eq('id', preventivoId).maybeSingle();
      if (!p || !p.cliente_id || v('mep-preventivo-id') !== preventivoId) return r;
      const { data: b, error } = await db.rpc('cliente_bloccato', { p_cliente_id: p.cliente_id });
      if (error) { console.warn('Cliente bloccato:', error.message); return r; }
      if (!b || !b.bloccato || v('mep-preventivo-id') !== preventivoId) return r;
      clienteBloccatoEsito = { preventivoId: preventivoId, dati: b };
      const fatture = (b.fatture || []).slice(0, 3).join(', ');
      box.innerHTML = '🔒 <b>Cliente bloccato</b>: ha una fattura scaduta da ' + esc(b.giorni_max) + ' giorni (oltre ' + esc(b.soglia_gg) + ')' +
        (fatture ? ' · fattura n. ' + esc(fatture) : '') + '. Le nuove offerte vanno con <b>anticipo 100%</b>, salvo deroga del titolare. Ho messo 100%: ' +
        (ROLE === 'titolare' ? 'se decidi una deroga, cambialo.' : 'per meno serve la deroga del titolare.');
      box.style.display = '';
      const si = document.querySelector('input[name="mep-anticipo"][value="si"]');
      if (si) si.checked = true;
      if (ge('mep-anticipo-tipo')) ge('mep-anticipo-tipo').value = 'percentuale';
      if (ge('mep-anticipo-valore')) ge('mep-anticipo-valore').value = '100';
      if (typeof aggiornaAnticipoEsitoPreventivo === 'function') aggiornaAnticipoEsitoPreventivo();
    } catch (e) { console.warn('Cliente bloccato (accettazione):', e); }
    return r;
  };
}

// Percentuale dell'anticipo scritto nella finestra (null = senza anticipo).
function percentualeAnticipoEsito() {
  const scelta = document.querySelector('input[name="mep-anticipo"]:checked');
  if (!scelta || scelta.value !== 'si') return null;
  const valore = Number(String(v('mep-anticipo-valore') || '').replace(',', '.')) || 0;
  if (v('mep-anticipo-tipo') === 'importo') {
    const totale = typeof anticipoEsitoTotale !== 'undefined' ? Number(anticipoEsitoTotale) || 0 : 0;
    return totale > 0 ? valore / totale * 100 : 100;
  }
  return valore;
}

if (typeof salvaEsitoPreventivo === 'function') {
  const salvaEsitoPrimaBloccato = salvaEsitoPreventivo;
  salvaEsitoPreventivo = async function() {
    const x = clienteBloccatoEsito;
    if (x && v('mep-esito') === 'accettato' && v('mep-preventivo-id') === x.preventivoId) {
      const perc = percentualeAnticipoEsito();
      if (perc === null || perc < 99.995) {
        const scritto = perc === null ? 'senza anticipo' : 'anticipo ' + (Math.round(perc * 100) / 100).toLocaleString('it-IT') + '%';
        const domanda = '🔒 Cliente bloccato: fattura scaduta da ' + x.dati.giorni_max + ' giorni. Le nuove offerte vanno con anticipo 100%, salvo deroga del titolare.\n\nHai scritto: ' + scritto + '.\n\n' +
          (ROLE === 'titolare' ? 'Confermi la deroga?' : 'Il titolare ha dato la deroga? OK = sì, salva così; Annulla = torna e correggi.');
        if (!confirm(domanda)) return;
      }
    }
    return salvaEsitoPrimaBloccato.apply(this, arguments);
  };
}
