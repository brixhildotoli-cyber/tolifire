# Verbale di collaudo del primo rilascio (F21.10)

Collaudo del giro completo di una commessa e di 10 casi anomali, uno per
ruolo, prima della pubblicazione del primo rilascio. Due parti:

1. **Prova automatica** (fatta il 21/12/2026): un programma entra nel sito come
   ciascun ruolo, con i permessi veri di quel ruolo, su una copia del database
   uguale alla produzione. Una parte dei passaggi usa le finestre e le funzioni
   delle pagine del sito, molti altri chiamano direttamente le funzioni del
   database che i bottoni usano (elenco sotto, in «Limiti»). Esito nella
   colonna «Prova automatica».
2. **Prova con le persone vere** (da fare): ogni persona fa i suoi passaggi sul
   progetto di prova, seguendo lo stesso ordine. Chi guarda scrive nella
   colonna «Con le persone» *passa* oppure *non passa: perché*.

Il titolare firma in fondo solo quando tutte le righe passano con le persone
(o sono state corrette e riprovate). Solo dopo la firma si pubblica.

## Come è stata fatta la prova automatica

- Database: copia locale del backup della produzione del 18/12 con gli
  aggiornamenti eseguiti in produzione (fino a sql/355; senza 241, 311-315,
  la Cassa e sql/356). Una seconda prova con sql/356 (revisioni del documento
  finale, non ancora in produzione) dà lo stesso esito.
- Utenti: uno per ruolo (rappresentante, commerciale cioè Acquisti, segreteria,
  capo tecnico, tecnico, ingegnere, titolare). Il ruolo contabile non si usa.
- Cliente di prova «PROVA F21.10 Condominio Arno», 2 porte REI 60 (P-01, P-02)
  e un noleggio PLE. Alla fine i dati di prova si tolgono da soli.
- Limiti della prova automatica (per questo serve la prova con le persone):
  - il login e l'archivio dei file (PDF, foto) sono simulati, email e PEC non
    partono davvero, le notifiche sul telefono non si provano;
  - passano dalle finestre e dalle funzioni delle pagine: cliente, progetto e
    invio (G1), preventivo, PDF e invio (G2), esito del cliente (G3), anticipo e
    accredito (G4), squadra del giorno con il controllo dei corsi (G7), POS:
    genera, approva, carica il firmato, invia (G8), documento finale: manda al
    controllo, manda alla firma, carica il firmato (G11), «Omologazioni da
    vedere» e «✓ Visto» (A3), «Documenti da sollecitare» (A7);
  - chiamano direttamente le funzioni del database (le stesse dei bottoni, con
    l'utente del ruolo): scheda porte e posizioni del rilievo (G1), offerta del
    fornitore (G2), ordine, «Materiali ordinati», «Presa in carico» (G6),
    caposquadra (G7), date, voci e consegna del faldone (G9), conferma e arrivo
    dell'ordine, DoP, checklist di posa, giornale, fine lavori (G10), caricamento
    della dichiarazione (G11), fattura finale, pagamenti, consegna e chiusura
    (G12), e tutti i casi A1, A2, A4-A10;
  - dati di partenza scritti come amministratore, senza passare dal sito: il
    patentino PLE del tecnico (G7), il tecnico nel personale del faldone (G8),
    formazione e idoneità del tecnico (G9), la commessa «In corso» dei casi
    A2, A4, A7 e la commessa appena nata del caso A5 (scritte con i trigger
    spenti, con il loro preventivo);
  - alla fine la prova toglie tutto quello che ha creato (anche avvisi, fatture,
    righe collegate e file dell'archivio finto): i conteggi di tutte le tabelle
    prima e dopo coincidono. Resta solo il registro delle azioni
    (registro_azioni), che tiene traccia anche del collaudo.
- Per rifarla: `test/collaudo-primo-rilascio.spec.js` (istruzioni in testa al
  file e in `test/README.md`). Esito atteso: «ESITO: TUTTO OK».

## Giro completo

| N. | Ruolo | Passaggio | Prova automatica | Con le persone |
|---|---|---|---|---|
| G1 | rappresentante | Rilievo porte: cliente, progetto tecnico, scheda Porte e portoni REI con 2 posizioni, invio | passa: cliente, progetto con allegato, scheda porte REI (2 porte REI 60 90×210) con P-01 e P-02, progetto inviato ad Acquisti | |
| G2 | commerciale | Preventivo: dal progetto ricevuto, voci, offerta del fornitore scelta, PDF al cliente inviato al rappresentante | passa: preventivo n. 168 da 2550,00 € (porte REI + noleggio PLE), offerta del fornitore scelta, PDF del cliente generato e inviato a titolare e rappresentante | |
| G3 | rappresentante | Accettazione del cliente con allegato firmato e anticipo del 30% | passa: preventivo «in attesa dell'anticipo» (30%), allegato caricato | |
| G4 | segreteria | Anticipo: fattura d'anticipo e accredito verificato, nasce la commessa; dati di fatturazione del cliente completati | passa: fattura d'anticipo F2110-ANT e accredito registrati; preventivo accettato; commessa 2026-008 nata in stato «approvata»; dati di fatturazione del cliente completati | |
| G5 | capo_tecnico | Commessa: il capo tecnico la vede e la apre | passa: commessa 2026-008 aperta dal capo tecnico | |
| G6 | commerciale | Ordine al fornitore dall'offerta scelta, poi «Materiali ordinati» (rappresentante) e «Presa in carico» (capo tecnico) | passa: ordine creato (2 porte, arrivo oggi); commessa «in_preparazione» | |
| G7 | capo_tecnico | Squadra con controllo corsi: il tecnico senza PLE è segnalato, si sceglie quello con il PLE | passa: corsi richiesti «🎓 Corsi richiesti da questa commessa: Patentino PLE (piattaforme di lavoro elev»; tecnico senza PLE «manca … PLE»; squadra di oggi con il tecnico abilitato | |
| G8 | segreteria | POS: generato (segreteria), approvato (titolare), firmato caricato e inviato al coordinatore | passa: POS rev. 0 generato nel faldone con 1 persona del faldone, approvato dal titolare, firmato (PAdES) caricato, inviato via PEC | |
| G9 | segreteria | Faldone: date dei lavori, documenti del personale, voci spuntate, faldone consegnato e commessa «Pronta» | passa: date dei lavori, 4 voci del faldone, faldone consegnato, commessa «pronta» | |
| G10 | tecnico | Cantiere: materiale arrivato con DoP, in corso, checklist di posa delle 2 porte, giornale, fine lavori | passa: ordine arrivato con lotto/DoP; in corso; checklist di posa 2 su 2 (foto comprese); giornale del caposquadra; fine lavori | |
| G11 | ingegnere | Documento finale: corretta posa in raccolta, controllata dal capo tecnico, firmata dall'ingegnere | passa: corretta posa: in raccolta → «📨 Manda al controllo» (segreteria) → «✓ Controllato: manda alla firma» (capo tecnico, 0 mancanze) → firmato (ingegnere, PDF firmato) | |
| G12 | segreteria | Fattura finale emessa, saldo incassato, documento consegnato al cliente, commessa chiusa | passa: fatture: finale 2177.70 pagata; corretta posa consegnata via PEC senza domande sul saldo; commessa chiusa | |

Nel giro sono provati anche: il controllo dei corsi della squadra (il tecnico
senza patentino PLE è segnalato «manca … PLE»), il POS firmato (PAdES) e
inviato via PEC, il faldone consegnato, la checklist di posa con le foto dal
telefono, il documento finale che passa da segreteria a capo tecnico a
ingegnere, la fattura finale pagata e la consegna del documento senza domande
sul saldo.

## I 10 casi anomali (uno per ruolo)

I casi A2, A4 e A7 usano una seconda commessa «In corso» dello stesso cliente
(«cantiere aperto»), perché la commessa del giro a quel punto è chiusa. Il caso
A5 usa una terza commessa appena nata.

| N. | Ruolo | Caso | Prova automatica | Con le persone |
|---|---|---|---|---|
| A1 | tecnico | Fermo: cliente assente all'arrivo (attesa 30 minuti), avviso al capo tecnico | passa: fermo registrato; avvisi a: capo_tecnico,segreteria,titolare | |
| A2 | capo_tecnico | Extra in cantiere: lavoro extra chiesto dal cliente, progetto della variante al rappresentante e avviso ad Acquisti | passa: lavoro extra registrato; progetto della variante per il rappresentante (1 inviato_a_commerciale); avvisi a: commerciale | |
| A3 | commerciale | Posizione bloccata: all'arrivo il capo tecnico segna l'omologazione diversa, Acquisti la trova in «Omologazioni da vedere» e la segna vista | passa: omologazione diversa segnata all'arrivo; Acquisti la vede e la segna «✓ Visto»; l'ingegnere non la vede (righe dell'ordine lette: 0, elenco vuoto o non disponibile) | |
| A4 | commerciale | Materiale in ritardo: ordine con arrivo previsto passato e non arrivato, segnalato in commessa | passa: ordine con arrivo previsto 3 giorni fa: la sua riga nella commessa dice «arrivo previsto 18/12/2026 (in ritardo)» | |
| A5 | rappresentante | Annullamento del cliente: il rappresentante non può annullare, il titolare annulla con il motivo | passa: rappresentante rifiutato (solo il titolare annulla); titolare: commessa annullata con il motivo | |
| A6 | capo_tecnico | Infortunio di prova in cantiere: avviso urgente a titolare e segreteria | passa: infortunio registrato; avvisi a: capo_tecnico(urgente),segreteria(urgente),titolare(urgente) | |
| A7 | commerciale | Certificato mancante: materiale arrivato 4 giorni fa senza DoP, il capo tecnico lo vede in commessa e Acquisti tra i documenti da sollecitare | passa: capo tecnico: «📑 Documenti: 0 su 1 riga con la DoP … ⚠️ manca la DoP»; Acquisti: tra i «documenti da sollecitare» | |
| A8 | segreteria | Fattura contestata: il titolare la segna con il motivo, la segreteria la legge per rispondere al cliente | passa: contestata dal titolare; la segreteria la legge (true/Il cliente contesta le ore di posa); la segreteria da console non la toglie (42501) | |
| A9 | capo_tecnico | Tecnico malato: assenza di domani segnata dal capo tecnico, la segreteria la vede da console rifiutata | passa: assenza di domani registrata dal capo tecnico e visibile negli impegni della squadra; segreteria rifiutata (42501, la segna il capo tecnico) | |
| A10 | tecnico | Caso non previsto: fermo «altro» dal cantiere, il capo tecnico chiede all'ingegnere, che risponde | passa: fermo «altro» del tecnico (avviso al capo tecnico); domanda n. 1 all'ingegnere con risposta; il tecnico non apre domande sulla commessa (42501) | |

## Correzioni fatte durante il collaudo

| Cosa non andava | Correzione | Come si vede |
|---|---|---|
| Il POS di commessa usciva sempre con «0 persone» e la mancanza «Personale: nessuna persona nel faldone», anche con i tecnici nel faldone: il sito leggeva il personale con una funzione del database che gli utenti non possono usare. | Il POS legge il personale con la stessa funzione del riquadro del faldone (js/116). Nessuna modifica al database. | Segreteria, commessa con un tecnico nel faldone, «Genera il POS»: il riepilogo dice «1 persona» e il PDF ha la tabella del personale con i corsi. |

Nessun SQL nuovo da eseguire.

## Differenze dalla casistica (da decidere, non cambiate)

Il collaudo non cambia flussi, bottoni o obblighi dei ruoli. Questi casi
passano con il flusso di oggi, ma la casistica dice un'altra cosa: decide il
titolare.

| Caso | Oggi nel gestionale | La casistica dice |
|---|---|---|
| A3 Posizione bloccata (omologazione diversa all'arrivo) | La segna il capo tecnico; la vedono e la chiudono Acquisti e titolare («Omologazioni da vedere», «✓ Visto»). L'ingegnere non la vede. | Decide l'ingegnere. |
| A8 Fattura contestata | La segna solo il titolare; la segreteria la legge ma non la toglie. | La segnano venditore o segreteria (F23.1, da fare). |
| A9 Tecnico malato | L'assenza la segnano capo tecnico e titolare. | Il tecnico o il caposquadra segnano «Assenza oggi». |
| A10 Caso non previsto | Non c'è ancora «Ho un problema» (F24.7, da fare): il tecnico usa «Fermo» → «altro», il capo tecnico chiede all'ingegnere con «❓ Domande». Il tecnico non apre domande sulla commessa. | Pulsante «Ho un problema» con l'elenco dei casi. |
| A2 Extra in cantiere | Il progetto della variante va subito ad Acquisti, l'avviso va ad Acquisti; il rappresentante lo trova tra i suoi progetti. | Avviso anche al rappresentante. |

## Le altre prove automatiche (stessa copia della produzione)

Tutte le prove già esistenti di commessa, preventivi, acquisti, sicurezza,
documenti finali e fatture rifatte sulla copia uguale alla produzione.

| Esito | Prove |
|---|---|
| Passano | smoke (9 ruoli), documenti-finali, documenti-finali-firma, firma-in-blocco, firmatari-abilitati, dichiarazione-parziale, dichiarazioni-pdf, revisioni-documento-finale (senza e con sql/356), fattura-finale-saldo, fatturazione-segreteria, stato-pagamenti, anticipi-attesa, annulla-accredito, promesse-pagamento (*), annulla-preventivo, varianti-preventivo, revisioni-preventivo, sconto-per-voce, sconto-rappresentante, preventivo-pdf-esterno, ricarico-scaglioni, corsi-preventivo, condizioni-cliente, ordini-liberi, ordini-sopra-offerta, resi-ordini, documenti-arrivo, affidabilita-fornitori, scadenze-fornitori, materiale-cliente, kit-standard, noli-attrezzature, stati-commessa, presa-in-carico, elimina-commessa, squadra-assenze, faldone-d9, ispezioni-faldone, idoneita, pos-commessa (dopo la correzione), pos-invio, pos-revisione, firme-documenti, eventi-sicurezza, destinatari-domande, giornale-caposquadra, checklist-posa, posizioni-cantiere, avanzamento-calcolato, fine-lavori, subappaltatori-cantiere, dichiarazione-subappaltatore, modelli-porte, fascicolo-sede, link-caricamento, fermi-cantiere (con sql/356) |
| Passano le prove del sito, la prova si ferma su un controllo del database non ancora eseguito (sql/312, 241, 314, 356): non è un errore del sito | motore-schede, posizioni, progetto-rappresentante, sospensione-commessa, squadra-corsi, scheda-oggetto |
| Da sistemare nella prova, non nel sito | differenze-cantiere: tutte le verifiche passano, ma alla fine resta una riga del registro degli invii delle notifiche (la prova non la toglie); finestre-dashboard-fotografia: confronta con una fotografia delle dashboard di un altro giorno (date e dati cambiati) |
| Non avviate (servono condizioni particolari) | genera-voci-modello, campi-fiscali-fatture (il caso «fattura contestata» è nel collaudo, A8), anticipo-paga-il |

(*) promesse-pagamento sceglie la prima fattura emessa: nella copia della
produzione è già pagata e il bottone «📅 Paga il…» giustamente non c'è. Rifatta
con quella rata aperta: passa. Alcune prove sono state rifatte senza
l'archivio dei file finto (sconto-per-voce, sconto-rappresentante,
preventivo-pdf-esterno, link-caricamento): con quello le prove non trovano il
PDF caricato.

## Limiti noti (non sono errori del collaudo)

- Firma in blocco (F21.8): un documento con un errore di posa deciso
  («Rifai la posa») o una contestazione decisa resta spuntabile nella firma in
  blocco. Lasciato così per decisione della programmatrice.
- sql/356 (revisioni del documento finale) non è ancora in produzione: il giro
  passa senza e con sql/356.
- Nella prova automatica login, file, email, PEC e notifiche sul telefono sono
  simulati: si controllano con le persone vere.

## Checklist dei «fatto quando» del primo rilascio (P1)

Le task segnate «primo rilascio» nel piano. Stato preso dal piano del
21/12/2026. Le righe tra parentesi sono del vecchio piano. Nell'ultima
colonna il titolare segna ✓ se il «fatto quando» è verificato, oppure il
motivo per cui si pubblica lo stesso.

| ID | Task | Stato nel piano | Fatto quando | Verificato |
|---|---|---|---|---|
| (F0.1) | Repo pulito e branch di sviluppo | Fatto (vecchio piano) | già nel gestionale prima del pacchetto F13-F27 | |
| (F0.3) | Schema, RPC e policy nel repo + ripristino provato | Fatto (vecchio piano) | già nel gestionale prima del pacchetto F13-F27 | |
| (F0.7) | Ristima dopo la Fase 0 | ? | senza task nuova: da chiarire con la programmatrice | |
| (F1.1) | Censimento RLS, bucket e RPC | Fatto (vecchio piano) | già nel gestionale prima del pacchetto F13-F27 | |
| (F1.3) | Policy per ruolo: anagrafiche, interventi, presidi | Fatto (vecchio piano) | già nel gestionale prima del pacchetto F13-F27 | |
| (F1.4) | Policy per ruolo: progetti, preventivi, fornitori, catalogo, fatture | Fatto (vecchio piano) | già nel gestionale prima del pacchetto F13-F27 | |
| (F1.6) | Portale clienti con token | Fatto (vecchio piano) | già nel gestionale prima del pacchetto F13-F27 | |
| (F1.7) | Policy sui bucket | Fatto (vecchio piano) | già nel gestionale prima del pacchetto F13-F27 | |
| (F1.8) | Attivazione RLS in produzione (con conferma Toli) | Fatto (vecchio piano) | già nel gestionale prima del pacchetto F13-F27 | |
| (F2.1) | Chiudere l'intervento pianificato invece di crearne uno nuovo | Fatto (vecchio piano) | già nel gestionale prima del pacchetto F13-F27 | |
| (F2.6) | Rimuovere codice morto (con conferma Toli) | Fatto (vecchio piano) | già nel gestionale prima del pacchetto F13-F27 | |
| (F3.2) | Nuovo ruolo Capo Operativo | ? | senza task nuova: da chiarire con la programmatrice | |
| (F3.26) | Ristima a fine Fase 3 | ? | senza task nuova: da chiarire con la programmatrice | |
| (F7.6) | Registrazione fatture e accredito | ? | senza task nuova: da chiarire con la programmatrice | |
| (F7.10) | Pagina Commesse e cartella documenti | Fatto (vecchio piano) | già nel gestionale prima del pacchetto F13-F27 | |
| F13.1 | CLAUDE.md: decisioni di Toli del 03/11 e regola delle tabelle nuove | Fatto | CLAUDE.md ha il punto 11 con le 19 decisioni e la regola nuova; grep 'capo_operativo' solo nelle frasi 'non e' un ruolo'; la soglia 3.000 EUR e' ancora descritta come fissa nel DB; CODICE-MORTO.md non cita app.js. | |
| F13.2 | Fix urgenti flusso fornitori | Fatto | Con l'utente commerciale: dopo 'Genera PDF' della richiesta al fornitore compare il pulsante 'inviata' e dopo il ricaricamento lo stato resta; usare due volte la stessa quotazione aggiorna la stessa voce (gia' cosi'). Node… | |
| F13.3 | Bug minori e pagine del titolare | Fatto | I tre bug non si riproducono; il titolare apre pg-fornitori, pg-progetti, pg-verifiche-tecniche e pg-info | |
| F14.1 | Indirizzi per scheda e tasto indietro | Fatto | Un link di prova #/preventivo/<id> mandato per email apre quel preventivo anche partendo non loggati (dopo il login); il tasto indietro del telefono torna alla scheda precedente; il ricaricamento resta sulla stessa scheda.… | |
| F14.2 | Impostazioni: regole e soglie | Fatto | Test: per ogni soglia un caso nello smoke test (es. con soglia spese 60 € una spesa fuori budget di 55 € va ad Acquisti (commerciale)) | |
| F14.3 | Festività, giorni lavorativi e controllo orario | Fatto | Con data di prova venerdì 4/12/2026 + 2 gg lav. risulta mercoledì 9/12 (salta l'8/12) | |
| F14.4 | Motore unico delle scadenze | Fatto | Cambiando da 2 a 3 gg lav. la riga 'integrazione venditore' il promemoria di prova arriva un giorno dopo senza toccare il codice; un avviso di prova risale come scritto nella sua riga | |
| F14.5 | Avvisi e 'Cosa tocca a me' | Fatto | Un avviso di prova al rappresentante compare col badge da telefono, apre il preventivo giusto e si chiude con 'fatto'; lasciato scadere, dopo 1 gg lav. compare al responsabile e dopo un altro al titolare. Senza sql/65 eseguito… | |
| F14.6 | Avvisi urgenti immediati (notifica sul telefono) | Bloccato | Un avviso urgente di prova delle 10:00 arriva come notifica sul telefono del titolare entro 1 minuto e come email; un avviso normale arriva solo nel riepilogo delle 8:00. Senza sql/66 eseguito il sito funziona come prima,… | |
| F14.7 | Pagina 'Decisioni del titolare' | Fatto | Uno sblocco margine di prova si approva dalla pagina dal telefono e sparisce dalla lista | |
| F14.8 | Progetto Supabase di prova | Bloccato | L'indirizzo di prova e quello di produzione sono diversi e puntano a due progetti Supabase diversi; dall'URL di prova si entra con i 9 utenti di test; il banner rosso compare solo in prova; il piano Pro risulta attivo in… | |
| F14.9 | Smoke test automatico per ruolo | Fatto | Lo script gira in meno di 10 minuti e fallisce se si toglie di proposito una pagina da PAGINE_RUOLO. | |
| F14.10 | Backup automatico giornaliero | Bloccato | Esiste il backup di ieri; un ripristino dal backup sul progetto di prova riesce. | |
| F14.11 | Funzioni ruolo e registro azioni | Fatto | Cambiare lo stato di un preventivo crea una riga con autore e ora; un DELETE su registro_azioni da qualsiasi utente fallisce; un tecnico che manda x-agito-come riceve errore | |
| F14.12 | Motore unico di stati e azioni | Fatto | Un oggetto di prova con 3 stati: l'azione non ammessa per il ruolo è rifiutata dal database; quella ammessa scrive il registro e crea l'avviso; il pulsante compare solo a chi può usarlo. Senza sql/68 eseguito il sito funziona… | |
| F14.13 | Script matrice permessi | Fatto | Lo script dà OK su tutte le righe; una policy sbagliata di proposito viene segnalata col nome della tabella. | |
| F14.14 | Assenze del personale | Fatto | Con l'utente capo_tecnico: segnando un tecnico assente oggi, i suoi interventi di oggi compaiono nel suo 'Cosa tocca a me' da riassegnare e la segreteria vede i clienti da avvisare; non esiste nessuna impostazione di… | |
| F14.15 | Domande nel gestionale | Fatto | Acquisti (commerciale) chiede una cosa all'ingegnere; senza risposta dopo 1 gg lav. compare al titolare. Senza sql/70 eseguito il sito funziona come prima, senza errori; node --check ok sui js toccati e guida Info aggiornata. | |
| F14.16 | Una scheda per oggetto con 'Collegati' | Fatto | Lo stesso preventivo aperto da dashboard, cliente, ricerca e avviso mostra le stesse azioni per lo stesso ruolo (test automatico che confronta l'elenco delle azioni nelle 4 strade). Node --check ok sui js toccati e guida Info… | |
| F14.17 | 'Entra come' (parte 1: interfaccia) | Fatto | Toli come Acquisti (commerciale) vede esattamente menu e liste dell'utente Acquisti (commerciale) di prova | |
| F14.18 | 'Entra come' (parte 2: database e registro) | Fatto | Toli come Acquisti (commerciale) prova a sbloccare un margine e il database lo rifiuta (Acquisti (commerciale) non può); come Acquisti (commerciale) invia un preventivo e nel registro risulta 'Toli come Acquisti (commerciale)' | |
| F14.19 | 'Annulla' e richiesta di correzione per tutti | Fatto | Un tecnico di prova annulla da solo un avviso chiuso 5 minuti prima; dopo 24 h il pulsante diventa 'Chiedi correzione' e la richiesta arriva al responsabile. Senza sql/72 eseguito il sito funziona come prima, senza errori. | |
| F14.20 | Deleghe del titolare | Fatto | Con delega spese fino a 150 € ad Acquisti (commerciale), una spesa fuori budget di 120 € non arriva al titolare; con il titolare in ferie uno sblocco margine entro la delega lo approva il delegato generale | |
| F14.21 | Riassegnazione delle pratiche | Fatto | 20 pratiche di prova spostate in un'operazione con lo storico; un utente in uscita con pratiche aperte non risulta 'uscita completata' | |
| F15.1 | Catalogo lavorazioni in tabella | Fatto | Il titolare aggiunge un valore al menu 'tipo servizio' di Sigillature dalla pagina e lo vede subito nella scheda | |
| F15.2 | Tabella posizioni | Fatto | Su un progetto di prova si creano P-01..P-10 duplicando P-01, e si cambia la misura della P-07 | |
| F15.3 | Motore schede (1a: disegno e salvataggio) | Fatto | Il rappresentante di prova compila una scheda porte disegnata dal motore sul telefono (390 px), la salva, la riapre con gli stessi dati; le schede scritte a mano di js/18 funzionano come prima | |
| F15.5 | Motore schede (parte 2: fonti e migrazione) | Fatto | Una porta con classe EI 60 senza fonte non si invia; con fonte 'come esistente' e foto targhetta sì | |
| F15.6 | Migrazione schede (porte REI, estintori, rilevazione incendi) | Fatto | I progetti esistenti di porte REI, estintori e rilevazione incendi si aprono nel motore con tutti i dati; un campo rinominato dal titolare tiene lo stesso codice e il PDF continua a leggerlo | |
| F15.8 | Blocco comune e controlli di invio | Fatto | Un progetto con un campo 'serve al prezzo' vuoto o con 'da verificare' non si invia; un campo facoltativo vuoto non blocca. Node --check ok sui js toccati e guida Info aggiornata. | |
| F15.9 | Foto e video | Fatto | Un video di 40 MB dal telefono si carica; la stessa foto su due posizioni viene rifiutata | |
| F15.10 | Import del catalogo lavorazioni | Fatto | Il foglio di prova con 2 lavorazioni e 30 campi si importa senza errori e le schede si aprono | |
| F15.11 | App installabile offline con coda di invio | Fatto | In modalità aereo l'app si apre, si compila una scheda con 3 foto; riattivata la rete tutto arriva una volta sola. Node --check ok sui js toccati e guida Info aggiornata. | |
| F15.12 | Offline: dati in lettura sul telefono | Fatto | In modalità aereo si apre la scheda di un progetto già visto e si compila una posizione nuova con i menu della lavorazione; dopo 7 gg la cache degli attestati non si apre più | |
| F15.13 | Smistamento automatico per famiglia | Fatto | Con l'utente rappresentante: un progetto con porte standard e vernice inviato -> le porte compaiono al commerciale in 'Da preventivare', la vernice all'ingegnere; un progetto da 35.000 EUR va all'ingegnere e il bottone 'Invia… | |
| F15.14 | Migrazione dei progetti e preventivi aperti | Fatto | Anteprima con l'elenco dei progetti aperti mandata a Toli; dopo l'update nessun progetto ha uno stato sconosciuto, i conteggi per stato prima/dopo coincidono e 'Da preventivare' del commerciale mostra gli stessi progetti. Un… | |
| F15.18 | Integrazioni con motivo e promemoria | Fatto | Con l'orologio di prova +2 gg lav. compare il promemoria; +7 gg l'avviso al titolare | |
| F15.19 | Coda ingegnere, campione e tempi | Fatto | La coda mostra corsia e attesa; con 20 pratiche verdi di prova la 10ª e la 20ª in ordine di arrivo arrivano anche all'ingegnere | |
| F16.1 | Ricarico a scaglioni progressivi sul costo totale, riserva imprevisti 3% e blocco del margine 29% | Fatto | Con l'utente commerciale: voci per 1.500 EUR -> costo con riserva 1.545,00, prezzo proposto 2.626,50 (70%); voci per 12.000 EUR con provvigione 5% -> 12.360,00 + 1.400 + 4.400 + 1.062 = 19.222,00 (margine dopo provvigione… | |
| F16.2 | Catalogo stabile: pulizia e import senza cancellazione | Fatto | Due import di fila dello stesso file non cambiano gli id; un codice tolto dal file resta con attivo=false | |
| F16.6 | Richieste fornitori: tipo prodotto e menu chiusi | Fatto | Non si compone 'multiuso in legno'; colore non confermato o 'non noto' in una definitiva bloccano l'invio | |
| F16.7 | Motore unico dei PDF da modello | Fatto | Lo stesso modello di prova produce un PDF con tabella, testi fissi e revisione; cambiando un testo fisso nel modello il PDF successivo lo riporta | |
| F16.8 | Dati da chiedere al cliente | Bloccato | Una scheda vernice senza classe R genera la richiesta 'classe R da progetto' e il progetto non va ad Acquisti (commerciale) | |
| F16.9 | PDF richiesta fornitore per sezione | Fatto | Un fornitore porte riceve solo le porte, senza note interne, con la scadenza | |
| F16.11 | Stati fornitore con controlli | Fatto | Non si segna risposta ricevuta senza prezzo per posizione e allegato | |
| F16.15 | Voci del preventivo strutturate | Fatto | Un preventivo di prova ha 2 gruppi con le voci sotto; cambiare una quantità senza motivo non salva | |
| F16.16 | Voci obbligatorie (1: tabella e blocchi) | Fatto | Un preventivo porte senza trasporto o dichiarazione non si invia; il commerciale non cancella la voce obbligatoria nemmeno da console; il titolare la toglie con motivo | |
| F16.18 | Rese e giorni uomo | Fatto | Con resa porte 3/giorno per 2 persone, 6 porte → 2 gg × 2 persone generati in automatico; senza tempi di consegna l'invio è bloccato | |
| F16.19 | Noli: domanda obbligatoria e regole base | Fatto | Una posizione con altezza 5 m propone la PLE; senza risposta alla domanda l'invio è bloccato | |
| F16.20 | Modelli in tabella e valutatore sicuro delle formule | Fatto | Una formula con un nome di campo inesistente o con un'istruzione non ammessa viene rifiutata al salvataggio; una formula giusta su una posizione di prova dà il numero atteso | |
| F16.21 | Modelli porte ed estintori e generazione delle voci | Fatto | Da 3 posizioni porte (una a 2 ante) nascono 3 gruppi con il selettore solo sulla doppia; cambiando la quantità di una porta la correzione manuale del costo resta; attivando una nuova versione del modello i preventivi già fatti… | |
| F16.22 | Regola di transizione: lavorazione senza modello | Fatto | Un preventivo cartongesso senza modello si invia solo con trasporto, documentazione, giorni e risposta noli; con la data di attivazione superata compare l'avviso al titolare | |
| F16.23 | Voce fuori modello | Fatto | Una voce fuori modello blocca l'invio finché non è approvata | |
| F16.24 | Editor dei modelli (anticipato) | Fatto | L'ingegnere salva la v2 di un modello come bozza dall'editor, il titolare la attiva, i preventivi vecchi restano sulla v1; Acquisti (commerciale) compila un modello nuovo senza intervento della programmatrice | |
| F16.39 | Condizioni contrattuali del cliente | Fatto | Con l'utente rappresentante: un preventivo a un ente pubblico senza CIG non si accetta; un cliente con anticipo di default 30% propone il 30% nella finestra 'Accettato dal cliente'; l'esenzione dall'anticipo la mette solo il… | |
| F16.47 | Firma su schermo (componente) | Bloccato | Il referente di prova firma con il dito sul telefono e l'immagine compare nel PDF con nome, data e ora | |
| F17.1 | Matrice fornitori e limite per tipo | Bloccato | Acquisti (commerciale) vede solo i fornitori abilitati per tipo e classe | |
| F17.2 | Scadenze fornitori e solleciti | Fatto | Una richiesta senza risposta genera l'avviso di telefonata e poi quello al titolare | |
| F17.13 | Mezzi aziendali, incidenti stradali e multe | Fatto | Una multa di prova del 10/03 su un furgone assegnato al tecnico X propone X come conducente e crea la scadenza del 09/05; una revisione che scade tra 25 gg genera l'avviso | |
| F18.1 | Invio al cliente, accettazione e tabella commesse | Fatto | Con l'utente rappresentante: preventivo inviato al cliente con scadenza obbligatoria, avviso a 5 giorni, scaduto da solo alla data; accettando l'alternativa A con allegato la B diventa 'superato'; con anticipo la commessa NON… | |
| F18.2 | Revisioni del preventivo e varianti | Fatto | Da R0 nasce R1; R0 non si può più accettare; il margine di R1 è ricontrollato | |
| F18.3 | Regole commerciali: stima, richiami, conferma scritta, ordine del cliente | Fatto | Un preventivo inviato da 7 gg di prova genera il richiamo; un ordine del cliente con pagamento a 90 gg non diventa accettazione senza OK del titolare; una stima di massima non ha il pulsante 'accettato' | |
| F18.4 | Anticipo atteso e lista Segreteria | Fatto | Con l'utente segreteria: l'anticipo da fatturare compare nella lista; con la data di prova +7 e +15 giorni il rappresentante vede il promemoria, a +30 il titolare l'avviso in 'Cosa tocca a me', a +60 la riga nella pagina… | |
| F18.5 | Vendita semplice | Fatto | Due cartelli e un estintore per 180 € si vendono con DDT e pagamento registrato, senza commessa | |
| F18.6 | Versione congelata della commessa | Bloccato | Modificando il preventivo dopo l'accettazione il cantiere vede la v1 finché la variante non è accettata, poi la v2 col bollino; la vista non ha colonne prezzo | |
| F18.8 | Stati della commessa | Fatto | Con l'utente capo_tecnico: una commessa senza faldone non passa a pronta; con materiali senza data compare il suggerimento ma lo stato non cambia da solo; la commessa sospesa dal cliente mostra il motivo; il rappresentante non… | |
| F18.9 | Presa in carico del capo tecnico | Fatto | Senza presa in carico la commessa resta in approvata; una commessa da 12.000 € non si prende in carico senza il passaggio registrato | |
| F18.10 | Commesse importate | Bloccato | Una commessa importata di prova va in in_corso senza anticipo e chiude | |
| F18.11 | Corsia urgenza | Bloccato | Con l'utente capo_tecnico: un'urgenza di 2 porte si chiede in 1 minuto e resta 'da sbloccare' finche' il titolare non la sblocca; il caposquadra aggiunge le posizioni dal telefono, il capo_tecnico le conferma; dopo 48 h senza… | |
| F18.13 | Richieste di spesa e approvazioni | Bloccato | Una richiesta di 120 EUR fuori budget su una commessa con il margine al 29% arriva al titolare (soglia_spesa, passo 6) e non si puo' ordinare; una richiesta 'sicurezza' si ordina subito | |
| F18.14 | Noli con restituzione e inventario attrezzature | Fatto | Un nolo che scade dopodomani genera l'avviso al capo_tecnico e ad Acquisti (commerciale); un trapano segnato guasto dal cantiere risulta fuori uso e non assegnabile | |
| F18.16 | Documenti finali: entità e barra di completezza | Fatto | Una commessa con porte ed elettromagneti ha 2 documenti in raccolta e la barra mostra cosa manca e a chi | |
| F18.17 | Ordini ai fornitori per posizione | Bloccato | Un ordine creato da un'offerta selezionata ha il PDF e le righe documento; senza data confermata non passa a confermato | |
| F18.18 | Arrivo merce e controllo certificati | Fatto | Una porta arrivata con omologazione diversa dall'offerta blocca la posizione; una consegna senza DoP genera il sollecito dopo 2 gg lav | |
| F18.20 | Materiali, ritardi e materiale del cliente | Fatto | Con l'utente capo_tecnico: ogni materiale ha la data; un ritardo su una commessa 'pronta' mostra l'avviso e la proposta, la commessa resta 'pronta' finche' il titolare non conferma il ritorno. Un ruolo non ammesso riceve il… | |
| F18.21 | Reso, materiale sbagliato o danneggiato | Fatto | La causale compare nella commessa e nel report del venerdì | |
| F18.23 | Ordini ai subappaltatori (a corpo, ritenuta, SAL) | Fatto | Con l'utente commerciale: l'ordine di subappalto a corpo di prova nasce sulla commessa con la ritenuta; con le lavorazioni del subappaltatore al 50% il SAL proposto e' meta' importo meno la ritenuta; il capo_tecnico lo vede… | |
| F18.24 | Azioni inverse del titolare | Fatto | Con l'utente titolare: annullando l'accredito di prova (annulla_pagamento_fattura della fattura d'anticipo) il preventivo torna in_attesa_anticipo, la commessa diventa 'annullata' con la nota e il rappresentante riceve… | |
| F18.25 | Sospensione e annullamento commessa | Fatto | Annullando una commessa con ordini aperti compare ad Acquisti (commerciale) l'avviso di annullarli | |
| F19.1 | Catalogo corsi e abilitazioni | Fatto | Il titolare aggiunge il corso 'Abilitazione posa sistema X' con validità 36 mesi e compare nel menu delle matrici | |
| F19.2 | Attestati, visite e idoneità per persona | Fatto | Da console il capo_tecnico non legge persone_idoneita né scarica un attestato; nella vista vede 'PLE: valido fino al 03/2027' per un tecnico | |
| F19.3 | Matrice lavorazione / nolo / mansione -> corsi | Fatto | Per una commessa con PLE e sigillature il gestionale elenca i corsi richiesti per persona e per squadra | |
| F19.4 | Scadenze corsi e piano formazione | Fatto | Un attestato PLE che scade tra 50 gg genera l'avviso e la riga nel piano formazione | |
| F19.5 | Avviso corsi mancanti nel preventivo | Fatto | Un preventivo con PLE quando nessuno ha il corso PLE valido mostra l'avviso e non va in approvazione senza una delle due scelte | |
| F19.6 | Schede rischi per lavorazione (modello di POS) | Fatto | La scheda rischi di 'Sigillature' v1 con 2 prodotti e le loro SDS si importa e si vede in sola lettura dal capo_tecnico | |
| F19.8 | Documenti dell'impresa e dei subappaltatori | Fatto | Un DURC che scade tra 20 gg genera l'avviso; il fascicolo idoneità tecnico-professionale di TOLI si scarica in un PDF | |
| F19.9 | Squadra prevista e mezzi della commessa con controllo corsi | Fatto | Un tecnico senza corso PLE non si può mettere in una commessa con PLE e nessuno può sbloccarlo; un requisito interno mancante lo sblocca solo il titolare con motivo, e lo sblocco compare nel registro | |
| F19.10 | PSC, DUVRI e regime di sicurezza del cantiere | Bloccato | Una commessa con regime 'PSC' senza PSC caricato a 10 gg lav. dall'inizio genera l'avviso e non può diventare pronta | |
| F19.11 | POS di commessa generato in automatico | Fatto | Per una commessa di prova con porte e sigillature il POS esce con 2 schede rischi, 3 persone con corsi e la PLE, senza scrivere a mano | |
| F19.12 | Sicurezza della corsia urgenza | Fatto | Un'urgenza di prova non si apre in cantiere con un tecnico senza corso lavori in quota; il POS d'urgenza esce in un minuto dalle 2 lavorazioni scelte | |
| F19.13 | Approvazione tracciata e firma digitale dei documenti | Fatto | Un POS di prova approvato con il tocco resta 'approvato, da firmare' finché non si carica il PDF firmato; un PDF firmato di un'altra versione viene rifiutato | |
| F19.14 | Controllo, firma e invio del POS | Fatto | Una commessa con POS in da_firmare non passa a pronta; dopo firma e invio sì; il committente lo vede dal portale | |
| F19.15 | Revisione del POS | Fatto | Aggiungendo un tecnico alla squadra dopo l'invio nasce la Rev. 1 e il tecnico resta bloccato fino all'invio | |
| F19.16 | Date inizio e faldone | Fatto | Con un attestato scaduto alla data di inizio o il POS non inviato la commessa non passa a pronta | |
| F19.17 | Entrata e uscita del personale, account compromesso | Bloccato | Un utente di prova disattivato con la sessione aperta riceve errore alla chiamata successiva; un nuovo dipendente senza DPI consegnati risulta bloccato nella squadra | |
| F20.1 | Scheda cantiere con posizioni | Fatto | Il caposquadra di prova apre P-03 dal telefono e vede misura, verso, classe, porta ordinata e foto del vano, senza prezzi | |
| F20.2 | Infortuni e quasi-incidenti | Fatto | Un infortunio di prova con prognosi 5 gg genera l'avviso urgente e la scadenza INAIL a 48 h; un quasi-incidente si registra dal telefono in meno di 1 minuto | |
| F20.3 | Danni al cliente o a terzi | Fatto | Un danno di prova crea l'avviso urgente al titolare e la scadenza della denuncia calcolata dalla polizza | |
| F20.4 | Squadra del giorno e assenze | Fatto | Con l'utente capo_tecnico: un tecnico con patentino PLE scaduto non si mette nella squadra del giorno (errore anche da console), uno con primo soccorso in scadenza da' solo l'avviso; segnando un tecnico assente compaiono i… | |
| F20.5 | Ispezioni, sospensione del CSE e faldone di cantiere | Fatto | In modalità aereo il caposquadra di prova apre POS e attestati della squadra del giorno; una sospensione registrata impedisce di assegnare la squadra finché non c'è il verbale di ripresa | |
| F20.6 | Checklist di posa e foto obbligatorie | Fatto | Una porta senza foto della targhetta non risulta posata e la barra resta incompleta | |
| F20.7 | Giornale di cantiere semplice | Fatto | Con l'utente tecnico indicato come caposquadra: dal telefono (390 px) compila presenti, ore e lavori del giorno, anche in modalita' aereo (arriva al ritorno della rete); il giorno risulta 'da confermare'; il capo_tecnico… | |
| F20.8 | Segnalazione differenze dal cantiere | Fatto | Un vano 5 cm più stretto blocca P-03 e avvisa Acquisti (commerciale) con la foto; un 'supporto non conforme' manda l'avviso urgente all'ingegnere e dopo 4 h lav. al titolare; un extra senza variante accettata non si può… | |
| F20.9 | Fine lavori | Fatto | 'Fine lavori' non si preme con una posizione senza foto obbligatorie; un verbale di prova firmato sul telefono si allega alla commessa; uno mandato via email senza risposta risulta accettato dopo 5 gg lav | |
| F20.10 | Fermi: cause, attesa, riprogrammazione e addebito | Fatto | Un fermo di prova 'cliente assente' dopo 30 min di attesa avvisa il capo_tecnico, genera la riprogrammazione alla Segreteria e la proposta di addebito al titolare | |
| F20.11 | Subappaltatori in cantiere | Fatto | Un subappaltatore di prova assente genera il fermo con la sua causa; una contestazione crea la trattenuta sul suo SAL | |
| F21.1 | Firmatari abilitati | Fatto | Con l'utente titolare: registrato il responsabile tecnico abilitato DM 37/08 con scadenza, la dichiarazione di prova esce con il suo nome; con l'abilitazione scaduta il nome non si propone e il titolare vede l'avviso. Un ruolo… | |
| F21.2 | Modelli PDF corretta posa e DiCo | Fatto | Il PDF di prova di 10 porte esce senza scrivere niente a mano | |
| F21.5 | Documenti finali: controllo, firma e consegna dopo il saldo | Fatto | Una commessa di prova arriva a 'firmato' senza che il titolare tocchi nulla; con la fattura finale non pagata la segreteria non puo' segnare 'inviato' (anche da console) e vede 'In attesa del saldo'; registrato il pagamento… | |
| F21.6 | Dichiarazione parziale | Fatto | Con una porta senza certificato il documento esce parziale con il motivo stampato e la posizione resta aperta con l'avviso mensile | |
| F21.7 | Fattura finale, saldo e chiusura della commessa | Fatto | La fattura finale non si emette con la DiCo in da_firmare; firmata si emette; la commessa non si chiude finche' il documento non e' inviato (dopo il saldo o con l'accordo diverso); il titolare chiude comunque con motivo | |
| F21.10 | Collaudo del primo rilascio con i ruoli veri | In corso | I 10 casi anomali e il giro completo passano sul progetto di prova; il verbale di collaudo con l'esito di ogni caso è caricato nel repo e firmato da Toli | |
| F21.11 | Stabilizzazione del primo rilascio | Da fare | Nessun difetto bloccante aperto dopo 10 gg lav. dalla pubblicazione; lo smoke test copre i percorsi del collaudo F21.10. | |
| F22.1 | Stato 'da riprogrammare' | Da fare | Un intervento segnato 'cliente assente' ricompare tra i da pianificare con il motivo | |
| F22.2 | Reclami: apertura e prima risposta | Da fare | Un reclamo di prova su una commessa arriva al capo_tecnico e dopo 2 gg lav. senza prima risposta al titolare | |
| F22.4 | Non conformità grave nel Service | Da fare | Una non conformità grave di prova genera il modulo e l'avviso urgente; senza presa visione la scheda resta aperta con avviso alla Segreteria il giorno dopo | |
| F23.1 | Incassi, solleciti, fatture contestate ed esito SDI | Da fare | Con l'utente segreteria: una fattura scaduta da 8 giorni compare nell'elenco 'sollecito 1 da inviare' e non risulta sollecitata finche' non si conferma; una contestata non compare; un cliente con una fattura scaduta da 31… | |
| F24.1 | Email degli avvisi | Da fare | Un avviso scaduto di prova genera l'email alle 8:00; chi non ha avvisi scaduti o di oggi non riceve niente. Senza sql/205 eseguito il sito funziona come prima, senza errori. | |
| F24.2 | Report del venerdì (minimo) | Da fare | Con 3 avvisi scaduti di prova il report li mostra per persona | |
| F24.3 | Guida in app e modulo di emergenza | Da fare | Ogni ruolo vede la sua guida; i 3 moduli di emergenza si scaricano da Info; una pratica reinserita da modulo risulta 'da modulo di emergenza' con la data del guasto. Node --check ok sui js toccati e guida Info aggiornata. | |
| F24.4 | Ricerca globale | Da fare | Cercando una matricola il tecnico di prova trova solo i presidi dei suoi OdL; il titolare trova un cliente scrivendo 3 lettere della P.IVA. Senza sql/206 eseguito il sito funziona come prima, senza errori; node --check ok sui… | |
| F24.5 | Dashboard a 4 sezioni per ogni ruolo | Da fare | Per ogni ruolo un avviso di prova compare in 'Da fare ora', il giorno dopo passa in 'In ritardo', e al mittente compare in 'In attesa di altri'. Node --check ok sui js toccati e guida Info aggiornata. | |
| F24.6 | Cruscotto del titolare | Da fare | Dal cruscotto il titolare arriva in 2 tocchi a una pratica di prova in ritardo di un'altra persona e la sblocca da lì | |
| F24.7 | Casistica in app e pulsante 'Ho un problema' | Da fare | Dalla dashboard del capo_tecnico di prova 'Ho un problema' elenca i suoi casi; un 'caso non previsto' con cantiere fermo arriva come avviso urgente al responsabile e dopo 4 h lav. al titolare; il report del venerdì conta i… | |
| F24.8 | Scheda cliente e scheda sede complete | Da fare | Dal cliente di prova si apre in un tocco un suo preventivo e una sua commessa; cambiando il referente della sede la commessa aperta mostra il nuovo e il capo_tecnico riceve l'avviso. Inoltre: modificando la ZTL dalla scheda… | |
| F24.9 | Collaudo telefono | Da fare | Lo smoke test Playwright in viewport 360×740 passa sulle 7 schermate senza scroll orizzontale. | |

In breve, 141 righe: 109 fatte (98 del piano nuovo e 11 del vecchio piano),
14 da fare, 13 bloccate (quasi tutte in attesa di un SQL o di una decisione),
1 in corso (questo collaudo), 4 del vecchio piano senza una task nuova (da
chiarire).

## Prove sul telefono vero (F24.9)

La prova automatica `test/telefono-360.spec.js` (Chrome come un telefono
Android a 360×740, touch) passa sulle 7 schermate da cantiere senza scroll
orizzontale: scheda rilievo, presa in carico, scheda Cantiere, giornale di
cantiere, checklist di posa, spese dell'uscita, buono di lavoro (anche a 390 e
414 px). Bottoni e campi di queste schermate sono alti almeno 44 px sul
telefono. Restano da provare con un telefono vero, uno Android e un iPhone
(chi prova scrive *passa* o *non passa: perché*):

| Prova | Con chi | Android | iPhone |
|---|---|---|---|
| Aggiungi a Home: l'icona Toli Fire si apre a tutto schermo e resta collegati | tecnico | | |
| Checklist di posa: «📷 Foto» apre la fotocamera, la foto si carica e la posizione diventa «✅ Posata» | tecnico | | |
| Spese dell'uscita: «📷 Foto della ricevuta» dalla fotocamera, la foto è nel buono | tecnico | | |
| Giornale di cantiere in modalità aereo: «salvato sul telefono», tolta la modalità aereo arriva da solo | tecnico caposquadra | | |
| Toccando un campo (ore, importo, note) la pagina non si ingrandisce e non scorre di lato; la tastiera non copre il bottone Salva | tecnico | | |
| Telefono ruotato in orizzontale e di nuovo in verticale: niente pezzi fuori dallo schermo | capo tecnico | | |
| Notifica di un avviso urgente con l'app chiusa (dopo sql/66) | capo tecnico | | |
| Tasto indietro del telefono (Android) o scorrimento da sinistra (iPhone): torna alla scheda di prima | capo tecnico | | |
| Non conformità grave: il cliente firma con il dito sul telefono | tecnico | | |
| Scheda rilievo del rappresentante con il telefono in mano: tutte le voci si toccano bene | rappresentante | | |

## Firma

Esito del collaudo con le persone vere: ☐ passa  ☐ non passa

Note del titolare:

&nbsp;

Firma del titolare: ______________________  Data: ____ / ____ / ______

Dopo la firma: pubblicazione con `zsh pubblica.sh` e rimozione dei dati di
prova dal progetto di prova.
