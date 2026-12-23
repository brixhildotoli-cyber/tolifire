// ── F23.6 Export delle fatture verso Aruba (decisione D11 di Toli, 03/11) ──
// Le fatture e le note di credito restano emesse dal gestionale (numero,
// scadenze, PDF di cortesia); Aruba le manda allo SDI. Qui si scarica il file
// XML FatturaPA da caricare in Aruba:
//   - nella fattura emessa o annullata (finestra m-fattura) il bottone
//     «🧾 XML per Aruba» accanto al PDF (se c'è già quello di CA.10, js/132a,
//     non se ne aggiunge un secondo);
//   - in 💰 Fatture il riquadro «🧾 Export per Aruba»: tutte le fatture e note
//     di credito emesse in un periodo in un solo file .zip (uno XML per
//     documento, nome IT<partita IVA>_<progressivo>.xml); quelle con un dato
//     che non torna restano fuori e sono elencate con il motivo.
// L'XML lo prepara il database (fattura_xml_fatturapa di CA.10): un solo
// generatore per il sito e per il collegamento Aruba (CA.11), con le regole
// del tracciato 1.2.2 e i conti di fattura_importi_fiscali (righe N1,
// inversione contabile N6.x, scissione dei pagamenti con esigibilità S,
// ritenuta del condominio, nota di credito TD04 con la fattura collegata,
// rate in DatiPagamento). Con un solo errore niente XML per quella fattura.
// Numerazione: quella del gestionale (da verificare con Toli quale usa Aruba).
// Lo stato SDI (consegnata, scartata...) lo scrive solo il collegamento Aruba
// (CA.11): qui si mostra se c'è, non si cambia.
// Solo titolare e segreteria (il contabile non si usa); la funzione del
// database controlla di nuovo il ruolo. Senza la funzione nel database
// (fatturapa_xml_attivo) non compare niente e tutto va come prima.

const EXPORT_ARUBA = { attivo: null, inCorso: false };
const RUOLI_EXPORT_ARUBA = ['titolare', 'segreteria'];
const EXPORT_ARUBA_MAX = 500;   // documenti per zip (un mese di fatture sta ampiamente sotto)

function puoExportAruba() { return typeof ROLE !== 'undefined' && RUOLI_EXPORT_ARUBA.includes(ROLE); }

async function verificaExportAruba() {
  if (EXPORT_ARUBA.attivo !== null) return EXPORT_ARUBA.attivo;
  if (typeof ROLE === 'undefined' || !ROLE) return false;
  try {
    const { data, error } = await db.rpc('fatturapa_xml_attivo');
    if (!error) EXPORT_ARUBA.attivo = data === true;
    else if (error.code === 'PGRST202' || error.code === '42883') EXPORT_ARUBA.attivo = false;   // funzione non ancora nel database
    else { console.warn('Export Aruba:', error.message); return false; }                      // errore passeggero: si riprova
  } catch (e) { return false; }
  return EXPORT_ARUBA.attivo;
}

// XML di un documento: { ok, xml, nome_file, errori[], avvisi[] } (mai eccezioni).
async function xmlArubaFattura(fatturaId) {
  let ris;
  try { ris = await db.rpc('fattura_xml_fatturapa', { p_fattura_id: fatturaId }); }
  catch (e) { ris = { error: { message: e.message || 'errore' } }; }
  if (ris.error || !ris.data) return { ok: false, errori: [(ris.error && ris.error.message) || 'nessuna risposta dal database'], avvisi: [] };
  const x = ris.data;
  if (!x.ok || !x.xml) return { ok: false, errori: x.errori && x.errori.length ? x.errori : ['XML non preparato'], avvisi: x.avvisi || [] };
  return { ok: true, xml: x.xml, nome_file: x.nome_file, formato: x.formato, errori: [], avvisi: x.avvisi || [] };
}

// Zip dei file XML (libreria Excel già usata dal sito: XLSX.CFB, come js/155).
// file = [{ nome, testo }] → Uint8Array.
function zipXmlAruba(file) {
  const CFB = XLSX.CFB;
  const zip = CFB.utils.cfb_new();
  file.forEach(function(f) { CFB.utils.cfb_add(zip, f.nome, new TextEncoder().encode(f.testo)); });
  // la radice nuova ha un file segnaposto della libreria: nello zip non deve finire
  zip.FullPaths.slice().forEach(function(p) { if (/\u0001Sh33tJ5$/.test(p)) CFB.utils.cfb_del(zip, p); });
  return new Uint8Array(CFB.write(zip, { fileType: 'zip', type: 'array', compression: true }));
}

function htmlElencoAruba(voci, classe) {
  if (!voci || !voci.length) return '';
  return '<div class="al2 ' + classe + '" style="margin-top:6px"><ul style="margin:0 0 0 18px;padding:0">' +
    voci.map(function(a) { return '<li>' + esc(a) + '</li>'; }).join('') + '</ul></div>';
}

function testoStatoSdi(f) {
  if (!f || !f.stato_sdi) return '';
  return f.stato_sdi + (f.stato_sdi_il ? ' il ' + fd(dataLocaleISO(new Date(f.stato_sdi_il))) : '');
}

// ── Finestra della fattura: «🧾 XML per Aruba» ───────────────────────────
const decoraFinestraFatturaPrimaAruba = decoraFinestraFattura;
decoraFinestraFattura = async function() {
  const r = await decoraFinestraFatturaPrimaAruba.apply(this, arguments);
  try { await decoraArubaFattura(); } catch (e) { console.warn('Export Aruba nella fattura:', e); }
  return r;
};

async function decoraArubaFattura() {
  const b = fatBozza;
  const box = ge('mfat-emessa');
  const f = b && b.fattura;
  if (!box || !f || !f.id || !puoExportAruba()) return;
  if (!['emessa', 'annullata'].includes(f.stato) || !f.numero) return;
  if (typeof scaricaXmlFatturaPA === 'function') return;   // c'è già il bottone di CA.10 (js/132a)
  if (!(await verificaExportAruba()) || fatBozza !== b) return;
  if (ge('mfat-aruba')) ge('mfat-aruba').remove();
  const div = document.createElement('div');
  div.id = 'mfat-aruba';
  div.style.cssText = 'margin-bottom:10px';
  div.innerHTML = '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">' +
    '<button class="btn sm" type="button" id="mfat-aruba-btn" onclick="scaricaXmlArubaFattura()">🧾 XML per Aruba</button>' +
    '<span style="font-size:11px;color:var(--m)">Fattura elettronica da caricare in Aruba</span></div>' +
    '<div id="mfat-aruba-esito"></div>';
  const pdf = ge('mfat-pdf-box');
  if (pdf && pdf.parentElement === box) box.insertBefore(div, pdf.nextSibling);
  else box.insertBefore(div, box.firstChild);
}

async function scaricaXmlArubaFattura() {
  const b = fatBozza;
  const f = b && b.fattura;
  const esito = ge('mfat-aruba-esito');
  const btn = ge('mfat-aruba-btn');
  if (!f || !esito || !puoExportAruba()) return;
  if (btn) btn.disabled = true;
  esito.innerHTML = '';
  const x = await xmlArubaFattura(f.id);
  if (btn) btn.disabled = false;
  if (fatBozza !== b) return;
  if (!x.ok) {
    esito.innerHTML = '<div class="al2 e" style="margin-top:6px"><b>XML non preparato</b>: prima sistema questi punti' +
      '<ul style="margin:4px 0 0 18px;padding:0">' + x.errori.map(function(e) { return '<li>' + esc(e) + '</li>'; }).join('') + '</ul></div>' +
      htmlElencoAruba(x.avvisi, 'w');
    return;
  }
  scaricaBlobPdf(new Blob([x.xml], { type: 'application/xml' }), x.nome_file);
  esito.innerHTML = '<div class="al2 i" style="margin-top:6px">Scaricato <b>' + esc(x.nome_file) + '</b>: caricalo in Aruba.</div>' + htmlElencoAruba(x.avvisi, 'w');
  toast('XML per Aruba scaricato ✓', 'ok');
}

// ── Pagina Fatture: riquadro «🧾 Export per Aruba» ───────────────────────
const loadFatturePrimaAruba = loadFatture;
loadFatture = async function() {
  const r = await loadFatturePrimaAruba.apply(this, arguments);
  try { await caricaExportAruba(); } catch (e) { console.warn('Export Aruba:', e); }
  return r;
};

async function caricaExportAruba() {
  const box = ge('fat-aruba-box');
  if (!box) return;
  if (!puoExportAruba() || !(await verificaExportAruba())) { box.style.display = 'none'; return; }
  if (box.dataset.pronto === '1') { box.style.display = 'block'; return; }   // non si ridisegna a ogni ricerca
  const oggi = dataLocaleISO();
  const inizioMese = oggi.slice(0, 8) + '01';
  box.innerHTML = '<details><summary style="cursor:pointer;font-size:14px;font-weight:600">🧾 Export per Aruba</summary>' +
    '<div style="font-size:12px;color:var(--m);margin:8px 0">Fatture e note di credito emesse nel periodo, una per file XML, in un solo file .zip da caricare in Aruba. Quelle con un dato che non torna restano fuori e le trovi qui sotto con il motivo.</div>' +
    '<div style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap">' +
      '<label style="font-size:12px">Emesse dal<br><input type="date" id="fat-aruba-da" value="' + inizioMese + '" style="width:auto"></label>' +
      '<label style="font-size:12px">al<br><input type="date" id="fat-aruba-a" value="' + oggi + '" style="width:auto"></label>' +
      '<button class="btn sm p" type="button" id="fat-aruba-btn" onclick="scaricaXmlArubaPeriodo()">📦 Scarica gli XML del periodo</button>' +
    '</div><div id="fat-aruba-esito"></div></details>';
  box.dataset.pronto = '1';
  box.style.display = 'block';
}

async function scaricaXmlArubaPeriodo() {
  if (EXPORT_ARUBA.inCorso || !puoExportAruba()) return;
  const esito = ge('fat-aruba-esito');
  const btn = ge('fat-aruba-btn');
  const da = v('fat-aruba-da');
  const a = v('fat-aruba-a');
  if (!esito) return;
  if (!da || !a || da > a) { esito.innerHTML = '<div class="al2 e" style="margin-top:8px">Scegli il periodo: la prima data non può essere dopo la seconda.</div>'; return; }
  EXPORT_ARUBA.inCorso = true;
  if (btn) btn.disabled = true;
  try {
    esito.innerHTML = '<div class="load" style="margin-top:8px">Cerco le fatture del periodo...</div>';
    const r = await leggiTuttePagine(function() {
      return db.from('fatture').select('id,numero,data_emissione,tipo_documento,stato,snap_ragione_sociale,stato_sdi,stato_sdi_il')
        .in('stato', ['emessa', 'annullata']).not('numero', 'is', null).is('eliminato_il', null)
        .gte('data_emissione', da).lte('data_emissione', a)
        .order('data_emissione', { ascending: true }).order('tipo_documento', { ascending: true }).order('progressivo', { ascending: true });
    }, EXPORT_ARUBA_MAX + 1);
    if (r.errore) { esito.innerHTML = '<div class="al2 e" style="margin-top:8px">Fatture non leggibili: ' + esc(r.errore.message || 'errore') + '</div>'; return; }
    const docs = r.righe;
    if (!docs.length) { esito.innerHTML = '<div class="empty" style="padding:10px">Nessuna fattura o nota di credito emessa in questo periodo</div>'; return; }
    if (docs.length > EXPORT_ARUBA_MAX) { esito.innerHTML = '<div class="al2 e" style="margin-top:8px">Più di ' + EXPORT_ARUBA_MAX + ' documenti: scegli un periodo più corto (per esempio un mese).</div>'; return; }

    const risultati = new Array(docs.length);
    for (let i = 0; i < docs.length; i += 4) {
      esito.innerHTML = '<div class="load" style="margin-top:8px">Preparo gli XML: ' + i + ' di ' + docs.length + '...</div>';
      const blocco = await Promise.all(docs.slice(i, i + 4).map(function(f) { return xmlArubaFattura(f.id); }));
      blocco.forEach(function(x, k) { risultati[i + k] = x; });
    }

    const file = [];
    const nomi = {};
    risultati.forEach(function(x, i) {
      if (!x.ok) return;
      if (nomi[x.nome_file]) { x.ok = false; x.errori = ['Nome del file uguale a quello della ' + nomi[x.nome_file] + ': senti la programmatrice']; return; }
      nomi[x.nome_file] = (docs[i].tipo_documento === 'nota_credito' ? 'nota di credito n. ' : 'fattura n. ') + docs[i].numero;
      file.push({ nome: x.nome_file, testo: x.xml });
    });
    const scartate = risultati.filter(function(x) { return !x.ok; }).length;
    let nomeScaricato = '';
    if (file.length === 1) {
      nomeScaricato = file[0].nome;
      scaricaBlobPdf(new Blob([file[0].testo], { type: 'application/xml' }), nomeScaricato);
    } else if (file.length > 1) {
      if (!(window.XLSX && XLSX.CFB)) await caricaLibreriaExcel();
      nomeScaricato = 'Fatture_per_Aruba_' + da + '_' + a + '.zip';
      scaricaBlobPdf(new Blob([zipXmlAruba(file)], { type: 'application/zip' }), nomeScaricato);
    }

    const righe = docs.map(function(f, i) {
      const x = risultati[i];
      const nome = (f.tipo_documento === 'nota_credito' ? 'Nota di credito n. ' : 'Fattura n. ') + f.numero + ' del ' + fd(f.data_emissione) +
        (f.snap_ragione_sociale ? ' — ' + f.snap_ragione_sociale : '') + (f.stato === 'annullata' ? ' (annullata)' : '');
      const sdi = testoStatoSdi(f);
      return '<div style="padding:6px 0;border-top:1px solid var(--bo)" data-aruba-fattura="' + esc(f.id) + '" data-aruba-esito="' + (x.ok ? 'ok' : 'ko') + '">' +
        '<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><a href="#" onclick="apriFatturaDaOvunque(\'' + esc(f.id) + '\');return false">' + esc(nome) + '</a>' +
        '<span>' + (x.ok ? '<span class="bx bok">' + esc(x.nome_file) + '</span>' : '<span class="bx berr">fuori dallo zip</span>') +
        (sdi ? ' <span class="bx bgray">SDI: ' + esc(sdi) + '</span>' : '') + '</span></div>' +
        (x.ok ? '' : htmlElencoAruba(x.errori, 'e')) + htmlElencoAruba(x.avvisi, 'w') + '</div>';
    });
    const ko = righe.filter(function(h, i) { return !risultati[i].ok; });
    const ok = righe.filter(function(h, i) { return risultati[i].ok; });
    esito.innerHTML =
      (file.length ? '<div class="al2 i" style="margin-top:8px">Scaricato <b>' + esc(nomeScaricato) + '</b> con ' + file.length + (file.length === 1 ? ' documento' : ' documenti') +
        (file.length > 1 ? ': estrai lo zip e carica i file in Aruba' : ': caricalo in Aruba') + '.</div>' : '') +
      (scartate ? '<div class="al2 e" style="margin-top:8px"><b>' + scartate + (scartate === 1 ? ' documento non preparato' : ' documenti non preparati') + '</b>: sistema i punti elencati e scaricali di nuovo (dalla fattura o da qui).</div>' : '') +
      (ko.length ? '<div style="margin-top:6px">' + ko.join('') + '</div>' : '') +
      (ok.length ? '<div style="margin-top:6px"><div style="font-size:12px;color:var(--m)">Preparati</div>' + listaCorta(ok, 5) + '</div>' : '');
    if (file.length) toast('XML per Aruba scaricati: ' + file.length + ' ✓', 'ok');
  } finally {
    EXPORT_ARUBA.inCorso = false;
    if (btn) btn.disabled = false;
  }
}
