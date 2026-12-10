// ═══════════════════════════════════════════════════════════════════════
// js/151 — SCHEDA COMPARTIMENTAZIONE: ZONA, CLASSE, FONTI, ATTRAVERSAMENTI
// [Interfaccia] richiesta di Erika del 10/12 (database: sql/312)
// ═══════════════════════════════════════════════════════════════════════
// Sopra il motore delle schede (js/56), solo per la scheda di rilievo della
// COMPARTIMENTAZIONE e solo con sql/312 in produzione (RPC
// scheda_compartimentazione_attiva): senza, il sito resta com'era.
//
// 1. ZONA DI LAVORAZIONE: i 4 campi del catalogo zona_piano, zona_locale,
//    zona_elemento (parete, solaio, controsoffitto, pavimento) e
//    zona_orientamento (N, NE, ... NO, "—" per solaio e pavimento) in un
//    riquadro "📍 Zona di lavorazione" con la frase composta sotto, mentre si
//    scrive ("Parete nord-est, corridoio E, piano primo"). Nei dati restano 4
//    campi normali: preventivo, PDF e scheda cantiere li leggono come gli altri.
// 2. CLASSE: un solo menu (EI/REI 30-180, Da definire) fatto da sql/312 nel
//    catalogo: qui niente da disegnare.
// 3. FONTI: sotto "📜 Fonte del dato" riferimento del documento e data del
//    documento (nella voce di fonti_normative: riferimento, data_documento);
//    avviso giallo (non blocca) se il documento ha più di 5 anni o la data è
//    nel futuro. La fonte del rilievo del progetto (in cima alla scheda e
//    nella finestra del progetto di js/17) ha data e dettaglio (chi ha fatto
//    il sopralluogo, quali documenti, chi ha dichiarato): colonne
//    progetti_tecnici.fonte_rilievo_data e fonte_rilievo_dettaglio.
// 4. ATTRAVERSAMENTI: righe ripetibili (campo 'elenco' attraversamenti) con
//    tipo, quanti, luce del foro in mm (diametro) o in cm (base × altezza),
//    zona (come sopra o scritta per la riga), nota; "+ Aggiungi
//    attraversamento" e "🗑️ Togli". "Numero attraversamenti" si conta da solo
//    (somma dei quanti; lo ricalcola anche il database, trigger di sql/312).
//    Nei documenti a valle ogni riga diventa una frase:
//    "1) Cavi × 12 · Ø 80 mm · zona: come sopra".
// Nessun campo nuovo è obbligatorio.

const SCHEDA_COMP = { attiva: null };
const FAMIGLIA_COMP = 'compartimentazione';
const ANNI_DOCUMENTO_VECCHIO = 5;

const ORIENTAMENTI_ZONA = {
  nord: 'nord', nord_est: 'nord-est', est: 'est', sud_est: 'sud-est',
  sud: 'sud', sud_ovest: 'sud-ovest', ovest: 'ovest', nord_ovest: 'nord-ovest', nessuno: ''
};
const ELEMENTI_ZONA = [
  { valore: 'parete', etichetta: 'Parete' },
  { valore: 'solaio', etichetta: 'Solaio' },
  { valore: 'controsoffitto', etichetta: 'Controsoffitto' },
  { valore: 'pavimento', etichetta: 'Pavimento' }
];
const TIPI_ATTRAVERSAMENTO_RISERVA = [
  { valore: 'cavi', etichetta: 'Cavi' },
  { valore: 'tubazioni_metalliche', etichetta: 'Tubazioni metalliche' },
  { valore: 'tubazioni_plastiche', etichetta: 'Tubazioni plastiche' },
  { valore: 'canaline', etichetta: 'Canaline' },
  { valore: 'misti', etichetta: 'Misti' }
];

// Segnaposto e nomi della data per ogni fonte del dato
const DETTAGLIO_FONTE_DATO = {
  documento_cliente: { rif: 'Es. tav. 3 rev. B, relazione VVF prot. 1234', data: 'Data del documento' },
  come_esistente: { rif: 'Es. targhetta porta n. 12, marca e modello', data: 'Data della foto o della targhetta' },
  dichiarato_cliente: { rif: 'Es. mail di M. Rossi, modulo firmato', data: 'Data della dichiarazione' },
  ingegnere_toli: { rif: 'Es. relazione tecnica, norma di riferimento', data: 'Data della decisione' }
};

// Etichette di data e dettaglio per ogni fonte del rilievo del progetto
const DETTAGLIO_FONTE_RILIEVO = {
  sopralluogo_toli: { data: 'Data del sopralluogo', dett: 'Chi l’ha fatto', segnaposto: 'Es. Mario Rossi' },
  documenti_cliente: { data: 'Data dei documenti', dett: 'Quali documenti', segnaposto: 'Es. planimetrie piano terra rev. 2' },
  misure_dichiarate: { data: 'Data della dichiarazione', dett: 'Chi ha dichiarato', segnaposto: 'Es. geom. Bianchi (mail)' }
};

async function verificaSchedaCompartimentazione() {
  if (SCHEDA_COMP.attiva !== null) return SCHEDA_COMP.attiva;
  if (typeof db === 'undefined' || !db) return false;
  const { data, error } = await db.rpc('scheda_compartimentazione_attiva');
  if (!error) {
    SCHEDA_COMP.attiva = data === true;
  } else if (error.code === 'PGRST202' || error.code === '42883' || /Could not find|does not exist/i.test(error.message || '')) {
    SCHEDA_COMP.attiva = false;
  } else {
    return false; // errore passeggero: si riprova la prossima volta
  }
  return SCHEDA_COMP.attiva;
}

function schedaCompAttiva() { return SCHEDA_COMP.attiva === true; }

// Colonne in più del progetto nella select di js/56 apriSchedaMotore
function colonneFonteRilievoDettaglio() {
  return schedaCompAttiva() ? 'fonte_rilievo_data,fonte_rilievo_dettaglio,' : '';
}

// ── Date ──────────────────────────────────────────────────────────────
function dataItalianaComp(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(String(iso))) return '';
  return new Date(iso + 'T12:00:00').toLocaleDateString('it-IT');
}

// Avviso giallo per la data di un documento: '' = va bene
function avvisoDataDocumento(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(String(iso))) return '';
  const oggi = typeof dataLocaleISO === 'function' ? dataLocaleISO() : new Date().toISOString().slice(0, 10);
  if (iso > oggi) return 'la data è nel futuro: controllala';
  const limite = (Number(oggi.slice(0, 4)) - ANNI_DOCUMENTO_VECCHIO) + oggi.slice(4);
  if (iso < limite) return 'documento di più di ' + ANNI_DOCUMENTO_VECCHIO + ' anni: controlla che valga ancora (lavori o modifiche dopo quella data?)';
  return '';
}

// ── Catalogo ──────────────────────────────────────────────────────────
function campoCatalogoComp(codice) {
  const lav = typeof lavorazioneCatalogo === 'function' ? lavorazioneCatalogo(FAMIGLIA_COMP) : null;
  return ((lav && lav.lavorazioni_campi) || []).find(function(c) { return c.codice === codice; }) || null;
}

function opzioniCatalogoComp(codice, riserva) {
  const c = campoCatalogoComp(codice);
  const opz = c && Array.isArray(c.valori_ammessi) ? c.valori_ammessi.map(function(o) {
    return typeof o === 'object' && o ? { valore: String(o.valore), etichetta: String(o.etichetta || o.valore) } : { valore: String(o), etichetta: String(o) };
  }) : [];
  return opz.length ? opz : (riserva || []);
}

function etichettaOpzioneComp(codice, valore, riserva) {
  if (valore === null || valore === undefined || valore === '') return '';
  if (valore === 'non_noto') return 'non noto';
  const o = opzioniCatalogoComp(codice, riserva).find(function(x) { return x.valore === String(valore); });
  return o ? o.etichetta : String(valore).replace(/_/g, ' ');
}

// ── 1. Zona di lavorazione ────────────────────────────────────────────
// "Parete nord-est, corridoio E, piano primo"
function fraseZonaComp(z) {
  z = z || {};
  const pulito = function(x) { return x === null || x === undefined || x === 'non_noto' ? '' : String(x).trim(); };
  const elemento = pulito(z.elemento);
  const orient = Object.prototype.hasOwnProperty.call(ORIENTAMENTI_ZONA, pulito(z.orientamento))
    ? ORIENTAMENTI_ZONA[pulito(z.orientamento)] : pulito(z.orientamento).replace(/_/g, '-');
  const parti = [];
  if (elemento) {
    const e = ELEMENTI_ZONA.find(function(x) { return x.valore === elemento; });
    parti.push((e ? e.etichetta : etichettaOpzioneComp('zona_elemento', elemento)) + (orient ? ' ' + orient : ''));
  } else if (orient) {
    parti.push('lato ' + orient);
  }
  const locale = pulito(z.locale);
  if (locale) parti.push(locale);
  const piano = pulito(z.piano);
  if (piano) parti.push(/^piano\b/i.test(piano) ? piano : 'piano ' + piano);
  const frase = parti.join(', ');
  return frase ? frase.charAt(0).toUpperCase() + frase.slice(1) : '';
}

function zonaDalModuloComp() {
  const val = function(codice) {
    const nn = ge('msm-nn-' + codice);
    if (nn && nn.checked) return '';
    const el = ge('msm-c-' + codice);
    return el ? el.value : '';
  };
  return { piano: val('zona_piano'), locale: val('zona_locale'), elemento: val('zona_elemento'), orientamento: val('zona_orientamento') };
}

function aggiornaFraseZonaComp(ev) {
  const z = zonaDalModuloComp();
  // Solaio e pavimento: l'orientamento è "—" (si propone se è ancora vuoto)
  const orient = ge('msm-c-zona_orientamento');
  if (ev && ev.target && ev.target.id === 'msm-c-zona_elemento' && orient && !orient.value && !orient.disabled &&
      (z.elemento === 'solaio' || z.elemento === 'pavimento') && orient.querySelector('option[value="nessuno"]')) {
    orient.value = 'nessuno';
    z.orientamento = 'nessuno';
  }
  const box = ge('msm-zona-frase');
  if (!box) return;
  const frase = fraseZonaComp(z);
  box.innerHTML = frase
    ? '📍 <b>' + esc(frase) + '</b>'
    : '<span style="color:var(--m)">Compila i campi: la zona si scrive da sola qui.</span>';
}

function sistemaZonaComp() {
  const codici = ['zona_piano', 'zona_locale', 'zona_elemento', 'zona_orientamento'];
  const box = ge('msm-campi');
  if (!box || ge('msm-zona')) return;
  const campi = codici.map(function(k) { return box.querySelector('[data-campo-motore="' + k + '"]'); });
  if (campi.some(function(x) { return !x; })) return;
  const riquadro = document.createElement('div');
  riquadro.id = 'msm-zona';
  riquadro.style.cssText = 'border:1px solid var(--bo);border-radius:var(--rs);padding:10px;margin-bottom:12px;background:var(--bg)';
  riquadro.innerHTML = '<div style="font-size:13px;font-weight:700;margin-bottom:2px">📍 Zona di lavorazione</div>' +
    '<div style="font-size:12px;color:var(--m);margin-bottom:8px">Dove si lavora: piano, locale, elemento e lato. Per solaio e pavimento il lato è «—».</div>' +
    '<div class="fr" id="msm-zona-campi"></div>' +
    '<div id="msm-zona-frase" style="font-size:13px;margin-top:4px;overflow-wrap:anywhere"></div>';
  campi[0].parentNode.insertBefore(riquadro, campi[0]);
  const griglia = riquadro.querySelector('#msm-zona-campi');
  campi.forEach(function(x) { x.style.minWidth = '0'; griglia.appendChild(x); });
  riquadro.addEventListener('input', aggiornaFraseZonaComp);
  riquadro.addEventListener('change', aggiornaFraseZonaComp);
  aggiornaFraseZonaComp();
}

// ── 4. Attraversamenti: righe ─────────────────────────────────────────
function tipiAttraversamentoComp() {
  return opzioniCatalogoComp('tipo_attraversamento', TIPI_ATTRAVERSAMENTO_RISERVA);
}

function testoMisuraAttraversamento(r) {
  const n = function(x) { return typeof testoNumeroMotore === 'function' ? testoNumeroMotore(x) : String(x); };
  const pieno = function(x) { return x !== null && x !== undefined && x !== ''; };
  if (r.unita === 'cm' && (pieno(r.base) || pieno(r.altezza))) {
    return pieno(r.base) && pieno(r.altezza) ? n(r.base) + ' × ' + n(r.altezza) + ' cm' : (n(pieno(r.base) ? r.base : r.altezza) + ' cm');
  }
  if (pieno(r.diametro)) return 'Ø ' + n(r.diametro) + ' mm';
  if (pieno(r.misura_testo)) return r.misura_testo === 'non_noto' ? 'luce non nota' : 'luce: ' + r.misura_testo + ' (scritta prima)';
  return '';
}

function testoZonaRigaAttraversamento(r) {
  if (r.come_sopra === true) return 'zona: come sopra';
  const frase = fraseZonaComp(r);
  return frase ? 'zona: ' + frase : '';
}

// "1) Cavi × 12 · Ø 80 mm · zona: come sopra · nota"
function testoRigaAttraversamento(r, i) {
  r = r || {};
  const tipo = r.tipo ? etichettaOpzioneComp('tipo_attraversamento', r.tipo, TIPI_ATTRAVERSAMENTO_RISERVA) : 'Tipo da indicare';
  const quanti = r.quanti !== null && r.quanti !== undefined && r.quanti !== ''
    ? ' × ' + (typeof testoNumeroMotore === 'function' ? testoNumeroMotore(r.quanti) : r.quanti) : '';
  const parti = [tipo.charAt(0).toUpperCase() + tipo.slice(1) + quanti, testoMisuraAttraversamento(r), testoZonaRigaAttraversamento(r), r.nota ? String(r.nota) : '']
    .filter(Boolean);
  return (i + 1) + ') ' + parti.join(' · ');
}

function righeAttraversamenti(valore) {
  return Array.isArray(valore) && valore.length > 0 && valore.every(function(r) {
    return r && typeof r === 'object' && !('larghezza' in r) && !('angolo' in r) &&
      ('quanti' in r || 'come_sopra' in r || 'diametro' in r || 'base' in r || 'misura_testo' in r || 'tipo' in r);
  });
}

function htmlSelectComp(id, opzioni, scelto, conVuoto, extra) {
  scelto = scelto === null || scelto === undefined ? '' : String(scelto);
  const fuori = scelto && !opzioni.some(function(o) { return o.valore === scelto; });
  return '<select id="' + id + '"' + (extra || '') + '>' +
    (conVuoto ? '<option value="">' + conVuoto + '</option>' : '') +
    opzioni.map(function(o) { return '<option value="' + esc(o.valore) + '"' + (o.valore === scelto ? ' selected' : '') + '>' + esc(o.etichetta) + '</option>'; }).join('') +
    (fuori ? '<option value="' + esc(scelto) + '" selected>' + esc(scelto === 'non_noto' ? '❓ Non noto' : scelto + ' (non più in elenco)') + '</option>' : '') +
    '</select>';
}

function htmlRigaAttraversamento(r, i, indicativa) {
  r = r || {};
  const id = function(k) { return 'att-' + i + '-' + k; };
  const num = function(x) { return esc(typeof testoNumeroMotore === 'function' ? testoNumeroMotore(x) : (x == null ? '' : String(x))); };
  const unita = r.unita === 'cm' ? 'cm' : 'mm';
  const comeSopra = r.come_sopra !== false;
  const tipi = tipiAttraversamentoComp().slice();
  if (indicativa) tipi.push({ valore: 'non_noto', etichetta: '❓ Non noto' });
  const zonaPiena = !!(r.piano || r.locale || r.elemento || r.orientamento);
  return `<div class="msm-att-riga" data-riga="${i}" style="border:1px solid var(--bo);border-radius:var(--rs);padding:10px;margin-bottom:8px">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px">
      <b style="font-size:13px">Attraversamento ${i + 1}</b>
      <button type="button" class="btn sm" style="color:var(--r)" id="${id('togli')}" onclick="togliAttraversamentoComp(${i})">🗑️ Togli</button>
    </div>
    <div class="fr">
      <div class="f" style="min-width:0"><label for="${id('tipo')}">Tipo</label>${htmlSelectComp(id('tipo'), tipi, r.tipo, 'Seleziona')}</div>
      <div class="f" style="min-width:0"><label for="${id('quanti')}">Quanti</label>
        <input id="${id('quanti')}" inputmode="decimal" autocomplete="off" value="${num(r.quanti)}" placeholder="Es. 12"></div>
    </div>
    <div class="fr">
      <div class="f" style="min-width:0"><label for="${id('unita')}">Luce del foro in</label>
        <select id="${id('unita')}" onchange="cambiaUnitaAttraversamentoComp(${i})">
          <option value="mm"${unita === 'mm' ? ' selected' : ''}>mm (diametro)</option>
          <option value="cm"${unita === 'cm' ? ' selected' : ''}>cm (lineare)</option>
        </select></div>
      <div class="f" style="min-width:0">
        <div id="${id('mm')}"${unita === 'mm' ? '' : ' style="display:none"'}>
          <label for="${id('diametro')}">Diametro (mm)</label>
          <input id="${id('diametro')}" inputmode="decimal" autocomplete="off" value="${num(r.diametro)}" placeholder="Es. 80">
        </div>
        <div id="${id('cm')}"${unita === 'cm' ? '' : ' style="display:none"'}>
          <label for="${id('base')}">Base × altezza (cm)</label>
          <div style="display:flex;gap:4px;align-items:center">
            <input id="${id('base')}" inputmode="decimal" autocomplete="off" value="${num(r.base)}" placeholder="30" style="min-width:0;flex:1 1 0">
            <span>×</span>
            <input id="${id('altezza')}" inputmode="decimal" autocomplete="off" value="${num(r.altezza)}" placeholder="20" style="min-width:0;flex:1 1 0">
          </div>
        </div>
      </div>
    </div>
    <input type="hidden" id="${id('misura-testo')}" value="${esc(r.misura_testo || '')}">
    ${r.misura_testo ? `<div class="al2 w" id="${id('misura-nota')}" style="margin-bottom:8px;font-size:12px">Misura scritta prima: <b>${esc(r.misura_testo === 'non_noto' ? 'non nota' : r.misura_testo)}</b>. Resta così finché non scrivi i numeri.</div>` : ''}
    <label style="display:flex;gap:6px;align-items:center;font-size:13px;font-weight:400;margin:2px 0 6px">
      <input type="checkbox" id="${id('come-sopra')}" style="width:auto"${comeSopra ? ' checked' : ''} onchange="cambiaZonaAttraversamentoComp(${i})">
      📍 Zona: come sopra (la zona della scheda)
    </label>
    <div id="${id('zona')}"${comeSopra ? ' style="display:none"' : ''}>
      <div class="fr">
        <div class="f" style="min-width:0"><label for="${id('piano')}">Piano</label><input id="${id('piano')}" maxlength="80" value="${esc(r.piano || '')}"></div>
        <div class="f" style="min-width:0"><label for="${id('locale')}">Locale o corridoio</label><input id="${id('locale')}" maxlength="120" value="${esc(r.locale || '')}"></div>
      </div>
      <div class="fr">
        <div class="f" style="min-width:0"><label for="${id('elemento')}">Elemento</label>${htmlSelectComp(id('elemento'), opzioniCatalogoComp('zona_elemento', ELEMENTI_ZONA), r.elemento, 'Seleziona')}</div>
        <div class="f" style="min-width:0"><label for="${id('orientamento')}">Orientamento</label>${htmlSelectComp(id('orientamento'), opzioniCatalogoComp('zona_orientamento', []), r.orientamento, 'Seleziona')}</div>
      </div>
      ${!comeSopra && !zonaPiena ? '<div style="font-size:12px;color:var(--m);margin-bottom:6px">Zona non scritta: scrivila qui o spunta «come sopra».</div>' : ''}
    </div>
    <div class="f" style="margin-bottom:0"><label for="${id('nota')}">Nota <span style="font-weight:400;color:var(--m)">(facoltativa)</span></label>
      <input id="${id('nota')}" maxlength="300" value="${esc(r.nota || '')}"></div>
  </div>`;
}

function htmlRigheAttraversamentiComp(lista, indicativa) {
  return lista.map(function(r, i) { return htmlRigaAttraversamento(r, i, indicativa); }).join('');
}

function indicativaComp() {
  return v('msm-tipo-richiesta') === 'indicativa' || (!ge('msm-tipo-richiesta') && (MOTORE_SCHEDE.datiBase || {}).tipo_richiesta === 'indicativa');
}

// Righe scritte nel modulo (anche vuote, con i numeri non validi come testo)
function righeDalModuloComp(tutte) {
  const box = ge('msm-att-righe');
  if (!box) return null;
  const righe = [];
  box.querySelectorAll('.msm-att-riga').forEach(function(el) {
    const i = el.getAttribute('data-riga');
    const val = function(k) { const x = ge('att-' + i + '-' + k); return x ? String(x.value || '').trim() : ''; };
    const numero = function(k) {
      const t = val(k);
      if (!t) return '';
      const n = numeroMotore(t);
      return n === null ? '' : (isNaN(n) ? t : n);
    };
    const r = {};
    if (val('tipo')) r.tipo = val('tipo');
    const q = numero('quanti');
    if (q !== '') r.quanti = q;
    r.unita = val('unita') === 'cm' ? 'cm' : 'mm';
    if (r.unita === 'mm') {
      const d = numero('diametro');
      if (d !== '') r.diametro = d;
    } else {
      const b = numero('base'); const h = numero('altezza');
      if (b !== '') r.base = b;
      if (h !== '') r.altezza = h;
    }
    const testoPrima = val('misura-testo');
    if (testoPrima && !('diametro' in r) && !('base' in r) && !('altezza' in r)) r.misura_testo = testoPrima;
    const cs = ge('att-' + i + '-come-sopra');
    r.come_sopra = !!(cs && cs.checked);
    if (!r.come_sopra) {
      ['piano', 'locale', 'elemento', 'orientamento'].forEach(function(k) { if (val(k)) r[k] = val(k); });
    }
    if (val('nota')) r.nota = val('nota');
    const vuota = !r.tipo && !('quanti' in r) && !('diametro' in r) && !('base' in r) && !('altezza' in r) &&
      !r.misura_testo && !r.nota && !r.piano && !r.locale && !r.elemento && !r.orientamento;
    if (tutte || !vuota) righe.push(r);
  });
  return righe;
}

function sommaAttraversamentiComp(righe) {
  let somma = 0; let con = false;
  (righe || []).forEach(function(r) {
    if (typeof r.quanti === 'number' && isFinite(r.quanti)) { somma += r.quanti; con = true; }
  });
  return con ? somma : '';
}

function aggiornaNumeroAttraversamentiComp() {
  const el = ge('msm-c-numero_attraversamenti');
  if (!el || !ge('msm-att-righe')) return;
  const s = sommaAttraversamentiComp(righeDalModuloComp(false));
  el.value = s === '' ? '' : testoNumeroMotore(s);
}

function ridisegnaRigheAttraversamentiComp(righe) {
  const box = ge('msm-att-righe');
  if (!box) return;
  box.innerHTML = righe.length ? htmlRigheAttraversamentiComp(righe, indicativaComp())
    : '<div class="empty" style="padding:10px" id="msm-att-vuoto">Nessun attraversamento inserito.</div>';
  aggiornaNumeroAttraversamentiComp();
}

function aggiungiAttraversamentoComp() {
  const righe = righeDalModuloComp(true) || [];
  righe.push({ unita: 'mm', come_sopra: true });
  ridisegnaRigheAttraversamentiComp(righe);
  if (typeof segnaSchedaRilievoModificata === 'function') segnaSchedaRilievoModificata();
  const nuovo = ge('att-' + (righe.length - 1) + '-tipo');
  if (nuovo) nuovo.focus();
}

function togliAttraversamentoComp(i) {
  const righe = righeDalModuloComp(true) || [];
  righe.splice(i, 1);
  ridisegnaRigheAttraversamentiComp(righe);
  if (typeof segnaSchedaRilievoModificata === 'function') segnaSchedaRilievoModificata();
}

function cambiaUnitaAttraversamentoComp(i) {
  const cm = v('att-' + i + '-unita') === 'cm';
  if (ge('att-' + i + '-mm')) ge('att-' + i + '-mm').style.display = cm ? 'none' : '';
  if (ge('att-' + i + '-cm')) ge('att-' + i + '-cm').style.display = cm ? '' : 'none';
}

function cambiaZonaAttraversamentoComp(i) {
  const cs = ge('att-' + i + '-come-sopra');
  const z = ge('att-' + i + '-zona');
  if (cs && z) z.style.display = cs.checked ? 'none' : '';
}

// Numeri delle righe non validi: elenco di {codice, etichetta} come numeriNonValidiMotore
function numeriNonValidiAttraversamenti(righe) {
  const sbagliati = [];
  (Array.isArray(righe) ? righe : []).forEach(function(r, i) {
    if (!r || typeof r !== 'object') return;
    [['quanti', 'quanti'], ['diametro', 'diametro'], ['base', 'base'], ['altezza', 'altezza']].forEach(function(x) {
      const val = r[x[0]];
      if (val === undefined || val === null || val === '') return;
      if (typeof val !== 'number' || !isFinite(val) || val <= 0) {
        sbagliati.push({ codice: 'attraversamenti', etichetta: 'Attraversamento ' + (i + 1) + ', ' + x[1] + ' (numero maggiore di 0)', riga: i, campo: x[0] });
      }
    });
  });
  return sbagliati;
}

function sistemaNumeroAttraversamentiComp() {
  const el = ge('msm-c-numero_attraversamenti');
  if (!el || !ge('msm-att-righe') || el.dataset.compAuto) return;
  el.dataset.compAuto = '1';
  el.readOnly = true;
  el.disabled = false;
  el.style.background = 'var(--bg)';
  el.setAttribute('aria-readonly', 'true');
  const nn = ge('msm-nn-numero_attraversamenti');
  if (nn) { nn.checked = false; nn.disabled = true; if (nn.parentNode) nn.parentNode.style.display = 'none'; }
  const box = el.closest('[data-campo-motore]');
  if (box && !ge('msm-numero-att-nota')) {
    box.insertAdjacentHTML('beforeend', '<div id="msm-numero-att-nota" style="font-size:11px;color:var(--m);margin-top:3px">Si conta da solo: somma dei «quanti» delle righe qui sopra.</div>');
  }
  aggiornaNumeroAttraversamentiComp();
}

// Riquadri della scheda dopo ogni disegno del modulo
function sistemaSchedaCompartimentazione() {
  if (!schedaCompAttiva() || MOTORE_SCHEDE.famiglia !== FAMIGLIA_COMP || !ge('msm-campi')) return;
  sistemaZonaComp();
  sistemaNumeroAttraversamentiComp();
  // Il modulo di prima (js/18a) ha classe e minuti separati, tipo, foro e
  // posizione: con le schede aggiornate da sql/312 mostrerebbe campi vuoti
  const prima = ge('msm-modulo-prima');
  if (prima && prima.parentNode) prima.parentNode.style.display = 'none';
  aggiornaNumeroAttraversamentiComp();
}

if (typeof htmlElencoMotore === 'function') {
  const htmlElencoMotoreSenzaComp = htmlElencoMotore;
  // eslint-disable-next-line no-global-assign
  htmlElencoMotore = function(c, valore, solaLettura) {
    if (!c || c.codice !== 'attraversamenti' || !schedaCompAttiva() || solaLettura || MOTORE_SCHEDE.famiglia !== FAMIGLIA_COMP) {
      return htmlElencoMotoreSenzaComp.apply(this, arguments);
    }
    const lista = Array.isArray(valore) ? valore.filter(function(r) { return r && typeof r === 'object'; }) : [];
    const altro = !Array.isArray(valore) && valore !== null && valore !== undefined && valore !== '' && valore !== 'non_noto';
    const righe = lista.length ? lista : [{ unita: 'mm', come_sopra: true }];
    const indicativa = (MOTORE_SCHEDE.datiBase || {}).tipo_richiesta === 'indicativa';
    return `
      <div style="font-size:12px;color:var(--m);margin-bottom:8px">Una riga per tipo di attraversamento: quanti sono, luce del foro (diametro in mm oppure base × altezza in cm) e zona.</div>
      ${altro ? `<div class="al2 w" style="margin-bottom:8px">Salvato prima come testo: <b>${esc(String(valore))}</b>. Resta così finché non scrivi le righe.</div>` : ''}
      <div id="msm-att-righe" oninput="aggiornaNumeroAttraversamentiComp()" onchange="aggiornaNumeroAttraversamentiComp()">${htmlRigheAttraversamentiComp(righe, indicativa)}</div>
      <button type="button" class="btn sm" id="msm-att-aggiungi" style="margin-top:2px" onclick="aggiungiAttraversamentoComp()">+ Aggiungi attraversamento</button>`;
  };
}

if (typeof leggiElencoMotore === 'function') {
  const leggiElencoMotoreSenzaComp = leggiElencoMotore;
  // eslint-disable-next-line no-global-assign
  leggiElencoMotore = function(c) {
    if (!c || c.codice !== 'attraversamenti' || !ge('msm-att-righe') || !ge('msm-att-aggiungi')) {
      return leggiElencoMotoreSenzaComp.apply(this, arguments);
    }
    const righe = righeDalModuloComp(false);
    const prima = (MOTORE_SCHEDE.datiBase || {})[c.codice];
    if (!righe.length && !Array.isArray(prima) && prima !== null && prima !== undefined && prima !== '') return undefined; // testo di prima
    return righe;
  };
}

if (typeof numeriNonValidiMotore === 'function') {
  const numeriNonValidiMotoreSenzaComp = numeriNonValidiMotore;
  // eslint-disable-next-line no-global-assign
  numeriNonValidiMotore = function(dati, lav) {
    const base = numeriNonValidiMotoreSenzaComp.apply(this, arguments);
    if (!lav || lav.codice !== FAMIGLIA_COMP || !dati) return base;
    const righe = numeriNonValidiAttraversamenti(dati.attraversamenti);
    if (righe.length && ge('att-' + righe[0].riga + '-' + righe[0].campo)) {
      setTimeout(function() { const el = ge('att-' + righe[0].riga + '-' + righe[0].campo); if (el) el.focus(); }, 0);
    }
    return base.concat(righe);
  };
}

if (typeof disegnaSchedaMotore === 'function') {
  const disegnaSchedaMotoreSenzaComp = disegnaSchedaMotore;
  // eslint-disable-next-line no-global-assign
  disegnaSchedaMotore = async function() {
    if (MOTORE_SCHEDE.famiglia === FAMIGLIA_COMP) await verificaSchedaCompartimentazione();
    const esito = await disegnaSchedaMotoreSenzaComp.apply(this, arguments);
    sistemaSchedaCompartimentazione();
    return esito;
  };
}

if (typeof cambiaTipoRichiestaMotore === 'function') {
  const cambiaTipoRichiestaMotoreSenzaComp = cambiaTipoRichiestaMotore;
  // eslint-disable-next-line no-global-assign
  cambiaTipoRichiestaMotore = function() {
    const esito = cambiaTipoRichiestaMotoreSenzaComp.apply(this, arguments);
    sistemaSchedaCompartimentazione();
    return esito;
  };
}

// La verifica di sql/312 prima di aprire la scheda: serve per le colonne del progetto
if (typeof apriSchedaMotore === 'function') {
  const apriSchedaMotoreSenzaComp = apriSchedaMotore;
  // eslint-disable-next-line no-global-assign
  apriSchedaMotore = async function() {
    await verificaSchedaCompartimentazione();
    return apriSchedaMotoreSenzaComp.apply(this, arguments);
  };
}

// Righe nei documenti a valle (preventivo, copia di Acquisti, PDF, scheda cantiere)
if (typeof valoreSchedaTecnica === 'function') {
  const valoreSchedaTecnicaSenzaComp = valoreSchedaTecnica;
  // eslint-disable-next-line no-global-assign
  valoreSchedaTecnica = function(valore) {
    if (righeAttraversamenti(valore)) return valore.map(testoRigaAttraversamento).join('\n');
    return valoreSchedaTecnicaSenzaComp.apply(this, arguments);
  };
}

// ── 3a. Fonte del dato: riferimento e data del documento ──────────────
function htmlDettaglioFonteDatoComp(codice, voce, problema) {
  if (!voce || !voce.fonte) return '';
  const d = DETTAGLIO_FONTE_DATO[voce.fonte] || { rif: 'Es. numero o nome del documento', data: 'Data del documento' };
  const cambiato = problema === 'il dato è cambiato dopo la fonte';
  const dis = cambiato ? ' disabled' : '';
  const avviso = avvisoDataDocumento(voce.data_documento);
  const k = esc(codice);
  let prima = '';
  if (voce.prima_312 && cambiato) {
    const p = voce.prima_312;
    prima = '<div style="font-size:11px;color:var(--m);margin-top:4px">Fonte unita con l’aggiornamento della scheda: prima la classe era «' +
      esc(p.classe_valore || p.classe && p.classe.valore || '—') + '» e i minuti «' + esc(p.minuti_valore || p.minuti && p.minuti.valore || '—') +
      '». Controlla che il documento valga per la classe di adesso.</div>';
  }
  return `<div class="fr" style="margin-top:6px">
      <div class="f" style="min-width:0;margin-bottom:0"><label for="msm-frif-${k}" style="font-size:12px">Riferimento del documento</label>
        <input id="msm-frif-${k}" maxlength="200" value="${esc(voce.riferimento || '')}" placeholder="${esc(d.rif)}"${dis} onchange="cambiaDettaglioFonteComp('${k}')"></div>
      <div class="f" style="min-width:0;margin-bottom:0"><label for="msm-fdata-${k}" style="font-size:12px">${esc(d.data)}</label>
        <input id="msm-fdata-${k}" type="date" value="${esc(voce.data_documento || '')}"${dis} onchange="cambiaDettaglioFonteComp('${k}')"></div>
    </div>
    ${cambiato ? '<div style="font-size:11px;color:var(--m);margin-top:3px">Riferimento e data si cambiano dopo aver confermato la fonte per il dato nuovo.</div>' : ''}
    <div id="msm-fdata-avviso-${k}" style="font-size:12px;color:#854F0B;margin-top:4px${avviso ? '' : ';display:none'}">⚠️ ${esc(avviso.charAt(0).toUpperCase() + avviso.slice(1))}</div>
    ${prima}`;
}

function cambiaDettaglioFonteComp(codice) {
  const voce = Object.assign({}, (MOTORE_SCHEDE.fonti || {})[codice] || {});
  if (!voce.fonte) return;
  const rif = String(v('msm-frif-' + codice) || '').trim();
  const data = String(v('msm-fdata-' + codice) || '').trim();
  if (rif) voce.riferimento = rif; else delete voce.riferimento;
  if (data) voce.data_documento = data; else delete voce.data_documento;
  voce.valore = valoreAttualeCampoMotore(codice);
  if (!MOTORE_SCHEDE.fonti) MOTORE_SCHEDE.fonti = {};
  if (!MOTORE_SCHEDE.fontiToccate) MOTORE_SCHEDE.fontiToccate = {};
  MOTORE_SCHEDE.fonti[codice] = voce;
  MOTORE_SCHEDE.fontiToccate[codice] = true;
  if (typeof segnaSchedaRilievoModificata === 'function') segnaSchedaRilievoModificata();
  // Solo l'avviso: il resto del riquadro non si ridisegna (il cursore resta dov'è)
  const box = ge('msm-fdata-avviso-' + codice);
  const avviso = avvisoDataDocumento(data);
  if (box) {
    box.style.display = avviso ? '' : 'none';
    box.textContent = avviso ? '⚠️ ' + avviso.charAt(0).toUpperCase() + avviso.slice(1) : '';
  }
}

if (typeof htmlInternoFonteMotore === 'function') {
  const htmlInternoFonteMotoreSenzaComp = htmlInternoFonteMotore;
  // eslint-disable-next-line no-global-assign
  htmlInternoFonteMotore = function(codice, valoreDisegno) {
    const html = htmlInternoFonteMotoreSenzaComp.apply(this, arguments);
    if (!schedaCompAttiva()) return html;
    const voce = (MOTORE_SCHEDE.fonti || {})[codice] || null;
    if (!voce || !voce.fonte) return html;
    const toccata = !!(MOTORE_SCHEDE.fontiToccate || {})[codice];
    const valore = arguments.length > 1 ? valoreDisegno : valoreAttualeCampoMotore(codice);
    return html + htmlDettaglioFonteDatoComp(codice, voce, problemaFonteDato(voce, valore, toccata));
  };
}

// Sotto il dato, nei documenti a valle: "Rif. … · documento del …" e l'avviso
if (typeof htmlFonteDatoScheda === 'function') {
  const htmlFonteDatoSchedaSenzaComp = htmlFonteDatoScheda;
  // eslint-disable-next-line no-global-assign
  htmlFonteDatoScheda = function(scheda, chiave) {
    const html = htmlFonteDatoSchedaSenzaComp.apply(this, arguments);
    if (!html || !scheda || !scheda.dati) return html;
    const voce = (scheda.dati.fonti_normative || {})[chiave];
    if (!voce || (!voce.riferimento && !voce.data_documento)) return html;
    const avviso = avvisoDataDocumento(voce.data_documento);
    const extra = (voce.riferimento ? ' · Rif. ' + esc(voce.riferimento) : '') +
      (voce.data_documento ? ' · documento del ' + esc(dataItalianaComp(voce.data_documento)) : '') +
      (avviso ? ' <span style="color:#854F0B">⚠️ ' + esc(avviso) + '</span>' : '');
    const fine = html.lastIndexOf('</div>');
    return fine < 0 ? html : html.slice(0, fine) + extra + html.slice(fine);
  };
}

// ── 3b. Fonte del rilievo del progetto: data e dettaglio ──────────────
function testoFonteRilievoDettaglio(progetto) {
  if (!progetto || !progetto.fonte_rilievo) return '';
  const d = DETTAGLIO_FONTE_RILIEVO[progetto.fonte_rilievo];
  const parti = [];
  if (progetto.fonte_rilievo_dettaglio) parti.push((d ? d.dett + ': ' : '') + progetto.fonte_rilievo_dettaglio);
  if (progetto.fonte_rilievo_data) parti.push((d ? d.data.toLowerCase() : 'data') + ' ' + dataItalianaComp(progetto.fonte_rilievo_data));
  return parti.length ? ' · ' + parti.join(' · ') : '';
}

function htmlDettaglioFonteRilievo(prefisso, fonte, data, dettaglio, puo, salvaSubito) {
  const d = DETTAGLIO_FONTE_RILIEVO[fonte];
  if (!d) return '';
  const dis = puo ? '' : ' disabled';
  const azione = salvaSubito ? ' onchange="salvaFonteRilievoDettaglioMotore()"' : ' onchange="aggiornaAvvisoFonteRilievoComp(\'' + prefisso + '\')"';
  const avviso = avvisoDataDocumento(data);
  return `<div class="fr" style="margin-top:6px">
      <div class="f" style="min-width:0;margin-bottom:0"><label for="${prefisso}-data" style="font-size:12px">${esc(d.data)}</label>
        <input id="${prefisso}-data" type="date" value="${esc(data || '')}"${dis}${azione}></div>
      <div class="f" style="min-width:0;margin-bottom:0"><label for="${prefisso}-dettaglio" style="font-size:12px">${esc(d.dett)}</label>
        <input id="${prefisso}-dettaglio" maxlength="300" value="${esc(dettaglio || '')}" placeholder="${esc(d.segnaposto)}"${dis}${azione}></div>
    </div>
    <div id="${prefisso}-avviso" style="font-size:12px;color:#854F0B;margin-top:4px${avviso ? '' : ';display:none'}">${avviso ? '⚠️ ' + esc(avviso.charAt(0).toUpperCase() + avviso.slice(1)) : ''}</div>`;
}

function aggiornaAvvisoFonteRilievoComp(prefisso) {
  const box = ge(prefisso + '-avviso');
  if (!box) return;
  const avviso = avvisoDataDocumento(v(prefisso + '-data'));
  box.style.display = avviso ? '' : 'none';
  box.textContent = avviso ? '⚠️ ' + avviso.charAt(0).toUpperCase() + avviso.slice(1) : '';
}

// Scheda del motore: sotto il menu della fonte del rilievo, salvati subito
function ridisegnaDettaglioFonteRilievoMotore() {
  const box = ge('msm-fonte-rilievo-dett');
  const p = MOTORE_SCHEDE.progetto;
  if (!box || !p) return;
  const puo = ['rappresentante', 'ingegnere', 'titolare'].includes(ROLE);
  box.innerHTML = htmlDettaglioFonteRilievo('msm-fonte-rilievo', p.fonte_rilievo, p.fonte_rilievo_data, p.fonte_rilievo_dettaglio, puo, true);
}

if (typeof htmlFonteRilievoMotore === 'function') {
  const htmlFonteRilievoMotoreSenzaComp = htmlFonteRilievoMotore;
  // eslint-disable-next-line no-global-assign
  htmlFonteRilievoMotore = function() {
    const html = htmlFonteRilievoMotoreSenzaComp.apply(this, arguments);
    if (!html || !schedaCompAttiva() || !MOTORE_SCHEDE.progetto || !('fonte_rilievo_data' in MOTORE_SCHEDE.progetto)) return html;
    const p = MOTORE_SCHEDE.progetto;
    const puo = ['rappresentante', 'ingegnere', 'titolare'].includes(ROLE);
    return html + '<div id="msm-fonte-rilievo-dett">' +
      htmlDettaglioFonteRilievo('msm-fonte-rilievo', p.fonte_rilievo, p.fonte_rilievo_data, p.fonte_rilievo_dettaglio, puo, true) + '</div>';
  };
}

if (typeof salvaFonteRilievoMotore === 'function') {
  const salvaFonteRilievoMotoreSenzaComp = salvaFonteRilievoMotore;
  // eslint-disable-next-line no-global-assign
  salvaFonteRilievoMotore = async function() {
    const esito = await salvaFonteRilievoMotoreSenzaComp.apply(this, arguments);
    if (schedaCompAttiva()) ridisegnaDettaglioFonteRilievoMotore();
    return esito;
  };
}

async function salvaFonteRilievoDettaglioMotore() {
  const p = MOTORE_SCHEDE.progetto;
  if (!p || !ge('msm-fonte-rilievo-data')) return;
  const nuovi = {
    fonte_rilievo_data: v('msm-fonte-rilievo-data') || null,
    fonte_rilievo_dettaglio: String(v('msm-fonte-rilievo-dettaglio') || '').trim() || null
  };
  aggiornaAvvisoFonteRilievoComp('msm-fonte-rilievo');
  const { data, error } = await db.from('progetti_tecnici').update(nuovi).eq('id', p.id).select('id');
  if (error || !data || !data.length) {
    ridisegnaDettaglioFonteRilievoMotore(); // torna com'era
    toast('Dettaglio della fonte non salvato: ' + (error ? (error.code === '22023' ? 'la data non può essere nel futuro' : error.message) : 'il progetto non si può modificare in questo stato'), 'err');
    return;
  }
  p.fonte_rilievo_data = nuovi.fonte_rilievo_data;
  p.fonte_rilievo_dettaglio = nuovi.fonte_rilievo_dettaglio;
  toast('Fonte del rilievo salvata', 'ok');
}

// Finestra del progetto (js/17): stessi due campi sotto "Fonte del rilievo"
let PROGETTO_FONTE_RILIEVO_COMP = null;

function disegnaDettaglioFonteRilievoProgetto() {
  const box = ge('mp-fonte-rilievo-box');
  if (!box) return;
  let dett = ge('mp-fonte-rilievo-dett');
  if (!schedaCompAttiva() || box.style.display === 'none') { if (dett) dett.remove(); return; }
  if (!dett) {
    dett = document.createElement('div');
    dett.id = 'mp-fonte-rilievo-dett';
    box.appendChild(dett);
  }
  const fonte = v('mp-fonte-rilievo');
  const prima = PROGETTO_FONTE_RILIEVO_COMP || {};
  // Cambiando la fonte quello già scritto resta (si cambia a mano se serve)
  const data = ge('mp-fonte-rilievo-data') ? v('mp-fonte-rilievo-data') : prima.fonte_rilievo_data;
  const dettaglio = ge('mp-fonte-rilievo-dettaglio') ? v('mp-fonte-rilievo-dettaglio') : prima.fonte_rilievo_dettaglio;
  const sel = ge('mp-fonte-rilievo');
  dett.innerHTML = htmlDettaglioFonteRilievo('mp-fonte-rilievo', fonte, data, dettaglio, !(sel && sel.disabled), false);
}

// Per il salvataggio del progetto (js/17): {} = niente da mandare
function datiFonteRilievoDettaglioProgetto() {
  if (!schedaCompAttiva() || !ge('mp-fonte-rilievo-dett')) return {};
  const sel = ge('mp-fonte-rilievo');
  if (!sel || sel.disabled) return {};
  if (!ge('mp-fonte-rilievo-data')) return { fonte_rilievo_data: null, fonte_rilievo_dettaglio: null }; // fonte tolta
  return {
    fonte_rilievo_data: v('mp-fonte-rilievo-data') || null,
    fonte_rilievo_dettaglio: String(v('mp-fonte-rilievo-dettaglio') || '').trim() || null
  };
}

if (typeof mostraFonteRilievoProgetto === 'function') {
  const mostraFonteRilievoProgettoSenzaComp = mostraFonteRilievoProgetto;
  // eslint-disable-next-line no-global-assign
  mostraFonteRilievoProgetto = async function(progetto) {
    const vecchio = ge('mp-fonte-rilievo-dett');
    if (vecchio) vecchio.remove();
    PROGETTO_FONTE_RILIEVO_COMP = progetto || null;
    const esito = await mostraFonteRilievoProgettoSenzaComp.apply(this, arguments);
    await verificaSchedaCompartimentazione();
    disegnaDettaglioFonteRilievoProgetto();
    return esito;
  };
}

if (typeof aggiornaNotaFonteRilievoProgetto === 'function') {
  const aggiornaNotaFonteRilievoProgettoSenzaComp = aggiornaNotaFonteRilievoProgetto;
  // eslint-disable-next-line no-global-assign
  aggiornaNotaFonteRilievoProgetto = function() {
    const esito = aggiornaNotaFonteRilievoProgettoSenzaComp.apply(this, arguments);
    if (ge('mp-fonte-rilievo-dett')) disegnaDettaglioFonteRilievoProgetto();
    return esito;
  };
}
