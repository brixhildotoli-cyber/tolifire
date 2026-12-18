// =====================================================================
// js/21-presidi-import.js — IMPORT DEI PRESIDI DA FILE (CSV)
// Riordino del 18/11 (passo 2): tutto l'import in un file solo, ogni funzione
// scritta una volta. Prima era sparso in js/07 (finestra, lettura, anteprima),
// js/20 (conferma), js/21 (cliente, sede, tipologia) e js/22 (manichette,
// naspi, estintori) con 6 ritocchi a catena. Codice spostato così com'era.
// Flusso: apriImportPresidi → (cliente, sede, tipologia, anno, gruppo) →
// leggiFileImportPresidi → preparaImportPresidi (anteprima) → confermaImportPresidi.
// =====================================================================

// ── Righe, lettura del CSV e anteprima (da js/07) ─────────────────────

let righeImportPresidi = [];

// ── Chi può importare: UN SOLO PUNTO con i ruoli ammessi ──────────────
// 'tecnico' è temporaneo (Erika 17/12): poi solo capo tecnico e sostituto.
// Per toglierlo: levare 'tecnico' da RUOLI_IMPORT_PRESIDI ed eseguire
// sql/349-import-presidi-tecnico-TOGLI-TEMPORANEO.sql. Il tecnico importa
// solo con sql/349 eseguito (RPC import_presidi_tecnico_attivo; senza, 404,
// la pagina Presidi resta in sola lettura come prima) e legge clienti e sedi
// dalle RPC di sql/349 (la riga clienti resta chiusa per lui).
const RUOLI_IMPORT_PRESIDI = ['titolare', 'capo_tecnico', 'tecnico'];
const IMPORT_PRESIDI_TECNICO = { attivo: null };

function puoImportarePresidi() {
  if (!RUOLI_IMPORT_PRESIDI.includes(ROLE)) return false;
  return ROLE !== 'tecnico' || IMPORT_PRESIDI_TECNICO.attivo === true;
}

// Una chiamata per sessione: vero se sql/349 c'è (tecnico temporaneo).
async function verificaImportPresidiTecnico() {
  if (ROLE !== 'tecnico' || !RUOLI_IMPORT_PRESIDI.includes('tecnico')) return false;
  if (IMPORT_PRESIDI_TECNICO.attivo === null) {
    try {
      const { error } = await db.rpc('import_presidi_tecnico_attivo');
      IMPORT_PRESIDI_TECNICO.attivo = !error;
    } catch (e) { IMPORT_PRESIDI_TECNICO.attivo = false; }
  }
  return IMPORT_PRESIDI_TECNICO.attivo;
}

// Clienti e sedi della finestra: per il tecnico dalle RPC di sql/349
// (temporaneo), per gli altri ruoli le letture di sempre.
function leggiClientiImportPresidi() {
  if (ROLE === 'tecnico') return db.rpc('clienti_import_presidi_tecnico');
  return db.from('clienti').select('id,ragione_sociale,piva').is('eliminato_il',null).order('ragione_sociale');
}
function leggiSediImportPresidi(cliente) {
  if (ROLE === 'tecnico') return db.rpc('sedi_import_presidi_tecnico', { p_cliente: cliente });
  return db.from('sedi_cliente').select('id,nome,tipo,via,civico,citta').eq('cliente_id',cliente).order('nome');
}
async function controllaSedeImportPresidi(sedeScelta, clienteScelto) {
  if (ROLE === 'tecnico') {
    const { data, error } = await leggiSediImportPresidi(clienteScelto);
    const sede = (data || []).find(s => s.id === sedeScelta);
    return { data: sede || null, error: error || (sede ? null : { message: 'sede non trovata' }) };
  }
  return db.from('sedi_cliente').select('id,cliente_id').eq('id',sedeScelta).eq('cliente_id',clienteScelto).single();
}

function pulisciImportPresidi(valore) {
  return String(valore || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function pulisciPivaImport(valore) {
  return String(valore || '').replace(/\D/g, '');
}

function leggiCsvImportPresidi(testo) {
  const primaRiga = testo.split(/\r?\n/)[0] || '';
  const separatore = primaRiga.includes(';') ? ';' : ',';

  const righe = [];
  let riga = [];
  let valore = '';
  let traVirgolette = false;

  for (let i = 0; i < testo.length; i++) {
    const carattere = testo[i];
    const successivo = testo[i + 1];

    if (carattere === '"') {
      if (traVirgolette && successivo === '"') {
        valore += '"';
        i++;
      } else {
        traVirgolette = !traVirgolette;
      }

      continue;
    }

    if (!traVirgolette && carattere === separatore) {
      riga.push(valore.trim());
      valore = '';
      continue;
    }

    if (!traVirgolette && (carattere === '\n' || carattere === '\r')) {
      if (carattere === '\r' && successivo === '\n') i++;

      riga.push(valore.trim());

      if (riga.some(function(cella) { return cella !== ''; })) {
        righe.push(riga);
      }

      riga = [];
      valore = '';
      continue;
    }

    valore += carattere;
  }

  riga.push(valore.trim());

  if (riga.some(function(cella) { return cella !== ''; })) {
    righe.push(riga);
  }

  return righe;
}

function dataImportPresidi(valore) {
  const data = String(valore || '').trim();

  if (!data) return '';

  if (/^\d{4}-\d{2}-\d{2}$/.test(data)) {
    return data;
  }

  const match = data.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);

  if (!match) return null;

  return [
    match[3],
    String(match[2]).padStart(2, '0'),
    String(match[1]).padStart(2, '0')
  ].join('-');
}

function tipoImportPresidio(valore) {
  const tipo = pulisciImportPresidi(valore);

  const mappa = {
    estintore: 'estintore',
    estintori: 'estintore',

    porta_rei: 'porta_rei',
    porte_rei: 'porta_rei',
    porta_tagliafuoco: 'porta_rei',
    porte_tagliafuoco: 'porta_rei',

    uscita_emergenza: 'uscita_emergenza',
    uscite_emergenza: 'uscita_emergenza',

    manichetta: 'manichetta',
    manichette: 'manichetta',

    idrante: 'idrante',
    idranti: 'idrante',

    naspo: 'naspo',
    naspi: 'naspo',

    luce_emergenza: 'luce_emergenza',
    luci_emergenza: 'luce_emergenza',

    evacuatore_fumi: 'evacuatore_fumi',
evacuatori_fumo: 'evacuatore_fumi',
evacuatore_di_fumo: 'evacuatore_fumi',
evacuatori_di_fumo: 'evacuatore_fumi',

    pompa_antincendio: 'pompa_antincendio',
    centrale_rivelazione: 'centrale_rivelazione',
    sprinkler: 'sprinkler'
    
  };

  return mappa[tipo] || '';
}

function elencoVociCsv(valore) {
  return String(valore || '')
    .split('|')
    .map(function(voce) {
      return voce.trim();
    })
    .filter(Boolean);
}

function statoDaEsitoCsv(esito) {
  const valore = pulisciImportPresidi(esito || '');

  if (!valore) return 'ok';

  if (['ok', 'anomalia', 'scaduto', 'fuori_servizio'].includes(valore)) {
    return valore;
  }

  if (
    valore.includes('non riallineabile') ||
    valore.includes('fuori servizio')
  ) {
    return 'fuori_servizio';
  }

  if (
    valore.includes('non conforme') ||
    valore.includes('non manutenzionata')
  ) {
    return 'anomalia';
  }

  return 'ok';
}

// Finestra vuota (prima era apriImportPresidi di js/07; la completa apriImportPresidi qui sotto).
function apriImportPresidiFinestra() {
  ricordaPosizionePagina();
  if (!RUOLI_IMPORT_PRESIDI.includes(ROLE)) {
    toast('Solo titolare e capo tecnico possono importare presidi', 'err');
    return;
  }

  righeImportPresidi = [];
  importSediPresidi.testo = '';
  importSediPresidi.nomeFile = '';

  ge('import-presidi-file').value = '';
  ge('import-presidi-conferma').disabled = true;

  ge('import-presidi-riepilogo').textContent =
    'Nessun file selezionato.';

  ge('import-presidi-righe').innerHTML = `
    <tr>
      <td colspan="6">
        <div class="empty">Carica un file per vedere l’anteprima.</div>
      </td>
    </tr>
  `;
  ge('import-presidi-anno').value = new Date().getFullYear();

  openM('m-import-presidi');
}

function renderAnteprimaImportPresidi() {
  const valide = righeImportPresidi.filter(function(riga) {
    return riga.valido;
  });

  const errori = righeImportPresidi.filter(function(riga) {
    return !riga.valido;
  });

  const nuove = valide.filter(function(riga) {
    return riga.azione === 'Crea';
  });

  const aggiornamenti = valide.filter(function(riga) {
    return riga.azione === 'Aggiorna';
  });

  ge('import-presidi-riepilogo').innerHTML = `
    <b>${valide.length}</b> righe pronte:
    ${nuove.length} nuove,
    ${aggiornamenti.length} aggiornamenti,
    ${errori.length} con errore.
  `;

  ge('import-presidi-conferma').disabled = valide.length === 0;

  ge('import-presidi-righe').innerHTML = righeImportPresidi
    .slice(0, 100)
    .map(function(riga) {
      return `
        <tr>
          <td>${riga.numeroRiga}</td>
          <td>${esc(riga.cliente || '—')}</td>
          <td>${esc(riga.tipoNormale || riga.tipo || '—')}</td>
          <td>${esc(riga.matricolaNormale || riga.matricola || '—')}</td>
          <td>${esc(riga.azione || '—')}</td>
          <td style="color:${riga.valido ? 'var(--g)' : 'var(--r)'}">
            ${esc(riga.messaggio)}
          </td>
        </tr>
      `;
    })
    .join('');
}


// ── Cliente, sede e tipologia (da js/21) ──────────────────────────────

const importSediPresidi = {versione:0, testo:'', nomeFile:''};
// Cambiare cliente, sede, tipologia, anno o periodo NON toglie più il file
// (richiesta di Erika del 17/12): l'anteprima si rifà con i dati nuovi.
function invalidaImportPresidiSede() {
  importSediPresidi.versione++;
  righeImportPresidi = [];
  ge('import-presidi-conferma').disabled = true;
  ge('import-presidi-righe').innerHTML = '';
  ge('import-presidi-riepilogo').textContent = 'Seleziona cliente e sede, poi carica il CSV.';
  riprovaImportPresidi();
}

// Rifà l'anteprima del file già caricato quando i dati della finestra sono
// completi; altrimenti dice cosa manca, e il file resta.
async function riprovaImportPresidi() {
  const testo = importSediPresidi.testo;
  if (!testo) return;
  const versione = importSediPresidi.versione;
  const csv = leggiCsvImportPresidi(testo);
  const indiceTipo = (csv[0] || []).findIndex(x => String(x).replace(/^\uFEFF/,'').trim().toLowerCase() === 'tipo');
  const righe = csv.slice(1).filter(r => r.some(x => String(x).trim()));
  const soloManichette = indiceTipo >= 0 && righe.length && righe.every(r => tipoImportPresidio(r[indiceTipo]) === 'manichetta');
  const mancano = [];
  if (!v('import-presidi-cliente')) mancano.push('il cliente');
  if (!v('import-presidi-sede')) mancano.push('la sede');
  if (!soloManichette) {
    if (!v('import-presidi-tipo')) mancano.push('la tipologia');
    if (!v('import-presidi-ciclo')) mancano.push('il periodo');
    const anno = Number(v('import-presidi-anno'));
    if (!Number.isInteger(anno) || anno < 2020 || anno > 2100) mancano.push('un anno valido');
  }
  if (mancano.length) {
    ge('import-presidi-riepilogo').textContent = '📄 File «' + importSediPresidi.nomeFile + '» caricato: scegli ' + mancano.join(', ') + ' e l’anteprima compare da sola.';
    return;
  }
  try {
    await preparaImportPresidi(testo);
  } catch(e) {
    if (versione === importSediPresidi.versione) toast('Errore CSV: '+e.message,'err');
  }
}
async function apriImportPresidi() {
  if (ROLE === 'tecnico') await verificaImportPresidiTecnico();
  if (!puoImportarePresidi()) { toast('Importazione riservata a titolare e capo tecnico.','err'); return; }
  apriImportPresidiFinestra();
  // Menu dei periodi: sei con sql/354, due senza (mappa unica di js/01).
  await verificaPeriodiPresidi();
  riempiSelectPeriodiPresidi(ge('import-presidi-ciclo'));
  if (!ge('import-presidi-destinazione')) {
    ge('import-presidi-file').parentElement.insertAdjacentHTML('beforebegin',`
      <div id="import-presidi-destinazione" class="card">
        <div class="f"><label>Cliente destinatario di tutto il CSV${aiutoQ()}</label>${aiutoTesto('Il cliente a cui vanno <b>tutti</b> i presidi del file. Se il file contiene presidi di più clienti, dividilo prima in più file.')}<select id="import-presidi-cliente"><option value="">Seleziona cliente...</option></select></div>
        <div class="f"><label>Sede destinataria di tutto il CSV${aiutoQ()}</label>${aiutoTesto('La sede del cliente dove si trovano i presidi del file. Scelta la sede, sotto compare l’elenco dei file già caricati per quella sede.')}<select id="import-presidi-sede" disabled><option value="">Seleziona prima il cliente...</option></select></div>
        <div class="f">
  <label>Tipologia del CSV *${aiutoQ()}</label>
  ${aiutoTesto('Che presidi contiene il file. Le righe di un altro tipo vengono segnalate nell’anteprima e non si importano. «Porte REI e/o uscite di emergenza» accetta tutte e due.')}
  <select id="import-presidi-tipo">
    <option value="">Seleziona tipologia...</option>
    <option value="porte">Porte REI e/o uscite di emergenza</option>
    <option value="porta_rei">Solo porte REI</option>
    <option value="uscita_emergenza">Solo uscite di emergenza</option>
    <option value="estintore">Estintori</option>
    <option value="manichetta">Manichette</option>
    <option value="naspo">Naspi</option>
    <option value="evacuatore_fumi">Evacuatori fumo</option>
  </select>
  <div class="hint">
    Il CSV può contenere solo le tipologie compatibili con la scelta.
  </div>
</div>
        <div>Per i file di Pisa: GT Auto SRL → Ospedaletto. I presidi di Livorno rimangono separati.</div>
        <div id="import-presidi-caricamenti" style="margin-top:10px"></div>
      </div>`);
    ge('import-presidi-cliente').addEventListener('change',caricaSediImportPresidi);
    ge('import-presidi-sede').addEventListener('change',invalidaImportPresidiSede);
    ge('import-presidi-sede').addEventListener('change',mostraCaricamentiImportPresidi);
    // Una volta sola (prima il cambio di tipologia si agganciava a ogni apertura).
    ['import-presidi-anno','import-presidi-ciclo','import-presidi-tipo'].forEach(id => ge(id).addEventListener('change',invalidaImportPresidiSede));
  }
  bloccaDestinazioneImportPresidi(null);
  ge('import-presidi-caricamenti').innerHTML = '';
  ge('import-presidi-cliente').innerHTML = '<option value="">Caricamento clienti...</option>';
  ge('import-presidi-cliente').disabled = true;
  ge('import-presidi-sede').innerHTML = '<option value="">Seleziona prima il cliente...</option>';
  ge('import-presidi-sede').disabled = true;
  invalidaImportPresidiSede();
  const versione = importSediPresidi.versione;
  const {data,error} = await leggiClientiImportPresidi();
  if (versione !== importSediPresidi.versione) return;
  if (error) { toast('Errore clienti: '+error.message,'err'); return; }
  ge('import-presidi-cliente').innerHTML = '<option value="">Seleziona cliente...</option>'+(data || []).map(c => `<option value="${esc(c.id)}">${esc(c.ragione_sociale)}${c.piva ? ' · '+esc(c.piva) : ''}</option>`).join('');
  ge('import-presidi-cliente').disabled = false;
}
async function caricaSediImportPresidi() {
  invalidaImportPresidiSede();
  if (ge('import-presidi-caricamenti')) ge('import-presidi-caricamenti').innerHTML = '';
  const versione = importSediPresidi.versione;
  const cliente = v('import-presidi-cliente');
  const select = ge('import-presidi-sede');
  select.disabled = true;
  select.innerHTML = '<option value="">Seleziona sede...</option>';
  if (!cliente) return;
  const {data,error} = await leggiSediImportPresidi(cliente);
  if (versione !== importSediPresidi.versione) return;
  if (error) { toast('Errore sedi: '+error.message,'err'); return; }
  select.innerHTML += (data || []).map(s => `<option value="${esc(s.id)}">${esc([s.nome || s.tipo,[s.via,s.civico].filter(Boolean).join(' '),s.citta].filter(Boolean).join(' · '))}</option>`).join('');
  select.disabled = false;
  if (!data?.length) toast('Il cliente non ha sedi registrate: aggiungile nella sua anagrafica.','err');
}
async function preparaImportPresidiPerSede(testo) {

    const annoManutenzione = Number.parseInt(
    v('import-presidi-anno'),
    10
  );

  const cicloManutenzione = v('import-presidi-ciclo');
  const gruppoTipo = v('import-presidi-tipo');

const tipiAmmessiPerGruppo = {
  porte: ['porta_rei', 'uscita_emergenza'],
  porta_rei: ['porta_rei'],
  uscita_emergenza: ['uscita_emergenza'],
  estintore: ['estintore'],
  manichetta: ['manichetta'],
  naspo: ['naspo'],
  evacuatore_fumi: ['evacuatore_fumi'],
  idrante: ['idrante']
};

const tipiAmmessi = tipiAmmessiPerGruppo[gruppoTipo];

if (!tipiAmmessi) {
  toast('Seleziona la tipologia del CSV prima di caricare il file.', 'err');
  return;
}
  const clienteScelto = v('import-presidi-cliente');
  const sedeScelta = v('import-presidi-sede');
  const versione = importSediPresidi.versione;
  if (!clienteScelto || !sedeScelta) { toast('Seleziona cliente e sede prima del CSV.','err'); return; }
  const {data:sede,error:erroreSede} = await controllaSedeImportPresidi(sedeScelta,clienteScelto);
  if (versione !== importSediPresidi.versione) return;
  if (erroreSede || !sede) { toast('La sede non appartiene al cliente selezionato.','err'); return; }
  const righeCsv = leggiCsvImportPresidi(testo);

  if (righeCsv.length < 2) {
    toast('Il file deve contenere intestazione e almeno una riga', 'err');
    return;
  }

  const intestazioni = righeCsv[0].map(pulisciImportPresidi);

  const obbligatorie = ['cliente', 'tipo', 'matricola'];
  const mancanti = obbligatorie.filter(function(nome) {
    return !intestazioni.includes(nome);
  });

  if (mancanti.length) {
    toast(
      'Colonne mancanti nel CSV: ' + mancanti.join(', '),
      'err'
    );
    return;
  }

  const datiCsv = righeCsv
    .slice(1)
    .map(function(celle, indice) {
      const riga = { numeroRiga: indice + 2 };

      intestazioni.forEach(function(intestazione, posizione) {
        riga[intestazione] = (celle[posizione] || '').trim();
      });

      // Colonne dei CSV dei tecnici (es. CLIENTE;SEDE;NR;TIPO;MATRICOLA;
      // PROSS_RIC;SCAD_COLL;NOTE, 18/12): NR = numero progressivo; gli anni
      // di prossima revisione e di scadenza del collaudo vanno nelle note
      // (sono solo l'anno, non una data).
      if (!riga.numero_progressivo && riga.nr) riga.numero_progressivo = riga.nr;
      const anniCsv = [];
      if (riga.pross_ric) anniCsv.push('Prossima revisione: ' + riga.pross_ric);
      if (riga.scad_coll) anniCsv.push('Scadenza collaudo: ' + riga.scad_coll);
      if (anniCsv.length) riga.note = [riga.note, anniCsv.join(' · ')].filter(Boolean).join(' · ');

      return riga;
    })
    .filter(function(riga) {
      return Object.keys(riga).some(function(chiave) {
        return chiave !== 'numeroRiga' && riga[chiave];
      });
    });

  ge('import-presidi-riepilogo').textContent =
    'Controllo ' + datiCsv.length + ' righe...';

  const { data: clienti, error: erroreClienti } = await leggiClientiImportPresidi();

  if (erroreClienti) {
    toast('Errore caricamento clienti: ' + erroreClienti.message, 'err');
    return;
  }

  const { data: esistenti, error: errorePresidi } = await db
    .from('impianti')
   .select('id,cliente_id,sede_id,tipo,matricola,ubicazione,numero_progressivo,modello')
    .is('eliminato_il', null);

  if (errorePresidi) {
    toast('Errore controllo presidi esistenti: ' + errorePresidi.message, 'err');
    return;
  }

  const presidiPerChiave = {};

  (esistenti || []).forEach(function(presidio) {
    const chiave = [
    presidio.cliente_id,
    presidio.sede_id || '',
    presidio.tipo,
    pulisciImportPresidi(presidio.matricola),
    pulisciImportPresidi(presidio.numero_progressivo),
    pulisciImportPresidi(presidio.ubicazione)
    ].join('|');

    if (!presidiPerChiave[chiave]) {
      presidiPerChiave[chiave] = [];
    }

    presidiPerChiave[chiave].push(presidio);
  });

  const righeViste = new Set();

  if (versione !== importSediPresidi.versione) return;
  righeImportPresidi = datiCsv.map(function(riga) {
    const clienteDaCercare = pulisciImportPresidi(riga.cliente);
    const pivaDaCercare = pulisciPivaImport(riga.piva_cliente);
    let tipo = tipoImportPresidio(riga.tipo);
    // TIPO con il modello del presidio (es. «P6», «CO2 5») e non la
    // categoria: vale la tipologia scelta nel menu, se è una sola, e il
    // valore va nel modello (CSV dei tecnici, 18/12).
    if (!tipo && String(riga.tipo || '').trim() && tipiAmmessi.length === 1) {
      tipo = tipiAmmessi[0];
      if (!riga.modello) riga.modello = String(riga.tipo).trim();
    }
    const matricola = String(riga.matricola || '').trim();
    const ubicazione = String(riga.ubicazione || '').trim();

    const risultato = {
      ...riga,
      tipoNormale: tipo,
      matricolaNormale: matricola,
      valido: false,
      azione: '',
      messaggio: '',
      clienteId: null,
      presidioEsistenteId: null,
      payload: null
    };

    if (!tipo || !matricola) {
      risultato.messaggio =
        'Tipo e matricola sono obbligatori';
      return risultato;
    }

    if (!tipiAmmessi.includes(tipo)) {
  risultato.messaggio =
    'La tipologia della riga non corrisponde al tipo scelto nel menu';
  return risultato;
}

  let clientiCompatibili = (clienti || []).filter(cliente => cliente.id === clienteScelto);

if (pivaDaCercare) {
  clientiCompatibili = clientiCompatibili.filter(function(cliente) {
    return pulisciPivaImport(cliente.piva) === pivaDaCercare;
  });
}

    if (clientiCompatibili.length === 0) {
      risultato.messaggio = 'Cliente non trovato';
      return risultato;
    }

    if (clientiCompatibili.length > 1) {
      risultato.messaggio =
        'Cliente ambiguo: aggiungi piva_cliente nel CSV';
      return risultato;
    }

    const cliente = clientiCompatibili[0];

    const chiaveImport = [
      cliente.id,
      sedeScelta,
      tipo,
      pulisciImportPresidi(matricola),
      pulisciImportPresidi(riga.numero_progressivo),
      pulisciImportPresidi(ubicazione)
    ].join('|');

       if (righeViste.has(chiaveImport)) {
      risultato.messaggio =
        'Duplicato nel file: stessa sede, matricola, numero progressivo, tipologia e ubicazione';
      return risultato;
    }

    righeViste.add(chiaveImport);

    const trovati = presidiPerChiave[chiaveImport] || [];
    const progressivo = pulisciImportPresidi(riga.numero_progressivo);

    const stessaIdentitaBase = (esistenti || []).filter(p =>
      p.cliente_id === cliente.id &&
      p.sede_id === sedeScelta &&
      p.tipo === tipo &&
      pulisciImportPresidi(p.matricola) === pulisciImportPresidi(matricola) &&
      pulisciImportPresidi(p.ubicazione) === pulisciImportPresidi(ubicazione)
    );

    if (
      !trovati.length &&
      stessaIdentitaBase.some(p =>
        !progressivo || !pulisciImportPresidi(p.numero_progressivo)
      )
    ) {
      risultato.messaggio =
        'Numero progressivo mancante nel CSV o in un presidio già presente: verifica prima l’abbinamento per evitare cloni';
      return risultato;
    }

    const senzaSede = (esistenti || []).filter(p =>
      !p.sede_id &&
      p.cliente_id === cliente.id &&
      p.tipo === tipo &&
      pulisciImportPresidi(p.matricola) === pulisciImportPresidi(matricola) &&
      pulisciImportPresidi(p.numero_progressivo) === progressivo &&
      pulisciImportPresidi(p.ubicazione) === pulisciImportPresidi(ubicazione)
    );

    if (!trovati.length && senzaSede.length) {
      risultato.messaggio =
        'Presidio già presente senza sede: assegna prima la sede corretta dalla sua anagrafica, poi ricarica il CSV';
      return risultato;
    }


    if (trovati.length > 1) {
      risultato.messaggio =
        'Esistono già più presidi uguali: non aggiorno automaticamente';
      return risultato;
    }

    const stato = statoDaEsitoCsv(
  riga.stato || riga.esito_verifica
);

const esitoVerifica = String(
  riga.esito_verifica || ''
).trim() || null;

const vociSi = elencoVociCsv(riga.voci_x_si);
const vociNo = elencoVociCsv(riga.voci_x_no);
const vociVuote = [
  ...elencoVociCsv(riga.voci_senza_x),
  ...elencoVociCsv(riga.voci_da_verificare),
  ...elencoVociCsv(riga.voci_x_vuote)
];

const paginaPdf = Number.parseInt(riga.pagina_pdf, 10);
    const statiValidi = ['ok', 'anomalia', 'scaduto', 'fuori_servizio'];

    if (!statiValidi.includes(stato)) {
      risultato.messaggio = 'Stato non valido';
      return risultato;
    }

    const ultimaVerifica = dataImportPresidi(
  riga.ultima_verifica || riga.data_verifica
);
    const prossimaVerifica = dataImportPresidi(riga.prossima_verifica);
    const scadenzaCollaudo = dataImportPresidi(riga.scadenza_collaudo);

    if (
      ultimaVerifica === null ||
      prossimaVerifica === null ||
      scadenzaCollaudo === null
    ) {
      risultato.messaggio =
        'Data non valida: usa gg/mm/aaaa oppure aaaa-mm-gg';
      return risultato;
    }

    const periodicita = Number.parseInt(riga.periodicita_mesi, 10);

    const payloadBase = {
      cliente_id: cliente.id,
      sede_id: sedeScelta,
      tipo: tipo,
      matricola: matricola,
      numero_progressivo: String(riga.numero_progressivo || '').trim() || null,
      anno_manutenzione: annoManutenzione,
      ciclo_manutenzione: cicloManutenzione,
      marca: riga.marca || null,
      modello: riga.modello || null,
      ubicazione: riga.ubicazione || null,
      piano: riga.piano || null,
      locale: riga.locale || null,
      data_ultimo_controllo: ultimaVerifica || null,
      data_prossimo_controllo: prossimaVerifica || null,
      data_scadenza_collaudo: scadenzaCollaudo || null,
      stato: stato,
      periodicita_mesi: Number.isFinite(periodicita) ? periodicita : 6,
      esito_verifica: esitoVerifica,
      voci_x_si: vociSi,
      voci_x_no: vociNo,
      voci_x_vuote: vociVuote,
      fonte_pdf: riga.fonte_pdf || null,
      pagina_pdf: Number.isInteger(paginaPdf) ? paginaPdf : null,
      note: riga.note || null
    };

    risultato.clienteId = cliente.id;
    risultato.payload = payloadBase;
    risultato.valido = true;

    if (trovati.length === 1) {
      risultato.azione = 'Aggiorna';
      risultato.presidioEsistenteId = trovati[0].id;
      risultato.messaggio = 'Presidio già presente';
    } else {
      risultato.azione = 'Crea';
      risultato.messaggio = 'Nuovo presidio';
    }

    return risultato;
  });

  righeImportPresidi.forEach(r => {
    if (!r.valido) return;
    r.azione = 'Scheda semestre';
    r.messaggio = r.presidioEsistenteId ? 'Presidio della sede già presente: aggiungo lo storico senza sovrascriverlo' : 'Nuovo presidio nella sede selezionata e relativa scheda';
  });
  renderAnteprimaImportPresidi();
}


// ── Conferma normale (da js/20) ───────────────────────────────────────

// Sostituisce la conferma CSV: gli impianti esistenti NON vengono aggiornati.
async function confermaImportPresidiNormale() {
  if (!puoImportarePresidi()) { toast('Importazione riservata a titolare e capo tecnico.','err'); return; }
  const valide = righeImportPresidi.filter(r => r.valido);
  if (!valide.length) { toast('Nessuna riga valida.','err'); return; }
  const ciclo = valide[0].payload.ciclo_manutenzione;
  if (!periodoValidoPresidi(ciclo)) { toast('Periodo non valido.','err'); return; }
  const mesi = mesiPeriodo(ciclo); // mappa unica di js/01 (sei periodi con sql/354)
  const suggerito = '1';
  const risposta = prompt(`${nomeCicloScheda(ciclo)}. Semestre di riferimento delle schede: 1 oppure 2. La data della verifica resta quella del CSV.`,suggerito);
  if (risposta === null) return;
  const semestre = Number(risposta);
  if (![1,2].includes(semestre)) { toast('Scegli semestre 1 oppure 2.','err'); return; }
  const mese = mesi[semestre - 1];
  const clienteDest = ge('import-presidi-cliente')?.selectedOptions?.[0]?.textContent || '';
  const sedeDest = ge('import-presidi-sede')?.selectedOptions?.[0]?.textContent || '';
  if (!confirm(`${clienteDest}${sedeDest ? ' → '+sedeDest : ''}\nImportare ${valide.length} schede nel ${semestre}° semestre, ${nomeCicloScheda(ciclo).toLowerCase()}? I periodi già presenti verranno saltati, senza sovrascriverli.`)) return;
  const bottone = ge('import-presidi-conferma');
  if (bottone.disabled) return;
  bottone.disabled = true;
  let inserite = 0, saltate = 0;
  const errori = [];
  const creati = new Map();
  let importId = null;
  try {
    const anno = Number(valide[0].payload.anno_manutenzione);
    const tutteGiaPresenti = await righeGiaPresentiImportPresidi(valide, async ids => {
      const { data, error } = await db.from('schede_presidi').select('impianto_id').in('impianto_id', ids).eq('anno', anno).eq('mese', mese);
      if (error) throw error;
      const presenti = new Set((data || []).map(x => x.impianto_id));
      return ids.every(id => presenti.has(id));
    });
    if (!tutteGiaPresenti) importId = await creaCaricamentoImportPresidi('schede_presidi', anno, ciclo, semestre, valide.length);
  } catch (e) { bottone.disabled = false; toast('Errore nel registrare il caricamento: '+e.message,'err'); return; }
  try {
    for (const r of valide) {
      try {
        let id = r.presidioEsistenteId;
                const chiave = JSON.stringify([
          r.payload.cliente_id,
          r.payload.sede_id || '',
          r.payload.tipo,
          pulisciImportPresidi(r.payload.matricola),
          pulisciImportPresidi(r.payload.numero_progressivo),
          pulisciImportPresidi(r.payload.ubicazione)
        ]);
        if (!id) id = creati.get(chiave);
        if (!id) {
          const {data,error} = await db.from('impianti').insert(importId ? {...r.payload, import_id:importId} : r.payload).select('id').single();
          if (error) throw error;
          id = data.id; creati.set(chiave,id);
          // Consente di riprovare questa anteprima senza ricreare il presidio.
          r.presidioEsistenteId = id;
        }
        const {error} = await db.from('schede_presidi').insert({
          impianto_id:id, anno:Number(r.payload.anno_manutenzione), mese,
          ciclo:r.payload.ciclo_manutenzione, dati:r.payload,
          ...(importId ? {import_id:importId} : {})
        });
        if (error?.code === '23505') { saltate++; continue; }
        if (error) throw error;
        inserite++;
      } catch (e) { errori.push(`Riga ${r.numeroRiga}: ${e.message}`); }
    }
    ge('import-presidi-riepilogo').textContent = `Schede inserite: ${inserite}. Periodi già presenti: ${saltate}. ${errori.join(' · ')}`;
    toast(errori.length ? 'Importazione con errori: leggi il riepilogo.' : 'Importazione completata.',errori.length ? 'err' : 'ok');
    mostraCaricamentiImportPresidi();
    await loadPresidi();
  } finally { bottone.disabled = false; }
}

// ── Manichette, naspi, estintori (da js/22) ───────────────────────────

// Anteprima dell'import: aggiustamenti per tipo dopo preparaImportPresidiPerSede.
// L'anno e i campi non compilati del CSV vengono conservati anche nello snapshot storico.
function sistemaManichetteImportPresidi() {
  righeImportPresidi.forEach(r => {
    if (!r.valido || r.payload?.tipo !== 'manichetta') return;
    try {
      r.payload.periodicita_mesi = null;
      r.payload.data_prossimo_controllo = null;
      delete r.payload.anno_manutenzione;delete r.payload.ciclo_manutenzione;
      r.payload.anno_scadenza = annoScadenzaManichetta(r.anno_scadenza);
      // Conserva lo stato descrittivo del documento nel campo testuale.
const statoDocumento = String(r.stato_documento || '').trim();

if (statoDocumento) {
  r.payload.esito_verifica = statoDocumento;
}
      if (r.payload.anno_scadenza && r.payload.data_scadenza_collaudo &&
          r.payload.anno_scadenza !== Number(r.payload.data_scadenza_collaudo.slice(0,4))) {
        throw new Error('Anno di scadenza e data collaudo non coincidono.');
      }
      if (!String(r.stato || '').trim() && !String(r.esito_verifica || '').trim()) r.payload.stato = null;
    } catch(e) { r.valido=false;r.messaggio=e.message; }
  });
}

// Lettura del file: il testo resta in memoria (anche se poi si cambiano
// cliente o sede); le sole manichette non chiedono il semestre.
async function leggiFileImportPresidi(input) {
  const file = input.files?.[0];
  if (!file) return;
  try {
    importSediPresidi.testo = await file.text();
    importSediPresidi.nomeFile = file.name;
  } catch(e) { toast('Errore lettura CSV: '+e.message,'err'); return; }
  importSediPresidi.versione++;
  righeImportPresidi = [];
  ge('import-presidi-conferma').disabled = true;
  ge('import-presidi-righe').innerHTML = '';
  await riprovaImportPresidi();
}

// Conferma delle manichette (schede_manichette, semestre di riferimento chiesto).
async function confermaManichetteImportPresidi() {
  const righe = righeImportPresidi.filter(r => r.valido);
  if (!righe.length) {toast('Nessuna riga valida.','err');return;}
  if (!righe.some(r => r.payload.tipo === 'manichetta')) return confermaImportPresidiNormale();
  if (!righe.every(r => r.payload.tipo === 'manichetta')) {toast('Importa le manichette in un CSV separato dagli altri presidi.','err');return;}
  if (!puoImportarePresidi()) {toast('Importazione riservata a capo tecnico e titolare.','err');return;}
  const cliente = ge('import-presidi-cliente')?.selectedOptions?.[0]?.textContent || '';
  const sede = ge('import-presidi-sede')?.selectedOptions?.[0]?.textContent || '';
  const riferimento = chiediRiferimentoManichette();
  if (!riferimento) return;
 righe.forEach(function(r) {
  r.datiSchedaManichetta = {
    ...r.payload,
    ...riferimento
  };
});
  if (!confirm(`Importare ${righe.length} manichette in ${cliente} → ${sede}? Le scadenze restano individuali. Le schede verranno registrate nel semestre scelto.`)) return;
  const bottone = ge('import-presidi-conferma');
  if (bottone.disabled) return;
  bottone.disabled=true;
  let inserite=0,saltate=0;const errori=[];
  let importId=null;
  try {
    const tutteGiaPresenti=await righeGiaPresentiImportPresidi(righe,async ids=>{
      const {data,error}=await db.from('schede_manichette').select('impianto_id,chiave_import').in('impianto_id',ids);
      if (error) throw error;
      const chiavi=new Set((data||[]).map(x=>x.impianto_id+'|'+x.chiave_import));
      return righe.every(r=>chiavi.has(r.presidioEsistenteId+'|csv:'+JSON.stringify(r.datiSchedaManichetta)));
    });
    if (!tutteGiaPresenti) importId=await creaCaricamentoImportPresidi('schede_manichette',riferimento.riferimento_anno,riferimento.riferimento_ciclo,riferimento.riferimento_semestre,righe.length);
  } catch(e) {bottone.disabled=false;toast('Errore nel registrare il caricamento: '+e.message,'err');return;}
  try {
    for (const r of righe) {
      try {
        let id=r.presidioEsistenteId;
        if (!id) {
          const {data,error}=await db.from('impianti').insert(importId ? {...r.payload,import_id:importId} : r.payload).select('id').single();
          if (error) throw error;
          id=data.id;r.presidioEsistenteId=id;
        }
        const {error}=await db.from('schede_manichette').insert({
        impianto_id: id,
data_intervento: r.datiSchedaManichetta.data_ultimo_controllo || null,
chiave_import: 'csv:' + JSON.stringify(r.datiSchedaManichetta),
dati: r.datiSchedaManichetta,
...(importId ? {import_id: importId} : {})
        });
        if (error?.code==='23505') {saltate++;continue;}
        if (error) throw error;
        inserite++;
      } catch(e) {errori.push(`Riga ${r.numeroRiga}: ${e.message}`);}
    }
    ge('import-presidi-riepilogo').textContent=`Schede inserite: ${inserite}; già presenti: ${saltate}. ${errori.join(' · ')}`;
    toast(errori.length ? 'Importazione con errori: leggi il riepilogo.' : 'Manichette importate nel semestre scelto.',errori.length ? 'err':'ok');
    mostraCaricamentiImportPresidi();
    await loadPresidi();
  } finally {bottone.disabled=false;}
}
// Naspi: anno di scadenza; senza manutenzione nel periodo "Non assegnato".
function sistemaNaspiImportPresidi() {
  righeImportPresidi.forEach(function(riga) {
    if (!riga.valido || riga.payload?.tipo !== 'naspo') return;

    const annoTesto = String(riga.anno_scadenza || '').trim();

    if (annoTesto && !/^\d{4}$/.test(annoTesto)) {
      riga.valido = false;
      riga.messaggio = 'Anno scadenza naspo non valido';
      return;
    }

    riga.payload.anno_scadenza = annoTesto
      ? Number(annoTesto)
      : null;

    const senzaControllo =
      !riga.payload.data_ultimo_controllo &&
      !String(riga.stato || '').trim() &&
      !String(riga.esito_verifica || '').trim();

    if (senzaControllo) {
      riga.payload.anno_manutenzione = null;
      riga.payload.ciclo_manutenzione = 'non_assegnato';
      riga.payload.periodicita_mesi = null;
      riga.payload.data_prossimo_controllo = null;
      riga.payload.stato = null;
      riga.azione = 'Naspo non assegnato';
      riga.messaggio =
        'Nessuna manutenzione indicata: inserito nel periodo Non assegnato';
    }
  });
}

// Conferma dei soli naspi "Non assegnato": solo anagrafica, nessuna scheda.
async function confermaNaspiNonAssegnatiImportPresidi() {
  const valide = righeImportPresidi.filter(function(riga) {
    return riga.valido;
  });

  const soloNaspiNonAssegnati =
    valide.length > 0 &&
    valide.every(function(riga) {
      return (
        riga.payload?.tipo === 'naspo' &&
        riga.payload?.ciclo_manutenzione === 'non_assegnato'
      );
    });

  if (!soloNaspiNonAssegnati) {
    return confermaManichetteImportPresidi();
  }

  if (!puoImportarePresidi()) {
    toast('Importazione riservata a titolare e capo tecnico.', 'err');
    return;
  }

  if (!confirm(
    `Importare ${valide.length} naspi nel periodo Non assegnato?`
  )) {
    return;
  }

  const bottone = ge('import-presidi-conferma');
  bottone.disabled = true;

  let creati = 0;
  let giaPresenti = 0;
  const errori = [];

  for (const riga of valide) {
    try {
      if (riga.presidioEsistenteId) {
        giaPresenti++;
        continue;
      }

      const { error } = await db
        .from('impianti')
        .insert(riga.payload);

      if (error) throw error;

      creati++;
    } catch (errore) {
      errori.push(`Riga ${riga.numeroRiga}: ${errore.message}`);
    }
  }

  bottone.disabled = false;

  ge('import-presidi-riepilogo').textContent =
    `Naspi inseriti: ${creati}. ` +
    `Già presenti: ${giaPresenti}. ` +
    errori.join(' · ');

  if (!errori.length) {
    closeM('m-import-presidi');
    toast('Naspi importati nel periodo Non assegnato.', 'ok');
  } else {
    toast('Importazione completata con alcuni errori.', 'err');
  }

  await loadPresidi();

}
// ── Estintori: import nelle normali schede semestrali ──

function annoDaCsvEstintore(valore, etichetta) {
  const testo = String(valore || '').trim();

  if (!testo) return null;

  if (!/^\d{4}$/.test(testo)) {
    throw new Error(etichetta + ' non valido: usa un anno di quattro cifre');
  }

  return Number(testo);
}

// Estintori in sola anagrafica (anni di revisione/collaudo, mese): scheda semestre senza controllo.
function sistemaEstintoriImportPresidi() {
  righeImportPresidi.forEach(function(riga) {
    const eAnagraficaEstintore =
      riga.valido &&
      riga.payload?.tipo === 'estintore' &&
      (
        String(riga.anno_pross_ric || '').trim() ||
        String(riga.anno_scadenza_collaudo || '').trim() ||
        String(riga.manutenzione_mese || '').trim()
      ) &&
      !String(riga.data_verifica || riga.ultima_verifica || '').trim();

    if (!eAnagraficaEstintore) return;

    try {
      const annoRevisione = annoDaCsvEstintore(
        riga.anno_pross_ric,
        'Anno prossima revisione'
      );

      const annoCollaudo = annoDaCsvEstintore(
        riga.anno_scadenza_collaudo,
        'Anno scadenza collaudo'
      );

      const note = [
        riga.note || '',
        annoRevisione ? 'Prossima revisione: ' + annoRevisione : '',
        annoCollaudo ? 'Scadenza collaudo: ' + annoCollaudo : '',
        riga.targa ? 'Targa: ' + riga.targa : '',
        riga.manutenzione_mese
          ? 'Mese manutenzione indicato: ' + riga.manutenzione_mese
          : '',
        riga.origine_cliente
          ? 'Origine: ' + riga.origine_cliente
          : ''
      ].filter(Boolean).join(' · ');

      // Mantiene anno e gruppo semestrale scelti nell’import.
      riga.payload.anno_scadenza = annoCollaudo;
      riga.payload.data_scadenza_collaudo = null;
      riga.payload.data_ultimo_controllo = null;
      riga.payload.data_prossimo_controllo = null;
      riga.payload.periodicita_mesi = null;
      riga.payload.stato = null;
      riga.payload.esito_verifica = null;
      riga.payload.note = note || null;

      riga.azione = 'Scheda semestre';
      riga.messaggio =
        'Anagrafica estintore: nessun controllo registrato';
    } catch (errore) {
      riga.valido = false;
      riga.messaggio = errore.message;
    }
  });
}

// ── Le due funzioni chiamate dalla finestra (index.html) ─────────────
// Anteprima: righe del file controllate per la sede scelta, poi gli
// aggiustamenti per tipo, poi un solo ridisegno.
async function preparaImportPresidi(testo) {
  await preparaImportPresidiPerSede(testo);
  sistemaManichetteImportPresidi();
  sistemaNaspiImportPresidi();
  sistemaEstintoriImportPresidi();
  renderAnteprimaImportPresidi();
}

// Conferma: prima i naspi senza periodo, poi le manichette, altrimenti
// confermaImportPresidiNormale (schede semestrali, impianti esistenti non
// aggiornati).
async function confermaImportPresidi() {
  if (importSediPresidi.sostituisci) return confermaSostituzioneImportPresidi();
  return confermaNaspiNonAssegnatiImportPresidi();
}

// ── Caricamenti CSV della sede (sql/349) ──────────────────────────────
// Ogni import registra un «caricamento» (import_presidi) e le sue schede
// hanno import_id: dalla finestra si può cambiare anno/periodo di tutte le
// schede di un caricamento o sostituirle con un file nuovo (RPC in una sola
// transazione; le schede tolte restano nel registro delle azioni, i presidi
// non si cancellano mai). Titolare e capo tecnico; il tecnico è temporaneo
// (Erika 17/12): poi solo capo tecnico e sostituto. Senza sql/349 la tabella
// non c'è: l'import funziona come prima e l'elenco non compare.
const CARICAMENTI_PRESIDI = { disponibile: null, elenco: [] };

// Una sola domanda per sessione: i caricamenti ci sono (sql/349)? Senza il
// file un solo 404 e poi nessuna chiamata in più.
async function verificaCaricamentiPresidi() {
  if (CARICAMENTI_PRESIDI.disponibile === null) {
    try {
      const { error } = await db.rpc('import_presidi_caricamenti_attivo');
      CARICAMENTI_PRESIDI.disponibile = !error;
    } catch (e) { CARICAMENTI_PRESIDI.disponibile = false; }
  }
  return CARICAMENTI_PRESIDI.disponibile;
}

// Vero se tutte le righe hanno già la loro scheda nel periodo (allora non si
// crea un caricamento vuoto). In dubbio (errore di lettura) falso.
async function righeGiaPresentiImportPresidi(righe, controllo) {
  if (!righe.length || righe.some(r => !r.presidioEsistenteId)) return false;
  try { return await controllo([...new Set(righe.map(r => r.presidioEsistenteId))]); }
  catch (e) { return false; }
}

function caricamentiPresidiMancanti(error) {
  return !!error && (['PGRST202','PGRST205','42P01','42883'].includes(error.code) || error.status === 404);
}

// Registra il caricamento prima delle schede; null se sql/349 non c'è.
async function creaCaricamentoImportPresidi(tabella, anno, ciclo, semestre, righe) {
  if (!(await verificaCaricamentiPresidi())) return null;
  const tipologia = v('import-presidi-tipo') || (tabella === 'schede_manichette' ? 'manichetta' : 'presidi');
  const { data, error } = await db.from('import_presidi').insert({
    cliente_id: v('import-presidi-cliente'), sede_id: v('import-presidi-sede'),
    tipologia, tabella, anno, ciclo, semestre,
    nome_file: importSediPresidi.nomeFile || null, righe
  }).select('id').single();
  if (caricamentiPresidiMancanti(error)) { CARICAMENTI_PRESIDI.disponibile = false; return null; }
  if (error) throw error;
  CARICAMENTI_PRESIDI.disponibile = true;
  return data.id;
}

function periodoCaricamentoPresidi(c) {
  return `${nomeCicloScheda(c.ciclo)} · ${c.semestre}° semestre ${c.anno}`;
}

async function mostraCaricamentiImportPresidi() {
  const box = ge('import-presidi-caricamenti');
  if (!box) return;
  const sede = v('import-presidi-sede');
  box.innerHTML = '';
  CARICAMENTI_PRESIDI.elenco = [];
  if (!sede || !(await verificaCaricamentiPresidi())) return;
  const { data, error } = await db.rpc('caricamenti_import_presidi', { p_sede: sede });
  if (sede !== v('import-presidi-sede')) return;
  if (caricamentiPresidiMancanti(error)) { CARICAMENTI_PRESIDI.disponibile = false; return; }
  if (error) { box.innerHTML = `<div class="hint">Caricamenti CSV non letti: ${esc(error.message)}</div>`; return; }
  CARICAMENTI_PRESIDI.disponibile = true;
  CARICAMENTI_PRESIDI.elenco = data || [];
  if (!CARICAMENTI_PRESIDI.elenco.length) {
    box.innerHTML = '<b>Caricamenti CSV della sede</b><div class="hint">Nessun caricamento registrato per questa sede (quelli fatti prima di oggi non sono nell’elenco).</div>';
    return;
  }
  const righe = CARICAMENTI_PRESIDI.elenco.map(c => `
    <div class="card" data-caricamento="${esc(c.id)}" data-aiuto style="margin:6px 0;padding:8px">
      <div><b>${esc(c.nome_file || 'File senza nome')}</b> · ${esc(c.tipologia)} · ${esc(periodoCaricamentoPresidi(c))}</div>
      <div class="hint">${Number(c.schede) || 0} schede${Number(c.usate) ? ` (${Number(c.usate)} già usate dopo)` : ''} · caricato il ${esc(fd(String(c.creato_il || '').slice(0,10)))}${c.creato_da_nome ? ' da '+esc(c.creato_da_nome) : ''}${Number(c.sostituzioni) ? ` · sostituito ${Number(c.sostituzioni)} volte` : ''}</div>
      <div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap">
        <button type="button" class="btn sm" onclick="apriCambioPeriodoCaricamento('${esc(c.id)}')">📅 Cambia anno/periodo</button>
        <button type="button" class="btn sm" onclick="avviaSostituzioneCaricamento('${esc(c.id)}')">🔁 Sostituisci con un nuovo file</button>${aiutoQ()}
      </div>
      ${aiutoTesto('<b>📅 Cambia anno/periodo</b>: sposta tutte le schede di questo file in un altro anno, periodo o semestre, se all’import avevi scelto quello sbagliato. I presidi restano dove sono.<br><b>🔁 Sostituisci con un nuovo file</b>: se il file aveva errori, carichi quello giusto; le schede di questo caricamento vengono tolte e si mettono quelle nuove. Prima di salvare vedi quante schede si tolgono e quante si mettono. I presidi non si cancellano mai.')}
      <div id="car-periodo-${esc(c.id)}"></div>
    </div>`);
  box.innerHTML = '<b>Caricamenti CSV della sede</b>' + listaCorta(righe, 5);
}

function apriCambioPeriodoCaricamento(id) {
  const c = CARICAMENTI_PRESIDI.elenco.find(x => x.id === id);
  const box = ge('car-periodo-' + id);
  if (!c || !box) return;
  if (box.innerHTML) { box.innerHTML = ''; return; }
  box.innerHTML = `
    <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:end;margin-top:6px">
      <div class="f"><label>Anno${aiutoQ()}</label>${aiutoTesto('L’anno giusto delle schede di questo caricamento.')}<input type="number" id="car-anno-${esc(id)}" value="${Number(c.anno)}" style="width:90px"></div>
      <div class="f"><label>Periodo${aiutoQ()}</label>${aiutoTesto('I due mesi, a sei mesi di distanza, della manutenzione semestrale della sede (per esempio gennaio e luglio).')}<select id="car-ciclo-${esc(id)}">${opzioniPeriodiPresidi(c.ciclo)}</select></div>
      <div class="f"><label>Semestre${aiutoQ()}</label>${aiutoTesto('1° semestre = gennaio–giugno, 2° semestre = luglio–dicembre.')}<select id="car-semestre-${esc(id)}">
        <option value="1"${Number(c.semestre) === 1 ? ' selected' : ''}>1° semestre</option>
        <option value="2"${Number(c.semestre) === 2 ? ' selected' : ''}>2° semestre</option>
      </select></div>
      <button type="button" class="btn sm" onclick="salvaPeriodoCaricamento('${esc(id)}')">Salva</button>
    </div>`;
}

async function salvaPeriodoCaricamento(id) {
  const c = CARICAMENTI_PRESIDI.elenco.find(x => x.id === id);
  if (!c) return;
  const anno = Number(v('car-anno-' + id));
  const ciclo = v('car-ciclo-' + id);
  const semestre = Number(v('car-semestre-' + id));
  const minimo = c.tabella === 'schede_manichette' ? 1900 : 2020;
  const massimo = c.tabella === 'schede_manichette' ? 2200 : 2100;
  if (!Number.isInteger(anno) || anno < minimo || anno > massimo) { toast(`Anno non valido (${minimo}-${massimo}).`,'err'); return; }
  const nuovo = { anno, ciclo, semestre };
  if (anno === Number(c.anno) && ciclo === c.ciclo && semestre === Number(c.semestre)) { toast('Il periodo è già questo.','err'); return; }
  const usate = Number(c.usate) ? `\n\nAttenzione: ${Number(c.usate)} di queste schede sono già state usate dopo il caricamento (modificate o legate a un intervento): si spostano anche quelle.` : '';
  const presidi = c.tabella === 'schede_manichette'
    ? '\nLa data del controllo di ogni manichetta resta quella del file: cambia solo il periodo di riferimento.'
    : '\nCambiano anche anno e periodo dei presidi creati da questo caricamento; i presidi che c\'erano già restano come sono.';
  if (!confirm(`Spostare le ${Number(c.schede) || 0} schede del caricamento «${c.nome_file || 'file'}»\nda: ${periodoCaricamentoPresidi(c)}\na: ${periodoCaricamentoPresidi(nuovo)}?${presidi}${usate}`)) return;
  const { data, error } = await db.rpc('cambia_periodo_import_presidi', { p_import: id, p_anno: anno, p_ciclo: ciclo, p_semestre: semestre });
  if (error) { toast(error.message,'err'); return; }
  toast(`Periodo cambiato: ${Number(data) || 0} schede spostate.`,'ok');
  await mostraCaricamentiImportPresidi();
  await loadPresidi();
}

// Modalità «sostituisci»: cliente, sede, tipologia e periodo restano quelli
// del caricamento; si carica il file nuovo e si vede l'anteprima.
function bloccaDestinazioneImportPresidi(c) {
  importSediPresidi.sostituisci = c ? c.id : null;
  ['import-presidi-tipo','import-presidi-anno','import-presidi-ciclo'].forEach(idCampo => { if (ge(idCampo)) ge(idCampo).disabled = !!c; });
  if (ge('import-presidi-sede') && c) ge('import-presidi-sede').disabled = true;
  if (ge('import-presidi-cliente') && c) ge('import-presidi-cliente').disabled = true;
  if (!c) {
    if (ge('import-presidi-cliente') && ge('import-presidi-cliente').options.length > 1) ge('import-presidi-cliente').disabled = false;
    if (ge('import-presidi-sede') && ge('import-presidi-sede').options.length > 1) ge('import-presidi-sede').disabled = false;
  }
}

function avviaSostituzioneCaricamento(id) {
  const c = CARICAMENTI_PRESIDI.elenco.find(x => x.id === id);
  if (!c) return;
  if (ge('import-presidi-tipo') && [...ge('import-presidi-tipo').options].some(o => o.value === c.tipologia)) ge('import-presidi-tipo').value = c.tipologia;
  if (c.tabella !== 'schede_manichette') {
    ge('import-presidi-anno').value = c.anno;
    ge('import-presidi-ciclo').value = c.ciclo;
  }
  bloccaDestinazioneImportPresidi(c);
  importSediPresidi.versione++;
  importSediPresidi.testo = '';
  importSediPresidi.nomeFile = '';
  righeImportPresidi = [];
  ge('import-presidi-file').value = '';
  ge('import-presidi-conferma').disabled = true;
  ge('import-presidi-righe').innerHTML = '';
  ge('import-presidi-riepilogo').innerHTML = `🔁 Sostituzione del caricamento «${esc(c.nome_file || 'file')}» (${Number(c.schede) || 0} schede, ${esc(periodoCaricamentoPresidi(c))}): carica il file nuovo, vedrai l’anteprima e poi una conferma. <button type="button" class="btn sm" onclick="annullaSostituzioneCaricamento()">Annulla</button>`;
}

function annullaSostituzioneCaricamento() {
  bloccaDestinazioneImportPresidi(null);
  invalidaImportPresidiSede();
}

async function confermaSostituzioneImportPresidi() {
  if (!puoImportarePresidi()) { toast('Importazione riservata a titolare e capo tecnico.','err'); return; }
  const id = importSediPresidi.sostituisci;
  const c = CARICAMENTI_PRESIDI.elenco.find(x => x.id === id);
  if (!c) { toast('Caricamento non trovato: riapri la finestra.','err'); return; }
  const manichette = c.tabella === 'schede_manichette';
  const tutte = righeImportPresidi.filter(r => r.valido);
  const senzaPeriodo = tutte.filter(r => !manichette && r.payload?.ciclo_manutenzione === 'non_assegnato').length;
  const valide = tutte.filter(r => manichette || r.payload?.ciclo_manutenzione !== 'non_assegnato');
  if (!valide.length) { toast('Nessuna riga valida nel file nuovo.','err'); return; }
  if (valide.some(r => (r.payload?.tipo === 'manichetta') !== manichette)) {
    toast(manichette ? 'Il caricamento è di manichette: il file nuovo deve avere solo manichette.' : 'Il caricamento non è di manichette: togli le manichette dal file nuovo.','err');
    return;
  }
  const riferimento = { riferimento_anno: Number(c.anno), riferimento_ciclo: c.ciclo, riferimento_semestre: Number(c.semestre) };
  const righe = valide.map(r => {
    const dati = manichette ? { ...r.payload, ...riferimento } : r.payload;
    return {
      impianto_id: r.presidioEsistenteId || null,
      impianto: r.payload,
      dati,
      ...(manichette ? { data_intervento: r.payload.data_ultimo_controllo || null, chiave_import: 'csv:' + JSON.stringify(dati) } : {})
    };
  });
  // Numeri aggiornati prima della conferma
  await mostraCaricamentiImportPresidi();
  const attuale = CARICAMENTI_PRESIDI.elenco.find(x => x.id === id) || c;
  const nuoviPresidi = righe.filter(r => !r.impianto_id).length;
  if (!confirm(`Sostituire il caricamento «${attuale.nome_file || 'file'}» (${periodoCaricamentoPresidi(attuale)}) con «${importSediPresidi.nomeFile}»?\n\nSi tolgono ${Number(attuale.schede) || 0} schede di quel caricamento (restano nel registro delle azioni) e si mettono ${righe.length} schede del file nuovo${nuoviPresidi ? ` (${nuoviPresidi} presidi nuovi)` : ''}.${senzaPeriodo ? `\n${senzaPeriodo} naspi senza controllo non entrano nel caricamento.` : ''}\nI presidi non si cancellano.`)) return;
  let conferma = false;
  if (Number(attuale.usate)) {
    if (!confirm(`ATTENZIONE: ${Number(attuale.usate)} schede di questo caricamento sono già state usate dopo (modificate o legate a un intervento).\nSostituendo si tolgono anche quelle (restano nel registro delle azioni).\n\nProcedere lo stesso?`)) return;
    conferma = true;
  }
  const bottone = ge('import-presidi-conferma');
  if (bottone.disabled) return;
  bottone.disabled = true;
  try {
    let { data, error } = await db.rpc('sostituisci_import_presidi', { p_import: id, p_righe: righe, p_nome_file: importSediPresidi.nomeFile || null, p_conferma_usate: conferma });
    if (error && /^USATE:/.test(error.message || '')) {
      // Usate nel frattempo: si chiede ancora, mai un blocco.
      if (!confirm(error.message.replace(/^USATE:\s*/,'Attenzione: ') + ' (modificate o legate a un intervento).\nSostituendo si tolgono anche quelle (restano nel registro delle azioni).\n\nProcedere lo stesso?')) return;
      ({ data, error } = await db.rpc('sostituisci_import_presidi', { p_import: id, p_righe: righe, p_nome_file: importSediPresidi.nomeFile || null, p_conferma_usate: true }));
    }
    if (error) { toast('Sostituzione non fatta: '+error.message,'err'); return; }
    const senza = (data.presidi_senza_schede || []).map(p => [p.matricola, p.numero_progressivo ? 'n. '+p.numero_progressivo : '', p.ubicazione].filter(Boolean).join(' ') || 'senza matricola');
    ge('import-presidi-riepilogo').textContent = `Caricamento sostituito. Schede tolte: ${data.tolte}. Schede messe: ${data.messe}. Presidi nuovi: ${data.presidi_creati}. Già presenti nel periodo (saltate): ${data.saltate}.` +
      (senza.length ? ` Presidi del file vecchio rimasti senza scheda di questo caricamento (restano nell'elenco dei presidi): ${senza.join(', ')}.` : '');
    toast('Caricamento sostituito.','ok');
    bloccaDestinazioneImportPresidi(null);
    importSediPresidi.testo = '';
    righeImportPresidi = [];
    ge('import-presidi-file').value = '';
    await mostraCaricamentiImportPresidi();
    await loadPresidi();
  } finally { bottone.disabled = !righeImportPresidi.some(r => r.valido); }
}
