// ── F24.3 — GUIDA IN APP: NOVITÀ E MODULI DI EMERGENZA ─────────────────
// (caricato dopo js/190, prima di js/19-init)
// 1. NOVITÀ DOPO UN RILASCIO: dopo il login, se il numero di versione del
//    sito (?v= messo da pubblica.sh agli script di index.html) è diverso da
//    quello salvato sul dispositivo (localStorage, con try/catch), si apre
//    la finestrella «🆕 Novità» (in basso, non blocca la pagina) con le
//    novità del ruolo non ancora viste e la DATA DA CUI il gestionale le
//    applica. Al primo accesso in assoluto solo quelle degli ultimi
//    NOVITA_GIORNI_PRIMO_ACCESSO giorni. Non con «Entra come». Le stesse
//    righe compaiono nella guida del ruolo (sezione «🆕 Novità», riquadro
//    .guida-novita riempito da loadInfo di js/02).
//    REGOLA PER I TASK SUCCESSIVI: ogni rilascio aggiunge qui la sua riga
//    (ruoli, titolo, testo, sezione della guida di ogni ruolo). Data:
//    - novità senza SQL: segnaposto RILASCIO (la parola tra apici, in
//      minuscolo) che pubblica.sh cambia nella data della pubblicazione
//      (solo nelle righe che iniziano con «  { id:»); non ancora
//      pubblicata = data di oggi;
//    - novità che dipende da un SQL: serve = la funzione *_attivo/_attiva
//      del suo file e segnaposto DOPO-SQL (pubblica.sh non lo tocca): non
//      compare né conta come vista finché la funzione non risponde true;
//      senza data si legge «Attiva da poco»; chi segna il SQL ESEGUITO in
//      docs scrive qui la data dell'esecuzione.
// 2. GESTIONALE FERMO: riquadro «🆘 Gestionale fermo» in cima a Info per
//    tutti i ruoli, con la procedura (chi lo dichiara, chi chiama la
//    programmatrice e in quanto tempo: regola risposta_gestionale_fermo_ore
//    di sql/62, 4 ore lav. se non cambiata) e i 3 MODULI DI EMERGENZA in
//    PDF (jsPDF, nessun dato del database): scheda di rilievo per famiglia
//    (stessi campi del catalogo delle lavorazioni, se no campi generici),
//    buono di lavoro, giornale di cantiere.
// 3. PRATICHE REINSERITE (solo con sql/377, moduli_emergenza_attivo):
//    «✍️ Segna un modulo reinserito» in Info (chi ha compilato la pratica:
//    tipo, giorno del guasto, pratica); la pratica mostra «📄 Da modulo di
//    emergenza · guasto del …» nel buono di lavoro (js/42), nel giornale di
//    cantiere (js/35) e nella scheda di rilievo (js/18a); il report del
//    venerdì (js/190) li conta. Senza sql/377 niente di questa parte.

const NOVITA_GIORNI_PRIMO_ACCESSO = 30;
const TUTTI_I_RUOLI_NOVITA = ['titolare', 'segreteria', 'contabile', 'capo_tecnico', 'tecnico', 'commerciale', 'rappresentante', 'ingegnere'];

// Una riga per novità. sezioni: id della sezione della guida per ruolo.
const NOVITA_RILASCI = [
  { id: 'F23.1', dal: '2026-12-22', ruoli: ['titolare', 'segreteria', 'rappresentante'], titolo: '⚖️ Solleciti da inviare e cliente bloccato',
    testo: 'Il gestionale prepara l\'elenco dei solleciti (1° a 7 giorni, 2° a 30, diffida a 60): chi lo invia lo conferma. Il cliente bloccato paga l\'anticipo al 100%.',
    sezioni: { titolare: 'info-tit-156', segreteria: 'info-seg-84', rappresentante: 'info-rap-71' } },
  { id: 'F23.2', dal: '2026-12-23', ruoli: ['titolare', 'segreteria', 'commerciale'], titolo: '🧾 Fatture dei fornitori: si possono pagare?',
    testo: 'In Fatture il riquadro dice se una fattura del fornitore è pagabile o ferma (documenti mancanti, acconti da approvare).',
    sezioni: { titolare: 'info-tit-157', segreteria: 'info-seg-85', commerciale: 'info-com-84' } },
  { id: 'F23.5', dal: '2026-12-23', ruoli: ['titolare'], titolo: '📊 Consuntivo e margine reale della commessa',
    testo: 'Nella scheda della commessa il margine previsto e quello reale, con lo scostamento.',
    sezioni: { titolare: 'info-tit-158' } },
  { id: 'F23.3', dal: '2026-12-23', ruoli: ['titolare', 'segreteria', 'commerciale'], titolo: '🔒 Prezzi bloccati e aumenti in fattura',
    testo: 'Il PDF dell\'ordine dice che i prezzi sono quelli dell\'offerta; gli aumenti non previsti in fattura li decide il titolare.',
    sezioni: { titolare: 'info-tit-159', segreteria: 'info-seg-86', commerciale: 'info-com-85' } },
  { id: 'F23.4', dal: '2026-12-23', ruoli: ['titolare', 'segreteria', 'commerciale'], titolo: '🧭 Il giro delle offerte dei fornitori',
    testo: 'Dalla richiesta al fornitore all\'ordine e alla fattura: cosa vede e cosa fa ognuno.',
    sezioni: { titolare: 'info-tit-160', segreteria: 'info-seg-87', commerciale: 'info-com-86' } },
  { id: 'F23.6', dal: '2026-12-23', ruoli: ['titolare', 'segreteria'], titolo: '🧾 XML delle fatture per Aruba',
    testo: 'Dalla fattura emessa, o dal riquadro in Fatture per un periodo, l\'XML da caricare in Aruba.',
    sezioni: { titolare: 'info-tit-161', segreteria: 'info-seg-88' } },
  { id: 'F23.7', dal: '2026-12-23', ruoli: ['titolare', 'segreteria'], titolo: '⚠️ Regime IVA diverso da quello del cliente',
    testo: 'Riquadro giallo nella fattura quando il regime IVA non torna con il cliente (split payment, inversione contabile, ritenuta).',
    sezioni: { titolare: 'info-tit-162', segreteria: 'info-seg-89' } },
  { id: 'F24.1', dal: 'dopo-sql', serve: 'email_avvisi_attiva', ruoli: TUTTI_I_RUOLI_NOVITA, titolo: '✉️ Email degli avvisi',
    testo: 'Nella finestra 🔔 Avvisi scegli se ricevere alle 8:00 l\'email con i tuoi avvisi scaduti o da fare oggi.',
    sezioni: { titolare: 'info-tit-163', segreteria: 'info-seg-90', contabile: 'info-con-16', capo_tecnico: 'info-ct-81', tecnico: 'info-tec-43', commerciale: 'info-com-87', rappresentante: 'info-rap-72', ingegnere: 'info-ing-55' } },
  { id: 'F24.2', dal: '2026-12-28', ruoli: ['titolare'], titolo: '📊 Report del venerdì',
    testo: 'Nel menu, dopo Decisioni: pratiche ferme, avvisi scaduti per persona, pratiche da integrare e decisioni in attesa.',
    sezioni: { titolare: 'info-tit-164' } },
  { id: 'F24.3', dal: '2026-12-28', ruoli: TUTTI_I_RUOLI_NOVITA, titolo: '🆘 Gestionale fermo: moduli di emergenza',
    testo: 'In Info la procedura «gestionale fermo» e i moduli di carta (scheda di rilievo, buono di lavoro, giornale di cantiere) da stampare e tenere pronti.',
    sezioni: { titolare: 'info-tit-166', segreteria: 'info-seg-92', contabile: 'info-con-18', capo_tecnico: 'info-ct-83', tecnico: 'info-tec-45', commerciale: 'info-com-89', rappresentante: 'info-rap-74', ingegnere: 'info-ing-57' } },
  { id: 'F24.3b', dal: 'dopo-sql', serve: 'moduli_emergenza_attivo', ruoli: TUTTI_I_RUOLI_NOVITA, titolo: '✍️ Moduli di emergenza reinseriti',
    testo: 'Dopo un guasto, chi ha reinserito un modulo di carta lo segna da Info: la pratica mostra «📄 Da modulo di emergenza» con il giorno del guasto.',
    sezioni: { titolare: 'info-tit-166', segreteria: 'info-seg-92', contabile: 'info-con-18', capo_tecnico: 'info-ct-83', tecnico: 'info-tec-45', commerciale: 'info-com-89', rappresentante: 'info-rap-74', ingegnere: 'info-ing-57' } },
  { id: 'F24.4', dal: 'dopo-sql', serve: 'ricerca_globale_attiva', ruoli: TUTTI_I_RUOLI_NOVITA, titolo: '🔍 Cerca in tutto il gestionale',
    testo: 'In alto nella barra, anche dal telefono: scrivi un nome, 3 cifre della P.IVA, una matricola o un numero di preventivo, fattura o DDT e apri subito la scheda. Trovi solo quello che il tuo ruolo può aprire.',
    sezioni: { titolare: 'info-tit-167', segreteria: 'info-seg-93', contabile: 'info-con-19', capo_tecnico: 'info-ct-84', tecnico: 'info-tec-46', commerciale: 'info-com-90', rappresentante: 'info-rap-75', ingegnere: 'info-ing-58' } },
  { id: 'F24.5', dal: '2026-12-28', ruoli: TUTTI_I_RUOLI_NOVITA, titolo: '📌 Cosa tocca a me in sezioni',
    testo: 'In cima alla dashboard le cose sono divise in «Da fare ora», «In ritardo» (con i giorni) e «Scadenze 7 gg»; gli avvisi si vedono uno per uno e si aprono con un tocco.',
    sezioni: { titolare: 'info-tit-168', segreteria: 'info-seg-94', contabile: 'info-con-20', capo_tecnico: 'info-ct-85', tecnico: 'info-tec-47', commerciale: 'info-com-91', rappresentante: 'info-rap-76', ingegnere: 'info-ing-59' } },
  { id: 'F24.5b', dal: 'dopo-sql', serve: 'in_attesa_di_altri_attivo', ruoli: TUTTI_I_RUOLI_NOVITA, titolo: '⏳ In attesa di altri',
    testo: 'In «Cosa tocca a me» le cose partite da te che ora aspettano un altro: con chi e da quanti giorni.',
    sezioni: { titolare: 'info-tit-168', segreteria: 'info-seg-94', contabile: 'info-con-20', capo_tecnico: 'info-ct-85', tecnico: 'info-tec-47', commerciale: 'info-com-91', rappresentante: 'info-rap-76', ingegnere: 'info-ing-59' } },
  { id: 'F24.6', dal: 'dopo-sql', serve: 'cruscotto_titolare_attivo', ruoli: ['titolare'], titolo: '🧭 Cruscotto del titolare',
    testo: 'In dashboard: casi gravi aperti, una riga per ruolo con da fare e in ritardo (due tocchi per sbloccare la pratica ferma di un altro, o «Entra come»), pipeline in € dai progetti all\'incassato.',
    sezioni: { titolare: 'info-tit-169' } },
  { id: 'F24.7', dal: 'dopo-sql', serve: 'casistica_attiva', ruoli: ['titolare', 'segreteria', 'capo_tecnico', 'tecnico', 'commerciale', 'rappresentante', 'ingegnere'], titolo: '🙋 Ho un problema',
    testo: 'In cima alla dashboard il bottone «🙋 Ho un problema»: i casi del tuo ruolo con cosa fare, chi avvisare ed entro quando. Se il caso non c\'è, «❓ Caso non previsto» con le foto: arriva al tuo responsabile, urgente se il cantiere è fermo.',
    sezioni: { titolare: 'info-tit-170', segreteria: 'info-seg-95', capo_tecnico: 'info-ct-86', tecnico: 'info-tec-48', commerciale: 'info-com-92', rappresentante: 'info-rap-77', ingegnere: 'info-ing-60' } },
  { id: 'F24.8', dal: '2026-12-29', ruoli: ['titolare', 'segreteria', 'capo_tecnico', 'rappresentante'], titolo: '🏢 Scheda della sede e nuove tab del cliente',
    testo: 'Nella scheda del cliente le tab Preventivi, Fatture e incassi, Richieste e reclami, Fascicolo (secondo il ruolo) con «Apri ›»; ogni sede ha la sua scheda («🏢 Apri la scheda della sede»): presidi, interventi, commesse, fascicolo, accessi e registro delle modifiche.',
    sezioni: { titolare: 'info-tit-171', segreteria: 'info-seg-96', capo_tecnico: 'info-ct-87', rappresentante: 'info-rap-78' } },
  { id: 'F24.8b', dal: 'dopo-sql', serve: 'scheda_sede_attiva', ruoli: ['titolare', 'segreteria', 'capo_tecnico', 'rappresentante'], titolo: '👤 Referente della sede e avviso del cambio',
    testo: 'Ogni sede ha il suo referente («✏️ Cambia referente»): con commesse aperte si sceglie se aggiornarlo anche lì; capo tecnico e segreteria ricevono l\'avviso, anche quando cambiano referente o dati di fatturazione del cliente.',
    sezioni: { titolare: 'info-tit-171', segreteria: 'info-seg-96', capo_tecnico: 'info-ct-87', rappresentante: 'info-rap-78' } },
  // F24.9: solo grafica sul telefono (style.css), nessun SQL
  { id: 'F24.9', dal: '2026-12-29', ruoli: ['capo_tecnico', 'tecnico', 'rappresentante'], titolo: '📱 Bottoni più grandi sul telefono',
    testo: 'Sul telefono bottoni e campi delle finestre, della scheda Cantiere e dell\'intervento sono più alti, facili da toccare con le dita; la × in alto chiude la finestra come la ✕.' },
  // F24.10: calendario unico a livelli (js/12); i sopralluoghi dell'ingegnere per gli altri con sql/383 (F24.10b)
  { id: 'F24.10', dal: '2026-12-29', ruoli: ['titolare', 'segreteria', 'capo_tecnico', 'tecnico', 'rappresentante', 'ingegnere'], titolo: '📅 Calendario a livelli',
    testo: 'Nei calendari la riga «Livelli»: Service, Cantieri, Appuntamenti venditori, Assenze, Corsi, Scadenze (secondo il ruolo), da accendere e spegnere con un tocco; nel Calendario anche i filtri Persona e Ruolo. Tocca un cantiere: si apre la commessa sulla scheda Cantiere.',
    sezioni: { titolare: 'info-tit-172', segreteria: 'info-seg-97', capo_tecnico: 'info-ct-88', tecnico: 'info-tec-49', rappresentante: 'info-rap-79', ingegnere: 'info-ing-61' } },
  { id: 'F24.10b', dal: 'dopo-sql', serve: 'calendario_livelli_attivo', ruoli: ['titolare', 'segreteria', 'capo_tecnico', 'ingegnere'], titolo: '📐 Sopralluoghi dell\'ingegnere nel calendario',
    testo: 'Titolare, segreteria e capo tecnico accendono nel Calendario il livello «📐 Sopralluoghi ingegnere»: sopralluoghi e verifiche tecniche dell\'ingegnere (titolo, giorno, ora; descrizione, scadenze e attività restano sue).',
    sezioni: { titolare: 'info-tit-172', segreteria: 'info-seg-97', capo_tecnico: 'info-ct-88', ingegnere: 'info-ing-61' } },
  // F24.11: report del venerdì completo (js/196), nessun SQL
  { id: 'F24.11', dal: '2026-12-30', ruoli: ['titolare'], titolo: '📈 Report del venerdì completo e in PDF',
    testo: 'Nel Report del venerdì le metriche della settimana (tempi per corsia, completezza dei venditori, prese in carico in ritardo, spese fuori budget, domande, errori nostri, giorni stimati ed effettivi, correzioni manuali, documenti finali in ritardo, «Entra come», lavori sul gestionale) e il bottone «📄 Scarica PDF».',
    sezioni: { titolare: 'info-tit-173' } },
  // F25.1: rese dai giornali (js/49), solo con sql/384
  { id: 'F25.1', dal: 'dopo-sql', serve: 'rese_dai_giornali_attivo', ruoli: ['titolare', 'ingegnere'], titolo: '📏 Rese dai giornali',
    testo: 'Dai giornali di cantiere confermati la resa reale di ogni lavorazione (10 giornali, 3 per le rare, fuori ±50% della mediana non contano): l\'ingegnere propone la nuova resa, il titolare la conferma. I preventivi già fatti non cambiano.',
    sezioni: { titolare: 'info-tit-174', ingegnere: 'info-ing-62' } },
  // F25.2: carico e capacità delle figure (js/197), solo con sql/385
  { id: 'F25.2', dal: 'dopo-sql', serve: 'carico_ruoli_attivo', ruoli: ['titolare'], titolo: '📊 Carico e capacità delle figure',
    testo: 'Nella dashboard, per ogni figura, il carico in ore degli ultimi 6 mesi contro 145 ore utili per persona, con media e mese di punta. Oltre l\'85% per 2 mesi l\'avviso con l\'alternativa senza assunzioni e, per Segreteria e Acquisti, il punto di pareggio.',
    sezioni: { titolare: 'info-tit-175' } }
];

// ── 1. Novità ───────────────────────────────────────────────────────────
function versioneSito() {
  const s = document.querySelector('script[src*="js/19-init.js"]');
  const m = s && /[?&]v=(\d{8,})/.exec(s.getAttribute('src') || '');
  return m ? m[1] : '';
}

// Data della novità: AAAA-MM-GG; segnaposto del rilascio = oggi (non ancora
// pubblicata); con «serve» e senza data = null («Attiva da poco»)
function dataNovita(n) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(n.dal || '')) return n.dal;
  return n.serve ? null : dataLocaleISO();
}

// La funzione *_attivo del SQL della novità: true / false (null = non si sa, es. rete)
const NOVITA_ATTIVE = {};
async function novitaAttiva(n) {
  if (!n.serve) return true;
  if (NOVITA_ATTIVE[n.serve] !== undefined) return NOVITA_ATTIVE[n.serve];
  if (typeof db === 'undefined' || !db) return null;
  try {
    const { data, error } = await db.rpc(n.serve);
    if (!error) { NOVITA_ATTIVE[n.serve] = data === true; return NOVITA_ATTIVE[n.serve]; }
    if (error.code === 'PGRST202' || error.code === '42883' || /Could not find|does not exist/i.test(error.message || '')) { NOVITA_ATTIVE[n.serve] = false; return false; }
  } catch (e) { /* rete */ }
  return null;
}

// Solo le novità del ruolo già attive (quelle con il SQL che manca restano fuori)
async function novitaDelRuolo(ruolo) {
  const elenco = NOVITA_RILASCI.filter(function(n) { return n.ruoli.includes(ruolo); });
  const attive = await Promise.all(elenco.map(novitaAttiva));
  return elenco
    .filter(function(n, i) { return attive[i] === true; })
    .map(function(n) { return Object.assign({}, n, { data: dataNovita(n) }); })
    .sort(function(a, b) { const x = a.data || '9999', y = b.data || '9999'; return x < y ? 1 : x > y ? -1 : 0; });
}

// Novità del ruolo che aspettano il loro SQL (non contano come viste)
function novitaInAttesa(ruolo) {
  return NOVITA_RILASCI.filter(function(n) { return n.serve && n.ruoli.includes(ruolo) && NOVITA_ATTIVE[n.serve] !== true; }).map(function(n) { return n.id; });
}

function chiaveNovita() {
  const u = (typeof ME_REALE !== 'undefined' && ME_REALE) ? ME_REALE : (typeof ME !== 'undefined' ? ME : null);
  return 'toli_novita_' + ((u && u.id) || 'anonimo');
}
function leggiNovitaViste() {
  try {
    const x = JSON.parse(localStorage.getItem(chiaveNovita()) || 'null');
    return x && typeof x === 'object' && Array.isArray(x.viste) ? x : null;
  } catch (e) { return null; }
}
function salvaNovitaViste(stato) {
  try { localStorage.setItem(chiaveNovita(), JSON.stringify(stato)); } catch (e) { /* memoria del browser non disponibile */ }
}

function htmlRigaNovita(n, conBottone) {
  const sezione = n.sezioni && n.sezioni[ROLE];
  return '<li class="novita-riga" data-novita="' + esc(n.id) + '"><div><span class="bx bblue">' + (n.data ? 'Dal ' + esc(fd(n.data)) : 'Attiva da poco') + '</span> <b>' + esc(n.titolo) + '</b></div>' +
    '<div class="novita-testo">' + esc(n.testo) + '</div>' +
    (conBottone && sezione ? '<button type="button" class="btn sm" data-sezione="' + esc(sezione) + '" onclick="leggiNovitaNellaGuida(this.dataset.sezione)">📖 Leggi nella guida</button>' : '') +
    (!conBottone && sezione ? '<a href="#' + esc(sezione) + '" data-sezione="' + esc(sezione) + '" onclick="return vaiSezioneGuida(this.dataset.sezione)">Leggi ›</a>' : '') +
    '</li>';
}

// forza = apri comunque (prova); senza versione (sito senza ?v=) non si apre
async function controllaNovitaRilascio(forza) {
  try {
    if (typeof ENTRA_COME !== 'undefined' && ENTRA_COME) return;
    if (!ROLE) return;
    // Prove automatiche (browser comandato): la finestra non si apre, salvo
    // window.NOVITA_ANCHE_IN_PROVA (test/novita-emergenza.spec.js)
    if (navigator.webdriver && !window.NOVITA_ANCHE_IN_PROVA && !forza) return;
    const versione = versioneSito();
    if (!versione && !forza) return;
    const stato = leggiNovitaViste();
    // stessa versione: si ricontrolla solo se c'erano novità in attesa del loro SQL
    if (!forza && stato && stato.versione === versione && !(stato.attese && stato.attese.length)) return;
    const viste = (stato && stato.viste) || [];
    const limite = stato ? null : aggiungiGiorniISO(dataLocaleISO(), -NOVITA_GIORNI_PRIMO_ACCESSO);
    const tutte = await novitaDelRuolo(ROLE);
    const nuove = tutte.filter(function(n) { return !viste.includes(n.id) && (!limite || !n.data || n.data >= limite); });
    // Da ora quelle attive del ruolo sono viste (non si riaprono a ogni accesso);
    // quelle che aspettano il SQL restano fuori e si ricontrollano al prossimo accesso
    salvaNovitaViste({ versione: versione, viste: Array.from(new Set(viste.concat(tutte.map(function(n) { return n.id; })))), attese: novitaInAttesa(ROLE) });
    if (!nuove.length) return;
    mostraFinestraNovita(nuove);
  } catch (e) { console.warn('Novità:', e); }
}

function mostraFinestraNovita(elenco) {
  let box = ge('novita-finestra');
  if (!box) {
    box = document.createElement('div');
    box.id = 'novita-finestra';
    box.className = 'novita-finestra';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Novità nel gestionale');
    document.body.appendChild(box);
  }
  box.innerHTML = '<button type="button" class="x" aria-label="Chiudi" onclick="chiudiFinestraNovita()">×</button>' +
    '<div class="novita-titolo">🆕 Novità nel gestionale</div>' +
    '<div class="novita-sotto">Il gestionale è stato aggiornato. Per te ' + (elenco.length === 1 ? 'c\'è una novità' : 'ci sono ' + elenco.length + ' novità') + ':</div>' +
    '<ul class="novita-elenco">' + elenco.map(function(n) { return htmlRigaNovita(n, true); }).join('') + '</ul>' +
    '<div class="novita-azioni"><button type="button" class="btn" onclick="leggiNovitaNellaGuida(\'\')">📖 Tutte le novità</button>' +
    '<button type="button" class="btn p" onclick="chiudiFinestraNovita()">Ho letto</button></div>';
  box.style.display = 'block';
}

function chiudiFinestraNovita() {
  const box = ge('novita-finestra');
  if (box) box.style.display = 'none';
}

function leggiNovitaNellaGuida(sezione) {
  chiudiFinestraNovita();
  if (typeof canAccessPage === 'function' && !canAccessPage('info')) return;
  gotoPage('info');
  const id = sezione || ((NOVITA_RILASCI.find(function(n) { return n.id === 'F24.3'; }) || {}).sezioni || {})[ROLE];
  const h = id && ge(id);
  // la sezione «Novità» è quella prima del gestionale fermo
  const novita = !sezione && h ? (function() {
    let x = h.previousElementSibling;
    while (x && !(x.tagName === 'H4' && x.id)) x = x.previousElementSibling;
    return x;
  })() : h;
  if (novita) setTimeout(function() { vaiSezioneGuida(novita.id); }, 150);
}

// Riquadro .guida-novita nella guida del ruolo (chiamata da loadInfo di js/02)
async function riempiNovitaGuida(guida, ruolo) {
  if (!guida) return;
  aggiornaRiquadroEmergenza();
  const scatole = Array.prototype.slice.call(guida.querySelectorAll('.guida-novita'));
  for (const box of scatole) {
    const elenco = await novitaDelRuolo(box.getAttribute('data-ruolo') || ruolo);
    box.innerHTML = elenco.length
      ? '<ul class="novita-elenco">' + elenco.map(function(n) { return htmlRigaNovita(n, false); }).join('') + '</ul>'
      : '<div class="sub">Nessuna novità per ora.</div>';
  }
}

// Dopo il login (anche dopo js/47 e js/57, che avvolgono boot)
(function() {
  if (typeof boot !== 'function') return;
  const bootPrimaNovita = boot;
  // eslint-disable-next-line no-global-assign
  boot = async function() {
    const r = await bootPrimaNovita.apply(this, arguments);
    setTimeout(function() { controllaNovitaRilascio(false); }, 1200);
    return r;
  };
})();

// ── 2. Gestionale fermo: riquadro di Info ──────────────────────────────
const FAMIGLIE_EMERGENZA_FISSE = ['porte_rei', 'estintori', 'rilevazione_incendi', 'compartimentazione', 'vernice_intumescente', 'impianti_spegnimento', 'coppelle'];

function oreRispostaGestionaleFermo() {
  const n = typeof leggiRegolaSubito === 'function' ? leggiRegolaSubito('risposta_gestionale_fermo_ore') : null;
  return n === null || n === undefined ? 4 : n;
}
function testoOreRispostaFermo() {
  const n = oreRispostaGestionaleFermo();
  return n.toLocaleString('it-IT', { maximumFractionDigits: 1 }) + (n === 1 ? ' ora lavorativa' : ' ore lavorative');
}

async function famiglieModuloEmergenza() {
  if (typeof caricaCatalogoLavorazioni === 'function') {
    try { await caricaCatalogoLavorazioni(); } catch (e) { /* elenco fisso */ }
  }
  const dalCatalogo = (typeof lavorazioniMotore === 'function' ? lavorazioniMotore() : []).map(function(l) { return { codice: l.codice, nome: l.nome || etichettaFamigliaTecnica(l.codice) }; });
  if (dalCatalogo.length) return dalCatalogo;
  return FAMIGLIE_EMERGENZA_FISSE.map(function(c) { return { codice: c, nome: typeof etichettaFamigliaTecnica === 'function' ? etichettaFamigliaTecnica(c) : c }; });
}

async function aggiornaRiquadroEmergenza() {
  const box = ge('info-emergenza');
  if (!box) return;
  document.querySelectorAll('.regola-fermo-ore').forEach(function(x) { x.textContent = testoOreRispostaFermo(); });
  const sel = ge('info-emergenza-famiglia');
  if (sel && !sel.dataset.pronto) {
    const elenco = await famiglieModuloEmergenza();
    sel.innerHTML = elenco.map(function(f) { return '<option value="' + esc(f.codice) + '">' + esc(f.nome) + '</option>'; }).join('') +
      '<option value="altra">Altra lavorazione (campi generici)</option>';
    sel.dataset.pronto = '1';
  }
  const segna = ge('info-emergenza-segna');
  if (segna) {
    const attivo = await verificaModuliEmergenzaDisponibili();
    segna.style.display = attivo ? '' : 'none';
    if (attivo) disegnaMieiModuliEmergenza();
  }
}

// ── 2b. Moduli PDF ──────────────────────────────────────────────────────
// Solo i caratteri che il carattere del PDF sa scrivere (niente emoji)
function testoPdfEmergenza(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D«»]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/\u2026/g, '...')
    .replace(/[^\x20-\x7E\xA0-\xFF€]/g, '').replace(/\s+/g, ' ').trim();
}

function nuovoPdfEmergenza(titolo, sottotitolo) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const P = { doc: doc, sx: 14, dx: 196, y: 0 };
  P.larg = P.dx - P.sx;
  P.spazio = function(h) { if (P.y + h > 282) { doc.addPage(); P.y = 16; } };
  P.intestazione = function() {
    doc.setFillColor(8, 80, 65); doc.rect(0, 0, 210, 24, 'F');
    doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(16);
    doc.text('TOLI FIRE', P.sx, 11);
    doc.setFontSize(10); doc.text('MODULO DI EMERGENZA', P.dx, 11, { align: 'right' });
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
    doc.text('Da usare solo quando il gestionale è fermo', P.dx, 17, { align: 'right' });
    doc.setTextColor(25, 25, 25);
    P.y = 33;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(14);
    doc.text(testoPdfEmergenza(titolo), P.sx, P.y); P.y += 6;
    if (sottotitolo) { doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.text(testoPdfEmergenza(sottotitolo), P.sx, P.y); P.y += 5; }
    // riquadro della procedura
    const avviso = 'Entro 24 ore dal ripristino chi ha compilato questo modulo lo reinserisce nel gestionale (come sempre) e poi lo segna ' +
      '"da modulo di emergenza" con il giorno del guasto: Info > Gestionale fermo > Segna un modulo reinserito. Il report del venerdì li conta.';
    doc.setFontSize(9);
    const righe = doc.splitTextToSize(testoPdfEmergenza(avviso), P.larg - 6);
    doc.setFillColor(250, 238, 218); doc.setDrawColor(239, 159, 39);
    doc.rect(P.sx, P.y, P.larg, righe.length * 4 + 4, 'FD');
    doc.text(righe, P.sx + 3, P.y + 4.5); P.y += righe.length * 4 + 8;
    P.campiInRiga([['Giorno del guasto', 0.33], ['Compilato da', 0.67]]);
  };
  P.sezione = function(t) {
    P.spazio(14); P.y += 2;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(8, 80, 65);
    doc.text(testoPdfEmergenza(t), P.sx, P.y); doc.setTextColor(25, 25, 25);
    doc.setDrawColor(8, 80, 65); doc.line(P.sx, P.y + 1.5, P.dx, P.y + 1.5); P.y += 7;
  };
  // etichetta con la riga da scrivere; righe > 1 = testo lungo
  P.campo = function(etichetta, righe, opzioni) {
    righe = righe || 1;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9);
    const et = doc.splitTextToSize(testoPdfEmergenza(etichetta), 62);
    P.spazio(Math.max(et.length * 4, 0) + righe * 7 + 2);
    doc.text(et, P.sx, P.y);
    doc.setFont('helvetica', 'normal');
    if (opzioni && opzioni.length) {
      const testo = opzioni.map(function(o) { return '[  ] ' + testoPdfEmergenza(o); }).join('     ');
      const r = doc.splitTextToSize(testo, P.larg - 64);
      doc.text(r, P.sx + 64, P.y);
      P.y += Math.max(r.length, et.length) * 4.5 + 2.5;
      return;
    }
    doc.setDrawColor(150, 150, 150);
    for (let i = 0; i < righe; i++) {
      const yy = P.y + 1 + i * 7;
      doc.line(i === 0 ? P.sx + 64 : P.sx, yy, P.dx, yy);
    }
    P.y += Math.max((righe - 1) * 7 + 6, et.length * 4 + 2);
  };
  P.campiInRiga = function(campi) {
    P.spazio(9);
    doc.setFontSize(9);
    let x = P.sx;
    campi.forEach(function(c) {
      const w = P.larg * c[1];
      doc.setFont('helvetica', 'bold'); doc.text(testoPdfEmergenza(c[0]) + ':', x, P.y);
      const l = doc.getTextWidth(testoPdfEmergenza(c[0]) + ': ');
      doc.setDrawColor(150, 150, 150); doc.line(x + l, P.y + 1, x + w - 4, P.y + 1);
      x += w;
    });
    P.y += 8;
  };
  P.tabella = function(colonne, righe) {
    P.spazio(20);
    doc.autoTable({
      startY: P.y, margin: { left: P.sx, right: 210 - P.dx, top: 16, bottom: 14 }, theme: 'grid',
      head: [colonne.map(testoPdfEmergenza)],
      body: Array.from({ length: righe }, function(_, i) { return colonne.map(function(c, j) { return j === 0 && /^(N\.|Pos\.)/.test(c) ? String(i + 1) : ''; }); }),
      styles: { fontSize: 8, minCellHeight: 8, cellPadding: 1.5, lineColor: [150, 150, 150] },
      headStyles: { fillColor: [225, 245, 238], textColor: [8, 80, 65], fontStyle: 'bold' }
    });
    P.y = doc.lastAutoTable.finalY + 6;
  };
  P.nota = function(t) {
    doc.setFont('helvetica', 'italic'); doc.setFontSize(8.5);
    const r = doc.splitTextToSize(testoPdfEmergenza(t), P.larg);
    P.spazio(r.length * 4 + 2); doc.text(r, P.sx, P.y); P.y += r.length * 4 + 2;
    doc.setFont('helvetica', 'normal');
  };
  P.firme = function(etichette) {
    P.spazio(22); P.y += 6;
    const w = P.larg / etichette.length;
    doc.setFontSize(9); doc.setFont('helvetica', 'normal'); doc.setDrawColor(120, 120, 120);
    etichette.forEach(function(e, i) {
      const x = P.sx + i * w;
      doc.line(x, P.y + 10, x + w - 8, P.y + 10);
      doc.text(testoPdfEmergenza(e), x, P.y + 14);
    });
    P.y += 20;
  };
  P.piede = function() {
    const n = doc.getNumberOfPages();
    for (let i = 1; i <= n; i++) {
      doc.setPage(i); doc.setFontSize(8); doc.setTextColor(120, 120, 120);
      doc.text('Modulo di emergenza - TOLI Fire - pagina ' + i + ' di ' + n, 105, 291, { align: 'center' });
    }
    doc.setTextColor(25, 25, 25);
  };
  return P;
}

function campoCatalogoNelModulo(P, c) {
  const obblig = typeof serveAlPrezzoMotore === 'function' ? serveAlPrezzoMotore(c) : !!c.obbligatorio;
  const et = (c.etichetta || c.codice) + (c.unita && c.tipo === 'numero' ? ' (' + c.unita + ')' : '') + (obblig ? ' *' : '') + (c.livello === 'ingegnere' ? ' (ingegnere)' : '');
  if (c.tipo === 'menu' || c.tipo === 'si_no') {
    const opz = typeof opzioniMenuMotore === 'function' ? opzioniMenuMotore(c).map(function(o) { return o.etichetta; })
      : (c.tipo === 'si_no' ? ['Sì', 'No'] : (c.valori_ammessi || []).map(function(o) { return o.etichetta || o.valore; }));
    if (opz.length) { P.campo(et, 1, opz); return; }
  }
  const lungo = c.tipo === 'elenco' || (c.tipo === 'testo' && /note|logistica|descrizione|indicazioni/i.test(c.codice || ''));
  P.campo(et, lungo ? 3 : 1);
}

async function pdfSchedaEmergenza(famiglia) {
  const lav = famiglia && famiglia !== 'altra' && typeof lavorazioneCatalogo === 'function' ? lavorazioneCatalogo(famiglia) : null;
  const nome = famiglia === 'altra' ? 'Altra lavorazione' : ((lav && lav.nome) || (typeof etichettaFamigliaTecnica === 'function' ? etichettaFamigliaTecnica(famiglia) : famiglia));
  const P = nuovoPdfEmergenza('Scheda di rilievo - ' + nome, 'Stessi dati della scheda di rilievo del gestionale (Rilievi tecnici del progetto).');
  P.intestazione();
  P.sezione('Dati comuni');
  P.campo('Cliente *'); P.campo('Progetto / pratica'); P.campo('Luogo dei lavori (sede, indirizzo)');
  P.campiInRiga([['Referente', 0.55], ['Telefono', 0.45]]);
  P.campo('Richiesta', 1, ['Definitiva', 'Indicativa (il cliente non conosce tutti i dati)']);
  const comune = typeof lavorazioneCatalogo === 'function' ? lavorazioneCatalogo('comune') : null;
  const campiComuni = comune && typeof campiSchedaMotore === 'function' ? campiSchedaMotore(comune) : [];
  campiComuni.forEach(function(c) { campoCatalogoNelModulo(P, c); });

  const campi = lav && typeof campiSchedaMotore === 'function' ? campiSchedaMotore(lav) : [];
  P.sezione('Dati della lavorazione: ' + nome);
  if (campi.length) {
    campi.forEach(function(c) { campoCatalogoNelModulo(P, c); });
    P.nota('I dati con * servono a calcolare il preventivo. (ingegnere) = dato che completa l\'ingegnere.');
  } else {
    P.campo('Tipo di intervento', 1, ['Fornitura e posa', 'Sostituzione', 'Manutenzione', 'Altro']);
    P.campo('Descrizione dei lavori', 4);
    P.campo('Quantità complessiva'); P.campo('Misure principali'); P.campo('Note tecniche', 3);
  }
  const perPos = typeof campiCatalogoPosizione === 'function' && lav ? campiCatalogoPosizione(famiglia).slice(0, 3) : [];
  P.sezione('Posizioni (P-01, P-02...)');
  P.tabella(['Pos.', 'Ubicazione', 'Q.tà', 'Largh. (cm)', 'Alt. (cm)'].concat(perPos.map(function(c) { return c.etichetta + (c.unita ? ' (' + c.unita + ')' : ''); })).concat(['Note']), 10);
  P.nota('Foto: scattale con il telefono e caricale nella scheda (posizioni) quando reinserisci il modulo.');
  P.firme(['Compilato da (firma)', 'Data']);
  P.piede();
  return { doc: P.doc, nomeFile: 'Modulo emergenza - scheda di rilievo - ' + testoPdfEmergenza(nome).replace(/[\\/:*?"<>|]/g, '') + '.pdf' };
}

function pdfBuonoEmergenza() {
  const P = nuovoPdfEmergenza('Buono di lavoro', 'Stessi dati della scheda di lavoro del tecnico (intervento sui presidi).');
  P.intestazione();
  P.sezione('Intervento');
  P.campo('Cliente *'); P.campo('Sede / indirizzo');
  P.campo('Tipo di intervento', 1, ['Manutenzione ordinaria', 'Manutenzione straordinaria', 'Guasto / chiamata', 'Altro']);
  P.campiInRiga([['Data *', 0.34], ['Ora inizio', 0.33], ['Ora fine', 0.33]]);
  P.campiInRiga([['Ore lavorate', 0.34], ['Secondo tecnico', 0.66]]);
  P.sezione('Presidi controllati');
  P.tabella(['N.', 'Tipo di presidio', 'Matricola / n.', 'Ubicazione', 'Esito (OK / NC / non trovato)', 'Note'], 14);
  P.sezione('Lavori');
  P.campo('Lavori eseguiti', 4); P.campo('Materiali usati', 3); P.campo('Anomalie rilevate', 3);
  P.campo('Presidi sostituiti (vecchia e nuova matricola, motivo)', 2);
  P.campo('Intervento straordinario richiesto', 1, ['Sì', 'No']);
  P.campo('Urgenza', 1, ['Alta', 'Media', 'Bassa']);
  P.campo('Descrizione dell\'intervento necessario', 3);
  P.campo('Non ho potuto completare: motivo', 2);
  P.sezione('Firme');
  P.campo('Nome del firmatario (cliente)');
  P.firme(['Firma del cliente', 'Firma del tecnico']);
  P.piede();
  return { doc: P.doc, nomeFile: 'Modulo emergenza - buono di lavoro.pdf' };
}

function pdfGiornaleEmergenza() {
  const P = nuovoPdfEmergenza('Giornale di cantiere', 'Stessi dati del giornale di cantiere della commessa (un foglio per giorno).');
  P.intestazione();
  P.sezione('Cantiere');
  P.campo('Commessa / cantiere *'); P.campo('Cliente');
  P.campiInRiga([['Giorno *', 0.4], ['Caposquadra', 0.6]]);
  P.sezione('Presenti e ore');
  P.tabella(['N.', 'Persona', 'Dipendente / subappaltatore', 'Lavorazione', 'Ore'], 12);
  P.nota('Ore a quarti d\'ora (es. 7,5). Se una persona ha lavorato su due lavorazioni, due righe.');
  P.sezione('Giornata');
  P.campo('Lavori fatti', 5); P.campo('Problemi e note', 3);
  P.nota('Foto del giorno: scattale con il telefono e caricale nel giornale (cartella Cantiere) quando reinserisci il modulo.');
  P.firme(['Firma del caposquadra', 'Visto del capo tecnico']);
  P.piede();
  return { doc: P.doc, nomeFile: 'Modulo emergenza - giornale di cantiere.pdf' };
}

async function scaricaModuloEmergenza(tipo) {
  if (typeof preparaPDF === 'function' && !(await preparaPDF())) return;
  try {
    let pdf;
    if (tipo === 'scheda') {
      const sel = ge('info-emergenza-famiglia');
      pdf = await pdfSchedaEmergenza((sel && sel.value) || 'altra');
    } else if (tipo === 'buono') pdf = pdfBuonoEmergenza();
    else pdf = pdfGiornaleEmergenza();
    pdf.doc.save(pdf.nomeFile);
    toast('Modulo scaricato: stampane qualche copia e tienila pronta', 'ok');
  } catch (e) {
    console.warn('Modulo di emergenza:', e);
    toast('Errore nel preparare il modulo: ' + (e.message || e), 'err');
  }
}

// ── 3. Pratiche reinserite da modulo (sql/377) ─────────────────────────
const MODULI_EMERGENZA = { disponibile: null, segni: {}, pratiche: [] };
const NOMI_TIPO_MODULO = { scheda: 'Scheda di rilievo', buono: 'Buono di lavoro', giornale: 'Giornale di cantiere' };

async function verificaModuliEmergenzaDisponibili() {
  if (MODULI_EMERGENZA.disponibile !== null) return MODULI_EMERGENZA.disponibile;
  if (typeof db === 'undefined' || !db) return false;
  try {
    const { data, error } = await db.rpc('moduli_emergenza_attivo');
    if (!error) MODULI_EMERGENZA.disponibile = data === true;
    else if (error.code === 'PGRST202' || error.code === '42883' || /Could not find|does not exist/i.test(error.message || '')) MODULI_EMERGENZA.disponibile = false;
    else return false;
  } catch (e) { return false; }
  return MODULI_EMERGENZA.disponibile;
}

async function leggiSegniModuloEmergenza(ids) {
  ids = (ids || []).filter(Boolean);
  if (!ids.length || !(await verificaModuliEmergenzaDisponibili())) return {};
  const out = {};
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await db.from('moduli_emergenza_reinseriti')
      .select('id, tipo, riga_id, data_guasto, reinserito_da_nome, reinserito_il').in('riga_id', ids.slice(i, i + 100));
    if (error) { console.warn('Moduli di emergenza:', error.message); return out; }
    (data || []).forEach(function(r) { out[r.riga_id] = r; MODULI_EMERGENZA.segni[r.riga_id] = r; });
  }
  return out;
}

function htmlSegnoModuloEmergenza(r) {
  if (!r) return '';
  const chi = r.reinserito_da_nome ? ' da ' + r.reinserito_da_nome : '';
  const quando = r.reinserito_il ? ' il ' + new Date(r.reinserito_il).toLocaleDateString('it-IT') : '';
  return '<span class="bx bwarn segno-emergenza" title="Reinserito' + esc(chi + quando) + '">📄 Da modulo di emergenza · guasto del ' + esc(fd(r.data_guasto)) + '</span>';
}

// Buono di lavoro (js/42)
if (typeof caricaBuonoLavoroScheda === 'function') {
  const caricaBuonoSenzaEmergenza = caricaBuonoLavoroScheda;
  // eslint-disable-next-line no-global-assign
  caricaBuonoLavoroScheda = async function(id) {
    const r = await caricaBuonoSenzaEmergenza.apply(this, arguments);
    try {
      const segni = await leggiSegniModuloEmergenza([id]);
      const box = ge('ms-buono');
      if (segni[id] && box && box.style.display !== 'none' && !box.querySelector('.segno-emergenza')) {
        const d = document.createElement('div');
        d.style.margin = '0 0 6px';
        d.innerHTML = htmlSegnoModuloEmergenza(segni[id]);
        box.insertBefore(d, box.firstChild);
      }
    } catch (e) { console.warn('Moduli di emergenza (buono):', e); }
    return r;
  };
}

// Giornale di cantiere (js/35, dopo js/126)
if (typeof htmlGiornoGiornale === 'function') {
  const htmlGiornoSenzaEmergenza = htmlGiornoGiornale;
  // eslint-disable-next-line no-global-assign
  htmlGiornoGiornale = function(s, giorno) {
    const html = htmlGiornoSenzaEmergenza.apply(this, arguments);
    try {
      const g = s && (s.giorni || []).find(function(x) { return x.giorno === giorno; });
      const segno = g && MODULI_EMERGENZA.segni[g.id];
      if (!segno) return html;
      const extra = '<div style="margin-top:4px">' + htmlSegnoModuloEmergenza(segno) + '</div>';
      const i = html.lastIndexOf('</div>');
      return i < 0 ? html + extra : html.slice(0, i) + extra + html.slice(i);
    } catch (e) { return html; }
  };
}
if (typeof caricaGiornaleCantiere === 'function') {
  const caricaGiornaleSenzaEmergenza = caricaGiornaleCantiere;
  // eslint-disable-next-line no-global-assign
  caricaGiornaleCantiere = async function() {
    const r = await caricaGiornaleSenzaEmergenza.apply(this, arguments);
    try {
      const s = typeof giornaleAperto !== 'undefined' ? giornaleAperto : null;
      if (s && s.giorni && s.giorni.length) {
        const segni = await leggiSegniModuloEmergenza(s.giorni.map(function(g) { return g.id; }));
        if (Object.keys(segni).length && giornaleAperto === s) disegnaGiornaleCantiere();
      }
    } catch (e) { console.warn('Moduli di emergenza (giornale):', e); }
    return r;
  };
}

// Scheda di rilievo (js/18a): sotto le tab della scheda aperta
if (typeof htmlBarraSchedeRilievo === 'function') {
  const barraSenzaEmergenza = htmlBarraSchedeRilievo;
  // eslint-disable-next-line no-global-assign
  htmlBarraSchedeRilievo = function() {
    const html = barraSenzaEmergenza.apply(this, arguments);
    try {
      const s = typeof schedaRilievoAperta !== 'undefined' ? schedaRilievoAperta : null;
      const riga = s && s.elenco && typeof rigaSalvataSchedaRilievo === 'function' ? rigaSalvataSchedaRilievo(s.numero) : null;
      if (!riga || !riga.id) return html;
      setTimeout(async function() {
        const segni = await leggiSegniModuloEmergenza([riga.id]);
        const box = ge('rsm-segno-emergenza');
        if (box && box.dataset.riga === String(riga.id)) box.innerHTML = segni[riga.id] ? htmlSegnoModuloEmergenza(segni[riga.id]) : '';
      }, 0);
      return html + '<div id="rsm-segno-emergenza" data-riga="' + esc(riga.id) + '" style="margin:4px 0"></div>';
    } catch (e) { return html; }
  };
}

// Finestra «✍️ Segna un modulo reinserito»
function tipoModuloPredefinito() {
  if (ROLE === 'tecnico') return 'buono';
  if (ROLE === 'capo_tecnico') return 'giornale';
  if (ROLE === 'rappresentante' || ROLE === 'ingegnere') return 'scheda';
  return 'buono';
}

async function apriSegnaModuloEmergenza() {
  if (!(await verificaModuliEmergenzaDisponibili())) { toast('Il segno dei moduli di emergenza non è ancora attivo', 'err'); return; }
  if (typeof ENTRA_COME !== 'undefined' && ENTRA_COME) { toast('Il modulo lo segna chi l\'ha compilato: con «Entra come» no', 'err'); return; }
  ge('mme-tipo').value = tipoModuloPredefinito();
  if (!ge('mme-guasto').value) ge('mme-guasto').value = dataLocaleISO();
  ge('mme-guasto').max = dataLocaleISO();
  ge('mme-guasto').min = aggiungiGiorniISO(dataLocaleISO(), -60);
  ge('mme-note').value = '';
  ge('mme-avviso').innerHTML = '';
  openM('m-modulo-emergenza');
  await caricaPraticheModuloEmergenza();
}

function etichettaPraticaModulo(tipo, p) {
  const data = p.data ? fd(p.data) : '';
  if (tipo === 'scheda') return [data, p.cliente, p.pratica, (typeof etichettaFamigliaTecnica === 'function' ? etichettaFamigliaTecnica(p.famiglia) : p.famiglia) + (p.nome ? ' «' + p.nome + '»' : '')].filter(Boolean).join(' · ');
  if (tipo === 'buono') return [data, 'scheda n. ' + p.numero, p.cliente].filter(Boolean).join(' · ');
  return [data, 'commessa ' + (p.commessa || ''), p.cliente || p.pratica].filter(Boolean).join(' · ');
}

async function caricaPraticheModuloEmergenza() {
  const tipo = v('mme-tipo');
  const guasto = v('mme-guasto');
  const sel = ge('mme-pratica');
  const info = ge('mme-pratiche-info');
  sel.innerHTML = '<option value="">Caricamento...</option>';
  info.textContent = '';
  if (!guasto) { sel.innerHTML = '<option value="">Scegli prima il giorno del guasto</option>'; return; }
  const { data, error } = await db.rpc('pratiche_per_modulo_emergenza', { p_tipo: tipo, p_data_guasto: guasto });
  if (v('mme-tipo') !== tipo || v('mme-guasto') !== guasto) return;
  if (error) { sel.innerHTML = '<option value="">—</option>'; info.textContent = error.message; return; }
  MODULI_EMERGENZA.pratiche = data || [];
  const libere = MODULI_EMERGENZA.pratiche.filter(function(p) { return !p.segnata; });
  const segnate = MODULI_EMERGENZA.pratiche.length - libere.length;
  sel.innerHTML = libere.length
    ? '<option value="">Scegli la pratica…</option>' + libere.map(function(p) { return '<option value="' + esc(p.id) + '">' + esc(etichettaPraticaModulo(tipo, p)) + '</option>'; }).join('')
    : '<option value="">Nessuna pratica da segnare</option>';
  info.textContent = libere.length
    ? 'Le tue pratiche dal ' + fd(guasto) + ' a oggi' + (segnate ? ' (' + segnate + ' già segnate)' : '') + '.'
    : 'Non trovi niente? Reinserisci prima il modulo nel gestionale (' + NOMI_TIPO_MODULO[tipo].toLowerCase() + '), poi torna qui.' + (segnate ? ' ' + segnate + ' già segnate.' : '');
}

async function salvaModuloEmergenza() {
  const tipo = v('mme-tipo'), guasto = v('mme-guasto'), riga = v('mme-pratica');
  if (!guasto) { toast('Scrivi il giorno del guasto', 'err'); return; }
  if (!riga) { toast('Scegli la pratica reinserita', 'err'); return; }
  const btn = ge('mme-salva');
  btn.disabled = true;
  try {
    const { error } = await db.rpc('segna_da_modulo_emergenza', { p_tipo: tipo, p_riga: riga, p_data_guasto: guasto, p_note: v('mme-note') || null });
    if (error) { ge('mme-avviso').innerHTML = '<div class="al2 e">' + esc(error.message) + '</div>'; return; }
    delete MODULI_EMERGENZA.segni[riga];
    toast('Segnata «da modulo di emergenza»', 'ok');
    closeM('m-modulo-emergenza');
    disegnaMieiModuliEmergenza();
  } finally { btn.disabled = false; }
}

async function disegnaMieiModuliEmergenza() {
  const box = ge('info-emergenza-miei');
  if (!box || typeof ME === 'undefined' || !ME) return;
  const { data, error } = await db.from('moduli_emergenza_reinseriti')
    .select('id, tipo, data_guasto, reinserito_il, note').eq('reinserito_da', (typeof ME_REALE !== 'undefined' && ME_REALE ? ME_REALE.id : ME.id))
    .order('reinserito_il', { ascending: false }).limit(10);
  if (error || !data || !data.length) { box.innerHTML = ''; return; }
  box.innerHTML = '<div class="sub" style="margin-top:8px">I tuoi ultimi moduli reinseriti</div>' +
    listaCorta(data.map(function(r) {
      return '<div class="avv-meta">' + esc(NOMI_TIPO_MODULO[r.tipo] || r.tipo) + ' · guasto del ' + esc(fd(r.data_guasto)) + ' · segnato il ' +
        esc(new Date(r.reinserito_il).toLocaleDateString('it-IT')) + (r.note ? ' · ' + esc(r.note) : '') + '</div>';
    }), 5);
}

// Report del venerdì (js/190): moduli reinseriti negli ultimi 7 giorni
if (typeof loadReportVenerdi === 'function') {
  const reportSenzaEmergenza = loadReportVenerdi;
  // eslint-disable-next-line no-global-assign
  loadReportVenerdi = async function() {
    const r = await reportSenzaEmergenza.apply(this, arguments);
    try {
      if (ROLE !== 'titolare' || !(await verificaModuliEmergenzaDisponibili())) return r;
      const mio = REPORT_VENERDI.caricamento;
      const dal = aggiungiGiorniISO(dataLocaleISO(), -7);
      const { data, error } = await db.from('moduli_emergenza_reinseriti')
        .select('tipo, data_guasto, reinserito_da_nome, reinserito_il').gte('reinserito_il', dal + 'T00:00:00').order('reinserito_il', { ascending: false });
      if (mio !== REPORT_VENERDI.caricamento) return r;
      const box = ge('rv-contenuto');
      if (!box || ge('rv-emergenza')) return r;
      const righe = error ? null : (data || []);
      const testo = ['', '5. MODULI DI EMERGENZA REINSERITI (ultimi 7 giorni)'];
      let corpo;
      if (righe === null) { corpo = vuotoReport('Moduli non leggibili ora: riprova con ↻ Aggiorna.'); testo.push('non disponibili'); }
      else if (!righe.length) { corpo = vuotoReport('✅ Nessun modulo di emergenza reinserito negli ultimi 7 giorni.'); testo.push('nessuno'); }
      else {
        const gruppi = {};
        righe.forEach(function(x) {
          const k = (x.reinserito_da_nome || '—') + '|' + x.tipo;
          if (!gruppi[k]) gruppi[k] = { nome: x.reinserito_da_nome || '—', tipo: x.tipo, n: 0, guasti: [] };
          gruppi[k].n++;
          if (!gruppi[k].guasti.includes(x.data_guasto)) gruppi[k].guasti.push(x.data_guasto);
        });
        const elenco = Object.values(gruppi);
        corpo = '<div class="tw"><table><thead><tr><th>Persona</th><th>Modulo</th><th>Reinseriti</th><th>Guasto del</th></tr></thead><tbody>' +
          elenco.map(function(g) {
            return '<tr><td>' + esc(g.nome) + '</td><td>' + esc(NOMI_TIPO_MODULO[g.tipo] || g.tipo) + '</td><td>' + g.n + '</td><td>' + esc(g.guasti.map(fd).join(', ')) + '</td></tr>';
          }).join('') + '</tbody></table></div>';
        elenco.forEach(function(g) { testo.push('- ' + g.nome + ': ' + g.n + ' ' + (NOMI_TIPO_MODULO[g.tipo] || g.tipo).toLowerCase() + ' (guasto del ' + g.guasti.map(fd).join(', ') + ')'); });
      }
      box.insertAdjacentHTML('beforeend', sezioneReport('rv-emergenza', '📄 Moduli di emergenza reinseriti', 'Pratiche reinserite da modulo di carta negli ultimi 7 giorni, per persona.', corpo));
      REPORT_VENERDI.testo += '\n' + testo.join('\n');
      const area = ge('rv-testo');
      if (area) area.value = REPORT_VENERDI.testo;
    } catch (e) { console.warn('Report del venerdì (moduli di emergenza):', e); }
    return r;
  };
}
