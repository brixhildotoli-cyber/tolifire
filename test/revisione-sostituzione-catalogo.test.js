#!/usr/bin/env node
// F22.14 — scelta dei prodotti per il confronto revisione / sostituzione (js/42) con gli articoli scritti come nel catalogo
// vero e i presidi come nel registro vero (modello P6, C5, S6, capacità vuota, «polvere_abc»). Node, senza browser.
// Legge il catalogo da una COPIA del database locale (solo select). Uso:
//   cd test && SMOKE_DB_NAME=<copia di f2110_base> node revisione-sostituzione-catalogo.test.js
const fs = require('fs');
const path = require('path');
const os = require('os');
const vm = require('vm');
const { spawnSync } = require('child_process');

const DB = process.env.SMOKE_DB_NAME;
if (!DB || DB === 'postgres') { console.error('TEST NON AVVIATO: serve SMOKE_DB_NAME=<copia>'); process.exit(2); }
const r = spawnSync('docker', ['exec', process.env.SMOKE_DB_CONTAINER || 'toli-smoke-db', 'psql', '-U', 'postgres', '-d', DB, '-Atc',
  "select coalesce(json_agg(json_build_object('id', id, 'codice', codice, 'articolo', articolo, 'prezzo_cliente', prezzo_cliente, 'prezzo_non_cliente', prezzo_non_cliente)), '[]') from public.prodotti_catalogo where attivo is not false"],
  { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: Object.assign({}, process.env, { PATH: process.env.PATH + ':' + path.join(os.homedir(), '.docker/bin') }) });
if (r.status !== 0) { console.error('TEST NON AVVIATO: ' + r.stderr); process.exit(2); }
const catalogoVero = JSON.parse(r.stdout);

// Solo il blocco del confronto di js/42 (più normalizzaTestoPrezzo), in una sandbox
const src = fs.readFileSync(path.join(__dirname, '..', 'js', '42-buono-lavoro.js'), 'utf8');
const norm = /function normalizzaTestoPrezzo[\s\S]*?\n}\n/.exec(src)[0];
const blocco = src.slice(src.indexOf('const REVISIONE_SOST'), src.indexOf('function ordineScelteRevisione'));
const ctx = { REGOLE_STATO: { righe: {} }, numeroRegola: x => (x === null || x === undefined || x === '' ? null : Number(x)), console };
vm.createContext(ctx);
vm.runInContext(norm + blocco + '\nthis.f = { preparaCatalogoRevisione, migliorProdottoRevisione, confrontoRevisioneNuovo, caratteriEstintore, capacitaNelTesto };', ctx);
const f = ctx.f;

const KO = [], OK = [];
const prova = (cosa, vero, dettaglio) => (vero ? OK : KO).push(cosa + (vero ? '' : ' → ' + dettaglio));
const cat = f.preparaCatalogoRevisione(catalogoVero);
const nuovo = p => { const x = f.migliorProdottoRevisione(cat, 'nuovo', p); return x ? x.articolo : null; };

// Capacità nel testo
[['ESTINTORE EN 3/7 M.I. MED POLVERE ABC KG 6 34A233BC', ['6']], ['ESTINTORE EN 3/7 SCHIUMA AB L 6 21A-183B', ['6']],
 ['ESTINTORE EN 3/7 SCHIUMA ABF L6 27A 144B 25F', ['6']], ['ESTINTORE EN 3/7 SCHIUMA LT6 27A-144B-40F', ['6']],
 ['ESTINTORE POLVERE 2,5 KG', ['2.5']], ['ESTINTORE EN1866 POLVERE D KG.100 12119', ['100']], ['ESTINTORE EN 3/7 M.I. - MED SCHIUMA ABF  L.2 8A-55B-25F', ['2']]]
  .forEach(([t, atteso]) => { const c = f.capacitaNelTesto(t); prova('capacità di «' + t + '» = ' + atteso, JSON.stringify(c) === JSON.stringify(atteso), JSON.stringify(c)); });

// Presidi del registro
const car = p => JSON.stringify(f.caratteriEstintore(p));
prova('P6 = polvere 6', car({ modello: 'P6' }) === '{"capacita":"6","estinguente":"polvere"}', car({ modello: 'P6' }));
prova('C5 = CO2 5', car({ modello: 'C5' }) === '{"capacita":"5","estinguente":"co2"}', car({ modello: 'C5' }));
prova('S6 = schiuma 6', car({ modello: 'S6' }) === '{"capacita":"6","estinguente":"schiuma"}', car({ modello: 'S6' }));
prova('6kg + polvere_abc = polvere 6', car({ capacita: '6kg', modello: 'polvere_abc' }) === '{"capacita":"6","estinguente":"polvere"}', car({ capacita: '6kg', modello: 'polvere_abc' }));
prova('P2,5 = polvere 2.5', car({ modello: 'P2,5' }) === '{"capacita":"2.5","estinguente":"polvere"}', car({ modello: 'P2,5' }));

// Estintore nuovo scelto nel catalogo vero
const p6 = nuovo({ modello: 'P6' });
prova('P6 → un estintore a polvere ABC da 6 kg (non EN1866, non polvere D, non bombolina)', /^ESTINTORE EN 3\/7 .*POLVERE ABC .*KG\s+6\b/.test(p6 || '') && !/1866|POLVERE D|BOMBOLINA/.test(p6), p6);
const p6b = nuovo({ capacita: '6kg', modello: 'polvere_abc' });
prova('6kg polvere_abc → estintore a polvere ABC da 6 kg, non la bombolina', /^ESTINTORE .*POLVERE ABC .*KG\s+6\b/.test(p6b || ''), p6b);
const c5 = nuovo({ modello: 'C5' });
prova('C5 → estintore CO2 (biossido di carbonio) da 5 kg', /^ESTINTORE .*BIOSSIDO DI CARBONIO KG 5\b/.test(c5 || '') && !/1866/.test(c5), c5);
const s6 = nuovo({ modello: 'S6' });
prova('S6 → estintore a schiuma da 6 litri', /^ESTINTORE .*(SCHIUMA|FOAM).*\bL\s?T?\s?6\b/.test(s6 || '') && !/1866/.test(s6), s6);
const p2 = nuovo({ modello: 'P2' });
prova('P2 → estintore a polvere da 2 kg', /^ESTINTORE .*POLVERE ABC KG 2\b/.test(p2 || ''), p2);
prova('presidio senza capacità né estinguente → nessun prodotto', nuovo({}) === null && nuovo({ modello: 'polvere_abc' }) === null && nuovo({ modello: 'P' }) === null, '');
prova('P7 (nessun estintore da 7 kg nel catalogo) → nessun prodotto, non il testo più corto', nuovo({ modello: 'P7' }) === null, nuovo({ modello: 'P7' }));
const accessori = cat.filter(p => p._voci.includes('nuovo') && /BOMBOLINA|PRESSURIZZAZIONE|PER EST|CASSETTA|PIANTANA|CAPPUCCIO|INVOLUCRO|TELAIO|GADGET/.test(p.articolo));
prova('nessun accessorio (bombolina, «per est.», cassetta…) tra gli estintori nuovi', accessori.length === 0, accessori.map(p => p.articolo).slice(0, 3).join(' / '));

// Confronto completo: catalogo vero + servizi con i prezzi dell'esempio
const servizi = f.preparaCatalogoRevisione([
  { id: 's1', articolo: 'Revisione estintore a polvere 6 kg', prezzo_cliente: 43.5, prezzo_non_cliente: 50 },
  { id: 's2', articolo: 'Revisione estintore CO2 kg 5', prezzo_cliente: 30, prezzo_non_cliente: 35 },
  { id: 's3', articolo: 'Ritiro e rientro estintore per revisione', prezzo_cliente: 9.6, prezzo_non_cliente: 9.6 },
  { id: 's4', articolo: 'Smaltimento estintore', prezzo_cliente: 9.6, prezzo_non_cliente: 9.6 }
]);
const tutto = cat.concat(servizi);
const cP6 = f.confrontoRevisioneNuovo({ modello: 'P6' }, tutto, 'cliente');
prova('P6, cliente: revisione 6 kg polvere + ritiro contro un nuovo a polvere 6 kg + smaltimento',
  cP6.proposta !== 'senza_confronto' && cP6.voci.revisione.prodotto.id === 's1' && /POLVERE ABC .*KG\s+6\b/.test(cP6.voci.nuovo.prodotto.articolo), JSON.stringify(cP6).slice(0, 300));
const cC5 = f.confrontoRevisioneNuovo({ modello: 'C5' }, tutto, 'cliente');
prova('C5: la revisione scelta è quella del CO2 5 kg, non quella a polvere', cC5.voci.revisione && cC5.voci.revisione.prodotto.id === 's2', JSON.stringify(cC5.voci.revisione));
const cS6 = f.confrontoRevisioneNuovo({ modello: 'S6' }, tutto, 'cliente');
prova('S6: nessuna revisione per la schiuma nel catalogo → senza confronto', cS6.proposta === 'senza_confronto' && cS6.mancano.includes('revisione'), JSON.stringify(cS6.mancano));
const cVuoto = f.confrontoRevisioneNuovo({ capacita: null, modello: null }, tutto, 'cliente');
prova('estintore senza dati → senza confronto con i dati mancanti', cVuoto.proposta === 'senza_confronto' && cVuoto.datiMancanti.length === 2, JSON.stringify(cVuoto.datiMancanti));

OK.forEach(x => console.log('OK  ' + x));
KO.forEach(x => console.log('KO  ' + x));
console.log(KO.length ? 'ESITO: ' + KO.length + ' PROBLEMI' : 'ESITO: TUTTO OK (' + OK.length + ' controlli, ' + catalogoVero.length + ' articoli)');
process.exit(KO.length ? 1 : 0);
