// ── F20.1 Scheda cantiere con le posizioni (sql/171) ───────────────────
// Scelte di Erika del 27/11: le posizioni P-xx del rilievo le vedono ufficio
// (titolare, segreteria, capo tecnico: riquadro «📍 Posizioni» nella scheda
// «🏗️ Cantiere», #cmd-posizioni-cantiere di js/32) e squadra del giorno
// (tecnico: «📍 Posizioni» nel suo giorno di cantiere, js/33), sempre SENZA
// prezzi. Per ogni posizione: ubicazione, quantità, misure, campi del rilievo
// (verso, classe… con le etichette del catalogo), note, foto (si aprono),
// prodotto ordinato e arrivo; bollini «nuova / cambiata / tolta dopo il
// preventivo». In testa i giorni uomo previsti (ore stimate ÷ 8) e fatti
// (giornale). Il prodotto ordinato è quello delle righe d'ordine con la
// posizione P-xx: campo FACOLTATIVO sulla riga d'ordine (js/27: colonna
// «Pos.» nel nuovo ordine e «📍 Posizioni» nel dettaglio; titolare e Acquisti).
// Senza sql/171 (posizioni_cantiere_attivo) non compare niente.

const POSIZIONI_VOCI = { attive: null };

async function verificaPosizioniCantiereDisponibili() {
  if (POSIZIONI_VOCI.attive !== null) return POSIZIONI_VOCI.attive;
  if (typeof ROLE === 'undefined' || !ROLE) return false;   // prima dell'accesso non si decide
  try {
    const { data, error } = await db.rpc('posizioni_cantiere_attivo');
    if (!error) POSIZIONI_VOCI.attive = data === true;
    else if (error.code === 'PGRST202' || error.code === '42883') POSIZIONI_VOCI.attive = false;   // sql/171 non c'è
    else return false;   // errore passeggero: si riprova
  } catch (e) { return false; }
  return POSIZIONI_VOCI.attive;
}
// appena fatto l'accesso: colonna «Pos.» del nuovo ordine e bottone del tecnico
// sono disegnati senza attese (leggono POSIZIONI_VOCI.attive)
(function attendiAccessoPosizioni() {
  const t = setInterval(function() {
    if (typeof ROLE === 'undefined' || !ROLE) return;
    clearInterval(t);
    verificaPosizioniCantiereDisponibili().then(function(ok) {
      if (ok && ROLE === 'tecnico' && typeof caricaMieiCantieriDashboard === 'function' && ge('tec-miei-cantieri') && ge('tec-miei-cantieri').innerHTML) caricaMieiCantieriDashboard().catch(function() {});
    }).catch(function() {});
  }, 300);
})();

function numeroIt(n) {
  const x = Number(n);
  return isFinite(x) ? x.toLocaleString('it-IT', { maximumFractionDigits: 2 }) : String(n || '');
}

function testoCampoPosizioneCantiere(campo, valore) {
  if (valore === null || valore === undefined || valore === '') return '';
  if (campo.tipo === 'menu') {
    const v = (campo.valori_ammessi || []).find(function(x) { return x && x.valore === valore; });
    return v ? (v.etichetta || v.valore) : String(valore);
  }
  if (campo.tipo === 'si_no') return valore === true || valore === 'si' ? 'sì' : 'no';
  return String(valore) + (campo.unita ? ' ' + campo.unita : '');
}

function htmlOrdinePosizione(o) {
  const arrivo = o.data_arrivo ? '✅ arrivato il ' + fd(o.data_arrivo)
    : (o.arrivo_previsto ? '🚚 arrivo previsto ' + fd(o.arrivo_previsto) : '⏳ arrivo da confermare');
  return '<div style="font-size:12px">🛒 ' + esc(o.descrizione || '') + (o.quantita ? ' × ' + esc(numeroIt(o.quantita)) + ' ' + esc(o.unita || '') : '') +
    ' <span style="color:var(--m)">(' + esc([o.ordine, o.fornitore].filter(Boolean).join(', ')) + ')</span> · ' + esc(arrivo) + '</div>';
}

function htmlPosizioniCantiere(d) {
  const schede = (d && d.schede) || [];
  const gu = (d && d.giorni_uomo) || {};
  const testa = '<div style="font-size:13px;margin-bottom:6px">👷 Giorni uomo: ' +
    (gu.previsti !== null && gu.previsti !== undefined ? '<b>' + esc(numeroIt(gu.previsti)) + '</b> previsti · ' : '') +
    '<b>' + esc(numeroIt(gu.fatti || 0)) + '</b> fatti' +
    (gu.previsti > 0 && gu.fatti > gu.previsti ? ' <span style="color:var(--r)">(oltre il previsto)</span>' : '') + '</div>';
  if (!schede.length) return testa + '<div style="font-size:12px;color:var(--m)">Nessuna posizione P-xx nel rilievo di questa commessa.</div>';
  return testa + schede.map(function(s) {
    const pos = s.posizioni || [];
    return '<details style="margin-top:6px"' + (schede.length === 1 ? ' open' : '') + '><summary style="font-weight:600;cursor:pointer">' +
      esc(s.nome_lavorazione || s.famiglia) + (s.nome_scheda ? ' — ' + esc(s.nome_scheda) : '') + ' (' + pos.length + ')</summary>' +
      pos.map(function(p) {
        const dati = p.dati || {};
        const misure = dati.larghezza && dati.altezza ? numeroIt(dati.larghezza) + ' × ' + numeroIt(dati.altezza) + ' cm'
          : (dati.larghezza ? 'larghezza ' + numeroIt(dati.larghezza) + ' cm' : (dati.altezza ? 'altezza ' + numeroIt(dati.altezza) + ' cm' : ''));
        const campi = (s.campi || []).map(function(c) { const t = testoCampoPosizioneCantiere(c, dati[c.codice]); return t ? c.etichetta + ': ' + t : ''; }).filter(Boolean);
        const bollini = [];
        if (p.tolta) bollini.push('<span class="bx berr">✕ tolta il ' + esc(fd(String(p.tolta_il || '').slice(0, 10))) + ': non posare</span>');
        else if (p.nuova) bollini.push('<span class="bx bwarn">🆕 aggiunta dopo il preventivo</span>');
        else if (p.cambiata_il) bollini.push('<span class="bx bwarn">🔄 cambiata il ' + esc(fd(String(p.cambiata_il).slice(0, 10))) + ' dopo il preventivo</span>');
        return '<div style="padding:8px 0;border-top:0.5px solid var(--bo)" data-posizione-cantiere="' + esc(p.codice) + '">' +
          '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center"><b>' + esc(p.codice) + '</b>' +
            (p.ubicazione ? '<span>' + esc(p.ubicazione) + '</span>' : '') +
            '<span style="color:var(--m)">× ' + esc(numeroIt(p.quantita)) + '</span>' + bollini.join('') + '</div>' +
          (misure ? '<div style="font-size:13px">📏 ' + esc(misure) + '</div>' : '') +
          (campi.length ? '<div style="font-size:13px">' + esc(campi.join(' · ')) + '</div>' : '') +
          (dati.note ? '<div style="font-size:12px;color:var(--m);white-space:pre-wrap">' + esc(dati.note) + '</div>' : '') +
          ((p.foto || []).length ? '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:3px">' + p.foto.map(function(f) {
            return '<button type="button" class="btn sm" data-path="' + esc(f.percorso) + '" onclick="apriFotoPosizioneCantiere(this.dataset.path)">📷 ' + esc(f.nome || 'Foto') + '</button>';
          }).join('') + '</div>' : '') +
          ((p.ordini || []).length ? p.ordini.map(htmlOrdinePosizione).join('') : '') +
          '</div>';
      }).join('') + '</details>';
  }).join('');
}

async function apriFotoPosizioneCantiere(path) {
  if (!path) return;
  const { data, error } = await db.storage.from('progetti-tecnici').createSignedUrl(path, 600);
  if (error || !data || !data.signedUrl) { toast('Foto non disponibile' + (error ? ': ' + error.message : ''), 'err'); return; }
  window.open(data.signedUrl, '_blank', 'noopener');
}

// ── Ufficio: scheda cantiere della commessa ───────────────────────────
async function caricaPosizioniCantiere(commessa) {
  const box = ge('cmd-posizioni-cantiere');
  if (!box || !commessa) return;
  box.innerHTML = '';
  if (!['titolare', 'segreteria', 'capo_tecnico'].includes(ROLE) || !(await verificaPosizioniCantiereDisponibili())) return;
  const { data, error } = await db.rpc('posizioni_cantiere_commessa', { p_commessa_id: commessa.id });
  if (typeof commessaApertaId !== 'undefined' && commessaApertaId && commessaApertaId !== commessa.id) return;
  const qui = ge('cmd-posizioni-cantiere');
  if (!qui) return;
  qui.innerHTML = '<div class="card cant-card"><div style="font-size:15px;font-weight:700;margin-bottom:6px">📍 Posizioni</div>' +
    (error ? '<div class="al2 e">Posizioni non caricate: ' + esc(error.message) + '</div>' : htmlPosizioniCantiere(data)) + '</div>';
}

// ── Tecnico: dal suo giorno di cantiere ───────────────────────────────
async function apriPosizioniGiornoCantiere(giornoId) {
  if (!giornoId || !(await verificaPosizioniCantiereDisponibili())) return;
  const { data, error } = await db.rpc('posizioni_cantiere_giorno', { p_giorno_id: giornoId });
  if (error) { toast('Posizioni non disponibili: ' + error.message, 'err'); return; }
  let el = ge('m-posizioni-cantiere');
  if (!el) {
    el = document.createElement('div');
    el.className = 'mbg';
    el.id = 'm-posizioni-cantiere';
    document.body.appendChild(el);
  }
  el.innerHTML = '<div class="modal" style="max-width:640px"><button class="x" onclick="closeM(\'m-posizioni-cantiere\')">×</button>' +
    '<h3>📍 Posizioni del cantiere</h3><div id="mpc-corpo">' + htmlPosizioniCantiere(data) + '</div></div>';
  openM('m-posizioni-cantiere');
}

// ── Righe d'ordine: posizione P-xx facoltativa (js/27) ────────────────
function htmlCellaPosizioneNuovoOrdine(voce, i) {
  return '<td><input type="text" maxlength="5" style="width:58px" placeholder="P-01" value="' + esc(voce.posizione_codice || '') + '" oninput="aggiornaVoceNuovoOrdine(' + i + ', \'posizione_codice\', this.value)"></td>';
}

async function salvaPosizioniNuovoOrdine(ordineId, voci) {
  const conCodice = (voci || []).map(function(v, i) { return { i: i, codice: String(v.posizione_codice || '').trim() }; }).filter(function(x) { return x.codice; });
  if (!conCodice.length || !(await verificaPosizioniCantiereDisponibili())) return;
  const { data: righe, error } = await db.from('ordini_fornitori_voci').select('id, posizione').eq('ordine_id', ordineId).order('posizione');
  if (error || !righe) { toast('Ordine creato, posizioni P-xx non salvate: ' + ((error && error.message) || ''), 'err'); return; }
  const lista = conCodice.map(function(x) { const r = righe[x.i]; return r ? { voce_id: r.id, codice: x.codice } : null; }).filter(Boolean);
  const r = await db.rpc('imposta_posizione_voci_ordine', { p_ordine_id: ordineId, p_voci: lista });
  if (r.error) toast('Ordine creato, posizioni P-xx non salvate: ' + r.error.message + ' (correggile da «📍 Posizioni» nell\'ordine)', 'err');
}

let posizioniVociOrdini = {};   // voce_id -> codice

async function caricaPosizioniVociOrdini(commessa) {
  const posti = Array.from(document.querySelectorAll('[data-voce-pos]'));
  if (!posti.length || !(await verificaPosizioniCantiereDisponibili())) return;
  const ids = posti.map(function(el) { return el.dataset.vocePos; });
  const { data, error } = await db.from('ordini_fornitori_voci').select('id, posizione_codice').in('id', ids);
  if (error) return;
  posizioniVociOrdini = {};
  (data || []).forEach(function(v) { posizioniVociOrdini[v.id] = v.posizione_codice || ''; });
  posti.forEach(function(el) {
    const c = posizioniVociOrdini[el.dataset.vocePos];
    el.innerHTML = c ? ' <span class="bx bblue">📍 ' + esc(c) + '</span>' : '';
  });
  if (['titolare', 'commerciale'].includes(ROLE)) {
    document.querySelectorAll('[data-ordine-pos]').forEach(function(el) {
      if (el.dataset.annullato === '1') return;
      el.innerHTML = '<button type="button" class="btn sm" data-id="' + esc(el.dataset.ordinePos) + '" onclick="apriPosizioniVociOrdine(this.dataset.id)">📍 Posizioni P-xx</button>';
    });
  }
}

function apriPosizioniVociOrdine(ordineId) {
  const o = (typeof ordiniCommessaAperta !== 'undefined' ? ordiniCommessaAperta : []).find(function(x) { return x.id === ordineId; });
  if (!o) return;
  let el = ge('m-posizioni-voci');
  if (!el) {
    el = document.createElement('div');
    el.className = 'mbg';
    el.id = 'm-posizioni-voci';
    document.body.appendChild(el);
  }
  el.innerHTML = '<div class="modal" style="max-width:520px"><button class="x" onclick="closeM(\'m-posizioni-voci\')">×</button>' +
    '<h3>📍 Posizioni delle righe</h3><div style="font-size:12px;color:var(--m);margin-bottom:8px">Facoltativo: scrivi a quale posizione del rilievo va ogni riga (es. P-03). La squadra la vede sotto la posizione con l\'arrivo.</div>' +
    (o.ordini_fornitori_voci || []).map(function(v) {
      return '<div style="display:flex;gap:8px;align-items:center;margin:4px 0"><input type="text" maxlength="5" style="width:64px" placeholder="P-01" data-voce="' + esc(v.id) + '" value="' + esc(posizioniVociOrdini[v.id] || '') + '">' +
        '<span style="font-size:13px">' + esc(v.descrizione) + '</span></div>';
    }).join('') +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn" onclick="closeM(\'m-posizioni-voci\')">Annulla</button>' +
    '<button class="btn p" data-id="' + esc(ordineId) + '" onclick="salvaPosizioniVociOrdine(this.dataset.id)">Salva</button></div></div>';
  openM('m-posizioni-voci');
}

async function salvaPosizioniVociOrdine(ordineId) {
  const lista = Array.from(document.querySelectorAll('#m-posizioni-voci [data-voce]')).map(function(i) { return { voce_id: i.dataset.voce, codice: i.value.trim() }; });
  const { error } = await db.rpc('imposta_posizione_voci_ordine', { p_ordine_id: ordineId, p_voci: lista });
  if (error) { toast('Non salvato: ' + error.message, 'err'); return; }
  closeM('m-posizioni-voci');
  toast('Posizioni salvate ✓', 'ok');
  if (typeof commessaOrdiniAperta !== 'undefined' && commessaOrdiniAperta) await caricaPosizioniVociOrdini(commessaOrdiniAperta);
}
