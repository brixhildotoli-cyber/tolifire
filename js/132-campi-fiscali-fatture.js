// ── CA.9 Campi fiscali delle fatture attive (sql/308) ────────────────────
// Scelte di Erika del 03/12:
//   - nella fattura resta UNA aliquota come oggi (mfat-iva); con «Aliquote
//     diverse» ogni riga ha la sua (vuota = quella della fattura). Le fatture
//     già fatte non cambiano;
//   - in «Dati fiscali» della bozza: inversione contabile (N6.x, la mette su
//     TUTTE le righe non N1 della fattura), esigibilità IVA (immediata o differita; con lo split è la
//     scissione dei pagamenti), ritenuta del condominio (proposta per i clienti
//     condominio), trattenuta a garanzia (%);
//   - segni del cliente (scheda Fatturazione del cliente, solo segreteria e
//     titolare): condominio sostituto d'imposta, bonifico con detrazione, in
//     procedura concorsuale; lo split payment c'era già (js/45). Il
//     rappresentante li vede nella scheda del cliente e non li cambia;
//   - «Fattura contestata»: un solo segno, lo mette SOLO il titolare con il
//     motivo dalla fattura emessa (quando arriverà il motore del Regista lo
//     farà la conferma del compito R-FAT-06 e il bottone si toglie);
//   - PDF: riepilogo per aliquota e diciture di legge prese dal database
//     (fattura_importi_fiscali) per le fatture che usano i campi nuovi o del
//     2027 (Testo unico IVA); le altre escono identiche (js/45).
// Senza sql/308 (campi_fiscali_fatture_attivi) non compare niente e tutto va
// come prima.

const CF = { attivo: null, nature: null };
const RUOLI_SEGNI_FISCALI = ['titolare', 'segreteria'];
const RUOLI_VEDONO_SEGNI = ['titolare', 'segreteria', 'contabile', 'commerciale', 'rappresentante', 'informatico'];
const NATURE_INVERSIONE = ['N6.1', 'N6.2', 'N6.3', 'N6.4', 'N6.5', 'N6.6', 'N6.7', 'N6.8', 'N6.9'];
const SEGNI_CLIENTE = [
  { campo: 'condominio_ritenuta', icona: '🏢', titolo: 'Condominio sostituto d\'imposta', testo: 'trattiene la ritenuta d\'acconto sulle fatture di appalto' },
  { campo: 'bonifico_detrazione', icona: '🏦', titolo: 'Paga con bonifico per detrazione', testo: 'la banca trattiene la ritenuta sul bonifico' },
  { campo: 'in_procedura', icona: '⚖️', titolo: 'In procedura concorsuale', testo: 'niente solleciti: senti il commercialista' }
];

async function verificaCampiFiscali() {
  if (CF.attivo !== null) return CF.attivo;
  if (typeof ROLE === 'undefined' || !ROLE) return false;   // prima dell'accesso non si decide
  try {
    const { data, error } = await db.rpc('campi_fiscali_fatture_attivi');
    if (!error) CF.attivo = data === true;
    else if (error.code === 'PGRST202' || error.code === '42883') CF.attivo = false;   // sql/308 non c'è
    else { console.warn('Campi fiscali:', error.message); return false; }             // errore passeggero: si riprova
  } catch (e) { return false; }
  return CF.attivo;
}

// Descrizioni ufficiali dei codici Natura (tabella fatture_parametri_fiscali).
async function naturePerFattura() {
  if (CF.nature) return CF.nature;
  const { data } = await db.from('fatture_parametri_fiscali').select('chiave,testo').like('chiave', 'natura_%');
  const m = {};
  (data || []).forEach(function(r) { m[r.chiave.replace('natura_', '')] = r.testo; });
  CF.nature = m;
  return m;
}

function testoAliquota(n) { return String(Number(n)).replace('.', ',') + '%'; }

// Aliquota propria della riga, null = quella della fattura.
function aliquotaRiga(r) { return r && r.aliquota_iva !== null && r.aliquota_iva !== undefined && r.aliquota_iva !== '' ? Number(r.aliquota_iva) : null; }

// La fattura usa i campi nuovi? (le altre restano come prima, anche nel PDF)
function fatturaConCampiNuovi(f, righe) {
  if (!f) return false;
  return (righe || []).some(function(r) { return aliquotaRiga(r) !== null || /^N6/.test(r.natura_iva || ''); }) ||
    f.ritenuta_aliquota !== null && f.ritenuta_aliquota !== undefined ||
    f.garanzia_pct !== null && f.garanzia_pct !== undefined || f.esigibilita_iva === 'D';
}

// ── Bozza: stato fiscale in fatBozza ─────────────────────────────────────
async function preparaFiscaliBozza() {
  const b = fatBozza;
  if (!b || !(await verificaCampiFiscali()) || fatBozza !== b) return;
  const f = b.fattura || null;
  const { data: c } = await db.from('clienti').select('split_payment,condominio_ritenuta,bonifico_detrazione,in_procedura').eq('id', b.clienteId).maybeSingle();
  if (fatBozza !== b) return;
  b.clienteFiscale = c || {};
  b.inversione = null;
  (b.righe || []).forEach(function(r) {
    if (/^N6/.test(r.natura_iva || '')) { b.inversione = b.inversione || r.natura_iva; r.natura_iva = null; }
    r.aliquota_iva = aliquotaRiga(r);
  });
  b.aliquoteDiverse = (b.righe || []).some(function(r) { return aliquotaRiga(r) !== null; });
  b.esigibilita = f && f.esigibilita_iva === 'D' ? 'D' : 'I';
  b.garanzia = f && f.garanzia_pct !== null && f.garanzia_pct !== undefined ? Number(f.garanzia_pct) : null;
  b.ritenuta = f ? f.ritenuta_aliquota !== null && f.ritenuta_aliquota !== undefined : !!(c && c.condominio_ritenuta);
  b.fiscaliPronti = true;
  disegnaFattura();
}

const apriBozzaDaSchedaPrimaFiscali = apriBozzaDaScheda;
apriBozzaDaScheda = async function() {
  const r = await apriBozzaDaSchedaPrimaFiscali.apply(this, arguments);
  try { if (fatBozza && !fatBozza.id) await preparaFiscaliBozza(); } catch (e) { console.warn('Campi fiscali (bozza nuova):', e); }
  return r;
};

const apriFatturaPrimaFiscali = apriFattura;
apriFattura = async function() {
  const r = await apriFatturaPrimaFiscali.apply(this, arguments);
  try { if (fatBozza && fatBozza.id) await preparaFiscaliBozza(); } catch (e) { console.warn('Campi fiscali (fattura):', e); }
  return r;
};

// Totali come li calcola il database (fatture_aggrega_totali di sql/308).
function totaliFiscaliBozza(b) {
  const ivaPerc = Number(v('mfat-iva')) || 0;
  const split = !!(ivaN1SplitAttivi && b.split);
  const gruppi = {};
  let imp = 0, es = 0, rev = 0;
  b.righe.filter(function(r) { return r.incl; }).forEach(function(r) {
    const t = totaleRigaBozza(r);
    if (r.natura_iva === 'N1') { es += t; return; }
    if (b.inversione) { rev += t; imp += t; return; }
    const a = b.aliquoteDiverse && aliquotaRiga(r) !== null ? aliquotaRiga(r) : ivaPerc;
    gruppi[a] = (gruppi[a] || 0) + t;
    imp += t;
  });
  imp = arrotonda2(imp); es = arrotonda2(es); rev = arrotonda2(rev);
  const aliquote = Object.keys(gruppi).map(Number).sort(function(x, y) { return y - x; });
  let iva = 0;
  const riep = aliquote.map(function(a) { const i = arrotonda2(arrotonda2(gruppi[a]) * a / 100); iva += i; return { aliquota: a, imponibile: arrotonda2(gruppi[a]), imposta: i }; });
  iva = arrotonda2(iva);
  const ritPerc = b.ritenuta ? (b.ritenutaPerc || null) : null;
  const rit = ritPerc ? arrotonda2(imp * ritPerc / 100) : 0;
  const doc = arrotonda2(imp + es + iva);
  const tot = arrotonda2(imp + es + (split ? 0 : iva) - rit);
  const gar = b.garanzia ? arrotonda2((doc - (split ? iva : 0)) * b.garanzia / 100) : 0;
  return { riep: riep, imp: imp, es: es, rev: rev, iva: iva, doc: doc, tot: tot, rit: rit, ritPerc: ritPerc, gar: gar, split: split };
}

const aggiornaTotaliFatturaPrimaFiscali = aggiornaTotaliFattura;
aggiornaTotaliFattura = function() {
  const b = fatBozza;
  if (!b || !CF.attivo || !b.fiscaliPronti || !b.modificabile ||
      !(b.aliquoteDiverse || b.inversione || b.ritenuta || b.garanzia || b.esigibilita === 'D')) {
    return aggiornaTotaliFatturaPrimaFiscali.apply(this, arguments);
  }
  const el = ge('mfat-totali');
  if (!el) return;
  const t = totaliFiscaliBozza(b);
  const riga = function(a, c, stile) { return '<div style="display:flex;justify-content:space-between;gap:8px;font-size:13px' + (stile || '') + '"><span>' + a + '</span><span>' + esc(euroBuono(c)) + '</span></div>'; };
  let html = '';
  t.riep.forEach(function(g) {
    html += riga('Imponibile al ' + esc(testoAliquota(g.aliquota)), g.imponibile) +
      riga('IVA ' + esc(testoAliquota(g.aliquota)) + (t.split ? ' (split payment: la versa il cliente)' : (b.esigibilita === 'D' ? ' (esigibilità differita)' : '')), g.imposta);
  });
  if (t.rev) html += riga('Inversione contabile ' + esc(b.inversione) + ' (senza IVA: la versa il cliente)', t.rev);
  if (t.es) html += riga('Escluse dall\'IVA (N1, art. 15)', t.es);
  html += riga('Totale documento', t.doc, ';margin-top:4px');
  if (t.rit) html += riga('Ritenuta del condominio ' + esc(testoAliquota(t.ritPerc)), -t.rit);
  html += riga((t.split || t.rit) ? 'Netto a pagare' : 'Totale', t.tot, ';font-size:15px;font-weight:700;margin-top:4px');
  if (t.gar) html += riga('Di cui trattenuto a garanzia (' + esc(testoAliquota(b.garanzia)) + '), arriva dopo', t.gar, ';color:var(--m)');
  if (b.ritenuta && !t.ritPerc) html += '<div class="al2 w" style="margin-top:6px;font-size:12px">Percentuale della ritenuta non letta: la mette il database al salvataggio.</div>';
  html += '<div style="font-size:11px;color:var(--m);margin-top:4px">I totali definitivi li calcola il database al salvataggio.</div>';
  el.innerHTML = html;
};

// Righe: colonna dell'aliquota con «Aliquote diverse».
const disegnaRigheFatturaPrimaFiscali = disegnaRigheFattura;
disegnaRigheFattura = function() {
  const r = disegnaRigheFatturaPrimaFiscali.apply(this, arguments);
  try { decoraRigheFiscali(); } catch (e) { console.warn('Aliquote per riga:', e); }
  return r;
};

function decoraRigheFiscali() {
  const b = fatBozza;
  const el = ge('mfat-righe');
  if (!b || !el || !CF.attivo || !b.fiscaliPronti) return;
  const carte = Array.from(el.children);
  if (carte.length !== b.righe.length) return;
  b.righe.forEach(function(r, i) {
    const carta = carte[i];
    if (!carta || carta.querySelector('[data-cf-aliquota]')) return;
    const box = document.createElement('div');
    box.setAttribute('data-cf-aliquota', i);
    box.style.cssText = 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:12px;margin-top:6px';
    if (r.natura_iva === 'N1') return;
    if (b.inversione) {
      box.innerHTML = '<span class="bx bwarn" style="font-size:10px">' + esc(b.inversione) + ' inversione contabile: senza IVA</span>';
    } else if (b.aliquoteDiverse && b.modificabile && !r.bloccata) {
      const ivaFattura = Number(v('mfat-iva')) || 0;
      box.innerHTML = '<span style="color:var(--m)">Aliquota IVA della riga</span><select style="width:auto;font-size:12px" onchange="cambiaAliquotaRiga(' + i + ',this.value)">' +
        '<option value=""' + (aliquotaRiga(r) === null ? ' selected' : '') + '>come la fattura (' + esc(testoAliquota(ivaFattura)) + ')</option>' +
        ALIQUOTE_IVA.map(function(a) { return '<option value="' + a + '"' + (aliquotaRiga(r) === a ? ' selected' : '') + '>' + a + '%</option>'; }).join('') +
        '</select>';
    } else if (aliquotaRiga(r) !== null) {
      box.innerHTML = '<span class="bx bblue" style="font-size:10px">IVA ' + esc(testoAliquota(aliquotaRiga(r))) + '</span>';
    } else return;
    carta.appendChild(box);
  });
}

function cambiaAliquotaRiga(i, valore) {
  const r = fatBozza && fatBozza.righe[i];
  if (!r) return;
  r.aliquota_iva = valore === '' ? null : Number(valore);
  aggiornaTotaliFattura();
}

// Riquadro «Dati fiscali» sotto l'aliquota della fattura.
const disegnaFatturaPrimaFiscali = disegnaFattura;
disegnaFattura = function() {
  const r = disegnaFatturaPrimaFiscali.apply(this, arguments);
  try { disegnaDatiFiscali(); } catch (e) { console.warn('Dati fiscali:', e); }
  return r;
};

function boxDatiFiscali() {
  let box = ge('mfat-fiscali');
  if (box) return box;
  const iva = ge('mfat-iva');
  if (!iva || !iva.parentElement) return null;
  box = document.createElement('div');
  box.id = 'mfat-fiscali';
  box.style.cssText = 'margin-top:8px;font-size:12px';
  iva.parentElement.appendChild(box);
  return box;
}

function disegnaDatiFiscali() {
  const b = fatBozza;
  const box = boxDatiFiscali();
  if (!box) return;
  if (!b || !CF.attivo || !b.fiscaliPronti) { box.innerHTML = ''; return; }
  if (!b.modificabile) { box.innerHTML = ''; disegnaFiscaliLettura(b).catch(function(e) { console.warn('Dati fiscali della fattura:', e); }); return; }
  const c = b.clienteFiscale || {};
  const split = !!(ivaN1SplitAttivi && b.split);
  let html = '<button class="btn sm" type="button" style="margin-bottom:6px" onclick="cambiaAliquoteDiverse()">' +
    (b.aliquoteDiverse ? '↩️ Una sola aliquota' : '➕ Aliquote diverse') + '</button>';
  html += '<details' + (b.inversione || b.ritenuta || b.garanzia || b.esigibilita === 'D' ? ' open' : '') + ' style="background:var(--bg);border-radius:var(--rs);padding:6px 8px">' +
    '<summary style="cursor:pointer;font-weight:600">🧾 Dati fiscali</summary>';
  html += '<label style="display:block;margin:6px 0 2px">IVA delle righe</label><select id="mfat-cf-inversione" style="width:100%;font-size:12px" onchange="cambiaInversioneFattura(this.value)">' +
    '<option value="">Con IVA (normale)</option>' +
    NATURE_INVERSIONE.map(function(n) { return '<option value="' + n + '"' + (b.inversione === n ? ' selected' : '') + '>' + esc(n + ' ' + ((CF.nature && CF.nature[n]) || 'Inversione contabile')) + '</option>'; }).join('') +
    '</select>';
  if (b.inversione && split) html += '<div class="al2 e" style="margin:4px 0;font-size:12px">Con l\'inversione contabile non c\'è lo split payment: togli una delle due.</div>';
  html += '<label style="display:block;margin:6px 0 2px">Esigibilità IVA</label>' +
    (split ? '<div>Scissione dei pagamenti (viene dallo split payment)</div>'
      : '<select id="mfat-cf-esigibilita" style="width:100%;font-size:12px" onchange="fatBozza.esigibilita=this.value;aggiornaTotaliFattura()">' +
        '<option value="I"' + (b.esigibilita !== 'D' ? ' selected' : '') + '>Immediata</option>' +
        '<option value="D"' + (b.esigibilita === 'D' ? ' selected' : '') + '>Differita (chiedi prima al commercialista)</option></select>');
  if (c.condominio_ritenuta || b.ritenuta) {
    html += '<label style="display:flex;align-items:flex-start;gap:6px;margin:8px 0 0;cursor:pointer"><input type="checkbox" id="mfat-cf-ritenuta" style="width:auto;margin-top:2px"' + (b.ritenuta ? ' checked' : '') +
      ' onchange="fatBozza.ritenuta=this.checked;aggiornaTotaliFattura()"> <span><b>Ritenuta del condominio</b>: il cliente è un condominio e questa fattura è un appalto di opere o servizi (togli la spunta per una vendita)</span></label>';
  }
  html += '<label style="display:block;margin:8px 0 2px">Trattenuta a garanzia del contratto (%)</label>' +
    '<input type="text" id="mfat-cf-garanzia" inputmode="decimal" placeholder="vuota = nessuna" value="' + (b.garanzia ? esc(String(b.garanzia).replace('.', ',')) : '') + '" style="width:100%" oninput="cambiaGaranziaFattura(this.value)">';
  if (c.bonifico_detrazione) html += '<div class="al2 i" style="margin-top:6px;font-size:12px">🏦 Il cliente paga con bonifico per detrazione: la banca trattiene la ritenuta.</div>';
  if (c.in_procedura) html += '<div class="al2 w" style="margin-top:6px;font-size:12px">⚖️ Cliente in procedura concorsuale: senti il commercialista prima di emettere.</div>';
  html += '</details>';
  box.innerHTML = html;
  if (b.ritenuta && !b.ritenutaPerc) leggiPercentualeRitenuta();
  aggiornaTotaliFattura();
}

async function leggiPercentualeRitenuta() {
  const b = fatBozza;
  const { data } = await db.from('fatture_parametri_fiscali').select('numero,valido_dal,valido_al').eq('chiave', 'ritenuta_condominio_pct');
  const oggi = dataLocaleISO();
  const p = (data || []).find(function(x) { return x.valido_dal <= oggi && (!x.valido_al || x.valido_al >= oggi); });
  if (fatBozza !== b || !p) return;
  b.ritenutaPerc = Number(p.numero);
  aggiornaTotaliFattura();
}

function cambiaAliquoteDiverse() {
  const b = fatBozza;
  if (!b || !b.modificabile) return;
  if (b.aliquoteDiverse && b.righe.some(function(r) { return aliquotaRiga(r) !== null; }) &&
      !confirm('Tornare a una sola aliquota? Le aliquote scelte riga per riga si tolgono.')) return;
  b.aliquoteDiverse = !b.aliquoteDiverse;
  if (!b.aliquoteDiverse) b.righe.forEach(function(r) { r.aliquota_iva = null; });
  disegnaFattura();
}

function cambiaInversioneFattura(valore) {
  const b = fatBozza;
  if (!b) return;
  b.inversione = valore || null;
  disegnaFattura();
}

function cambiaGaranziaFattura(valore) {
  const b = fatBozza;
  if (!b) return;
  const n = numeroDaCampo(valore);
  b.garanzia = isNaN(n) || n === 0 ? null : n;
  aggiornaTotaliFattura();
}

// Chiamata da salvaBozzaFattura (js/43) prima di salvare: aggiunge aliquote,
// inversione contabile e dati fiscali. false = non salvare (errore mostrato).
async function campiFiscaliBozza(parametri, scelte) {
  const b = fatBozza;
  if (!b || !(await verificaCampiFiscali()) || !b.fiscaliPronti) return true;
  if (b.inversione && parametri.p_split_payment) { erroreFattura('Con l\'inversione contabile non c\'è lo split payment: togli una delle due.'); return false; }
  if (b.garanzia !== null && (isNaN(b.garanzia) || b.garanzia <= 0 || b.garanzia > 100)) { erroreFattura('La trattenuta a garanzia va da 0 a 100 (vuota = nessuna).'); return false; }
  parametri.p_righe.forEach(function(x, k) {
    const r = scelte[k];
    if (x.natura_iva === 'N1') return;
    if (b.inversione) { x.natura_iva = b.inversione; return; }
    if (b.aliquoteDiverse && aliquotaRiga(r) !== null) x.aliquota_iva = aliquotaRiga(r);
  });
  if (!Object.prototype.hasOwnProperty.call(parametri, 'p_split_payment')) parametri.p_split_payment = !!b.split;
  parametri.p_fiscali = { esigibilita: b.esigibilita === 'D' ? 'D' : 'I', garanzia_pct: b.garanzia || null, ritenuta_condominio: !!b.ritenuta };
  return true;
}

// ── Fattura emessa: riepilogo per aliquota, stato SDI, contestata ────────
async function disegnaFiscaliLettura(b) {
  const box = ge('mfat-fiscali');
  const f = b.fattura;
  if (!box || !f || !f.id) return;
  const { data: x, error } = await db.rpc('fattura_importi_fiscali', { p_fattura_id: f.id });
  if (fatBozza !== b) return;
  if (error || !x) { box.innerHTML = ''; return; }
  let html = '';
  if ((x.riepilogo || []).length > 1 || fatturaConCampiNuovi(f, b.righe) || b.inversione) {
    html += '<div style="background:var(--bg);border-radius:var(--rs);padding:6px 8px;margin-bottom:6px"><b>Riepilogo IVA</b>' +
      (x.riepilogo || []).map(function(g) {
        return '<div style="display:flex;justify-content:space-between;gap:8px"><span>' + (g.natura ? esc(g.natura) : 'Al ' + esc(testoAliquota(g.aliquota))) + '</span><span>' +
          esc(euroBuono(g.imponibile)) + (g.natura ? '' : ' + IVA ' + esc(euroBuono(g.imposta))) + '</span></div>';
      }).join('') +
      (Number(x.ritenuta) ? '<div style="display:flex;justify-content:space-between;gap:8px"><span>Ritenuta ' + esc(testoAliquota(x.ritenuta_aliquota)) + '</span><span>− ' + esc(euroBuono(x.ritenuta)) + '</span></div>' : '') +
      (Number(x.garanzia_trattenuta) ? '<div style="display:flex;justify-content:space-between;gap:8px;color:var(--m)"><span>Trattenuta a garanzia ' + esc(testoAliquota(x.garanzia_pct)) + '</span><span>' + esc(euroBuono(x.garanzia_trattenuta)) + '</span></div>' : '') +
      (x.esigibilita_iva === 'D' ? '<div>IVA ad esigibilità differita</div>' : '') + '</div>';
  }
  if (f.stato_sdi) html += '<div style="margin-bottom:6px">📨 Stato SDI: <b>' + esc(f.stato_sdi) + '</b>' + (f.stato_sdi_il ? ' del ' + esc(fd(dataLocaleISO(new Date(f.stato_sdi_il)))) : '') + '</div>';
  if (f.contestata) {
    html += '<div class="al2 e" style="margin-bottom:6px">⚠️ <b>Fattura contestata</b>: ' + esc(f.contestata_motivo || '') +
      (f.contestata_da_nome ? ' <span style="color:var(--m)">(' + esc(f.contestata_da_nome) + (f.contestata_il ? ', ' + esc(fd(dataLocaleISO(new Date(f.contestata_il)))) : '') + ')</span>' : '') + '</div>';
  }
  if (ROLE === 'titolare' && f.tipo_documento === 'fattura' && f.stato === 'emessa') {
    html += '<div id="mfat-cf-contestata"><button class="btn sm" type="button" onclick="apriContestataFattura()">' + (f.contestata ? '✅ Togli «contestata»' : '⚠️ Segna contestata') + '</button></div>';
  }
  box.innerHTML = html;
}

function apriContestataFattura() {
  const b = fatBozza;
  const el = ge('mfat-cf-contestata');
  if (!b || !b.fattura || !el) return;
  const togli = !!b.fattura.contestata;
  el.innerHTML = '<div style="background:var(--bg);border-radius:var(--rs);padding:8px">' +
    '<label style="display:block;margin-bottom:4px">' + (togli ? 'Perché non è più contestata?' : 'Motivo della contestazione (lo leggono segreteria e rappresentante)') + '</label>' +
    '<textarea id="mfat-cf-motivo" rows="2" maxlength="500" style="width:100%"></textarea>' +
    '<div id="mfat-cf-errore" class="al2 e" style="display:none;margin-top:6px"></div>' +
    '<div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap"><button class="btn sm" type="button" onclick="disegnaFattura()">Annulla</button>' +
    '<button class="btn sm p" type="button" id="mfat-cf-conferma" onclick="confermaContestataFattura(' + (togli ? 'false' : 'true') + ')">' + (togli ? '✅ Togli «contestata»' : '⚠️ Segna contestata') + '</button></div></div>';
  ge('mfat-cf-motivo').focus();
}

async function confermaContestataFattura(contestata) {
  const b = fatBozza;
  if (!b || !b.fattura) return;
  const motivo = (v('mfat-cf-motivo') || '').trim();
  const er = ge('mfat-cf-errore');
  if (motivo.length < 3) { er.textContent = 'Scrivi il motivo (almeno 3 caratteri).'; er.style.display = 'block'; return; }
  const btn = ge('mfat-cf-conferma');
  if (btn) btn.disabled = true;
  const { error } = await db.rpc('segna_fattura_contestata', { p_fattura_id: b.fattura.id, p_contestata: contestata, p_motivo: motivo });
  if (error) { if (btn) btn.disabled = false; er.textContent = 'Non salvato: ' + (error.message || 'errore'); er.style.display = 'block'; return; }
  toast(contestata ? 'Fattura segnata contestata ✓' : 'Contestazione tolta ✓', 'ok');
  await apriFattura(b.fattura.id);
}

// ── PDF (js/45): riepilogo per aliquota e diciture dal database ──────────
// null = PDF di prima, identico (fatture senza i campi nuovi e del 2026).
async function datiFiscaliPdf(f, righe) {
  if (!f || !(await verificaCampiFiscali())) return null;
  const esente = Number(f.totale_esente) || 0;
  const del2027 = String(f.data_emissione || '') >= '2027-01-01';
  if (!fatturaConCampiNuovi(f, righe) && !(del2027 && (f.split_payment || esente))) return null;
  const { data: x, error } = await db.rpc('fattura_importi_fiscali', { p_fattura_id: f.id });
  if (error || !x) return { errore: 'Dati fiscali non leggibili: ' + ((error && error.message) || 'fattura non trovata') };
  const segn = x.segnalazioni || [];
  if (segn.indexOf('totali_diversi') >= 0) return { errore: 'I totali della fattura non tornano con il riepilogo IVA: senti la programmatrice prima di mandare il PDF' };
  const manca = segn.filter(function(s) { return /^manca_/.test(s); });
  if (manca.length) return { errore: 'Manca una dicitura di legge nei valori fiscali (' + manca.join(', ') + '): il PDF non si fa' };
  const nc = f.tipo_documento === 'nota_credito';
  const split = !!x.split_payment;
  const piuAliquote = Number(x.aliquote) > 1;
  const totali = [];
  (x.riepilogo || []).forEach(function(g) {
    if (g.natura === 'N1') totali.push(['Escluse art. 15 (N1)', euroPreventivo(g.imponibile)]);
    else if (g.natura) totali.push(['Inversione contabile ' + g.natura, euroPreventivo(g.imponibile)]);
    else {
      totali.push(['Imponibile al ' + testoAliquota(g.aliquota), euroPreventivo(g.imponibile)]);
      totali.push(['IVA ' + testoAliquota(g.aliquota) + (split ? ' (scissione pagamenti)' : (g.esigibilita === 'D' ? ' (esigibilità differita)' : '')), euroPreventivo(g.imposta)]);
    }
  });
  totali.push(['Totale documento', euroPreventivo(x.totale_documento)]);
  if (Number(x.iva_split)) totali.push(['IVA versata dal cliente', '- ' + euroPreventivo(x.iva_split)]);
  if (Number(x.ritenuta)) totali.push(['Ritenuta d\'acconto ' + testoAliquota(x.ritenuta_aliquota), '- ' + euroPreventivo(x.ritenuta)]);
  totali.push([nc ? 'Netto della nota di credito' : 'Netto a pagare', euroPreventivo(f.totale)]);
  const diciture = [];
  (x.diciture || []).forEach(function(d) {
    if (d.tipo === 'scissione_pagamenti') diciture.push('Operazione con «' + d.testo + '»' + (d.norma ? ' (' + d.norma + ')' : '') + ': l\'IVA è versata dal cliente.');
    else if (d.tipo === 'inversione_contabile') diciture.push('Operazione senza addebito d\'imposta: «' + d.testo + '» (' + d.natura + ' ' + (d.descrizione || '') + (d.norma ? '; ' + d.norma : '') + ').');
    else if (d.tipo === 'escluse') diciture.push('Le righe N1 sono escluse dalla base imponibile' + (d.norma ? ' ai sensi dell\'' + d.norma : '') + ' (spese anticipate in nome e per conto del cliente).');
    else if (d.tipo === 'esigibilita_differita') diciture.push(d.testo.charAt(0).toUpperCase() + d.testo.slice(1) + '.');
    else if (d.tipo === 'ritenuta_condominio') diciture.push('Ritenuta d\'acconto del ' + testoAliquota(d.aliquota) + ' operata dal condominio quale sostituto d\'imposta' + (d.norma ? ' (' + d.norma + ')' : '') + '.');
  });
  if (Number(x.garanzia_trattenuta)) diciture.push('Il cliente trattiene a garanzia il ' + testoAliquota(x.garanzia_pct) + ' (' + euroPreventivo(x.garanzia_trattenuta) + ') come da contratto.');
  return {
    totali: totali,
    diciture: diciture,
    suffisso: function(r) {
      if (r.natura_iva) return ' (' + r.natura_iva + ')';
      return piuAliquote ? ' (IVA ' + testoAliquota(aliquotaRiga(r) !== null ? aliquotaRiga(r) : f.iva_perc) + ')' : '';
    }
  };
}

// ── Cliente: segni fiscali (finestra m-cli, scheda Fatturazione) ─────────
function boxSegniFiscaliCliente() {
  let box = ge('mf-fiscali-box');
  if (box) return box;
  const split = ge('mf-split-box');
  if (!split || !split.parentElement) return null;
  box = document.createElement('div');
  box.id = 'mf-fiscali-box';
  box.style.cssText = 'display:none;margin-bottom:10px';
  box.innerHTML = SEGNI_CLIENTE.map(function(s) {
    return '<label style="display:flex;align-items:flex-start;gap:6px;font-size:13px;cursor:pointer;margin-bottom:6px"><input type="checkbox" id="mf-cf-' + s.campo + '" style="width:auto;margin-top:2px"> <span><b>' +
      esc(s.icona + ' ' + s.titolo) + '</b>: ' + esc(s.testo) + '</span></label>';
  }).join('');
  split.parentElement.insertBefore(box, split.nextSibling);
  return box;
}

const mostraCampiBancaRibaPrimaFiscali = mostraCampiBancaRiba;
mostraCampiBancaRiba = async function(c) {
  const r = await mostraCampiBancaRibaPrimaFiscali.apply(this, arguments);
  try {
    const box = boxSegniFiscaliCliente();
    if (!box) return r;
    box.style.display = 'none';
    SEGNI_CLIENTE.forEach(function(s) { const el = ge('mf-cf-' + s.campo); if (el) el.checked = !!(c && c[s.campo]); });
    if (RUOLI_SEGNI_FISCALI.includes(ROLE) && (await verificaCampiFiscali())) {
      if (c && c.id && SEGNI_CLIENTE.some(function(s) { return c[s.campo] === undefined; })) {
        const { data } = await db.from('clienti').select('condominio_ritenuta,bonifico_detrazione,in_procedura').eq('id', c.id).maybeSingle();
        SEGNI_CLIENTE.forEach(function(s) { const el = ge('mf-cf-' + s.campo); if (el && data) el.checked = !!data[s.campo]; });
      }
      box.style.display = '';
    }
  } catch (e) { console.warn('Segni fiscali del cliente:', e); }
  return r;
};

const datiBancaRibaClientePrimaFiscali = datiBancaRibaCliente;
datiBancaRibaCliente = function() {
  const r = datiBancaRibaClientePrimaFiscali.apply(this, arguments);
  if (r === null) return null;
  const box = ge('mf-fiscali-box');
  if (!box || box.style.display === 'none' || !RUOLI_SEGNI_FISCALI.includes(ROLE)) return r;
  const segni = {};
  SEGNI_CLIENTE.forEach(function(s) { segni[s.campo] = !!(ge('mf-cf-' + s.campo) || {}).checked; });
  return Object.assign({}, r, segni);
};

// Scheda del cliente: i segni si vedono (anche il rappresentante), non si cambiano da qui.
const openClienteDetailPrimaFiscali = openClienteDetail;
openClienteDetail = async function(id) {
  const r = await openClienteDetailPrimaFiscali.apply(this, arguments);
  try {
    if (!RUOLI_VEDONO_SEGNI.includes(ROLE) || !(await verificaCampiFiscali())) return r;
    const cont = ge('cd-info-content');
    if (!cont || cont.querySelector('.cd-segni-fiscali')) return r;
    const { data: c } = await db.from('clienti').select('id,split_payment,condominio_ritenuta,bonifico_detrazione,in_procedura').eq('id', id).maybeSingle();
    if (!c || ge('cd-info-content') !== cont) return r;
    const segni = [];
    if (c.split_payment) segni.push('🏛️ <b>Split payment</b> (ente pubblico o società obbligata): paga senza IVA');
    SEGNI_CLIENTE.forEach(function(s) { if (c[s.campo]) segni.push(esc(s.icona) + ' <b>' + esc(s.titolo) + '</b>: ' + esc(s.testo)); });
    if (!segni.length) return r;
    const div = document.createElement('div');
    div.className = 'cd-segni-fiscali al2 i';
    div.style.cssText = 'margin:12px 0;font-size:13px;line-height:1.6';
    div.innerHTML = '<b>Dati fiscali</b><br>' + segni.join('<br>') +
      '<div style="font-size:11px;color:var(--m);margin-top:4px">' + (RUOLI_SEGNI_FISCALI.includes(ROLE) ? 'Si cambiano da ✏️ Modifica, scheda Fatturazione.' : 'Li cambiano segreteria e titolare.') + '</div>';
    cont.appendChild(div);
  } catch (e) { console.warn('Segni fiscali scheda cliente:', e); }
  return r;
};

// Le descrizioni delle nature servono al menù della bozza.
const preparaFiscaliBozzaSenzaNature = preparaFiscaliBozza;
preparaFiscaliBozza = async function() {
  if (CF.attivo === null) await verificaCampiFiscali();
  if (CF.attivo && !CF.nature) { try { await naturePerFattura(); } catch (e) { /* menù con i soli codici */ } }
  return preparaFiscaliBozzaSenzaNature.apply(this, arguments);
};
