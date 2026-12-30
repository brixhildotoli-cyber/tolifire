// F24.14 — Card della dashboard per ruolo: elenco atteso (dashboard-card-elenco.json) e controllo.
// Usato da smoke.spec.js subito dopo il login di ogni ruolo.
//
// Che cos'è una "card": un riquadro della dashboard del ruolo (contenitore con id, riquadro con titolo,
// sezione con titolo "tit-section / ct-section-title / rap-section" insieme al blocco che la segue) o una
// tessera dei numeri (kpi-card / stat). Le card con data-doppione o data-tolta in index.html contano come
// tolte (non si elencano). Se una card c'è ma oggi è vuota (js/103 la nasconde, o non ha dati) conta lo
// stesso: il controllo guarda quali card il ruolo PUÒ vedere, non i dati del giorno.
//
// Controllo: card dell'elenco che mancano nella pagina = FALLITO (tolta per errore?); card nella pagina che
// non sono nell'elenco = FALLITO (nuova, o tolta senza aggiornare l'elenco). Card con "solo_con_dati": true
// nell'elenco: le crea il sito solo quando ci sono dati, possono mancare.
// Quando Toli approva docs/dashboard-elenco-card.md: si tolgono le card dal sito (index.html, js/03...) e le
// stesse righe da dashboard-card-elenco.json, nello stesso commit.
//   SMOKE_CARD_ELENCO=stampa  → stampa le card trovate per ruolo (inventario, nessun controllo)
'use strict';
const fs = require('fs');
const path = require('path');

const FILE_ELENCO = path.join(__dirname, 'dashboard-card-elenco.json');

// Eseguita nel browser: card della dashboard del ruolo appena entrato.
function leggiCardNelBrowser() {
  const ruolo = (typeof ME !== 'undefined' && ME && ME.ruolo) || '';
  const role = typeof ROLE !== 'undefined' ? ROLE : '';
  let radice;
  if (role === 'rappresentante') radice = document.getElementById('pg-dashboard-rapp');
  else {
    const ids = ['dash-tecnico', 'dash-titolare', 'dash-segreteria-pg', 'dash-capo-tecnico-pg', 'dash-commerciale-pg',
      'dash-ingegnere-pg', 'dash-standard'];
    radice = ids.map(i => document.getElementById(i)).find(el => el && el.style.display !== 'none');
  }
  if (!radice) return { ruolo, radice: null, card: [] };
  const TITOLI = ['tit-section', 'ct-section-title', 'rap-section'];
  const TESSERE = ['kpi-card', 'stat'];
  // Contenitori senza significato proprio: si guarda dentro
  const INVOLUCRI = ['tit-wrap', 'kpi-grid', 'g4', 'g2', 'ct-wrap', 'rap-wrap', 'ing-wrap', 'com-wrap', 'tec-wrap'];
  // textContent (non innerText): uguale anche con il maiuscolo del CSS e con il riquadro nascosto
  const testo = el => (el.textContent || '').replace(/\s+/g, ' ').trim();
  // etichetta senza numeri, importi e parentesi (tessere create dal sito senza id, es. RIBA e solleciti di js/45)
  // (parentesi tolte con tutto il contenuto: importi «(€ 1.234,00)» e «(N già scaduti)» degli esiti RIBA, js/45)
  const senzaNumeri = t => t.replace(/\([^()]*\)/g, '').replace(/€\s*[\d.,]+/g, '').replace(/[\d.,]+/g, '').replace(/\s+/g, ' ').trim();
  const vis = el => !!(el.offsetParent || el.getClientRects().length) && getComputedStyle(el).visibility !== 'hidden';
  const tolta = el => el.hasAttribute('data-doppione') || el.hasAttribute('data-tolta');
  const ha = (el, lista) => lista.some(c => el.classList.contains(c));
  const primoId = el => { const x = el.querySelector('[id]'); return x ? x.id : ''; };
  const out = [];
  function tessera(el) {
    const num = el.querySelector('.kpi-num[id], [id]');
    const lab = el.querySelector('.kpi-label') || el.querySelector('div');
    const nome = lab ? testo(lab).slice(0, 80) : '';
    out.push({ chiave: 'tessera:' + (el.id || (num && num.id) || senzaNumeri(nome || testo(el)).slice(0, 60)), nome, tipo: 'tessera', visibile: vis(el) });
  }
  function giro(padre) {
    const figli = [...padre.children];
    for (let i = 0; i < figli.length; i++) {
      const el = figli[i];
      if (['SCRIPT', 'STYLE', 'TEMPLATE'].includes(el.tagName) || tolta(el)) continue;
      if (ha(el, TESSERE)) { tessera(el); continue; }
      if (ha(el, TITOLI)) {
        // la sezione = titolo + blocco seguente (tessere dentro elencate una per una)
        const nome = testo(el);
        let dopo = figli[i + 1];
        while (dopo && (['SCRIPT', 'STYLE'].includes(dopo.tagName))) { i++; dopo = figli[i + 1]; }
        const legato = dopo && !ha(dopo, TITOLI) && !ha(dopo, TESSERE) && !tolta(dopo) ? dopo : null;
        out.push({ chiave: 'sezione:' + nome, nome, tipo: 'sezione', visibile: vis(el) });
        if (legato) {
          i++;
          if (legato.querySelector('.kpi-card, .stat')) giro(legato);
        }
        continue;
      }
      if (el.id) { out.push({ chiave: '#' + el.id, nome: '', tipo: 'riquadro', visibile: vis(el) && testo(el).length > 0 }); continue; }
      if (ha(el, INVOLUCRI) || (!el.className && el.querySelector('.kpi-card, .stat, .tit-section, .ct-section-title, .rap-section, [id]') && !el.querySelector(':scope > h3, :scope > h2'))) { giro(el); continue; }
      const cls = String(el.className || el.tagName.toLowerCase()).split(/\s+/)[0];
      const id = primoId(el);
      const h = el.querySelector('h1,h2,h3,.tit-chart-title,.label');
      out.push({ chiave: 'riquadro:' + cls + (id ? '#' + id : ''), nome: h ? testo(h).slice(0, 80) : '', tipo: 'riquadro', visibile: vis(el) });
    }
  }
  giro(radice);
  return { ruolo, radice: radice.id, card: out };
}

function leggiElenco() {
  return JSON.parse(fs.readFileSync(FILE_ELENCO, 'utf8'));
}

// Confronto: elenco di messaggi di errore (vuoto = tutto come nell'elenco approvato)
function confrontaCard(ruolo, trovate, elenco) {
  elenco = elenco || leggiElenco();
  let r = (elenco.ruoli || {})[ruolo];
  if (r && r.come) r = (elenco.ruoli || {})[r.come];   // informatico: stessa dashboard del titolare
  if (!r) return ['card della dashboard: il ruolo ' + ruolo + ' non è in test/dashboard-card-elenco.json'];
  const ko = [];
  if (r.radice && trovate.radice !== r.radice) ko.push('card della dashboard: aperta ' + trovate.radice + ' invece di ' + r.radice);
  const attese = r.card.map(c => c.chiave);
  const presenti = trovate.card.map(c => c.chiave);
  r.card.filter(c => !c.solo_con_dati && !presenti.includes(c.chiave))
    .forEach(c => ko.push('card della dashboard: manca "' + c.chiave + '" (' + (c.nome || '') + '): tolta? se è voluto toglila da test/dashboard-card-elenco.json'));
  trovate.card.filter(c => !attese.includes(c.chiave))
    .forEach(c => ko.push('card della dashboard: card non in elenco "' + c.chiave + '"' + (c.nome ? ' (' + c.nome + ')' : '') + ': se è voluta aggiungila a test/dashboard-card-elenco.json'));
  return ko;
}

module.exports = { leggiCardNelBrowser, confrontaCard, leggiElenco, FILE_ELENCO };
