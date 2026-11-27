// ── F20.4 Squadra del giorno e assenze (sql/172) ───────────────────────
// Scelte di Erika del 27/11: corsi di legge e idoneità nella squadra restano
// SOLO AVVISO (come oggi, js/33 e js/95). Nel riquadro «👷 Squadra e mezzi
// del giorno» di ogni giorno a venire:
//   - chi della squadra è ASSENTE quel giorno (assenze di sql/69, già lette da
//     impegni_squadra_periodo) → «colleghi liberi»: tecnici attivi non in
//     squadra, senza impegni quel giorno e senza documenti scaduti; con
//     «↔ Metti …» la squadra di quel giorno si risalva con il sostituto
//     (salva_squadra_cantiere, stessi mezzi, orario e note). Solo sito.
//   - «↪️ Rinvia» (rinvia_giorno_squadra): nuova data e causa (assenza,
//     meteo, cliente, materiale, altro); se un nolo della commessa scade
//     prima della nuova data, Acquisti riceve l'avviso di prorogarlo. Sul
//     giorno resta «↪️ Rinviato dal …».
//   - mezzo con CONDUCENTE (imposta_conducente_mezzo): si sceglie tra le
//     persone della squadra; avviso se non ha il patentino in vigore (dal
//     nome del mezzo: gru → gru su autocarro, PLE/piattaforma/cestello → PLE,
//     muletto/carrello → carrelli elevatori).
// Senza sql/172 (squadra_assenze_attivo) colleghi liberi sì, il resto no.

const SQUADRA_ASSENZE = { attivo: null };
const CAUSE_RINVIO_SQUADRA = { assenza: 'Assenza di una persona', meteo: 'Meteo', cliente: 'Richiesta del cliente', materiale: 'Materiale mancante', altro: 'Altro' };

async function verificaSquadraAssenzeDisponibile() {
  if (SQUADRA_ASSENZE.attivo !== null) return SQUADRA_ASSENZE.attivo;
  if (typeof ROLE === 'undefined' || !ROLE) return false;
  try {
    const { data, error } = await db.rpc('squadra_assenze_attivo');
    if (!error) SQUADRA_ASSENZE.attivo = data === true;
    else if (error.code === 'PGRST202' || error.code === '42883') SQUADRA_ASSENZE.attivo = false;
    else return false;
  } catch (e) { return false; }
  return SQUADRA_ASSENZE.attivo;
}

function corsoPerMezzo(m) {
  const n = String((m && m.nome) || '').toLowerCase();
  if (/\bgru\b|autogru/.test(n)) return { codice: 'gru_autocarro', nome: 'gru su autocarro' };
  if (/\bple\b|piattaform|cestell/.test(n)) return { codice: 'ple', nome: 'PLE' };
  if (/muletto|carrell|elevator/.test(n)) return { codice: 'carrelli_elevatori', nome: 'carrelli elevatori' };
  return null;
}

// Colleghi liberi quel giorno (per chi è assente)
function colleghiLiberiSquadra(s, g) {
  const inSquadra = (g.commesse_squadra_persone || []).map(function(p) { return p.utente_id; }).filter(Boolean);
  return (s.utenti || []).filter(function(u) {
    if (u.attivo === false || u.ruolo !== 'tecnico' || inSquadra.includes(u.id)) return false;
    if (impegniDi(s.impegni, 'utente_id', u.id, [g.data]).length) return false;
    return !avvisiDocumentiSquadra('utente', u.id, [g.data], s.documenti, s.commessa).some(function(a) { return a.grave; });
  });
}

function htmlAssentiSquadra(s, g, modificabile) {
  const assenti = (g.commesse_squadra_persone || []).filter(function(p) {
    return p.utente_id && impegniDi(s.impegni, 'utente_id', p.utente_id, [g.data]).some(function(i) { return i.tipo === 'assenza'; });
  });
  if (!assenti.length) return '';
  const liberi = colleghiLiberiSquadra(s, g);
  return assenti.map(function(p) {
    const u = s.utenti.find(function(x) { return x.id === p.utente_id; });
    const nome = u ? nomeUtenteSquadra(u) : 'Dipendente';
    return '<div class="al2 w" style="font-size:12px;margin:6px 0 0" data-sq-assente="' + esc(p.utente_id) + '">🚫 <b>' + esc(nome) + '</b> è assente. ' +
      (liberi.length ? 'Colleghi liberi quel giorno: ' + liberi.map(function(l) {
        return modificabile
          ? '<button type="button" class="btn sm" style="margin:2px" data-giorno="' + esc(g.id) + '" data-via="' + esc(p.utente_id) + '" data-nuovo="' + esc(l.id) + '" onclick="sostituisciInSquadra(this.dataset.giorno, this.dataset.via, this.dataset.nuovo)">↔ Metti ' + esc(nomeUtenteSquadra(l)) + '</button>'
          : esc(nomeUtenteSquadra(l));
      }).join(modificabile ? '' : ', ') : 'nessun collega libero con i documenti in regola: valuta il rinvio.') + '</div>';
  }).join('');
}

if (typeof htmlGiornoSquadra === 'function') {
  const htmlGiornoSquadraSenzaAssenze = htmlGiornoSquadra;
  // eslint-disable-next-line no-global-assign
  htmlGiornoSquadra = function(s, g, conAvvisi) {
    const html = htmlGiornoSquadraSenzaAssenze.apply(this, arguments);
    try {
      const modificabile = puoModificareGiornoSquadra(s.commessa, g.data);
      const futuro = g.data >= dataLocaleISO();
      const extra = '<div data-sq-rinvio="' + esc(g.id) + '"></div>' +
        (conAvvisi ? htmlAssentiSquadra(s, g, modificabile) : '') +
        '<div data-sq-conducenti="' + esc(g.id) + '"></div>' +
        (modificabile && futuro && SQUADRA_ASSENZE.attivo === true ? '<div style="margin-top:6px"><button type="button" class="btn sm" data-giorno="' + esc(g.id) + '" onclick="apriRinvioGiornoSquadra(this.dataset.giorno)">↪️ Rinvia</button></div>' : '');
      const i = html.lastIndexOf('</div>');
      return i < 0 ? html + extra : html.slice(0, i) + extra + html.slice(i);
    } catch (e) { console.warn('Assenze della squadra:', e); return html; }
  };
}

// Dopo il riquadro: rinvio e conducenti (colonne di sql/172)
async function caricaRinviiConducentiSquadra(s) {
  if (!s || !(await verificaSquadraAssenzeDisponibile())) return;
  const ids = (s.giorni || []).map(function(g) { return g.id; });
  if (!ids.length) return;
  const [rG, rM] = await Promise.all([
    db.from('commesse_squadra_giorni').select('id, rinviato_da, rinvio_causa, rinvio_nota, rinviato_da_nome').in('id', ids).not('rinviato_da', 'is', null),
    db.from('commesse_squadra_mezzi').select('giorno_id, mezzo_id, conducente_id').in('giorno_id', ids)
  ]);
  if (squadraAperta !== s) return;
  (rG.data || []).forEach(function(r) {
    const el = document.querySelector('[data-sq-rinvio="' + r.id + '"]');
    if (el) el.innerHTML = '<div style="font-size:12px;color:var(--a);margin-top:4px">↪️ Rinviato dal ' + esc(fd(r.rinviato_da)) + ' (' + esc((CAUSE_RINVIO_SQUADRA[r.rinvio_causa] || r.rinvio_causa || '').toLowerCase()) +
      (r.rinvio_nota ? ': ' + esc(r.rinvio_nota) : '') + ')' + (r.rinviato_da_nome ? ' · ' + esc(r.rinviato_da_nome) : '') + '</div>';
  });
  const perGiorno = {};
  (rM.data || []).forEach(function(r) { (perGiorno[r.giorno_id] = perGiorno[r.giorno_id] || []).push(r); });
  (s.giorni || []).forEach(function(g) {
    const el = document.querySelector('[data-sq-conducenti="' + g.id + '"]');
    const righe = perGiorno[g.id] || [];
    if (!el || !righe.length) return;
    const modificabile = puoModificareGiornoSquadra(s.commessa, g.data);
    const persone = (g.commesse_squadra_persone || []).filter(function(p) { return p.utente_id; }).map(function(p) { return s.utenti.find(function(u) { return u.id === p.utente_id; }); }).filter(Boolean);
    el.innerHTML = righe.map(function(r) {
      const m = s.mezzi.find(function(x) { return x.id === r.mezzo_id; });
      const c = s.utenti.find(function(u) { return u.id === r.conducente_id; });
      const corso = corsoPerMezzo(m);
      let avviso = '';
      if (c && corso && s.documenti) {
        const ok = s.documenti.some(function(d) { return d.utente_id === c.id && d.tipo === corso.codice && (!d.data_scadenza || d.data_scadenza >= g.data); });
        if (!ok) avviso = ' <span class="bx bwarn">🪪 ' + esc(nomeUtenteSquadra(c)) + ' non ha il patentino ' + esc(corso.nome) + ' in vigore</span>';
      }
      const scelta = modificabile && SQUADRA_ASSENZE.attivo === true
        ? '<select style="font-size:12px;max-width:180px" data-giorno="' + esc(g.id) + '" data-mezzo="' + esc(r.mezzo_id) + '" onchange="salvaConducenteMezzo(this)"><option value="">— nessuno —</option>' +
          persone.map(function(u) { return '<option value="' + esc(u.id) + '"' + (u.id === r.conducente_id ? ' selected' : '') + '>' + esc(nomeUtenteSquadra(u)) + '</option>'; }).join('') + '</select>'
        : esc(c ? nomeUtenteSquadra(c) : '—');
      return '<div style="font-size:12px;margin-top:4px;display:flex;gap:6px;align-items:center;flex-wrap:wrap" data-sq-mezzo="' + esc(r.mezzo_id) + '">🚚 ' + esc(m ? nomeMezzoSquadra(m) : 'Mezzo') + ' · guida: ' + scelta + avviso + '</div>';
    }).join('');
  });
}

if (typeof caricaSquadraCantiere === 'function') {
  const caricaSquadraCantiereSenzaAssenze = caricaSquadraCantiere;
  // eslint-disable-next-line no-global-assign
  caricaSquadraCantiere = async function(commessa) {
    await verificaSquadraAssenzeDisponibile();
    const esito = await caricaSquadraCantiereSenzaAssenze.apply(this, arguments);
    try { await caricaRinviiConducentiSquadra(squadraAperta); } catch (e) { console.warn('Rinvii e conducenti:', e); }
    return esito;
  };
}

async function salvaConducenteMezzo(sel) {
  const { error } = await db.rpc('imposta_conducente_mezzo', { p_giorno_id: sel.dataset.giorno, p_mezzo_id: sel.dataset.mezzo, p_utente_id: sel.value || null });
  if (error) { toast('Conducente non salvato: ' + error.message, 'err'); return; }
  toast(sel.value ? 'Conducente salvato ✓' : 'Conducente tolto', 'ok');
  if (squadraAperta) await caricaRinviiConducentiSquadra(squadraAperta);
}

async function sostituisciInSquadra(giornoId, viaId, nuovoId) {
  const s = squadraAperta;
  const g = s && s.giorni.find(function(x) { return x.id === giornoId; });
  if (!g) return;
  const via = s.utenti.find(function(u) { return u.id === viaId; });
  const nuovo = s.utenti.find(function(u) { return u.id === nuovoId; });
  if (!confirm('Il ' + fd(g.data) + ' al posto di ' + (via ? nomeUtenteSquadra(via) : 'chi è assente') + ' va ' + (nuovo ? nomeUtenteSquadra(nuovo) : 'il collega') + '?')) return;
  const persone = g.commesse_squadra_persone || [];
  const utenti = persone.filter(function(p) { return p.utente_id && p.utente_id !== viaId; }).map(function(p) { return p.utente_id; }).concat([nuovoId]);
  const { error } = await db.rpc('salva_squadra_cantiere', {
    p_commessa_id: s.commessa.id, p_dal: g.data, p_al: null, p_salta_weekend: false,
    p_utenti: utenti, p_subappaltatori: persone.filter(function(p) { return p.subappaltatore_id; }).map(function(p) { return p.subappaltatore_id; }),
    p_mezzi: (g.commesse_squadra_mezzi || []).map(function(m) { return m.mezzo_id; }),
    p_orario: g.orario || null, p_altri_mezzi: g.altri_mezzi || null, p_note: g.note || null
  });
  if (error) { toast('Squadra non salvata: ' + error.message, 'err'); return; }
  toast('Sostituito ✓', 'ok');
  await caricaSquadraCantiere(s.commessa);
}

function apriRinvioGiornoSquadra(giornoId) {
  const s = squadraAperta;
  const g = s && s.giorni.find(function(x) { return x.id === giornoId; });
  if (!g) return;
  let el = ge('m-rinvio-squadra');
  if (!el) {
    el = document.createElement('div');
    el.className = 'mbg';
    el.id = 'm-rinvio-squadra';
    document.body.appendChild(el);
  }
  el.innerHTML = '<div class="modal" style="max-width:440px"><button class="x" onclick="closeM(\'m-rinvio-squadra\')">×</button>' +
    '<h3>↪️ Rinvia il giorno del ' + esc(fd(g.data)) + '</h3>' +
    '<div class="f"><label>Nuova data *</label><input type="date" id="mrs-data" min="' + esc(dataLocaleISO()) + '"></div>' +
    '<div class="f"><label>Causa *</label><select id="mrs-causa">' + Object.keys(CAUSE_RINVIO_SQUADRA).map(function(k) { return '<option value="' + k + '">' + esc(CAUSE_RINVIO_SQUADRA[k]) + '</option>'; }).join('') + '</select></div>' +
    '<div class="f"><label>Nota</label><input type="text" id="mrs-nota" maxlength="500" placeholder="Es. Mario in malattia fino a giovedì"></div>' +
    '<div style="font-size:12px;color:var(--m)">Squadra e mezzi restano gli stessi. Se un nolo della commessa scade prima della nuova data, Acquisti riceve l\'avviso di prorogarlo.</div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn" onclick="closeM(\'m-rinvio-squadra\')">Annulla</button>' +
    '<button class="btn p" data-giorno="' + esc(giornoId) + '" onclick="salvaRinvioGiornoSquadra(this.dataset.giorno)">↪️ Rinvia</button></div></div>';
  openM('m-rinvio-squadra');
}

async function salvaRinvioGiornoSquadra(giornoId) {
  const data = v('mrs-data');
  if (!data) { toast('Scegli la nuova data', 'err'); return; }
  const { data: r, error } = await db.rpc('rinvia_giorno_squadra', { p_giorno_id: giornoId, p_nuova_data: data, p_causa: v('mrs-causa'), p_nota: (v('mrs-nota') || '').trim() || null });
  if (error) { toast('Non rinviato: ' + error.message, 'err'); return; }
  closeM('m-rinvio-squadra');
  const noli = r && r.noli ? Number(r.noli) : 0;
  toast('Giorno rinviato al ' + fd(data) + (noli ? ' · avvisata Acquisti per ' + noli + (noli === 1 ? ' nolo' : ' noli') + ' da prorogare' : ''), 'ok');
  if (squadraAperta) await caricaSquadraCantiere(squadraAperta.commessa);
}
