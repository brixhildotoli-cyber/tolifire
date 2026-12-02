# Edge Function `cassa-import-xml` (CA.7, sql/306)

Legge file XML (o ZIP di XML) di fatture elettroniche FPR12/FPA12 dei fornitori e li passa al
database con `importa_fattura_fornitore` (unico scrittore delle tabelle). Nessun collegamento
con servizi esterni: i file li manda chi la chiama. I `.p7m` si scartano con il motivo.

Moduli senza dipendenze: `xml.ts` (lettore XML severo), `zip.ts` (lettore ZIP in memoria),
`fattura.ts` (campi della fattura), `importa.ts` (giro sui file), `index.ts` (chiamata HTTP).

Due chiavi, scelte con `openssl rand -hex 32`, SOLO nei segreti della funzione (mai nel
repository): `CASSA_IMPORT_SEGRETO_FLUSSO` (crea fatture) e `CASSA_IMPORT_SEGRETO_COPIE` (solo copie di
cortesia). Chi legge la posta riceve solo la seconda.

**NON pubblicata.** Prima di `supabase functions deploy cassa-import-xml --no-verify-jwt`
servono sql/304, 305 e 306 eseguiti e la conferma di Toli, e la partita IVA dell'azienda
compilata in Impostazioni (senza, la funzione si ferma).

Limiti: richiesta 20 MB, 200 file, 5 MB a file, ZIP fino a 500 voci e 40 MB espansi in tutto;
niente DOCTYPE, entità, codifiche diverse da UTF-8, ZIP annidati, cifrati o con percorsi `..`.
