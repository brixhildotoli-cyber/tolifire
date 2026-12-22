# Service: manutenzioni ordinarie

Spostato da CLAUDE.md il 18/11/2026 (riordino della documentazione), testo invariato.

## Service: manutenzioni ordinarie (Fase 10)
Contratto di manutenzione e rinnovo (F10.1, js/39-contratto-
manutenzione.js; sql/40-contratto-manutenzione-rinnovo eseguito il 29/10,
richiede solo 07). Il contratto resta in clienti_periodicita (scheda
cliente, tab Periodicità, card "Contratto di manutenzione"); la tabella
`contratti` (mai usata) NON si usa e non si tocca. Con sql/40:
- PRESIDI PREVISTI PER TIPO: campo "N. previsti dal contratto" sotto la
  frequenza di ogni tipo (perio-n-<tipo>), colonna presidi_contratto
  jsonb ({"estintore": 25, ...}, interi 0-100000, vincolo nel DB). Si
  salvano con "Salva periodicità" (titolare, segreteria, capo tecnico:
  la policy clienti_periodicita_gestione di sql/08). Serviranno a 10.2.
- PREVENTIVO DEL CONTRATTO: select perio-preventivo (preventivi del
  cliente) solo per titolare e segreteria (leggono i preventivi e
  scrivono il contratto); il capo tecnico non legge i preventivi: vede
  "collegato (non visibile per il tuo ruolo)" e salvando non lo tocca.
  Il trigger trg_clienti_periodicita_contratto impone lo stesso cliente.
- PROMEMORIA: un contratto 'attivo' con fine entro
  impostazioni.giorni_preavviso_rinnovo giorni (sql/20, già in
  produzione e già in Impostazioni; vuoto = 60) o già scaduto compare
  nel box "📄 Contratti in scadenza" (caricaContrattiInScadenzaDashboard)
  della dashboard del RAPPRESENTANTE (rap-contratti-scadenza, solo i suoi
  clienti) e del TITOLARE (tit-contratti-scadenza, tutti, con il nome del
  rappresentante o "Cliente senza rappresentante"). Decisione del 29/10:
  il promemoria va SOLO al rappresentante del cliente: tolti il box
  ct-contratti-scadenza (index.html), la chiamata nella dashboard del
  capo tecnico (js/03) e la voce capo_tecnico di BOX_CONTRATTI_SCADENZA
  (js/39); il capo tecnico registra ancora l'esito dalla scheda cliente.
  Bottoni "Apri contratto"
  (scheda cliente sul tab Periodicità), "✅ Rinnovato", "❌ Non
  rinnovato". Con l'esito il contratto esce dalla lista. Nella scheda il
  riquadro perio-rinnovo-box mostra fine e giorni mancanti, i bottoni
  (solo se in scadenza, scaduto o non rinnovato) e lo storico.
- ESITO DEL RINNOVO (finestra m-rinnovo-contratto, id rnc-; RPC
  registra_rinnovo_contratto; titolare, segreteria, capo tecnico,
  rappresentante solo per i suoi clienti): "Rinnovato" = nuovo inizio
  (predefinito il giorno dopo la fine), durata (annuale/quinquennale),
  nuova fine (calcolata, modificabile; max 10 anni), preventivo del
  rinnovo facoltativo; il contratto si aggiorna e resta 'attivo'.
  "Non rinnovato" = motivo obbligatorio, contratto 'non_rinnovato'; se il
  cliente ci ripensa si registra "Rinnovato". contratto_stato non si
  cambia con update diretti (trigger). Storico in
  clienti_periodicita_rinnovi (date prima/dopo, motivo, preventivo,
  nota, chi con nome e ruolo copiati, quando), letto come il contratto.
- PIANO INTERVENTI: NON si rigenera da solo. Dopo un rinnovo la scheda
  avvisa ("generato prima del rinnovo") e il titolare o il capo tecnico
  usano "Rigenera piano interventi". generaPianificazione (js/08): se il
  periodo attuale nasce da un rinnovo registrato (riga 'rinnovato' in
  clienti_periodicita_rinnovi con nuovo_inizio = inizio del contratto,
  js/39 fineperiodoPrecedenteRinnovo) cancella solo i cicli 'pianificato'
  dopo la fine precedente (quelli ancora da fare del periodo precedente
  restano); in tutti gli altri casi, e sempre senza sql/40, cancella tutti
  i 'pianificato' come prima. Date scritte in ora locale (prima
  toISOString le spostava di un giorno; stessa correzione in
  calcolaFineContratto). Il preventivo collegato si manda al salvataggio
  solo se cambiato (non si scollega se non è nell'elenco).
- EVACUATORI DI FUMO: la griglia chiede la frequenza di evacuatore_fumi
  (TIPI_PRESIDI) ma la colonna in clienti_periodicita non esiste: "Salva
  periodicità" oggi in produzione si ferma con "Could not find the
  'evacuatore_fumi' column". Corretto: senza la colonna il campo è
  disattivato con la nota "non ancora salvabile" e il sito non lo manda
  (completaPayloadContratto); sql/40 aggiunge la colonna.
Senza sql/40: nella card "Presidi previsti, preventivo del contratto e
rinnovo: non ancora attivi", nessun box nelle dashboard, nessun errore.
SCELTA DICHIARATA, da confermare da Toli: il "Commerciale" della roadmap
10.1 è il ruolo rappresentante (D1), il promemoria va al rappresentante
del cliente (clienti.rappresentante_id); i clienti senza rappresentante
li vede il titolare. Domande per Toli: anche il ruolo commerciale
(acquisti) deve vedere i contratti in scadenza? Il rappresentante deve
poter modificare presidi previsti e preventivo del contratto (oggi solo
nel rinnovo)? La segreteria deve avere il box in dashboard? Va bene
"Non rinnovato" anche prima della scadenza (disdetta anticipata)?

Contratto a canone, disdetta e contratto scaduto (F22.5, js/177, sql/361
DA ESEGUIRE, dettagli in docs/database.md "Dopo sql/361"). Decisioni di
Toli D1 (tutto su clienti_periodicita), D16, E9.
- Scheda Periodicità, «💶 Fatturazione del contratto»: modalità a
  intervento (dal buono) / a canone / misto, canone annuo, rate
  (mensili…annuali), calcolo = presidi previsti × controlli all'anno ×
  prezzo + uscite × D (giro fisso: quota di giro; oltre 60 km il
  calendario del giro), clausole (adeguamento, penale di annullamento,
  attesa, spese di accesso, quota di giro: avviso giallo se mancano). Sede
  oltre 300 km: solo una conferma al salvataggio (regola di Erika: l'unico
  blocco è E9). Scrivono titolare e segreteria; capo tecnico vede solo la
  modalità; rappresentante legge.
- Rate del canone (rate_canone) senza buono al salvataggio, avviso al capo
  tecnico; in «💰 Fatture» gruppo «📋 Da fare» quelle dei prossimi 15
  giorni con «🧾 Prepara la bozza» (fattura origine 'canone').
- Disdetta / non rinnovo (D16): i cicli 'pianificato' dopo la fine
  diventano 'annullato' (anche con la data di fine anticipata); il
  recupero di sql/58 resta.
- Contratto scaduto (E9): oltre tolleranza_contratto_gg (30) le
  manutenzioni programmate non nascono, non si pianificano e non si fissa
  l'appuntamento (trigger del database); sblocco solo del titolare con
  motivo (scheda o pagina Decisioni).

Audit dei presidi alla prima manutenzione (F10.2, js/40-audit-presidi.js;
sql/41-audit-presidi eseguito il 29/10, richiede solo 07, NON richiede 40).
Con sql/41:
- ANNATA: impianti.annata (anno di fabbricazione, 1900-2100, nel sito
  fino all'anno prossimo). Campo "Annata" nella finestra del presidio
  (mp-annata, tutti i tipi; salvato da saveP di js/07 e js/22 con
  datiAnnataPresidio). L'import CSV non cambia.
- QUALE INTERVENTO HA L'AUDIT (scelta dichiarata): lo decide il DATABASE
  quando l'intervento nasce (trigger trg_ordini_lavoro_audit_presidi):
  manutenzione ordinaria programmata, da pianificare o pianificata, di un
  cliente con contratto (riga in clienti_periodicita) che non ha MAI
  avuto una manutenzione programmata completata né un altro intervento
  con audit. Gli interventi già esistenti quando si esegue sql/41 non si
  toccano. Titolare e capo tecnico lo mettono o lo tolgono (motivo
  obbligatorio) dalla finestra dell'intervento (box mo-audit-presidi,
  RPC imposta_audit_presidi_intervento), solo se non è chiuso. Nessun
  update diretto lo cambia. Il rinnovo del contratto NON rimette
  l'audit (si mette a mano se serve).
- TECNICO ("Esegui intervento"): l'intervento con audit ha "🔎 AUDIT"
  nella tendina e un avviso; al passo Presidi (loadPC → renderPresidiAudit)
  ogni presidio non eliminato del cliente (tutte le sedi) va segnato
  "Trovato" (matricola e annata obbligatorie, stato, note) o "Non
  trovato"; quelli in più si aggiungono con "+ Aggiungi" (policy nuova
  impianti_inserimento_audit: il tecnico inserisce presidi solo durante
  un suo audit aperto). "Avanti" e "Salva e chiudi" si fermano sul primo
  presidio incompleto. Alla chiusura il sito salva matricola e annata,
  registra l'audit (registra_audit_presidi: trovati per tipo, non
  trovati, contratto di quel momento) e poi chiama la salvaInt di
  sempre. Il database rifiuta la chiusura ('completato') di un
  intervento con audit senza audit registrato o con presidi senza
  matricola o annata. "Non ho potuto completare" non è bloccato
  (l'intervento torna da pianificare e tiene l'audit). Le schede SENZA
  audit sono identiche a prima (provato in locale dall'inizio alla
  chiusura).
- DIFFERENZE: box "🔎 Audit presidi: differenze con il contratto"
  (caricaAuditPresidiDashboard, RPC audit_presidi_da_esaminare) nelle
  dashboard del capo tecnico (ct-audit-presidi, Responsabile Service),
  del rappresentante (rap-audit-presidi, solo i suoi clienti) e del
  titolare (tit-audit-presidi). Confronto per tipo con il contratto
  ATTUALE (presidi_contratto di sql/40): quando i numeri coincidono e
  non ci sono presidi non trovati la riga sparisce da sola; altrimenti
  "✓ Esaminato" (nota facoltativa, segna_audit_presidi_esaminato).
  Senza sql/40: "Confronto con il contratto non ancora attivo" con i
  trovati per tipo. Non c'è in "Tocca a te" (è delle commesse).
Senza sql/41: nessun campo annata, nessun audit, nessun box, la scheda
del tecnico si chiude come prima (nessun errore). Corretti anche, perché
servono all'audit: ✏️ sul presidio dal passo Presidi (editP cercava in
PA, vuoto per il tecnico) e "+ Aggiungi" carica le sedi del cliente.
Dopo il salvataggio di un presidio dal passo Presidi l'elenco si
ricarica tenendo spunte, stato e note già scritti (anche senza audit e
senza sql/41). Corretti nello stesso giro: la spunta del presidio al
passo Presidi apre di nuovo il pannello stato/note (js/11, prima
togglePresidioDetail riceveva l'id e il pannello restava chiuso);
estintori (js/07): saveP scriveva nella marca la capacità (me4) e la
marca vera (me2) si perdeva; ora la marca è il campo Marca e la
capacità, che non ha una colonna nel database, non si salva (da
decidere con Toli se aggiungerla).
Domande per Toli: va bene il criterio automatico (primo intervento di
manutenzione programmata di un cliente con contratto e senza
manutenzioni completate)? L'audit copre tutte le sedi del cliente in un
solo intervento: va bene o serve un audit per sede? Il rappresentante
deve poter correggere da solo i presidi previsti del contratto (oggi
segreteria, capo tecnico, titolare)? Dopo un rinnovo serve un nuovo
audit? I presidi "non trovati" il capo tecnico li elimina a mano dal
registro (oggi sì): va bene?

Appuntamento fissato dalla Segreteria (F10.3, js/41-appuntamenti-
segreteria.js; sql/43-appuntamento-segreteria ESEGUITO il 30/10, richiede solo
07). Con sql/43:
- QUALI INTERVENTI (scelta dichiarata, transizione sicura): l'obbligo
  dell'appuntamento (ordini_lavoro.appuntamento_richiesto) lo mette il
  DATABASE quando nasce l'intervento (trigger
  trg_ordini_lavoro_appuntamento): sì per la manutenzione ordinaria
  programmata ('ordinario_programmato'), da pianificare o pianificata,
  creata da titolare, capo tecnico, segreteria o rappresentante; no per
  su chiamata, straordinari, corsi, interventi creati da un tecnico e
  interventi nati già completati. Gli interventi che esistono quando si
  esegue sql/43 NON si toccano: il tecnico li vede come oggi. Titolare,
  capo tecnico e segreteria mettono o tolgono l'obbligo su un intervento
  aperto dalla finestra dell'intervento (box mo-appuntamento, "Serve
  l'appuntamento" / "Non serve l'appuntamento" con motivo; RPC
  imposta_appuntamento_richiesto).
- FLUSSO: il capo tecnico pianifica come oggi (data indicativa e
  tecnico: dashboard, Piano mensile, finestra intervento); l'intervento
  compare nella lista "📞 Appuntamenti da fissare"
  (caricaAppuntamentiDaFissare) della dashboard della SEGRETERIA
  (seg-appuntamenti), del CAPO TECNICO come "⏳ Da confermare"
  (ct-appuntamenti, con "📞 Fissa appuntamento" e "Apri intervento") e
  del TITOLARE
  (tit-appuntamenti). Nella lista: cliente, data indicativa (rossa se
  passata), tecnico, sede, referente con telefono cliccabile, motivo del
  ritorno. "📞 Fissa appuntamento" (segreteria, capo tecnico e titolare;
  il capo tecnico per decisione di Erika del 29/10, anche dalla finestra
  dell'intervento; finestra
  m-fissa-appuntamento, id fap-): giorno e ora esatti, con chi ha parlato
  (precompilato col referente), quando (data e ora della telefonata,
  predefinita adesso), note per il tecnico; chi = utente collegato. Avvisi
  se il giorno è diverso dalla data indicativa (l'intervento si sposta a
  quel giorno e resta allo stesso tecnico) e se il tecnico ha altri
  interventi quel giorno. RPC fissa_appuntamento_intervento: mette anche
  data_pianificata = giorno fissato (lo stato non cambia).
- IL TECNICO (regola nel DATABASE, policy restrittive di sql/43; le
  policy di sql/09 non si toccano): un intervento che chiede
  l'appuntamento, da pianificare o pianificato, con una data, ma senza
  appuntamento fissato per QUELLA data, per il tecnico non esiste
  (dashboard, calendario, tendina e scheda di "Esegui intervento"); non
  può nemmeno modificarlo. Con l'appuntamento lo vede con l'ora esatta
  ("ore 09:30" in dashboard, "📞 ore 09:30 (appuntamento con il cliente)"
  nel calendario, nella tendina, e la card "📞 Appuntamento con il
  cliente" nella scheda). Completati, annullati e interventi senza data
  (tornati in coda) restano come oggi; chiusura e "Non ho potuto
  completare" funzionano come prima (provati in locale).
- DI NUOVO ALLA SEGRETERIA: appuntamento_fissato è vera solo se il giorno
  fissato è uguale alla data dell'intervento. SCELTA DICHIARATA (va bene
  per il controllo): se la data torna al giorno fissato l'appuntamento
  torna valido da solo, con l'ora fissata allora (stesso giorno
  concordato con il cliente); per far richiamare il cliente si usa
  "Rimanda alla segreteria". Se il capo tecnico sposta
  la data (da qualunque pagina; trascinando nel calendario settimanale e
  salvando la finestra intervento il sito chiede prima conferma, nella
  finestra del calendario c'è l'avviso) l'appuntamento non vale più e
  torna nella lista con il motivo
  ("Data cambiata ... Richiamare il cliente"). Richiesta di modifica del
  tecnico di data, orario o rinvio APPROVATA dal capo tecnico o dal
  titolare (trigger trg_richieste_modifica_odl_appuntamento): torna alla
  segreteria con il testo della richiesta. "↩️ Rimanda alla segreteria"
  (titolare, capo tecnico, segreteria; motivo obbligatorio; RPC
  rimanda_appuntamento_segreteria), per esempio quando il cliente chiama
  o scrive dal portale per spostare: la segreteria può anche usare
  direttamente "Cambia appuntamento". Il tecnico non può spostare da solo
  un appuntamento fissato (messaggio: usa "Richiedi modifica"). Il
  "non completato" lo rimette in coda senza data con il motivo.
- STORICO: ordini_lavoro_appuntamenti (fissato, rimandato, data cambiata,
  richiesta approvata, obbligo messo/tolto; chi con nome e ruolo copiati,
  quando), in fondo al box della finestra intervento.
- Etichette per chi pianifica: "📞 09:30" / "⏳ Da confermare" sugli
  interventi del calendario settimanale e della lista "Da pianificare"
  (dashboard capo tecnico), del calendario team e del Piano mensile; riga
  nella finestra del calendario (m-cal-edit).
- PORTALE CLIENTI (decisione di Erika del 29/10): portale_ticket
  (sql/13) ridefinita in sql/43 con appuntamento_ora ("09:30") per
  l'intervento collegato alla richiesta, SOLO se l'appuntamento è fissato
  per quella data; in "Le mie richieste" (js/02 portaleCaricaTicket) si
  legge "📅 venerdì 30 ottobre 2026 · ore 09:30" al posto della fascia.
  Data cambiata o appuntamento non fissato: data e fascia come prima. Il
  rollback rimette esattamente la funzione di sql/13 (permessi
  invariati, anche anon).
Senza sql/43: nessuna lista, nessun box, il tecnico vede tutto come prima
(provato in locale anche dopo il rollback, che riporta lo schema identico).
Corretto nello stesso giro (anche senza sql/43): la dashboard del tecnico
calcolava "oggi" con toISOString (UTC) e in Italia la sezione "Oggi"
restava vuota (gli interventi di oggi finivano nella settimana); il
calendario del tecnico perdeva l'ultimo giorno del mese; nel calendario
settimanale del capo tecnico ogni colonna portava la data del giorno
prima (trascinando su martedì si pianificava lunedì). Ora date in ora
locale (dataLocaleISO). Restano con toISOString, da controllare in una
task a parte: calendario team (js/05 loadCalendarioTeam), calendario
generale (js/12 loadCalendario), dashboard segreteria e titolare.
Domande per Toli: va bene che l'appuntamento valga solo per la
manutenzione ordinaria programmata nata dopo sql/43 (gli interventi già
pianificati restano visibili al tecnico senza appuntamento)? Va
segnato d'ufficio anche qualche intervento già esistente (es. le
manutenzioni programmate ancora da pianificare)? (Risposte di Erika del
29/10 nel punto 8 dei Moduli da costruire: capo tecnico che fissa e ora
nel portale FATTI; promemoria al cliente da costruire a parte.)

Corsi e visite assegnando un tecnico; chiamate urgenti (F22.6, 21/12,
js/178-corsi-tecnico-intervento.js, NESSUN SQL; regola di Erika: nessun
blocco nuovo, quindi come F19.9 SOLO avviso giallo e conferma, anche per gli
obblighi di legge; il trigger del piano «obblighi di legge = errore» NON è
fatto, domanda per Toli/Erika):
- Corsi richiesti dall'intervento, calcolati nel sito: presidi della SEDE
  (impianti; senza sede nessun presidio) con CORSI_PER_PRESIDIO
  (evacuatore_fumi → lavori_quota) e PAROLE_PRESIDI_PERTINENTI (riserva
  idrica, vasca di accumulo, serbatoio, cisterna nell'ubicazione o nel modello
  SOLO di pompa_antincendio e sprinkler → spazi_confinati); parole intere
  (regexParolaCorso di js/95) SOLO in note per il tecnico, materiali e note
  operative dell'intervento: PAROLE_CORSI_SERVICE (le stesse più evacuatore,
  lucernario, lavori in quota → lavori_quota) e
  corsi_catalogo.parole_preventivo (sql/156: PLE, ponteggio, gru…). Così un
  estintore nel «Locale serbatoio gasolio» non chiede niente (correzione del
  controllo del 21/12). Solo corsi attivi per le persone.
- Tecnico: documenti_team_subappalti in vigore (sql/32) validi alla data
  dell'intervento; visita idoneita_sanitaria scaduta o «non idoneo»
  (idoneita_persone di sql/153) sempre, visita non registrata solo se
  l'intervento chiede un corso. Ruoli: titolare, segreteria, capo tecnico.
- Dove: avviso giallo #mo-corsi-avviso sotto il tecnico della finestra
  intervento (openEditOdl avvolta, cambio di tecnico, cliente, sede o data) e
  #ce-corsi-avviso nella finestra del calendario (apriEditOdlCal); conferma
  «Assegnarlo lo stesso?» in saveOdl, salvaEditOdlCal, ctDrop (prima della
  conferma di js/41 e di quella di js/03; con Annulla nessuna altra domanda),
  schedulaOdl, riprogrammaOdlPiano, schedulaRipartenzaPiano, aggiornaOdlPiano
  («Cambia tecnico» del Piano: con Annulla la tendina torna al tecnico di
  prima), pianificaDaTicket, creaInterventoGaranzia (js/42). Solo se il
  tecnico cambia o l'intervento è nuovo. Il riquadro di m-odl si svuota a
  ogni apertura (setModalMode avvolta); doppio tocco su «Crea intervento» =
  il secondo si ignora finché il primo non ha finito (una conferma, un
  intervento). Calendario in sola lettura: avviso senza «Puoi assegnarlo lo
  stesso».
- Chiamata urgente: già coperta da sql/43 e sql/50: il capo tecnico fissa
  l'appuntamento con «📞 Fissa appuntamento» e in «Con chi hai parlato» scrive
  chi ha confermato al telefono; il tecnico la vede subito. Nessuna
  prenotazione dal portale (D12).
- Guide info-ct-73, info-seg-76. Prova test/corsi-tecnico-intervento.spec.js
  (capo tecnico a 390 px, segreteria, tecnico e rappresentante da console):
  TUTTO OK il 21/12 su una copia di f2110_base; smoke di segreteria, capo
  tecnico e tecnico TUTTO OK.

Guasti e chiamate (F22.7, 21/12, js/05, js/46, js/58; sql/362 DA ESEGUIRE per
l'avviso urgente e l'accettazione scritta; regola di Erika: solo conferme):
- Una richiesta del cliente di tipo segnalazione o intervento è una chiamata.
  Tempi dalla priorità (dal giorno di arrivo): urgente in giornata, alta 1
  giorno lavorativo, normale 3, bassa nessuna (calcolati nel sito). Riga
  «⏱️ Intervento entro il …» nelle liste; riquadro CHIAMATA nella finestra.
- Prezzi: contratto di manutenzione in vigore = l'intervento su chiamata si
  fattura a parte ai prezzi del contratto (resta «fuori contratto» nel buono,
  regola c di js/42); senza contratto = listino e accettazione scritta prima
  di partire, salvo urgenza («✍️ Registra accettazione scritta», con sql/362).
- «✅ Crea ordine di lavoro e pianifica»: conferme per data oltre la scadenza,
  listino senza accettazione (non per le urgenti, con sql/362), richiesta con
  già un intervento. Poi «📞 Fissa appuntamento» dal riquadro: senza
  appuntamento il tecnico non vede l'intervento (sql/50).
- Avviso urgente «🔴 Chiamata urgente» al capo tecnico quando una chiamata
  diventa urgente (database, sql/362); «Chiamate urgenti o in scadenza da
  pianificare» in Cosa tocca a me del capo tecnico (anche senza sql/362).
- Guide info-ct-74, info-seg-77. Prova test/guasti-chiamate.spec.js.

Reperibilità (F22.8, 21/12, js/05, js/42, js/43, js/58; sql/363 DA ESEGUIRE per turni,
reperibile e avviso; regola di Erika: nessun blocco nuovo):
- Turni (turni_reperibilita): titolare e capo tecnico con «📟 Turno di reperibilità»
  nel Calendario team; segreteria e tecnico li leggono (il tecnico nel suo calendario).
- Chiamata fuori orario = segnalazione o intervento arrivato prima delle 8, dalle 17,
  sabato, domenica o festivi: il database sceglie il reperibile del turno e gli manda
  l'avviso urgente «📟 Chiamata fuori orario» (senza turno al capo tecnico).
- Maggiorazione nel buono (piano del titolare): costo operaio × maggiorazione notte,
  sabato o festivo (Regole, dal consulente del lavoro) ÷ 0,71; l'uscita fuori orario
  mai sotto D × 1,5 (D della sede); riga nella bozza della fattura, spuntata solo per gli
  interventi su chiamata (per la manutenzione programmata con ora di inizio fuori orario solo
  avviso e riga non spuntata). Anche senza sql/363.
- NON FATTO: chiamata al telefono registrata dalla segreteria il giorno dopo con l'ora
  vera (oggi conta l'ora in cui si registra), tempo di intervento dal contratto.
- Guide info-ct-75, info-seg-78, info-tec-38. Prova test/reperibilita.spec.js.

Buono, fattura e ripartenza del ciclo (F22.9, 21/12, js/01, js/02, js/11, js/42, js/43, js/55, js/179; sql/364 DA
ESEGUIRE solo per il registro del portale; regola di Erika: nessun blocco nuovo, nessun importo cambia da solo; T3):
- Esiti del tecnico fuori dall'audit: «❓ Non trovato sul posto» e «🚫 Inaccessibile» in «Stato dopo verifica» (avviso
  giallo). Il presidio prende lo stato e il testo delle note, NON le date (non è controllato), niente scheda nello storico.
  Nel buono (riquadro e PDF del cliente) «Presidi non controllati» con il testo: è lo stato di oggi del registro, finché
  un controllo nuovo non lo rimette a posto.
- Riga da fatturare dal buono (js/179, riquadro «💶 Riga da fatturare» per chi vede i prezzi, righe nella bozza di js/43):
  controlli dei presidi controllati nell'intervento per tipo × prezzo del contratto in vigore (prezzo per controllo di
  canone_dettaglio, sql/361, o voce del preventivo del contratto che parla del controllo di quel tipo), altrimenti
  prodotto del catalogo con la fascia attiva (prezzo cliente con contratto / non cliente), mai lo storico; senza prezzo
  riga non spuntata. Diritto di uscita della sede (calcolaUscita dai km, come F22.8) o, con il giro fisso del contratto e
  la manutenzione programmata, la visita programmata di zona (quota di giro); sede senza km = minimo, non spuntata.
  Attesa (quarti d'ora oltre i minuti compresi) e spese di accesso proposte non spuntate; ricambi = righe dei DDT. «Visita
  minima»: riga calcolata che porta il totale delle righe spuntate alla visita minima della sede, ricalcolata a ogni
  modifica finché non si scrive un prezzo o si cambia la spunta (20 km, 28 min, non cliente, 2 controlli a 5,20 = 10,40 +
  80 = 90,40 → 9,60 → 100 €). Contratto a canone o misto con manutenzione programmata: tutto proposto non spuntato.
  Manodopera non spuntata se i controlli sono già a prezzo per presidio. Diciture per il cliente: «Diritto di uscita
  (viaggio e mezzo)», «Diritto di uscita: visita programmata di zona (viaggio compreso)», «Visita minima»; avviso giallo
  nella bozza con pavimento, fascia, quota di giro, integrazione (paroleInterneTesti di js/144). Provvigione per riga:
  quella di sql/123 all'incasso (le righe «Diritto di uscita…» non ne hanno).
- Buono non chiuso alle 20 (Cosa tocca a me, calcolo al caricamento, niente pg_cron): tecnico dopo le 20 «🌙 Sono passate
  le 20: buoni di oggi ancora da chiudere» (interventi pianificati di oggi suoi); capo tecnico «🌙 Buoni non chiusi ieri
  dai tecnici» (dal giorno lavorativo prima a ieri) con l'elenco (m-buoni-non-chiusi).
- Ripartenza: come F10.4 (prossimo controllo = data + periodicità, ciclo del mese eseguito, il prossimo nel Piano).
- Portale: «📒 Registro dei controlli» (PDF) con sql/364.
- NON FATTI (da rimettere in fila): cartellino del fuori servizio, proposta di sostituzione al rappresentante, estintore
  sostitutivo e ritiro per revisione con DDT di ritiro e rientro, firma differita via email (accettato dopo 5 giorni
  lavorativi), differenze dei presidi al commerciale e al rappresentante (11.6), tempi obbligatori (fatti in F22.13), foto per
  singolo presidio. Offline: il salvataggio del tecnico usa le stesse richieste di prima (coda di F15.11).
- Guide info-tec-39, info-ct-76, info-seg-79. Prova test/buono-fattura-ripartenza.spec.js.

Fuori contratto → richiesta al venditore (F22.10, 21/12, js/180 con agganci in js/42 e js/17; sql/365 DA ESEGUIRE;
regola di Erika: nessun blocco nuovo):
- Nel buono (ms-buono), sotto «Lavori fuori contratto», riquadro «📨 Richiesta al venditore» per titolare, capo tecnico e
  segreteria quando ci sono lavori fuori contratto o anomalie del tecnico. «📨 Manda al venditore»: finestra con i lavori
  (spuntati quelli nuovi: presidi in più, da sostituire o riparare, straordinario, materiale fuori contratto; non spuntati
  quelli della fattura dell'intervento: senza contratto, fuori periodo, tipo, fuori orario), nota facoltativa. Nasce un
  progetto in BOZZA per il venditore del cliente (clienti.rappresentante_id), come il lavoro extra di sql/38, con le note e
  le foto del tecnico; avvisi al venditore e ad Acquisti (prezzo). Doppio tocco = una richiesta. Cliente senza venditore:
  avviso giallo, nessun bottone. Il buono poi dice «✅ Mandata a …» con lo stato; «📂 Apri il progetto» solo al titolare
  (la segreteria non ha la pagina dei progetti, il capo tecnico non li legge).
- Il venditore trova il progetto tra le Bozze (bollino «🧾 Dal buono»), nella scheda il riquadro «🧾 Dal buono di lavoro»
  con anomalie e foto del tecnico; lo completa e lo manda avanti come ogni progetto (nessun passaggio cambiato).
- NON FATTO: la richiesta dall'audit (solo dal buono); la proposta di sostituzione dei presidi (F22.9, non fatti).
- Guide info-ct-77, info-seg-80, info-rap-68. Prova test/fuori-contratto-venditore.spec.js.

Giri per zona con riconferma (F22.11, 21/12, js/181 con agganci in js/08 e js/41, decisione in js/60; sql/366 DA ESEGUIRE;
regola di Erika: nessun blocco nuovo; D12: riconferma al telefono o per mail, il cliente non sceglie dal portale):
- Piano mensile (titolare e capo tecnico): riquadro «🚐 Giri per zona» in alto (sotto «Controlli scaduti da ripianificare»,
  se ci sono) con i giri del mese (giorno, zona e comune,
  tecnico, clienti, 🟢 verde / 🟡 giallo, stato, scadenza della riconferma) e «➕ Nuovo giro». Il giro: giorno, mezza
  giornata, zona (Z1-Z5 delle sedi o altra etichetta), comune, tecnico, km del percorso reale (tutto il giro), pedaggi,
  giro fisso, note.
- Conto (uguale nel sito e nel database): costo della giornata = tecnico + mezzo (metà con la mezza giornata) + km ×
  costo al km + pedaggi + pasto + 6 € per buono, contro il fatturato previsto dopo le provvigioni. Verde se almeno 4
  clienti e fatturato ≥ costo ÷ 0,71 (Regole); altrimenti giallo. 10 km, 6 clienti per 240 € = giallo; con 4 clienti
  dalla lista di attesa (400 €) = verde.
- Clienti del giro = interventi (tappe): «➕ Aggiungi dalla lista di attesa» (interventi da pianificare o pianificati della
  stessa zona o dello stesso comune, non in un altro giro; fatturato proposto = canone ÷ uscite del contratto o quota di
  giro, provvigione proposta 10% ai clienti con contratto e venditore). L'intervento prende giorno e tecnico del giro (con
  l'appuntamento da fissare come sempre, «📞 Fissa appuntamento» nella riga). Scadenza della tappa = primo controllo del
  registro dei presidi o fine del contratto (avviso giallo se il giro è oltre). Togliere un cliente non sposta
  l'intervento.
- Giallo: avviso con i rimedi (lista di attesa, mezza giornata, spostare entro la prima scadenza, non cliente entrato a
  quota di giro: D intero o data nuova scritta nella sua accettazione; al cliente con contratto mai D intero per il giro).
- Riconferma (segreteria, anche capo tecnico e titolare): il giorno lavorativo prima entro le 12, in dashboard «🔁 Giri da
  riconfermare» (in ritardo in rosso). Per ogni cliente «✅ Il cliente conferma» / «❌ Rinuncia» con chi ha risposto; poi
  «🔁 Riconferma il giro» (solo conferme, mai blocchi): verde = ✅ confermato; giallo = ⏸️ aspetta il titolare e decisione
  «🚐 Giro giallo alla riconferma» nella pagina Decisioni (✅ Approva con il motivo = parte; ❌ Rifiuta = da spostare, il
  giorno lo sceglie l'ufficio: finché non salva il giorno nuovo la riconferma è rifiutata «Il titolare ha detto di spostarlo:
  scegli prima il giorno nuovo», anche alzando il fatturato) o dalla finestra del giro («✅ Il giro parte» / «📅 Sposta» con
  il giorno). Un giro passato dal titolare (richiede_titolare) resta suo finché non preme ✅ Approva, anche dopo ❌ Rifiuta:
  riempito fino al verde, con il giorno cambiato (la decisione aperta resta aperta, il testo dice «Giorno cambiato dal … al
  …») o annullato e rifatto con gli stessi interventi, la riconferma NON lo conferma: aggiorna o riapre la decisione («ora
  VERDE»). I giorni rifiutati restano rifiutati anche tornandoci (giorni_rifiutati). Nessun blocco sulle modifiche delle
  tappe. Nessun giro
  giallo diventa confermato senza il titolare (le tabelle le scrivono solo le funzioni). Un giro confermato dalla
  riconferma che diventa giallo dopo una modifica (rinunce, tappe tolte) torna da riconfermare; il giorno cambiato rimette
  sempre la riconferma.
- NON FATTO (da decidere): «non parte» vuol dire stato del giro, non nasconde gli interventi al tecnico; giri fissi
  bimestrali generati da soli dal calendario del contratto (oggi si spunta «giro fisso» e il calendario si legge nella
  tappa); km del percorso calcolati dalle mappe (si scrivono); invio di mail o SMS di riconferma (D12: telefono o mail
  dell'ufficio, fuori dal gestionale).
- Guide info-ct-78, info-seg-81, info-tit-153. Prova test/giri-zona.spec.js.

Casi dell'uscita (F22.12, 22/12, js/182 con agganci in js/11, js/41, js/42, js/43; sql/367 DA ESEGUIRE; regola di
Erika: nessun blocco nuovo sui flussi di prima, solo conferme; nessun importo cambia da solo):
- Tecnico, passo Chiusura: riquadro «🚐 Casi dell'uscita» (solo con sql/367 e intervento completato): attesa (inizio e
  fine, con i quarti d'ora oltre i minuti compresi delle Regole: 9:00-9:40 = 2 quarti), «👥 Eravamo in due» (motivo),
  «🅿️ Spesa di accesso imprevista» (tipo, euro, «📷 Foto della ricevuta» = foto del buono segnata ricevutaAccesso, al
  caricamento la didascalia ricomincia sempre con «🧾 Ricevuta spesa di accesso» anche se il tecnico la cambia; il buono
  la riconosce dall'inizio della didascalia), «↩️ È un ritorno» (causa da lista: del cliente o nostra), «🔩 Esito: sostituito ricambio» (voci con
  quantità). Mancanze = conferme; con «sostituito ricambio» senza voci il buono non si chiude: OK toglie l'esito, Annulla
  torna ai ricambi (il database rifiuta comunque la scheda senza voci).
- Database (trigger): secondo tecnico la prima volta = costo TOLI e tecnici minimi della sede a 2; spesa = riga nelle
  note della scheda accesso della sede (gli euro della sede li scrive l'ufficio); ritorno = mezzo assegnato al tecnico.
  Dopo il salvataggio corregge solo il titolare.
- Buono (ms-buono): riquadro «🚐 Casi dell'uscita», «📄 Lettera di adeguamento» (secondo tecnico la prima volta, chi vede
  i prezzi: diritto di uscita della sede con 1 e con 2 tecnici, modello lettera_adeguamento_tecnici).
- Bozza della fattura: attesa a quarti d'ora (costo orario ÷ 0,71, spuntata se oltre i compresi), spesa di accesso a
  costo ÷ 0,71 (spuntata se il contratto ha la clausola spese_accesso, ma mai in automatico se la sede ha spese fisse già
  nel diritto di uscita: allora resta l'avviso di F22.9 nella nota), secondo tecnico (ore × costo orario ÷ 0,71, non
  spuntato la prima volta), ricambi da prezzare (non spuntati), urgenza in giornata (richiesta urgente arrivata il giorno
  dell'intervento) = diritto di uscita × 1,5 (non con la maggiorazione fuori orario spuntata), ritorno del cliente = D
  intero spuntato con avviso «avvisa il cliente», ritorno nostro = nessuna riga spuntata (la riga descrittiva resta),
  tutti i presidi non trovati o inaccessibili = uscita a vuoto (diritto di uscita spuntato e avviso), addebiti decisi dal
  titolare sullo stesso intervento (annullamento con meno di 24 ore, uscita a vuoto) come righe spuntate, salvo già in
  una fattura attiva dello stesso cliente con la stessa descrizione.
- Annullamento: finestra dell'intervento, riquadro dell'appuntamento fissato, «🚫 Il cliente annulla l'appuntamento» con
  il Motivo (titolare, capo tecnico, segreteria); ore dal database; meno di 24 = da decidere, altrimenti gratis; poi
  l'intervento torna alla segreteria. Titolare: «🚫 Appuntamenti annullati…» in Cosa tocca a me apre la finestra delle
  uscite a vuoto (m-uscite-vuoto) con la sezione degli annullamenti e l'importo proposto (diritto di uscita della sede o
  quota del giro fisso), anche per le uscite a vuoto. Uscita a vuoto proposta anche con «Sede chiusa» e «Accesso negato».
  Spostamenti con poco preavviso (controllo KO del 22/12): il database (trigger su ordini_lavoro) segna da decidere anche
  l'appuntamento fissato spostato, rimandato, tolto, «non serve più», annullato, cancellato davvero, con lo stato
  riaperto senza buono (l'uscita verso completato o in corso non conta: «Esegui intervento» mette lo stato prima del
  buono; un buono salvato subito dopo dallo stesso utente rende la riga «gratis») o con la data
  cambiata a meno di 24 ore (ore
  sull'appuntamento di prima), da chiunque tranne il tecnico; la registrazione dell'annullamento guarda anche lo storico.
  La lista del titolare dice «annullato dal cliente» o «spostato o tolto», chi e il motivo; «Decisi negli ultimi 60
  giorni» con «✏️ Cambia decisione» (conferma se la visita è già in una fattura emessa). Riga in fattura: «Visita
  addebitata: appuntamento del GG/MM/AAAA alle HH:MM annullato|spostato con meno di N ore di preavviso».
- Ritorni: «↩️ Ritorni per causa nostra negli ultimi 30 giorni» in Cosa tocca a me di titolare e capo tecnico, finestra
  m-ritorni per tecnico e mezzo (ritorni_conteggio).
- NON FATTO: consegna di soli materiali (riga trasporto nel giro, fuori giro D, corriere); aggiornamento degli euro della
  scheda accesso (solo nota); invio della lettera di adeguamento (si scarica il PDF); avviso al cliente del ritorno a suo
  carico (solo avviso nella bozza); nessun avviso alla segreteria PRIMA di spostare un appuntamento a meno di 24 ore (lo
  vede il titolare dopo).
- Guide info-tec-40, info-ct-79, info-tit-154, info-seg-82. Prova test/casi-uscita.spec.js.

Buono di lavoro, fattura e ripartenza del ciclo (F10.4, js/42-buono-
lavoro.js; sql/44-prezzi-contratto ESEGUITO il 30/10, richiede 07 e 40; non
richiede 41 né 43, li usa se ci sono). Comprende anche la 10.5 della
roadmap (scadenze e ripartenza).
- BUONO DI LAVORO = la scheda di lavoro del tecnico (schede_lavoro, js/11,
  nessun campo nuovo) + i DDT dell'intervento (ddt.odl_id o
  ddt.scheda_lavoro_id). Box "🧾 Buono di lavoro" nella finestra della
  scheda (m-scheda, ms-buono: workflow, Documenti, per tutti i ruoli che
  la aprono) e sezioni nuove nel PDF "📋 Rapporto" (js/04 chiama
  sezioniBuonoLavoroPDF): contratto (periodo, in vigore/scaduto/non
  rinnovato), DIFFERENZE PRESIDI per tipo (previsti dal contratto,
  presidi_contratto di sql/40, contro i trovati dell'audit di
  quell'intervento se c'è, sql/41, altrimenti il registro presidi
  attuale; presidi "non trovati" dell'audit), LAVORI FUORI CONTRATTO,
  MATERIALE dei DDT con l'origine dei prezzi, FATTURAZIONE (stato del
  workflow; "Crea DDT" non compare su una scheda fatturata). Il PDF che
  va al cliente riporta SOLO i fatti tecnici: differenze dei presidi con
  il contratto (se il cliente ha un contratto) e "Presidi da sostituire,
  ricaricare o riparare"; niente diciture commerciali (senza contratto,
  fuori periodo, prezzo del catalogo...), niente DDT né prezzi, così esce
  uguale chiunque lo stampi (correzione del controllo). Il PDF ora
  esclude i presidi eliminati e stampa sempre il riquadro dello
  straordinario (prima spariva se la pagina era piena).
- REGOLA "FUORI CONTRATTO" (scelta dichiarata, nessun dato nuovo):
  a) cliente senza contratto (nessuna riga in clienti_periodicita);
  b) intervento fuori dal periodo del contratto (prima dell'inizio, dopo
  la fine, non rinnovato); c) tipo diverso da manutenzione ordinaria
  programmata (su chiamata, straordinario, corso); d) presidi in più
  rispetto al contratto, per tipo; e) presidi controllati in
  quell'intervento (data ultimo controllo = data della scheda) rimasti in
  anomalia, scaduti o fuori servizio (sostituzione, ricarica, riparazione
  da preventivare); f) straordinario richiesto dal tecnico (campo già
  esistente); g) righe dei DDT senza voce nel preventivo del contratto
  (solo per chi vede i prezzi e se il preventivo è collegato). I presidi
  in meno sono solo "differenze" (adeguamento del contratto).
- PREZZI DAL PREVENTIVO DEL CONTRATTO (nel DDT, m-ddt, box
  ddt-contratto-box; solo ruoli che vedono i prezzi, RUOLI_PREZZI di
  js/14): preventivi_voci NON ha un collegamento a prodotti_catalogo,
  quindi la voce corrisponde a una riga se la descrizione è uguale
  (senza maiuscole, accenti, punteggiatura) oppure se la descrizione
  della voce contiene il codice del prodotto (almeno 3 caratteri). Una
  riga presa dal catalogo con voce corrispondente prende il prezzo della
  voce; senza, resta il prezzo del catalogo come oggi. In più "Aggiungi
  una voce del contratto" e "Applica i prezzi del contratto"; accanto a
  ogni riga "📄 prezzo del contratto" / "⚠️ nel contratto € X" / "fuori
  contratto". Il prezzo resta modificabile a mano. Nessun dato salvato
  in più (l'origine si ricalcola). Le voci le dà la RPC
  prezzi_contratto_cliente (sql/44: titolare, segreteria, contabile,
  commerciale, rappresentante solo i suoi clienti; prezzo di vendita,
  MAI il costo): oggi le voci le leggono solo il titolare e il
  commerciale autore. Senza sql/44: il titolare vede i prezzi del
  contratto (lettura diretta), la segreteria legge "voci non ancora
  leggibili per il tuo ruolo", prezzi dal catalogo come prima. Primo
  passo del modulo "Listini per cliente" (punto 1 dei Moduli): per un
  cliente con contratto il listino è il preventivo del contratto.
  "📦 Crea DDT per l'intervento" dal buono (titolare, segreteria, capo
  tecnico): DDT con cliente, intervento e causale già messi.
- FATTURA: il modulo Fatture non c'è. Scelta dichiarata: buono e DDT
  arrivano pronti e segnati "da fatturare" con il workflow che esiste
  (firmata → approvata → inviata → da fatturare → fatturata). Nelle card
  del workflow (decoraWorkflowBuoni) DDT collegati con importo e avvisi
  rapidi di fuori contratto; in Documenti accanto a ogni DDT lo stato del
  buono collegato ("Buono: Da fatturare/Fatturata"; js/10 aggiunge gli
  attributi data-ddt-*). Il vincolo "senza buono non si emette fattura"
  sarà del modulo Fatture (decisione già presa, Fase 3 del modulo).
  Da F11.1 (con sql/45): la bozza di fattura nasce solo da una scheda di
  lavoro e ne riprende le righe (vedi Moduli da costruire, punto 2); nel
  box Fatturazione del buono la riga ms-buono-fattura mostra la bozza o
  "Crea bozza fattura".
- RIPARTENZA DEL CICLO: box "🔁 Controlli scaduti: da ripianificare"
  nella dashboard del capo tecnico (ct-ripartenza, prima di "Interventi
  periodici del mese") e in testa al Piano mensile del mese corrente
  (titolare e capo tecnico; id rip-d-/rip-t-<cliente>). Ci finisce un
  cliente con: controlli del piano (cicli_pianificati 'pianificato'
  senza intervento) degli ULTIMI 12 MESI prima del mese corrente, non
  seguiti da una manutenzione programmata completata; oppure presidi con
  prossimo controllo scaduto o entro 30 giorni (fisso, come la dashboard
  standard), se il cliente non ha già controlli nel piano del mese
  corrente. Escluso chi ha già una manutenzione ordinaria programmata
  aperta (da pianificare o pianificata). Schedulando ("+ Schedula
  intervento" della dashboard, che apre la finestra intervento, o
  "✅ Schedula" del Piano mensile) si collegano all'intervento i controlli
  del piano del cliente con le stesse regole del box: ultimi 12 mesi,
  solo i mesi DOPO l'ultima manutenzione programmata completata, fino al
  mese dell'intervento (quelli più vecchi o già coperti restano
  com'erano, non diventano "eseguito"). Alla chiusura
  diventano "eseguito" (trigger sql/17) e con sql/43 l'intervento va alla
  segreteria per l'appuntamento (F10.3). Corretto nello stesso giro:
  "+ Schedula intervento" del box "Interventi periodici del mese"
  (creaOdlDaCiclo) non collegava i controlli all'intervento, che
  restavano "da schedulare" anche dopo la chiusura; ora collega SOLO
  quelli di quel mese, come "Schedula" del Piano mensile (schedulaOdl).
  In Documenti lo stato del buono accanto ai DDT si legge a blocchi di
  100 id.
Provato in locale (dump + 28-43 + 44 e senza 44, rollback identico allo
schema di prima) con i ruoli veri: capo tecnico schedula dalla dashboard
e dal Piano mensile → segreteria fissa l'appuntamento → tecnico chiude
con audit e senza → segreteria apre il buono, crea il DDT con i prezzi
del contratto, approva e passa a fatturazione → contabile vede "Da
fatturare" e segna "Fatturata" → alla scadenza dei presidi il cliente
torna nel box del capo tecnico.
Domande per Toli: va bene la regola "fuori contratto" (in particolare:
"su chiamata" è sempre fuori contratto? un cliente senza contratto è
tutto a consuntivo?); la corrispondenza voce-prodotto per descrizione
basta o serve un collegamento vero voce↔prodotto (colonna nuova su
preventivi_voci, con il modulo Listini)?; il PDF del buono che va al
cliente deve mostrare i prezzi?; 30 giorni di preavviso fissi o in
Impostazioni?; i controlli del piano rimasti indietro di più di 12 mesi
vanno segnati "saltato"?; serve il box della ripartenza anche nella
dashboard del titolare?

"Cosa tocca a me" in cima alle dashboard (F12.1, js/46-cosa-tocca-a-me.js,
nessun SQL): sotto il saluto di ogni dashboard (titolare/informatico,
segreteria, capo_tecnico, commerciale, rappresentante, tecnico,
ingegnere, contabile; contenitori `tam-<ruolo>` in index.html) un
riquadro compatto con il CONTEGGIO di ogni cosa da fare del ruolo, righe
a zero nascoste, "Niente da fare 🎉" se non c'è nulla, prime 6 righe e
"Mostra altre". Ogni riga porta al box della dashboard (scorre e lo
evidenzia; se il box è vuoto apre la pagina) o alla pagina giusta; con
una sola commessa apre direttamente la commessa. Scelta: REGISTRO DELLE
FONTI. Ogni cosa da fare è una fonte `registraFonteToccaAMe({ id, ruoli,
icona, titolo, conta, vai, livello, priorita, tipo })`; `conta` usa le
verifiche dei moduli (verifica*Disponibili) e le stesse regole dei box,
con richieste count/head dove si può, e restituisce null se la fonte non
è attiva (SQL non eseguito, errore): la riga si salta senza errori. Chi
aggiunge un modulo con una cosa da fare aggiunge una fonte (dal suo file
caricato dopo js/46). Al massimo 4 fonti lette insieme, righe disegnate
man mano. Si aggiorna con ↻, tornando alla Dashboard dal menu e da solo
dopo un'azione che ricarica uno dei box riassunti (non con il refresh
automatico dei ticket ogni 60 s). Contenuto per ruolo (roadmap Fase 12):
titolare = preventivi da controllare, lead dal sito, anticipi non
accreditati, interventi e materiali in ritardo, contratti in scadenza,
audit, appuntamenti da fissare, schede da approvare, bozze di fattura,
insoluti, documenti team; in fondo come dati "commesse aperte per stato"
e "fatturato del mese" (performance squadre: resta nella commessa, non è
una cosa da fare). Rappresentante = preventivi da far approvare, anticipi
da ricordare, commesse da ordinare (passo 7), lead, progetti da
integrare, sede del cantiere, lavori extra, contratti da rinnovare,
materiali in ritardo, audit, insoluti. Commerciale (acquisti) = progetti
da preventivare, consumabili e noli da procurare, richieste ai fornitori
in attesa, ordini in ritardo, lavori extra. Capo tecnico (Capo Operativo
e Responsabile Service) = da pianificare (di cui da riprogrammare; con
sql/357, F22.1, anche "ultimi 7 giorni: N" per motivo), in
ritardo, richieste di modifica, commesse da esaminare (passo 8),
cantieri da avviare e in corso, giornale da compilare (giorni di
squadra degli ultimi 7 giorni senza giornale; servono sql/35 e 37),
materiali in ritardo e in arrivo (7 giorni), lavori extra, audit,
controlli da ripianificare, periodici del mese, ticket (con sql/358, F22.2,
anche "Reclami dei clienti senza prima risposta"; con sql/359, F22.3, dal reclamo
«🛡️ Crea intervento in garanzia», senza fattura; con sql/360, F22.4,
"Non conformità gravi senza presa visione del responsabile", anche per
rappresentante e tecnico; la segreteria dal giorno dopo), documenti team.
Segreteria = anticipi, sede del cantiere, faldoni (passo 10), commesse da
chiudere (passo 12), appuntamenti, ticket, schede da approvare, buoni da
fatturare, bozze di fattura, anagrafiche da completare, RIBA, insoluti e
scadute da sollecitare, documenti team. Tecnico = interventi di oggi (con
l'ora del primo: appuntamento fissato o fascia), prossimi 6 giorni,
interventi passati non chiusi, giorni di cantiere, i suoi documenti.
Ingegnere = verifiche tecniche, certificati nuovi, scadenze 7 giorni.
Contabile = buoni da fatturare, bozze, rate scadute, RIBA. L'avviso
"lead dal sito" del titolare ora ha il suo posto fisso sotto il
riquadro (prima si creava sotto il saluto). "Interventi in ritardo" del
capo tecnico apre la pagina Interventi (la sua dashboard non ha
l'elenco dei ritardi; il titolare va al suo box). "Preventivi da far
approvare" conta solo quelli con il PDF per il cliente (come js/13) e
"Progetti da preventivare" segue le regole della lista di js/17. Provato in locale (dump +
28-42 e poi + 43-48) con tutti i ruoli, a 390 px e a 1280 px.

Ore cantiere: riepilogo ore su tutte le commesse (Moduli da costruire
punto 6, js/49-ore-cantiere.js, NESSUN SQL: legge i dati di sql/37 e 32
già in produzione). Pagina `ore-cantiere` (pg-ore-cantiere), voce
"⏱️ Ore cantiere" nel menu di titolare (e informatico) e capo_tecnico,
dopo Commesse. Capo tecnico: SÌ, scelta dichiarata (organizza le
squadre e per RLS legge già le ore per persona, policy
commesse_giornale_ore_lettura di sql/37); segreteria, tecnico,
commerciale, rappresentante, contabile, ingegnere: NO (non leggono le
ore per persona). Nessuna RPC, niente costi né prezzi (le commesse si
leggono senza importo). Letture a pagine da 1000 (`leggiTutteLeRigheOre`)
di commesse_giornale_ore, commesse_lavorazioni, commesse, utenti,
subappaltatori; dati tenuti 2 minuti (tornando dalla scheda commessa non
si rilegge; "↻ Aggiorna" rilegge). Filtri: periodo (Questo mese, Mese
scorso, Ultimi 3 mesi = questo mese e i 2 precedenti, Quest'anno, Date
libere dal/al; date invertite si scambiano), commessa, persona
(dipendenti e subappaltatori). In cima: ore nel periodo, dipendenti,
subappaltatori, commesse e giorni di cantiere. Tab: PERSONE (dipendenti
poi subappaltatori: ore, giorni di presenza, media al giorno, "▸ N
commesse" espande le ore per commessa); COMMESSE (ore nel periodo con i
filtri; ore TOTALI = tutto il giornale e tutte le persone, ore stimate =
somma delle ore_stimate delle lavorazioni, scostamento in ore e in %,
stesse regole e stessi numeri del box "⏱️ Ore stimate e ore effettive"
di js/35; commesse oltre la stima in rosso e per prime; riquadro in cima
"Commesse APERTE oltre la stima", qualunque sia il filtro, con "Apri");
LAVORAZIONI (scelta: lavorazioni con lo stesso nome, maiuscole e spazi a
parte, sommate tra le commesse della vista Commesse; lo scostamento usa
solo le commesse che hanno la stima; "Altro (non in elenco)" in fondo).
Subappaltatori: ore × persone (oreRigaGiornale di js/35). Export "⬇️ CSV
per persona" (Excel italiano: `;`, virgola decimale, BOM UTF-8; righe per
persona più dettaglio persona × commessa; i nomi che cominciano con = + -
@ prendono un apostrofo). Sul telefono le tabelle diventano schede.
"Cosa tocca a me" del titolare (js/46): dato informativo (tipo 'info')
"⏱️ Commesse oltre la stima delle ore: N", solo commesse aperte, nascosto
se 0; porta alla pagina sul tab Commesse. Guide Info: titolare
(info-tit-7) e capo tecnico (info-ct-16). Senza sql/37 la pagina dice
"non è ancora attivo". Provato in locale (dump-26 + sql/28-48, 1476
righe di ore su 5 commesse) con titolare, informatico e capo tecnico a
390 e 1280 px; segreteria, tecnico e rappresentante non hanno la pagina;
totali uguali ai box della scheda commessa e a una somma SQL.

Porte posate nel registro presidi (F21.4, js/171; sql/348 DA ESEGUIRE; vedi docs/database.md "Dopo sql/348"):
a commessa chiusa la segreteria, pubblicando i documenti finali nel fascicolo della sede, mette nel registro presidi
(impianti) della sede le porte tagliafuoco posate dalla commessa: tipo porta_rei, matricola dalla riga d'ordine con
la posizione (altrimenti «<codice commessa> P-xx», da completare), data di installazione, periodicità 6 mesi
(SCELTA da confermare con Toli), colonne impianti.commessa_id e posizione_codice (niente doppioni). Avviso
'contratto_porte_posate' al rappresentante: «Proponi il contratto di manutenzione».

Periodi della manutenzione semestrale dei presidi (decisioni di Erika del 18/12, lavoro [Interfaccia]; sql/354 DA
ESEGUIRE; vedi docs/database.md "Dopo sql/354"): sei periodi al posto di due, per tutti i presidi semestrali
(estintori, porte REI, uscite di emergenza, idranti, naspi, evacuatori, manichette): gennaio/luglio,
febbraio/agosto, marzo/settembre, aprile/ottobre, maggio/novembre, giugno/dicembre, più «Periodo non assegnato».
Una sola mappa nel sito (PERIODI_PRESIDI di js/01) e una sola regola «dove va la scheda di un controllo»
(periodoControlloPresidio di js/01, uguale a periodo_controllo_presidio del database). Il periodo di un presidio
viene dall'ultima verifica (ricalcolo una volta in sql/354, con ANTEPRIMA; le schede dello storico non si toccano).
Controllo fuori periodo: lo decide chi registra (finestra con due bottoni, chiusa = tenere, mai un blocco):
«Tenere il Periodo giugno/dicembre (prossima scadenza dicembre …)» = scheda nel mese del periodo più vicino;
«Spostare al Periodo gennaio/luglio (prossima scadenza gennaio …)» = scheda nel mese del controllo e il presidio
cambia periodo (registro delle azioni). Vale per «Esegui intervento» (una domanda per periodo alla chiusura),
«Riporta in una nuova verifica» ed «Esegui nuovo controllo» (qui il periodo si vede in sola lettura). Import CSV:
il periodo lo sceglie chi importa (sei periodi nel menu). Pagina Presidi: sezioni per anno e per mese del periodo,
«Periodo non assegnato» in fondo; ogni presidio sta nella sezione del suo periodo di adesso (quello della prossima
scadenza), anche se la scheda dello storico è di un altro periodo (decisione di Erika del 18/12); dentro ogni periodo una
sottosezione per «Cliente · Sede» con il numero dei presidi, in ordine di cliente e sede (il giro da fare).
Correzione di un controllo (Erika, 18/12): se il presidio ha già la scheda di quel semestre il gestionale chiede se
sostituirla (OK = la nuova prende il posto della vecchia, che resta nel registro delle azioni; Annulla = si tiene
quella di prima); da «Esegui intervento» una sola domanda per tutti i presidi. Senza sql/354 il sito resta a due periodi come prima.

Tempi reali dei buoni e ritaratura (F22.13, 22/12, js/183 con agganci in js/11 e js/42; sql/368 DA ESEGUIRE; regola di
Erika: nessun blocco nuovo, solo avvisi e conferme):
- Tecnico, Esegui intervento: riquadro «⏱️ Tempi dell'uscita» nel passo Dati e nel passo Chiusura con 🚐 Parto, 📍 Arrivato,
  ✅ Finito, 🏠 Rientrato (ora del telefono, in ordine, non si scrivono a mano; ritoccare = conferma e i tocchi dopo si
  cancellano) e «Da dove parti» (base, cliente di prima, casa o altro; dopo un buono salvato oggi propone «cliente di
  prima»). I tocchi restano sul telefono (localStorage per utente, massimo 30 ore) finché il buono non è salvato; Arrivato
  e Finito scrivono anche «Ora inizio» e «Ora fine». Con il buono vanno i presidi controllati per tipo.
- Salvataggio: mancano Parto, Arrivato o Finito = conferma (OK salva, Annulla torna ai bottoni); manca solo il Rientrato =
  nessuna conferma, avviso giallo: il buono resta «da completare» finché il tecnico non tocca «🏠 Sono rientrato adesso»
  (Cosa tocca a me, «🏠 Buoni senza l'ora di rientro»: l'ora va su tutti i suoi buoni di oggi e ieri senza rientro; più
  di 3 ore dopo la corregge il capo tecnico). DA DECIDERE con Toli: il piano dice «il buono non si chiude senza i quattro
  tocchi»; oggi è solo conferma e avviso.
- Dopo il salvataggio gli orari li corregge solo il capo tecnico (o il titolare) con il motivo: «⏱️ Buoni degli ultimi 30
  giorni con gli orari mancanti» in Cosa tocca a me (capo tecnico, titolare) e «✏️ Correggi orari» nel riquadro «⏱️ Tempi
  dell'uscita» del buono; l'ora del telefono resta registrata.
- Durata del viaggio della sede (sedi_cliente.durata_base_min di sql/124, solo andata): 2 uscite di fila dalla base (regole
  15% e 2) più lente = si alza da sola alla media, registro con prima e dopo, avviso ad Acquisti; se la media supera la
  durata di oltre il 50% (regola ritaratura_durata_tetto_perc, es. «Arrivato» toccato a fine lavoro) niente aumento da
  solo: proposta al titolare con i minuti misurati (Decisioni «⏱️ Durata della sede da decidere», finestra «📊 Tempi
  reali» «⬆️ Proposta: durata della sede più alta (oltre il tetto)»); più veloci = solo
  proposta al titolare (Decisioni «⏱️ Durata della sede da decidere», o finestra «📊 Tempi reali»). Non contano: partenze da
  un altro cliente o da casa, interventi creati da un tecnico, buoni su interventi non assegnati al tecnico del
  buono (né come tecnico dell'intervento né nel calendario), secondo buono dello stesso intervento, viaggi oltre 3
  volte la durata + 30 minuti (tocco dimenticato). I prezzi già fatti non cambiano: i prossimi diritti di uscita usano la
  durata nuova.
- Ogni trimestre (al primo caricamento del titolare dopo la fine): proposta della resa del lavoro misurata (ore
  fatturabili / ore pagate) e minuti medi per presidio; approvando cambia la regola resa_lavoro_perc. Resa sotto l'80% per
  2 mesi chiusi = avviso al titolare. Finestra «📊 Tempi reali» (titolare e capo tecnico): resa per mese, minuti per
  presidio, registro.
- F16.44 (sql/122): tempi_reali_mesi_cliente dà i mesi di tempi reali del cliente.
- NON FATTO: presidi «per tipo» obbligatori (vanno con il buono se spuntati, nessun controllo); ore pagate dalle presenze
  vere (oggi dal primo Parto all'ultimo Rientrato, almeno la giornata delle Regole); minuti per presidio applicati a una
  regola (non c'è una regola dei minuti per presidio: solo da leggere); ricalcolo della durata se un buono già usato viene
  corretto o eliminato (la durata resta).
- Guide info-tec-41, info-ct-80, info-tit-155. Prova test/tempi-reali.spec.js.

Revisione o sostituzione sul prezzo al cliente (F22.14, 22/12, js/42 con agganci in js/11 e js/180; sql/369 DA ESEGUIRE;
regola di Erika: nessun blocco nuovo, nessun importo cambia da solo):
- Confronto (js/42, confrontoRevisioneNuovo): per un estintore da revisionare, nella fascia del cliente
  (fascia_revisione_cliente: con sql/118 fascia_cliente_calcolo, senza il contratto in vigore alla data) e con i prodotti
  del catalogo con la fascia attiva, «revisione + ritiro e rientro» contro «estintore nuovo + smaltimento». Oltre la regola
  soglia_revisione_perc (80%, sql/96) = prima la SOSTITUZIONE, altrimenti la revisione; un prezzo che manca = «senza
  confronto» (decide il cliente). Prodotti riconosciuti dal testo (revisione + estintore; ritiro con rientro/estintore;
  smaltimento; estintore nuovo = articolo che COMINCIA con «estintore», esclusi bombolina, pressurizzazione, ricambi,
  «per est.», accessori). Capacità ed estinguente dell'estintore dalla sigla del modello (P6 polvere 6 kg, C5 CO2, S6
  schiuma, H/A acqua), dalla capacità («6kg», «kg 6») o dalle parole («polvere_abc»); nel catalogo anche «KG 6», «L 6»,
  «L6», «LT6», «2,5 kg»; polvere D diversa dalla polvere ABC. Estintore nuovo SOLO con la stessa capacità e lo stesso
  estinguente (i carrellati EN1866 restano fuori salvo capacità uguale); servizi generici o uguali. Capacità o
  estinguente sconosciuti, o nessun prodotto uguale = «senza confronto» (meglio nessuna proposta che una sbagliata). Es. cliente con contratto: 43,50 + 9,60 =
  53,10 contro 43,20 + 9,60 = 52,80 (100,6%) → sostituzione; non cliente 20 + 9,60 contro 50 + 9,60 → revisione.
- Tecnico, passo Chiusura: riquadro «🔧 Estintori da revisionare» (#tc-revisioni) con gli estintori spuntati nel passo
  Presidi (⏰ = data_scadenza_revisione passata, avviso giallo); «➕ Da revisionare» aggiunge l'estintore con la proposta
  nell'ordine giusto SENZA prezzi (il tecnico non li vede) e «Cosa sceglie il cliente» (sostituzione, revisione, «🤔 Ci
  pensa: lo sente il venditore»; la prima è la proposta). Va nel buono (schede_lavoro.revisioni_presidi).
- Buono (ms-buono): riquadro «🔧 Estintori da revisionare: revisione o sostituzione» con proposta, scelta (chi, quando, sul
  posto o dopo) e, per chi vede i prezzi, il confronto con i prezzi di oggi e un avviso giallo se oggi la proposta sarebbe
  diversa; titolare, capo tecnico e segreteria scrivono la scelta arrivata dopo (🆕/🔧 Il cliente sceglie…, 🤔 Rimetti da
  decidere). Riga «Estintori da revisionare: … → …» nei Lavori fuori contratto (spuntata nella richiesta al venditore
  di F22.10). PDF del buono: «ESTINTORI DA REVISIONARE: REVISIONE O SOSTITUZIONE» con proposta e scelta, senza prezzi.
- Rappresentante: «🔧 Estintori da revisionare: il cliente deve scegliere tra revisione e sostituzione» in Cosa tocca a me
  (buoni dei suoi clienti con una scelta «da decidere»), finestra m-revisioni-decidere con il confronto e i bottoni (la
  proposta per prima): la scelta resta nel buono con il suo nome.
- NON FATTO: righe della bozza della fattura dalla scelta (estintore nuovo + smaltimento o revisione + ritiro: si
  aggiungono a mano o con il DDT); DDT di ritiro e rientro ed estintore sostitutivo (F22.9, non fatti); avviso al
  venditore quando il cliente «ci pensa» (solo la riga in Cosa tocca a me); altri presidi oltre agli estintori.
- Guide info-tec-42, info-rap-69. Prova test/revisione-sostituzione.spec.js (con e senza sql/369) e
  test/revisione-sostituzione-catalogo.test.js (Node, catalogo vero di una copia: P6, C5, S6, P2, polvere_abc, accessori).

Abbonamento annuo della sede (F22.15, 22/12, js/39 con agganci in js/177, js/179, js/43, js/03, js/54; sql/370 DA ESEGUIRE;
decisione D1: è un tipo di contratto su clienti_periodicita, modalita_fatturazione 'abbonamento'):
- Offerta per i piccoli clienti: 2 visite programmate l'anno nel giro della zona, fino a 3 estintori per visita, registro
  compreso, una sola fattura annuale anticipata. Prezzo dalle regole per km dalla base (solo andata): 95 € fino a 10 km,
  105 fino a 30, 125 fino a 45, 135 fino a 60; oltre 60 km niente abbonamento. Con l'agente: prezzo con la provvigione
  sopra il margine minimo, per eccesso a 5 € (10% = 115 €).
- Scheda del cliente, Periodicità (rappresentante, segreteria, titolare): riquadro «📦 Abbonamento annuo della sede»,
  aperto da solo se il cliente ha fino a 3 presidi nel registro; sede, km (dalla sede se c'è km_base), estintori (dal
  registro), provvigione; prezzo dal database; «📄 PDF della proposta» (titolo «Abbonamento annuo della sede»: cosa
  comprende, prezzo, durata, rinnovo tacito, disdetta, pagamento, firma); «✍️ Il cliente ha firmato» = contratto di un anno,
  2 controlli nel piano, bozza della fattura annuale per la segreteria, visite nei giri della zona. Con un altro contratto
  in vigore il riquadro non c'è. Abbonamento attivo: «🔁 Si rinnova da solo il …» o «❌ Non rinnovato» se disdetto (la
  disdetta è quella di sql/40, «Non rinnovato»).
- Rinnovo tacito: al caricamento della dashboard della segreteria e dei Contratti in scadenza (una volta per sessione) il
  database rinnova i contratti scaduti e non disdetti con il prezzo ricalcolato, nuova fattura e nuove visite; 60 giorni
  prima avviso al rappresentante (o alla segreteria) con il prezzo nuovo.
- Buono della visita (bozza della fattura): uscita non spuntata, «Visita minima» tolta; estintori fino a 3 «compresi
  nell'abbonamento» (non spuntati); dal 4° riga «Controllo periodico estintori del …: N estintore oltre i 3 compresi
  nell'abbonamento» al prezzo Cliente (prodotti con la fascia attiva se ci sono, altrimenti il catalogo con prezzo_cliente);
  avviso nella bozza «Abbonamento annuo della sede: … Fattura solo gli estintori in più».
- Fatturazione del contratto (js/177): per un abbonamento titolare e segreteria hanno il menu «Modalità di fatturazione»
  per rimetterlo a intervento, canone o misto (conferma, poi «💾 Salva» come sempre). Durata cambiata a mano (non
  annuale): avviso giallo nel riquadro e conferma al salvataggio, nessun blocco. Contratti in scadenza aspettano il
  rinnovo in corso (stessa promessa) prima di leggere i contratti.
- Senza sql/370 nessun riquadro e nessuna richiesta nuova. Guide info-rap-70, info-seg-83. Prova
  test/abbonamento-sede.spec.js (con e senza sql/370).
- NON FATTO: invio dell'avviso di rinnovo al cliente (solo al venditore, che lo chiama); rinnovo senza nessuno che apra la
  dashboard (niente pg_cron); altri presidi oltre agli estintori nell'abbonamento.
