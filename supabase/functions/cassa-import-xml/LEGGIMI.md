# Edge Function `cassa-import-xml` (CA.7 e CA.8, sql/306)

Legge file XML, .p7m (o ZIP degli uni e degli altri) di fatture elettroniche FPR12/FPA12 dei fornitori e li passa al
database con `importa_fattura_fornitore` (unico scrittore delle tabelle). Nessun collegamento
con servizi esterni: i file li manda chi la chiama.

Moduli senza dipendenze: `xml.ts` (lettore XML severo), `zip.ts` (lettore ZIP in memoria),
`p7m.ts` (busta dei file firmati),
`fattura.ts` (campi della fattura), `importa.ts` (giro sui file), `index.ts` (chiamata HTTP).

## File .p7m (CA.8)

Si estrae il documento dalla busta CMS/PKCS#7: DER, BER (lunghezze indefinite, contenuto a pezzi), base64,
PEM (`PKCS7` o `CMS`), fino a 3 buste una dentro l'altra. Il nome deve finire in `.p7m`; un `.p7m` con nome
`.xml` si scarta. Nel registro (`fatture_xml`) restano nome, dimensione e SHA-256 del file come arrivato.

**La firma NON si verifica**: né firma, né certificati, né chi ha firmato (il valore legale sta nel Sistema di
Interscambio; se un giorno servirà, è un'altra task). Nessun testo deve dire che una firma è valida. Si controlla solo
che la busta sia intera e, quando la busta la porta, che il contenuto corrisponda alla sua impronta
(messageDigest, SHA-1/256/384/512; altro algoritmo = scartato con `p7m_algoritmo`, anche l'OID
sha256WithRSAEncryption messo al posto dell'algoritmo dell'impronta: openssl 4.1 lo rifiuta, nessuna fonte per accettarlo): serve a fermare i file rovinati, non le
falsificazioni. Una busta senza attributi firmati non ha l'impronta: passa come un XML semplice.

Scarti: `p7m_rotto` (danneggiata, incompleta o con byte in più dopo la busta: ammessi solo a capo e byte a
zero), `p7m_impronta`, `p7m_algoritmo`, `p7m_esterno` (solo la firma, senza il
documento), `p7m_cifrato`, `p7m_tipo` (non è un documento firmato), `non_p7m` (dentro non c'è una
busta), `limiti`, `troppo_grande`, `zip_annidato`. Lettore ASN.1 scritto qui, senza librerie: serve leggere sei
campi, le librerie pronte portano dipendenze e non tutte leggono il BER a pezzi. Limiti: 5 MB, elementi in proporzione ai byte
(1.000 più uno ogni 20 byte: il BER a pezzi da 50 byte in su passa), 30 livelli, lunghezze fino a 4 byte. Il contenuto è sempre più corto della busta: i 10 MB della richiesta valgono uguale.
Se Aruba consegna già l'XML senza busta: si controlla in CA.11.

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
5. uno ZIP che espanso arriva a 10 MB (la richiesta ne ammette 8, quindi non file sciolti): risponde entro i limiti di Supabase (256 MB, 2 secondi di CPU);
6. tre `.p7m` (DER, PEM, BER: `openssl cms -sign -binary -nodetach`, con `-stream` per il BER) e uno tagliato a metà nella
   stessa richiesta: 200, `nuove` 3, quello tagliato scartato con `p7m_rotto`;
7. un `.p7m` da 5 MB a pezzi da 1.000 byte: risponde entro gli stessi limiti.

Limiti: richiesta 8 MB, 50 file con nomi diversi, 5 MB a file, ZIP fino a 200 voci, 10 MB espansi in
tutta la richiesta. Motivo: 2 secondi di CPU a richiesta e circa 100 ms per MB letto; 10 MB
restano sotto con margine per impronte, ZIP e chiamate al database. Chi ha più file manda lotti
piccoli: uno ZIP oltre i 10 MB è scartato intero (da dividere); se è la somma a superarli, il file in più
torna `errore` (502) e si rimanda da solo. Contano i byte davvero espansi, anche di file poi scartati. Le voci `__MACOSX/` e `._*` degli ZIP si ignorano.

Da confermare: le note di credito senza riferimento hanno al massimo 3 fatture proposte
(parametro `nc_proposte_massimo`, da confermare con Toli); le ritenute fino a 100 € (cumulo entro il
16/12) restano al 16 del mese dopo: da chiedere al commercialista.

Non sono ammessi DOCTYPE, entità, codifiche diverse da UTF-8, ZIP annidati, cifrati o con percorsi `..`.
