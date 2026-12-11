// ════════════════════════════════════════════════════════════════════
// 159 — F16.20 Modelli di preventivo in tabella e valutatore sicuro delle
// formule (sql/319)
// ════════════════════════════════════════════════════════════════════
// (Il piano diceva js/58: numero cambiato da Erika, piano F16 del 03/12; il
// primo libero era 159.)
// Il titolare e l'ingegnere scrivono i MODELLI DI PREVENTIVO (tabella
// modelli_preventivo): per una lavorazione del catalogo (sql/75) le righe
// impianto → componente → sottocomponente, il prodotto del catalogo, la
// FORMULA della quantità sui dati del rilievo, la CONDIZIONE (facoltativa),
// l'arrotondamento e «obbligatoria». Versioni: bozza → attivo (solo il
// titolare; il modello attivo di prima passa a ritirato) → ritirato. Un
// modello attivo o ritirato non si cambia: «📄 Nuova versione».
// La generazione delle voci del preventivo dai modelli è F16.21: qui solo
// tabella, valutatore, controllo al salvataggio e la pagina per scrivere e
// PROVARE i modelli. Acquisti e gli altri ruoli non vedono nulla di nuovo.
//
// VALUTATORE SICURO (niente eval, niente new Function, niente Function):
// tokenizzatore + parser a discesa ricorsiva con precedenza, ELENCO CHIUSO:
//   numeri (punto per i decimali), testi tra virgolette (valori dei menu),
//   + - * /  ( )  ,  = <> < > <= >=  parole e, o, non, vero, falso,
//   funzioni arrotonda(x[, decimali]), min(a, b, ...), max(a, b, ...),
//   se(condizione, allora, altrimenti),
//   e SOLO i codici dei campi attivi della lavorazione (numero, menu, si/no,
//   testo: lavorazioni_campi). Ogni altra cosa è rifiutata.
// Lo STESSO controllo dei nomi (caratteri, funzioni, campi) lo fa il
// database al salvataggio (formula_modello_errore di sql/319, 22023): una
// formula sbagliata scritta da console non entra.
// Funzioni per F16.21: analizzaFormulaModello(testo, campi),
// calcolaFormulaModello(albero, valori), calcolaRigaModello(riga, valori,
// campi), controllaRigheModello(righe, campi), campiFormulaLavorazione(lav).
//
// Dove: Impostazioni del titolare (riquadro si-modelli-prev-card) e
// «🧮 Modelli di preventivo» nella pagina Verifiche tecniche (ingegnere e
// titolare). Finestre m-modelli-preventivo (elenco, id mmp-) e
// m-modello-preventivo (modello, id mmp1-).
// Senza sql/319 (RPC modelli_preventivo_attivi assente): nessun bottone,
// nessun riquadro, una sola richiesta per sapere che il file non c'è.
// Agganci: loadVerificheTecniche (js/16, avvolta qui), loadImp (js/10).
// ════════════════════════════════════════════════════════════════════

// ── Valutatore delle formule (JavaScript puro) ──────────────────────────
// Caratteri invisibili copiati da Word/Excel: tolti (BOM, spazi a larghezza
// zero) o resi spazio normale (spazio non separabile), sia nel controllo sia
// al salvataggio, così sito e database leggono la stessa formula.
function pulisciTestoFormulaModello(testo) {
  return String(testo === null || testo === undefined ? '' : testo)
    .replace(/[\uFEFF\u200B-\u200D\u2060]/g, '')
    .replace(/[\u00A0\u202F\u2007]/g, ' ');
}
const FUNZIONI_FORMULA_MODELLO = {
  arrotonda: { min: 1, max: 2, uso: 'arrotonda(x) o arrotonda(x, decimali)' },
  min: { min: 1, max: 20, uso: 'min(a, b, ...)' },
  max: { min: 1, max: 20, uso: 'max(a, b, ...)' },
  se: { min: 3, max: 3, uso: 'se(condizione, allora, altrimenti)' }
};
const PAROLE_FORMULA_MODELLO = ['e', 'o', 'non', 'vero', 'falso'];
const TIPI_CAMPO_FORMULA_MODELLO = ['numero', 'menu', 'si_no', 'testo'];
const LUNGHEZZA_FORMULA_MODELLO = 500;
const PROFONDITA_FORMULA_MODELLO = 40;

function ErroreFormulaModello(messaggio) { this.message = messaggio; }

// Solo chiavi proprie degli elenchi chiusi (mai constructor, __proto__...)
function haChiaveModello(oggetto, chiave) { return Object.prototype.hasOwnProperty.call(oggetto, chiave); }

// Codici ammessi: array, Set o lavorazione del catalogo → Set minuscolo
function insiemeCampiFormulaModello(campi) {
  const s = new Set();
  if (!campi) return s;
  if (campi instanceof Set) { campi.forEach(function(c) { s.add(String(c).toLowerCase()); }); return s; }
  (Array.isArray(campi) ? campi : []).forEach(function(c) {
    const codice = c && typeof c === 'object' ? c.codice : c;
    if (codice) s.add(String(codice).toLowerCase());
  });
  return s;
}

// Codici dei campi di una lavorazione del catalogo che una formula può usare
// (stesso elenco del database: attivi, tipo numero, menu, si/no, testo)
function campiFormulaLavorazione(lav) {
  return ((lav && lav.lavorazioni_campi) || []).filter(function(c) {
    return c.attivo !== false && TIPI_CAMPO_FORMULA_MODELLO.includes(c.tipo);
  });
}

function tokenFormulaModello(testo) {
  const t = pulisciTestoFormulaModello(testo);
  const out = [];
  let i = 0;
  while (i < t.length) {
    const c = t[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9]/.test(c)) {
      const m = /^[0-9]+(\.[0-9]+)?/.exec(t.slice(i));
      const dopo = t[i + m[0].length];
      if (dopo !== undefined && /[A-Za-z_0-9.]/.test(dopo)) {
        throw new ErroreFormulaModello('numero scritto male vicino a «' + t.slice(i, i + m[0].length + 1) + '» (per i decimali usa il punto, es. 2.5)');
      }
      out.push({ t: 'num', v: Number(m[0]), p: i });
      i += m[0].length; continue;
    }
    if (c === '"' || c === "'") {
      const fine = t.indexOf(c, i + 1);
      if (fine < 0) throw new ErroreFormulaModello('virgolette non chiuse');
      out.push({ t: 'str', v: t.slice(i + 1, fine), p: i });
      i = fine + 1; continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(t.slice(i));
      out.push({ t: 'nome', v: m[0].toLowerCase(), scritto: m[0], p: i });
      i += m[0].length; continue;
    }
    const due = t.slice(i, i + 2);
    if (due === '<=' || due === '>=' || due === '<>') { out.push({ t: 'op', v: due, p: i }); i += 2; continue; }
    if ('+-*/(),=<>'.indexOf(c) >= 0) { out.push({ t: 'op', v: c, p: i }); i++; continue; }
    throw new ErroreFormulaModello('carattere non ammesso «' + c + '» (ammessi: + - * / ( ) , . < > = e i nomi dei campi)');
  }
  return out;
}

// Parser a precedenza (dal più debole): o → e → non → confronto → + - →
// * / → segno → valore. Restituisce l'albero; ogni errore è un messaggio.
function alberoFormulaModello(token, campi) {
  let k = 0;
  let profondita = 0;
  const usati = new Set();
  const guarda = function() { return token[k]; };
  const eOp = function(v) { const x = token[k]; return !!x && x.t === 'op' && x.v === v; };
  const eParola = function(v) { const x = token[k]; return !!x && x.t === 'nome' && x.v === v; };
  const descrivi = function(x) { return !x ? 'la fine' : (x.t === 'str' ? '"' + x.v + '"' : '«' + (x.scritto || x.v) + '»'); };
  const atteso = function(cosa) { throw new ErroreFormulaModello('manca ' + cosa + ' prima di ' + descrivi(guarda())); };
  const entra = function() { if (++profondita > PROFONDITA_FORMULA_MODELLO) throw new ErroreFormulaModello('troppe parentesi una dentro l\'altra'); };

  function espressione() { entra(); const r = o(); profondita--; return r; }
  function o() {
    let a = e();
    while (eParola('o')) { k++; a = { t: 'o', a: a, b: e() }; }
    return a;
  }
  function e() {
    let a = non();
    while (eParola('e')) { k++; a = { t: 'e', a: a, b: non() }; }
    return a;
  }
  function non() {
    if (eParola('non')) { k++; entra(); const r = { t: 'non', a: non() }; profondita--; return r; }
    return confronto();
  }
  function confronto() {
    const a = somma();
    const x = guarda();
    if (x && x.t === 'op' && ['=', '<>', '<', '>', '<=', '>='].includes(x.v)) {
      k++;
      const b = somma();
      const y = guarda();
      if (y && y.t === 'op' && ['=', '<>', '<', '>', '<=', '>='].includes(y.v)) {
        throw new ErroreFormulaModello('due confronti di fila: usa «e» (es. larghezza > 80 e larghezza < 120)');
      }
      return { t: 'cmp', op: x.v, a: a, b: b };
    }
    return a;
  }
  function somma() {
    let a = prodotto();
    while (eOp('+') || eOp('-')) { const op = guarda().v; k++; a = { t: 'ar', op: op, a: a, b: prodotto() }; }
    return a;
  }
  function prodotto() {
    let a = segno();
    while (eOp('*') || eOp('/')) { const op = guarda().v; k++; a = { t: 'ar', op: op, a: a, b: segno() }; }
    return a;
  }
  function segno() {
    if (eOp('-')) { k++; entra(); const r = { t: 'neg', a: segno() }; profondita--; return r; }
    if (eOp('+')) { k++; return segno(); }
    return valore();
  }
  function valore() {
    const x = guarda();
    if (!x) atteso('un numero o un campo');
    if (x.t === 'num') { k++; return { t: 'num', v: x.v }; }
    if (x.t === 'str') { k++; return { t: 'str', v: x.v }; }
    if (x.t === 'op' && x.v === '(') {
      k++;
      const r = espressione();
      if (!eOp(')')) atteso('la parentesi chiusa «)»');
      k++;
      return r;
    }
    if (x.t === 'nome') {
      const segue = token[k + 1];
      const conParentesi = !!segue && segue.t === 'op' && segue.v === '(';
      if (conParentesi) {
        const f = haChiaveModello(FUNZIONI_FORMULA_MODELLO, x.v) ? FUNZIONI_FORMULA_MODELLO[x.v] : null;
        if (!f) throw new ErroreFormulaModello('istruzione non ammessa «' + x.scritto + '(» (funzioni ammesse: arrotonda, min, max, se)');
        k += 2;
        const arg = [];
        if (!eOp(')')) {
          arg.push(espressione());
          while (eOp(',')) { k++; arg.push(espressione()); }
        }
        if (!eOp(')')) atteso('la parentesi chiusa «)» o la virgola');
        k++;
        if (arg.length < f.min || arg.length > f.max) throw new ErroreFormulaModello('«' + x.v + '» va scritta così: ' + f.uso);
        return { t: 'fn', n: x.v, arg: arg };
      }
      if (haChiaveModello(FUNZIONI_FORMULA_MODELLO, x.v)) throw new ErroreFormulaModello('«' + x.scritto + '» è una funzione: scrivi ' + x.v + '(...)');
      if (x.v === 'vero' || x.v === 'falso') { k++; return { t: 'bool', v: x.v === 'vero' }; }
      if (PAROLE_FORMULA_MODELLO.includes(x.v)) atteso('un numero o un campo');
      if (!campi.has(x.v)) throw new ErroreFormulaModello('il campo «' + x.scritto + '» non c\'è nella lavorazione');
      k++;
      usati.add(x.v);
      return { t: 'campo', n: x.v };
    }
    if (x.t === 'op' && x.v === ',') throw new ErroreFormulaModello('virgola fuori posto (per i decimali usa il punto, es. 2.5)');
    atteso('un numero o un campo');
  }

  const albero = espressione();
  if (k < token.length) {
    const x = guarda();
    if (x.t === 'op' && x.v === ',') throw new ErroreFormulaModello('virgola fuori posto (per i decimali usa il punto, es. 2.5)');
    if (x.t === 'op' && x.v === ')') throw new ErroreFormulaModello('parentesi chiusa «)» in più');
    throw new ErroreFormulaModello('manca un operatore (+ - * / o un confronto) prima di ' + descrivi(x));
  }
  return { albero: albero, usati: Array.from(usati) };
}

// Controllo di una formula: { ok, albero, campiUsati } o { ok: false, errore }.
// Testo vuoto: ok con albero null (per la condizione facoltativa).
function analizzaFormulaModello(testo, campi) {
  const s = testo === null || testo === undefined ? '' : String(testo);
  if (!s.trim()) return { ok: true, albero: null, campiUsati: [] };
  if (s.length > LUNGHEZZA_FORMULA_MODELLO) return { ok: false, errore: 'troppo lunga (al massimo ' + LUNGHEZZA_FORMULA_MODELLO + ' caratteri)' };
  try {
    const r = alberoFormulaModello(tokenFormulaModello(s), insiemeCampiFormulaModello(campi));
    return { ok: true, albero: r.albero, campiUsati: r.usati };
  } catch (e) {
    if (e instanceof ErroreFormulaModello) return { ok: false, errore: e.message };
    throw e;
  }
}

// Valore di un dato del rilievo: numero, testo, sì/no o null (manca)
function valoreDatoModello(x) {
  if (x === null || x === undefined) return null;
  if (typeof x === 'number') return isFinite(x) ? x : null;
  if (typeof x === 'boolean') return x;
  if (Array.isArray(x)) return x.length ? x.map(String).join(', ') : null;
  if (typeof x === 'object') return null;
  const s = String(x).trim();
  if (!s) return null;
  if (/^-?[0-9]+([.,][0-9]+)?$/.test(s)) return Number(s.replace(',', '.'));
  return s;
}

function veroFormulaModello(x) {
  if (x === null) return false;
  if (typeof x === 'boolean') return x;
  if (typeof x === 'number') return x !== 0;
  const s = String(x).trim().toLowerCase();
  return !(s === '' || s === 'no' || s === 'falso' || s === 'false' || s === '0');
}

function testoConfrontoModello(x) {
  if (typeof x === 'boolean') return x ? 'si' : 'no';
  return String(x).trim().toLowerCase().replace(/^sì$/, 'si');
}

function testoNumeroModello(n) {
  return String(Math.round(Number(n) * 1000) / 1000).replace('.', ',');
}

// Calcolo dell'albero sui valori (codice → dato). { ok, valore } o
// { ok: false, errore }. «se» calcola solo il ramo scelto.
function calcolaFormulaModello(albero, valori) {
  const dati = Object.create(null);
  Object.keys(valori || {}).forEach(function(c) { dati[String(c).toLowerCase()] = valori[c]; });
  const numero = function(n, x) {
    const v = calcola(n);
    if (v === null) throw new ErroreFormulaModello(n.t === 'campo' ? 'manca il dato «' + n.n + '»' : 'manca un numero' + (x ? ' (' + x + ')' : ''));
    if (typeof v !== 'number') throw new ErroreFormulaModello((n.t === 'campo' ? '«' + n.n + '»' : '"' + v + '"') + ' non è un numero');
    return v;
  };
  function calcola(n) {
    switch (n.t) {
      case 'num': case 'str': case 'bool': return n.v;
      case 'campo': return valoreDatoModello(Object.prototype.hasOwnProperty.call(dati, n.n) ? dati[n.n] : null);
      case 'neg': return -numero(n.a);
      case 'ar': {
        const a = numero(n.a), b = numero(n.b);
        if (n.op === '+') return a + b;
        if (n.op === '-') return a - b;
        if (n.op === '*') return a * b;
        if (b === 0) throw new ErroreFormulaModello('divisione per zero');
        return a / b;
      }
      case 'cmp': {
        const a = calcola(n.a), b = calcola(n.b);
        if (n.op === '=' || n.op === '<>') {
          let uguale;
          if (a === null || b === null) uguale = a === null && b === null;
          else if (typeof a === 'number' && typeof b === 'number') uguale = Math.abs(a - b) < 1e-9;
          else uguale = testoConfrontoModello(a) === testoConfrontoModello(b);
          return n.op === '=' ? uguale : !uguale;
        }
        if (a === null || b === null) throw new ErroreFormulaModello('manca il dato ' + (a === null && n.a.t === 'campo' ? '«' + n.a.n + '»' : (n.b.t === 'campo' ? '«' + n.b.n + '»' : 'del confronto')));
        if (typeof a !== 'number' || typeof b !== 'number') throw new ErroreFormulaModello('«' + n.op + '» confronta solo numeri');
        if (n.op === '<') return a < b;
        if (n.op === '>') return a > b;
        if (n.op === '<=') return a <= b;
        return a >= b;
      }
      case 'e': return veroFormulaModello(calcola(n.a)) && veroFormulaModello(calcola(n.b));
      case 'o': return veroFormulaModello(calcola(n.a)) || veroFormulaModello(calcola(n.b));
      case 'non': return !veroFormulaModello(calcola(n.a));
      case 'fn': {
        if (n.n === 'se') return veroFormulaModello(calcola(n.arg[0])) ? calcola(n.arg[1]) : calcola(n.arg[2]);
        if (n.n === 'min' || n.n === 'max') {
          const nums = n.arg.map(function(a) { return numero(a, n.n); });
          return n.n === 'min' ? Math.min.apply(null, nums) : Math.max.apply(null, nums);
        }
        // arrotonda(x[, decimali]): metà verso l'alto (in valore assoluto)
        const x = numero(n.arg[0], 'arrotonda');
        const dec = n.arg.length > 1 ? numero(n.arg[1], 'decimali') : 0;
        if (!Number.isInteger(dec) || dec < 0 || dec > 6) throw new ErroreFormulaModello('arrotonda: i decimali vanno da 0 a 6');
        const f = Math.pow(10, dec);
        return Math.sign(x) * Math.round(Math.abs(x) * f + 1e-9) / f;
      }
    }
    throw new ErroreFormulaModello('formula non riconosciuta');
  }
  try {
    if (!albero) return { ok: true, valore: null };
    const v = calcola(albero);
    if (typeof v === 'number' && !isFinite(v)) return { ok: false, errore: 'risultato non valido' };
    return { ok: true, valore: v };
  } catch (e) {
    if (e instanceof ErroreFormulaModello) return { ok: false, errore: e.message };
    throw e;
  }
}

const ARROTONDAMENTI_MODELLO = {
  nessuno: 'Nessuno (fino a 3 decimali)',
  su: 'All\'intero superiore',
  giu: 'All\'intero inferiore',
  vicino: 'All\'intero più vicino'
};

// Una riga del modello su una posizione: { includi, quantita } o
// { includi, errore } (includi false = la condizione non vale)
function calcolaRigaModello(riga, valori, campi) {
  const r = riga || {};
  const cond = analizzaFormulaModello(r.condizione, campi);
  if (!cond.ok) return { includi: false, quantita: null, errore: 'condizione: ' + cond.errore };
  if (cond.albero) {
    const c = calcolaFormulaModello(cond.albero, valori);
    if (!c.ok) return { includi: false, quantita: null, errore: 'condizione: ' + c.errore };
    if (!veroFormulaModello(c.valore)) return { includi: false, quantita: null };
  }
  const f = analizzaFormulaModello(r.formula, campi);
  if (!f.ok) return { includi: true, quantita: null, errore: 'formula: ' + f.errore };
  if (!f.albero) return { includi: true, quantita: null, errore: 'formula: manca' };
  const q = calcolaFormulaModello(f.albero, valori);
  if (!q.ok) return { includi: true, quantita: null, errore: 'formula: ' + q.errore };
  if (typeof q.valore !== 'number') return { includi: true, quantita: null, errore: 'formula: il risultato deve essere un numero' };
  let n = q.valore;
  if (r.arrotondamento === 'su') n = Math.ceil(n - 1e-9);
  else if (r.arrotondamento === 'giu') n = Math.floor(n + 1e-9);
  else if (r.arrotondamento === 'vicino') n = Math.sign(n) * Math.round(Math.abs(n));
  n = Math.round(n * 1000) / 1000;
  if (n < 0) return { includi: true, quantita: null, errore: 'formula: quantità negativa (' + testoNumeroModello(n) + ')' };
  return { includi: true, quantita: n };
}

// Controllo di tutte le righe prima del salvataggio (come il database)
function controllaRigheModello(righe, campi) {
  const errori = [];
  (righe || []).forEach(function(r, i) {
    const comp = String(r.componente || '').trim();
    if (comp.length < 2) errori.push({ indice: i, dove: 'componente', errore: 'scrivi il componente' });
    if (comp.length > 200 || String(r.impianto || '').trim().length > 200 || String(r.sottocomponente || '').trim().length > 200) {
      errori.push({ indice: i, dove: 'componente', errore: 'impianto, componente e sottocomponente al massimo 200 caratteri' });
    }
    if (!String(r.formula || '').trim()) errori.push({ indice: i, dove: 'formula', errore: 'scrivi la formula della quantità' });
    else {
      const f = analizzaFormulaModello(r.formula, campi);
      if (!f.ok) errori.push({ indice: i, dove: 'formula', errore: f.errore });
    }
    const c = analizzaFormulaModello(r.condizione, campi);
    if (!c.ok) errori.push({ indice: i, dove: 'condizione', errore: c.errore });
    if (r.arrotondamento && !haChiaveModello(ARROTONDAMENTI_MODELLO, r.arrotondamento)) errori.push({ indice: i, dove: 'formula', errore: 'arrotondamento non ammesso' });
  });
  if ((righe || []).length > 300) errori.push({ indice: 299, dove: 'componente', errore: 'al massimo 300 righe per modello' });
  return errori;
}

// ── Stato e lettura ─────────────────────────────────────────────────────
const STATI_MODELLO_PREV = { bozza: '📝 Bozza', attivo: '✅ Attivo', ritirato: '⏹ Ritirato' };
const CLASSI_STATO_MODELLO_PREV = { bozza: 'bgray', attivo: 'bok', ritirato: 'bgray' };
const RUOLI_MODELLI_PREV = ['titolare', 'ingegnere'];

const MODELLI_PREV = {
  attivi: null,         // null = non si sa ancora (sql/319 eseguito?)
  modelli: [],
  prodotti: null,
  aperto: null          // { id, lavorazione_id, versione, stato, nome, nota, righe[] }
};

async function verificaModelliPreventivoAttivi() {
  if (MODELLI_PREV.attivi !== null) return MODELLI_PREV.attivi;
  if (typeof ROLE === 'undefined' || !RUOLI_MODELLI_PREV.includes(ROLE)) return false;
  try {
    const { data, error } = await db.rpc('modelli_preventivo_attivi');
    MODELLI_PREV.attivi = !error && data === true;
  } catch (e) { MODELLI_PREV.attivi = false; }
  return MODELLI_PREV.attivi;
}

function puoScrivereModelliPrev() { return MODELLI_PREV.attivi === true && RUOLI_MODELLI_PREV.includes(ROLE); }
function puoAttivareModelliPrev() { return MODELLI_PREV.attivi === true && ROLE === 'titolare'; }

async function leggiModelliPreventivo() {
  const { data, error } = await db.from('modelli_preventivo').select('*').order('lavorazione_id').order('versione', { ascending: false });
  if (error) { toast('Errore: ' + error.message, 'err'); return MODELLI_PREV.modelli; }
  MODELLI_PREV.modelli = data || [];
  return MODELLI_PREV.modelli;
}

function lavorazioneModelloPrev(id) {
  return ((typeof CATALOGO_LAV !== 'undefined' && CATALOGO_LAV.lavorazioni) || []).find(function(l) { return String(l.id) === String(id); }) || null;
}

function nomeLavorazioneModelloPrev(id) {
  const l = lavorazioneModelloPrev(id);
  return l ? l.nome : 'Lavorazione ' + id;
}

async function leggiProdottiModelloPrev() {
  if (MODELLI_PREV.prodotti) return MODELLI_PREV.prodotti;
  const { data, error } = await db.from('prodotti_catalogo').select('id, codice, articolo, um').order('codice').limit(5000);
  MODELLI_PREV.prodotti = error ? [] : (data || []);
  return MODELLI_PREV.prodotti;
}

function prodottoModelloPrev(id) {
  return id ? (MODELLI_PREV.prodotti || []).find(function(p) { return p.id === id; }) || null : null;
}

function testoProdottoModelloPrev(p) {
  return p ? [p.codice, p.articolo].filter(Boolean).join(' — ') : '';
}

// ── Elenco dei modelli ──────────────────────────────────────────────────
async function apriModelliPreventivo() {
  if (!(await verificaModelliPreventivoAttivi()) || !puoScrivereModelliPrev()) { toast('I modelli di preventivo non sono ancora attivi', 'err'); return; }
  ge('mmp-elenco').innerHTML = '<div class="load">Caricamento...</div>';
  openM('m-modelli-preventivo');
  if (typeof caricaCatalogoLavorazioni === 'function') await caricaCatalogoLavorazioni(true);
  await leggiModelliPreventivo();
  const sel = ge('mmp-lavorazione');
  const lav = ((typeof CATALOGO_LAV !== 'undefined' && CATALOGO_LAV.lavorazioni) || []).filter(function(l) { return campiFormulaLavorazione(l).length; });
  const scelta = sel.value;
  sel.innerHTML = '<option value="">— Scegli la lavorazione —</option>' + lav.map(function(l) {
    return '<option value="' + esc(l.id) + '">' + esc(l.nome) + (l.attiva === false ? ' (non attiva)' : '') + '</option>';
  }).join('');
  if (scelta && lav.some(function(l) { return String(l.id) === scelta; })) sel.value = scelta;
  disegnaModelliPreventivo();
}

function disegnaModelliPreventivo() {
  const box = ge('mmp-elenco');
  if (!box) return;
  const modelli = MODELLI_PREV.modelli || [];
  if (!modelli.length) { box.innerHTML = '<div class="empty">Nessun modello di preventivo: scegli la lavorazione e premi «➕ Nuovo modello».</div>'; return; }
  const gruppi = {};
  modelli.forEach(function(m) { (gruppi[m.lavorazione_id] = gruppi[m.lavorazione_id] || []).push(m); });
  box.innerHTML = Object.keys(gruppi).sort(function(a, b) { return nomeLavorazioneModelloPrev(a).localeCompare(nomeLavorazioneModelloPrev(b)); }).map(function(lid) {
    return '<div style="font-weight:700;margin:10px 0 6px">' + esc(nomeLavorazioneModelloPrev(lid)) + '</div>' +
      gruppi[lid].map(function(m) {
        const righe = Array.isArray(m.righe) ? m.righe.length : 0;
        const chi = m.stato === 'attivo' && m.attivato_da_nome ? ' · attivato da ' + m.attivato_da_nome + (m.attivato_il ? ' il ' + fd(String(m.attivato_il).slice(0, 10)) : '')
          : (m.aggiornato_da_nome ? ' · ultima modifica ' + m.aggiornato_da_nome + (m.aggiornato_il ? ' il ' + fd(String(m.aggiornato_il).slice(0, 10)) : '') : '');
        let bottoni = '<button class="btn sm" type="button" data-id="' + esc(m.id) + '" onclick="apriModelloPreventivo(this.dataset.id)">' + (m.stato === 'bozza' ? '✏️ Apri' : '👁️ Vedi e prova') + '</button>' +
          '<button class="btn sm" type="button" data-id="' + esc(m.id) + '" onclick="nuovaVersioneModelloPreventivo(this.dataset.id)">📄 Nuova versione</button>';
        if (m.stato === 'bozza' && puoAttivareModelliPrev()) bottoni += '<button class="btn sm p" type="button" data-id="' + esc(m.id) + '" onclick="cambiaStatoModelloPreventivo(this.dataset.id, \'attivo\')">✅ Attiva</button>';
        if (m.stato === 'attivo' && puoAttivareModelliPrev()) bottoni += '<button class="btn sm" type="button" data-id="' + esc(m.id) + '" onclick="cambiaStatoModelloPreventivo(this.dataset.id, \'ritirato\')">⏹ Ritira</button>';
        if (m.stato === 'bozza') bottoni += '<button class="btn sm d" type="button" data-id="' + esc(m.id) + '" onclick="eliminaBozzaModelloPreventivo(this.dataset.id)">🗑️ Elimina la bozza</button>';
        return '<div class="card" style="margin-bottom:8px;padding:10px' + (m.stato === 'ritirato' ? ';opacity:.65' : '') + '">' +
          '<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:flex-start">' +
            '<div style="min-width:0;overflow-wrap:anywhere"><div style="font-weight:600">Versione ' + esc(m.versione) +
              ' <span class="bx ' + (CLASSI_STATO_MODELLO_PREV[m.stato] || 'bgray') + '">' + esc(STATI_MODELLO_PREV[m.stato] || m.stato) + '</span>' +
              (m.nome ? ' · ' + esc(m.nome) : '') + '</div>' +
              '<div style="font-size:12px;color:var(--m)">' + righe + (righe === 1 ? ' riga' : ' righe') + esc(chi) + '</div>' +
              (m.nota ? '<div style="font-size:12px;color:var(--m)">' + esc(m.nota) + '</div>' : '') + '</div>' +
            '<div style="display:flex;gap:6px;flex-wrap:wrap">' + bottoni + '</div>' +
          '</div></div>';
      }).join('');
  }).join('');
}

async function nuovoModelloPreventivo() {
  if (!puoScrivereModelliPrev()) return;
  const lid = v('mmp-lavorazione');
  if (!lid) { toast('Scegli prima la lavorazione', 'err'); return; }
  const lav = lavorazioneModelloPrev(lid);
  const { data, error } = await db.from('modelli_preventivo')
    .insert({ lavorazione_id: Number(lid), nome: lav ? lav.nome : null, righe: [] }).select('*').single();
  if (error) { toast('Errore: ' + error.message, 'err'); return; }
  toast('Modello in bozza (versione ' + data.versione + '): scrivi le righe', 'ok');
  await leggiModelliPreventivo();
  disegnaModelliPreventivo();
  await apriModelloPreventivo(data.id);
}

async function nuovaVersioneModelloPreventivo(id) {
  if (!puoScrivereModelliPrev()) return;
  const m = (MODELLI_PREV.modelli || []).find(function(x) { return x.id === id; });
  if (!m) return;
  if (!confirm('Nuova versione in bozza di «' + nomeLavorazioneModelloPrev(m.lavorazione_id) + '», con le righe della versione ' + m.versione + '?\nQuella di oggi resta com\'è finché il titolare non attiva la nuova.')) return;
  const { data, error } = await db.from('modelli_preventivo')
    .insert({ lavorazione_id: m.lavorazione_id, nome: m.nome, nota: m.nota, righe: m.righe || [] }).select('*').single();
  if (error) { toast('Errore: ' + error.message, 'err'); return; }
  toast('Versione ' + data.versione + ' in bozza', 'ok');
  await leggiModelliPreventivo();
  disegnaModelliPreventivo();
  await apriModelloPreventivo(data.id);
}

async function cambiaStatoModelloPreventivo(id, stato) {
  if (!puoAttivareModelliPrev()) return;
  const m = (MODELLI_PREV.modelli || []).find(function(x) { return x.id === id; });
  if (!m) return;
  const nome = nomeLavorazioneModelloPrev(m.lavorazione_id) + ' versione ' + m.versione;
  if (stato === 'attivo') {
    const prima = (MODELLI_PREV.modelli || []).find(function(x) { return x.lavorazione_id === m.lavorazione_id && x.stato === 'attivo'; });
    if (!confirm('Attivare il modello ' + nome + '?' + (prima ? '\nLa versione ' + prima.versione + ' attiva oggi passa a ritirata.' : '') + '\nUn modello attivo non si cambia più: per correggerlo si fa una nuova versione.')) return;
  } else if (!confirm('Ritirare il modello ' + nome + '?\nLa lavorazione resta senza modello attivo finché non ne attivi un altro.')) return;
  const { error } = await db.from('modelli_preventivo').update({ stato: stato }).eq('id', id);
  if (error) { toast('Errore: ' + error.message, 'err'); return; }
  toast(stato === 'attivo' ? 'Modello attivo' : 'Modello ritirato', 'ok');
  await leggiModelliPreventivo();
  disegnaModelliPreventivo();
  if (MODELLI_PREV.aperto && MODELLI_PREV.aperto.id === id) closeM('m-modello-preventivo');
}

async function eliminaBozzaModelloPreventivo(id) {
  if (!puoScrivereModelliPrev()) return;
  const m = (MODELLI_PREV.modelli || []).find(function(x) { return x.id === id; });
  if (!m || m.stato !== 'bozza') return;
  if (!confirm('Eliminare la bozza versione ' + m.versione + ' di «' + nomeLavorazioneModelloPrev(m.lavorazione_id) + '»?')) return;
  const { data, error } = await db.from('modelli_preventivo').delete().eq('id', id).select('id');
  if (error || !data || !data.length) { toast('Errore: ' + (error ? error.message : 'bozza non eliminata'), 'err'); return; }
  toast('Bozza eliminata', 'ok');
  if (MODELLI_PREV.aperto && MODELLI_PREV.aperto.id === id) closeM('m-modello-preventivo');
  await leggiModelliPreventivo();
  disegnaModelliPreventivo();
}

// ── Finestra del modello: righe, controllo e prova ─────────────────────
function campiModelloAperto() {
  return MODELLI_PREV.aperto ? campiFormulaLavorazione(lavorazioneModelloPrev(MODELLI_PREV.aperto.lavorazione_id)) : [];
}

function modelloApertoModificabile() {
  return !!MODELLI_PREV.aperto && MODELLI_PREV.aperto.stato === 'bozza' && puoScrivereModelliPrev();
}

async function apriModelloPreventivo(id) {
  if (!puoScrivereModelliPrev()) return;
  const m = (MODELLI_PREV.modelli || []).find(function(x) { return x.id === id; });
  if (!m) return;
  await leggiProdottiModelloPrev();
  MODELLI_PREV.aperto = {
    id: m.id, lavorazione_id: m.lavorazione_id, versione: m.versione, stato: m.stato,
    righe: (Array.isArray(m.righe) ? m.righe : []).map(function(r) { return Object.assign({}, r); })
  };
  const modificabile = modelloApertoModificabile();
  ge('mmp1-titolo').textContent = '🧮 ' + nomeLavorazioneModelloPrev(m.lavorazione_id) + ' — versione ' + m.versione;
  ge('mmp1-stato').innerHTML = '<span class="bx ' + (CLASSI_STATO_MODELLO_PREV[m.stato] || 'bgray') + '">' + esc(STATI_MODELLO_PREV[m.stato] || m.stato) + '</span>' +
    (modificabile ? '' : ' <span style="font-size:12px;color:var(--m)">' + (m.stato === 'bozza' ? '' : 'Un modello ' + (m.stato === 'attivo' ? 'attivo' : 'ritirato') + ' non si cambia: per correggerlo usa «📄 Nuova versione». Puoi provarlo qui sotto.') + '</span>');
  ge('mmp1-nome').value = m.nome || '';
  ge('mmp1-nota').value = m.nota || '';
  ge('mmp1-nome').disabled = !modificabile;
  ge('mmp1-nota').disabled = !puoScrivereModelliPrev();
  ge('mmp1-aggiungi').style.display = modificabile ? '' : 'none';
  ge('mmp1-salva').textContent = modificabile ? '💾 Salva la bozza' : '💾 Salva la nota';
  ge('mmp1-prodotti').innerHTML = (MODELLI_PREV.prodotti || []).map(function(p) {
    return '<option value="' + esc(testoProdottoModelloPrev(p)) + '"></option>';
  }).join('');
  disegnaCampiModelloPrev();
  disegnaRigheModelloPrev();
  disegnaProvaModelloPrev();
  ge('mmp1-risultato').innerHTML = '';
  openM('m-modello-preventivo');
}

function disegnaCampiModelloPrev() {
  const campi = campiModelloAperto();
  ge('mmp1-campi').innerHTML = campi.length ? campi.map(function(c) {
    let extra = c.unita ? ' (' + c.unita + ')' : '';
    if ((c.tipo === 'menu' || c.tipo === 'si_no') && Array.isArray(c.valori_ammessi) && c.valori_ammessi.length) {
      extra += ': ' + c.valori_ammessi.map(function(x) { return '"' + (x && typeof x === 'object' ? x.valore : x) + '"'; }).join(', ');
    } else if (c.tipo === 'si_no') extra += ': "si", "no"';
    return '<div><code>' + esc(c.codice) + '</code> ' + esc(c.etichetta || '') + '<span style="color:var(--m)">' + esc(extra) + '</span></div>';
  }).join('') : '<div class="empty">La lavorazione non ha campi utilizzabili nelle formule.</div>';
}

function opzioniArrotondamentoModelloPrev(scelto) {
  return Object.keys(ARROTONDAMENTI_MODELLO).map(function(k) {
    return '<option value="' + k + '"' + (k === (scelto || 'nessuno') ? ' selected' : '') + '>' + esc(ARROTONDAMENTI_MODELLO[k]) + '</option>';
  }).join('');
}

function disegnaRigheModelloPrev() {
  const m = MODELLI_PREV.aperto;
  const box = ge('mmp1-righe');
  if (!m || !box) return;
  const mod = modelloApertoModificabile();
  const dis = mod ? '' : ' disabled';
  box.innerHTML = m.righe.length ? m.righe.map(function(r, i) {
    const prodotto = prodottoModelloPrev(r.componente_id);
    return '<div class="card" style="margin-bottom:8px;padding:10px" id="mmp1-riga-' + i + '">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:6px">' +
        '<b>Riga ' + (i + 1) + '</b>' +
        (mod ? '<span style="display:flex;gap:4px">' +
          '<button class="btn sm" type="button" title="Su" data-i="' + i + '" onclick="spostaRigaModelloPrev(+this.dataset.i, -1)"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
          '<button class="btn sm" type="button" title="Giù" data-i="' + i + '" onclick="spostaRigaModelloPrev(+this.dataset.i, 1)"' + (i === m.righe.length - 1 ? ' disabled' : '') + '>↓</button>' +
          '<button class="btn sm d" type="button" title="Togli la riga" data-i="' + i + '" onclick="togliRigaModelloPrev(+this.dataset.i)">🗑️</button></span>' : '') +
      '</div>' +
      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:0 10px">' +
        '<div class="f"><label>Impianto</label><input type="text" maxlength="200" data-i="' + i + '" data-k="impianto" value="' + esc(r.impianto || '') + '" oninput="campoRigaModelloPrev(this)" placeholder="es. Porte"' + dis + '></div>' +
        '<div class="f"><label>Componente *</label><input type="text" maxlength="200" data-i="' + i + '" data-k="componente" value="' + esc(r.componente || '') + '" oninput="campoRigaModelloPrev(this)" placeholder="es. Porta REI"' + dis + '></div>' +
        '<div class="f"><label>Sottocomponente</label><input type="text" maxlength="200" data-i="' + i + '" data-k="sottocomponente" value="' + esc(r.sottocomponente || '') + '" oninput="campoRigaModelloPrev(this)" placeholder="es. Maniglione antipanico"' + dis + '></div>' +
      '</div>' +
      '<div class="f"><label>Formula della quantità *</label><input type="text" maxlength="500" data-i="' + i + '" data-k="formula" value="' + esc(r.formula || '') + '" oninput="campoRigaModelloPrev(this)" placeholder="es. quantita * 2" autocomplete="off" spellcheck="false" style="font-family:monospace"' + dis + '></div>' +
      '<div class="f"><label>Condizione (facoltativa: la riga vale solo se è vera)</label><input type="text" maxlength="500" data-i="' + i + '" data-k="condizione" value="' + esc(r.condizione || '') + '" oninput="campoRigaModelloPrev(this)" placeholder="es. maniglione = &quot;si&quot;" autocomplete="off" spellcheck="false" style="font-family:monospace"' + dis + '></div>' +
      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:0 10px">' +
        '<div class="f"><label>Prodotto del catalogo</label><input type="text" list="mmp1-prodotti" data-i="' + i + '" data-k="prodotto" value="' + esc(testoProdottoModelloPrev(prodotto)) + '" onchange="campoRigaModelloPrev(this)" placeholder="codice o nome"' + dis + '></div>' +
        '<div class="f"><label>Arrotondamento</label><select data-i="' + i + '" data-k="arrotondamento" onchange="campoRigaModelloPrev(this)"' + dis + '>' + opzioniArrotondamentoModelloPrev(r.arrotondamento) + '</select></div>' +
        '<div class="f"><label>&nbsp;</label><label style="display:flex;gap:6px;align-items:center;font-weight:400"><input type="checkbox" data-i="' + i + '" data-k="obbligatoria"' + (r.obbligatoria ? ' checked' : '') + ' onchange="campoRigaModelloPrev(this)"' + dis + '> Obbligatoria</label></div>' +
      '</div>' +
      '<div class="al2 e" id="mmp1-err-' + i + '" style="display:none;margin:4px 0 0"></div>' +
    '</div>';
  }).join('') : '<div class="empty">Nessuna riga.' + (mod ? ' Premi «➕ Aggiungi riga».' : '') + '</div>';
  m.righe.forEach(function(r, i) { mostraErroriRigaModelloPrev(i); });
}

function mostraErroriRigaModelloPrev(i) {
  const box = ge('mmp1-err-' + i);
  const m = MODELLI_PREV.aperto;
  if (!box || !m || !m.righe[i]) return;
  const errori = controllaRigheModello([m.righe[i]], campiModelloAperto());
  box.style.display = errori.length ? '' : 'none';
  box.textContent = errori.map(function(e) { return (e.dove === 'condizione' ? 'Condizione: ' : (e.dove === 'formula' ? 'Formula: ' : '')) + e.errore; }).join(' · ');
}

function campoRigaModelloPrev(el) {
  const m = MODELLI_PREV.aperto;
  if (!m || !modelloApertoModificabile()) return;
  const i = Number(el.dataset.i), k = el.dataset.k;
  const r = m.righe[i];
  if (!r) return;
  if (k === 'obbligatoria') r.obbligatoria = el.checked;
  else if (k === 'prodotto') {
    const t = el.value.trim();
    if (!t) r.componente_id = null;
    else {
      const p = (MODELLI_PREV.prodotti || []).find(function(x) { return testoProdottoModelloPrev(x) === t || x.codice === t; });
      if (!p) { toast('Prodotto non trovato nel catalogo: sceglilo dall\'elenco', 'err'); el.value = testoProdottoModelloPrev(prodottoModelloPrev(r.componente_id)); return; }
      r.componente_id = p.id;
      el.value = testoProdottoModelloPrev(p);
      if (!String(r.sottocomponente || r.componente || '').trim() && p.articolo) r.componente = p.articolo;
    }
  } else r[k] = el.value;
  mostraErroriRigaModelloPrev(i);
}

function aggiungiRigaModelloPrev() {
  const m = MODELLI_PREV.aperto;
  if (!m || !modelloApertoModificabile()) return;
  const ultima = m.righe[m.righe.length - 1];
  m.righe.push({ impianto: ultima ? ultima.impianto || '' : '', componente: '', sottocomponente: '', componente_id: null, formula: '', condizione: '', arrotondamento: 'nessuno', obbligatoria: false });
  disegnaRigheModelloPrev();
  const el = document.querySelector('#mmp1-riga-' + (m.righe.length - 1) + ' input[data-k="componente"]');
  if (el) el.focus();
}

function spostaRigaModelloPrev(i, d) {
  const m = MODELLI_PREV.aperto;
  if (!m || !modelloApertoModificabile()) return;
  const j = i + d;
  if (j < 0 || j >= m.righe.length) return;
  const x = m.righe[i]; m.righe[i] = m.righe[j]; m.righe[j] = x;
  disegnaRigheModelloPrev();
}

function togliRigaModelloPrev(i) {
  const m = MODELLI_PREV.aperto;
  if (!m || !modelloApertoModificabile()) return;
  const r = m.righe[i];
  if (r && (String(r.componente || '').trim() || String(r.formula || '').trim()) && !confirm('Togliere la riga ' + (i + 1) + (r.componente ? ' («' + r.componente + '»)' : '') + '?')) return;
  m.righe.splice(i, 1);
  disegnaRigheModelloPrev();
}

function righeModelloPerSalvare() {
  return (MODELLI_PREV.aperto.righe || []).map(function(r) {
    return {
      impianto: String(r.impianto || '').trim() || null,
      componente: String(r.componente || '').trim(),
      sottocomponente: String(r.sottocomponente || '').trim() || null,
      componente_id: r.componente_id || null,
      formula: pulisciTestoFormulaModello(r.formula).trim(),
      condizione: pulisciTestoFormulaModello(r.condizione).trim() || null,
      arrotondamento: r.arrotondamento || 'nessuno',
      obbligatoria: !!r.obbligatoria
    };
  });
}

async function salvaModelloPreventivo() {
  const m = MODELLI_PREV.aperto;
  if (!m || !puoScrivereModelliPrev()) return;
  let modifica;
  if (modelloApertoModificabile()) {
    const righe = righeModelloPerSalvare();
    const errori = controllaRigheModello(righe, campiModelloAperto());
    if (errori.length) {
      righe.forEach(function(r, i) { mostraErroriRigaModelloPrev(i); });
      const e = errori[0];
      const el = ge('mmp1-riga-' + e.indice);
      if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' });
      toast('Riga ' + (e.indice + 1) + ': ' + (e.dove === 'condizione' ? 'condizione: ' : (e.dove === 'formula' ? 'formula: ' : '')) + e.errore + '. Modello non salvato', 'err');
      return;
    }
    modifica = { nome: v('mmp1-nome').trim() || null, nota: v('mmp1-nota').trim() || null, righe: righe };
  } else {
    modifica = { nota: v('mmp1-nota').trim() || null };
  }
  const { error } = await db.from('modelli_preventivo').update(modifica).eq('id', m.id);
  if (error) { toast('Non salvato: ' + error.message, 'err'); return; }
  toast(modifica.righe ? 'Bozza salvata (' + modifica.righe.length + (modifica.righe.length === 1 ? ' riga)' : ' righe)') : 'Nota salvata', 'ok');
  await leggiModelliPreventivo();
  disegnaModelliPreventivo();
  const nuovo = (MODELLI_PREV.modelli || []).find(function(x) { return x.id === m.id; });
  if (nuovo && modifica.righe) { m.righe = (nuovo.righe || []).map(function(r) { return Object.assign({}, r); }); disegnaRigheModelloPrev(); }
}

// Prova su una posizione: i dati si scrivono a mano (posizione di prova)
function disegnaProvaModelloPrev() {
  const campi = campiModelloAperto();
  ge('mmp1-prova').innerHTML = campi.map(function(c) {
    const id = 'mmp1-p-' + c.codice;
    let input;
    if (c.tipo === 'menu' || c.tipo === 'si_no') {
      const valori = Array.isArray(c.valori_ammessi) && c.valori_ammessi.length ? c.valori_ammessi
        : [{ valore: 'si', etichetta: 'Sì' }, { valore: 'no', etichetta: 'No' }];
      input = '<select id="' + esc(id) + '"><option value="">—</option>' + valori.map(function(x) {
        const val = x && typeof x === 'object' ? x.valore : x;
        const et = x && typeof x === 'object' ? (x.etichetta || x.valore) : x;
        return '<option value="' + esc(val) + '">' + esc(et) + '</option>';
      }).join('') + '</select>';
    } else {
      input = '<input type="text" id="' + esc(id) + '"' + (c.tipo === 'numero' ? ' inputmode="decimal"' : '') + '>';
    }
    return '<div class="f"><label title="' + esc(c.etichetta || '') + '"><code>' + esc(c.codice) + '</code>' + (c.unita ? ' (' + esc(c.unita) + ')' : '') + '</label>' + input + '</div>';
  }).join('');
}

function valoriProvaModelloPrev() {
  const valori = {};
  campiModelloAperto().forEach(function(c) {
    const el = ge('mmp1-p-' + c.codice);
    if (el && String(el.value).trim() !== '') valori[c.codice] = el.value;
  });
  return valori;
}

function provaModelloPreventivo() {
  const m = MODELLI_PREV.aperto;
  if (!m) return;
  const campi = campiModelloAperto();
  const valori = valoriProvaModelloPrev();
  const box = ge('mmp1-risultato');
  if (!m.righe.length) { box.innerHTML = '<div class="empty">Nessuna riga da provare.</div>'; return; }
  box.innerHTML = '<div class="tw"><table style="width:100%;font-size:13px"><thead><tr><th>Riga</th><th>Componente</th><th style="text-align:right">Quantità</th></tr></thead><tbody>' +
    m.righe.map(function(r, i) {
      const x = calcolaRigaModello(r, valori, campi);
      const nome = [r.impianto, r.componente, r.sottocomponente].filter(function(s) { return String(s || '').trim(); }).join(' → ');
      const esito = x.errore ? '<span style="color:var(--r,#c0392b)">⚠️ ' + esc(x.errore) + '</span>'
        : (!x.includi ? '<span style="color:var(--m)">non vale (condizione falsa)</span>' : '<b>' + esc(testoNumeroModello(x.quantita)) + '</b>');
      return '<tr><td>' + (i + 1) + '</td><td style="overflow-wrap:anywhere">' + esc(nome || '—') + (r.obbligatoria ? ' <span class="bx bgray">obbligatoria</span>' : '') + '</td><td style="text-align:right">' + esito + '</td></tr>';
    }).join('') + '</tbody></table></div>';
}

// ── Bottone in Verifiche tecniche e riquadro in Impostazioni ───────────
async function mostraBottoneModelliPreventivo() {
  const btn = ge('vt-modelli-prev-btn');
  if (!btn) return;
  btn.style.display = 'none';
  if (typeof ROLE === 'undefined' || !RUOLI_MODELLI_PREV.includes(ROLE)) return;
  if (await verificaModelliPreventivoAttivi()) btn.style.display = '';
}

async function mostraModelliPreventivoImpostazioni() {
  const card = ge('si-modelli-prev-card');
  if (!card) return;
  card.style.display = 'none';
  if (typeof ROLE === 'undefined' || ROLE !== 'titolare') return;
  card.style.display = (await verificaModelliPreventivoAttivi()) ? '' : 'none';
}

if (typeof loadVerificheTecniche === 'function') {
  const loadVerificheTecnicheSenzaModelli = loadVerificheTecniche;
  // eslint-disable-next-line no-global-assign
  loadVerificheTecniche = async function() {
    mostraBottoneModelliPreventivo().catch(function() {});
    return loadVerificheTecnicheSenzaModelli.apply(this, arguments);
  };
}
