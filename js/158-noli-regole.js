// ════════════════════════════════════════════════════════════════════
// 158 — F16.19 Noli: domanda «Nolo necessario?» e regole base (sql/318)
// ════════════════════════════════════════════════════════════════════
// Il titolare scrive le regole dei noli (tabella regole_noli): un dato del
// rilievo oltre soglia → nolo. Regole base: altezza da 2,5 m e sotto 5 m →
// trabattello, da 5 m → PLE, «Altezza di lavoro» = Trabattello / PLE /
// Ponteggio, peso da 150 kg → sollevatore. Ogni regola ha costo al giorno,
// consegna e ritiro (a corpo) e i giorni in più per consegna e ritiro.
// Vincoli di Erika (piano F16 del 03/12): «obbligatorio/blocco» del piano =
// SOLO AVVISO. Nessun campo o passaggio nuovo per Acquisti, nessuna voce
// rifiutata, prezzi, totali, margine e PDF identici.
// - «Gruppo» della domanda = ogni scheda di rilievo del progetto tecnico
//   del preventivo (con le sue posizioni P-xx). Si guardano solo i dati
//   delle schede e delle posizioni: preventivo senza progetto o schede
//   senza questi dati = nessuna domanda.
//   Altezza in metri: le posizioni sono in cm (÷ 100); nella scheda «8 m»,
//   «210 cm» o un numero (oltre 20 = cm, es. 210 della porta; fino a 20 =
//   metri, es. 3). Peso in kg.
// - Editor delle voci (Acquisti e titolare): riquadro giallo «🏗️ Noli»
//   con «Nolo necessario?» per gruppo e mezzo: «✅ Sì, aggiungi il nolo»
//   (voce nuova categoria Nolo: giorni = giorni squadra di 👷 Calcola dalle
//   rese, cioè giorni uomo / persone, + giorni di consegna e ritiro; costo
//   al giorno della regola, prezzo 0; più la voce di consegna e ritiro se
//   ha un costo; si salvano con 💾 Salva come sempre) oppure «🚫 No…» con
//   il motivo dalla lista. La domanda sparisce anche se nel preventivo c'è
//   già una voce che si riconosce dalle parole della regola (quantità > 0).
// - PDF e due invii (js/18e): le domande senza risposta entrano nello
//   STESSO avviso delle voci obbligatorie (js/157, un solo messaggio «OK =
//   vado avanti lo stesso»); senza voci obbligatorie mancanti, un solo
//   avviso dei noli.
// - Regole: Impostazioni del titolare (nuova, modifica, non attiva).
// Senza sql/318 (RPC noli_regole_attive assente): nessun riquadro, nessun
// avviso, una sola richiesta per sapere che il file non c'è.
// Agganci: renderCostiPreventivo, disegnaVociPreventivo,
// aggiornaCampoVocePreventivo, avvisoVociObbligatoriePrimaInvio (js/157,
// avvolte qui), loadImp (js/10).
// ════════════════════════════════════════════════════════════════════

const COMPONENTI_NOLO = {
  trabattello: '🪜 Trabattello',
  ple: '🏗️ PLE',
  ponteggio: '🧱 Ponteggio',
  sollevatore: '🏋️ Sollevatore',
  altro: '🔧 Altro mezzo'
};
const MOTIVI_NO_NOLO = {
  attrezzatura_nostra: 'Attrezzatura nostra',
  attrezzatura_cliente: 'Attrezzatura del cliente',
  non_serve_altezza: 'Non serve con l\'altezza scritta',
  altro: 'Altro (scrivi la nota)'
};
// Dati del rilievo proposti nel modulo della regola (codice libero ammesso)
const CAMPI_NOLO = {
  altezza: 'Altezza (m; posizioni in cm)',
  altezza_lavoro: 'Altezza di lavoro (menu della scheda)',
  peso: 'Peso (kg)'
};
const RUOLI_NOLI = ['commerciale', 'titolare'];

const NOLI_REGOLE = {
  attive: null,        // null = non si sa ancora
  regole: null, lette: 0,
  lavorazioni: null,
  ctx: null,           // { preventivoId, gruppi: [{ chiave, nome, famiglia, fonti[] }], risposte[] }
  memo: {},
  tempo: null
};

function noliEditorAttivi() {
  return NOLI_REGOLE.attive === true && RUOLI_NOLI.includes(ROLE);
}

async function verificaNoliAttivi() {
  if (NOLI_REGOLE.attive !== null) return NOLI_REGOLE.attive;
  if (!RUOLI_NOLI.includes(ROLE)) return false;
  try {
    const { data, error } = await db.rpc('noli_regole_attive');
    NOLI_REGOLE.attive = !error && data === true;
  } catch (e) { NOLI_REGOLE.attive = false; }
  return NOLI_REGOLE.attive;
}

async function leggiRegoleNoli(forza) {
  if (!forza && NOLI_REGOLE.regole && Date.now() - NOLI_REGOLE.lette < 5 * 60 * 1000) return NOLI_REGOLE.regole;
  const { data, error } = await db.from('regole_noli').select('*').order('ordine').order('descrizione_voce');
  if (error) { console.warn('Regole dei noli:', error.message); return NOLI_REGOLE.regole || []; }
  NOLI_REGOLE.regole = data || [];
  NOLI_REGOLE.lette = Date.now();
  return NOLI_REGOLE.regole;
}

// ── Contesto: schede (gruppi) e posizioni del progetto, risposte ───────
async function leggiContestoNoli(preventivoId) {
  const ctx = { preventivoId: preventivoId, gruppi: [], risposte: [] };
  try {
    const { data: p } = await db.from('preventivi').select('progetto_tecnico_id').eq('id', preventivoId).maybeSingle();
    const risp = db.from('preventivi_noli_risposte').select('*').eq('preventivo_id', preventivoId);
    if (!p || !p.progetto_tecnico_id) {
      const r = await risp;
      ctx.risposte = (!r.error && r.data) || [];
      return ctx;
    }
    const [r, sch, pos] = await Promise.all([
      risp,
      db.from('progetti_tecnici_schede').select('id, famiglia, numero, dati').eq('progetto_tecnico_id', p.progetto_tecnico_id),
      db.from('progetti_tecnici_posizioni').select('scheda_id, codice, dati, tolta').eq('progetto_tecnico_id', p.progetto_tecnico_id)
    ]);
    ctx.risposte = (!r.error && r.data) || [];
    const schede = (!sch.error && sch.data) || [];
    const posizioni = (!pos.error && pos.data) || [];
    schede.sort(function(a, b) { return String(a.famiglia).localeCompare(String(b.famiglia)) || (Number(a.numero) || 1) - (Number(b.numero) || 1); });
    ctx.gruppi = schede.map(function(s) {
      const nome = typeof titoloSchedaRilievo === 'function' ? titoloSchedaRilievo(s, schede)
        : (typeof etichettaFamigliaTecnica === 'function' ? etichettaFamigliaTecnica(s.famiglia) : s.famiglia);
      const fonti = [{ dove: 'scheda', dati: s.dati || {}, posizione: false }];
      posizioni.filter(function(x) { return x.scheda_id === s.id && !x.tolta; }).forEach(function(x) {
        fonti.push({ dove: x.codice || 'posizione', dati: x.dati || {}, posizione: true });
      });
      return { chiave: s.id, nome: nome, famiglia: s.famiglia, fonti: fonti };
    });
  } catch (e) { console.warn('Noli (contesto):', e); }
  return ctx;
}

// ── Valori dei dati e regole ───────────────────────────────────────────
function numeroNolo(x) {
  const n = parseFloat(String(x === null || x === undefined ? '' : x).replace(',', '.'));
  return isFinite(n) ? n : null;
}

function testoNumeroNolo(n) {
  return String(Math.round(Number(n) * 100) / 100).replace('.', ',');
}

// Numeri di un dato. Altezza in metri (posizione = cm; testo con unità;
// numero senza unità: oltre 20 = cm, fino a 20 = metri).
function numeriDatoNolo(campo, valore, daPosizione) {
  const altezza = campo === 'altezza';
  const valori = Array.isArray(valore) ? valore : [valore];
  const out = [];
  valori.forEach(function(v) {
    if (v === null || v === undefined || v === '' || typeof v === 'object') return;
    if (typeof v === 'number') {
      out.push(altezza ? (daPosizione || v > 20 ? v / 100 : v) : v);
      return;
    }
    // Altezza scritta a testo («soffitto 3 m», «12 rilevatori»): contano solo
    // i numeri con l'unità; un numero da solo («450») segue la regola di sopra.
    // «3m50» = 3,5 m. (Nota del controllo dell'11/12: niente falsi avvisi.)
    let testo = String(v).trim();
    const soloNumero = /^\d+(?:[.,]\d+)?$/.test(testo);
    if (altezza) testo = testo.replace(/(\d+)\s*m\s*(\d{2})(?!\d)/gi, '$1.$2 m');
    const re = /(\d+(?:[.,]\d+)?)\s*(cm|mm|mt|metri|m|kg)?(?![a-zà-ù])/gi;
    let m;
    while ((m = re.exec(testo)) !== null) {
      const n = numeroNolo(m[1]);
      if (n === null) continue;
      const u = String(m[2] || '').toLowerCase();
      if (!altezza) { out.push(n); continue; }
      if (u === 'cm') out.push(n / 100);
      else if (u === 'mm') out.push(n / 1000);
      else if (u === 'm' || u === 'mt' || u === 'metri') out.push(n);
      else if (soloNumero) out.push(daPosizione || n > 20 ? n / 100 : n);
    }
  });
  return out;
}

function testiDatoNolo(valore) {
  const valori = Array.isArray(valore) ? valore : [valore];
  return valori.filter(function(v) { return v !== null && v !== undefined && typeof v !== 'object'; })
    .map(function(v) { return String(v).trim().toLowerCase(); }).filter(Boolean);
}

function regolaValePerLavorazioneNolo(r, famiglia) {
  if (!r.lavorazione) return true;
  return r.lavorazione === famiglia || (r.lavorazione === 'porte_rei' && famiglia === 'manutenzione_porte_rei');
}

function unitaCampoNolo(campo) { return campo === 'altezza' ? ' m' : (campo === 'peso' ? ' kg' : ''); }

function testoCondizioneNolo(r) {
  const nome = (CAMPI_NOLO[r.campo] || r.campo).replace(/\s*\(.*\)$/, '').toLowerCase();
  if (r.uguale) return nome + ' = ' + r.uguale;
  const u = unitaCampoNolo(r.campo);
  if (r.da !== null && r.da !== undefined && r.sotto !== null && r.sotto !== undefined) return nome + ' da ' + testoNumeroNolo(r.da) + u + ' a sotto ' + testoNumeroNolo(r.sotto) + u;
  if (r.da !== null && r.da !== undefined) return nome + ' da ' + testoNumeroNolo(r.da) + u;
  return nome + ' sotto ' + testoNumeroNolo(r.sotto) + u;
}

// La regola scatta su una fonte (scheda o posizione)? → testo del perché
function motivoRegolaNolo(r, fonte) {
  if (!fonte.dati || !Object.prototype.hasOwnProperty.call(fonte.dati, r.campo)) return '';
  const valore = fonte.dati[r.campo];
  const dove = fonte.posizione ? fonte.dove : 'scheda';
  if (r.uguale) {
    return testiDatoNolo(valore).indexOf(String(r.uguale).toLowerCase()) >= 0 ? dove + ': ' + testoCondizioneNolo(r) : '';
  }
  const da = r.da === null || r.da === undefined ? null : Number(r.da);
  const sotto = r.sotto === null || r.sotto === undefined ? null : Number(r.sotto);
  const n = numeriDatoNolo(r.campo, valore, fonte.posizione).find(function(x) {
    return (da === null || x >= da) && (sotto === null || x < sotto);
  });
  if (n === undefined) return '';
  const nome = (CAMPI_NOLO[r.campo] || r.campo).replace(/\s*\(.*\)$/, '').toLowerCase();
  return dove + ': ' + nome + ' ' + testoNumeroNolo(n) + unitaCampoNolo(r.campo);
}

function paroleRegolaNolo(r) {
  return String((r && r.riconosci) || '').split(',').map(function(x) { return x.trim().toLowerCase(); }).filter(Boolean);
}

// La voce copre il mezzo: una delle parole all'inizio di una parola della
// descrizione (parole di 3 lettere o meno, es. «ple»: parola intera) e
// quantità sopra 0.
function voceCopreNolo(voce, regole) {
  const q = typeof numeroPreventivo === 'function' ? numeroPreventivo(voce && voce.quantita) : Number(voce && voce.quantita) || 0;
  if (!voce || q <= 0) return false;
  const d = String(voce.descrizione || '').toLowerCase();
  if (!d) return false;
  const L = 'a-z0-9àèéìòù';
  return regole.some(function(r) {
    return paroleRegolaNolo(r).some(function(p) {
      const parola = p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp('(^|[^' + L + '])' + parola + (p.length <= 3 ? '($|[^' + L + '])' : '')).test(d);
    });
  });
}

// Domande del preventivo: una per gruppo (scheda) e mezzo
function domandeNoli(voci, ctx) {
  const regole = (NOLI_REGOLE.regole || []).filter(function(r) { return r && r.attiva !== false; });
  const domande = [];
  if (!regole.length || !ctx) return domande;
  ctx.gruppi.forEach(function(g) {
    regole.forEach(function(r) {
      if (!regolaValePerLavorazioneNolo(r, g.famiglia)) return;
      let motivo = '';
      g.fonti.some(function(f) { motivo = motivoRegolaNolo(r, f); return !!motivo; });
      if (!motivo) return;
      const chiave = g.chiave + '|' + r.componente;
      let d = domande.find(function(x) { return x.chiave === chiave; });
      if (!d) { d = { chiave: chiave, gruppo: g.chiave, gruppoNome: g.nome, componente: r.componente, regole: [], motivi: [] }; domande.push(d); }
      d.regole.push(r);
      if (d.motivi.indexOf(motivo) < 0) d.motivi.push(motivo);
    });
  });
  domande.forEach(function(d) {
    // la voce del nolo vale per tutto il preventivo (stesso mezzo)
    const tutte = regole.filter(function(r) { return r.componente === d.componente; });
    d.voci = (voci || []).filter(function(v) { return voceCopreNolo(v, tutte); });
    d.risposta = (ctx.risposte || []).find(function(x) { return x.gruppo_chiave === d.gruppo && x.componente === d.componente; }) || null;
    d.esclusa = !!(d.risposta && d.risposta.risposta === 'escluso');
    d.manca = !d.voci.length && !d.esclusa;
  });
  return domande;
}

function nomeComponenteNolo(c) { return COMPONENTI_NOLO[c] || c; }
function nomeComponenteNoloSemplice(c) { return nomeComponenteNolo(c).replace(/^\S+\s/, ''); }

function vociEditorNoli() {
  return typeof tutteLeVociPreventivo === 'function' ? tutteLeVociPreventivo() : (vociPreventivoDati || []).slice();
}

function contestoEditorNoli() {
  return NOLI_REGOLE.ctx && NOLI_REGOLE.ctx.preventivoId === currentPreventivoId ? NOLI_REGOLE.ctx : null;
}

// ── Riquadro nell'editor ─────────────────────────────────────────────
function htmlNoliEditor() {
  if (!noliEditorAttivi() || !NOLI_REGOLE.regole) return '';
  const ctx = contestoEditorNoli();
  if (!ctx) return '';
  const domande = domandeNoli(vociEditorNoli(), ctx);
  if (!domande.length) return '';
  const bloccate = typeof vociPreventivoBloccate !== 'undefined' && vociPreventivoBloccate;
  const mancano = domande.filter(function(d) { return d.manca; });
  const presenti = domande.filter(function(d) { return d.voci.length; });
  const escluse = domande.filter(function(d) { return !d.voci.length && d.esclusa; });
  const riga = function(d) {
    const confermata = d.risposta && d.risposta.risposta === 'confermato';
    return '<div class="vob-riga">' +
      '<div style="min-width:0"><b>Nolo necessario? ' + esc(nomeComponenteNolo(d.componente)) + '</b> · 📂 ' + esc(d.gruppoNome) +
        '<div class="vob-nota">' + esc(d.motivi.join('; ')) +
          (confermata ? ' · Risposta «Sì» di ' + esc(d.risposta.risposto_da_nome || '—') + ': la voce del nolo non c\'è ancora' : '') + '</div></div>' +
      (bloccate ? '' : '<div class="vob-bottoni">' +
        '<button class="btn sm" type="button" data-k="' + esc(d.chiave) + '" onclick="rispondiSiNolo(this.dataset.k)">✅ Sì, aggiungi il nolo</button>' +
        '<button class="btn sm" type="button" data-k="' + esc(d.chiave) + '" onclick="apriNoNolo(this.dataset.k)">🚫 No…</button>' +
      '</div>') +
    '</div>';
  };
  let html = '<div id="pvv-noli" class="vob-box">';
  if (mancano.length) {
    html += '<div class="al2 w" style="margin:0 0 8px">🏗️ <b>Noli: ' +
      (mancano.length === 1 ? '1 domanda senza risposta' : mancano.length + ' domande senza risposta') + '.</b> ' +
      'Dai dati del rilievo serve un mezzo: rispondi Sì (aggiunge la voce) o No con il motivo. È solo un avviso: il preventivo si salva, si fa il PDF e si invia lo stesso.' +
      mancano.map(riga).join('') + '</div>';
  }
  if (presenti.length || escluse.length) {
    const nomiPresenti = [];
    presenti.forEach(function(d) { const n = nomeComponenteNoloSemplice(d.componente); if (nomiPresenti.indexOf(n) < 0) nomiPresenti.push(n); });
    html += '<div class="vob-presenti">' +
      (nomiPresenti.length ? '🏗️ Noli nel preventivo: ' + esc(nomiPresenti.join(', ')) + '.' : '') +
      escluse.map(function(d) {
        const r = d.risposta;
        return '<div>🚫 ' + esc(nomeComponenteNoloSemplice(d.componente)) + ' non serve (' + esc(d.gruppoNome) + '): <b>' +
          esc(MOTIVI_NO_NOLO[r.motivo] || r.motivo) + '</b>' + (r.nota ? ' — «' + esc(r.nota) + '»' : '') + ' (' +
          esc(r.risposto_da_nome || '—') + (r.risposto_il ? ', ' + esc(fd(String(r.risposto_il).slice(0, 10))) : '') + ')' +
          (bloccate ? '' : ' <button class="btn sm" type="button" data-id="' + esc(r.id) + '" onclick="cambiaRispostaNolo(this.dataset.id)">↩ Cambia risposta</button>') +
          '</div>';
      }).join('') +
    '</div>';
  }
  return html + '</div>';
}

function aggiornaNoliEditor() {
  const box = ge('pvd-costi-content');
  if (!box) return;
  const vecchio = ge('pvv-noli');
  const html = htmlNoliEditor();
  if (vecchio) {
    if (html) vecchio.outerHTML = html; else vecchio.remove();
    return;
  }
  if (!html) return;
  // dopo il riquadro delle voci obbligatorie (js/157), se c'è
  const dopo = ge('pvv-voci-obbl') || box.querySelector('.pvv-avvisi-modifiche');
  if (dopo) dopo.insertAdjacentHTML('afterend', html);
}

function programmaAggiornaNoli() {
  clearTimeout(NOLI_REGOLE.tempo);
  NOLI_REGOLE.tempo = setTimeout(function() {
    try { aggiornaNoliEditor(); } catch (e) { console.warn('Noli:', e); }
  }, 350);
}

function domandaNoloEditor(chiave) {
  const ctx = contestoEditorNoli();
  return ctx ? domandeNoli(vociEditorNoli(), ctx).find(function(x) { return x.chiave === chiave; }) || null : null;
}

// Giorni del nolo: giorni squadra (giorni uomo / persone, js/137) + giorni
// di consegna e ritiro. Senza giorni uomo: 1 giorno (da controllare).
function giorniNoloProposti(r) {
  const g = typeof giorniUomoEditor !== 'undefined' && giorniUomoEditor && giorniUomoEditor.preventivoId === currentPreventivoId ? giorniUomoEditor.riga : null;
  let giorni = 0;
  if (g && Number(g.giorni_squadra) > 0) giorni = Math.ceil(Number(g.giorni_squadra));
  else if (g && Number(g.giorni_uomo) > 0 && Number(g.persone) > 0) giorni = Math.ceil(Number(g.giorni_uomo) / Number(g.persone));
  const daControllare = !giorni;
  if (!giorni) giorni = 1;
  const extra = Number(r && r.giorni_consegna_ritiro) || 0;
  return { lavoro: giorni, extra: extra, totale: giorni + extra, daControllare: daControllare };
}

async function salvaRispostaNolo(d, riga) {
  const ctx = contestoEditorNoli();
  if (!ctx || !d) return false;
  const dati = Object.assign({ preventivo_id: ctx.preventivoId, gruppo_chiave: d.gruppo, gruppo_nome: d.gruppoNome, componente: d.componente }, riga);
  const { error } = await db.from('preventivi_noli_risposte').upsert(dati, { onConflict: 'preventivo_id,gruppo_chiave,componente' });
  if (error) { toast('Errore: ' + error.message, 'err'); return false; }
  await ricaricaRisposteNoli();
  return true;
}

async function ricaricaRisposteNoli() {
  const ctx = contestoEditorNoli();
  if (!ctx) return;
  const { data, error } = await db.from('preventivi_noli_risposte').select('*').eq('preventivo_id', ctx.preventivoId);
  if (!error) ctx.risposte = data || [];
  aggiornaNoliEditor();
}

// ✅ Sì: voce nuova del nolo (e di consegna e ritiro se ha un costo), da
// salvare con 💾 Salva come sempre. Prezzo 0: lo scrive Acquisti.
async function rispondiSiNolo(chiave) {
  if (!noliEditorAttivi() || (typeof vociPreventivoBloccate !== 'undefined' && vociPreventivoBloccate)) return;
  const d = domandaNoloEditor(chiave);
  if (!d) return;
  if (!d.voci.length) {
    const r = d.regole.slice().sort(function(a, b) { return (Number(b.costo_giorno) || 0) - (Number(a.costo_giorno) || 0); })[0];
    const giorni = giorniNoloProposti(r);
    const sconto = typeof scontoAcquistiEditorDisponibile !== 'undefined' && scontoAcquistiEditorDisponibile ? { sconto_acquisti_perc: 0 } : {};
    registraStatoUndoPreventivo('nolo-' + Date.now());
    const nuova = function(descrizione, um, quantita, costo) {
      return Object.assign({
        id: null,
        _chiave: 'nuova-' + Date.now() + '-' + Math.random().toString(36).slice(2),
        categoria: 'nolo', descrizione: descrizione, unita_misura: um, quantita: quantita, quantita_um: '',
        costo_unitario: Number(costo) || 0, prezzo_unitario: 0
      }, sconto);
    };
    vociPreventivoDati.push(nuova(r.descrizione_voce + ': ' + giorni.totale + (giorni.totale === 1 ? ' giorno' : ' giorni') +
      (giorni.extra ? ' (compresi ' + testoNumeroNolo(giorni.extra) + ' per consegna e ritiro)' : ''), 'giorni', giorni.totale, r.costo_giorno));
    if (Number(r.costo_trasporto) > 0) vociPreventivoDati.push(nuova(r.descrizione_voce + ' - consegna e ritiro', 'a corpo', 1, r.costo_trasporto));
    disegnaVociPreventivo();
    if (typeof aggiornaAvvisiModificheVociPreventivo === 'function') aggiornaAvvisiModificheVociPreventivo();
    if (typeof restaSuiBottoniFondoPreventivo === 'function') restaSuiBottoniFondoPreventivo();
    toast('Voce del nolo aggiunta (' + giorni.totale + ' gg' + (giorni.daControllare ? ': controlla i giorni, mancano i giorni squadra' : '') +
      '): scrivi il prezzo e premi 💾 Salva preventivo', giorni.daControllare ? 'warn' : 'ok');
  }
  await salvaRispostaNolo(d, { risposta: 'confermato', motivo: null, nota: null });
}

// 🚫 No…: motivo dalla lista (nota obbligatoria solo con «Altro»)
function apriNoNolo(chiave) {
  if (!noliEditorAttivi()) return;
  const d = domandaNoloEditor(chiave);
  if (!d) return;
  ge('mnn-chiave').value = chiave;
  ge('mnn-domanda').textContent = 'Nolo ' + nomeComponenteNoloSemplice(d.componente) + ' · ' + d.gruppoNome + ' (' + d.motivi.join('; ') + ')';
  ge('mnn-motivo').innerHTML = '<option value="">Scegli il motivo</option>' + Object.keys(MOTIVI_NO_NOLO).map(function(k) {
    return '<option value="' + esc(k) + '">' + esc(MOTIVI_NO_NOLO[k]) + '</option>';
  }).join('');
  ge('mnn-nota').value = '';
  openM('m-nolo-no');
}

async function salvaNoNolo() {
  if (!noliEditorAttivi()) return;
  const d = domandaNoloEditor(v('mnn-chiave'));
  if (!d) { closeM('m-nolo-no'); return; }
  const motivo = v('mnn-motivo');
  const nota = v('mnn-nota').replace(/\s+/g, ' ').trim();
  if (!motivo) { toast('Scegli il motivo', 'err'); return; }
  if (motivo === 'altro' && nota.length < 3) { toast('Con «Altro» scrivi la nota', 'err'); return; }
  if (await salvaRispostaNolo(d, { risposta: 'escluso', motivo: motivo, nota: nota || null })) {
    closeM('m-nolo-no');
    toast('Risposta salvata: nolo non necessario', 'ok');
  }
}

async function cambiaRispostaNolo(id) {
  if (!noliEditorAttivi()) return;
  if (!confirm('Togliere la risposta? La domanda «Nolo necessario?» torna nel riquadro.')) return;
  const { error } = await db.from('preventivi_noli_risposte').delete().eq('id', id);
  if (error) { toast('Errore: ' + error.message, 'err'); return; }
  await ricaricaRisposteNoli();
  toast('Risposta tolta', 'ok');
}

// ── PDF e invio: SOLO AVVISO, nello stesso messaggio delle voci
// obbligatorie (js/157) ─────────────────────────────────────────────
async function domandeNoliSenzaRisposta(preventivoId) {
  if (!preventivoId || !RUOLI_NOLI.includes(ROLE)) return [];
  if (!(await verificaNoliAttivi())) return [];
  try {
    await leggiRegoleNoli(false);
    const [ctx, vociRes] = await Promise.all([
      leggiContestoNoli(preventivoId),
      db.from('preventivi_voci').select('descrizione, quantita, categoria').eq('preventivo_id', preventivoId)
    ]);
    if (vociRes.error) return [];   // non lette: come prima
    return domandeNoli(vociRes.data || [], ctx).filter(function(d) { return d.manca; });
  } catch (e) { return []; }
}

function testoAvvisoNoli(domande) {
  return '🏗️ Noli senza risposta («Nolo necessario?»):\n' + domande.map(function(d) {
    return '• ' + nomeComponenteNoloSemplice(d.componente) + ' — ' + d.gruppoNome + ' (' + d.motivi.join('; ') + ')';
  }).join('\n');
}

(function agganciaAvvisoNoli() {
  const avvisoObblSenzaNoli = typeof avvisoVociObbligatoriePrimaInvio === 'function' ? avvisoVociObbligatoriePrimaInvio : null;
  // eslint-disable-next-line no-global-assign
  avvisoVociObbligatoriePrimaInvio = async function(preventivoId, azione) {
    const domande = await domandeNoliSenzaRisposta(preventivoId);
    if (!domande.length) return avvisoObblSenzaNoli ? avvisoObblSenzaNoli.apply(this, arguments) : true;
    const memo = preventivoId + '|' + (azione || 'invio') + '|' + domande.map(function(d) { return d.chiave; }).join(',');
    const giaDetto = NOLI_REGOLE.memo[memo] && Date.now() - NOLI_REGOLE.memo[memo] < 60 * 1000;
    const testoNoli = testoAvvisoNoli(domande);
    let chiesto = false;
    if (avvisoObblSenzaNoli) {
      // Un solo messaggio: le domande dei noli entrano nell'avviso delle
      // voci obbligatorie, se compare.
      const confermaOriginale = window.confirm;
      window.confirm = function(msg) {
        window.confirm = confermaOriginale;
        chiesto = true;
        const s = String(msg || '');
        const i = s.indexOf('\n\nNon è un blocco');
        return confermaOriginale.call(window, i >= 0 ? s.slice(0, i) + '\n\n' + testoNoli + s.slice(i) : s + '\n\n' + testoNoli);
      };
      let ok;
      try { ok = await avvisoObblSenzaNoli.apply(this, arguments); }
      finally { if (!chiesto) window.confirm = confermaOriginale; }
      if (!ok) return false;
      if (chiesto) { NOLI_REGOLE.memo[memo] = Date.now(); return true; }
    }
    if (giaDetto) return true;
    const ok = confirm('⚠️ Avviso: ' + testoNoli.replace(/^🏗️ /, '') +
      '\n\nNon è un blocco: OK = ' + (azione === 'pdf' ? 'genero il PDF' : 'invio') + ' lo stesso, Annulla = torno a rispondere (riquadro 🏗️ Noli nell\'editor).');
    if (ok) NOLI_REGOLE.memo[memo] = Date.now();
    return ok;
  };
})();

// ── Regole: finestra (Impostazioni del titolare) ───────────────────────
function puoGestireRegoleNoli() { return NOLI_REGOLE.attive === true && ROLE === 'titolare'; }

async function leggiLavorazioniNoli() {
  if (NOLI_REGOLE.lavorazioni) return NOLI_REGOLE.lavorazioni;
  const { data, error } = await db.from('lavorazioni').select('codice, nome').order('nome');
  NOLI_REGOLE.lavorazioni = error ? [] : (data || []);
  return NOLI_REGOLE.lavorazioni;
}

function nomeLavorazioneNolo(codice) {
  if (!codice) return 'Qualsiasi lavorazione';
  const l = (NOLI_REGOLE.lavorazioni || []).find(function(x) { return x.codice === codice; });
  return l ? l.nome : codice;
}

async function apriRegoleNoli() {
  if (!(await verificaNoliAttivi()) || ROLE !== 'titolare') { toast('Le regole dei noli non sono ancora attive', 'err'); return; }
  ge('mrn-elenco').innerHTML = '<div class="load">Caricamento...</div>';
  openM('m-regole-noli');
  await Promise.all([leggiRegoleNoli(true), leggiLavorazioniNoli()]);
  disegnaRegoleNoli();
}

function disegnaRegoleNoli() {
  const box = ge('mrn-elenco');
  if (!box) return;
  const regole = NOLI_REGOLE.regole || [];
  box.innerHTML = regole.length ? regole.map(function(r) {
    const costi = 'al giorno ' + euro(r.costo_giorno) + ' · consegna e ritiro ' + euro(r.costo_trasporto) +
      (Number(r.giorni_consegna_ritiro) ? ' · +' + testoNumeroNolo(r.giorni_consegna_ritiro) + ' gg per consegna e ritiro' : '');
    const senzaCosto = !(Number(r.costo_giorno) > 0);
    return '<div class="card" style="margin-bottom:8px;padding:10px' + (r.attiva === false ? ';opacity:.6' : '') + '">' +
      '<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:flex-start">' +
        '<div style="min-width:0;overflow-wrap:anywhere"><div style="font-weight:700">' + esc(nomeComponenteNolo(r.componente)) + ': ' + esc(r.descrizione_voce) +
          (r.attiva === false ? ' <span class="bx bgray">Non attiva</span>' : '') + '</div>' +
          '<div style="font-size:12px">Quando: ' + esc(testoCondizioneNolo(r)) + ' · ' + esc(nomeLavorazioneNolo(r.lavorazione)) + '</div>' +
          '<div style="font-size:12px">' + esc(costi) + (senzaCosto ? ' <span class="bx bgray">costo da scrivere</span>' : '') + '</div>' +
          '<div style="font-size:12px;color:var(--m)">Si riconosce da: ' + esc(r.riconosci) + '</div>' +
          (r.nota ? '<div style="font-size:12px;color:var(--m)">' + esc(r.nota) + '</div>' : '') + '</div>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
          '<button class="btn sm" type="button" data-id="' + esc(r.id) + '" onclick="apriRegolaNolo(this.dataset.id)">✏️ Modifica</button>' +
          '<button class="btn sm" type="button" data-id="' + esc(r.id) + '" data-attiva="' + (r.attiva === false ? '1' : '0') + '" onclick="cambiaAttivaRegolaNolo(this.dataset.id, this.dataset.attiva === \'1\')">' +
            (r.attiva === false ? '▶️ Riattiva' : '⏸️ Non attiva') + '</button></div>' +
      '</div></div>';
  }).join('') : '<div class="empty">Nessuna regola dei noli: nel preventivo non compare nessuna domanda.</div>';
}

function opzioniNolo(mappa, scelto) {
  return Object.keys(mappa).map(function(k) {
    return '<option value="' + esc(k) + '"' + (k === (scelto || '') ? ' selected' : '') + '>' + esc(mappa[k]) + '</option>';
  }).join('');
}

function tipoCondizioneRegolaNoloCambiato() {
  const menu = v('mrn1-tipo') === 'uguale';
  ge('mrn1-soglia').style.display = menu ? 'none' : '';
  ge('mrn1-menu').style.display = menu ? '' : 'none';
}

function campoNumeroNolo(x) {
  return x === null || x === undefined || x === '' ? '' : String(x).replace('.', ',');
}

async function apriRegolaNolo(id) {
  if (!puoGestireRegoleNoli()) return;
  await leggiLavorazioniNoli();
  const r = id ? (NOLI_REGOLE.regole || []).find(function(x) { return x.id === id; }) : null;
  ge('mrn1-titolo').textContent = r ? '🏗️ Modifica regola del nolo' : '🏗️ Nuova regola del nolo';
  ge('mrn1-id').value = r ? r.id : '';
  ge('mrn1-componente').innerHTML = opzioniNolo(COMPONENTI_NOLO, r ? r.componente : 'ple');
  ge('mrn1-campo').value = r ? r.campo : 'altezza';
  const lav = { '': 'Qualsiasi lavorazione' };
  (NOLI_REGOLE.lavorazioni || []).forEach(function(l) { lav[l.codice] = l.nome; });
  if (r && r.lavorazione && !lav[r.lavorazione]) lav[r.lavorazione] = r.lavorazione;
  ge('mrn1-lavorazione').innerHTML = opzioniNolo(lav, r ? r.lavorazione : '');
  ge('mrn1-tipo').value = r && r.uguale ? 'uguale' : 'soglia';
  ge('mrn1-da').value = r ? campoNumeroNolo(r.da) : '';
  ge('mrn1-sotto').value = r ? campoNumeroNolo(r.sotto) : '';
  ge('mrn1-uguale').value = r ? (r.uguale || '') : '';
  ge('mrn1-descrizione').value = r ? r.descrizione_voce : '';
  ge('mrn1-riconosci').value = r ? r.riconosci : '';
  ge('mrn1-costo-giorno').value = r ? campoNumeroNolo(r.costo_giorno) : '';
  ge('mrn1-costo-trasporto').value = r ? campoNumeroNolo(r.costo_trasporto) : '';
  ge('mrn1-giorni').value = r ? campoNumeroNolo(r.giorni_consegna_ritiro) : '0';
  ge('mrn1-nota').value = r ? (r.nota || '') : '';
  ge('mrn1-ordine').value = r ? r.ordine : 100;
  tipoCondizioneRegolaNoloCambiato();
  openM('m-regola-nolo');
}

function numeroCampoRegolaNolo(id) {
  const t = v(id).trim();
  if (!t) return null;
  const n = numeroNolo(t);
  return n === null ? NaN : n;
}

async function salvaRegolaNolo() {
  if (!puoGestireRegoleNoli()) return;
  const id = v('mrn1-id');
  const menu = v('mrn1-tipo') === 'uguale';
  const da = menu ? null : numeroCampoRegolaNolo('mrn1-da');
  const sotto = menu ? null : numeroCampoRegolaNolo('mrn1-sotto');
  const costoGiorno = numeroCampoRegolaNolo('mrn1-costo-giorno');
  const costoTrasporto = numeroCampoRegolaNolo('mrn1-costo-trasporto');
  const giorni = numeroCampoRegolaNolo('mrn1-giorni');
  const riga = {
    componente: v('mrn1-componente'),
    campo: v('mrn1-campo').trim().toLowerCase(),
    lavorazione: v('mrn1-lavorazione') || null,
    da: da, sotto: sotto,
    uguale: menu ? (v('mrn1-uguale').trim().toLowerCase() || null) : null,
    descrizione_voce: v('mrn1-descrizione').trim(),
    riconosci: v('mrn1-riconosci').trim(),
    costo_giorno: costoGiorno || 0,
    costo_trasporto: costoTrasporto || 0,
    giorni_consegna_ritiro: giorni || 0,
    nota: v('mrn1-nota').trim() || null,
    ordine: parseInt(v('mrn1-ordine'), 10) || 100
  };
  if (!/^[a-z][a-z0-9_]{1,40}$/.test(riga.campo)) { toast('Scrivi il dato del rilievo come codice (es. altezza, altezza_lavoro, peso)', 'err'); return; }
  if ([da, sotto, costoGiorno, costoTrasporto, giorni].some(function(x) { return Number.isNaN(x); })) { toast('Scrivi i numeri con le cifre (es. 2,5)', 'err'); return; }
  if (menu && !riga.uguale) { toast('Scrivi il valore del menu (es. ple)', 'err'); return; }
  if (!menu && da === null && sotto === null) { toast('Scrivi almeno una soglia («da» o «sotto»)', 'err'); return; }
  if (!menu && da !== null && sotto !== null && da >= sotto) { toast('«Da» deve essere più piccolo di «sotto»', 'err'); return; }
  if (riga.costo_giorno < 0 || riga.costo_trasporto < 0) { toast('I costi non possono essere negativi', 'err'); return; }
  if (riga.giorni_consegna_ritiro < 0 || riga.giorni_consegna_ritiro > 10) { toast('Giorni di consegna e ritiro: da 0 a 10', 'err'); return; }
  if (riga.descrizione_voce.length < 3) { toast('Scrivi la descrizione della voce del nolo', 'err'); return; }
  if (!riga.riconosci.replace(/[\s,]/g, '')) { toast('Scrivi almeno una parola per riconoscere la voce del nolo', 'err'); return; }
  const r = id ? await db.from('regole_noli').update(riga).eq('id', id) : await db.from('regole_noli').insert(riga);
  if (r.error) { toast('Errore: ' + r.error.message, 'err'); return; }
  closeM('m-regola-nolo');
  await leggiRegoleNoli(true);
  disegnaRegoleNoli();
  toast('Regola del nolo salvata', 'ok');
}

async function cambiaAttivaRegolaNolo(id, attiva) {
  if (!puoGestireRegoleNoli()) return;
  const { error } = await db.from('regole_noli').update({ attiva: attiva }).eq('id', id);
  if (error) { toast('Errore: ' + error.message, 'err'); return; }
  await leggiRegoleNoli(true);
  disegnaRegoleNoli();
  toast(attiva ? 'Regola del nolo riattivata' : 'Regola del nolo non attiva: nessuna domanda nei preventivi', 'ok');
}

// Impostazioni (loadImp, js/10): riquadro solo del titolare
async function mostraRegoleNoliImpostazioni() {
  const card = ge('si-noli-card');
  if (!card) return;
  card.style.display = 'none';
  if (ROLE !== 'titolare') return;
  card.style.display = (await verificaNoliAttivi()) ? '' : 'none';
}

// ── Agganci dell'editor ─────────────────────────────────────────────
if (typeof renderCostiPreventivo === 'function') {
  const renderCostiPreventivoSenzaNoli = renderCostiPreventivo;
  // eslint-disable-next-line no-global-assign
  renderCostiPreventivo = async function() {
    const risultato = await renderCostiPreventivoSenzaNoli.apply(this, arguments);
    try {
      const id = currentPreventivoId;
      if (id && RUOLI_NOLI.includes(ROLE) && await verificaNoliAttivi()) {
        const [ctx] = await Promise.all([leggiContestoNoli(id), leggiRegoleNoli(false)]);
        if (currentPreventivoId === id) { NOLI_REGOLE.ctx = ctx; aggiornaNoliEditor(); }
      }
    } catch (e) { console.warn('Noli:', e); }
    return risultato;
  };
}

if (typeof disegnaVociPreventivo === 'function') {
  const disegnaVociPreventivoSenzaNoli = disegnaVociPreventivo;
  // eslint-disable-next-line no-global-assign
  disegnaVociPreventivo = function() {
    const risultato = disegnaVociPreventivoSenzaNoli.apply(this, arguments);
    try { if (noliEditorAttivi()) aggiornaNoliEditor(); } catch (e) { console.warn('Noli:', e); }
    return risultato;
  };
}

if (typeof aggiornaCampoVocePreventivo === 'function') {
  const aggiornaCampoVocePreventivoSenzaNoli = aggiornaCampoVocePreventivo;
  // eslint-disable-next-line no-global-assign
  aggiornaCampoVocePreventivo = function(indice, campo) {
    const risultato = aggiornaCampoVocePreventivoSenzaNoli.apply(this, arguments);
    if (noliEditorAttivi() && ['quantita', 'descrizione', 'categoria'].indexOf(campo) >= 0) programmaAggiornaNoli();
    return risultato;
  };
}
