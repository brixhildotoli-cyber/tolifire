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
servono sql/304, 305 e 306 eseguiti e la conferma di Toli, la partita IVA dell'azienda
compilata in Impostazioni (senza, la funzione si ferma) e la prova vera qui sotto.

Prova vera prima del deploy (in locale, mai in produzione): `supabase functions serve
cassa-import-xml --no-verify-jwt --env-file <file con due chiavi di prova>`, poi con curl:

1. uno ZIP buono con i file di esempio: 200 e `nuove` giusto;
2. uno ZIP bomba (poche centinaia di KB che si espandono a 300 MB, dichiarandone pochi): il
   file viene scartato, la funzione resta viva e la memoria non sale;
3. una richiesta di 20 MB: 413, senza leggerla tutta;
4. due ZIP da 199 bombe nella stessa richiesta: pochi file aperti, il resto scartato o da
   rimandare, entro i limiti di CPU;
5. uno ZIP che espanso arriva a 10 MB (la richiesta ne ammette 8, quindi non file sciolti): risponde entro i limiti di Supabase (256 MB, 2 secondi di CPU).

Limiti: richiesta 8 MB, 50 file con nomi diversi, 5 MB a file, ZIP fino a 200 voci, 10 MB espansi in
tutta la richiesta. Motivo: 2 secondi di CPU a richiesta e circa 100 ms per MB letto; 10 MB
restano sotto con margine per impronte, ZIP e chiamate al database. Chi ha più file manda lotti
piccoli: uno ZIP oltre i 10 MB è scartato intero (da dividere); se è la somma a superarli, il file in più
torna `errore` (502) e si rimanda da solo. Contano i byte davvero espansi, anche di file poi scartati. Le voci `__MACOSX/` e `._*` degli ZIP si ignorano.

Da confermare: le note di credito senza riferimento hanno al massimo 3 fatture proposte
(parametro `nc_proposte_massimo`, da confermare con Toli); le ritenute fino a 100 € (cumulo entro il
16/12) restano al 16 del mese dopo: da chiedere al commercialista.

Non sono ammessi DOCTYPE, entità, codifiche diverse da UTF-8, ZIP annidati, cifrati o con percorsi `..`.
