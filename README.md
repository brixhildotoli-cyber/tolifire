# Gestionale Toli Fire

Applicazione web interna per gestire clienti, impianti, interventi, documenti e ruoli aziendali.

Il frontend è composto da HTML, CSS e JavaScript; dati, autenticazione e permessi sono gestiti da Supabase.

## Per i dipendenti: come accedere dal telefono

Non serve scaricare file, clonare GitHub o installare programmi.

1. Ricevi dall'amministratore il link del gestionale pubblicato (ad esempio `https://brixhildotoli-cyber.github.io/tolifire/`).
2. Aprilo con Chrome su Android oppure Safari su iPhone.
3. Accedi con email e password aziendali.
4. Facoltativo: aggiungilo alla schermata Home.
   - **iPhone/iPad:** Safari > Condividi > **Aggiungi a Home**.
   - **Android:** Chrome > menu con tre puntini > **Installa app** oppure **Aggiungi a schermata Home**.

L'icona nella schermata Home apre il gestionale anche senza rete (F15.11). Senza rete si vedono solo le pagine aperte con la rete negli ultimi 7 giorni: le letture restano sul telefono cifrate (AES-GCM, chiave legata alla sessione, cancellate con "Esci"; F15.12, js/57). Per aggiornare i dati serve la rete: schede di rilievo, loro foto e posizioni salvate senza rete partono da sole quando torna.

## Pubblicare il gestionale con GitHub Pages

Questa procedura la esegue chi amministra il repository GitHub.

1. Verifica di aver salvato e inviato (`push`) sul branch da pubblicare i file `index.html`, `style.css`, `manifest.webmanifest`, `sw.js` (service worker: notifiche e uso senza rete), la cartella `assets/` e tutti i moduli della cartella `js/` (da `00-librerie.js` a `66-posizioni.js`, compreso `55-catalogo-lavorazioni.js`, più `56-motore-schede.js`, `57-coda-offline.js`, `67-smistamento-famiglie.js`, `68-presidi-tecnico.js`, `69-sconto-rappresentante.js`, `70-foto-bozza-progetto.js`, `71-pdf-schede-tecniche.js` e `72-modelli-pdf.js`, caricati prima di `19-init.js`).
2. Apri il repository GitHub `brixhildotoli-cyber/tolifire`.
3. Vai in **Settings** > **Pages**.
4. In **Build and deployment**, seleziona **Deploy from a branch**.
5. Scegli il branch da pubblicare, ad esempio `gestionale_new`, e la cartella **/(root)**.
6. Premi **Save** e attendi il completamento della pubblicazione.
7. GitHub mostrerà l'indirizzo pubblico del sito: è il link da inviare ai dipendenti.

Pubblicare un aggiornamento (dal 02/11/2026): dal Terminale `zsh ~/Desktop/GESTIONALE/pubblica.sh`. Lo script controlla di essere su `sviluppo` e che il sito pubblicato sia già contenuto in `sviluppo`, mette a tutti gli script e a `style.css` di `index.html` un numero di versione nuovo (`?v=AAAAMMGGHHMM`, commit "Pubblicazione ...") e fa il push su `gestionale_new` e `sviluppo`. Il numero di versione evita che un browser, dopo la pubblicazione, tenga file vecchi insieme a file nuovi (GitHub Pages li fa tenere 10 minuti). Dal 10/11 (F15.11) lo stesso numero è anche la versione del service worker: la pagina registra `sw.js?v=<numero>` e la cache dell'app si chiama `toli-app-<numero>`, quindi dopo ogni pubblicazione telefoni e computer scaricano la versione nuova e cancellano quella vecchia da soli (index.html si prende sempre prima dalla rete). Sul Mac (localhost, 127.0.0.1) il service worker si registra solo con `localStorage.toli_sw_locale = '1'` (le prove con il database locale passano dalle deviazioni dei test).

Ogni nuovo `push` sul branch scelto aggiorna automaticamente il sito pubblicato.

> Attenzione: GitHub Pages espone il frontend pubblicamente. Non caricare mai nel repository password, chiavi `service_role` di Supabase, esportazioni di dati, documenti aziendali o file `.env` riservati. La chiave `anon`/publishable di Supabase nel frontend è prevista per essere pubblica: la protezione dei dati deve stare nelle policy RLS di Supabase.

## Configurazione Supabase dopo la pubblicazione

Prima di testare da telefono, in Supabase vai su **Authentication** > **URL Configuration**:

1. In **Site URL**, inserisci l'URL pubblico effettivo di GitHub Pages, con `https://` e slash finale.
2. In **Redirect URLs**, aggiungi lo stesso URL.
3. Mantieni anche l'indirizzo locale usato per sviluppo, ad esempio `http://localhost:8080/`, se continui a testare dal Mac.

Questa configurazione è particolarmente importante per inviti, recupero password e conferme via email.

### Edge Function del percorso (F16.46, sql/124)

I km e i minuti dalla base alla sede del cliente (finestra **📍 Dati della sede**,
js/147) li calcola la Edge Function `supabase/functions/percorso`, con la chiave del
servizio di mappe **solo nei segreti della funzione** (mai nel sito né nel
repository). Servizio scelto: **OpenRouteService** (gratuito, nessuna carta di
credito, dice quando una sede è stata trovata solo al centro del comune); in
alternativa Google Routes cambiando il segreto `PERCORSO_SERVIZIO`. Pubblicazione e
confronto in `supabase/functions/percorso/LEGGIMI.md`. Senza la funzione il sito
funziona lo stesso: km scritti a mano con il link al percorso e «verificato da».

## Sviluppo locale sul Mac

Aprire direttamente `index.html` come file può creare limiti del browser. Dalla cartella del progetto usa invece:

```bash
python3 -m http.server 8080
```

Poi apri [http://localhost:8080](http://localhost:8080).

### Smoke test prima di ogni merge (F14.9)

Login dei 9 ruoli, apertura di tutte le pagine di `PAGINE_RUOLO` e un
salvataggio di prova di cliente, intervento, progetto e preventivo, su un
database di prova (mai la produzione). Circa 2 minuti:

```zsh
cd ~/Desktop/GESTIONALE/test
npm install                      # solo la prima volta
zsh locale/avvia-db-locale.sh    # database di prova in Docker dall'ultimo backup
npm run smoke                    # deve finire con "TUTTO OK"
zsh locale/ferma-db-locale.sh
```

Dettagli e uso con il progetto Supabase di prova (F14.8) in `test/README.md`.

## Ruoli e sicurezza

- Il ruolo applicativo viene letto dalla tabella `public.utenti`, campo `ruolo`.
- L'utente Auth di Supabase e il record in `public.utenti` devono avere lo stesso `id`.
- I controlli JavaScript migliorano l'interfaccia, ma non proteggono il database: ogni tabella deve avere Row Level Security (RLS) e policy coerenti con i ruoli.
- Prima di assegnare un dipendente, verifica che abbia un utente Auth attivo, un profilo in `public.utenti` e il ruolo corretto.

## Struttura essenziale

```text
index.html             interfaccia e modali; carica i moduli js/ in ordine
style.css              grafica e responsive
manifest.webmanifest   installazione come app (Aggiungi a Home)
assets/                immagini e icone
js/00-*.js … js/49-*.js  logica frontend e chiamate Supabase, divisa in moduli
```

I moduli in `js/` sono caricati da `index.html` con `defer`, nell'ordine numerico da `00-librerie.js` a `18-preventivi.js`, poi le estensioni da `20-storico-presidi.js` a `66-posizioni.js` (due file con il numero 55: `55-storico-esegui-intervento.js` e poi `55-catalogo-lavorazioni.js`), poi `56-motore-schede.js` (F15.3: numero 56 come `56-festivita-giorni-lavorativi.js`, ma si carica dopo `66-posizioni.js` perché avvolge funzioni di js/17, js/18, js/55 e js/66) poi `57-coda-offline.js` e `67-smistamento-famiglie.js` (F15.13, smistamento automatico per famiglia), `68-presidi-tecnico.js`, `69-sconto-rappresentante.js`, `70-foto-bozza-progetto.js` (foto scelte nella finestra del progetto tenute sul telefono con la bozza), `71-pdf-schede-tecniche.js` (PDF delle schede tecniche dal preventivo), `72-modelli-pdf.js` (F16.7, modelli dei PDF nuovi: testi fissi in tabella, il generatore è in js/00) poi le estensioni fino a `150-soluzioni-preventivo.js`, `151-scheda-compartimentazione.js`, `152-offerte-fornitori-rapide.js` (F16.12, inserimento rapido dell'offerta del fornitore: si carica dopo `148-offerte-strutturate.js`, di cui usa funzioni e riga), `153-costo-arrivato-offerta.js` (F16.13, quantità normalizzate e costo arrivato in cantiere delle offerte, gemella JS `calcolaCostoArrivatoOfferta` di sql/313: si carica dopo `148` e `152`, di cui avvolge funzioni), `154-richiesta-fornitore-prodotto.js` (F16.6, richiesta al fornitore con tipo di prodotto, colore dal dizionario del titolare, verso, misure, chiusura e classi; database sql/314: si carica dopo `153`, avvolge funzioni di js/18b, js/18f e js/73), `155-modulo-risposta-fornitore.js` (F16.14, descrizione standard delle posizioni dal catalogo, niente dati del cliente nel PDF della richiesta, modulo Excel di risposta e testo della mail; database sql/315 solo per il testo standard: si carica dopo `154`, avvolge funzioni di js/18b, js/18f, js/16, js/73 e js/152), `156-voci-strutturate.js` (F16.15, voci del preventivo in gruppi, componenti, posizione, origine, quantità calcolata e motivo, tipo di contratto; database sql/316: si carica dopo `155`, avvolge disegnaVociPreventivo, spostaVocePreventivo e usaQuotazioneFornitoreNelPreventivo, agganci in js/18c e js/18e), `157-voci-obbligatorie.js` (F16.16, voci obbligatorie del preventivo: trasporto, trasferta, documentazione, smaltimento, oneri della sicurezza, SOLO avvisi nell'editor e prima di PDF e invio, regole del titolare in Impostazioni, «Non serve» con il motivo; database sql/317: si carica dopo `156`, avvolge renderCostiPreventivo, disegnaVociPreventivo, aggiornaCampoVocePreventivo, eliminaVocePreventivo, rimuoviNuovaVocePreventivo e loadPaginaCatalogo, agganci in js/18e e js/10), `158-noli-regole.js` (F16.19, domanda «Nolo necessario?» per scheda di rilievo quando un dato oltre soglia chiede trabattello, PLE, ponteggio o sollevatore, regole del titolare in Impostazioni, SOLO avvisi; database sql/318: si carica dopo `157`, avvolge renderCostiPreventivo, disegnaVociPreventivo, aggiornaCampoVocePreventivo e avvisoVociObbligatoriePrimaInvio per un solo messaggio prima di PDF e invio, aggancio in js/10), `159-modelli-preventivo.js` (F16.20, modelli di preventivo per lavorazione scritti da titolare e ingegnere, attivati dal titolare, e valutatore sicuro delle formule: parser a precedenza con elenco chiuso, niente eval; database sql/319, che rifà il controllo dei nomi al salvataggio: si carica dopo `158`, avvolge loadVerificheTecniche, aggancio in js/10), `160-genera-voci-modello.js` (F16.21, bottone facoltativo «🧮 Genera voci dal modello» per Acquisti e titolare nell'editor del preventivo: voci dalle schede di rilievo e dalle posizioni con il modello attivo, finestra delle differenze riga per riga, correzioni manuali tenute, modello_versione sul preventivo; database sql/320 con 316 e 319: si carica dopo `159`, di cui usa il valutatore, avvolge renderCostiPreventivo, disegnaVociPreventivo e datiStrutturaPreventivo di js/156), `161-lavorazione-senza-modello.js` (F16.22, regola di transizione: bollino «🏷️ Senza modello» nell'editor per Acquisti e titolare quando una lavorazione del preventivo non ha un modello attivo, riga in testa agli avvisi che ci sono già prima di PDF e invio, chi prepara il modello ed entro quando nei Modelli di preventivo, righe in «Cosa tocca a me» e nella pagina Decisioni; database sql/321 con 319: si carica dopo `160`, avvolge renderCostiPreventivo, disegnaVociPreventivo, avvisoVociObbligatoriePrimaInvio, avvisoGiorniSquadraPrimaInvio e disegnaModelliPreventivo), `162-voce-fuori-modello.js` (F16.23, voce aggiunta a mano in un preventivo fatto con il modello = «fuori modello»: riga gialla con il motivo facoltativo nell'editor di Acquisti e titolare, riga nell'avviso che c'è già prima di PDF e invio, «Vista» di ingegnere o titolare da «Cosa tocca a me» e dalla pagina Decisioni, avviso al titolare delle voci ripetute; SOLO avvisi, mai un blocco; database sql/322 con 316: si carica dopo `161`, avvolge caricaStrutturaPreventivo, disegnaVociPreventivo, scriviCampoStrutturaVoce, datiStrutturaVocePreventivo, fotografiaStrutturaVoce, renderCostiPreventivo e avvisoVociObbligatoriePrimaInvio), `163-editor-modelli.js` (F16.24, editor dei modelli di preventivo: albero delle righe, campi della lavorazione da toccare per scriverli nella formula, ⧉ duplica riga, 📋 copia le righe da un altro modello, 🔍 differenze con un'altra versione, 📂 anteprima su un progetto vero con le quantità di questa versione e di quella attiva, avviso delle modifiche non salvate; Acquisti scrive le bozze dalla pagina Catalogo SOLO con sql/323: si carica dopo `162`, avvolge verificaModelliPreventivoAttivi, disegnaModelliPreventivo, apriModelloPreventivo, disegnaCampiModelloPrev, disegnaRigheModelloPrev, campoRigaModelloPrev e salvaModelloPreventivo di js/159 e loadPaginaCatalogo), `164-progettazione.js` (F16.31, commessa di progettazione: incarico, ingegnere che firma, esclusioni, elaborati con le revisioni R0/R1, consegne, osservazioni e approvazione del cliente con le date; riquadro nella scheda della commessa per titolare e segreteria, sezione nel cruscotto dell'ingegnere; database sql/340, senza il file nessun riquadro; non avvolge funzioni: js/26 e js/03 lo chiamano se c'è), `165-casi-modelli.js` (F16.32, casi dell'offerta in «🧮 Genera voci dal modello»: posa con materiale del cliente, solo fornitura, subappalto, maggiorazioni urgenza, notturno e festivo dalle Regole; tipo della riga nell'editor dei modelli; «📥 Segna dal preventivo» nel materiale del cliente della commessa; database sql/341: si carica dopo `164`, avvolge apriGeneraVociModello di js/160 (che lo chiama con agganci typeof), caricaStrutturaPreventivo, datiStrutturaPreventivo, datiStrutturaVocePreventivo, fotografiaStrutturaVoce, disegnaVociPreventivo, disegnaRigheModelloPrev, righeModelloPerSalvare, firmaModelloEditor e caricaMaterialeClienteCommessa), `166-condizioni-cliente.js` (F16.39, condizioni contrattuali del cliente: tipo, anticipo di solito, esente dall'anticipo solo dal titolare, cliente affidabile, codice IPA, ritenuta a garanzia, reverse charge N6.x; anticipo proposto e dati della gara con avvisi nella finestra «Accettato dal cliente»; committente di fatturazione delle sedi; bozza e fatture d'anticipo/finali del cliente in reverse charge senza IVA; database sql/342: si carica dopo `165`, avvolge mostraCampiBancaRiba, datiBancaRibaCliente, openClienteDetail, preparaAnticipoEsitoPreventivo, salvaEsitoPreventivo, preparaFiscaliBozza, disegnaFattura, apriEmissione, totaleEmissione e disegnaDatiEmissione), `167-elimina-commessa.js` (eliminare una commessa, solo titolare e informatico: bottone rosso in fondo alla scheda, finestra con i conteggi e il codice da scrivere, blocco con le fatture emesse e «Annulla commessa», file della cartella tolti dopo; database sql/343, senza il file nessun bottone: si carica dopo `166`, avvolge caricaSchedaCommessa di js/26), `168-varianti-preventivo.js` (F20.15, varianti in cantiere = nuova revisione del preventivo da far firmare: «🔁 Variante» nella commessa, «Variante n. X: NON eseguire» nella scheda Cantiere fino alla firma, versione v2; database sql/344, senza il file nulla di nuovo: si carica dopo `167`, avvolge htmlDifferenza di js/127 e openPreventivoDetail, js/26, js/32 e js/36 lo chiamano se c'è), `169-firmatari-abilitati.js` (F21.1, firmatari abilitati: riquadro «✍️ Firmatari abilitati» in Impostazioni > Team per il titolare, nome del responsabile tecnico proposto nella dichiarazione di corretta messa in opera con avvisi gialli se l'abilitazione è scaduta, nessun blocco; database sql/345, senza il file nulla di nuovo: non avvolge funzioni, js/10 e js/37 lo chiamano se c'è), `170-dichiarazione-subappaltatore.js` (F21.3, dichiarazione del subappaltatore: modello con il motore dei PDF, firmata caricata in Chiusura, controllo dell'ingegnere in «📜 Certificati», avviso giallo e conferma al SAL del 100% senza dichiarazione, nessun blocco; database sql/347, senza il file nulla di nuovo: si carica dopo `169`, avvolge caricaOrdiniSubappaltoCommessa, apriSalSubappalto, anteprimaSalSubappalto e salvaSalSubappalto di js/111 (dopo js/129) e loadCertificatiIngegnere), `171-fascicolo-sede.js` (F21.4, fascicolo della sede: a commessa chiusa «📤 Pubblica nel fascicolo del cliente» copia i file della cartella Chiusura nei documenti del cliente (portale, non cancellabili) e mette le porte posate nel registro presidi della sede con l'avviso «Proponi il contratto di manutenzione» al rappresentante; database sql/348, senza il file nulla di nuovo: non avvolge funzioni, js/26 lo chiama se c'è; si carica dopo `170` e dopo js/46 e js/58, di cui usa registraFonteToccaAMe, TIPI_AVVISO e leggiMieiAvvisi), `172-documenti-finali-stati.js` (F21.5, documenti finali: stato di ogni documento con controllo del capo tecnico, firma digitale dell'ingegnere nel riquadro «✍️ Da firmare» della pagina Certificati e consegna della segreteria dopo il saldo con avviso e conferma, accordo diverso solo dal titolare; database sql/350, senza il file nulla di nuovo: si carica dopo `171`, avvolge disegnaDocumentiFinali e caricaSchedaCommessa (js/89, js/26), loadCertificatiIngegnere, testoSaldoFascicolo, caricaFascicoloSedeCommessa e pubblicaFascicoloSede di js/171), `173-dichiarazione-parziale.js` (F21.6, dichiarazione parziale: posizioni escluse con il motivo stampato nel PDF di js/37, elenco registrato sul documento finale, promemoria mensile alla segreteria e riga del titolare sopra la soglia in Cosa tocca a me e Decisioni, nessun blocco; database sql/351, senza il file nulla di nuovo: si carica dopo `172`, avvolge disegnaStatiDocumentiFinali, caricaDaFirmareIngegnere e caricaSchedaCommessa; js/37 lo chiama se c'è), `174-preventivo-pdf-esterno.js` (preventivo fatto fuori dal gestionale: «📄 Importa preventivo PDF» per Acquisti e titolare nell'editor delle voci, riquadro del PDF importato con Sostituisci e Togli fino all'invio, «📤 Salva preventivo e invia a titolare e rappresentante», anticipo in euro senza il limite del totale quando il prezzo è solo nel PDF; database sql/355, senza il file nulla di nuovo: si carica dopo `173`, avvolge openPreventivoDetail, disegnaVociPreventivo, preparaAnticipoEsitoPreventivo, datiAnticipoEsitoPreventivo, datiAnticipoValidi, apriAnticipoSegreteria, apriEmissioneAnticipo e apriEmissione), `175-revisioni-documento-finale.js` (F21.9, revisioni del documento finale: «🔁 Nuova revisione» con il motivo per un documento già firmato o consegnato (segreteria e titolare nella commessa, ingegnere e titolare tra i firmati del «✍️ Da firmare»), la revisione di prima in archivio «sostituita», il documento rifà il giro di F21.5, js/37 stampa «Rev. N» e cosa sostituisce; database sql/356, senza il file nulla di nuovo: si carica dopo `174`, avvolge disegnaStatiDocumentiFinali, mandaAlControlloDocFin e caricaDaFirmareIngegnere di js/172 (dopo js/173); js/37 lo chiama se c'è), `176-fatture-a-gruppi.js` (pagina «💰 Fatture» a gruppi per segreteria e titolare: ricerca, 📋 Da fare con fatture finali, anticipi, il riquadro delle schede da fatturare e ✏️ In bozza, ✅ Fatte con lo stato SDI, ⏰ Scadute; scadenze, RiBa e insoluti restano sotto, l'elenco con i filtri in «▾ Tutte le fatture con i filtri»; nessun SQL nuovo: si carica dopo `175` e dopo js/43, 44, 45 e 146, avvolge loadFatture), `177-contratto-canone.js` (F22.5, contratto di manutenzione nella scheda Periodicità: modalità di fatturazione a intervento, a canone o mista, calcolo del canone con presidi, controlli, prezzi e uscite (D o quota di giro), clausole e sede oltre 300 km con conferma, rate del canone senza buono e «🧾 Prepara la bozza» anche nel gruppo «📋 Da fare» di js/176, contratto scaduto bloccato con «🙋 Chiedi lo sblocco al titolare» e «🔓 Sblocca»; database sql/361, senza il file nulla di nuovo: si carica dopo `176`, avvolge caricaContrattoManutenzione e completaPayloadContratto di js/39; js/08, js/39, js/43 e js/176 lo chiamano se c'è), `178-corsi-tecnico-intervento.js` (F22.6, corsi e visite assegnando un tecnico a un intervento: corsi richiesti dai presidi della sede e dalle parole nelle note (evacuatori di fumo → lavori in quota; riserva idrica, vasca di accumulo, serbatoio nell'ubicazione di pompe e sprinkler o nelle note → spazi confinati; le parole dei corsi del catalogo solo nelle note), documenti del tecnico e visita di idoneità; SOLO avviso giallo nella finestra e conferma al salvataggio, nessun blocco; nessun SQL nuovo: si carica dopo `177` e dopo js/41 e js/42, avvolge setModalMode, openEditOdl, apriEditOdlCal, saveOdl, salvaEditOdlCal, ctDrop, schedulaOdl, riprogrammaOdlPiano, schedulaRipartenzaPiano, aggiornaOdlPiano, pianificaDaTicket e creaInterventoGaranzia), `179-buono-fattura-ripartenza.js` (F22.9, riga da fatturare dal buono: presidi controllati ai prezzi del contratto o del catalogo con la fascia attiva (T3, mai lo storico), diritto di uscita o quota di giro dai km della sede, attesa e spese di accesso proposte non spuntate, «Visita minima» calcolata che porta il totale al minimo; riquadro «💶 Riga da fatturare» nel buono, avviso giallo delle parole interne nella bozza; «Cosa tocca a me» del tecnico dopo le 20 con i buoni di oggi aperti e del capo tecnico il mattino dopo; nessun SQL (il registro dei controlli del portale, sql/364, è in js/02): si carica dopo `178` e dopo js/42, 43, 46, 139, 177, avvolge aggiornaTotaliFattura; js/42 e js/43 lo chiamano se c'è) e per ultimo `19-init.js` (avvio). Le estensioni 20–66 possono ridefinire funzioni dei moduli precedenti: l'ordine di caricamento va rispettato. Tra `72-modelli-pdf.js` e `19-init.js` si caricano le estensioni più recenti in ordine di numero (l'ordine esatto è quello di `index.html`); `151-scheda-compartimentazione.js` (scheda di rilievo della compartimentazione: zona di lavorazione, classe unica, riferimento e data delle fonti, righe degli attraversamenti; database sql/312), che va dopo `56-motore-schede.js`, `17-progetti.js` e `18-preventivi.js` perché ne avvolge le funzioni.

## Stato del progetto

Il gestionale è in evoluzione. Le modifiche vanno testate prima in locale e poi pubblicate sul branch destinato a GitHub Pages.

## Cartella `sql/` (repository privato)

`sql/` contiene lo schema del database, le policy RLS, le funzioni RPC e la
procedura di backup (`sql/BACKUP.md`). È un **repository git separato e privato**
ed è esclusa da questo repository tramite `.gitignore`, perché questo viene
pubblicato con GitHub Pages. Per lavorarci: `cd sql` e usare git normalmente.
I backup con dati dei clienti non vanno in nessuno dei due repository.
