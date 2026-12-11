// =====================================================================
// js/147-dati-sede.js — F16.46: dati della sede, km dalle mappe e diritto
// di uscita nelle voci (piano del titolare, vincoli di Erika del 03/12/2026;
// database: sql/124-dati-sede-km-dalle-mappe; Edge Function
// supabase/functions/percorso). Caricare dopo js/146 e prima di js/19.
//
// - Scheda del cliente, riquadro di ogni sede (js/09 loadSediDetail mette
//   data-dati-sede): km e minuti dalla base (solo andata), verificato da,
//   sede provvisoria, riassunto della scheda accesso e il bottone
//   «📍 Dati della sede» (segreteria, Acquisti, titolare, rappresentante).
// - Finestra «📍 Dati della sede» (m-dati-sede): base di partenza, km,
//   minuti, pedaggi A/R, link al percorso, «🗺️ Calcola dalle mappe» (Edge
//   Function percorso: la chiave del servizio NON è nel sito), ripiego
//   manuale con «🔗 Apri il percorso» e «verificato da», sede provvisoria,
//   zona Z1-Z5 (solo giri), scheda accesso. Salva con salva_dati_sede.
// - Pagina Clienti: «📍 Sedi da verificare» (provvisorie e sedi uguali alla
//   sede legale oltre la regola sede_da_verificare_oltre_km, 100 km).
// - Diritto di uscita (js/139): dal preventivo il menu delle sedi del
//   cliente; la sede scelta propone anche pedaggi e spese di accesso.
// - Invio del preventivo (js/18e): manutenzione senza la voce «Diritto di
//   uscita», senza il registro antincendio o senza i cartellini degli
//   estintori = SOLO AVVISO (vincolo di Erika: OK = invia comunque).
// Nessun prezzo cambia da solo. Senza sql/124 (regola
// sede_da_verificare_oltre_km assente) niente bottoni, avvisi né richieste.
// =====================================================================

const RUOLI_DATI_SEDE = ['segreteria', 'commerciale', 'titolare', 'rappresentante'];
const FONTI_KM_SEDE = { openrouteservice: 'mappe (OpenRouteService)', google: 'mappe (Google)', manuale: 'scritti a mano' };
const ZONE_GIRO = ['Z1', 'Z2', 'Z3', 'Z4', 'Z5'];

let datiSedeModulo = { sede: null, clienteId: null, fonte: null, basi: [] };

// sql/124 eseguito? Dalla regola nuova (regole lette al login)
function datiSedePronti() {
  return !!(typeof REGOLE_STATO !== 'undefined' && REGOLE_STATO.righe && REGOLE_STATO.righe.sede_da_verificare_oltre_km);
}
function puoDatiSede() {
  return datiSedePronti() && RUOLI_DATI_SEDE.includes(ROLE);
}
function regolaDatiSede(chiave, predefinito) {
  const riga = typeof REGOLE_STATO !== 'undefined' && REGOLE_STATO.righe ? REGOLE_STATO.righe[chiave] : null;
  const n = riga && typeof numeroRegola === 'function' ? numeroRegola(riga.valore) : null;
  return n !== null && n !== undefined ? n : predefinito;
}

function minutiTesto(m) {
  const n = Math.round(Number(m || 0));
  if (n < 60) return n + ' min';
  return Math.floor(n / 60) + ' h ' + String(n % 60).padStart(2, '0') + ' min';
}
function testoIndirizzoSede(s) {
  if (!s) return '';
  const via = [s.via, s.civico].filter(Boolean).join(' ');
  const citta = [s.cap, s.citta, s.provincia ? '(' + s.provincia + ')' : ''].filter(Boolean).join(' ');
  return [via, citta].filter(Boolean).join(', ');
}
function numeroDatiSede(x) {
  if (x === null || x === undefined) return null;
  const t = String(x).trim().replace(/\s/g, '').replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return isFinite(n) ? n : NaN;
}
function chiaveIndirizzoSede(s) {
  return [s.via, s.civico, s.citta].map(function(x) { return String(x || '').trim().toUpperCase().replace(/\s+/g, ' '); }).join(' ').trim();
}
// Uguale alla sede legale (o è la legale) e oltre la soglia: da verificare
function sedeUgualeLegale(s, sedi) {
  if (!s) return false;
  if (s.tipo === 'legale') return true;
  const k = chiaveIndirizzoSede(s);
  return !!k && (sedi || []).some(function(l) { return l.id !== s.id && l.tipo === 'legale' && chiaveIndirizzoSede(l) === k; });
}

function nomeBaseSede(baseId) {
  if (!baseId) return 'dalla sede centrale';
  const righe = typeof basiOperativeStato !== 'undefined' && basiOperativeStato.righe ? basiOperativeStato.righe : [];
  const b = righe.find(function(x) { return x.id === baseId; });
  return b ? 'dalla base ' + b.nome : 'da una base operativa';
}

// ── Scheda del cliente: riquadro di ogni sede ─────────────────────────
function htmlRiassuntoDatiSede(s, sedi) {
  const righe = [];
  if (s.km_base !== null && s.km_base !== undefined) {
    righe.push('<span>📍 <b>' + esc(numeroIt(s.km_base)) + ' km</b> · ' + esc(minutiTesto(s.durata_base_min)) + ' ' + esc(nomeBaseSede(s.base_id)) + ' (solo andata)</span>');
    righe.push(s.km_verificato_il
      ? '<span style="color:var(--g)">✓ verificato da ' + esc(s.km_verificato_da_nome || '—') + ' il ' + esc(fd(String(s.km_verificato_il).slice(0, 10))) + '</span>'
      : '<span style="color:var(--a)">⚠️ km da verificare</span>');
  } else {
    righe.push('<span style="color:var(--m)">📍 Km dalla base non ancora salvati</span>');
  }
  if (s.sede_provvisoria) righe.push('<span class="bx bgray" style="color:var(--a)">sede provvisoria</span>');
  if (s.zona_giro) righe.push('<span class="bx bgray">giro ' + esc(s.zona_giro) + '</span>');
  const accesso = [];
  if (s.accesso_ztl) accesso.push('ZTL/permesso' + (s.accesso_ztl_euro !== null && s.accesso_ztl_euro !== undefined ? ' ' + euro(s.accesso_ztl_euro) : ''));
  if (s.accesso_parcheggio_euro !== null && s.accesso_parcheggio_euro !== undefined) accesso.push('parcheggio ' + euro(s.accesso_parcheggio_euro));
  if (s.accesso_badge_min) accesso.push('badge ' + s.accesso_badge_min + ' min');
  if (s.accesso_accompagnatore) accesso.push('con accompagnatore');
  if (s.accesso_fasce_orarie) accesso.push('orari ' + s.accesso_fasce_orarie);
  if (s.accesso_tecnici_minimi) accesso.push('almeno ' + s.accesso_tecnici_minimi + (Number(s.accesso_tecnici_minimi) === 1 ? ' tecnico' : ' tecnici'));
  if (s.accesso_quota_piano) accesso.push(s.accesso_quota_piano);
  const soglia = regolaDatiSede('sede_da_verificare_oltre_km', 100);
  const daVerificare = !s.km_verificato_il && Number(s.km_base) > soglia && sedeUgualeLegale(s, sedi);
  return '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:6px;font-size:12px" data-dati-sede-riga="' + esc(s.id) + '">' +
      righe.join('') +
      (puoDatiSede() ? '<button type="button" class="btn sm" data-sede="' + esc(s.id) + '" onclick="apriDatiSede(this.dataset.sede)">📍 Dati della sede</button>' : '') +
    '</div>' +
    (accesso.length ? '<div style="font-size:12px;color:var(--m)">🚪 Accesso: ' + esc(accesso.join(' · ')) + '</div>' : '') +
    (s.accesso_note ? '<div style="font-size:12px;color:var(--m)">' + esc(s.accesso_note) + '</div>' : '') +
    (daVerificare ? '<div class="al2 w" style="font-size:12px;margin-top:4px">⚠️ Sede uguale alla sede legale a più di ' + esc(numeroIt(soglia)) + ' km: forse è l\'indirizzo della sede legale e non quello dell\'intervento. Controlla e spunta «Ho controllato il percorso».</div>' : '');
}

async function caricaDatiSediCliente(clienteId) {
  if (!datiSedePronti() || !clienteId) return;
  const posti = Array.from(document.querySelectorAll('[data-dati-sede]'));
  if (!posti.length) return;
  const sedi = typeof sediSchedaCliente !== 'undefined' ? sediSchedaCliente : [];
  // colonne di sql/124 già lette da loadSediDetail (select *): nessuna richiesta in più
  posti.forEach(function(el) {
    const s = sedi.find(function(x) { return x.id === el.dataset.datiSede; });
    if (!s || !('km_base' in s)) { el.innerHTML = ''; return; }
    el.innerHTML = htmlRiassuntoDatiSede(s, sedi);
  });
}

// ── Finestra «📍 Dati della sede» ───────────────────────────────────────
function campoDatiSede(id, etichetta, valore, attributi) {
  return '<div class="f"><label for="' + id + '">' + etichetta + '</label><input id="' + id + '" ' + (attributi || 'type="text" inputmode="decimal"') +
    ' value="' + esc(valore === null || valore === undefined ? '' : String(valore).replace('.', ',')) + '"></div>';
}
function spuntaDatiSede(id, etichetta, acceso) {
  return '<label style="display:flex;gap:8px;align-items:center;font-size:13px;margin:6px 0"><input type="checkbox" id="' + id + '"' + (acceso ? ' checked' : '') + ' style="width:auto"> ' + etichetta + '</label>';
}

async function apriDatiSede(sedeId) {
  if (!puoDatiSede()) return;
  const { data: s, error } = await db.from('sedi_cliente').select('*').eq('id', sedeId).maybeSingle();
  if (error || !s) { toast('Sede non letta: ' + ((error && error.message) || 'non trovata'), 'err'); return; }
  if (!('km_base' in s)) return;   // colonne di sql/124 assenti
  let basi = [];
  if (typeof caricaBasiOperative === 'function' && typeof puoVedereBasiOperative === 'function' && puoVedereBasiOperative()) {
    basi = (await caricaBasiOperative(false)) || [];
  }
  datiSedeModulo = { sede: s, clienteId: s.cliente_id, fonte: s.km_fonte || null, basi: basi };

  let el = ge('m-dati-sede');
  if (!el) {
    el = document.createElement('div');
    el.className = 'mbg';
    el.id = 'm-dati-sede';
    document.body.appendChild(el);
  }
  const opzioniBase = '<option value="">Sede centrale</option>' + basi.map(function(b) {
    return '<option value="' + esc(b.id) + '"' + (s.base_id === b.id ? ' selected' : '') + '>' + esc(b.nome) +
      (b.citta ? ' (' + esc(b.citta) + ')' : '') + (b.attiva === false ? ' — non attiva' : '') + '</option>';
  }).join('');
  const verificato = s.km_verificato_il
    ? '✓ Verificato da <b>' + esc(s.km_verificato_da_nome || '—') + '</b> il ' + esc(fd(String(s.km_verificato_il).slice(0, 10)))
    : (s.km_base !== null && s.km_base !== undefined ? '⚠️ Km non ancora verificati' : '');
  el.innerHTML = '<div class="modal" style="max-width:560px">' +
    '<button class="x" onclick="closeM(\'m-dati-sede\')">×</button>' +
    '<h3>📍 Dati della sede</h3>' +
    '<div style="font-size:13px;margin-bottom:8px"><b>' + esc((s.tipo || 'sede').toUpperCase() + (s.nome ? ' — ' + s.nome : '')) + '</b><br>' + esc(testoIndirizzoSede(s) || '—') + '</div>' +
    (s.tipo === 'legale' ? '<div class="al2 w" style="font-size:12px;margin-bottom:8px">Questa è la <b>sede legale</b>: la sede dell\'intervento va scritta a parte nel cliente (tipo operativa o cantiere), anche se l\'indirizzo è lo stesso. È solo un avviso.</div>' : '') +
    '<div style="font-size:14px;font-weight:700;margin:10px 0 4px">🛣️ Percorso (solo andata)</div>' +
    '<div class="f"><label for="ds-base">Base di partenza</label><select id="ds-base" onchange="datiSedeCambiati(true)">' + opzioniBase + '</select></div>' +
    '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px">' +
      '<button type="button" class="btn sm" id="ds-calcola" onclick="calcolaPercorsoSede()">🗺️ Calcola dalle mappe</button>' +
      '<a class="btn sm" id="ds-apri-percorso" target="_blank" rel="noopener" href="#" onclick="return apriPercorsoSede(this)">🔗 Apri il percorso</a>' +
    '</div>' +
    '<div id="ds-esito-mappe"></div>' +
    '<div class="fr">' +
      campoDatiSede('ds-km', 'Km dalla base', s.km_base, 'type="text" inputmode="decimal" oninput="datiSedeCambiati(true)"') +
      campoDatiSede('ds-min', 'Minuti di viaggio', s.durata_base_min, 'type="text" inputmode="numeric" oninput="datiSedeCambiati(true)"') +
    '</div>' +
    '<div class="fr">' +
      campoDatiSede('ds-pedaggi', 'Pedaggi andata e ritorno (€)', s.pedaggi_euro, 'type="text" inputmode="decimal" placeholder="vuoto = stima" oninput="datiSedeCambiati(false)"') +
      '<div class="f"><label for="ds-zona">Zona del giro</label><select id="ds-zona"><option value="">—</option>' +
        ZONE_GIRO.map(function(z) { return '<option' + (s.zona_giro === z ? ' selected' : '') + '>' + z + '</option>'; }).join('') + '</select></div>' +
    '</div>' +
    campoDatiSede('ds-link', 'Link al percorso (facoltativo)', s.km_link, 'type="url" placeholder="https://www.google.com/maps/dir/..."') +
    '<div id="ds-fonte" style="font-size:12px;color:var(--m);margin-bottom:4px"></div>' +
    '<div id="ds-verificato" style="font-size:12px;margin-bottom:4px">' + verificato + '</div>' +
    spuntaDatiSede('ds-verifica', 'Ho controllato il percorso sulle mappe (diventi «verificato da»)', false) +
    spuntaDatiSede('ds-provvisoria', 'Sede provvisoria (trovata solo al centro del comune: indirizzo da verificare)', s.sede_provvisoria) +
    '<div id="ds-avvisi"></div>' +
    '<div style="font-size:14px;font-weight:700;margin:14px 0 4px">🚪 Scheda accesso</div>' +
    spuntaDatiSede('ds-ztl', 'ZTL o permesso per entrare', s.accesso_ztl) +
    '<div class="fr">' +
      campoDatiSede('ds-ztl-euro', 'ZTL o permesso (€ per uscita)', s.accesso_ztl_euro) +
      campoDatiSede('ds-parcheggio', 'Parcheggio (€ per uscita)', s.accesso_parcheggio_euro) +
    '</div>' +
    '<div class="fr">' +
      campoDatiSede('ds-badge', 'Minuti per il badge', s.accesso_badge_min, 'type="text" inputmode="numeric"') +
      campoDatiSede('ds-tecnici', 'Tecnici minimi', s.accesso_tecnici_minimi, 'type="text" inputmode="numeric"') +
    '</div>' +
    spuntaDatiSede('ds-accompagnatore', 'Serve un accompagnatore del cliente', s.accesso_accompagnatore) +
    campoDatiSede('ds-fasce', 'Fasce orarie', s.accesso_fasce_orarie, 'type="text" maxlength="300" placeholder="Es. lun-ven 8-12, mai il sabato"') +
    campoDatiSede('ds-quota', 'Quota o piano', s.accesso_quota_piano, 'type="text" maxlength="200" placeholder="Es. piano 3 senza ascensore, copertura"') +
    campoDatiSede('ds-note', 'Note di accesso', s.accesso_note, 'type="text" maxlength="1000" placeholder="Es. chiedere in portineria"') +
    '<div style="font-size:12px;color:var(--m);margin-top:4px">ZTL e parcheggio entrano da soli nel diritto di uscita come spese di accesso.</div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn" onclick="closeM(\'m-dati-sede\')">Annulla</button>' +
    '<button class="btn p" id="ds-salva" onclick="salvaDatiSede()">💾 Salva</button></div></div>';
  datiSedeCambiati(false, true);
  openM('m-dati-sede');
}

// Testo di partenza per il link (base scelta o sede centrale delle Impostazioni)
function partenzaPercorsoSede() {
  const baseId = ge('ds-base') ? ge('ds-base').value : '';
  if (baseId) {
    const b = datiSedeModulo.basi.find(function(x) { return x.id === baseId; });
    return b ? [b.indirizzo, b.citta].filter(Boolean).join(', ') : '';
  }
  const imp = typeof IMPOSTAZIONI !== 'undefined' && IMPOSTAZIONI ? IMPOSTAZIONI : {};
  return [imp.indirizzo, [imp.cap, imp.citta].filter(Boolean).join(' ')].filter(Boolean).join(', ');
}
function linkPercorsoSede() {
  const partenza = partenzaPercorsoSede();
  const arrivo = testoIndirizzoSede(datiSedeModulo.sede);
  return 'https://www.google.com/maps/dir/?api=1&travelmode=driving' + (partenza ? '&origin=' + encodeURIComponent(partenza) : '') +
    '&destination=' + encodeURIComponent(arrivo);
}
function apriPercorsoSede(a) {
  a.href = linkPercorsoSede();
  return true;
}

// km o base cambiati a mano: fonte manuale; avvisi sempre aggiornati
function datiSedeCambiati(percorsoCambiato, iniziale) {
  if (percorsoCambiato && !iniziale) datiSedeModulo.fonte = 'manuale';
  const fonte = ge('ds-fonte');
  if (fonte) {
    const s = datiSedeModulo.sede || {};
    const km = numeroDatiSede(v('ds-km'));
    fonte.textContent = km === null ? '' : 'Fonte: ' + (FONTI_KM_SEDE[datiSedeModulo.fonte || 'manuale'] || datiSedeModulo.fonte) +
      (!percorsoCambiato && s.km_calcolato_il && datiSedeModulo.fonte === s.km_fonte ? ' · calcolati il ' + fd(String(s.km_calcolato_il).slice(0, 10)) : '');
  }
  const box = ge('ds-avvisi');
  if (!box) return;
  const km = numeroDatiSede(v('ds-km'));
  const avvisi = [];
  if (km !== null && !isNaN(km)) {
    const soglia = regolaDatiSede('sede_da_verificare_oltre_km', 100);
    const sedi = typeof sediSchedaCliente !== 'undefined' ? sediSchedaCliente : [];
    if (km > soglia && sedeUgualeLegale(datiSedeModulo.sede, sedi)) {
      avvisi.push('Sede uguale alla sede legale a più di ' + numeroIt(soglia) + ' km: forse è l\'indirizzo della sede legale e non quello dell\'intervento. Va nella lista «Sedi da verificare» finché qualcuno non spunta «Ho controllato il percorso».');
    }
    const controllo = regolaDatiSede('controllo_km_oltre', 150);
    if (km > controllo) avvisi.push('Oltre ' + numeroIt(controllo) + ' km: la trasferta la controlla Acquisti, come sempre.');
    const oltre = typeof regolaUscita === 'function' ? regolaUscita('pedaggio_oltre_km') : 30;
    const perKm = typeof regolaUscita === 'function' ? regolaUscita('pedaggio_euro_km') : 0.06;
    if (numeroDatiSede(v('ds-pedaggi')) === null && km > oltre) {
      avvisi.push(ROLE === 'rappresentante'
        ? 'Pedaggi vuoti: il diritto di uscita usa la stima delle Regole. Se li conosci, scrivili.'
        : 'Pedaggi vuoti: il diritto di uscita usa quelli di riserva (' + numeroIt(perKm) + ' €/km oltre ' + numeroIt(oltre) + ' km, circa ' +
          euro(perKm * 2 * (km - oltre)) + ' andata e ritorno). Se li conosci, scrivili.');
    }
  }
  if (datiSedeModulo.sede && !String(datiSedeModulo.sede.via || '').trim()) {
    avvisi.push('La sede non ha la via: il percorso arriva al centro del comune. Completa l\'indirizzo nel cliente o segna la sede come provvisoria.');
  }
  box.innerHTML = avvisi.map(function(t) { return '<div class="al2 w" style="font-size:12px;margin:4px 0">⚠️ ' + esc(t) + '</div>'; }).join('');
}

// Edge Function percorso (chiave del servizio solo nei suoi segreti)
async function calcolaPercorsoSede() {
  const esito = ge('ds-esito-mappe');
  const btn = ge('ds-calcola');
  if (!datiSedeModulo.sede || !esito) return;
  if (btn) { btn.disabled = true; btn.textContent = 'Calcolo…'; }
  esito.innerHTML = '';
  let dati = null, messaggio = '';
  try {
    const r = await db.functions.invoke('percorso', { body: { sede_id: datiSedeModulo.sede.id, base_id: v('ds-base') || null } });
    if (r.error) {
      try {
        const corpo = r.error.context && typeof r.error.context.json === 'function' ? await r.error.context.json() : null;
        messaggio = corpo && corpo.errore ? corpo.errore : '';
      } catch (e) { messaggio = ''; }
    } else {
      dati = r.data;
    }
  } catch (e) { dati = null; }
  if (btn) { btn.disabled = false; btn.textContent = '🗺️ Calcola dalle mappe'; }
  if (!dati || !isFinite(Number(dati.km))) {
    esito.innerHTML = '<div class="al2 w ds-ripiego" style="font-size:12px;margin-bottom:8px">⚠️ ' + esc(messaggio || 'Servizio di mappe non disponibile') +
      '. Apri il percorso con <b>🔗 Apri il percorso</b>, scrivi km e minuti (solo andata) e salva: risulterai «verificato da». Niente è cambiato.</div>';
    return;
  }
  ge('ds-km').value = String(dati.km).replace('.', ',');
  ge('ds-min').value = String(dati.durata_min);
  if (dati.link) ge('ds-link').value = dati.link;
  if (dati.provvisoria) ge('ds-provvisoria').checked = true;
  datiSedeModulo.fonte = dati.servizio === 'google' ? 'google' : 'openrouteservice';
  datiSedeCambiati(false);
  esito.innerHTML = '<div class="al2 ok" style="font-size:12px;margin-bottom:8px">✓ Percorso più veloce: ' + esc(numeroIt(dati.km)) + ' km, ' + esc(minutiTesto(dati.durata_min)) +
    ' (solo andata). Controlla e premi 💾 Salva.' + (dati.provvisoria ? ' La sede è stata trovata solo al centro del comune: è segnata provvisoria.' : '') + '</div>';
}

async function salvaDatiSede() {
  const s = datiSedeModulo.sede;
  if (!s || !puoDatiSede()) return;
  const numeri = [['ds-km', 'i km'], ['ds-min', 'i minuti'], ['ds-pedaggi', 'i pedaggi'], ['ds-ztl-euro', 'la ZTL'],
    ['ds-parcheggio', 'il parcheggio'], ['ds-badge', 'i minuti del badge'], ['ds-tecnici', 'i tecnici minimi']];
  const sbagliato = numeri.find(function(c) { return isNaN(numeroDatiSede(v(c[0]))); });
  if (sbagliato) { toast('Scrivi ' + sbagliato[1] + ' con un numero (es. 12 o 12,5)', 'err'); return; }
  const km = numeroDatiSede(v('ds-km')), min = numeroDatiSede(v('ds-min'));
  if ((km === null) !== (min === null)) { toast('Scrivi insieme i km e i minuti di viaggio (solo andata)', 'err'); return; }
  const link = String(v('ds-link') || '').trim();
  if (link && !/^https:\/\//i.test(link)) { toast('Il link al percorso deve iniziare con https://', 'err'); return; }
  const dati = {
    km_base: km, durata_base_min: min, pedaggi_euro: numeroDatiSede(v('ds-pedaggi')),
    base_id: v('ds-base') || null, km_fonte: km === null ? null : (datiSedeModulo.fonte || 'manuale'), km_link: link || null,
    verificato: !!(ge('ds-verifica') && ge('ds-verifica').checked),
    sede_provvisoria: !!ge('ds-provvisoria').checked, zona_giro: v('ds-zona') || null,
    accesso_ztl: !!ge('ds-ztl').checked, accesso_ztl_euro: numeroDatiSede(v('ds-ztl-euro')),
    accesso_parcheggio_euro: numeroDatiSede(v('ds-parcheggio')), accesso_badge_min: numeroDatiSede(v('ds-badge')),
    accesso_accompagnatore: !!ge('ds-accompagnatore').checked, accesso_fasce_orarie: String(v('ds-fasce') || '').trim() || null,
    accesso_tecnici_minimi: numeroDatiSede(v('ds-tecnici')), accesso_quota_piano: String(v('ds-quota') || '').trim() || null,
    accesso_note: String(v('ds-note') || '').trim() || null
  };
  const btn = ge('ds-salva');
  if (btn) btn.disabled = true;
  const { error } = await db.rpc('salva_dati_sede', { p_sede_id: s.id, p_dati: dati });
  if (btn) btn.disabled = false;
  if (error) { toast('Dati della sede non salvati: ' + error.message, 'err'); return; }
  closeM('m-dati-sede');
  toast('Dati della sede salvati ✓', 'ok');
  // riga aggiornata nella scheda del cliente (se aperta)
  const { data: nuova } = await db.from('sedi_cliente').select('*').eq('id', s.id).maybeSingle();
  if (nuova && typeof sediSchedaCliente !== 'undefined') {
    const i = sediSchedaCliente.findIndex(function(x) { return x.id === nuova.id; });
    if (i >= 0) sediSchedaCliente[i] = nuova;
    caricaDatiSediCliente(nuova.cliente_id);
  }
  if (ge('m-sedi-da-verificare') && ge('m-sedi-da-verificare').classList.contains('on')) apriSediDaVerificare();
}

// ── Pagina Clienti: «📍 Sedi da verificare» ─────────────────────────────
function mostraBottoneSediDaVerificare() {
  const nuovo = ge('btn-nuovo-cliente');
  let b = ge('btn-sedi-da-verificare');
  if (!puoDatiSede()) { if (b) b.style.display = 'none'; return; }
  if (!b && nuovo && nuovo.parentNode) {
    b = document.createElement('button');
    b.className = 'btn';
    b.id = 'btn-sedi-da-verificare';
    b.type = 'button';
    b.textContent = '📍 Sedi da verificare';
    b.title = 'Sedi provvisorie e sedi uguali alla sede legale lontane: km e indirizzo da controllare';
    b.style.marginRight = '8px';
    b.onclick = function() { apriSediDaVerificare(); };
    const box = document.createElement('div');
    box.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end';
    nuovo.parentNode.insertBefore(box, nuovo);
    box.appendChild(b);
    box.appendChild(nuovo);
  }
  if (b) b.style.display = '';
}

const MOTIVI_SEDE_DA_VERIFICARE = {
  provvisoria: 'provvisoria: trovata solo al centro del comune',
  uguale_legale_oltre_soglia: 'uguale alla sede legale e lontana'
};

async function apriSediDaVerificare() {
  if (!puoDatiSede()) return;
  let el = ge('m-sedi-da-verificare');
  if (!el) {
    el = document.createElement('div');
    el.className = 'mbg';
    el.id = 'm-sedi-da-verificare';
    document.body.appendChild(el);
  }
  el.innerHTML = '<div class="modal" style="max-width:620px"><button class="x" onclick="closeM(\'m-sedi-da-verificare\')">×</button>' +
    '<h3>📍 Sedi da verificare</h3><div id="sdv-lista"><div class="load">Caricamento...</div></div></div>';
  openM('m-sedi-da-verificare');
  const { data, error } = await db.rpc('sedi_da_verificare');
  const box = ge('sdv-lista');
  if (!box) return;
  if (error) { box.innerHTML = '<div class="al2 e">Elenco non letto: ' + esc(error.message) + '</div>'; return; }
  const soglia = regolaDatiSede('sede_da_verificare_oltre_km', 100);
  const intro = '<div style="font-size:12px;color:var(--m);margin-bottom:8px">Sedi provvisorie e sedi uguali alla sede legale a più di ' + esc(numeroIt(soglia)) +
    ' km, non ancora verificate. Apri i dati della sede, controlla l\'indirizzo e il percorso e spunta «Ho controllato il percorso».</div>';
  if (!data || !data.length) { box.innerHTML = intro + '<div class="empty">✅ Nessuna sede da verificare</div>'; return; }
  box.innerHTML = intro + listaCorta(data.map(function(r) {
    return '<div class="sdv-riga" style="padding:8px 0;border-bottom:1px solid var(--b)">' +
      '<div style="font-size:13px"><b>' + esc(r.ragione_sociale || '—') + '</b> · ' + esc((r.tipo || 'sede').toUpperCase() + (r.nome ? ' — ' + r.nome : '')) + '</div>' +
      '<div style="font-size:12px;color:var(--m)">' + esc([r.indirizzo, r.citta].filter(Boolean).join(', ') || '—') +
        (r.km_base !== null && r.km_base !== undefined ? ' · ' + esc(numeroIt(r.km_base)) + ' km' : '') + '</div>' +
      '<div style="font-size:12px;color:var(--a)">⚠️ ' + esc(MOTIVI_SEDE_DA_VERIFICARE[r.motivo] || r.motivo) + '</div>' +
      '<div style="display:flex;gap:6px;margin-top:4px;flex-wrap:wrap">' +
        '<button type="button" class="btn sm" data-sede="' + esc(r.sede_id) + '" onclick="apriDatiSede(this.dataset.sede)">📍 Dati della sede</button>' +
        '<button type="button" class="btn sm" data-cli="' + esc(r.cliente_id) + '" onclick="closeM(\'m-sedi-da-verificare\');openClienteDetail(this.dataset.cli)">Apri il cliente</button>' +
      '</div></div>';
  }), 5);
}

if (typeof loadCli === 'function') {
  const loadCliPrimaDatiSede = loadCli;
  // eslint-disable-next-line no-global-assign
  loadCli = async function() {
    const r = await loadCliPrimaDatiSede.apply(this, arguments);
    try { mostraBottoneSediDaVerificare(); } catch (e) { console.warn('Sedi da verificare:', e); }
    return r;
  };
}

// ── Diritto di uscita (js/139): sede del preventivo, pedaggi e accesso ─
if (typeof apriDirittoUscita === 'function') {
  const apriDirittoUscitaPrimaDatiSede = apriDirittoUscita;
  // eslint-disable-next-line no-global-assign
  apriDirittoUscita = async function(opzioni) {
    const o = Object.assign({}, opzioni || {});
    // dal preventivo: il menu delle sedi del cliente (con i km salvati)
    if (datiSedePronti() && o.origine === 'preventivo' && !o.clienteId &&
        typeof currentPreventivoId !== 'undefined' && currentPreventivoId) {
      try {
        const { data } = await db.from('preventivi').select('cliente_id').eq('id', currentPreventivoId).maybeSingle();
        if (data && data.cliente_id) o.clienteId = data.cliente_id;
      } catch (e) { console.warn('Cliente del preventivo:', e); }
    }
    return apriDirittoUscitaPrimaDatiSede.call(this, o);
  };
}
if (typeof sedeDirittoUscitaScelta === 'function') {
  const sedeDirittoUscitaSceltaPrimaDatiSede = sedeDirittoUscitaScelta;
  // eslint-disable-next-line no-global-assign
  sedeDirittoUscitaScelta = function() {
    const r = sedeDirittoUscitaSceltaPrimaDatiSede.apply(this, arguments);
    try {
      if (!datiSedePronti() || typeof uscitaModulo === 'undefined') return r;
      const s = uscitaModulo.sedi.find(function(x) { return x.id === ge('du-sede').value; });
      if (!s || !('km_base' in s)) return r;
      let cambiato = false;
      if (s.pedaggi_euro !== null && s.pedaggi_euro !== undefined && !String(ge('du-pedaggi').value).trim()) {
        ge('du-pedaggi').value = String(s.pedaggi_euro).replace('.', ',');
        cambiato = true;
      }
      if (s.spese_accesso_euro !== null && s.spese_accesso_euro !== undefined && ['', '0'].includes(String(ge('du-spese').value).trim())) {
        ge('du-spese').value = String(s.spese_accesso_euro).replace('.', ',');
        cambiato = true;
      }
      const info = ge('du-sede-info');
      if (info && s.km_base !== null && s.km_base !== undefined) {
        info.textContent = 'Km e minuti proposti dalla sede (' + nomeBaseSede(s.base_id) + '): ' +
          (s.km_verificato_il ? 'verificati da ' + (s.km_verificato_da_nome || '—') + '.' : 'non ancora verificati, controllali.') +
          (s.sede_provvisoria ? ' Sede provvisoria.' : '') + (cambiato ? ' Pedaggi e spese di accesso dalla scheda della sede.' : '');
      } else if (info && puoDatiSede()) {
        info.textContent = 'La sede non ha ancora km e minuti salvati: scrivili qui, o salvali una volta per tutte dalla scheda del cliente (📍 Dati della sede).';
      }
      if (cambiato) aggiornaDirittoUscita();
    } catch (e) { console.warn('Dati della sede nel diritto di uscita:', e); }
    return r;
  };
}

// ── Invio del preventivo: manutenzione senza uscita, registro, cartellini ─
// SOLO AVVISO (vincolo di Erika): true = si invia.
const MANUTENZIONE_VOCE_RE = /manutenzion|controllo\s+(periodic|semestral|annual)|sorveglianz|revisione|collaud|semestral/i;
function controlloVociManutenzione(voci, tipoPreventivo) {
  const testi = (voci || []).map(function(x) { return String((x && x.descrizione) || ''); });
  const manutenzione = /manutenz/i.test(String(tipoPreventivo || '')) || testi.some(function(t) { return MANUTENZIONE_VOCE_RE.test(t); });
  if (!manutenzione) return [];
  const manca = [];
  if (!testi.some(function(t) { return /^\s*diritto di uscita/i.test(t); })) manca.push('la voce «Diritto di uscita» (🚐 Calcola uscita)');
  if (!testi.some(function(t) { return /registr[oi]/i.test(t); })) manca.push('il registro antincendio');
  if (testi.some(function(t) { return /estintor/i.test(t); }) && !testi.some(function(t) { return /cartellin/i.test(t); })) manca.push('i cartellini degli estintori');
  return manca;
}
// F16.17 (piano del 03/12: solo avviso). Sede del preventivo oltre la regola
// controllo_km_oltre (150 km) con i km NON verificati: all'invio un avviso
// (OK = invia comunque). La sede è quella scelta nelle schede del progetto
// (dati.sede_id); senza, l'unica sede del cliente. Più sedi e nessuna
// scelta: niente avviso (non si sa quale).
const memoKmSedeInvio = {};
async function avvisoKmSedePrimaInvio(preventivoId) {
  if (!datiSedePronti() || !preventivoId || !['commerciale', 'titolare'].includes(ROLE)) return true;
  try {
    const { data: p, error } = await db.from('preventivi').select('cliente_id, progetto_tecnico_id').eq('id', preventivoId).maybeSingle();
    if (error || !p || !p.cliente_id) return true;
    let ids = [];
    if (p.progetto_tecnico_id) {
      const sch = await db.from('progetti_tecnici_schede').select('dati').eq('progetto_tecnico_id', p.progetto_tecnico_id);
      (sch.data || []).forEach(function(x) { const id = x.dati && x.dati.sede_id; if (id && ids.indexOf(id) < 0) ids.push(id); });
    }
    let q = db.from('sedi_cliente').select('id, nome, citta, km_base, km_verificato_il').eq('cliente_id', p.cliente_id);
    if (ids.length) q = q.in('id', ids);
    const { data: sedi, error: e2 } = await q;
    if (e2 || !sedi || (!ids.length && sedi.length !== 1)) return true;
    const soglia = regolaDatiSede('controllo_km_oltre', 150);
    const lontane = sedi.filter(function(s) { return !s.km_verificato_il && Number(s.km_base) > soglia; });
    if (!lontane.length) return true;
    const memo = preventivoId + '|' + lontane.map(function(s) { return s.id; }).join(',');
    if (memoKmSedeInvio[memo] && Date.now() - memoKmSedeInvio[memo] < 60 * 1000) return true;
    const piu = lontane.length > 1;
    const ok = confirm('⚠️ Avviso: ' + (piu ? 'le sedi ' : 'la sede ') + lontane.map(function(s) {
      return '«' + (s.nome || s.citta || 'sede') + '» (' + numeroIt(Number(s.km_base)) + ' km)';
    }).join(', ') + (piu ? ' sono' : ' è') + ' oltre ' + numeroIt(soglia) + ' km e i km non sono ancora verificati: la trasferta va controllata.\n' +
      'Si verificano dal cliente con «📍 Dati della sede» (Ho controllato il percorso).\n\n' +
      'Non è un blocco: OK = invia comunque, Annulla = torno a controllare.');
    if (ok) memoKmSedeInvio[memo] = Date.now();
    return ok;
  } catch (e) { return true; }
}

async function avvisoVociManutenzionePrimaInvio(preventivoId) {
  if (!datiSedePronti() || !preventivoId) return true;
  try {
    const [p, voci] = await Promise.all([
      db.from('preventivi').select('tipo').eq('id', preventivoId).maybeSingle(),
      db.from('preventivi_voci').select('descrizione').eq('preventivo_id', preventivoId)
    ]);
    if (p.error || voci.error) return true;   // non letti: come prima
    const manca = controlloVociManutenzione(voci.data || [], p.data && p.data.tipo);
    if (!manca.length) return true;
    return confirm('⚠️ Avviso: è un preventivo di manutenzione e mancano ' + manca.join(', ') + '.\n\nNon è un blocco: OK = invia comunque, Annulla = torno a completarlo.');
  } catch (e) { return true; }
}
