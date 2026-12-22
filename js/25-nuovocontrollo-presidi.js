// Caricare dopo 24-scadenze-presidi.js e prima di 19-init.js.
const nuovoControlloPresidio={origine:null,presidio:null,token:null,salvataggio:false};
const modaleNuovoControllo=document.createElement('div');
modaleNuovoControllo.id='m-nuovo-controllo';modaleNuovoControllo.className='mbg';
modaleNuovoControllo.innerHTML='<div class="modal" style="max-width:850px"><div id="nc-contenuto"></div></div>';
document.body.append(modaleNuovoControllo);
async function eseguiNuovoControllo(id) {
    ricordaPosizionePagina();
  if(nuovoControlloPresidio.salvataggio)return;
  const p=PA.find(r=>r.id===id);if(!p)return;
  openM('m-nuovo-controllo');ge('nc-contenuto').textContent='Caricamento ultima scheda...';
  const richiesta=crypto.randomUUID();nuovoControlloPresidio.richiesta=richiesta;
  try {
    await verificaPeriodiPresidi(); // sei periodi (sql/354)?
    const tabella=p.tipo==='manichetta'?'schede_manichette':'schede_presidi';
    const schede=await leggiSchedeScadenze(tabella,[id]);
    if(nuovoControlloPresidio.richiesta!==richiesta)return;
    schede.sort((a,b)=>String(b.dati?.data_ultimo_controllo||b.data_intervento||'').localeCompare(String(a.dati?.data_ultimo_controllo||a.data_intervento||''))||String(b.creato_il||'').localeCompare(String(a.creato_il||'')));
    const origine=schede[0];
    if(!origine)throw new Error('Nessuna scheda storica disponibile. Apri lo storico e registra prima la scheda di origine.');
    const d=origine.dati||{},manichetta=p.tipo==='manichetta';
    nuovoControlloPresidio.origine=origine;nuovoControlloPresidio.presidio=p;nuovoControlloPresidio.token=crypto.randomUUID();
    // Richiesta di Erika del 04/11: il periodo è il semestre della DATA
    // dell'intervento (1° gennaio-giugno, 2° luglio-dicembre), non di oggi.
    // Con sql/354 (decisioni di Erika del 18/12) il periodo non si sceglie:
    // è quello del presidio (registro, se no ultima scheda) e si mostra
    // soltanto; fuori periodo al salvataggio si chiede se tenerlo o spostarlo.
    const sei=seiPeriodiPresidi();
    const ciclo=sei?cicloAttualePresidio(p.ciclo_manutenzione,manichetta?d.riferimento_ciclo:origine.ciclo)
      :manichetta?(d.riferimento_ciclo||'gennaio_luglio'):origine.ciclo;
    nuovoControlloPresidio.ciclo=ciclo;
    ge('nc-contenuto').innerHTML=`<h2>Esegui nuovo controllo</h2><p><b>${esc(p.clienti?.ragione_sociale||'')}</b> · ${esc(p.sede_label||p.ubicazione||'')}<br>${tpl(p.tipo)} · ${esc(p.matricola||'')} · Progressivo ${esc(p.numero_progressivo||'—')}</p>
      <p>X e note provengono dall’ultima scheda. Confermale o modificale dopo il controllo.</p>
      ${sei?`<div class="f"><label>Periodo${aiutoQ()}</label>${aiutoTesto('Il periodo del presidio: i due mesi, a sei mesi di distanza, della sua manutenzione. Se la data del controllo cade in un altro mese, al salvataggio scegli se tenerlo o spostarlo al periodo di quel mese.')}<div id="nc-ciclo-testo" style="font-weight:600">${esc(ciclo?nomePeriodoPresidi(ciclo):'Periodo non assegnato: lo prende dal mese del controllo')}</div></div>`
      :`<div class="f"><label>Periodo</label><select id="nc-ciclo" ${manichetta?'':'disabled'}>${opzioniPeriodiPresidi(ciclo)}</select></div>`}
      <div class="f"><label>Data effettiva dell’intervento *</label><input id="nc-data" type="date" max="${dataLocaleISO()}" oninput="mostraPeriodoNuovoControllo()"></div>
      <div id="nc-periodo" class="al2 i" style="margin-bottom:10px">Inserisci la data: la scheda andrà nel semestre dell’intervento (1° = gennaio–giugno, 2° = luglio–dicembre).</div>
      ${['porta_rei','uscita_emergenza'].includes(p.tipo)?'<div class="f"><label>Prossimo controllo — 6 mesi</label><input id="nc-prossima" type="date" readonly></div>':'<div class="fr"><div class="f"><label>Prossimo controllo, se noto</label><input id="nc-prossima" type="date"></div><div class="f"><label>Scadenza, data precisa se nota</label><input id="nc-scadenza" type="date" value="'+esc(d.data_scadenza_collaudo||'')+'"></div><div class="f"><label>Scadenza solo anno, se nota</label><input id="nc-anno-scadenza" type="number" min="1900" max="2200" value="'+esc(d.anno_scadenza||'')+'"></div></div>'}
      <div class="f"><label>Stato</label><select id="nc-stato"><option value="">Non compilato</option>${['ok','anomalia','scaduto','fuori_servizio'].map(st=>`<option value="${st}" ${d.stato===st?'selected':''}>${st}</option>`).join('')}</select></div>
      <div class="f"><label>Esito</label><textarea id="nc-esito">${esc(d.esito_verifica||'')}</textarea></div>
      <h3>Controlli</h3><div id="nc-controlli">${htmlControlliScheda(d)}</div>
      <div class="f"><label>Nuovi controlli con esito SI — una voce per riga</label><textarea id="nc-aggiunte"></textarea></div>
      <div class="f"><label>Note / anomalie</label><textarea id="nc-note">${esc(d.note||'')}</textarea></div>
      <div class="f"><label><input id="nc-conferma" type="checkbox"> Ho effettuato il controllo e verificato i dati riportati.</label></div>
      <div id="nc-messaggio" role="status"></div><button class="btn" onclick="closeM('m-nuovo-controllo')">Annulla</button> <button id="nc-salva" class="btn p" onclick="salvaNuovoControlloPresidio()">Salva nuova scheda</button>`;
    if(['porta_rei','uscita_emergenza'].includes(p.tipo))ge('nc-data').addEventListener('input',()=>{ge('nc-prossima').value=aggiungiMesiControllo(v('nc-data'),6)||'';});
  }catch(e){ge('nc-contenuto').textContent=e.message;}
}
async function salvaNuovoControlloPresidio() {
    ricordaPosizionePagina();
  if(nuovoControlloPresidio.salvataggio)return;
  const {origine,presidio:p}=nuovoControlloPresidio;if(!origine||!p)return;
  const sei=seiPeriodiPresidi();
  const data=v('nc-data'),ciclo=sei?nuovoControlloPresidio.ciclo:v('nc-ciclo');
  const manichetta=p.tipo==='manichetta';
  if(!data||!ge('nc-conferma').checked){toast('Inserisci la data effettiva e conferma il controllo.','err');return;}
  if(data>dataLocaleISO()){toast('La data dell’intervento non può essere nel futuro.','err');return;}
  // Fuori periodo (sql/354): tenere o spostare (js/01). Bottone fermo intanto.
  nuovoControlloPresidio.salvataggio=true;ge('nc-salva').disabled=true;
  let sposta=false;
  try{sposta=await chiediPeriodoControllo(ciclo,data);}
  finally{nuovoControlloPresidio.salvataggio=false;if(ge('nc-salva'))ge('nc-salva').disabled=false;}
  const periodo=periodoDaDataVerifica(ciclo,data,sposta);
  if(!periodo||periodo.anno<2020||periodo.anno>2100||!periodoValidoPresidi(periodo.ciclo)||(!sei&&!periodoValidoPresidi(ciclo))){toast('Data non valida.','err');return;}
  const anno=periodo.anno,semestre=periodo.semestre,mese=periodo.mese;
  const esiti=new Map();ge('nc-controlli').querySelectorAll('.sp-controllo').forEach(el=>esiti.set(el.dataset.voce,el.querySelector('input:checked')?.value||''));
  listaControlliScheda(v('nc-aggiunte')).forEach(voce=>{if(!esiti.has(voce))esiti.set(voce,'SI');});
  const dati={...origine.dati,data_ultimo_controllo:data,data_prossimo_controllo:v('nc-prossima')||null,stato:v('nc-stato')||null,
    esito_verifica:v('nc-esito').trim()||null,note:v('nc-note').trim()||null,fonte_pdf:null,pagina_pdf:null,
    voci_x_si:[...esiti].filter(([,e])=>e==='SI').map(([v])=>v),voci_x_no:[...esiti].filter(([,e])=>e==='NO').map(([v])=>v),voci_x_vuote:[...esiti].filter(([,e])=>!e).map(([v])=>v)};
  if(['porta_rei','uscita_emergenza'].includes(p.tipo))dati.data_prossimo_controllo=aggiungiMesiControllo(data,6);
  else {
    try {dati.anno_scadenza=annoScadenzaManichetta(v('nc-anno-scadenza'));dati.data_scadenza_collaudo=v('nc-scadenza')||null;
      if(dati.anno_scadenza&&dati.data_scadenza_collaudo&&dati.anno_scadenza!==Number(dati.data_scadenza_collaudo.slice(0,4)))throw new Error('Anno e data di scadenza non coincidono.');
    }catch(e){toast(e.message,'err');return;}
  }
  if(manichetta)Object.assign(dati,{riferimento_anno:anno,riferimento_semestre:semestre,riferimento_ciclo:periodo.ciclo});
  else Object.assign(dati,{anno_manutenzione:anno,ciclo_manutenzione:periodo.ciclo});
  // Correzione (sql/354, Erika 18/12): semestre con una scheda = sostituirla?
  // Annulla = si tiene quella di prima, niente salvato.
  let sostituisci=false;
  if(sei){
    let gia=null;
    try{gia=await schedaGiaNelSemestre(p.id,manichetta,anno,semestre);}catch(e){toast('Errore: '+e.message,'err');return;}
    if(gia){
      // Annulla = si tiene la scheda di prima e non si salva niente (anche manichette).
      if(!chiediSostituzioneScheda(gia,anno,semestre)){toast('Tenuta la scheda di prima, niente salvato.');return;}
      sostituisci=true;
    }
  }
  nuovoControlloPresidio.salvataggio=true;ge('nc-salva').disabled=true;
  try {
    const tabella=manichetta?'schede_manichette':'schede_presidi';
    if(!manichetta&&!sostituisci) {
      const esistenti=await leggiSchedeScadenze(tabella,[p.id]);
      if(schedaStessoSemestre(esistenti,periodo))throw new Error('Nel '+periodoScheda(periodo)+' c’è già una scheda: si tiene quella, non è stata sovrascritta. Aprila dallo storico.');
    }
    const scelta=sei?{p_sposta:sposta,p_sostituisci:sostituisci}:{}; // solo con sql/354
    const {data:id,error}=manichetta
      ?await db.rpc('nuovo_intervento_manichetta',{p_origine:origine.id,p_dati:dati,p_data:data,p_token:nuovoControlloPresidio.token,...scelta})
      :await db.rpc('salva_riporto_presidio',{p_origine:origine.id,p_dati:dati,p_anno:anno,p_mese:mese,...scelta});
    if(error)throw error;
    // Verifica anche il caso di un inserimento concorrente: la RPC conserva la scheda già presente.
    const {data:salvata,error:erroreLettura}=await db.from(tabella).select('dati').eq('id',id).single();
    if(erroreLettura)throw new Error('Salvataggio eseguito, ma verifica non riuscita. Riapri lo storico prima di riprovare.');
    if(!salvata?.dati||Object.entries(dati).some(([campo,valore])=>confrontaDatiControllo(salvata.dati[campo])!==confrontaDatiControllo(valore)))throw new Error('Il periodo contiene già una scheda salvata da un altro operatore. Aprila dallo storico.');
    closeM('m-nuovo-controllo');toast((sostituisci?'Scheda sostituita (quella di prima resta nel registro delle azioni) nel ':'Nuova scheda salvata nel ')+(manichetta?(sei?nomePeriodoPresidi(periodo.ciclo)+' · ':'')+semestre+'° semestre '+anno:periodoScheda(periodo))+'.');
    await loadPresidi();filterP();
  }catch(e){ge('nc-messaggio').textContent=e.message;toast(e.message,'err');}
  finally {nuovoControlloPresidio.salvataggio=false;if(ge('nc-salva'))ge('nc-salva').disabled=false;}
}
// Mostra in quale semestre andrà la scheda (dalla data dell'intervento).
function mostraPeriodoNuovoControllo() {
  const ciclo=seiPeriodiPresidi()?nuovoControlloPresidio.ciclo:v('nc-ciclo');
  const box=ge('nc-periodo'),periodo=periodoDaDataVerifica(ciclo,v('nc-data'));
  if(!box)return;
  box.className='al2 i';
  if(periodo&&controlloFuoriPeriodo(ciclo,v('nc-data'))){
    box.textContent='La data non è in un mese del '+nomePeriodoPresidi(ciclo)+': salvando ti chiedo se tenere il periodo o spostarlo al '+nomePeriodoPresidi(periodoDaData(v('nc-data')))+'.';
    return;
  }
  box.textContent=periodo?'La scheda andrà in: '+(nuovoControlloPresidio.presidio?.tipo==='manichetta'?periodo.semestre+'° semestre '+periodo.anno:periodoScheda(periodo))+'.'
    :'Inserisci la data: la scheda andrà nel semestre dell’intervento (1° = gennaio–giugno, 2° = luglio–dicembre).';
}
// Aggiunge il comando alle schede presenti in Scadenze.
// Chiamata da renderPS (js/24) dopo il disegno.
function aggiungiNuovoControlloScadenze() {
  ge('tc-ps')?.querySelectorAll('button[onclick^="apriSchedaPresidio("]').forEach(btn=>{
    if(btn.parentElement.querySelector('[data-nuovo-controllo]'))return;
    const id=btn.getAttribute('onclick').match(/apriSchedaPresidio\('([^']+)'\)/)?.[1];if(!id)return;
    const nuovo=document.createElement('button');nuovo.className='btn sm p';nuovo.dataset.nuovoControllo=id;
    nuovo.textContent='Esegui nuovo controllo';nuovo.addEventListener('click',()=>eseguiNuovoControllo(id));btn.after(nuovo);
  });
}
// Riutilizza la struttura attuale delle cartelle, con l'ultima scheda di ogni periodo.
let versioneCartelleStoriche=0;
// Chiamata da renderPC (js/09): storico → elenco per periodo → disegnaCartelleEElimina.
async function disegnaCartelleConStorico(data) {
  const versione=++versioneCartelleStoriche;
  const box=ge('pcards');if(!box)return;
  try {
    const [normali,manichette]=await Promise.all([
      leggiSchedeScadenze('schede_presidi',data.filter(p=>p.tipo!=='manichetta').map(p=>p.id)),
      leggiSchedeScadenze('schede_manichette',data.filter(p=>p.tipo==='manichetta').map(p=>p.id))]);
    if(versione!==versioneCartelleStoriche)return;
    const elenco=[];
    // Con sql/354 (decisione di Erika del 18/12) ogni presidio sta nella sezione del SUO
    // periodo di adesso (ciclo_manutenzione, quello della prossima scadenza), non in quella
    // del periodo dell'ultima scheda; una cartella per anno. Senza sql/354 come prima.
    const sei=seiPeriodiPresidi();
    for(const p of data) {
      const schede=[...normali,...manichette].filter(s=>s.impianto_id===p.id);
      const periodi=new Map();
      schede.forEach(s=>{
        const d=s.dati||{},anno=s.anno||d.riferimento_anno,cicloScheda=s.ciclo||d.riferimento_ciclo;
        if(!anno||!cicloScheda)return;
        const ciclo=sei?(cicloAttualePresidio(p.ciclo_manutenzione,cicloScheda)||cicloScheda):cicloScheda;
        // Con sql/354 anche il semestre (Erika, 22/12: cartelle per semestre, dentro i periodi).
        const semestre=!sei?null:s.mese?(Number(s.mese)<=6?1:2):([1,2].includes(Number(d.riferimento_semestre))?Number(d.riferimento_semestre):null);
        const key=JSON.stringify(sei?[anno,semestre,ciclo]:[anno,ciclo]);const prima=periodi.get(key);
        const ordine=x=>String(x.dati?.data_ultimo_controllo||x.data_intervento||'')+'|'+String(x.creato_il||'');
        if(!prima||ordine(s)>ordine(prima.s))periodi.set(key,{s,ciclo,semestre});
      });
      if(!periodi.size){elenco.push(p);continue;}
      for(const {s,ciclo,semestre} of periodi.values())elenco.push({...p,...s.dati,id:p.id,clienti:p.clienti,sede_label:p.sede_label,
        anno_manutenzione:s.anno||s.dati.riferimento_anno,ciclo_manutenzione:ciclo,semestre_manutenzione:semestre,
        ciclo_presidio:p.ciclo_manutenzione}); // periodo di oggi del presidio (js/86)
    }
    disegnaCartelleEElimina(elenco);
  }catch(e){if(versione===versioneCartelleStoriche){disegnaCartelleEElimina(data);toast('Vista storico non aggiornata: '+e.message,'err');}}
}

function confrontaDatiControllo(valore) {
  if(Array.isArray(valore))return '['+valore.map(confrontaDatiControllo).join(',')+']';
  if(valore&&typeof valore==='object')return '{'+Object.keys(valore).sort().map(k=>JSON.stringify(k)+':'+confrontaDatiControllo(valore[k])).join(',')+'}';
  return JSON.stringify(valore);
}
