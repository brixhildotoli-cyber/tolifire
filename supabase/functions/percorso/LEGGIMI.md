# Edge Function `percorso` (F16.46, sql/124)

Calcola i **km** e i **minuti** del percorso stradale **più veloce** (mai la
linea d'aria), **solo andata**, dalla base di partenza alla sede del cliente.
La chiama il sito dalla finestra **📍 Dati della sede** (js/147) con il login
dell'utente; il sito poi salva km e minuti nella sede con `salva_dati_sede`
(sql/124). Si calcola **una volta per sede e base**: preventivi, diritto di
uscita e buoni usano i km salvati, anche a servizio spento.

È la prima Edge Function chiamata dal sito. File: `percorso.ts` (logica,
senza Deno) e `index.ts` (avvio).

## Chi può

Segreteria, Acquisti (commerciale), titolare, rappresentante: la funzione
legge `ruolo_corrente()` con il token dell'utente e risponde 403 agli altri.
Sede e base si leggono con il token dell'utente (valgono le policy: il
rappresentante solo le sedi dei suoi clienti).

## Servizio scelto: OpenRouteService (consigliato)

| | OpenRouteService | Google Routes |
|---|---|---|
| Costo | gratuito (2.000 percorsi e 1.000 ricerche di indirizzi al giorno) | 10.000 percorsi al mese gratis, poi circa 5 $ ogni 1.000 |
| Carta di credito | no | sì (account di fatturazione Google Cloud) |
| Sede trovata solo al centro del comune | sì, la dice (sede **provvisoria**) | no (provvisoria solo se manca la via) |
| Pedaggi | no (pedaggi di riserva delle Regole) | no in questa versione |

Le sedi si calcolano una volta: bastano poche decine di richieste al giorno.
Scelta proposta: **OpenRouteService**. Per passare a Google basta cambiare il
segreto `PERCORSO_SERVIZIO` (vedi sotto), senza toccare il sito.

## Una volta sola (Erika, dal Terminale del Mac)

1. Chiave: registrati su https://openrouteservice.org/dev/#/signup, poi
   *Dashboard > Tokens > Create token* (tipo Standard). La chiave va **solo**
   nei segreti della funzione: mai nel sito, mai nel repository, mai in chat.

2. Pubblica la funzione e i segreti (dalla cartella del gestionale, con il
   progetto Supabase collegato: `supabase link --project-ref <progetto>`):

       supabase functions deploy percorso
       supabase secrets set \
         PERCORSO_SERVIZIO='openrouteservice' \
         ORS_API_KEY='<chiave di OpenRouteService>' \
         SITO_ORIGINE='https://<indirizzo del sito pubblicato, senza la barra finale>'

   Il controllo del JWT resta acceso (niente `--no-verify-jwt`): senza login
   la richiesta non arriva nemmeno alla funzione. `SUPABASE_URL` e
   `SUPABASE_ANON_KEY` li mette Supabase da solo.
   Con Google: `PERCORSO_SERVIZIO='google'` e `GOOGLE_ROUTES_API_KEY='<chiave>'`
   (API "Routes API" attivata nel progetto Google Cloud, chiave limitata a
   quella API).

3. Partenza: l'indirizzo della sede centrale si legge da **Impostazioni >
   Dati aziendali** (indirizzo, CAP, città). Se è vuoto si usa il segreto
   facoltativo `PERCORSO_PARTENZA='Via ..., 56100 Pisa'`. Con una base
   operativa scelta (sql/115) si parte dal suo indirizzo.

Serve `sql/124` eseguito (salvataggio dei km nella sede). La funzione si può
pubblicare anche dopo: fino ad allora il sito usa il **ripiego manuale**.

## Ripiego manuale (servizio spento, non pubblicato o senza chiave)

Nella finestra **📍 Dati della sede** il bottone **🗺️ Calcola dalle mappe**
risponde "servizio non disponibile" e non cambia niente. Si apre il percorso
con **🔗 Apri il percorso** (Google Maps nel browser, nessuna chiave), si
scrivono km e minuti a mano e si salva: chi salva diventa **verificato da**.

## Risposte

- `200 {"km":152.4,"durata_min":118,"provvisoria":false,"servizio":"openrouteservice","partenza":"...","arrivo":"...","link":"https://www.google.com/maps/dir/?api=1&..."}`
- `401` senza login; `403` ruolo non ammesso; `400` richiesta non valida o
  sede senza città; `404` sede o base non trovata (o non visibile), percorso
  non trovato; `503` servizio non configurato; `502` servizio non
  raggiungibile. Con `ripiego: true` il sito propone i km a mano.

Nei log non si scrive niente (indirizzi dei clienti); la chiave non esce mai
dalla funzione (va solo verso il servizio di mappe).

## Prova

- Senza Deno: `node <prova>.mjs` che importa `percorso.ts` con un `fetch`
  finto (provato il 10/12/2026: 26 controlli, ruoli ammessi e rifiutati,
  senza login, senza chiave, servizio in errore, sede solo al centro del
  comune, Google, nessuna chiave nella risposta).
- Vera, in locale prima del deploy: `supabase functions serve percorso
  --env-file <file con ORS_API_KEY di prova, fuori dal repository>`, poi dal
  sito di prova una sede a Grosseto: i km devono stare entro ±10% di quelli
  di Google Maps nel browser.
