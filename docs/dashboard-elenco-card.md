# Dashboard per ruolo: card da tenere e da togliere (F24.14)

**Stato: PROPOSTA, da approvare da Toli.** Finché Toli non approva, il sito
non cambia: nessuna card è stata tolta o nascosta.

## Che cos'è questo elenco

Ogni ruolo, appena entra nel gestionale, vede la sua dashboard. Qui sotto,
ruolo per ruolo, ci sono tutte le "card" che oggi compaiono:

- i **riquadri** (per esempio "Appuntamenti da fissare", "Materiali in
  ritardo"), che si riempiono solo quando c'è qualcosa da fare: se sono
  vuoti non si vedono;
- le **tessere dei numeri** (i quadratini con un numero grande, per esempio
  "Schede da approvare");
- le **sezioni con un titolo** (per esempio "🎫 Richieste dei clienti
  aperte") e i **bottoni** delle azioni.

Per ogni card c'è una proposta:

- **tieni**: resta com'è;
- **togli**: si toglie dalla dashboard di quel ruolo (la stessa cosa resta
  nel gestionale, di solito nella riga di "Cosa tocca a me" o nella sua
  pagina);
- **unisci**: due card che dicono la stessa cosa diventano una sola (oggi
  nessuna).

Regole usate per la proposta:

1. si propone di togliere solo i **doppioni chiari**: una tessera che ripete
   lo stesso numero di una riga di "Cosa tocca a me" e porta allo stesso
   posto;
2. nel dubbio si scrive **tieni** e si fa una domanda (in fondo);
3. le **tessere dei numeri del titolare** le cura la programmatrice: qui restano tutte
   "tieni";
4. il ruolo **contabile** in azienda non c'è: nessuna modifica;
5. le due tessere doppie del capo tecnico ("Da pianificare" e "Richieste
   modifica") erano già state nascoste il 17/11 e non compaiono più qui.

"Cosa tocca a me" è il riquadro in cima a ogni dashboard, con 4 sezioni:
📌 Da fare ora, 🔴 In ritardo, ⏳ In attesa di altri, 📅 Scadenze 7 gg.
Mostra solo le righe che hanno qualcosa (le righe a zero non compaiono). Molti
riquadri della dashboard sono il "dettaglio" di una sua riga: premendo la
riga si arriva lì. Per questo quei riquadri restano anche se l'argomento è
lo stesso.

## In breve

| Ruolo | Card oggi | Da togliere | Quali |
|---|---|---|---|
| Titolare (e informatico) | 38 | 0 | nessuna (le tessere dei numeri le cura la programmatrice) |
| Segreteria | 34 | 8 | tessere "Schede da approvare", "Schede da fatturare → al contabile", "Anticipi da fatturare o accreditare"; nella sezione RIBA le tessere "RIBA da presentare", "Distinte da portare in banca", "Esiti RIBA da registrare", "Insoluti da sollecitare", "Scadute non sollecitate" |
| Capo tecnico | 19 | 0 | nessuna (la tessera "In ritardo" apre l'elenco dei ritardi: si tiene) |
| Tecnico | 11 | 0 | nessuna |
| Commerciale (rappresentante) | 27 | 0 | nessuna |
| Acquisti (commerciale) | 16 | 0 | nessuna |
| Ingegnere | 14 | 2 | tessere "Verifiche aperte" e "Scadenze nei prossimi 7 giorni" |
| Contabile | 16 | 0 | ruolo non usato |

Nel numero delle card ci sono anche quelle che compaiono solo in certi
momenti (riquadri vuoti, bottone "Ho un problema" quando è attivo).

## Titolare (e informatico, che ha la stessa dashboard)

38 card, proposta: togliere 0.

| # | Card | Cosa mostra | Proposta | Motivo |
|---|---|---|---|---|
| 1 | Saluto | Buongiorno, nome e data di oggi | tieni | Serve a capire subito chi è entrato |
| 2 | Bottone «🙋 Ho un problema» | Bottone sopra Cosa tocca a me per segnalare un problema (compare solo quando la funzione è attiva) | tieni | È un'azione, non un numero |
| 3 | Cosa tocca a me | Il riquadro in cima con le 4 sezioni (📌 Da fare ora, 🔴 In ritardo, ⏳ In attesa di altri, 📅 Scadenze 7 gg): tutte le cose da fare del ruolo, una riga per cosa | tieni | È il cuore della dashboard: da qui si apre tutto il resto |
| 4 | Cruscotto del titolare | Casi gravi, situazione dei ruoli e affari in corso in euro | tieni | Visione d'insieme che solo il titolare ha |
| 5 | Carico e capacità delle figure | Ore di carico contro capacità per figura negli ultimi 6 mesi, avvisi oltre l'85% con alternativa e punto di pareggio (compare solo con l'aggiornamento del database) | tieni | Solo il titolare vede carico e costi delle figure (F25.2) |
| 6 | Contatti arrivati dal sito | Avviso delle richieste arrivate dal sito internet (vuoto se non ce ne sono) | tieni | Ci porta la riga di Cosa tocca a me «Contatti dal sito» |
| 7 | Bottoni Oggi / Settimana / Mese | Scelgono il periodo dei numeri qui sotto | tieni | Servono ai numeri del titolare |
| 8 | 🎯 Lead e sviluppo commerciale | Contatti e trattative in corso dei venditori | tieni | Solo il titolare vede il quadro dei venditori |
| 9 | Preventivi da controllare | Preventivi mandati al titolare per il controllo | tieni | Ci porta la riga di Cosa tocca a me |
| 10 | Contratti in scadenza | Contratti di manutenzione che scadono (vuoto se non ce ne sono) | tieni | Ci porta la riga di Cosa tocca a me |
| 11 | Contratti da richiamare | Contratti disdetti o non rinnovati da recuperare | tieni | Compare solo quando c'è qualcosa |
| 12 | Differenze dell'audit dei presidi | Presidi trovati diversi dal contratto | tieni | Ci porta la riga di Cosa tocca a me |
| 13 | Giri per zona da riconfermare | Giri dei tecnici da riconfermare (vuoto se non ce ne sono) | tieni | Compare solo quando c'è qualcosa da fare |
| 14 | Appuntamenti da fissare | Interventi che aspettano l'appuntamento con il cliente | tieni | Ci porta la riga di Cosa tocca a me |
| 15 | Clienti da avvisare | Promemoria degli appuntamenti di domani da ricordare ai clienti | tieni | Compare solo quando c'è qualcosa |
| 16 | Assenze del personale | Chi è assente e gli interventi da riassegnare | tieni | Ci porta la riga di Cosa tocca a me |
| 17 | Scadenze e incassi | Fatture in scadenza e incassi | tieni | Numeri dei soldi: li cura la programmatrice |
| 18 | Fatturato, incassato, insoluti | Fatturato e incassato del periodo, insoluti | tieni | Numeri dei soldi: li cura la programmatrice |
| 19 | Ore in cantiere del mese | Ore delle squadre in cantiere | tieni | Compare solo quando ci sono ore |
| 20 | Titolo «💼 Lavoro» | Titolo delle 4 tessere qui sotto | tieni | Tessere dei numeri: le cura la programmatrice |
| 21 | Tessera «Completati nel periodo» | Interventi completati nel periodo scelto | tieni | Tessere dei numeri: le cura la programmatrice |
| 22 | Tessera «Pianificati nel periodo» | Interventi pianificati nel periodo scelto | tieni | Tessere dei numeri: le cura la programmatrice |
| 23 | Tessera «In ritardo (totale)» | Interventi in ritardo | tieni | Le cura la programmatrice (stesso numero della riga «Interventi in ritardo» di Cosa tocca a me) |
| 24 | Tessera «Da pianificare (totale)» | Interventi da pianificare | tieni | Tessere dei numeri: le cura la programmatrice |
| 25 | Titolo «🧯 Compliance presidi» | Titolo delle 4 tessere qui sotto | tieni | Tessere dei numeri: le cura la programmatrice |
| 26 | Tessera «Presidi scaduti» | Presidi con il controllo scaduto | tieni | Tessere dei numeri: le cura la programmatrice |
| 27 | Tessera «In scadenza nei 30gg» | Presidi da controllare nei prossimi 30 giorni | tieni | Tessere dei numeri: le cura la programmatrice |
| 28 | Tessera «Clienti attivi» | Numero dei clienti attivi | tieni | Tessere dei numeri: le cura la programmatrice |
| 29 | Tessera «Nuovi clienti nel periodo» | Clienti nuovi nel periodo scelto | tieni | Tessere dei numeri: le cura la programmatrice |
| 30 | Titolo «👥 Persone & schede» | Titolo delle 4 tessere qui sotto | tieni | Tessere dei numeri: le cura la programmatrice |
| 31 | Tessera «Tecnici attivi» | Numero dei tecnici attivi | tieni | Tessere dei numeri: le cura la programmatrice |
| 32 | Tessera «Top tecnico del periodo» | Il tecnico con più interventi nel periodo | tieni | Tessere dei numeri: le cura la programmatrice |
| 33 | Tessera «Schede da approvare» | Schede di lavoro firmate da approvare | tieni | Le cura la programmatrice (stesso numero della riga «Schede di lavoro firmate da approvare» di Cosa tocca a me) |
| 34 | Tessera «Schede da fatturare» | Schede di lavoro da fatturare | tieni | Tessere dei numeri: le cura la programmatrice |
| 35 | Materiali consegnati (DDT) | Valore dei materiali consegnati nel periodo | tieni | Numero del titolare: lo cura la programmatrice |
| 36 | Grafico interventi completati | Interventi completati nelle ultime 8 settimane | tieni | Numero del titolare: lo cura la programmatrice |
| 37 | ⏰ Interventi in ritardo (prossimi 5) | I primi 5 interventi in ritardo | tieni | Ci porta la riga «Interventi in ritardo» di Cosa tocca a me |
| 38 | Azioni rapide | Bottoni: nuovo cliente, pianifica intervento, nuovo presidio, DDT, utente, catalogo, impostazioni, da gestire | tieni | Sono azioni, non numeri |

## Segreteria

34 card, proposta: togliere 8.

| # | Card | Cosa mostra | Proposta | Motivo |
|---|---|---|---|---|
| 1 | Saluto | Buongiorno, nome e data di oggi | tieni | Serve a capire subito chi è entrato |
| 2 | Bottone «🙋 Ho un problema» | Bottone sopra Cosa tocca a me per segnalare un problema (compare solo quando la funzione è attiva) | tieni | È un'azione, non un numero |
| 3 | Cosa tocca a me | Il riquadro in cima con le 4 sezioni (📌 Da fare ora, 🔴 In ritardo, ⏳ In attesa di altri, 📅 Scadenze 7 gg): tutte le cose da fare del ruolo, una riga per cosa | tieni | È il cuore della dashboard: da qui si apre tutto il resto |
| 4 | Titolo «⚡ Coda operativa» | Titolo delle tessere qui sotto | tieni | Resta finché resta almeno una tessera |
| 5 | Tessera «Schede da approvare» | Schede di lavoro firmate da approvare | **togli** | Doppione: stessa riga «Schede di lavoro firmate da approvare» in Cosa tocca a me, stesso conteggio e stessa pagina |
| 6 | Tessera «Schede da fatturare → al contabile» | Schede di lavoro da fatturare | **togli** | Doppione solo in parte: la riga «Buoni di lavoro da fatturare» di Cosa tocca a me conta in modo diverso (con le bozze di fattura) e porta alla pagina Fatture, la tessera porta a Da gestire; il contabile in azienda non c'è. Togliendola cambiano numero e pagina: decide Toli |
| 7 | Tessera «Interventi da pianificare» | Interventi ancora senza data | tieni | Non è in Cosa tocca a me della segreteria |
| 8 | Tessera «Richieste modifica tecnici» | Richieste di modifica degli interventi mandate dai tecnici | tieni | Nel dubbio: le gestisce il capo tecnico (vedi domande) |
| 9 | Tessera «Anticipi da fatturare o accreditare» | Numero degli anticipi da fatturare (compare solo se ce ne sono) | **togli** | Doppione: riga «Anticipi» di Cosa tocca a me, che porta allo stesso elenco qui sotto |
| 10 | Scadenze e incassi | Fatture in scadenza e incassi | tieni | Lavoro quotidiano della segreteria |
| 11 | 💶 Anticipi da fatturare | Elenco degli anticipi da fatturare o accreditare | tieni | Ci porta la riga di Cosa tocca a me |
| 12 | Giri per zona da riconfermare | Giri dei tecnici da riconfermare (vuoto se non ce ne sono) | tieni | Compare solo quando c'è qualcosa da fare |
| 13 | Appuntamenti da fissare | Interventi che aspettano l'appuntamento con il cliente | tieni | Ci porta la riga di Cosa tocca a me |
| 14 | Clienti da avvisare | Appuntamenti di domani da ricordare ai clienti | tieni | Lavoro quotidiano della segreteria |
| 15 | Clienti da avvisare per assenze | Clienti da avvisare perché il tecnico è assente | tieni | Compare solo quando c'è qualcosa |
| 16 | Contratti da richiamare | Contratti disdetti o non rinnovati | tieni | Compare solo quando c'è qualcosa |
| 17 | Commesse che toccano alla segreteria | Commesse il cui prossimo passo è della segreteria | tieni | Compare solo quando c'è qualcosa |
| 18 | Documenti in scadenza | Documenti del personale e dei subappalti scaduti o in scadenza | tieni | Ci porta la riga di Cosa tocca a me |
| 19 | 🎫 Richieste dei clienti aperte | Richieste arrivate dai clienti ancora aperte | tieni | Ci porta la riga di Cosa tocca a me |
| 20 | 📝 Anagrafiche da completare | Clienti a cui mancano dati per fatturare | tieni | Ci porta la riga di Cosa tocca a me |
| 21 | Titolo «🧯 Compliance presidi» | Titolo delle 4 tessere qui sotto | tieni | Resta finché resta almeno una tessera |
| 22 | Tessera «Presidi scaduti» | Presidi con il controllo scaduto | tieni | Nel dubbio (vedi domande) |
| 23 | Tessera «In scadenza nei 30gg» | Presidi da controllare nei prossimi 30 giorni | tieni | Nel dubbio (vedi domande) |
| 24 | Tessera «Clienti attivi» | Numero dei clienti attivi | tieni | Nel dubbio: numero che non chiede di fare niente (vedi domande) |
| 25 | Tessera «Schede inviate al cliente» | Schede di lavoro già mandate al cliente | tieni | Nel dubbio (vedi domande) |
| 26 | 💳 Clienti con modalità RIBA | Elenco dei clienti che pagano con RIBA | tieni | Nel dubbio: è un elenco, non una cosa da fare (vedi domande) |
| 27 | Titolo «🏦 RIBA, insoluti e solleciti» | Titolo delle 6 tessere qui sotto | tieni | Resta per la tessera «Solleciti senza risposta» |
| 28 | Tessera «RIBA da presentare entro 60 gg» | RIBA da portare in banca nei prossimi 60 giorni | **togli** | Doppione: stessa riga in Cosa tocca a me, porta allo stesso posto |
| 29 | Tessera «Distinte preparate da portare in banca» | Distinte RIBA pronte | **togli** | Doppione: stessa riga in Cosa tocca a me, porta allo stesso posto |
| 30 | Tessera «Esiti RIBA da registrare» | Esiti della banca da segnare | **togli** | Doppione: stessa riga in Cosa tocca a me, porta allo stesso posto |
| 31 | Tessera «Insoluti da sollecitare» | Fatture non pagate da sollecitare | **togli** | Doppione: stessa riga in Cosa tocca a me, porta allo stesso posto |
| 32 | Tessera «Scadute non sollecitate» | Fatture scadute senza sollecito | **togli** | Doppione: stessa riga in Cosa tocca a me, porta allo stesso posto |
| 33 | Tessera «Solleciti senza risposta» | Solleciti fatti a cui il cliente non ha risposto | tieni | Non è in Cosa tocca a me |
| 34 | Azioni rapide | Bottoni delle azioni più usate | tieni | Sono azioni, non numeri |

## Capo tecnico (Capo Operativo e Resp. Service)

19 card, proposta: togliere 0.

| # | Card | Cosa mostra | Proposta | Motivo |
|---|---|---|---|---|
| 1 | Saluto | Buongiorno, nome e data di oggi | tieni | Serve a capire subito chi è entrato |
| 2 | Bottone «🙋 Ho un problema» | Bottone sopra Cosa tocca a me per segnalare un problema (compare solo quando la funzione è attiva) | tieni | È un'azione, non un numero |
| 3 | Cosa tocca a me | Il riquadro in cima con le 4 sezioni (📌 Da fare ora, 🔴 In ritardo, ⏳ In attesa di altri, 📅 Scadenze 7 gg): tutte le cose da fare del ruolo, una riga per cosa | tieni | È il cuore della dashboard: da qui si apre tutto il resto |
| 4 | Assenze e interventi da riassegnare | Chi è assente e gli interventi da dare a un altro tecnico | tieni | Ci porta la riga di Cosa tocca a me |
| 5 | Tessera «In ritardo» | Interventi in ritardo; premendola si apre il loro elenco | tieni | Non è un doppione: premendola si apre l'elenco degli interventi in ritardo (finestra «Interventi in ritardo»), l'unico modo per vederlo; la riga di Cosa tocca a me porta alla pagina Interventi senza filtro |
| 6 | Tessera «Urgenti pendenti» | Interventi straordinari o su chiamata ancora da pianificare | tieni | Non è uguale a nessuna riga di Cosa tocca a me |
| 7 | Da pianificare + calendario della settimana | Elenco degli interventi da pianificare e calendario da trascinare | tieni | È lo strumento di lavoro del capo tecnico |
| 8 | Giri per zona da riconfermare | Giri dei tecnici da riconfermare (vuoto se non ce ne sono) | tieni | Compare solo quando c'è qualcosa da fare |
| 9 | Interventi da confermare | Appuntamenti fissati dalla segreteria da confermare | tieni | Compare solo quando c'è qualcosa |
| 10 | Commesse che toccano al capo tecnico | Commesse il cui prossimo passo è del capo tecnico | tieni | Compare solo quando c'è qualcosa |
| 11 | Lavori extra in cantiere | Lavori in più trovati in cantiere | tieni | Ci porta la riga di Cosa tocca a me |
| 12 | Materiali in ritardo | Materiali ordinati che non sono arrivati | tieni | Ci porta la riga di Cosa tocca a me |
| 13 | Documenti in scadenza | Documenti del personale e dei subappalti | tieni | Ci porta la riga di Cosa tocca a me |
| 14 | Differenze dell'audit dei presidi | Presidi trovati diversi dal contratto | tieni | Ci porta la riga di Cosa tocca a me |
| 15 | Consumabili e noli chiesti | Consumabili e noli chiesti agli acquisti | tieni | Serve a seguire le richieste agli acquisti |
| 16 | Controlli scaduti da ripianificare | Controlli periodici scaduti da rimettere in calendario | tieni | Ci porta la riga di Cosa tocca a me |
| 17 | 📅 Interventi periodici del mese | Manutenzioni periodiche del mese | tieni | Ci porta la riga di Cosa tocca a me |
| 18 | ✏️ Richieste modifica dai tecnici | Richieste dei tecnici di cambiare un intervento | tieni | Ci porta la riga di Cosa tocca a me |
| 19 | 🎫 Richieste dei clienti aperte | Richieste arrivate dai clienti ancora aperte | tieni | Ci porta la riga di Cosa tocca a me |

## Tecnico

11 card, proposta: togliere 0.

| # | Card | Cosa mostra | Proposta | Motivo |
|---|---|---|---|---|
| 1 | Saluto | Buongiorno, nome e data di oggi | tieni | Serve a capire subito chi è entrato |
| 2 | Bottone «🙋 Ho un problema» | Bottone sopra Cosa tocca a me per segnalare un problema (compare solo quando la funzione è attiva) | tieni | È un'azione, non un numero |
| 3 | Cosa tocca a me | Il riquadro in cima con le 4 sezioni (📌 Da fare ora, 🔴 In ritardo, ⏳ In attesa di altri, 📅 Scadenze 7 gg): tutte le cose da fare del ruolo, una riga per cosa | tieni | È il cuore della dashboard: da qui si apre tutto il resto |
| 4 | Titolo «📋 Oggi» | Titolo con il numero degli interventi di oggi | tieni | Il lavoro del giorno |
| 5 | Interventi di oggi | Gli interventi di oggi del tecnico | tieni | Il lavoro del giorno (le righe doppie in Cosa tocca a me sono già state tolte il 17/11) |
| 6 | Titolo «📅 Questa settimana» | Titolo con il numero degli interventi della settimana | tieni | Il lavoro della settimana |
| 7 | Interventi della settimana | Gli interventi dei prossimi giorni | tieni | Il lavoro della settimana |
| 8 | Giornale del caposquadra (solo quando la funzione è attiva) | Giornale di cantiere da compilare (solo per il caposquadra, quando la funzione è attiva) | tieni | Compare solo quando serve |
| 9 | I miei cantieri | Giorni di cantiere di oggi e dei prossimi giorni | tieni | Compare solo quando ci sono cantieri |
| 10 | I miei documenti in scadenza | Patentini, corsi e visite in scadenza | tieni | Ci porta la riga di Cosa tocca a me |
| 11 | Bottoni rapidi | Calendario completo, nuovo intervento | tieni | Sono azioni |

## Commerciale (rappresentante)

27 card, proposta: togliere 0.

| # | Card | Cosa mostra | Proposta | Motivo |
|---|---|---|---|---|
| 1 | Saluto | Buongiorno, nome e data di oggi | tieni | Serve a capire subito chi è entrato |
| 2 | Bottone «🙋 Ho un problema» | Bottone sopra Cosa tocca a me per segnalare un problema (compare solo quando la funzione è attiva) | tieni | È un'azione, non un numero |
| 3 | Cosa tocca a me | Il riquadro in cima con le 4 sezioni (📌 Da fare ora, 🔴 In ritardo, ⏳ In attesa di altri, 📅 Scadenze 7 gg): tutte le cose da fare del ruolo, una riga per cosa | tieni | È il cuore della dashboard: da qui si apre tutto il resto |
| 4 | Contatti assegnati | Contatti nuovi assegnati al venditore | tieni | Ci porta la riga di Cosa tocca a me |
| 5 | Preventivi ricevuti | Preventivi pronti arrivati dal commerciale | tieni | Avviso di cose nuove da leggere |
| 6 | Anticipi da chiedere | Promemoria degli anticipi da chiedere ai clienti | tieni | Ci porta la riga di Cosa tocca a me |
| 7 | Contratti in scadenza | Contratti dei suoi clienti che scadono | tieni | Ci porta la riga di Cosa tocca a me |
| 8 | Contratti da richiamare | Contratti disdetti o non rinnovati | tieni | Compare solo quando c'è qualcosa |
| 9 | Differenze dell'audit dei presidi | Presidi dei suoi clienti diversi dal contratto | tieni | Ci porta la riga di Cosa tocca a me |
| 10 | Commesse che toccano al venditore | Commesse il cui prossimo passo è suo | tieni | Compare solo quando c'è qualcosa |
| 11 | Materiali in ritardo | Materiali in ritardo delle commesse dei suoi clienti | tieni | Ci porta la riga di Cosa tocca a me |
| 12 | Lavori extra | Lavori in più trovati in cantiere dai suoi clienti | tieni | Ci porta la riga di Cosa tocca a me |
| 13 | Progetti da integrare | Progetti tornati indietro con domande | tieni | Ci porta la riga di Cosa tocca a me |
| 14 | Bottone «Nuovo sopralluogo» | Bottone grande per iniziare un sopralluogo | tieni | È l'azione principale del venditore |
| 15 | Bottoni «+ Prospect» e «+ Intervento da pianificare» | Bottoni rapidi | tieni | Sono azioni |
| 16 | Titolo «📊 A colpo d'occhio» | Titolo delle 4 tessere qui sotto | tieni | Resta con le tessere |
| 17 | Tessera «Sopralluoghi aperti» | Sopralluoghi ancora aperti | tieni | Nel dubbio: è anche il numero della lista qui sotto (vedi domande) |
| 18 | Tessera «Convertiti questo mese» | Sopralluoghi diventati lavoro nel mese | tieni | Dice come va il mese |
| 19 | Tessera «I tuoi clienti» | Numero dei suoi clienti | tieni | Nel dubbio: numero che non chiede di fare niente (vedi domande) |
| 20 | Tessera «Presidi scaduti — tuoi clienti» | Presidi scaduti dei suoi clienti | tieni | Occasione di vendita |
| 21 | 🗂 Sopralluoghi da seguire | Elenco dei sopralluoghi aperti | tieni | Lavoro quotidiano del venditore |
| 22 | 📋 I miei interventi inviati | Ultimi interventi mandati al capo tecnico | tieni | Compare solo quando ce ne sono |
| 23 | 👷 Team tecnico: chi è impegnato | Calendario del mese dei tecnici | tieni | Già unita in una sola sezione il 17/11 |
| 24 | Impegni del team nei prossimi 14 giorni | Elenco degli impegni dei tecnici | tieni | Parte della sezione qui sopra |
| 25 | 🧯 Presidi in scadenza — tuoi clienti | Presidi dei suoi clienti da controllare nei 30 giorni | tieni | Occasione di vendita |
| 26 | 💔 Insoluti dei tuoi clienti | Fatture non pagate dai suoi clienti | tieni | Ci porta la riga di Cosa tocca a me |
| 27 | Bottone «ⓘ Come funziona questa area?» | Apre la guida | tieni | È un'azione |

## Acquisti (commerciale)

16 card, proposta: togliere 0.

| # | Card | Cosa mostra | Proposta | Motivo |
|---|---|---|---|---|
| 1 | Saluto | Buongiorno, nome e data di oggi | tieni | Serve a capire subito chi è entrato |
| 2 | Bottone «🙋 Ho un problema» | Bottone sopra Cosa tocca a me per segnalare un problema (compare solo quando la funzione è attiva) | tieni | È un'azione, non un numero |
| 3 | Cosa tocca a me | Il riquadro in cima con le 4 sezioni (📌 Da fare ora, 🔴 In ritardo, ⏳ In attesa di altri, 📅 Scadenze 7 gg): tutte le cose da fare del ruolo, una riga per cosa | tieni | È il cuore della dashboard: da qui si apre tutto il resto |
| 4 | Progetti nuovi da preventivare | Avviso dei progetti arrivati e non ancora letti | tieni | Avviso di cose nuove da leggere |
| 5 | Consumabili e noli chiesti | Consumabili e noli chiesti dal capo tecnico | tieni | Ci porta la riga di Cosa tocca a me |
| 6 | Lavori extra da preventivare | Lavori in più trovati in cantiere | tieni | Ci porta la riga di Cosa tocca a me |
| 7 | Bottone «Da preventivare» | Bottone grande verso i progetti da preventivare | tieni | È l'azione principale |
| 8 | Bottoni «Preventivi» e «Fornitori» | Bottoni rapidi | tieni | Sono azioni |
| 9 | Titolo «📊 A colpo d'occhio» | Titolo delle 4 tessere qui sotto | tieni | Resta con le tessere |
| 10 | Tessera «Da preventivare» | Progetti ricevuti da preventivare | tieni | Nel dubbio: simile alla riga di Cosa tocca a me ma contata in modo diverso (vedi domande) |
| 11 | Tessera «Preventivi in lavorazione» | Preventivi in lavorazione | tieni | Nel dubbio: è il numero della lista qui sotto (vedi domande) |
| 12 | Tessera «Fornitori attivi» | Numero dei fornitori attivi | tieni | Nel dubbio: numero che non chiede di fare niente (vedi domande) |
| 13 | Tessera «Clienti attivi» | Numero dei clienti attivi | tieni | Nel dubbio: numero che non chiede di fare niente (vedi domande) |
| 14 | 📬 Progetti ricevuti | Elenco dei progetti arrivati dai venditori | tieni | Lavoro quotidiano |
| 15 | 📋 Preventivazioni in lavorazione | Elenco dei preventivi in corso | tieni | Lavoro quotidiano |
| 16 | 📅 Il mio calendario | Calendario del mese | tieni | Serve a organizzarsi |

## Ingegnere

14 card, proposta: togliere 2.

| # | Card | Cosa mostra | Proposta | Motivo |
|---|---|---|---|---|
| 1 | Saluto | Buongiorno, nome e data di oggi | tieni | Serve a capire subito chi è entrato |
| 2 | Bottone «🙋 Ho un problema» | Bottone sopra Cosa tocca a me per segnalare un problema (compare solo quando la funzione è attiva) | tieni | È un'azione, non un numero |
| 3 | Cosa tocca a me | Il riquadro in cima con le 4 sezioni (📌 Da fare ora, 🔴 In ritardo, ⏳ In attesa di altri, 📅 Scadenze 7 gg): tutte le cose da fare del ruolo, una riga per cosa | tieni | È il cuore della dashboard: da qui si apre tutto il resto |
| 4 | Progettazioni | Elaborati e consegne delle progettazioni (vuoto se non ce ne sono) | tieni | Compare solo quando c'è qualcosa |
| 5 | Bottone «Verifiche tecniche» | Bottone grande verso le verifiche tecniche | tieni | È l'azione principale |
| 6 | Bottoni «Nuova attività» e «Il mio calendario» | Bottoni rapidi | tieni | Sono azioni |
| 7 | Titolo «📊 A colpo d'occhio» | Titolo delle tessere qui sotto | tieni | Resta con le tessere rimaste |
| 8 | Tessera «Verifiche aperte» | Progetti in verifica tecnica | **togli** | Doppione: stessa riga «Verifiche tecniche aperte» in Cosa tocca a me, stesso conteggio e stessa pagina |
| 9 | Tessera «Attività questo mese» | Attività del calendario nel mese | tieni | Non è in Cosa tocca a me |
| 10 | Tessera «Scadenze nei prossimi 7 giorni» | Scadenze del calendario nei 7 giorni | **togli** | Doppione: stessa riga «Scadenze nei prossimi 7 giorni» in Cosa tocca a me, stesso conteggio |
| 11 | Tessera «Pronti per preventivo» | Progetti già verificati, pronti per il preventivo | tieni | Non è in Cosa tocca a me |
| 12 | 🔧 Verifiche da svolgere | Elenco delle verifiche tecniche da fare | tieni | Lavoro quotidiano |
| 13 | 📌 Prossime attività personali | Le prossime 5 attività del calendario | tieni | Serve a organizzarsi |
| 14 | 📅 Il mio calendario | Calendario del mese | tieni | Serve a organizzarsi |

## Contabile (ruolo non usato in azienda)

16 card, proposta: togliere 0.

| # | Card | Cosa mostra | Proposta | Motivo |
|---|---|---|---|---|
| 1 | Titolo e bottoni | Titolo «Dashboard», data e bottoni rapidi | tieni | Ruolo non usato in azienda: nessuna modifica |
| 2 | Bottone «🙋 Ho un problema» | Compare solo quando la funzione è attiva | tieni | Ruolo non usato in azienda: nessuna modifica |
| 3 | Cosa tocca a me | Le cose da fare del ruolo | tieni | Ruolo non usato in azienda: nessuna modifica |
| 4 | Tessera «Interventi oggi» | Interventi di oggi | tieni | Ruolo non usato in azienda: nessuna modifica |
| 5 | Tessera «Da fatturare» | Schede da fatturare | tieni | Ruolo non usato in azienda: nessuna modifica |
| 6 | Tessera «Da fatturare» | Schede da fatturare (uguale alla precedente) | tieni | Ruolo non usato in azienda: nessuna modifica |
| 7 | Tessera «Clienti attivi» | Numero dei clienti attivi | tieni | Ruolo non usato in azienda: nessuna modifica |
| 8 | Scadenze e incassi | Fatture in scadenza e incassi | tieni | Ruolo non usato in azienda: nessuna modifica |
| 9 | RIBA, insoluti e solleciti | RIBA, esiti e solleciti | tieni | Ruolo non usato in azienda: nessuna modifica |
| 10 | Azioni rapide (nascoste) | Bottoni nascosti per questo ruolo | tieni | Ruolo non usato in azienda: nessuna modifica |
| 11 | 📋 Interventi recenti | Ultimi interventi creati | tieni | Ruolo non usato in azienda: nessuna modifica |
| 12 | ⚠️ Presidi in scadenza (30gg) | Presidi da controllare nei 30 giorni | tieni | Ruolo non usato in azienda: nessuna modifica |
| 13 | Sezione segreteria (nascosta) | Parte vecchia, nascosta per questo ruolo | tieni | Ruolo non usato in azienda: nessuna modifica |
| 14 | Richieste dei clienti (nascoste) | Parte nascosta per questo ruolo | tieni | Ruolo non usato in azienda: nessuna modifica |
| 15 | Richieste modifica (nascoste) | Parte nascosta per questo ruolo | tieni | Ruolo non usato in azienda: nessuna modifica |
| 16 | Piano mensile (nascosto) | Parte nascosta per questo ruolo | tieni | Ruolo non usato in azienda: nessuna modifica |

## Domande per Toli

1. **Approvi le 10 card da togliere** (8 della segreteria, 2
   dell'ingegnere)? Sono tessere che ripetono una riga di "Cosa tocca a me".
   Attenzione alla tessera "Schede da fatturare → al contabile" della
   segreteria: la riga "Buoni di lavoro da fatturare" che resta conta in
   modo diverso (tiene conto delle bozze di fattura) e porta alla pagina
   Fatture, non a Da gestire. Togliendola cambiano il numero e la pagina che
   si apre: va bene così?
2. **Segreteria, tessere "Compliance presidi"** (Presidi scaduti, In
   scadenza nei 30gg, Clienti attivi, Schede inviate al cliente): la
   segreteria le usa? Sono numeri che non chiedono di fare niente. Se no, si
   tolgono tutte e 4 con il loro titolo.
3. **Segreteria, "Richieste modifica tecnici" e "Interventi da
   pianificare"**: li gestisce il capo tecnico. Servono anche alla segreteria?
4. **Segreteria, "💳 Clienti con modalità RIBA"**: è un elenco fisso dei
   clienti che pagano con RIBA, non una cosa da fare. Si tiene?
5. **Segreteria, sezione "🏦 RIBA, insoluti e solleciti"**: se si tolgono le
   5 tessere doppie resta solo "Solleciti senza risposta". Meglio spostarla
   in "Cosa tocca a me" e togliere tutta la sezione?
6. **Acquisti (commerciale)**: la tessera "Da preventivare" conta i progetti
   in modo un po' diverso dalla riga "Progetti da preventivare" di Cosa tocca
   a me (che conta anche quelli smistati dall'ingegnere). Si tiene, si toglie,
   o si fa contare uguale? Le tessere "Fornitori attivi", "Clienti attivi" e
   "Preventivi in lavorazione" (che è il numero della lista qui sotto)
   servono?
7. **Commerciale (rappresentante)**: le tessere "I tuoi clienti" e
   "Sopralluoghi aperti" (che è il numero della lista qui sotto) servono?
8. **Titolare**: le tessere "In ritardo (totale)" e "Schede da approvare"
   ripetono due righe di "Cosa tocca a me". Le tessere del titolare le cura
   la programmatrice: le lasciamo a lei?

## Come si applica dopo l'approvazione

1. Si tolgono dal sito le card approvate (index.html, js/03-dashboard.js e
   gli altri file che le riempiono).
2. Si tolgono le stesse righe dall'elenco della prova automatica
   (`test/dashboard-card-elenco.json`) e si mette `"approvato": true`.
3. Lo smoke test controlla per ogni ruolo che la dashboard mostri solo le
   card dell'elenco: una card tolta per sbaglio, o una nuova non scritta
   nell'elenco, fa fallire la prova.
4. Si aggiorna la guida Info del titolare (pagina Info, sezioni info-tit) se
   cambia qualcosa che il titolare vede.
