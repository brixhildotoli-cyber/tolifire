# Smoke test per ruolo (F14.9)

Prova automatica del sito con Chrome headless, da lanciare **prima di ogni
merge** del branch `sviluppo` sul branch pubblicato. Dura circa 2 minuti
(limite: 10 minuti, oltre si ferma come fallito).

Per ognuno dei 9 ruoli (titolare, informatico, segreteria, capo tecnico,
contabile, tecnico, rappresentante, commerciale, ingegnere):

1. login dal modulo del sito (email e password);
2. `PAGINE_RUOLO` del sito confrontato con l'elenco `ATTESE` in
   `smoke.spec.js`: una pagina tolta (o aggiunta) senza aggiornare
   l'elenco **fa fallire il test**;
3. apertura di ogni pagina del ruolo (le schede di dettaglio con il primo
   dato visibile al ruolo): fallisce con errori JavaScript, pagina che non
   si apre, messaggio o riquadro di errore, errori 5xx del database o
   colonne/funzioni inesistenti. Gli altri rifiuti del database (4xx, es.
   permessi per ruolo) sono solo "avviso";
4. un salvataggio di prova per pagina principale, con le stesse funzioni dei
   bottoni: **cliente** (segreteria e rappresentante), **intervento** (capo
   tecnico, sul cliente della segreteria), **progetto tecnico** con allegato
   e invio al commerciale (rappresentante), **preventivo** con una voce
   (commerciale, sul progetto del rappresentante). I dati si chiamano
   `SMOKE TEST <data ora>`.

Subito dopo il login (F24.14) le **card della dashboard** del ruolo (riquadri,
sezioni con titolo, tessere dei numeri; `dashboard-card.js`) si confrontano
con `dashboard-card-elenco.json`: una card dell'elenco che manca, o una card
nella pagina che non è nell'elenco, **fa fallire il test** (le card con
`"solo_con_dati": true` possono mancare: il sito le crea solo con una
funzione attiva; quelle con `data-doppione` o `data-tolta` in index.html
contano come tolte). Conta se la card c'è, non se oggi ha dati. Oggi l'elenco
è quello del sito com'è; la proposta di cosa togliere, da approvare da Toli,
è in `docs/dashboard-elenco-card.md` (campo `proposta`): dopo l'approvazione
si tolgono le card dal sito e le stesse righe dall'elenco, nello stesso commit.
`SMOKE_CARD_ELENCO=stampa`: nessun controllo, le card trovate per ruolo vanno
in `risultato.json` (campo `card`). Le tessere senza id (RIBA e solleciti di
js/45) si riconoscono dall'etichetta senza numeri, importi e parentesi (es.
«(2 già scaduti)»). Dal 30/12 lo smoke test ferma anche posta, telefono, SMS
(link e `window.location` verso mailto:/tel:/sms:, annullati con la
Navigation API), finestre nuove e richieste esterne: passano solo il sito
locale e, in lettura, i CDN delle librerie (`CDN_SITO`: cdn.jsdelivr.net,
cdnjs.cloudflare.com; un CDN nuovo nel sito va aggiunto lì).

Esito: `TUTTO OK` (uscita 0) oppure `FALLITO: <ruoli>` (uscita 1) con le
righe `FALLITO` da correggere. Risultato completo e schermate dei ruoli
falliti in `$TMPDIR/toli-smoke/` (oppure `SMOKE_RISULTATI=<cartella>`);
anche i file scaricati dal sito finiscono lì, non nei Download.

**Mai contro la produzione.** Le richieste del sito verso Supabase non
escono dal browser: lo script le intercetta e le manda al database di prova;
quelle verso altri progetti Supabase sono bloccate. Nel repository nessuna
credenziale: impostazioni e password stanno in file esclusi da git
(`test/.smoke-*.env`, `test/utenti-prova.json`).

## Oggi: database locale in Docker (finché non c'è F14.8)

Una volta sola: `cd ~/Desktop/GESTIONALE/test && npm install`
(scarica `puppeteer-core`, usa il Chrome già installato).

```zsh
cd ~/Desktop/GESTIONALE/test
zsh locale/avvia-db-locale.sh     # 1. database di prova (circa 30 secondi)
npm run smoke                     # 2. smoke test
zsh locale/ferma-db-locale.sh     # 3. alla fine, spegne e cancella il database di prova
```

`avvia-db-locale.sh` ripristina in Docker il backup più recente di
`~/Backup-ToliFire` (Metodo B di `sql/BACKUP.md`; un'altra cartella come
primo argomento), esegue i file `sql/NN-*.sql` arrivati dopo il backup
(backup `preNN`: dal NN in poi, senza `-ROLLBACK` e `-PROVA`; oppure i file
indicati dopo la cartella), prepara il locale (`locale/prepara-locale.sql`:
`auth.uid()` come su Supabase, un utente "Prova Smoke" per i ruoli che nel
backup non hanno utenti, oggi il contabile) e avvia PostgREST: le policy RLS
sono quelle vere. Il login è simulato (token firmati con un segreto locale
generato a ogni avvio), i file caricati nello Storage non si salvano.
Esempio con un file SQL da provare prima di eseguirlo in produzione:

```zsh
zsh locale/avvia-db-locale.sh ~/Backup-ToliFire/2026-11-05-pre66 66-avvisi-urgenti-immediati.sql 67-nuovo.sql
```

## Dopo F14.8: progetto Supabase di prova

Cambiano solo indirizzo e chiave: copiare `smoke-progetto.env.esempio` in
`test/.smoke-progetto.env`, scrivere indirizzo e chiave anon del progetto di
PROVA, e mettere email e password dei 9 utenti di prova in
`test/utenti-prova.json` (formato nel modello). Poi:

```zsh
cd ~/Desktop/GESTIONALE/test && SMOKE_BACKEND=progetto npm run smoke
```

Lo script si ferma da solo se l'indirizzo o la chiave sono quelli della
produzione. Sul progetto di prova login, Storage e dati sono veri: i dati
`SMOKE TEST ...` restano (si riconoscono dal nome).

## Opzioni (variabili d'ambiente)

- `SMOKE_SOLO_RUOLI=segreteria,tecnico`: solo alcuni ruoli (i salvataggi
  del capo tecnico e del commerciale usano i dati creati da segreteria e
  rappresentante: provarli insieme).
- `SMOKE_LARGHEZZA=390`: finestra come un telefono (predefinito 1280).
- `SMOKE_AVVISI=no`: non stampa gli avvisi.
- `SMOKE_SITO_DIR=<cartella>`: prova una copia del sito invece del
  repository.
- `SMOKE_CHROME=<percorso>`: Chrome in un'altra posizione.
- `SMOKE_CONTA_RICHIESTE=1`: in `risultato.json`, per ruolo e pagina, quante
  richieste al database, quante insieme al massimo e quali (`richieste`).
- `SMOKE_RITARDO_MS=150`: ogni risposta del database locale arriva dopo 150
  ms (come un database lento: si vedono le richieste che si accumulano).

Fila delle richieste (js/01, 12/11): `node fila-richieste.spec.js`, senza
database (fetch finto lento, in errore, appeso, interrotto).

## Quando si cambia il sito

- Pagina nuova o tolta in `PAGINE_RUOLO` (js/02): aggiornare `ATTESE` in
  `smoke.spec.js` nello stesso commit, altrimenti il test fallisce.
- Pagina di dettaglio nuova (si apre con un id): aggiungerla a `DETTAGLI`.
- Campo obbligatorio nuovo in cliente, intervento, progetto o preventivo:
  aggiornare il salvataggio in `SALVATAGGI`.
- Card nuova o tolta nella dashboard di un ruolo: aggiornare
  `dashboard-card-elenco.json` (e `docs/dashboard-elenco-card.md`) nello
  stesso commit.

## Matrice dei permessi (F14.13)

Con il database di prova acceso (stesso `avvia-db-locale.sh`):

```zsh
zsh ~/Desktop/GESTIONALE/sql/matrice-permessi.sh
```

Controlla `sql/matrice_permessi.csv` (per ogni tabella e ruolo: lettura,
inserimento, modifica, cancellazione attesi) entrando come un utente vero
di ogni ruolo, in una transazione annullata. Ultima riga `ESITO: TUTTO OK`
(uscita 0) oppure le righe `DIVERSO: <tabella> | <ruolo> | ...` (uscita 1).
Dopo F14.8: `MATRICE_DB_URL=<progetto di prova>` e
`MATRICE_UTENTI="titolare=...,tecnico=..."`. Dettagli in testa a
`sql/matrice-permessi.sh` e `sql/matrice-permessi-controllo.sql`.

## Stesse azioni da tutte le strade (F14.16)

`node scheda-oggetto.spec.js` (con il database locale avviato come sopra):
lo stesso preventivo aperto dalla dashboard, dai **🔗 Collegati** della
scheda cliente, da **🔍 Cerca** della pagina Preventivi e da un avviso della
campanella deve mostrare, per lo stesso ruolo, gli stessi pulsanti "Cosa
puoi fare" (`data-azione-scheda`, js/63) e gli stessi bottoni della scheda
(titolare e commerciale, fino a 3 preventivi in stati diversi). Apre anche
commessa, progetto e cliente con il riquadro comune per titolare,
commerciale, rappresentante, segreteria e capo tecnico. Crea avvisi di
prova nel database locale. Esito `TUTTO OK` (uscita 0) o `FALLITO`.
`SMOKE_ENV_FILE=<file>` per leggere indirizzo e segreto da un altro file.

## Motore delle schede (F15.3)

`node motore-schede.spec.js` (database locale avviato come sopra, con
sql/77): il rappresentante, a 390 px, compila sul suo progetto in bozza la
scheda Porte e portoni REI disegnata dal catalogo (menu chiusi, unità,
"non noto" solo nell'indicativa, campo 🎓 in sola lettura, luogo e
referente precompilati da una sede di prova), crea la scheda 2 passando tra
i tab, salva, riapre con gli stessi dati; la scheda progetto legge i dati;
console del rappresentante (progetto in verifica tecnica) e del tecnico
rifiutate; l'ingegnere apre e salva la scheda scritta a mano di js/18 e i
dati del motore restano. Dopo il ROLLBACK di sql/77:
`MOTORE_SENZA_SQL=1 node motore-schede.spec.js` (nessun riquadro, scheda a
mano come prima). Alla fine toglie schede e sede di prova (solo locale).

## Motore delle schede: protezioni e plausibilità (F15.4)

`node motore-schede-protezioni.spec.js` (database locale con sql/77 e 78):
il rappresentante, a 390 px, scrive "larghezza 1000" nel motore e "💾 Salva
scheda" non salva (avviso con il campo e il plausibile 60-300 cm), con 100
salva; le note 🎓 dell'ingegnere restano; dalla console il database gli
rifiuta larghezza 1000, note tecniche, copia del commerciale, numero della
scheda, note interne in una scheda nuova e una posizione da 1000 cm;
l'ingegnere salva 400 cm dopo la conferma; console del tecnico rifiutata; il
commerciale scrive ancora la sua copia. Dopo il ROLLBACK di sql/78:
`MOTORE_PROTEZIONI_SENZA_SQL=1 node motore-schede-protezioni.spec.js` (il
sito funziona come con il 77, la console del rappresentante passa: la
protezione è del 78). Alla fine toglie schede e posizioni di prova.

## Sconto del rappresentante (sql/258)

`node sconto-rappresentante.spec.js` (database locale con sql/258 e il suo
-REGISTRO-CANCELLAZIONI; `SMOKE_RISULTATI=<cartella>` per schermate e PDF
scaricati, mai nei Download): il rappresentante, a 390 px, in "I miei
preventivi" applica l'1,5% senza motivazione e poi il 5% (bottone spento
senza motivazione), il PDF per il cliente si rifà con "Sconto N%" e
"Imponibile scontato" (senza la motivazione) e si registra sul preventivo;
dalla console Acquisti e segreteria non leggono la motivazione e non
scontano; nella scheda del preventivo il titolare legge la motivazione,
Acquisti no. Crea un progetto e un preventivo di prova e li toglie alla
fine. Dopo il ROLLBACK di sql/258: `SCONTO_SENZA_SQL=1 node
sconto-rappresentante.spec.js` (nessun riquadro, nessun errore). La prova
del database (`sql/258-sconto-rappresentante-PROVA.sql`) nel Postgres
locale va lanciata con `psql -U supabase_admin` (serve per la tabella
finta dello Storage, tolta dal rollback).

## Migrazione dei progetti e preventivi aperti (sql/84)

`node migrazione-progetti-aperti.spec.js` (database locale con sql/83 e le
regole di smistamento attive, sql/84 NON eseguito; `SMOKE_RISULTATI=<cartella>`
per le schermate, mai nei Download): legge "Da preventivare" di Acquisti e del
titolare e il conteggio di "Cosa tocca a me" senza sql/84, esegue sql/84 nel
container, controlla stessi progetti nello stesso ordine e conteggi per stato
invariati, il riquadro 🚦 del titolare su un progetto in verifica migrato
(🟡 all'ingegnere, "Inviato prima dello smistamento automatico") e il rifiuto
della console di titolare, Acquisti e ingegnere; alla fine esegue il ROLLBACK
di sql/84 (anche se la prova si ferma a metà). Prova del database:
`sql/84-migrazione-progetti-preventivi-aperti-PROVA.sql` (dalla cartella sql/,
progetti di prova, tutto in una transazione annullata).

## Collaudo del primo rilascio (F21.10)

`node collaudo-primo-rilascio.spec.js`, SOLO su una copia del database uguale
alla produzione (backup con gli sql eseguiti in produzione) con il suo
PostgREST: `SMOKE_REST_URL=http://127.0.0.1:<porta della copia>
SMOKE_DB_NAME=<copia>`. Fa il giro completo di una commessa (G1-G12: rilievo
porte, preventivo, accettazione, anticipo, commessa, ordine, squadra con i
corsi, POS, faldone, cantiere, documento finale, fattura finale e chiusura)
e i 10 casi anomali (A1-A10), entrando come l'utente di ogni ruolo. Una riga
per passo (`OK` / `KO` con il motivo / `--` non provato), esiti anche in
`<risultati>/esiti.json`; ultima riga `ESITO: TUTTO OK` (uscita 0). Toglie da
solo i dati del cliente di prova «PROVA F21.10…» (`COLLAUDO_TIENI_DATI=1` per
lasciarli e guardarli dal sito). Riconosce sql/356 se c'è. Esiti e verbale in
`docs/collaudo-primo-rilascio.md`.

## Collaudo telefono a 360 px (F24.9)

`node telefono-360.spec.js`, SOLO su una copia del database (nome `f249_...`,
`SMOKE_REST_URL=<PostgREST della copia> SMOKE_DB_NAME=<copia>`; meglio con
sql/357-367 eseguiti, come la produzione, per il riquadro «🚐 Casi
dell'uscita»). Chrome come un telefono Android: 360×740, touch, schermo
mobile. Apre le 7 schermate da cantiere: scheda rilievo (rappresentante, porte
REI nel motore delle schede), presa in carico (capo tecnico, i 7 punti di
Stato e storico), scheda Cantiere della commessa, giornale di cantiere
(tecnico caposquadra), checklist di posa, spese dell'uscita (tecnico, passo
Chiusura) e buono di lavoro (capo tecnico). **Fallisce** se una schermata
scorre in orizzontale (pagina o contenitore interno, es. una tabella larga) o
se un elemento visibile esce dallo schermo, con il nome dell'elemento; i
comandi alti meno di 44 px e i campi con il testo sotto 16 px (zoom di Safari
su iPhone) sono righe `avviso:`. Schermate in `F249_DOWNLOAD`. Altri telefoni:
`SMOKE_LARGHEZZA=390 SMOKE_ALTEZZA=844` (iPhone 14/15), `414`. La prova cambia
stato a due commesse e aggiunge giorno di cantiere e intervento: la copia si
butta dopo. Le prove che solo un telefono vero può fare (fotocamera, Aggiungi
a Home, notifiche) sono in `docs/collaudo-primo-rilascio.md` («Prove sul telefono vero»).

## Calendario unico a livelli (F24.10)

`node calendario-livelli.spec.js`, SOLO su una copia del database (nome `f2410_...`,
`SMOKE_REST_URL=<PostgREST della copia> SMOKE_DB_NAME=<copia>`) con sql/35, sql/69
e sql/383 eseguiti. Mette oggi un'assenza di un tecnico, un giorno di cantiere con un
altro tecnico in squadra, un sopralluogo dell'ingegnere, un appuntamento di un
rappresentante e una scadenza del tecnico (testi «PROVA F24.10»), poi entra con ogni
ruolo: capo tecnico (la STESSA assenza nel 📅 Calendario e nei 👥 Calendari team,
livelli spenti e riaccesi, filtri Persona e Ruolo, clic sul cantiere → `#/cantiere/<id>`,
cantiere nella riga del tecnico in squadra, vista Mese), titolare (livelli dei
sopralluoghi e degli appuntamenti, riepilogo, «Apri ›» verso il cliente, scelte
ricordate), segreteria, tecnico (elenco «📌 Altri livelli del mese»), rappresentante,
ingegnere, commerciale e contabile (nessun calendario) e il titolare senza sql/383
(RPC 404 simulate: niente livello dei sopralluoghi). Schermate in `F2410_DOWNLOAD`.
La copia si butta dopo.

## Report del venerdì completo (F24.11)

`node report-venerdi-completo.spec.js`, SOLO su una copia del database (nome
`f2411_...`, `SMOKE_REST_URL=<PostgREST della copia> SMOKE_DB_NAME=<copia>`), nessun SQL
nuovo. Mette nella copia, con i trigger spenti, i dati di prova della settimana (testi
«PROVA F24.11»): storico di 2 progetti di un rappresentante (uno urgente uscito dalla
verifica tecnica, uno tornato da integrare), una scheda con 2 «non noto», una presa in
carico tardiva, una fine lavori 5 → 8 giorni, una quantità corretta a mano, 2 azioni
«Entra come», una domanda di Acquisti scaduta, un ordine libero di 2.500 € da
approvare. Poi: titolare con la sezione «📈 Metriche della settimana» (12 righe del
sommario e il dettaglio di ognuna confrontato con i dati messi), testo per la riunione,
«📄 Scarica PDF» (il file `report-venerdi-AAAA-MM-GG.pdf` in `F2411_DOWNLOAD/download`,
con riepilogo, sezioni di F24.2 e metriche), telefono a 390 px; gli altri 6 ruoli senza
pagina; titolare senza registro delle azioni, domande e fine lavori (404 simulati:
«Non disponibile» solo lì). Si lancia una volta per copia: la copia si butta dopo.

## Rese dai giornali (F25.1)

`node rese-dai-giornali.spec.js`, SOLO su una copia del database (nome `f2501_...`, o
`f2501c_...` con `F2501_PREFISSO=f2501c_`; `SMOKE_REST_URL=<PostgREST della copia>
SMOKE_DB_NAME=<copia>`) con sql/104, il suo -REGISTRO-CANCELLAZIONI, sql/384 e il suo
-REGISTRO-CANCELLAZIONI, e nessuna resa. Mette nella copia `rese-dai-giornali-dati.sql`
(come supabase_admin: resa «Porte e portoni REI» 3 al giorno con 2 persone, 10 giornali
confermati su 4 commesse finite + una commessa fuori ±50% della mediana, un giornale da
confermare che non conta; «Cartellonistica» rara con 3 giornali; «Progettazione» a corpo).
Poi: ingegnere (Cosa tocca a me «Rese da aggiornare dai giornali», bottone in Verifiche
tecniche, porte 3 → 3,4 con 10 giornali su 10 e la commessa scartata, rara e a corpo, niente
prezzi, «📝 Proponi» → bozza nel database con la nota, conferma da console 42501, telefono a
390 px), titolare (Cosa tocca a me «Nuove rese da confermare», bottone in Ore cantiere,
«✅ Conferma 3 → 3,4» → resa 3,4 versione 2 fonte giornali e registro delle azioni, poi
«uguale a oggi»), capo tecnico (niente bottone, RPC 42501), tecnico, rappresentante,
commerciale, segreteria (RPC 42501 da console) e titolare senza sql/384 (404 simulato:
niente bottone né righe). Schermate in `F2501_DOWNLOAD`. Si lancia una volta per copia: la
copia si butta dopo.

## Carico e capacità delle figure (F25.2)

`node capacita-figure.spec.js`, SOLO su una copia del database (nome `f2502_...`, o `f2502c_...` con
`F2502_PREFISSO=f2502c_`; `SMOKE_REST_URL=<PostgREST della copia> SMOKE_DB_NAME=<copia>`) con sql/385 e il
suo -REGISTRO-CANCELLAZIONI e nessuna riga in capacita_persone. Mette nella copia `capacita-figure-dati.sql` (come
supabase_admin: Segreteria al 10% con 70 fatture «PROVA F25.2» al mese negli ultimi 2 mesi chiusi, un tecnico al 10%
con 2 buoni da 8 ore al mese e gli altri tecnici «non conta», una fattura da 300.000 €). Poi: titolare (riquadro
sotto il Cruscotto con 6 figure, 6 mesi + il mese in corso, media e punta; avviso della Segreteria con l'alternativa e
il punto di pareggio 16.000 € ÷ 29% «la crescita la paga»; avviso del Service con il tecnico senza condizioni di
fatturato; nessun avviso per Acquisti; Cosa tocca a me «Figure oltre la soglia di carico»; «Come si calcola»;
«👥 Persone e costi» con «DA CONFERMARE CON TOLI», costo 20.000 → database e registro, pareggio ricalcolato, part-time
50% → capacità ricalcolata; Impostazioni › Regole con le 14 regole del gruppo nuovo; telefono a 390 px), informatico
(vede il riquadro), segreteria, capo tecnico, tecnico, commerciale, rappresentante, ingegnere, contabile (niente
riquadro, carico_ruoli, salva_costo_figura e salva_capacita_persona 42501 da console, costi non letti) e titolare
senza sql/385 (404 simulato: niente riquadro né righe né richieste). Schermate in `F2502_DOWNLOAD`. Si lancia una
volta per copia: la copia si butta dopo.

## Prove vecchie sulla copia della produzione (21/12)

Le prove si lanciano anche su una copia del database uguale alla produzione
(`create database <copia> template <copia di base>` e un PostgREST sulla copia:
`SMOKE_REST_URL=http://127.0.0.1:<porta> SMOKE_DB_NAME=<copia>`, mai postgres).
Cose comuni a più prove:

- `filtro-rete.js` (`rpcAttivaMancante`): il 404 di una funzione
  `…_attivo/_attiva/_attivi/_attive` (il suo SQL non è eseguito, il sito
  nasconde la parte nuova) non conta come errore del database;
- `storage-prova.js` (`creaStorageProva`): sulla copia `storage.objects` c'è,
  con le regole vere, e alcune funzioni controllano che il file esista
  (`registra_pdf_preventivo_cliente`, `imposta_pdf_esterno_preventivo`): i
  caricamenti del sito diventano righe di `storage.objects` (tolte alla fine).
  Usato da sconto-per-voce, sconto-rappresentante, preventivo-pdf-esterno;
  link-caricamento aggiunge (e poi toglie) la sola regola dei file di sql/182
  se manca.

Opzioni di singole prove:

- `finestre-dashboard-fotografia.spec.js`: la fotografia di riferimento si fa
  nello stesso giro col codice di `FOTOGRAFIA_RIFERIMENTO` (predefinito `HEAD`,
  con `git archive`) e si confronta con il sito di adesso: niente più
  differenze per il giorno o per i dati. Il vecchio confronto col file
  `fotografie/finestre-dashboard.json` con `FOTOGRAFIA=file` (o `=nuova` per
  rifarlo), valido solo sullo stesso database e nello stesso giorno;
- `campi-fiscali-fatture.spec.js`: con `CAMPI_FISCALI_TOGLI_308=1` (solo su
  una copia) toglie sql/308 col ROLLBACK prima della prova e lo rimette alla
  fine;
- `genera-voci-modello.spec.js`: esegue sql/311 sulla copia se manca (ROLLBACK
  alla fine); il sito di prima serve solo con `GENERA_SENZA_SQL=1` (se manca
  `GENERA_SITO_PRIMA`, `git archive HEAD`);
- `promesse-pagamento.spec.js` e `anticipo-paga-il.spec.js`: senza una rata
  aperta adatta nel database creano una fattura di prova (numero
  `PROVA-PROM-…` / `PROVA-ANT-…`, anno 2099) e alla fine la tolgono.
