// Estensione caricata dopo 18-preventivi.js e prima di 19-init.js.
const storicoPresidi = {
  impianto: null,
  schede: [],
  utenti: [],
  anagrafica: null,
  richiesta: 0
};

// I mesi effettivi delle verifiche restano distanziati di 6 mesi.
const mesiSchede = {
  1: 'Gennaio',
  2: 'Febbraio',
  7: 'Luglio',
  8: 'Agosto'
};

function gestisceStoricoPresidi() {
  return ['titolare', 'capo_tecnico'].includes(ROLE);
}
// Richiesta di Erika del 04/11: il riporto dallo storico lo fanno anche i
// tecnici (solo i presidi dei clienti che leggono: sql/255).
function riportaStoricoPresidi() {
  return ['titolare', 'capo_tecnico', 'tecnico'].includes(ROLE);
}

// Il periodo dice solo in quali mesi cade la verifica (mappa unica
// PERIODI_PRESIDI di js/01: sei periodi con sql/354, due senza); il semestre:
// 1° = gennaio-giugno, 2° = luglio-dicembre.
function nomeCicloScheda(ciclo) {
  return nomePeriodoPresidi(ciclo);
}

function periodoScheda(s) {
  if (s.dati?.tipo === 'manichetta') return periodoSchedaManichetta(s); // js/24 (riordino del 18/11)
  return `${Number(s.mese) < 7 ? '1° semestre (gennaio–giugno)' : '2° semestre (luglio–dicembre)'} ${s.anno} · ${nomeCicloScheda(s.ciclo)}`;
}
// Periodo dello storico per una data di verifica (AAAA-MM-GG): la regola è
// periodoControlloPresidio di js/01 (senza sql/354: semestre della data, mese
// 1/7 o 2/8, decisione di Erika del 04/11; con sql/354 vedi js/01). sposta =
// risposta alla domanda «tenere o spostare» (chiediPeriodoControllo).
function periodoDaDataVerifica(ciclo, data, sposta) {
  return periodoControlloPresidio(ciclo, data, !!sposta);
}
// Scheda già presente nello stesso semestre (qualunque periodo): si tiene la prima.
function schedaStessoSemestre(schede, periodo) {
  if (!periodo) return null;
  return (schede || []).find(s => Number(s.anno) === periodo.anno && (Number(s.mese) <= 6 ? 1 : 2) === periodo.semestre) || null;
}
// Periodo del presidio aperto nello storico (registro, se no la scheda).
function cicloStoricoPresidio(origine) {
  const cicloScheda = origine?.dati?.tipo === 'manichetta' ? origine.dati.riferimento_ciclo : origine?.ciclo;
  return seiPeriodiPresidi() ? cicloAttualePresidio(storicoPresidi.anagrafica?.ciclo_manutenzione, cicloScheda) : origine?.ciclo;
}
function periodoSuccessivo(s) {
  return { ciclo: s.ciclo, anno: Number(s.anno) + (Number(s.mese) >= 7 ? 1 : 0),
           mese: Number(s.mese) < 7 ? Number(s.mese) + 6 : Number(s.mese) - 6 };
}
function controlliSchedaPresidio(dati) {
  const si = new Set(Array.isArray(dati.voci_x_si) ? dati.voci_x_si : []);
  const no = new Set(Array.isArray(dati.voci_x_no) ? dati.voci_x_no : []);
  const vuote = Array.isArray(dati.voci_x_vuote) ? dati.voci_x_vuote : [];
  let voci = [...new Set([...si,...no,...vuote])];
  if (!voci.length && typeof CKL_PRESIDIO !== 'undefined') voci = CKL_PRESIDIO[dati.tipo] || [];
  return voci.map(voce => ({voce,esito:no.has(voce) ? 'NO' : si.has(voce) ? 'SI' : ''}));
}
function htmlControlliScheda(dati) {
  const voci = controlliSchedaPresidio(dati);
  if (!voci.length) return '<p>Non ci sono controlli nella scheda di origine. Puoi aggiungerli qui sotto.</p>';
  return voci.map((r,i) => `<div class="sp-controllo" data-voce="${esc(r.voce)}" style="padding:10px 0;border-bottom:1px solid var(--bo)">
    <div style="margin-bottom:6px">${esc(r.voce)}</div>
    ${[['SI','☒ SI'],['NO','☒ NO'],['','☐ Senza esito']].map(([valore,label]) => `<label style="display:inline-flex;align-items:center;gap:5px;margin-right:14px"><input type="radio" name="sp-controllo-${i}" value="${valore}" ${r.esito === valore ? 'checked' : ''}>${label}</label>`).join('')}
  </div>`).join('');
}
function leggiControlliScheda() {
  const esiti = new Map();
  ge('sp-controlli').querySelectorAll('.sp-controllo').forEach(riga => {
    esiti.set(riga.dataset.voce,riga.querySelector('input:checked')?.value || '');
  });
  // Eventuali voci nuove vengono aggiunte senza duplicare quelle già presenti.
  listaControlliScheda(v('sp-aggiunte')).forEach(voce => { if (!esiti.has(voce)) esiti.set(voce,'SI'); });
  return {
    voci_x_si:[...esiti].filter(([voce,esito]) => esito === 'SI').map(([voce]) => voce),
    voci_x_no:[...esiti].filter(([voce,esito]) => esito === 'NO').map(([voce]) => voce),
    voci_x_vuote:[...esiti].filter(([voce,esito]) => !esito).map(([voce]) => voce)
  };
}
function listaControlliScheda(testo) {
  return String(testo || '').split('\n').map(x => x.trim()).filter(Boolean);
}

// Passo 3 di apriSchedaPresidio (js/07): riquadro dello storico in fondo alla scheda.
async function aggiungiStoricoSchedaPresidio(id) {
  if (!gestisceStoricoPresidi() && ROLE !== 'tecnico') return;
  const contenuto = ge('msp-contenuto');
  contenuto.insertAdjacentHTML('beforeend', '<div id="storico-presidio" style="margin-top:24px"></div>');
  await caricaStoricoPresidio(id);
}

// Storico della scheda, poi la tab Scadenze (js/24) ridisegnata (riordino del 18/11:
// prima era un ritocco di js/24).
async function caricaStoricoPresidio(id) {
  await leggiStoricoPresidio(id);
  renderPS(typeof PF !== 'undefined' ? PF : PA);
}

async function leggiStoricoPresidio(id) {
  const richiesta = ++storicoPresidi.richiesta;
  const box = ge('storico-presidio');
  if (!box) return;
  box.textContent = 'Caricamento schede semestrali...';
  await verificaPeriodiPresidi(); // sei periodi (sql/354)? una volta per sessione
  const anagrafica = await db.from('impianti').select('*').eq('id',id).is('eliminato_il',null).single();
  if (richiesta !== storicoPresidi.richiesta || ge('storico-presidio') !== box) return;
  if (anagrafica.error || !anagrafica.data) {box.textContent='Impossibile leggere il presidio.';return;}
  const manichetta = anagrafica.data.tipo === 'manichetta';
  const [{data, error}, utenti] = await Promise.all([
    manichetta
      ? db.from('schede_manichette').select('*').eq('impianto_id',id).order('data_intervento',{ascending:false,nullsFirst:false}).order('creato_il',{ascending:false})
      : db.from('schede_presidi').select('*').eq('impianto_id',id).order('anno',{ascending:false}).order('mese',{ascending:false}),
    gestisceStoricoPresidi()
      ? db.from('utenti').select('id,nome,cognome').in('ruolo',['tecnico','capo_tecnico']).eq('attivo',true)
      : Promise.resolve({data:[]})
  ]);
  if (richiesta !== storicoPresidi.richiesta || ge('storico-presidio') !== box) return;
  if (error) { box.textContent = 'Errore storico: ' + error.message; return; }
  storicoPresidi.anagrafica = anagrafica.data || null;
  storicoPresidi.impianto = id;
  storicoPresidi.schede = data || [];
  storicoPresidi.utenti = utenti.data || [];
  mostraStoricoPresidio();
}

function mostraStoricoPresidio() {
  ricordaPosizionePagina();
  const box = ge('storico-presidio');
  if (!box) return;
  box.innerHTML = (storicoPresidi.anagrafica?.tipo === 'manichetta' ? '<h3>Storico interventi manichetta</h3><p>La scadenza della manichetta è distinta dalla data dell’intervento. Nessun riporto semestrale.</p>' : '<h3>Schede semestrali</h3><p>Il periodo resta fisso. La data effettiva della verifica è indipendente dal semestre di riferimento.</p>') +
    (gestisceStoricoPresidi() ? '<button class="btn sm" onclick="registraSchedaGiaCaricata()">Registra nello storico la scheda già caricata</button>' : '') +
    (storicoPresidi.schede.length ? '' : (ROLE === 'tecnico' ? '<p>Nessuna scheda nello storico di questo presidio. Se il cliente ne ha, chiedi al capo tecnico: lo storico per il tecnico si attiva con l’aggiornamento del database (sql/255).</p>' : '<p>Nessuna scheda storica: registra la scheda già caricata o importa il CSV.</p>')) +
    storicoPresidi.schede.map((s,i) => {
      const d = s.dati || {};
      const tecnico = storicoPresidi.utenti.find(u => u.id === s.tecnico_id);
      return `<div class="card" style="margin-top:12px">
        <b>${esc(periodoScheda(s))}</b>
        <div>Stato: ${esc(d.stato || '—')} · Verifica: ${esc(d.data_ultimo_controllo || '—')}</div>
        <div style="white-space:pre-wrap">${esc(d.note || '')}</div>
        ${gestisceStoricoPresidi() ? `<div>Operatore: ${esc(tecnico ? `${tecnico.nome || ''} ${tecnico.cognome || ''}` : 'Non assegnato')}</div>` : ''}
       <button class="btn sm" onclick="apriEditorSchedaPresidio(${i},false)">
  Apri / modifica ${esc(periodoScheda(s))}
</button>

${riportaStoricoPresidi() ? `<button class="btn sm p" onclick="apriEditorSchedaPresidio(${i},true)">
  ${s.dati?.tipo === 'manichetta'
    ? 'Riprendi per un nuovo intervento'
    : 'Riporta in una nuova verifica'}
</button>` : ''}

${gestisceStoricoPresidi() ? `
  <button
    class="btn sm"
    style="color:var(--r)"
    onclick="eliminaSchedaStoricoPresidio(${i})"
  >
    🗑 Elimina questa scheda
  </button>
` : ''}
      </div>`;
    }).join('');
  raggruppaStoricoManichetta(); // js/24 (riordino del 18/11)
}

async function eliminaSchedaStoricoPresidio(indice) {
  if (!gestisceStoricoPresidi()) {
    toast('Non hai i permessi per eliminare questa scheda', 'err');
    return;
  }

  const scheda = storicoPresidi.schede[indice];

  if (!scheda?.id) {
    toast('Scheda storica non trovata', 'err');
    return;
  }

  const periodo = periodoScheda(scheda);

  if (!confirm(
    'Eliminare solo la scheda "' + periodo + '"?\n\n' +
    'La porta e le altre schede semestrali non verranno eliminate.'
  )) {
    return;
  }

  const tipoScheda =
  storicoPresidi.anagrafica?.tipo === 'manichetta'
    ? 'manichetta'
    : 'presidio';

const { error } = await db.rpc('elimina_scheda_storico', {
  p_scheda_id: scheda.id,
  p_tipo: tipoScheda
});

  if (error) {
    toast('Errore eliminazione scheda: ' + error.message, 'err');
    return;
  }

  toast('Scheda semestrale eliminata', 'ok');
  await caricaStoricoPresidio(storicoPresidi.impianto);
}

function apriEditorSchedaPresidio(indice, riporta) {
  ricordaPosizionePagina();
  const origine = storicoPresidi.schede[indice];
  if (!origine) return;
  const manichetta = origine.dati?.tipo === 'manichetta';
  if (riporta && !riportaStoricoPresidi()) { toast('Il riporto lo fanno tecnico, capo tecnico e titolare.','err'); return; }
  const target = origine;
  const d = origine.dati || {};
  storicoPresidi.token = riporta ? crypto.randomUUID() : null;
  const textarea = (id,label,val) => `<div class="f"><label>${label}</label><textarea id="${id}">${esc(val || '')}</textarea></div>`;
  const righe = a => Array.isArray(a) ? a.join('\n') : '';
  ge('storico-presidio').innerHTML = `<div class="card">
    <h3>${manichetta && riporta ? 'Nuovo intervento manichetta' : riporta ? 'Nuova verifica dalla scheda '+esc(periodoScheda(origine)) : 'Modifica scheda: '+esc(periodoScheda(target))}</h3>
    <p>${riporta ? 'I controlli e le note sono già riportati. Se è tutto invariato, inserisci la data e salva. Altrimenti cambia le X o le note: lo storico precedente resta intatto.' : 'Stai modificando questo periodo, non creando il successivo.'}</p>
    <div class="f"><label>Data della verifica</label><input id="sp-data" type="date" max="${dataLocaleISO()}" value="${esc(riporta ? '' : d.data_ultimo_controllo || '')}" ${riporta && (!manichetta || seiPeriodiPresidi()) ? `oninput="mostraPeriodoRiporto(${indice})"` : ''}></div>
    ${riporta && !manichetta ? '<div id="sp-periodo" class="al2 i" style="margin-bottom:10px">Inserisci la data: la scheda andrà nel semestre della verifica (1° = gennaio–giugno, 2° = luglio–dicembre).</div>' : ''}
    ${riporta && manichetta && seiPeriodiPresidi() ? '<div id="sp-periodo" class="al2 i" style="margin-bottom:10px">Inserisci la data: il periodo di riferimento lo calcola il gestionale dalla data dell’intervento.</div>' : ''}
    ${manichetta ? '' : `<div class="f"><label>Prossima verifica</label><input id="sp-prossima" type="date" value="${esc(riporta ? '' : d.data_prossimo_controllo || '')}"></div>`}
    <div class="f"><label>Stato</label><select id="sp-stato"><option value="" ${!d.stato ? 'selected' : ''}>Non compilato</option>${['ok','anomalia','scaduto','fuori_servizio'].map(st => `<option value="${st}" ${st === d.stato ? 'selected' : ''}>${st}</option>`).join('')}</select></div>
    ${textarea('sp-esito','Esito della verifica',d.esito_verifica)}
    ${d.tipo === 'manichetta' ? `<div class="fr">
      <div class="f"><label>Scadenza — data precisa, se nota</label><input id="sp-collaudo" type="date" value="${esc(d.data_scadenza_collaudo || '')}"></div>
      <div class="f"><label>Scadenza indicata solo come anno</label><input id="sp-anno-scadenza" type="number" min="1900" max="2200" value="${esc(d.anno_scadenza ?? '')}"></div>
    </div>` : ''}
    <h4>Controlli — X riportate dalla scheda precedente</h4>
    <div id="sp-controlli">${htmlControlliScheda(d)}</div>
    ${textarea('sp-aggiunte','Eventuali nuovi controlli con esito SI — una voce per riga','')}
    ${textarea('sp-note','Note / anomalie',d.note)}
    ${gestisceStoricoPresidi() ? `<div class="f"><label>Operatore che può vedere e modificare questa scheda</label><select id="sp-tecnico"><option value="">Non assegnato</option>${storicoPresidi.utenti.map(u => `<option value="${esc(u.id)}" ${u.id === origine.tecnico_id ? 'selected' : ''}>${esc(`${u.nome || ''} ${u.cognome || ''}`)}</option>`).join('')}</select></div>` : ''}
    ${riporta ? '<div class="f"><label><input id="sp-conferma" type="checkbox"> Ho verificato i controlli riportati dalla scheda precedente.</label></div>' : ''}
    <button class="btn" onclick="mostraStoricoPresidio()">Annulla</button>
    <button id="sp-salva" class="btn p" onclick="salvaSchedaPresidio(${indice},${riporta})">${manichetta ? 'Salva intervento' : riporta ? 'Salva la nuova scheda' : 'Salva '+esc(periodoScheda(target))}</button>
  </div>`;
  completaEditorSchedaPresidio(indice, riporta); // js/24 (riordino del 18/11)
}

// Riporto: mostra in quale semestre andrà la scheda (dalla data della verifica).
function mostraPeriodoRiporto(indice) {
  const origine = storicoPresidi.schede[indice], box = ge('sp-periodo');
  if (!origine || !box) return;
  const ciclo = cicloStoricoPresidio(origine), data = v('sp-data');
  if (origine.dati?.tipo === 'manichetta') { mostraPeriodoControlloManichetta(box, ciclo, data); return; }
  const periodo = periodoDaDataVerifica(ciclo, data);
  if (!periodo) { box.className = 'al2 i'; box.textContent = 'Inserisci la data: la scheda andrà nel semestre della verifica (1° = gennaio–giugno, 2° = luglio–dicembre).'; return; }
  if (controlloFuoriPeriodo(ciclo, data)) {
    box.className = 'al2 i';
    box.textContent = 'La data non è in un mese del ' + nomePeriodoPresidi(ciclo) + ': salvando ti chiedo se tenere il periodo o spostarlo al ' + nomePeriodoPresidi(periodoDaData(data)) + '.';
    return;
  }
  const gia = schedaStessoSemestre(storicoPresidi.schede, periodo);
  box.className = gia ? 'al2 w' : 'al2 i';
  box.textContent = gia
    ? (seiPeriodiPresidi() ? 'Nel ' + periodoScheda(periodo) + ' c’è già una scheda: salvando ti chiedo se sostituirla con questa (correzione) o tenere quella.'
       : 'Nel ' + periodoScheda(periodo) + ' c’è già una scheda: si tiene quella (non si sovrascrive). Salvando la apro.')
    : 'La scheda andrà in: ' + periodoScheda(periodo) + '.';
}
// Manichette con sql/354: il periodo di riferimento lo calcola il database
// dalla data (stessa regola), qui si mostra soltanto.
function mostraPeriodoControlloManichetta(box, ciclo, data) {
  const periodo = periodoDaDataVerifica(ciclo, data);
  box.className = 'al2 i';
  if (!periodo) { box.textContent = 'Inserisci la data: il periodo di riferimento lo calcola il gestionale dalla data dell’intervento.'; return; }
  box.textContent = controlloFuoriPeriodo(ciclo, data)
    ? 'La data non è in un mese del ' + nomePeriodoPresidi(ciclo) + ': salvando ti chiedo se tenere il periodo o spostarlo al ' + nomePeriodoPresidi(periodoDaData(data)) + '.'
    : 'Periodo di riferimento: ' + nomePeriodoPresidi(periodo.ciclo) + ' · ' + periodo.semestre + '° semestre ' + periodo.anno + '.';
}

// Salvataggio della scheda dello storico (riordino del 18/11: prima ritocco di
// js/24): porte REI e uscite con la prossima verifica a +6 mesi; manichette con
// il periodo scelto (anno, gruppo, semestre); poi scriviSchedaPresidio.
async function salvaSchedaPresidio(indice, riporta) {
  const s=storicoPresidi.schede[indice];if(!s)return;
  if(['porta_rei','uscita_emergenza'].includes(s.dati?.tipo)&&ge('sp-prossima'))
    ge('sp-prossima').value=aggiungiMesiControllo(v('sp-data'),6)||'';
  if(s.dati?.tipo!=='manichetta')return scriviSchedaPresidio(indice,riporta);
  // Con sql/354 il riporto della manichetta prende il periodo dalla data (database).
  if(riporta&&seiPeriodiPresidi())return scriviSchedaPresidio(indice,riporta);
  const anno=Number(v('sc-anno')),semestre=Number(v('sc-semestre')),ciclo=v('sc-ciclo');
  if(!Number.isInteger(anno)||anno<1900||anno>2200||![1,2].includes(semestre)||!periodoValidoPresidi(ciclo)) {
    toast('Indica un periodo valido.','err');return;
  }
  const originale=s.dati;
  s.dati={...originale,riferimento_anno:anno,riferimento_semestre:semestre,riferimento_ciclo:ciclo};
  try {await scriviSchedaPresidio(indice,riporta);}finally{s.dati=originale;}
}

async function scriviSchedaPresidio(indice, riporta) {
  ricordaPosizionePagina();
  const origine = storicoPresidi.schede[indice];
  if (!origine) return;
  const manichetta = origine.dati?.tipo === 'manichetta';
  const impianto = storicoPresidi.impianto;
  const data = v('sp-data');
  if ((!data && (!manichetta || riporta)) || (data && !/^\d{4}-\d{2}-\d{2}$/.test(data))) {
    toast('Indica la data effettiva della verifica.','err'); return;
  }
  if (riporta && data > dataLocaleISO()) { toast('La data della verifica non può essere nel futuro.','err'); return; }
  if (riporta && !ge('sp-conferma')?.checked) { toast('Conferma i controlli prima di salvare.','err'); return; }
  // Riporto: il periodo dalla data della verifica; fuori periodo (sql/354)
  // chi registra sceglie se tenere il periodo o spostarlo (js/01).
  const ciclo = riporta ? cicloStoricoPresidio(origine) : origine.ciclo;
  const bottone = ge('sp-salva');
  if (!bottone || bottone.disabled) return;
  // Il bottone resta fermo finché non si risponde (niente doppio salvataggio).
  bottone.disabled = true;
  let sposta = false;
  try { sposta = riporta && data ? await chiediPeriodoControllo(ciclo, data) : false; }
  finally { bottone.disabled = false; }
  if (!bottone.isConnected) return;
  const target = riporta && !manichetta ? periodoDaDataVerifica(ciclo, data, sposta) : origine;
  // Correzione (sql/354, Erika 18/12): semestre che ha già una scheda = si
  // chiede se sostituirla; Annulla = si tiene quella di prima, niente salvato.
  let sostituisci = false;
  if (riporta && seiPeriodiPresidi()) {
    const dove = periodoControlloPresidio(ciclo, data, sposta);
    let gia = null;
    try { gia = dove ? await schedaGiaNelSemestre(impianto, manichetta, dove.anno, dove.semestre) : null; }
    catch (e) { toast('Errore: ' + e.message, 'err'); return; }
    if (gia) {
      // Annulla = si tiene la scheda di prima e non si salva niente (anche manichette).
      if (!chiediSostituzioneScheda(gia, dove.anno, dove.semestre)) { toast('Tenuta la scheda di prima, niente salvato.'); return; }
      sostituisci = true;
    }
  }
  if (riporta && !manichetta && !sostituisci) {
    const gia = schedaStessoSemestre(storicoPresidi.schede, target);
    if (gia) {
      toast('Nel ' + periodoScheda(target) + ' c’è già una scheda: si tiene quella, non è stata sovrascritta. La apro.');
      return apriEditorSchedaPresidio(storicoPresidi.schede.indexOf(gia), false);
    }
  }
  const tecnico = gestisceStoricoPresidi() ? v('sp-tecnico') || null : origine.tecnico_id;
  // Durante il riporto il responsabile si eredita: si può cambiarlo nella scheda già salvata.
  if (riporta && tecnico !== origine.tecnico_id) {
    toast('Salva il riporto con lo stesso operatore; potrai cambiarlo riaprendo la nuova scheda.','err'); return;
  }
  const dati = {...origine.dati, data_ultimo_controllo:data || null,
    data_prossimo_controllo:v('sp-prossima') || null, stato:v('sp-stato') || null,
    esito_verifica:v('sp-esito').trim() || null, note:v('sp-note').trim() || null,
    ...leggiControlliScheda(),
    anno_manutenzione:Number(target.anno), ciclo_manutenzione:riporta && !manichetta ? target.ciclo : origine.ciclo};
  if (origine.dati?.tipo === 'manichetta') {
    try {
      dati.anno_scadenza = annoScadenzaManichetta(v('sp-anno-scadenza'));
      dati.data_scadenza_collaudo = v('sp-collaudo') || null;
      if (dati.anno_scadenza && dati.data_scadenza_collaudo && dati.anno_scadenza !== Number(dati.data_scadenza_collaudo.slice(0,4))) {
        throw new Error('Anno di scadenza e data precisa non coincidono.');
      }
    } catch(e) {toast(e.message,'err');return;}
  }
  if (manichetta) {delete dati.anno_manutenzione;delete dati.ciclo_manutenzione;dati.periodicita_mesi=null;dati.data_prossimo_controllo=null;}
  if (riporta) { dati.fonte_pdf = null; dati.pagina_pdf = null; }
  bottone.disabled = true;
  try {
    if (riporta) {
      // p_sposta solo con sql/354 (prima la RPC non lo conosce).
      const scelta = seiPeriodiPresidi() ? {p_sposta:sposta, p_sostituisci:sostituisci} : {};
      const {error} = manichetta
        ? await db.rpc('nuovo_intervento_manichetta',{p_origine:origine.id,p_dati:dati,p_data:data,p_token:storicoPresidi.token,...scelta})
        : await db.rpc('salva_riporto_presidio',{p_origine:origine.id,p_dati:dati,p_anno:target.anno,p_mese:target.mese,...scelta});
      if (error) throw error;
      toast(sostituisci ? 'Scheda sostituita: quella di prima resta nel registro delle azioni.'
        : manichetta ? 'Nuovo intervento salvato. Lo storico precedente è conservato.' : 'Scheda salvata nel ' + periodoScheda(target) + '. Se il semestre aveva già una scheda, è stata tenuta quella.');
    } else {
      const {data:salvate,error} = await db.from(manichetta ? 'schede_manichette' : 'schede_presidi').update(manichetta ? {dati,tecnico_id:tecnico,data_intervento:data || null} : {dati,tecnico_id:tecnico})
        .eq('id',origine.id).eq('aggiornato_il',origine.aggiornato_il).select('id');
      if (error) throw error;
      if (!salvate?.length) throw new Error('Scheda modificata da un altro utente: riaprila prima di salvare.');
      toast('Scheda salvata.');
    }
    if (storicoPresidi.impianto === impianto) await caricaStoricoPresidio(impianto);
  } catch (e) { toast('Errore: ' + e.message,'err'); }
  finally { if (bottone.isConnected) bottone.disabled = false; }
}

// confermaImportPresidi: js/21-presidi-import.js (riordino del 18/11).


async function registraSchedaGiaCaricata() {
  // Manichette: scheda semestrale con anno, gruppo e semestre chiesti (js/24).
  if (storicoPresidi.anagrafica?.tipo === 'manichetta') return registraSchedaManichettaSemestre();
  if (!gestisceStoricoPresidi() || !storicoPresidi.anagrafica) return;
  const p = storicoPresidi.anagrafica;
  const gruppo = periodoValidoPresidi(p.ciclo_manutenzione) ? p.ciclo_manutenzione : null;
  if (!gruppo) { toast('La scheda non ha un periodo assegnato: usa l’importazione CSV scegliendo il periodo.','err'); return; }
  const annoTesto = prompt('Anno di riferimento della scheda già caricata (non dedotto dalla data della visita):',String(p.anno_manutenzione || new Date().getFullYear()));
  if (annoTesto === null) return;
  const anno = Number(annoTesto);
  if (!Number.isInteger(anno) || anno < 2020 || anno > 2100) { toast('Anno non valido.','err'); return; }
  const risposta = prompt(`${nomeCicloScheda(gruppo)}: semestre di riferimento 1 oppure 2.`, '1');
  if (risposta === null) return;
  const semestre = Number(risposta);
  if (![1,2].includes(semestre)) { toast('Semestre non valido.','err'); return; }
  const mese = mesiPeriodo(gruppo)[semestre-1];
  if (!confirm(`Conservare i dati già caricati nello storico ${anno}, ${semestre}° semestre, ${nomeCicloScheda(gruppo).toLowerCase()}? L’anagrafica resta intatta.`)) return;
  const {error} = await db.from('schede_presidi').insert({
    impianto_id:p.id, anno, mese, ciclo:gruppo,
    dati:{...p,anno_manutenzione:anno,ciclo_manutenzione:gruppo}
  });
  if (error && error.code !== '23505') { toast('Errore: '+error.message,'err'); return; }
  toast(error ? 'Periodo già presente: i dati salvati sono conservati.' : 'Scheda registrata nello storico.');
  if (storicoPresidi.impianto === p.id) await caricaStoricoPresidio(p.id);
}
