# Database: tabelle, SQL eseguiti, fila delle richieste

Spostato da CLAUDE.md il 18/11/2026 (riordino della documentazione), testo invariato.

## Tabelle Supabase
Fonte: export produzione `sql/output/00-schema.csv` e
`sql/output/01-conteggio-2026-10-22.csv` (57 tabelle in `public`) +
ricerca di `.from('...')` in `js/` e `index.html` (38 tabelle usate dal
frontend). Aggiornare questo elenco a ogni nuova tabella.

Usate dal frontend — anagrafiche e manutenzione:
clienti, sedi_cliente, impianti, ordini_lavoro, schede_lavoro, schede_foto,
schede_presidi, schede_manichette, sopralluoghi, relazioni_tecniche,
richieste_modifica_odl, ticket_clienti, ticket_allegati, documenti_cliente,
ddt, ddt_righe, prodotti_catalogo, cicli_pianificati, clienti_periodicita,
calendario_personale, impostazioni, utenti
(schede_lavoro: dopo sql/357, F22.1, ESEGUITO il 21/12 (CONTROLLO OK), anche motivo_codice e uscita_vuoto, _appuntamento, _importo,
_nota, _deciso_da_nome, _deciso_il; le uscita_vuoto_* le scrive solo il database; vedi "Dopo sql/357")
(ticket_clienti: dopo sql/358, F22.2, ESEGUITO il 21/12 (CONTROLLO OK), tipo anche 'reclamo', commessa_id, contratto_id
(clienti_periodicita), aperto_da_nome, prima_risposta_entro (la scrive il database), prima_risposta_il, _da_nome,
_canale, _testo (solo con la RPC registra_prima_risposta_reclamo); vedi "Dopo sql/358")
(ordini_lavoro: dopo sql/359, F22.3, ESEGUITO il 21/12 (CONTROLLO OK) (dopo sql/358), tipo anche 'garanzia' (intervento in garanzia,
senza fattura), commessa_id, reclamo_id (ticket_clienti), garanzia_causale, garanzia_nota; RPC
crea_intervento_garanzia; vedi "Dopo sql/359")
(schede_lavoro: dopo sql/360, F22.4, ESEGUITO il 21/12 (CONTROLLO OK), anche nc_grave, nc_grave_testo, _proposta, _responsabile, _email,
_email_inviata_il, _presa_visione ('firma' | 'email'), _presa_visione_il, _presa_visione_nome, _firma (PNG in data URL),
_presa_visione_da_nome, _avviso_segreteria_il; la presa visione solo con la RPC registra_presa_visione_nc o con la
firma al salvataggio; vedi "Dopo sql/360")
(clienti_periodicita: dopo sql/361, F22.5, ESEGUITO il 21/12 (con il REGISTRO, CONTROLLO OK), anche modalita_fatturazione ('intervento' | 'canone' | 'misto'),
canone_importo, canone_periodicita, canone_dettaglio (jsonb del calcolo), clausole_contratto (jsonb), sblocco_scaduto_fino_al,
_da, _da_nome, _motivo, _il (lo sblocco solo con la RPC sblocca_contratto_scaduto); cicli_pianificati.stato anche
'annullato'; fatture.origine anche 'canone'. TABELLA NUOVA rate_canone (rate del canone generate dal contratto, solo
lettura: si scrive con le RPC genera_rate_canone e crea_bozza_rata_canone); vedi "Dopo sql/361")
(ticket_clienti: dopo sql/362, F22.7, ESEGUITO il 21/12 (CONTROLLO OK), anche accettazione_listino_il, _da_nome, _modo ('firma' | 'email' |
'pec' | 'whatsapp' | 'allegato' | 'altro'), _nota (solo con le RPC registra_accettazione_listino e
togli_accettazione_listino); avviso urgente 'chiamata_urgente' al capo tecnico dal database; vedi "Dopo sql/362")
(ticket_clienti: dopo sql/363, F22.8, DA ESEGUIRE, anche fuori_orario ('notte' | 'sabato' | 'festivo') e reperibile_id
(utenti), scritti solo dal database all'arrivo della chiamata; TABELLA NUOVA turni_reperibilita (turni di reperibilità:
utente, dal, al, nota; scrivono titolare e capo_tecnico, leggono anche segreteria e tecnico); avviso urgente
'chiamata_reperibile' al reperibile; vedi "Dopo sql/363")
(TABELLE NUOVE giri e giri_tappe: dopo sql/366, F22.11, DA ESEGUIRE: giri per zona (giorno, mezza giornata, zona, comune,
tecnico, km del percorso, pedaggi, giro fisso, stato pianificato | confermato | attesa_titolare | da_spostare | annullato,
riconferma e decisione del titolare) e le loro tappe (un intervento per tappa, fatturato previsto, provvigione, riconferma
del cliente); leggono titolare, capo_tecnico e segreteria, scrivono SOLO le funzioni di sql/366; decisione 'decisione_giro'
al titolare; vedi "Dopo sql/366")
(schede_lavoro: dopo sql/367, F22.12, DA ESEGUIRE, anche attesa_inizio, attesa_fine, secondo_tecnico, _motivo,
_prima_volta (solo dal database), spesa_accesso_tipo, spesa_accesso_euro, spesa_accesso_scheda_sede (solo dal database),
ritorno_causa, ritorno_mezzo_id (solo dal database), ricambio_sostituito, ricambi; TABELLA NUOVA annullamenti_visita
(appuntamenti annullati dal cliente o spostati/tolti con poco preavviso, ore di preavviso dal database, addebito gratis |
da_decidere | addebitare | non_addebitare; leggono titolare, capo_tecnico e segreteria, scrivono SOLO le funzioni e il
trigger su ordini_lavoro); vedi "Dopo sql/367")
(schede_lavoro: dopo sql/369, F22.14, DA ESEGUIRE, anche revisioni_presidi (estintori da revisionare con proposta e
scelta del cliente, niente prezzi; dopo l'insert solo con scegli_revisione_presidio); vedi "Dopo sql/369")
(clienti_periodicita: dopo sql/370, F22.15, DA ESEGUIRE, modalita_fatturazione anche 'abbonamento' (abbonamento annuo
della sede: 2 visite l'anno nei giri della zona, fino a 3 estintori per visita, registro compreso, una fattura annuale
anticipata, rinnovo tacito); niente colonne né tabelle nuove (decisione D1); vedi "Dopo sql/370")
(schede_lavoro: dopo sql/368, F22.13, DA ESEGUIRE, anche partenza_il, arrivo_il, fine_il, rientro_il (i quattro tocchi
del tecnico con l'ora del telefono), partenza_da (base | cliente | altro), presidi_per_tipo, viaggio_min e viaggio_sede_id,
tempi_telefono, tempi_corretti_da/_da_nome/_il/_motivo (solo dal database o con le RPC); TABELLA NUOVA ritarature_tempi
(registro delle durate delle sedi alzate da sole con prima e dopo, proposte al titolare: durata più bassa, resa del
trimestre; avvisi della resa bassa; leggono titolare, capo_tecnico e commerciale, scrivono SOLO le funzioni); vedi
"Dopo sql/368")
(sedi_cliente: dopo sql/382, F24.8, DA ESEGUIRE, anche referente_nome, referente_ruolo, referente_telefono,
referente_email (referente della sede; si cambia con cambia_referente_sede: avviso a capo tecnico e segreteria e, a
scelta, copia nelle commesse aperte della sede); registro delle azioni anche senza sql/124; vedi "Dopo sql/382")
(sedi_cliente: dopo sql/124, F16.46, DA ESEGUIRE, anche km_base, durata_base_min, pedaggi_euro, base_id,
km_fonte, km_link, km_calcolato_il, km_verificato_da/_nome/_il, sede_provvisoria, zona_giro, accesso_* e
spese_accesso_euro calcolata; si scrivono solo con la RPC salva_dati_sede; RPC sedi_da_verificare; vedi
"Dopo sql/124")
(clienti, sedi_cliente: dopo sql/342, F16.39, ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso), clienti con tipo_cliente, anticipo_default_tipo/
valore, esente_anticipo (solo titolare), affidabile_proposto/affidabile (approva solo il titolare), codice_ipa,
ritenuta_garanzia_pct, reverse_charge e natura_reverse_charge (segreteria e titolare, mai con lo split); sedi con
committente_fatturazione_id e divieto_contatto_diretto; vedi "Dopo sql/342")
(documenti_cliente, impianti: dopo sql/348, F21.4, ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso), documenti_cliente con sede_id, commessa_id,
commessa_documento_id, pubblicato_il/_da/_da_nome (documento finale INVIATO al cliente: mai cancellato né modificato
dal sito, trigger trg_documenti_cliente_pubblicati); impianti con commessa_id e posizione_codice (porte posate entrate
nel registro); vedi "Dopo sql/348")
import_presidi (dopo sql/349, ESEGUITO il 17/12: un caricamento CSV dei presidi per sede, con tipologia, tabella delle
schede, anno, gruppo, semestre, file, chi e quando; schede_presidi e schede_manichette con import_id e
import_usata, impianti con import_id; RPC
caricamenti_import_presidi, cambia_periodo_import_presidi, sostituisci_import_presidi; parte del tecnico TEMPORANEA,
policy "..._import_tecnico_temporaneo"; vedi "Dopo sql/349")
(impianti, schede_presidi, schede_manichette, import_presidi: dopo sql/354, DA ESEGUIRE, sei periodi della
manutenzione semestrale al posto di due, impianti.ciclo_prima_354 (solo per il ROLLBACK), periodo dei presidi
ricalcolato dall'ultima verifica, scelta «tenere / spostare» per i controlli fuori periodo; vedi "Dopo sql/354")
(clienti_periodicita: dopo sql/118, F16.40, DA ESEGUIRE, anche tipo_contratto, valore_annuo e
documento_firmato_path; RPC fascia_cliente; vedi "Dopo sql/118")
prezzi_contratto (dopo sql/119, F16.41, DA ESEGUIRE: prezzi bloccati del contratto, una riga per voce
del preventivo collegato a clienti_periodicita (D1) e per periodo; lettura solo titolare, si scrive solo con
le RPC; segreteria e rappresentante leggono con prezzi_bloccati_cliente; vedi "Dopo sql/119")
(prodotti_catalogo, preventivi_voci, ddt_righe, fatture: dopo sql/121, F16.43, DA ESEGUIRE, NESSUNA tabella
né colonna nuova: solo la regola proposta_prezzo_fornitura e le RPC prezzo_proposto_riga, prezzi_proposti_righe,
prezzi_proposti_preventivo, ricontrollo_grandi_quantita_fattura (prezzo proposto, solo proposta); vedi "Dopo sql/121")
proposte_rinnovo_prezzi (dopo sql/122, F16.44, DA ESEGUIRE: una riga per contratto e per fine del periodo con la
proposta dei prezzi al rinnovo (storico contro pavimento), la decisione del titolare e i promemoria; lettura solo
titolare, si scrive solo con le RPC; vista interna prezzo_storico_cliente (12 mesi di preventivi accettati e
fatture registrate, nessun permesso agli utenti); vedi "Dopo sql/122")

Usate dal frontend — area commerciale (preventivi, progetti, fornitori, CRM):
- preventivi, preventivi_voci, preventivi_certificati (dopo sql/316, F16.15, ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): voci con gruppo,
  voce sopra, posizione, componente, origine, quantità calcolata e motivo; preventivi con tipo_contratto e
  modello_versione; vedi "Dopo sql/316") (preventivi_voci: dopo sql/322, F16.23, ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso), colonne
  fuori_modello_motivo, approvata_da, approvata_da_nome, approvata_il e RPC voci_fuori_modello,
  voce_fuori_modello_vista: voce fuori modello con motivo facoltativo e «vista» di ingegnere o titolare, solo
  avviso; vedi "Dopo sql/322") (dopo sql/341, F16.32, ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): preventivi_voci.fornito_dal_cliente,
  preventivi.caso_modello e maggiorazioni_modello: casi dell'offerta nella generazione dai modelli; vedi
  "Dopo sql/341") (dopo sql/342, F16.39, ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): preventivi.cig, cup, determina_estremi, tracciabilita_ok,
  durc_ok, lavoro_pubblico, subappalto_autorizzato, ritenuta_garanzia_pct, scritti con la RPC
  salva_condizioni_preventivo; vedi "Dopo sql/342") (dopo sql/344, F20.15, ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): preventivi.variante_commessa_id,
  variante_motivo, variante_differenza_id: la variante in cantiere è una revisione del preventivo accettato,
  scritte solo dal database; vedi "Dopo sql/344") (dopo sql/355, lavoro [Interfaccia], ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO 2/7/1/4/true/4/10):
  preventivi.pdf_esterno_caricato_da e pdf_esterno_caricato_da_nome, scritte solo dal database: preventivo fatto
  fuori dal gestionale importato in PDF; vedi "Dopo sql/355")
- voci_obbligatorie, voci_obbligatorie_escluse (dopo sql/317, F16.16, ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): regole del titolare delle
  voci che non devono mancare nel preventivo e voci tolte dal titolare su un preventivo con il motivo; solo avvisi
  nel sito; vedi "Dopo sql/317")
- regole_noli, preventivi_noli_risposte (dopo sql/318, F16.19, ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): regole del titolare dei noli
  (dato del rilievo oltre soglia → trabattello, PLE, ponteggio, sollevatore, con costi) e risposte alla domanda
  «Nolo necessario?» per preventivo, scheda e mezzo; solo avvisi nel sito; vedi "Dopo sql/318")
- modelli_preventivo (dopo sql/319, F16.20, ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): modelli di preventivo per lavorazione, a versioni
  bozza/attivo/ritirato, righe jsonb con formula, condizione, arrotondamento, obbligatoria; formule controllate al
  salvataggio sui codici di lavorazioni_campi; scrivono titolare e ingegnere, attiva solo il titolare; vedi "Dopo sql/319")
  (dopo sql/320, F16.21, ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): Acquisti legge SOLO i modelli attivi per generare le voci; vedi "Dopo sql/320")
  (dopo sql/323, F16.24, ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): Acquisti legge tutti i modelli e scrive le bozze, cancella solo le sue, non attiva;
  vedi "Dopo sql/323")
  (dopo sql/324, F16.25, ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso), solo dati: bozza di partenza porte_rei «Porte, portoni e serrande tagliafuoco:
  tutti gli interventi», da attivare dal titolare; vedi "Dopo sql/324")
  (dopo sql/325, F16.26, ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso), solo dati: bozza di partenza compartimentazione «Compartimentazione:
  sigillatura degli attraversamenti», da attivare dal titolare; vedi "Dopo sql/325")
  (dopo sql/326, F16.27, ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso), solo dati: bozze di partenza vernice_intumescente «Vernice intumescente:
  protezione di acciaio, calcestruzzo e legno» e coppelle «Coppelle: rivestimento antincendio delle tubazioni», da
  attivare dal titolare; vedi "Dopo sql/326")
  (dopo sql/327, F16.28, ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso), solo dati: bozza di partenza rilevazione_incendi «Rilevazione incendi:
  componenti dalle quantità del progetto, collaudo e DiCo», da attivare dal titolare; evacuatori e luci di emergenza
  senza lavorazione nel catalogo, nessun modello; vedi "Dopo sql/327")
  (dopo sql/328, F16.29, ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso), solo dati: bozza di partenza impianti_spegnimento «Impianti di spegnimento:
  collaudi, prova di tenuta e DiCo», da attivare dal titolare; quantità, tubazioni e riserva idrica senza campi nella
  scheda, nessuna riga; vedi "Dopo sql/328")
  (dopo sql/329, F16.30, ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso), solo dati: risposta «Sì, da sostituire» nel menu cartellonistica della scheda
  estintori (lavorazioni_campi.valori_ammessi); bozze di partenza estintori «Estintori: fornitura, posa e
  sostituzione» (nuova versione accanto a quella di sql/320) e cartellonistica «Cartellonistica di sicurezza e
  planimetrie di emergenza», da attivare dal titolare; formazione e progettazione senza campi, DPI senza lavorazione,
  nessun modello; vedi "Dopo sql/329")
  (lavorazioni: dopo sql/321, F16.22, ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso), colonne responsabile_modello e modello_entro e RPC
  lavorazioni_senza_modello: regola di transizione delle lavorazioni senza modello attivo; vedi "Dopo sql/321")
- commesse_elaborati (dopo sql/340, F16.31, ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): elaborati della commessa di progettazione, una riga per
  revisione R0, R1... con consegna, osservazioni e approvazione del cliente e le date; lettura titolare e segreteria,
  ingegnere solo delle commesse di progettazione; scrittura solo dalle RPC; colonne nuove commesse.tipo (lavori |
  progettazione), incarico_il, ingegnere_id, progettazione_*; cartella nuova "elaborati" di commesse_documenti;
  vedi "Dopo sql/340")
- firmatari_abilitati (dopo sql/345, F21.1, ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): chi firma ogni tipo di documento, verificato dal titolare
  in visura: persona, tipo_documento dichiarazione_posa | dichiarazione_conformita | pos, abilitazione, scadenza,
  principale o alternativo (D13); lettura titolare, segreteria, capo tecnico; scrittura solo dalle RPC del titolare;
  vedi "Dopo sql/345")
- dichiarazioni_subappaltatore (dopo sql/347, F21.3, ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): dichiarazione di corretta esecuzione e posa del
  subappaltatore, una per commessa e subappaltatore con un ordine: file firmato nella cartella Chiusura (documento_id),
  stato caricata | approvata | da_rifare con chi e quando; lettura titolare, segreteria, ingegnere; scrittura solo
  dalle RPC; vedi "Dopo sql/347")
- documenti_finali, documenti_finali_storico (dopo sql/350, F21.5, ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): stato dei documenti finali della
  commessa, uno per commessa e tipo corretta_posa | dico_37_08: in_raccolta, da_controllare, da_firmare, respinto,
  firmato, da_consegnare, inviato; PDF controllato con impronta, firmato dell'ingegnere, consegna con canale,
  destinatario, data, senza saldo; storico dei passaggi; lettura titolare, segreteria, capo tecnico, ingegnere;
  scrittura solo dalle RPC; vedi "Dopo sql/350")
  Dopo sql/351 (F21.6, ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso)) anche la dichiarazione parziale: parziale, esclusioni (jsonb), esclusioni_chiuse,
  promemoria mensile e «Visto» del titolare; vedi "Dopo sql/351"
  Dopo sql/356 (F21.9, DA ESEGUIRE) anche le revisioni: revisione (0 = la prima), motivo, nota, chi e quando;
  la revisione sostituita resta come riga in archivio con stato «sostituito» e sostituito_da = la riga del
  documento che continua; uno ATTIVO per commessa e tipo; vedi "Dopo sql/356"
- progetti_tecnici, progetti_tecnici_allegati, progetti_tecnici_fornitori,
  progetti_tecnici_schede, progetti_tecnici_storico
  (progetti_tecnici: dopo sql/365, F22.10, DA ESEGUIRE, anche scheda_lavoro_id = buono di lavoro da cui nasce la
  richiesta al venditore, scritta solo da crea_progetto_da_buono; vedi "Dopo sql/365")
- fornitori, fornitore_tipologie, preventivi_fornitori (offerte/richieste
  ai fornitori), preventivi_fornitori_allegati
- pipeline_crm (trattative), lead_sito, appuntamenti_commerciali
- storico_costi (dopo sql/95, F16.4, DA ESEGUIRE: storico degli ultimi costi d'acquisto del
  catalogo, lo scrive il trigger; lettura solo Acquisti e titolare; vedi "Dopo sql/95")
- rese, fattori_resa, preventivi_giorni_uomo (dopo sql/104, F16.18, DA ESEGUIRE: rese delle
  lavorazioni, condizioni del cantiere, giorni uomo e tempi di consegna del preventivo; vedi
  "Dopo sql/104")
- rese_proposte (dopo sql/384, F25.1, DA ESEGUIRE dopo sql/104: proposta di nuova versione di una resa
  calcolata dai giornali di cantiere confermati, bozza → confermata dal titolare o scartata con il motivo; lettura
  titolare e ingegnere, scrittura solo con le RPC; niente costi; vedi "Dopo sql/384")
- capacita_figure, capacita_persone (dopo sql/385, F25.2, DA ESEGUIRE: le 6 figure del cruscotto capacità con la
  figura in più, l'alternativa senza assunzioni e il costo annuo delle figure d'ufficio (DA CONFERMARE CON TOLI);
  figura e part-time di una persona; lettura SOLO titolare (e informatico), scrittura solo con le RPC; vedi
  "Dopo sql/385")
- prezzi_riferimento e vista storico_prezzi (dopo sql/111, F16.33, DA ESEGUIRE: prezzo di
  riferimento del titolare e storico dei prezzi per il prezzo a mercato; lettura solo Acquisti e
  titolare; vedi "Dopo sql/111")
- basi_operative (dopo sql/115, F16.37, DA ESEGUIRE: basi da cui partono le uscite, interna o
  subappaltatore locale con subappaltatore_id -> subappaltatori; lettura ai 5 ruoli della calcolatrice
  dell'uscita, scrittura solo titolare, niente cancellazioni; vedi "Dopo sql/115")
- attribuzioni_cliente, zone_esclusive, richieste_sconto_venditore (dopo sql/120, F16.42, DA ESEGUIRE:
  storico del venditore del cliente (clienti.rappresentante_id resta il venditore attuale), zone in
  esclusiva degli agenti, sconti sotto il minimo chiesti al titolare; lettura titolare e rappresentante
  per le sue righe (richieste solo titolare), scrittura solo da trigger e RPC; vedi "Dopo sql/120")
- preventivi_fornitori_offerte, preventivi_fornitori_offerta_righe, fornitori_certificati (dopo sql/241, F16.10, DA
  ESEGUIRE: offerta del fornitore per posizione, FACOLTATIVA accanto al prezzo unico di preventivi_fornitori che
  resta com'è; testata una per revisione (UNIQUE preventivo_fornitore_id + revisione, una sola in_vigore, le altre
  sostituita = archivio), righe P-01... con netto calcolato dal database e conforme=false solo con la differenza,
  libreria dei certificati per codice articolo; lettura e scrittura solo titolare e commerciale autore del
  preventivo (certificati: titolare e commerciale), mai ingegnere, capo tecnico, rappresentante; vedi "Dopo sql/241")
  Dopo sql/313 (F16.13, DA ESEGUIRE, richiede sql/241): preventivi_fornitori_offerta_righe ha in più
  confezione_contenuto (unità offerte per confezione) e quantita_minima (minimo della riga); nessuna tabella nuova;
  RPC costo_arrivato_offerta (costo arrivato in cantiere) e media_trasporto_fornitore; vedi "Dopo sql/313")
- dizionario_colori (dopo sql/314, F16.6, DA ESEGUIRE: dizionario dei colori del titolare per le richieste ai
  fornitori, nome unico, codice RAL, confermato, attivo; lettura titolare e commerciale, inserimento titolare e
  commerciale solo "da confermare", modifica e cancellazione solo titolare; gli altri ruoli 42501 dal trigger.
  Con lo stesso file preventivi_fornitori ha 14 colonne nuove facoltative (tipo di richiesta, tipo di prodotto,
  colore, verso, misure, ante, chiusura, selettore, classi, note interne) e fornitori.verso_convenzione; vedi
  "Dopo sql/314")
- provvigioni, provvigioni_liquidazioni (dopo sql/123, F16.45, DA ESEGUIRE: provvigioni dei venditori per riga della
  fattura e per incasso, con gli storni (mai cancellazioni), e liquidazione mensile con la fattura dell'agente, "da
  pagare entro" e "pagata il"; lettura titolare e rappresentante per le sue righe e dei seguiti, nessun altro ruolo
  (nemmeno il contabile); scrittura solo dal trigger su fatture_pagamenti e dalle RPC; vedi "Dopo sql/123")

Dopo sql/69 (F14.14 assenze del personale, ESEGUITO il 05/11 con il -VINCOLO, backup pre69, richiede 07, 35, 47,
63; 67 facoltativo; poi il file -VINCOLO dall'editor): nessuna tabella
nuova. calendario_personale ha i tipi nuovi 'assenza' e 'assenza_tolta'
(vincolo calendario_personale_tipo_check cambiato da
69-assenze-personale-VINCOLO.sql), indice unico
calendario_personale_assenza_unica (una assenza per persona e giorno) e la
policy RESTRITTIVA calendario_personale_assenze_solo_rpc (for all: nessun
utente legge, scrive o toglie righe di assenza direttamente, nemmeno le
proprie; solo dalle RPC di sql/69). Le altre righe come prima.

Usate dal frontend — commesse (F5.1, sql/26-commesse eseguito il 27/10):
commesse (sola lettura dal sito; la crea il database, js/18) (dopo sql/344, F20.15, ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso):
commesse.versione e versione_il, v2 dopo una variante firmata; preventivo_id e versione cambiano solo con la
variante firmata, trigger trg_commesse_variante; vedi "Dopo sql/344")
Dopo sql/28 (F5.2, eseguito il 27/10): commesse_storico (sola lettura; lo
scrive il database)
Dopo sql/29 (F5.3, eseguito il 27/10): commesse_documenti (sola lettura; si
scrive solo con le RPC registra_documento_commessa ed
elimina_documento_commessa, js/26)
Dopo sql/30 (F6.1, eseguito il 27/10): ordini_fornitori, ordini_fornitori_voci
(sola lettura; si scrivono solo con le RPC crea_ordine_fornitore e
cambia_stato_ordine_fornitore, js/27)
Dopo sql/373 (F23.2, ESEGUITO il 23/12/2026): ordini_fornitori_acconti (acconto al fornitore
sull'ordine con l'OK del titolare; lettura titolare, segreteria, commerciale; si
scrive solo con richiedi_acconto_ordine e decidi_acconto_ordine, js/185) e
fatture_fornitori_ordini (collegamento fattura del fornitore ↔ ordine o ordine al
subappaltatore con il SAL; nessun permesso a nessuno, la scriverà solo CA.26); vedi
"Dopo sql/373".
Dopo sql/375 (F23.3, ESEGUITO il 23/12/2026): fatture_fornitori_aumenti_decisioni (decisione del
titolare sugli aumenti in fattura non presenti nell'ordine, una per fattura; lettura
titolare e segreteria; si scrive solo con decidi_aumento_fattura_fornitore, js/185);
vedi "Dopo sql/375".
Dopo sql/376 (F24.1, DA ESEGUIRE): avvisi_email_preferenze (scelta di ognuno sulle email degli
avvisi: mattina, sera; lettura della propria riga, il titolare tutte; si scrive solo con
imposta_mia_email_avvisi, js/189), avvisi_email_invii (registro delle email preparate per n8n,
senza indirizzi; lettura del titolare), avvisi_email_chiave (impronta della chiave dedicata di n8n,
nessun permesso); vedi "Dopo sql/376".
Dopo sql/377 (F24.3, DA ESEGUIRE): moduli_emergenza_reinseriti (pratiche reinserite da un modulo di
emergenza di carta: tipo scheda/buono/giornale, riga di progetti_tecnici_schede/schede_lavoro/commesse_giornale,
data del guasto, chi e quando; lettura titolare, segreteria, capo tecnico, Acquisti, ingegnere tutte, gli altri le
proprie; si scrive solo con segna_da_modulo_emergenza, js/191); vedi "Dopo sql/377".
Dopo sql/381 (F24.7, DA ESEGUIRE): casistica (i 233 casi approvati dal titolare per ruolo e scheda, con
cosa fare, chi viene avvisato, entro quando, disponibile da e comportamento provvisorio, versione; lettura titolare e
informatico tutte, gli altri ruoli le righe attive del proprio ruolo; si scrive solo con salva_caso_casistica e
casistica_da_caso_non_previsto, js/194) e casi_non_previsti (l'ultima voce di «🙋 Ho un problema», legata a una domanda di
sql/70; lettura titolare, chi l'ha scritto e il responsabile del ruolo; nasce solo con segnala_caso_non_previsto); vedi
"Dopo sql/381".
Dopo sql/31 (F6.2, eseguito il 27/10, non richiede 28-30):
commesse_richieste_integrazione (sola lettura; si scrive solo con le RPC
apri_richiesta_integrazione, evadi_richiesta_integrazione e
cambia_stato_richiesta_integrazione, js/28)

Usate dal frontend — team e subappalti (F7.1, sql/32 eseguito il 27/10, richiede
solo sql/07): subappaltatori (lettura titolare, segreteria, capo_tecnico;
inserimento e modifica diretti di titolare e segreteria, niente
cancellazione: attivo=false), documenti_team_subappalti (sola lettura; si
scrive solo con le RPC registra_, correggi_ ed
elimina_documento_team_subappalti, js/30); colonna nuova
impostazioni.giorni_preavviso_documenti (default 30).
Dopo sql/33 (F7.2, eseguito il 28/10, richiede 26, 28 e 32): colonne nuove
commesse.data_inizio, data_fine_prevista, date_fissate_da,
date_fissate_il (sola lettura; le scrive imposta_date_commessa);
commesse_faldone, commesse_faldone_persone, commesse_faldone_voci (sola
lettura per titolare, segreteria, capo_tecnico; si scrivono solo con le
RPC del faldone, js/31).
Dopo sql/35 (F8.2, eseguito il 28/10, richiede 07, 26 e 32): mezzi_attrezzature
(lettura, inserimento e modifica diretti di titolare, segreteria,
capo_tecnico; niente cancellazione: attivo=false),
commesse_squadra_giorni, commesse_squadra_persone,
commesse_squadra_mezzi (sola lettura per titolare, segreteria,
capo_tecnico; si scrivono solo con le RPC della squadra, js/33).
Dopo sql/36 (F8.3, eseguito il 28/10, richiede 07 e 26): commesse_fasi
(sola lettura per chi legge la commessa; si scrive solo con le RPC del
cronoprogramma, js/34).
Dopo sql/37 (F8.4, eseguito il 28/10, richiede 07, 26 e 32): commesse_lavorazioni
(lettura per chi legge la commessa), commesse_giornale (lettura titolare,
segreteria, capo_tecnico), commesse_giornale_ore (lettura SOLO titolare e
capo_tecnico: ore per persona); si scrivono solo con le RPC del giornale,
js/35.
Dopo sql/38 (F8.5, eseguito il 28/10, richiede 07, 22 e 26): commesse_lavori_extra
(sola lettura per chi legge la commessa; si scrive solo con
registra_lavoro_extra e annulla_lavoro_extra e dal trigger sui
preventivi, js/36).
Dopo sql/39 (F9.2, eseguito il 28/10, richiede 25, 26, 28 e 29): colonne nuove
commesse.fattura_finale_* (numero, data, importo, calcolato, con_extra,
dettaglio, nota, registrata_da, registrata_da_nome, registrata_il) e
chiusura_forzata, chiusura_motivo_forzatura, chiusura_problemi (sola
lettura per chi legge la commessa; le scrivono solo le RPC di js/38).
Dopo sql/40 (F10.1, eseguito il 29/10, richiede solo 07): colonne nuove
clienti_periodicita.presidi_contratto (jsonb), preventivo_id,
contratto_stato (lo cambia solo registra_rinnovo_contratto) ed
evacuatore_fumi (se manca); tabella clienti_periodicita_rinnovi (sola
lettura, la scrive solo registra_rinnovo_contratto, js/39).
Dopo sql/41 (F10.2, eseguito il 29/10, richiede solo 07; legge sql/40 se c'è):
colonne nuove impianti.annata (anno di fabbricazione) e
ordini_lavoro.audit_presidi, audit_presidi_da, audit_presidi_il,
audit_presidi_nota (le cambia solo il database o
imposta_audit_presidi_intervento); tabella audit_presidi (sola lettura,
la scrivono solo le RPC dell'audit, js/40).
Dopo sql/43 (F10.3, ESEGUITO il 30/10, richiede solo 07; non richiede 40 né 41):
colonne nuove ordini_lavoro.appuntamento_richiesto, appuntamento_giorno,
_ora, _contatto, _contattato_il, _nota, _fissato_da, _fissato_da_nome,
_fissato_il, _motivo, _motivo_il (le cambiano solo il database e le RPC
dell'appuntamento) e appuntamento_fissato (calcolata dal database);
tabella ordini_lavoro_appuntamenti (storico, sola lettura per titolare,
capo_tecnico, segreteria; la scrivono solo funzioni e trigger di sql/43,
js/41); policy RESTRITTIVE ordini_lavoro_tecnico_appuntamento e
_modifica (il tecnico non vede gli interventi senza appuntamento fissato).
Dopo sql/42 (decisioni del 29/10, eseguito il 29/10, richiede 07, 22, 26, 30,
33 e 36, tutti in produzione; NON 40 né 41): colonne nuove
ordini_fornitori.arrivo_annullato_il, _da, _da_nome, _motivo, _data
(ultimo ritorno da arrivato a confermato; le scrive solo
cambia_stato_ordine_fornitore) e commesse_fasi.ore_previste (le scrive
solo salva_fase_commessa_ore, js/34).

Usate dal frontend — regole e soglie (F14.2, sql/62 ESEGUITO il 04/11, backup pre256, richiede 07,
20, 32, 58): regole (53 regole con valore predefinito; lettura per tutti
gli utenti attivi, scrittura solo con la RPC salva_regola del titolare;
4 righe "di catalogo" leggono le colonne di impostazioni che restano dove
sono: soglia_lavoro_grande, giorni_preavviso_rinnovo,
giorni_preavviso_documenti, tariffa_oraria_standard), regole_storico
(registro delle modifiche, sola lettura del titolare; lo scrivono
salva_regola e il trigger trg_impostazioni_registro_regole, che registra
anche i cambi fatti da "Soglie e tariffe"). La soglia 3.000 € del
rappresentante NON è una regola (D14).

Usate dal frontend — festività e controllo orario (F14.3, sql/63 ESEGUITO il 05/11, backup pre63, pg_cron attivo,
richiede 07 e 58, non 62): festivita (giorni non lavorativi oltre a sabato e
domenica: 24 date 2026-2027 con San Ranieri 17/6, tipo nazionale/patrono/
chiusura; lettura per tutti gli utenti attivi, scrittura solo con le RPC
del titolare), controllo_orario_esecuzioni (registro del controllo orario,
sola lettura del titolare, 90 giorni). Non usata dal sito:
controllo_orario_chiave (impronta della chiave dedicata di n8n, nessun
permesso).

Usate dal frontend — motore unico delle scadenze (F14.4, sql/64 ESEGUITO il 05/11, backup pre64,
richiede 07, 58, 62, 63, tutti in produzione): regole_scadenze (20 righe:
evento, oggetto, tempo da una regola di sql/62 o scritto nella riga,
destinatario per ruolo, risalita a chi e dopo quanto dalla scadenza o
dall'inizio, urgente, attiva, fonte; lettura per tutti gli utenti attivi,
scrittura solo con salva_regola_scadenza del titolare),
regole_scadenze_storico (registro, sola lettura del titolare), scadenze
(aperte e chiuse, mai cancellate; lettura del titolare e del destinatario;
le scrivono solo le funzioni di sql/64).
Dopo sql/65 (F14.5, ESEGUITO il 05/11, backup pre65, richiede 64): avvisi (avvisi persistenti;
sola lettura: titolare tutti, gli altri i propri, quelli del proprio ruolo
e quelli risaliti a loro come responsabili; li scrive solo il database,
js/58-avvisi.js).
Dopo sql/66 (F14.6, ESEGUITO il 05/11, backup pre66, richiede 65; configurazione esterna da fare): push_subscriptions
(dispositivi iscritti alle notifiche; lettura dei propri e del titolare
SENZA endpoint e chiavi, permessi per colonna; si scrive solo con
registra_dispositivo_push / togli_dispositivo_push), avvisi_invii
(registro degli invii: lettura titolare e propri; lo scrivono database e
Edge Function), avvisi_invio_impostazioni (una riga, lettura titolare;
imposta_invio_avvisi). js/59-notifiche-push.js, sw.js.
Dopo sql/67 (F14.11, ESEGUITO il 05/11, backup pre67 e -REGISTRO-CANCELLAZIONI dall'editor, richiede 07 e 58; poi il file
-REGISTRO-CANCELLAZIONI dall'editor): registro_azioni (registro generico
delle azioni, NON usata dal sito per ora; sola lettura del titolare e
dell'informatico; la scrive solo il trigger registra_azione; nessuno la
modifica o la cancella, nemmeno service_role e il proprietario).
Dopo sql/68 (F14.12, ESEGUITO il 05/11, backup pre68, e -REGISTRO-CANCELLAZIONI dall'editor, richiede 07, 47, 64, 65; 67 facoltativo;
poi il file -REGISTRO-CANCELLAZIONI dall'editor, che richiede 67):
motore_oggetti, motore_stati, motore_transizioni (configurazione del
motore unico di stati e azioni: lettura per tutti i ruoli, si scrivono
solo da un file sql/NN), motore_azioni_storico (registro delle azioni del
motore: lettura del titolare e di chi legge l'oggetto, lo scrive solo
esegui_azione), motore_oggetti_prova (oggetto di prova a 3 stati: lettura
per tutti i ruoli, nasce con crea_oggetto_prova_motore, cambia stato solo
con esegui_azione). js/61-motore-azioni.js.
Dopo sql/70 (F14.15, ESEGUITO il 05/11 con il -REGISTRO-CANCELLAZIONI, backup pre70, richiede 07, 47, 62, 63, 64, 65, 67; poi
il file -REGISTRO-CANCELLAZIONI dall'editor): domande (domande tra colleghi
su progetto tecnico, preventivo, commessa o richiesta al fornitore: da, a
persona o ruolo, testo, allegati jsonb, scadenza, risposta, chiusa;
lettura titolare tutte, gli altri quelle fatte da loro, a loro o al loro
ruolo; nasce SOLO con fai_domanda: chi chiede deve leggere il record
(RLS), l'insert diretto lo rifiuta il trigger, il resto lo scrive il
database; risposta, chiusura e allegati solo con le RPC, js/62). Bucket NUOVO domande-allegati (privato,
20 MB, <id domanda>/<file>; lo apre chi legge la domanda, caricano chi
chiede e chi deve rispondere finché non è chiusa).
Dopo sql/72 (F14.19 "Annulla" e richiesta di correzione, ESEGUITO il 06/11 con il -REGISTRO-CANCELLAZIONI, backup pre72, richiede 07, 47,
62-65, 67, 68, 71; poi il file -REGISTRO-CANCELLAZIONI dall'editor):
annullabili (oggetti con "Annulla"/"Chiedi correzione": funzione_info,
funzione_annulla, funzione_passo, responsabile_ruolo; lettura per tutti i
ruoli, si scrive solo da un file sql/NN; gli oggetti del motore valgono
anche senza riga), annullamenti (registro degli annullamenti e delle
richieste di correzione aperta → applicata | corretta | rifiutata |
ritirata; lettura titolare tutti, gli altri i propri e le correzioni al
loro ruolo responsabile; lo scrivono solo le RPC di sql/72; cancellazione
bloccata dal trigger del -REGISTRO-CANCELLAZIONI). js/64.
Dopo sql/73 (F14.20 deleghe del titolare, ESEGUITO il 06/11 con il -REGISTRO-CANCELLAZIONI, backup pre73 (provato il 06/11 sul
backup pre72, con e senza sql/72), richiede 07, 28, 33, 39, 63, 65, 67, 71; poi il
file -REGISTRO-CANCELLAZIONI dall'editor): deleghe_titolare (tipo, delegato
con nome e ruolo copiati, tetto in €, valida dal/fino al, nota, revoca; una
non revocata per tipo; lettura titolare tutte, il delegato le proprie),
assenze_titolare (dal, al, nota, tolta; lettura titolare e delegato generale
valido oggi), deleghe_registro (usi delle deleghe: decisione assegnata,
passata, chiusa, tornata, sblocco usato, oltre il tetto; lettura titolare
tutto, il delegato le proprie righe; cancellazione bloccata dal
-REGISTRO-CANCELLAZIONI); nessuna scrittura diretta, solo RPC; colonne nuove
avvisi.decisione_importo e avvisi.delega_id (le scrive solo il database).
js/65.
Dopo sql/74 (F14.21 riassegnazione delle pratiche, ESEGUITO il 06/11 con il -REGISTRO-CANCELLAZIONI, backup pre74 (provato il
06/11 sul backup pre73 + sql/73), richiede 07, 47, 67, 71; poi il file
-REGISTRO-CANCELLAZIONI dall'editor): riassegnazioni_pratiche (da chi, a
chi con nomi e ruoli copiati, tipi, motivo, conteggi, totale, rimaste, chi
e quando) e riassegnazioni_pratiche_righe (una riga per pratica spostata:
tipo, tabella, id, colonna, descrizione); sola lettura del titolare, le
scrive solo riassegna_pratiche, cancellazione bloccata dal
-REGISTRO-CANCELLAZIONI. js/10 (nessun file js nuovo).
Dopo sql/75 (F15.1 catalogo lavorazioni, ESEGUITO il 06/11 con il -REGISTRO-CANCELLAZIONI, backup pre75 (provato il 06/11 sul
backup pre74 + sql/74), richiede 07, 67, 71; poi il file
-REGISTRO-CANCELLAZIONI dall'editor): lavorazioni (codice = famiglia delle
schede, nome, famiglia, documento finale, descrizione, attiva, versione),
lavorazioni_campi (codice, etichetta, tipo numero/menu/si_no/testo/foto,
unità, valori ammessi, min/max plausibili, livello base/ingegnere,
normativo, obbligatorio, per posizione, uso a valle obbligatorio, ordine,
attivo), lavorazioni_documenti (foto, documenti, video obbligatori e
quanti), lavorazioni_checklist (punti di posa, foto di posa): lettura per
tutti gli utenti attivi, inserimento e modifica DIRETTI dal sito solo
titolare (informatico) e ingegnere, nessuna cancellazione (Togli = attivo
false), "attiva" la cambia solo il titolare (trigger); lavorazioni_registro
(chi, quando, prima/dopo; lettura titolare e ingegnere, lo scrive solo il
database, non si modifica né si cancella). js/55-catalogo-lavorazioni.js.
(lavorazioni: dopo sql/315, F16.14, DA ESEGUIRE, anche testo_standard_richiesta: vedi "Dopo sql/315".)
Dopo sql/76 (F15.2 tabella posizioni, ESEGUITO il 06/11 con il -REGISTRO-CANCELLAZIONI, backup pre76 (preparato e provato il
06/11 sul backup pre75 + sql/75), richiede 07, 48, 67, 71; poi il file
-REGISTRO-CANCELLAZIONI dall'editor): progetti_tecnici_posizioni (posizioni
P-xx dentro una scheda di rilievo: id fisso, progetto copiato dalla scheda,
scheda_id, numero e codice P-xx dati dal database per PROGETTO e mai
riusati, ubicazione, quantita, dati jsonb, foto jsonb = allegati del
progetto, duplicata_da, tolta con chi/quando, chi/quando; progetto, scheda,
numero e origine fissi). Lettura titolare e ingegnere tutte, rappresentante
e commerciale come la scheda (sottoquery sotto le RLS delle schede);
inserimento e modifica DIRETTI titolare, ingegnere e rappresentante sui
suoi progetti in bozza o da integrare; nessuna cancellazione (Togli =
tolta true); con il -REGISTRO-CANCELLAZIONI le posizioni seguono a cascata
la scheda (elimina_scheda_rilievo) e il progetto. js/66-posizioni.js.
Dopo sql/77 (F15.3 motore delle schede, 1a, ESEGUITO il 09/11 insieme al 78, backup pre77, richiede 07, 48,
71, 75; preparato e provato il 06/11 sul backup pre76 + sql/76): nessuna
tabella nuova. progetti_tecnici_schede: due policy NUOVE
progetti_tecnici_schede_inserimento_rappresentante e _modifica_rappresentante
(il rappresentante inserisce e modifica le schede dei SUOI progetti in bozza
o da integrare; le policy di prima non cambiano; nessuna cancellazione).
lavorazioni_campi: 9 campi della porte REI (stessi codici della scheda di
js/18) e obbligatori i 6 dati del prezzo (D2). js/56-motore-schede.js.
Dopo sql/78 (F15.4 motore delle schede, 1b, ESEGUITO il 09/11 subito dopo il 77, backup pre77,
richiede 07, 71, 75, 76, 77; provato il 09/11 sul backup pre76 + 76 + 77):
nessuna tabella nuova. lavorazioni_campi: colonna NUOVA serve_al_prezzo
(D2: solo questi obbligatori; vincolo lavorazioni_campi_prezzo_check
obbligatorio = serve_al_prezzo, trigger trg_lavorazioni_campi_prezzo li tiene
uguali). Trigger NUOVI trg_progetti_tecnici_schede_motore e
trg_progetti_tecnici_posizioni_motore (solo per il ruolo rappresentante, anche
"Entra come"): campi di livello ingegnere, copia del commerciale,
progetto/tipo/numero fissi, plausibilità.
Dopo sql/79 (F15.5 motore delle schede, parte 2: fonti, ESEGUITO il 09/11 (backup pre79, dal server MCP), richiede
07, 71, 75, 77, 78; provato il 09/11 sul backup pre77 + 77 + 78): nessuna
tabella nuova. progetti_tecnici: colonna NUOVA fonte_rilievo (vuota,
sopralluogo_toli, documenti_cliente, misure_dichiarate; vincolo
progetti_tecnici_fonte_rilievo_check; la scrivono rappresentante, ingegnere,
titolare) e trigger NUOVO trg_progetti_tecnici_fonti (chi scrive la fonte;
blocco dell'invio da bozza/da integrare). progetti_tecnici_schede: trigger
NUOVO trg_progetti_tecnici_schede_fonti (voci di dati.fonti_normative).
Registro delle azioni: quello di sql/67, già sulle due tabelle.
Dopo sql/80 (F15.6 migrazione schede: porte REI, estintori, rilevazione
incendi, ESEGUITO il 09/11 (backup pre80, dal server MCP), richiede 07, 71, 75, 77, 78; provato il 09/11 sul
backup pre79 + 79 + 80): nessuna tabella nuova, nessuna policy nuova.
lavorazioni_campi (dati): 8 campi nuovi degli estintori e 31 della
rilevazione incendi con codice = chiave di progetti_tecnici_schede.dati
(porte REI già completa con 75 + 77); ordine dei menu di sql/75 come la
scheda di js/18; obbligatori (serve_al_prezzo) estintori 4, rilevazione 4.
RPC NUOVA schede_migrate_motore() (elenco delle lavorazioni migrate; F15.7
la ridefinisce).
Dopo sql/81 (F15.7 migrazione schede: compartimentazione con le pareti in
cartongesso, vernice intumescente, coppelle, impianti di spegnimento, ESEGUITO
il 09/11 dall'editor SQL dopo la pubblicazione del sito (backup pre81), richiede 07, 71, 75,
77, 78, 80; provato il 09/11 sul backup pre80 + 80 + 81): nessuna tabella
nuova, nessuna policy nuova. lavorazioni_campi: vincolo
lavorazioni_campi_tipo_check rifatto con il tipo NUOVO 'elenco' (righe
ripetibili), ammesso SOLO per il codice pareti_cartongesso (che è sempre
elenco, mai per posizione); dati: 49 campi nuovi (compartimentazione 11,
vernice 13, coppelle 10, spegnimento 15) con codice = chiave di dati,
obbligatori 3/3/4/4. schede_migrate_motore() RIDEFINITA: le 7 lavorazioni.
Dopo sql/82 (F15.8 blocco comune e controlli di invio, ESEGUITO il 09/11 (backup pre82, dal server MCP, controllo in regola): backup,
anteprima, file (senza parole di cancellazione, server MCP), controllo; nessun
-REGISTRO-CANCELLAZIONI; richiede 07, 26, 34, 71, 75-79, tutti in produzione):
nessuna tabella nuova, nessuna policy nuova. lavorazioni (dati): 'comune'
ACCESA con 7 campi facoltativi (chi_decide, motivo_lavoro menu, motivo_documento,
entro_il data AAAA-MM-GG, entro_motivo menu, accessi, orari); la scheda comune
è una riga di progetti_tecnici_schede famiglia 'comune' numero 1. Trigger NUOVI
trg_progetti_tecnici_invio_completo (progetti_tecnici) e
trg_commesse_rilievo_comune (commesse, BEFORE INSERT).
Dopo sql/82-foto-video (F15.9 foto e video, ESEGUITO il 10/11 con il -VINCOLO dall'editor (backup pre82fv, controllo in regola): prima si PUBBLICA il
sito, poi backup, anteprima, 82-foto-video.sql (senza parole di
cancellazione, server MCP), controllo, 82-foto-video-VINCOLO.sql dall'EDITOR
(drop e add del vincolo del tipo), di nuovo il controllo; richiede 07, 71,
75-79; stesso numero 82 di F15.8, dato due volte dal piano: si cita per nome
intero): nessuna tabella nuova. progetti_tecnici_allegati: colonna NUOVA
impronta (SHA-256 del file originale, 64 esadecimali, indice UNICO
progetti_tecnici_allegati_impronta_unica per progetto, obbligatoria sui file
nuovi del sito, fissa; i file di prima senza) e, con il -VINCOLO,
progetti_tecnici_allegati_mime_type_check con video/mp4 e video/quicktime.
Bucket progetti-tecnici: 50 MB (prima 10) e i due tipi video.
lavorazioni_documenti (dati): 7 righe "Foto d'insieme del luogo dei lavori" (2
foto) e 5 "Video del luogo dei lavori (720p, massimo 2 minuti)" (porte REI,
compartimentazione, vernice, rilevazione, spegnimento). Nella scheda
dati.foto_video.<id riga del catalogo> = { allegati, mancanza }. Trigger NUOVI
trg_progetti_tecnici_allegati_impronta, trg_progetti_tecnici_schede_foto_video,
trg_progetti_tecnici_posizioni_foto, trg_progetti_tecnici_invio_foto_video.
Dopo sql/83 (F15.13 smistamento automatico per famiglia, ESEGUITO l'11/11 con il -REGISTRO-CANCELLAZIONI (backup pre83, controllo in regola): backup,
anteprima, 83-smistamento-automatico-famiglia.sql (server MCP), poi
-REGISTRO-CANCELLAZIONI dall'editor, poi il controllo; richiede 07, 21, 48,
62, 65, 67, 71, 75, 76, 78, 79, 82-blocco, tutti in produzione; conviene
PUBBLICARE IL SITO PRIMA): regole_smistamento (regole: tipo importo_progetto,
fuori_catalogo, famiglia, campo con condizioni jsonb, numero_posizioni;
attiva, ordine; lettura per tutti gli utenti attivi, scrive solo
salva_regola_smistamento del titolare, nessuna cancellazione),
regole_smistamento_storico (registro creata/modificata/disattivata/
riattivata con prima e dopo; sola lettura del titolare, immutabile).
progetti_tecnici_schede: colonne NUOVE stato_smistamento ('acquisti',
'ingegnere', 'verificata'; vuota = mai smistata o blocco comune),
smistamento_motivo, smistamento_il (le scrive solo il database); policy
RESTRITTIVA progetti_tecnici_schede_smistamento_acquisti (Acquisti non legge
né cambia le schede gialle) e permissive progetti_tecnici_schede_lettura_
smistamento e progetti_tecnici_allegati_lettura_smistamento (Acquisti legge
schede verdi, blocco comune e file del progetto ancora in verifica tecnica).
progetti_tecnici.stato: valori invariati. Matrice: 20 righe nuove.
Dopo sql/84 (F15.14 migrazione dei progetti e preventivi aperti, T2, ESEGUITO
l'11/11 dal server MCP (backup pre84, controllo in regola: 1 scheda all'ingegnere, 15 verificate, Da preventivare 3 invariato); era: backup, anteprima in fondo al file con l'elenco a Toli, "CONFERMATO
DA TOLI: sql/84", file (un solo blocco, senza parole di cancellazione, server
MCP), controllo in fondo; richiede 83): nessuna tabella, colonna, funzione o
policy nuova (matrice invariata). Solo dati: progetti_tecnici_schede.
stato_smistamento (con motivo "Inviato prima dello smistamento automatico: ..."
e smistamento_il = aggiornato_il del progetto) sulle schede dei progetti mai
smistati in in_verifica_tecnica (ingegnere), pronto_per_preventivo o passati
dall'ingegnere secondo progetti_tecnici_storico (verificata), altrimenti
inviato_a_commerciale/in_preventivazione (acquisti). progetti_tecnici.stato e
preventivi NON cambiano.
Dopo sql/258 (sconto del rappresentante sul preventivo, decisioni di Erika
del 10/11, fuori piano; ESEGUITO l'11/11 dal server MCP + -REGISTRO-CANCELLAZIONI dall'editor (backup pre258, controllo in regola): pubblicare il sito, backup, anteprima,
258-sconto-rappresentante.sql (senza parole di cancellazione, server MCP),
258-...-REGISTRO-CANCELLAZIONI.sql dall'EDITOR, controllo in fondo al file;
richiede 07, 10, 22, 25, 44, 67, 71; si ferma se annulla_leggi_riga o
motore_leggi_riga sono eseguibili da authenticated/anon, come nel container
di prova: in produzione no): preventivi_sconti (storico degli sconti con
la MOTIVAZIONE: lettura SOLO titolare/informatico e il rappresentante che
l'ha scritta, da_id = utente_effettivo(); Acquisti, segreteria e gli altri
no, nemmeno da console; la scrive solo applica_sconto_preventivo, non si
modifica; con il -REGISTRO-CANCELLAZIONI segue a cascata il preventivo).
preventivi: sconto_perc (c'era, mai usata: ora lo sconto applicato, vincolo
0 <= x < 100) e colonne NUOVE totale_prima_sconto, sconto_da,
sconto_da_nome, sconto_il (lette da chi legge il preventivo; le scrive solo
la RPC, il trigger trg_preventivi_00_sconto rifiuta le scritture dirette).
Dopo sql/87 (F15.17 controllo dei progetti doppi, ESEGUITO l'11/11 dal server MCP insieme a sql/262 (backup pre87, controllo in regola): backup,
anteprima in fondo, 87-controllo-duplicati.sql (senza parole di
cancellazione, server MCP), controllo; richiede 07, 65, 71): nessuna tabella
nuova, nessuna colonna, nessuna policy, matrice invariata. Il motivo di "Crea
comunque" va in progetti_tecnici_storico (tipo_evento 'doppione_confermato',
lo scrive solo la RPC registra_doppione_progetto); avvisi: tipo nuovo
'progetto_doppione' (al titolare).
Dopo sql/226 (F15.22 agenti esterni e venditore interno, decisione E2, approvata
da Erika il 12/11 come SOLA ETICHETTA; ESEGUITO il 12/11 (backup pre88-265, controllo in regola) con "CONFERMATO DA TOLI:
sql/226"): nessuna tabella nuova (matrice invariata). utenti: colonne NUOVE
esterno (boolean not null default false: Agente esterno / Venditore interno) e
partita_iva_venditore (facoltativa, 11 cifre, vincolo
utenti_partita_iva_venditore_check); le scrive SOLO il titolare (trigger
trg_utenti_esterno), lette da tutti come le altre colonne di utenti.
Dopo sql/89 (F15.19 coda dell'ingegnere, VERSIONE RIDOTTA decisa da Erika il
12/11; ESEGUITO il 12/11 (backup pre88-265, controllo in regola) con "CONFERMATO DA TOLI: sql/89"): nessuna tabella nuova,
matrice invariata. progetti_tecnici: colonna NUOVA urgente (boolean, default
false; la cambia SOLO il titolare, trigger trg_progetti_tecnici_urgente).
Dopo sql/263 (campi vernice e porte REI, richiesta di Erika del 12/11; ESEGUITO il 12/11 (backup pre88-265, controllo in regola)
): nessuna tabella, colonna o policy nuova, matrice invariata.
lavorazioni_campi (dati): 6 menu nuovi facoltativi, voci in fondo a elemento e
stato_supporto, etichetta di profilo, superficie non più "serve al prezzo"
(regola "basta uno" in controlli_invio_progetto, vedi "Dopo sql/263").
Dopo sql/91 (F15.21 proposte di nuovi campi, approvata da Erika il 12/11; ESEGUITO il 12/11 (backup pre88-265, controllo in regola)
con "CONFERMATO DA TOLI: sql/91", poi il -REGISTRO-CANCELLAZIONI
dall'editor; richiede 07, 67, 71, 75): lavorazioni_proposte_campi (proposte
dell'ingegnere: lavorazione, etichetta, tipo numero/menu/si_no/testo, unità,
valori del menu, uso a valle, nota, stato in_attesa/approvata/rifiutata, chi
propone e chi decide con nomi copiati, motivo del rifiuto, campo nato e suo
codice; lettura SOLO titolare (informatico) e ingegnere, nessuna scrittura
diretta: solo le RPC di sql/91; cancellazione bloccata dal
-REGISTRO-CANCELLAZIONI). Matrice: 10 righe nuove.
Dopo sql/264 (oggetto e nota del preventivo, richiesta di Erika del 12/11; ESEGUITO il 12/11 (backup pre88-265, controllo in regola)
): nessuna tabella nuova, matrice invariata. preventivi: colonne NUOVE
oggetto (una riga, max 200, vincolo preventivi_oggetto_check) e
nota_introduttiva (max 2000, preventivi_nota_introduttiva_check), facoltative;
le scrive chi oggi scrive il preventivo, dopo l'esito solo il titolare
(trigger trg_preventivi_oggetto_nota); colonne NUOVE computo_path
('<id>/computo/<file>' .xlsx/.xls/.csv/.pdf dello stesso preventivo, vincolo
preventivi_computo_path_check) e computo_nome (max 255,
preventivi_computo_nome_check), facoltative: le scrivono solo titolare e
Acquisti autore, dopo l'esito solo il titolare (stesso trigger). Bucket
preventivi-documenti: cartella NUOVA <id>/computo/ con 4 regole dei file
(lettura, caricamento, eliminazione e la restrittiva _dopo_esito); vedi
"Dopo sql/264".
Dopo sql/265 ("Quantità x UM" delle voci, richiesta di Erika del 12/11; ESEGUITO il 12/11 (backup pre88-265, controllo in regola)
): nessuna tabella nuova, matrice invariata. preventivi_voci: colonna
NUOVA quantita_um (testo libero facoltativo, max 50, una riga, vincolo
preventivi_voci_quantita_um_check; nessun calcolo); la scrive chi oggi scrive
le voci, dopo l'esito solo il titolare (trigger trg_preventivi_voci_quantita_um);
vedi "Dopo sql/265".
Dopo sql/93 (F16.2 catalogo stabile, approvata da Erika il 13/11; DA ESEGUIRE
con "CONFERMATO DA TOLI: sql/93", dall'EDITOR: contiene "before delete"):
nessuna tabella nuova, matrice invariata. prodotti_catalogo: vincolo unico su
codice (c'era già: prodotti_catalogo_codice_key), indice UNICO NUOVO
prodotti_catalogo_codice_normalizzato_unico (upper(btrim(codice))), vincolo
NUOVO prodotti_catalogo_codice_check (codice non vuoto), trigger NUOVO
trg_prodotti_catalogo_niente_cancellazione (un prodotto usato in
ddt_righe.prodotto_id non si cancella dal sito) e trg_registro_azioni; vedi
"Dopo sql/93".
Dopo sql/98 (F16.7 motore unico dei PDF da modello; ESEGUITO il 13/11
(backup pre98, controllo in regola): file principale dal server MCP, poi il
-REGISTRO-CANCELLAZIONI dall'editor): modelli_pdf (modelli dei PDF NUOVI:
codice fisso, nome, descrizione, titolo, blocchi di testo fissi
[{"chiave","etichetta","testo"}], revisione data dal database, attivo, chi e
quando; lettura per tutti gli utenti attivi, nessuna scrittura diretta: solo
salva_testi_modello_pdf del titolare; i modelli nascono da un file sql/NN;
cancellazione bloccata dal -REGISTRO-CANCELLAZIONI); vedi "Dopo sql/98".

Usate dal frontend — richieste di acquisto (sql/268, richiesta di Erika del
13/11; ESEGUITO il 13/11 con il -REGISTRO-CANCELLAZIONI, backup pre100):
richieste_acquisto
(richiesta di materiale del capo tecnico ad Acquisti: anno, numero, codice
RA-AAAA-NNN, oggetto, note, righe jsonb [{descrizione, quantita, unita,
note}] SENZA prezzi né fornitore, stato inviata_acquisti → presa_in_carico →
inviata_fornitore → arrivata | annullata, chi e quando di ogni passo;
lettura titolare, commerciale, capo_tecnico, segreteria; nessuna scrittura
diretta, solo le RPC di sql/268); vedi "Dopo sql/268".

Usate dal frontend — mezzi (sql/129, F17.13, ESEGUITO il 16/11 con il -REGISTRO-CANCELLAZIONI): mezzi_multe
(multe dei mezzi aziendali: mezzo, data, ora, luogo, verbale, importo,
notifica, scadenza per comunicare il conducente = notifica o data + 60 giorni
dal database, conducente con nome copiato, conducente proposto, comunicato il,
pagata il, importo pagato, addebito azienda/conducente SOLO del titolare con
chi e quando, nota, annullata con motivo; lettura, inserimento e modifica
DIRETTI di titolare, segreteria, capo_tecnico, nessuna cancellazione);
colonne nuove mezzi_attrezzature.fermo_dal e fermo_causa; vedi "Dopo sql/129".

Usate dal frontend — resi (sql/147, F18.21, ESEGUITO il 16/11 con il -REGISTRO-CANCELLAZIONI): ordini_fornitori_resi
(reso di materiale sbagliato, danneggiato o mancante di un ordine arrivato:
problema, descrizione, voci jsonb, foto jsonb della cartella "ordini" della
commessa, stato segnalato → reso_inviato → chiuso con esito, riordino
collegato, causale SOLO del titolare con chi e quando; lettura per chi legge
l'ordine, nessuna scrittura diretta: solo le RPC di sql/147); vedi "Dopo sql/147".

Usate dal frontend — fatturazione:
fatture (lista, js/06-fatture-workflow.js `loadFatture`; il modulo Fatture
è in costruzione, vedi sotto). Dopo sql/45 (F11.1, eseguito il 30/10):
fatture_righe (lettura; bozze scritte solo con le RPC salva_bozza_fattura
ed elimina_bozza_fattura, js/43-fatture-bozze.js). Dopo sql/46 (F11.2,
eseguito il 30/10): fatture_scadenze (lettura; le scrivono solo le RPC
di emissione e pagamento) e fatture_pagamenti (tabella nuova, sola
lettura; RPC registra_pagamento_fattura e annulla_pagamento_fattura,
js/44-fatture-emissione.js). Dopo sql/47 (F11.3, eseguito il 30/10):
riba_presentazioni, riba_righe (lettura per titolare, segreteria,
contabile; le scrivono solo le RPC delle distinte RIBA), solleciti
(lettura; anche il rappresentante per i suoi clienti; li scrivono solo
le RPC dei solleciti), js/45-fatture-riba-solleciti.js; colonne nuove
clienti.banca_appoggio/abi_appoggio/cab_appoggio e
impostazioni.banca_azienda/iban_azienda (scritte dal sito). Dopo sql/308 (CA.9,
ESEGUITO il 03/12): fatture_parametri_fiscali (sola lettura: valori, diciture e
norme fiscali con la fonte, js/132), colonne fiscali nuove di fatture,
fatture_righe e clienti (vedi «Dopo sql/308» più sotto).

Presenti nel DB ma NON usate dal frontend (19, al 22/10/2026; con sql/45
fatture_righe passa tra le usate, con sql/46 fatture_scadenze, con sql/47
riba_presentazioni, riba_righe e solleciti):
ads_crm_nuovi_contatti, ads_crm_qualificazioni, calendario_slot, contratti,
fatture_righe, fatture_scadenze, indirizzi_cliente, listini, notifiche,
periodicita_presidi, portale_clienti, preventivi_righe,
preventivi_schede_tecniche, riba_presentazioni, riba_righe, ruoli,
solleciti, verbali, verifiche_presidi.
Nota: le tabelle del modulo Fatture (fatture_righe, fatture_scadenze,
riba_presentazioni, riba_righe, solleciti) esistono già in produzione
(0 righe): prima di eseguire la Fase 1 del modulo, confrontare lo schema
reale in `sql/schema/` con l'SQL preparato. Non cancellare le tabelle non
usate senza conferma di Toli. Confronto FATTO in F11.1 (29/10): la Fase 1
era già stata eseguita a maggio (tabelle, 6 trigger, policy di sql/10),
ma senza vincoli sugli stati; nel repository non c'era un "SQL pronto"
da rieseguire. sql/45 aggiunge con ALTER solo quello che manca.

Bucket Storage usati dal frontend: documenti-clienti, foto-interventi,
preventivi-documenti, progetti-tecnici, ticket-allegati,
certificati-preventivi; dopo sql/29 (F5.3) commesse-documenti; dopo
sql/32 (F7.1) documenti-team-subappalti; dopo sql/47 (F11.3) fatture-pdf
(copie PDF delle fatture emesse: <id fattura>/<file>.pdf; legge chi
legge la fattura, caricano titolare, segreteria, contabile; niente
sovrascrittura né cancellazione dal sito). Con sql/42 il capo tecnico apre
in preventivi-documenti SOLO l'allegato di accettazione dei preventivi
delle commesse (regola commesse_preventivo_firmato_lettura).

RPC chiamate dal frontend (`db.rpc`): marca_ritardi_pendenti,
confirm_user_email, impegni_tecnici_dashboard,
marca_preventivo_letto_rappresentante, marca_preventivo_letto_titolare,
salva_esito_verifica, salva_bozza_verifica, elimina_scheda_storico,
nuovo_intervento_manichetta, salva_riporto_presidio.
Dopo sql/18 (F2.3, da eseguire): marca_certificato_letto_ingegnere.
Dopo sql/26 (F5.1, eseguito il 27/10): imposta_sede_commessa.
Dopo sql/28 (F5.2, eseguito il 27/10): cambia_stato_commessa.
Dopo sql/29 (F5.3, eseguito il 27/10): registra_documento_commessa,
elimina_documento_commessa.
Dopo sql/30 (F6.1, eseguito il 27/10): offerte_ordinabili_commessa,
crea_ordine_fornitore, cambia_stato_ordine_fornitore.
Dopo sql/31 (F6.2, eseguito il 27/10): apri_richiesta_integrazione,
evadi_richiesta_integrazione, cambia_stato_richiesta_integrazione.
Dopo sql/32 (F7.1, eseguito il 27/10): registra_documento_team_subappalti,
correggi_documento_team_subappalti, elimina_documento_team_subappalti.
Dopo sql/33 (F7.2, eseguito il 28/10): imposta_date_commessa,
controllo_faldone_commessa, aggiungi_persona_faldone,
togli_persona_faldone, imposta_documenti_richiesti_faldone,
aggiungi_voce_faldone, imposta_stato_voce_faldone, togli_voce_faldone,
consegna_faldone_commessa.
Dopo sql/25 (F4.3, da eseguire): registra_fattura_anticipo,
registra_accredito_anticipo, rifiuta_per_anticipo_non_versato.
Dopo sql/22 (F4.1, da eseguire): accetta_preventivo, rifiuta_preventivo.
Dopo sql/34 (F8.1, eseguito il 28/10): scheda_cantiere_commessa,
imposta_dati_cantiere_commessa.
Dopo sql/35 (F8.2, eseguito il 28/10): salva_squadra_cantiere,
togli_giorno_squadra, impegni_squadra_periodo, miei_giorni_cantiere.
Dopo sql/36 (F8.3, eseguito il 28/10): salva_fase_commessa,
aggiungi_fasi_commessa, sposta_fase_commessa, togli_fase_commessa.
Dopo sql/37 (F8.4, eseguito il 28/10): salva_lavorazioni_commessa,
salva_giornale_cantiere, togli_giornale_cantiere,
presenti_giornale_commessa, mie_ore_cantiere.
Dopo sql/38 (F8.5, eseguito il 28/10): registra_lavoro_extra,
annulla_lavoro_extra, voci_lavori_extra_commessa.
Dopo sql/39 (F9.2, eseguito il 28/10): controllo_chiusura_commessa,
registra_fattura_finale_commessa, chiudi_commessa.
Dopo sql/40 (F10.1, eseguito il 29/10): registra_rinnovo_contratto.
Dopo sql/41 (F10.2, eseguito il 29/10): registra_audit_presidi,
imposta_audit_presidi_intervento, audit_presidi_da_esaminare,
segna_audit_presidi_esaminato.
Dopo sql/43 (F10.3, eseguito il 30/10): fissa_appuntamento_intervento,
rimanda_appuntamento_segreteria, imposta_appuntamento_richiesto;
portale_ticket ridefinita (in più l'ora dell'appuntamento fissato;
rollback = versione di sql/13).
Dopo sql/44 (F10.4, ESEGUITO il 30/10, richiede 07 e 40): prezzi_contratto_cliente
(sola lettura: preventivo del contratto e prezzi di vendita delle voci).
Dopo sql/45 (F11.1, ESEGUITO il 30/10, richiede 07 e 26): salva_bozza_fattura,
elimina_bozza_fattura.
Dopo sql/46 (F11.2, ESEGUITO il 30/10, richiede 25, 26, 39):
emetti_fattura, emetti_fattura_anticipo, emetti_fattura_finale_commessa,
registra_pagamento_fattura, annulla_pagamento_fattura, emetti_nota_credito.
Dopo sql/49 (file CBI RiBa, ESEGUITO il 30/10, richiede 47): nessuna RPC
nuova; colonna impostazioni.codice_sia (letta da tutti, scritta dal
titolare), js/48-riba-cbi.js.
Dopo sql/47 (F11.3, ESEGUITO il 30/10): salva_presentazione_riba,
elimina_presentazione_riba, segna_presentazione_riba_inviata,
registra_esito_riba, annulla_esito_riba, registra_sollecito,
esito_sollecito, elimina_sollecito.
Dopo sql/372 (F23.1, ESEGUITO il 22/12/2026): solleciti_dovuti, cliente_bloccato,
solleciti_dovuti_attivo (js/184); vedi "Dopo sql/372".
Dopo sql/373 (F23.2, ESEGUITO il 23/12/2026): fatture_fornitori_pagabili, richiedi_acconto_ordine,
decidi_acconto_ordine, fatture_fornitori_pagabili_attivo (js/185); interna
fattura_fornitore_pagabilita (solo service_role); vedi "Dopo sql/373".
Dopo sql/374 (F23.5, ESEGUITO il 23/12/2026): consuntivo_commessa (SOLO titolare),
consuntivo_commessa_attivo (js/186); vedi "Dopo sql/374".
Dopo sql/375 (F23.3, ESEGUITO il 23/12/2026): fatture_fornitori_aumenti, decidi_aumento_fattura_fornitore,
riferimento_offerta_ordine_fornitore, categoria_aumento_fattura, aumenti_fatture_fornitori_attivo
(js/185, js/27); interna fattura_fornitore_aumenti (solo service_role); vedi "Dopo sql/375".
Dopo sql/376 (F24.1, DA ESEGUIRE): mia_email_avvisi, imposta_mia_email_avvisi, anteprima_email_avvisi,
email_avvisi_attiva (js/189); per n8n avvisi_da_notificare (anon + chiave dedicata); dall'editor
imposta_chiave_email_avvisi; interne email_avvisi_*; vedi "Dopo sql/376".
Dopo sql/377 (F24.3, DA ESEGUIRE): moduli_emergenza_attivo, pratiche_per_modulo_emergenza,
segna_da_modulo_emergenza (js/191); vedi "Dopo sql/377".
Dopo sql/378 (F24.4, DA ESEGUIRE): cerca(p_testo) (SECURITY INVOKER), ricerca_globale_attiva (js/192);
di supporto (SECURITY DEFINER, solo id) ricerca_candidati, ricerca_clienti_visibili,
ricerca_rappresentanti_gestiti; vedi "Dopo sql/378".
Dopo sql/379 (F24.5, DA ESEGUIRE): in_attesa_di_altri() (SECURITY DEFINER), in_attesa_di_altri_attivo
(js/46); vedi "Dopo sql/379".
Dopo sql/380 (F24.6, DA ESEGUIRE): pipeline_euro(), casi_gravi_aperti(), cruscotto_persone() (SECURITY
DEFINER, solo titolare), cruscotto_solo_titolare, cruscotto_titolare_attivo (js/193); vedi "Dopo sql/380".
Dopo sql/382 (F24.8, DA ESEGUIRE): scheda_sede_attiva, cambia_referente_sede, avvisa_cambio_cliente, registro_sede
(js/195); vedi "Dopo sql/382".
Dopo sql/383 (F24.10, DA ESEGUIRE): sopralluoghi_ingegnere_periodo(p_dal, p_al) (SECURITY DEFINER, titolare,
segreteria, capo tecnico), calendario_livelli_attivo (js/12); vedi "Dopo sql/383".
Dopo sql/384 (F25.1, DA ESEGUIRE dopo sql/104): rese_dai_giornali_attivo, rese_dai_giornali() (titolare e
ingegnere), proponi_resa_dai_giornali(resa, nota) (titolare e ingegnere), conferma_resa_dai_giornali(proposta) e
scarta_resa_dai_giornali(proposta, motivo) (solo titolare), interna rese_dai_giornali_calcolo (js/49); vedi "Dopo sql/384".
Dopo sql/385 (F25.2, DA ESEGUIRE): carico_ruoli_attivo, carico_ruoli(p_mese) (SECURITY DEFINER, solo titolare: carico,
capacità, saturazione, avvisi e punto di pareggio delle figure), salva_costo_figura(figura, costo, alternativa),
salva_capacita_persona(utente, figura, percentuale, nota) (solo titolare), interne carico_ruoli_calcolo e
carico_ruoli_ore_buono_sql (js/197); vedi "Dopo sql/385".
Dopo sql/381 (F24.7, DA ESEGUIRE): casistica_attiva, segnala_caso_non_previsto, casistica_da_caso_non_previsto,
salva_caso_casistica (js/194); interna casistica_scheda_da_pagina (nessun permesso); trg_domande_prima ridefinita (due
rami in più per i casi non previsti); vedi "Dopo sql/381".
Dopo sql/330 (CA.10, DA ESEGUIRE): fattura_xml_fatturapa, fatturapa_xml_attivo (js/187 di F23.6;
nel ramo cassa anche js/132a); vedi "F23.6 export delle fatture verso Aruba".
Dopo sql/42 (decisioni del 29/10, eseguito il 29/10): preventivo_firmato_commessa,
salva_fase_commessa_ore; cambia_stato_ordine_fornitore ridefinita (in
più: 'confermato' da 'arrivato', solo titolare, con motivo).
Dopo sql/48 (schede di rilievo multiple, ESEGUITO il 30/10, richiede 07 e 34;
prima si pubblica il sito): elimina_scheda_rilievo; scheda_cantiere_commessa
ridefinita (in più numero e nome della scheda; rollback = versione di sql/34).
Dopo sql/256 (a Google Ads solo i lead del sito, decisione della titolare
del 04/11, ESEGUITO il 04/11, backup pre256, richiede 61; chiesto come "sql/62", numero già
usato da F14.2): nessuna RPC del sito. ads_crm_export_v2: primo ramo
(ads_crm_nuovi_contatti, contatti dei rappresentanti) idoneo = false,
ramo lead_sito invariato; ads_crm_export_nuovi: "and false" (zero righe);
trigger ads_crm_registra_nuovo_contatto: procedura_consenso =
'nessuna_procedura_definita' (prima 'cartaceo_dichiarato_dal_titolare_v1',
procedura mai esistita). Righe esistenti non toccate. Provato sul backup
pre255: export nuovi 17 -> 2 (solo sito-), non sito 15 -> 0, qualificati
1 -> 0, export vecchio 13 -> 0; rollback identico.
Dopo sql/62 (F14.2 regole e soglie, ESEGUITO il 04/11, backup pre256, richiede 07, 20, 32, 58):
salva_regola (solo titolare/informatico: minimo, massimo, intero, vuoto;
registro), leggi_regola (valore per chiave, anche per trigger e RPC;
chiave sconosciuta = errore), regola_superata (la regola scatta? sopra o
sotto la soglia). Nel sito (js/01) la funzione unica leggiRegola('chiave')
(cache 5 minuti, caricata al login; leggiRegolaSubito dalla cache;
regolaSuperata gemella di regola_superata; REGOLE_PREDEFINITE = stessi
valori del file SQL: chi aggiunge una regola la mette nel suo sql/NN e lì).
Impostazioni > "📏 Regole: soglie e tempi" (js/10 mostraRegoleImpostazioni,
salvaRegoleImpostazioni, apriRegistroRegole, finestra m-registro-regole),
guida titolare info-tit-10. sogliaLavoroGrande (js/17) legge
leggiRegolaSubito('soglia_lavoro_grande') (smistamento T2). Prova:
sql/62-impostazioni-regole-soglie-PROVA.sql (solo database di prova, finisce
con rollback). Senza sql/62: predefiniti, riquadro in sola lettura "non
ancora attiva", nessun errore.
Dopo sql/63 (F14.3 festività, giorni lavorativi e controllo orario, ESEGUITO il 05/11 dall'editor (contiene delete), backup pre63, pg_cron attivo,
richiede 07 e 58; preparato e provato sul backup pre256 + sql/62 il 04/11):
salva_festivita, togli_festivita (solo titolare/informatico),
esegui_controllo_orario (dal sito solo il titolare, "▶️ Esegui ora");
giorno_lavorativo, giorni_lavorativi_tra(dal, al) (giorni lavorativi dopo
"dal" fino ad "al" compreso, negativo all'indietro), aggiungi_gg_lav(data,
n) (venerdì 4/12/2026 + 2 = mercoledì 9/12): STABLE e non immutable perché
leggono la tabella che il titolare cambia; per trigger e RPC dei moduli.
genera_avvisi_scadenza() = AGGANCIO (oggi restituisce 0), la ridefiniscono
F14.4 e F14.5. pg_cron (attivato dal file se disponibile: in produzione
oggi non c'è, su Supabase sì in tutti i piani) lancia ogni ora al minuto 0
esegui_controllo_orario('pg_cron') (lavoro toli_controllo_orario; esito in
controllo_orario_esecuzioni). Riserva se pg_cron non si attiva:
controllo_orario_n8n(chiave) per un workflow n8n orario con la chiave
pubblica (anon) + chiave dedicata (impronta sha256 impostata dall'editor
con imposta_chiave_controllo_orario; max una esecuzione ogni 10 minuti).
Nel sito (js/01) le gemelle giornoLavorativo, giorniLavorativiTra,
aggiungiGgLav (FESTIVITA_PREDEFINITE = stesse date del file SQL; tabella
letta al login con caricaFestivita, verificaFestivitaDisponibili;
confrontate con le funzioni SQL su 14.193 casi, nessuna differenza).
Impostazioni > "📅 Festività e giorni lavorativi" (js/56-festivita-giorni-
lavorativi.js: elenco per anno, aggiungi/correggi, togli, prova del
calcolo, ultime 5 esecuzioni del controllo orario), guida titolare
info-tit-11. Senza sql/63: festività predefinite, riquadro in sola lettura
"non ancora attivo", nessun errore.
Dopo sql/64 (F14.4 motore unico delle scadenze, ESEGUITO il 05/11, backup pre64,
richiede 07, 58, 62, 63; provato sul backup pre63 + sql/63 il 05/11):
salva_regola_scadenza (solo titolare/informatico; tempo e risalita
collegati a una regola passano da salva_regola, registro in
regole_scadenze_storico; le scadenze aperte si ricalcolano subito),
aggiorna_scadenze (rilegge le fonti e ricalcola, senza avvisi),
crea_scadenza_prova e chiudi_scadenza_prova (promemoria di prova, va a chi
lo crea), calcola_scadenza(inizio, valore, unità) (minuti, ore, giorni di
calendario; giorni_lav = stessa ora dopo n giorni lavorativi, virgola per
eccesso; ore_lav = dalle 08:00 alle 17:00 dei giorni lavorativi: scelta da
confermare). Interne (nessun permesso ai ruoli del sito): apri_scadenza e
chiudi_scadenza (per le RPC e i trigger dei moduli che passano al motore:
"ogni task aggiunge le sue scadenze come righe"), sincronizza_scadenze,
date_scadenza, tempi_regola_scadenza. genera_avvisi_scadenza RIDEFINITA:
apre/chiude dalle fonti, ricalcola, segna promemoria (scade_il passata) e
risalite (risale_il passata) e chiama crea_avviso_da_scadenza(id, tipo) se
esiste (aggancio per F14.5, tabella avvisi); restituisce quanti ne ha
segnati (lo vede il registro del controllo orario). Fonte collegata oggi:
solo "Integrazione chiesta al venditore" (progetti in da_integrare,
destinatario il rappresentante del progetto, risalita al titolare dopo
integrazione_avviso_titolare_gg dall'inizio); le altre 19 righe (proposta
di destinatari e risalite) sono "in attesa del modulo". Le fonti di js/46
restano come conteggio finché ogni modulo non passa al motore. Al primo
controllo i progetti già da integrare da tempo hanno subito promemoria e
risalita segnati. Nel sito Impostazioni > "⏳ Scadenze: chi avvisare e
quando" (js/57-motore-scadenze.js: righe con 💾 Salva per riga, registro
m-registro-scadenze, scadenze aperte, ↻ Ricalcola, ▶️ Esegui controllo ora,
🧪 promemoria di prova), guida titolare info-tit-12. Prova:
sql/64-motore-unico-scadenze-PROVA.sql (solo database di prova, finisce con
rollback). File senza parole di cancellazione (eseguibile dal server MCP);
il rollback contiene drop. Senza sql/64: riquadro "non ancora attivo",
nessun errore.
Dopo sql/65 (F14.5 avvisi e "Cosa tocca a me", ESEGUITO il 05/11, backup pre65, 17 avvisi arretrati creati,
richiede 64 (si ferma senza); provato sul backup pre63 + sql/63 + 64 il
05/11): tabella avvisi (tipo, destinatario utente o ruolo, rif_tabella e
rif_id, testo, scadenza, stato aperto/fatto/annullato, esito obbligatorio
per alcuni tipi, chiuso_da/_nome/_ruolo/_il, urgente, regola_propria,
scadenza_id, responsabile_ruolo e risalite; mai cancellati). RPC del sito:
miei_avvisi(p_tutti, p_chiusi) (security invoker, con il "perché": tuo,
ruolo, risalito_responsabile, risalito_titolare), segna_avviso_fatto(id,
esito), annulla_avviso(id, motivo) (solo titolare), crea_avviso_prova
(solo titolare: persona o ruolo, preventivo/commessa/progetto/cliente/
fornitore/fattura/intervento, scadenza entro un anno anche passata,
responsabile scelto, esito obbligatorio; max 20 aperte). Interne:
crea_avviso (unica strada, niente doppioni), crea_avviso_da_scadenza
(aggancio del motore: promemoria al destinatario, risalita al ruolo della
riga; regola propria = niente risalita generale), risali_avvisi,
responsabile_avviso (cantiere e Service = capo_tecnico; acquisti,
preventivi e progetti = commerciale; tecnico senza area = capo_tecnico;
altrimenti direttamente il titolare: SCELTA da confermare). Risalita
generale (solo senza regola propria, con scadenza): responsabile dopo 1 gg
lav., titolare dopo un altro. genera_avvisi_scadenza RIDEFINITA (corpo di
64 + risali_avvisi; rollback = versione di 64). Trigger nuovi:
trg_scadenze_chiudi_avvisi (scadenza chiusa → avvisi "fatto" da soli),
trg_commesse_avvisi_passo (nascita e cambio di stato della commessa →
chiude l'avviso del passo di prima e lo apre per chi fa il passo dopo:
rappresentante del cliente, capo_tecnico, segreteria; senza scadenza; un
errore resta WARNING, non blocca lo stato). SCADENZE ARRETRATE: alla fine
del file, una volta sola, avvisi per le scadenze aperte già segnate
(promemoria_il/risalita_il) dal controllo orario prima del 65 (indice
unico per scadenza e tipo). Nel sito (js/58): campanella 🔔 col numero in
\#nav .nr (anche sul telefono; rossa con scaduti), finestra m-avvisi
(Apri il record con la rotta F14.1, azioni rapide AZIONI_RAPIDE_AVVISO:
passo commessa → "Stato e storico" di js/18, ✓ Fatto con esito
m-avviso-chiudi, ✖ Annulla del titolare, filtri tutti/chiusi, 🧪 Avviso
di prova m-avviso-prova con link e 📋 Copia), link #/avviso/<id> (wrapper
di apriRottaScheda: apre la scheda del record e la barra in fondo con ✓
Fatto), riga "🔔 Avvisi aperti" in "Cosa tocca a me" per tutti i ruoli
(js/46, priorità 1), avviaAvvisi chiamata da boot (js/01). Guide: info-
tit-13, seg-17, con-9, ct-19, tec-16, com-14, rap-19, ing-12. File senza
parole di cancellazione (eseguibile dal server MCP); il rollback contiene
drop. Senza sql/65: niente campanella né riga, link #/avviso "non ancora
attivi", nessun errore.
Dopo sql/66 (F14.6 avvisi urgenti immediati, ESEGUITO il 05/11 (backup pre66, pg_net attivo); mancano Edge Function, segreti e imposta_configurazione_push. DECISIONE DI ERIKA del 05/11: SOLO notifiche, niente email (niente Brevo): email_urgenti_attiva e riepilogo_attivo a false; configurazione con gestione-task/configura-notifiche.sh (fuori da git)
e backup, richiede 65 (si ferma senza), 07, 58, 63; provato sul backup
pre65 + sql/65 il 05/11): un avviso con avvisi.urgente = true arriva entro
un minuto come NOTIFICA (Web Push) e per EMAIL (Brevo); gli altri restano
nella campanella e nel RIEPILOGO per email delle 8:00 (giorni lavorativi).
Catena: trigger trg_avvisi_invio_urgente (after insert or update of
urgente; mai bloccante) → chiama_funzione_avvisi (pg_net, estensione
attivata dal file se può) → Edge Function supabase/functions/avvisi-
urgenti (Deno, npm:web-push; deploy --no-verify-jwt, header
x-toli-segreto) → dati_invio_avviso_urgente (destinatario o persone del
ruolo, per il ruolo titolare anche l'informatico, + titolare se
"urgenti anche al titolare") → registra_invio_avviso (esito in
avvisi_invii; dispositivo 404/410 o 5 errori → spento). Riepilogo: pg_cron
toli_riepilogo_avvisi ogni ora → avvia_riepilogo_avvisi (ora italiana =
ora_riepilogo, giorno_lavorativo, una volta al giorno) →
dati_riepilogo_avvisi (avvisi aperti come miei_avvisi). SEGRETI: indirizzo
della funzione e chiave condivisa SOLO nel Vault (toli_push_url,
toli_push_segreto: imposta_configurazione_push dall'editor SQL); chiavi
VAPID private, Brevo e SITO_URL nei segreti della funzione; la chiave
PUBBLICA VAPID in avvisi_invio_impostazioni. Istruzioni e costi (0 €):
supabase/functions/avvisi-urgenti/LEGGIMI.md. RPC del sito:
configurazione_push (attivo + chiave pubblica; al titolare impostazioni e
diagnostica, mai i segreti), registra_dispositivo_push,
togli_dispositivo_push, stato_dispositivo_push, imposta_invio_avvisi,
crea_avviso_prova_urgente, prova_riepilogo_avvisi (titolare). Solo
service_role: dati_invio_avviso_urgente, dati_riepilogo_avvisi,
registra_invio_avviso. Interne: segreto_invio_avvisi,
imposta_configurazione_push, chiama_funzione_avvisi,
avvia_riepilogo_avvisi. Nel sito (js/59): senza sql/66 o senza
configurazione NULLA (niente service worker, niente permesso); con:
service worker sw.js (in F14.6 solo push e notificationclick, nessuna cache; da F15.11 anche cache dell'app, librerie e dati e registrazione per tutti, vedi "App installabile offline";
registraServiceWorker in js/01), invito al primo accesso (iPhone senza
app: "Installa l'app"; altri: "Attiva le notifiche" / "Non ora" 7
giorni), riquadro "📱 Notifiche" in cima alla finestra Avvisi (Attiva /
Spegni; titolare: ⚙️ Impostazioni degli invii, 🚨 Avviso urgente di prova
a me, ✉️ Riepilogo di prova a me), spunta "🚨 Urgente" nell'avviso di
prova (js/58 creaAvvisoProva), "Esci" scollega il dispositivo (doLogout
js/01), rientrando si ricollega da solo per chi l'aveva attivato. Guide:
info-tit-14, seg-18, con-10, ct-20, tec-17, com-15, rap-20, ing-13.
Provato: SQL e rollback sul backup pre65; Edge Function in Deno con
Supabase, Brevo e servizio push simulati; catena completa con FCM vero
(Chrome headless: notifica mostrata ~1 s dopo l'avviso). File senza parole
di cancellazione; il rollback contiene drop.
Dopo sql/352 (avvisi URGENTI per gli eventi, richiesta di Erika del 17/12, lavoro [Interfaccia]; ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso):
preparato il 17/12 e corretto lo stesso giorno dopo il controllo indipendente (A1, A2, B1-B5 qui sotto); provato su
una copia del database locale con 311-329 (senza 313), 340-350 con i loro -REGISTRO-CANCELLAZIONI e 351:
352-...-PROVA.sql «PROVA sql/352 OK» (46 controlli, due volte di fila), ROLLBACK con lo schema identico (pg_dump -s),
riesecuzione, smoke, assegnazione-lead e deleghe-titolare TUTTO OK con e senza sql/352; in produzione dopo il backup
(sql/BACKUP.md), l'ANTEPRIMA (richiesti true, gia_eseguito false) e "CONFERMATO DA TOLI: sql/352"; il file NON ha
drop né cancellazioni (server MCP); CONTROLLO in fondo (atteso funzioni 8, trigger 6, interne_chiuse true,
anon_chiuso true, avvisi_nuovi 0, decisioni_aperte_urgenti_prima 0, email_urgenti false); richiede 65, 66, 73 e
progetti_tecnici.nota_integrazione di sql/57 (si ferma da solo); nessuna tabella, colonna o RPC del sito, matrice
invariata). PERCHÉ: con push_attivo e i telefoni iscritti non arrivava niente, perché nessun evento creava avvisi
con urgente = true. Ora questi eventi creano UN avviso urgente (crea_avviso di sql/65 con p_urgente) e
trg_avvisi_invio_urgente di sql/66 lo manda subito; scadenze del motore e passi della commessa restano NON
urgenti. Evento → tabella/stato → destinatario (tipo dell'avviso):
1) lead nuova: lead_sito nuova in da_qualificare → rappresentante assegnato o, senza, ruolo titolare (lead_nuovo,
record lead_sito, una volta sola; si chiude da sola quando la lead è assegnata o non è più da qualificare).
LIMITE (il modulo del sito è anonimo, ricevi_lead_sito): oltre 5 lead urgenti dal sito negli ultimi 10 minuti le
altre nascono NON urgenti (solo nella campanella, niente notifica né email; provato con 25 chiamate anonime: 5
urgenti). pipeline_crm nuova in primo_contatto creata da un ALTRO (titolare che assegna la lead del sito, capo dei
rappresentanti) → rappresentante_id (lead_nuovo, record = cliente; chi crea la lead per sé niente; si chiude
quando la trattativa esce da primo_contatto, anche quello del rappresentante di prima se cambia insieme; con la
riassegnazione a un altro rappresentante, sql/74, si chiude quello del rappresentante di prima e al nuovo non
nasce un urgente: la riassegnazione sposta molte trattative insieme). 2) decisione: ogni avviso NUOVO con esito
obbligatorio, non di prova, che è una decisione (avviso_e_decisione di sql/73, più penale_subappalto e
trattenuta_subappalto) nasce urgente (trigger BEFORE INSERT trg_avvisi_urgenza_decisione; le decisioni già
aperte restano come sono). Decisione passata DOPO al delegato (passa_decisioni_al_delegato di sql/73 cambia il
destinatario di un avviso già urgente): trg_avvisi_urgente_nuovo_destinatario (AFTER UPDATE OF destinatario_id,
destinatario_ruolo) rifà la stessa richiesta di sql/66 (chiama_funzione_avvisi, nessuna funzione di sql/66
ridefinita), così la notifica arriva al delegato; vale per ogni avviso urgente aperto che cambia destinatario.
3) progetto all'ingegnere: progetti_tecnici entra in in_verifica_tecnica → ruolo ingegnere
(progetto_da_verificare; sui progetti non c'è un ingegnere assegnato; chiuso quando esce dalla verifica).
4) preventivo da preparare: progetto in inviato_a_commerciale o pronto_per_preventivo da uno stato che non era
già da preventivare o in_preventivazione (anche i lavori extra inseriti così) → ruolo commerciale
(preventivo_da_preparare, chiuso quando esce da quei due stati, es. Avvia preventivo); da in_preventivazione di
nuovo a inviato_a_commerciale solo se lo rimanda il rappresentante ("Rinvia al commerciale" di sql/57:
ruolo_corrente() = rappresentante o nota_integrazione cambiata; testo "Preventivo da rifare ... (nota)"), non
quando Acquisti annulla la propria bozza. Da approvare: preventivi entra in in_attesa_approvazione → ruolo
titolare (preventivo_da_approvare): oggi nessun bottone del sito porta lì (D5 aperta), il trigger resta pronto e
la guida non lo nomina. Da far approvare al cliente: preventivi entra in inviato_a_rappresentante →
rappresentante del preventivo (se no del cliente; non se è lui a farlo) (preventivo_da_far_approvare); chiusi al
cambio di stato o con la revisione (sostituito_da). 5) preventivo accettato: preventivi passa ad accettato o
in_attesa_anticipo da un altro stato (solo UPDATE: un preventivo inserito già accettato è un import) →
rappresentante (non se l'esito lo registra lui) e ruolo segreteria (preventivo_accettato, una volta sola per
preventivo; segreteria con il record della commessa appena nata, se no del PREVENTIVO, così ogni preventivo dello
stesso cliente arriva; testo "Emetti la fattura dell'anticipo" o "È nata la commessa ..."; si chiude con ✓
Fatto). Variante accettata (sql/344, variante_commessa_id letto con to_jsonb: senza sql/344 non scatta) → alla
segreteria variante_accettata "Variante accettata sulla commessa X (Preventivo n. ...): controlla importo e
fatturazione", record il preventivo, una volta sola (niente preventivo_accettato generico alla segreteria; al
rappresentante il solito preventivo_accettato). Il trigger dei preventivi si chiama
trg_preventivi_zz_avvisi_urgenti per girare DOPO trg_preventivi_crea_commessa. Funzioni interne (nessun permesso
al sito): crea_avviso_urgente_evento (persona non più attiva = ruolo titolare; p_una_volta = mai due volte per
tipo, record e destinatario; p_urgente = false per il limite delle lead), chiudi_avvisi_evento (stato fatto con
l'esito, come trg_commesse_avvisi_passo), trg_avvisi_urgenza_decisione, trg_lead_sito_avvisi_urgenti,
trg_pipeline_crm_avvisi_urgenti, trg_progetti_tecnici_avvisi_urgenti, trg_preventivi_zz_avvisi_urgenti,
trg_avvisi_urgente_nuovo_destinatario. NIENTE DOPPIONI: solo i passaggi di stato (update ripetuti non fanno
nulla) e un solo avviso aperto per tipo, record e destinatario. NESSUN AVVISO PER IL PASSATO. MAI BLOCCANTI:
exception → raise warning (provato con la creazione dell'avviso rotta: progetto e lead si salvano). Gli urgenti
arrivano anche al titolare se in ⚙️ Impostazioni degli invii è accesa "Urgenti anche al titolare" (predefinita
sì): Erika la spegne dal sito (decisione del 17/12: Toli riceve solo i suoi), se no a Toli arrivano anche tutti
gli urgenti degli altri. LIMITE noto (controllo del 17/12, B6, lasciato com'è perché raro): se si annulla una
revisione e il preventivo vecchio torna attivo, l'avviso "da far approvare" al rappresentante già chiuso non si
riapre. Nel sito (funziona uguale senza sql/352): js/58 nomi e icone
dei 7 tipi nuovi in TIPI_AVVISO e, per il titolare, "📥 Lead dal sito" sull'avviso della lead (apre Trattative >
Lead dal sito). Guide info-tit-14 (eventi, iPhone, email), seg-18, com-15, rap-20, ing-13. ROLLBACK:
352-...-ROLLBACK.sql (editor: drop dei 6 trigger e delle 8 funzioni; gli avvisi ancora aperti dei 7 tipi
diventano "annullato" con il motivo, le decisioni già urgenti restano urgenti, l'email resta come era).
EMAIL DEGLI URGENTI (decisione di Erika del 05/11 = solo notifiche; dal 17/12 si possono accendere). La Edge
Function avvisi-urgenti manda già l'email così com'è (controllato il 17/12 in supabase/functions/avvisi-
urgenti/index.ts: email se email_urgenti_attiva, BREVO_API_KEY ed EMAIL_MITTENTE nei segreti e l'email in
utenti.email; oggetto "[URGENTE] <testo>", bottone "Apri l'avviso nel gestionale" con SITO_URL#/avviso/<id>;
senza chiave registra "saltato" in avvisi_invii): NON serve ripubblicarla. Passi per Erika:
  1. Brevo (app.brevo.com): Impostazioni > SMTP e API > Chiavi API > "Genera una nuova chiave API" (nome es.
     gestionale-avvisi): copiarla SUBITO, non va scritta in nessun file del repository. Mittente: Mittenti,
     domini e IP dedicati > Mittenti: usare un indirizzo GIÀ VERIFICATO (o verificarlo lì) del dominio
     aziendale.
  2. Terminale, nella cartella GESTIONALE (CLI di Supabase collegata):
       supabase secrets set BREVO_API_KEY=<chiave Brevo> EMAIL_MITTENTE=<mittente verificato> --project-ref <ref del progetto>
     (facoltativo EMAIL_MITTENTE_NOME="TOLI Fire – Gestionale"; <ref> = la parte prima di .supabase.co
     nell'indirizzo SU di js/01). I segreti valgono subito, senza deploy.
  3. Accendere l'email: il titolare nel sito 🔔 > ⚙️ Impostazioni degli invii > "Email degli urgenti" > 💾 Salva,
     oppure dall'editor SQL l'update commentato in fondo a sql/352 (imposta_invio_avvisi dall'editor non va:
     controlla il ruolo titolare).
  4. Prova: titolare nel sito 🔔 > ⚙️ > "🚨 Avviso urgente di prova a me" (crea_avviso_prova_urgente): entro un
     minuto notifica ed email "[PROVA] ...". Esito in avvisi_invii (canale email: inviato / errore con il codice
     di Brevo / saltato con il motivo). Le persone senza email in anagrafica ricevono solo la notifica.
Dopo sql/67 (F14.11 funzioni ruolo e registro azioni, ESEGUITO il 05/11, backup pre67, richiede
07 e 58; provato sul backup pre66 + sql/66): nessuna RPC chiamata dal sito.
Funzioni nuove (execute per authenticated, pronte per "Entra come" di
F14.17-18; con sql/71 ridefinite, vedi "Entra come" parte 2): ruolo_reale() (= ruolo_corrente(), nessuna copia della regola),
agito_come_intestazione() (intestazione HTTP x-agito-come da
current_setting('request.headers')), ruolo_effettivo() (senza intestazione =
ruolo reale; con l'intestazione, SOLO se il ruolo reale è titolare, il
ruolo impersonato: codice di utenti.ruolo oppure id di un utente attivo;
per gli altri errore 42501 "Solo il titolare può agire come un altro
ruolo"), agito_come_utente(). Le ~60 policy usano ANCORA ruolo_corrente()
(passaggio a ruolo_effettivo in F14.18). Tabella registro_azioni (tabella,
record_id = id della riga come testo, azione inserimento/modifica/
cancellazione, campo, prima, dopo jsonb, utente_reale con nome e ruolo
copiati, agito_come_ruolo, agito_come_utente, quando; nessuna chiave verso
utenti). Trigger generico trg_registro_azioni (AFTER, funzione
registra_azione(), argomenti = colonne in più da non registrare;
aggiornato_il e updated_at mai) su progetti_tecnici,
progetti_tecnici_schede, preventivi, preventivi_voci, preventivi_fornitori,
impostazioni, utenti: una modifica = una riga per campo cambiato, nessuna
riga se non cambia niente; con x-agito-come di un non titolare il
salvataggio si ferma. Non cancellabile: nessun permesso di scrittura per
anon, authenticated, service_role (DELETE dal sito = "permission denied"),
trigger trg_registro_azioni_immutabile su update. LIMITE (server MCP): il
file principale registra solo inserimenti e modifiche; le CANCELLAZIONI
(trigger anche "after delete" sulle 7 tabelle, blocco delle cancellazioni
e del truncate sul registro anche per il proprietario) sono in
sql/67-funzioni-ruolo-registro-azioni-REGISTRO-CANCELLAZIONI.sql, che
Erika esegue dall'editor SQL subito dopo il 67. Nessuna pagina del sito
legge il registro (guida titolare info-tit-16: lo legge Erika dal
database). Provato su Postgres locale e con PostgREST (curl con
x-agito-come: tecnico rifiutato, titolare come segreteria registrato),
rollback identico allo schema di prima, smoke test con 67 eseguito.
test/locale/avvia-db-locale.sh esegue NN-nome.sql prima dei suoi
NN-nome-SUFFISSO.sql.
Dopo sql/68 (F14.12 motore unico di stati e azioni, ESEGUITO il 05/11, backup pre68, richiede
07, 47, 64, 65, si ferma senza; sql/67 facoltativo; provato sul backup
pre66 + 66 + 67 e senza 67): SOLO PER GLI OGGETTI NUOVI (POS, documenti
finali, eventi di sicurezza, fermi...); le RPC di stato esistenti
(cambia_stato_commessa, preventivi, ordini, richieste, fatture, RIBA,
contratti, appuntamenti) NON si toccano e non cambiano comportamento.
Tabella delle transizioni motore_transizioni: oggetto (= tabella in
public con colonna id), azione ed etichetta del pulsante, stato_da (vuoto =
nascita) → stato_a, ruoli_ammessi (il titolare solo se scritto), controlli
(funzioni controllo_azione_*(oggetto, id, dati) → testo = blocco),
motivo_obbligatorio, avvisi (jsonb: "ruolo:<codice>" o "campo:<colonna
uuid>" con ruolo di riserva, testo con {oggetto} {azione} {da} {a}
{motivo} {chi}, tipo azione_*, entro_valore/entro_unita = scadenza
dell'avviso con la risalita generale di sql/65, esito_obbligatorio,
urgente), chiudi_avvisi (gli avvisi azione_* aperti del record si chiudono
"fatto" a ogni passaggio), scadenze_apri/scadenze_chiudi (righe di
regole_scadenze, apri_/chiudi_scadenza di sql/64), funzione_dopo
(azione_dopo_*), conferma, attiva; controlli di coerenza nei trigger
trg_motore_oggetti_valida e trg_motore_transizioni_valida. RPC del sito:
esegui_azione(p_oggetto, p_id, p_azione, p_motivo, p_dati) (riga bloccata,
transizione per stato attuale, ruolo con motore_ruolo_attuale() =
ruolo_effettivo() di sql/67 se c'è altrimenti ruolo_corrente(), accesso
con la funzione_accesso dell'oggetto, motivo, dati, controlli; cambia lo
stato; chiude gli avvisi del passo di prima, crea gli avvisi con
crea_avviso, apre e chiude le scadenze; scrive motore_azioni_storico con
ruolo vero, ruolo usato e utente impersonato; tutto o niente; errori 42501
ruolo, 22023 stato/motivo/controllo, P0002 sconosciuto),
azioni_disponibili(p_oggetto, p_id) (security invoker: stato e azioni del
ruolo), crea_oggetto_prova_motore(p_titolo, p_descrizione) (solo
titolare, max 20 non approvati), motore_ruolo_attuale(),
motore_record_leggibile(oggetto, id) (usata dalla policy del registro).
Interne: motore_nascita (per le RPC di creazione dei moduli, dopo
l'insert), motore_applica, motore_controlla, motore_leggi_riga,
motore_testo_avviso, controllo_azione_descrizione_compilata. Trigger
generico motore_blocca_stato_diretto('<colonna>') (BEFORE UPDATE: lo stato
cambia solo dentro esegui_azione, anche per il proprietario). Con sql/67
già eseguito il file aggancia trg_registro_azioni alle 4 tabelle con id
(motore_oggetti, motore_stati, motore_transizioni, motore_oggetti_prova);
il file -REGISTRO-CANCELLAZIONI (editor SQL, richiede 67, anche se il 67
arriva dopo il 68) li rifà con le cancellazioni e blocca le cancellazioni
di motore_azioni_storico. OGGETTO DI PROVA (3 stati): Bozza → In verifica
→ Approvato; crea titolare (avviso alla segreteria), "📤 Invia in
verifica" titolare e segreteria (avviso al capo tecnico entro 1 gg lav.),
"✅ Approva" titolare e capo tecnico (controllo descrizione compilata,
avviso a chi l'ha creato), "↩️ Chiedi una correzione" titolare e capo
tecnico con motivo (torna in Bozza, avviso alla segreteria), "🔓 Riapri"
solo titolare con motivo; avvisi con prova = true. Nel sito (js/61):
azioniDisponibili(oggetto, ruolo, stato) dalla stessa tabella,
htmlPulsantiAzioni (solo i pulsanti del ruolo), apriAzioneMotore
(finestra m-azione-motore, id azm-: motivo obbligatorio o conferma),
eseguiAzioneMotore (RPC), registraDopoAzioneMotore(oggetto, fn),
apriOggettoMotore (finestra m-oggetto-motore, id ogm-: stato, percorso
degli stati, pulsanti, chi fa le altre azioni, registro); azione rapida
"⚙️ Apri e agisci" degli avvisi azione_* (registraAzioneRapidaAvviso di
js/58); Impostazioni > "⚙️ Stati e azioni" (si-motore-card, solo
titolare, chiamata da loadImp di js/10): tabella delle transizioni in
sola lettura e "🧪 Oggetti di prova" (mop-). Guide: info-tit-17, seg-19,
con-11, ct-21, tec-18, com-16, rap-21, ing-14. Prova:
sql/68-motore-unico-stati-azioni-PROVA.sql (solo database di prova,
rollback). File senza parole di cancellazione (eseguibile dal server
MCP); rollback (drop, chiude gli avvisi e le scadenze aperte degli
oggetti del motore) identico allo schema di prima. Senza sql/68: riquadro
"non ancora attivo", nessun pulsante, nessun errore (smoke test TUTTO OK
con e senza 68). Un modulo nuovo: righe di motore_oggetti, motore_stati,
motore_transizioni nel suo sql/NN, trigger motore_blocca_stato_diretto
sulla sua tabella, RPC di creazione che chiama motore_nascita,
htmlPulsantiAzioni nella sua scheda.
Dopo sql/69 (F14.14 assenze del personale, ESEGUITO il 05/11 con il -VINCOLO, backup pre69, richiede 07, 35, 47,
63, si ferma senza; sql/67 facoltativo; provato sul backup pre68 + sql/68 e
il suo -REGISTRO-CANCELLAZIONI). Decisione di Toli D13: NIENTE sostituti
per ruolo. ORDINE: backup, 69-assenze-personale.sql (senza parole di
cancellazione, eseguibile dal server MCP), poi
69-assenze-personale-VINCOLO.sql dall'EDITOR SQL (toglie e rimette il
vincolo del tipo con 'assenza' e 'assenza_tolta': contiene drop), poi il
controllo in fondo al 69. RPC del sito: assenze_personale_attive() (vero
solo con il vincolo nuovo: senza, il sito non mostra nulla),
segna_assenza_personale(utente, dal, al, ora_inizio, ora_fine, nota,
solo_lavorativi) e togli_assenza_personale(utente, dal, al) (SOLO titolare
e capo_tecnico, per tecnici e capi tecnici attivi, max 93 giorni, giorni
passati solo il titolare, giorni lavorativi con giorno_lavorativo di
sql/63; togliere = la riga diventa 'assenza_tolta' con "tolta da", niente
cancellazioni), assenze_personale(dal, al) (titolare, capo_tecnico,
segreteria; nota e "segnata da" solo ai primi due),
interventi_tecnici_assenti(dal, al) (titolare, capo_tecnico, segreteria:
interventi non completati né annullati di un tecnico assente quel giorno,
con cliente, referente, telefono, mail, sede, ora dell'appuntamento
fissato; con un'assenza di poche ore conta se l'ora non è nota o cade
dentro). Ridefinite (stessa firma e permessi, rollback = sql/35 e sql/11):
impegni_squadra_periodo (tipo 'assenza', testo "Assente (tutto il
giorno)" o "Assente 08:00-12:00"; le altre righe "Impegno personale" come
prima) e impegni_tecnici_dashboard (per il rappresentante anche le
assenze come fascia "Assente ..."). Registro delle azioni: trigger
trg_registro_azioni su calendario_personale SOLO per le righe di assenza
(when), se c'è sql/67. Nel sito (js/05, nessun file js nuovo): finestra
m-assenza-personale (id asz-: persona, dal, al, solo giorni lavorativi,
tutto il giorno o dalle/alle, nota senza dati sanitari; "Togli
l'assenza"), bottone "🚫 Segna assenza" e riquadro rosso "🚫 Assente" nel
Calendari team (capo tecnico; corrette nello stesso giro le date del
calendario team, che con toISOString finivano sul giorno prima), box
"🚫 Assenze e interventi da riassegnare" (ct-assenze, tit-assenze: chi
manca oggi e nei 6 giorni dopo, "Riassegna" = openEditOdl) e "📞 Clienti
da avvisare: tecnico assente" (seg-assenze: testo fisso, Chiama, Mail,
Copia il testo, "✓ Avvisato" in localStorage come js/50),
caricaAssenzePersonaleDashboard chiamata da js/03; js/33 mostra
l'assenza in rosso nella squadra del giorno. "Cosa tocca a me" (js/46):
capo tecnico e titolare "Interventi di oggi del tecnico assente" (rossa,
"da riassegnare entro le 9:00"), segreteria "Clienti da avvisare: tecnico
assente oggi". Guide: info-ct-22, info-tit-18, info-seg-20. Senza sql/69
(o senza il -VINCOLO) nessun box, bottone o riga, nessun errore (smoke
test TUTTO OK con sql/69). Rollback: toglie funzioni, policy, indice,
trigger, le righe di assenza e rimette il vincolo di prima (schema
identico a prima, provato).
Dopo sql/70 (F14.15 domande nel gestionale, ESEGUITO il 05/11 con il -REGISTRO-CANCELLAZIONI, backup pre70, richiede 07, 47,
62, 63, 64, 65, 67, si ferma senza; poi
70-domande-nel-gestionale-REGISTRO-CANCELLAZIONI.sql dall'editor; provato
sul backup pre69 + sql/69 e -VINCOLO il 05/11): tabella domande (vedi
"Tabelle Supabase"). RPC del sito: fai_domanda(p_rif_tabella, p_rif_id,
p_testo, p_a_id, p_a_ruolo) (SECURITY INVOKER: insert sotto RLS, policy
domande_inserimento con domanda_record_leggibile(tabella, id), invoker;
mette il segno di transazione toli.fai_domanda, senza il quale
trg_domande_prima rifiuta l'insert: niente insert diretto dal sito),
rispondi_domanda(id, risposta) (la persona scelta, chiunque del ruolo se
è al ruolo, il titolare; mai chi ha chiesto), chiudi_domanda(id, nota)
(chi ha chiesto o il titolare; da aperta = ritirata),
aggiungi_allegato_domanda(id, nome, percorso). Interne: trg_domande_prima
(chi, nomi, ruolo, regola, scadenza), trg_domande_dopo (apri_scadenza con
oggetto 'domande' e promemoria già segnato + avviso 'domanda' al
destinatario con regola propria), trg_avvisi_rif_domanda (BEFORE INSERT su
avvisi: rif 'domande' → progetto/preventivo/commessa della domanda, così
"Apri" funziona anche per la risalita del motore), testo_domanda,
chiudi_avviso_domanda, puo_rispondere_domanda. SCADENZA dalle righe del
motore (sql/64): commerciale → ingegnere risposta_ingegnere_acquisti (1 g
lav.), capo_tecnico → rappresentante domande_capo_tecnico (1), altri →
rappresentante domanda_integrazione_venditore (NUOVA, regola
integrazione_venditore_gg, 2), le altre domanda_generica (NUOVA, 1 g lav.
nella riga; destinatario "titolare" solo perché obbligatorio); domande al
o del titolare: scadenza indicativa, nessuna risalita. SCELTA da
confermare: risalita al titolare APPENA SCADE (0 giorni lav. dalla
scadenza) nelle 4 righe; le due di sql/64 (prima 1 giorno dopo) le cambia
il file solo se ancora com'erano, con riga in regole_scadenze_storico.
Con la risposta la scadenza si chiude (i suoi avvisi, risalita compresa,
si chiudono da soli) e chi ha chiesto riceve l'avviso 'domanda_risposta';
chiudendo la domanda si chiudono tutti i suoi avvisi. Nel sito (js/62):
riquadro "❓ Domande" in progetto-detail (pd-domande, js/17), preventivo-
detail (pvd-domande, js/18), commessa-detail (cmd-domande, js/26) con
"❓ Fai una domanda" (finestra m-domanda, id dmn-: a chi persona o
"Chiunque" di un ruolo, proposto per ruolo e record, tempo di risposta
dalle Regole, allegati max 20 MB), "💬 Rispondi" (m-domanda-risposta,
dmr-), "✓ Chiudi" / "↩️ Ritira la domanda"; finestra "❓ Domande per me"
(m-domande-elenco, dme-: da rispondere, per il titolare le scadute di
altri, risposte alle mie); riga "❓ Domande per me" in "Cosa tocca a me"
per tutti i ruoli (js/46, priorità 2, rossa con scadute); tipi di avviso
❓ domanda e 💬 domanda_risposta con l'azione rapida che apre l'elenco
(js/58). Guide: info-tit-19, seg-21, con-12, ct-23, tec-19, com-17,
rap-22, ing-15. Corretto dopo il controllo: puo_rispondere_domanda,
rispondi_domanda, chiudi_domanda e aggiungi_allegato_domanda con coalesce
(con a_id vuoto il confronto dava NULL e chiunque rispondeva a una domanda
fatta a un ruolo). Prova: sql/70-domande-nel-gestionale-PROVA.sql (solo
database di prova, rollback: ruolo diverso e chi non legge la domanda
rifiutati, insert e update diretti rifiutati, risalita al titolare,
persona scelta contro un altro dello stesso ruolo, titolare). Matrice: 10 righe di domande (sql/matrice-permessi.sh
TUTTO OK). File principale senza parole di cancellazione (server MCP);
rollback (dall'editor: domande, funzioni, trigger, regole dei file e
bucket se vuoto; avvisi delle domande chiusi "annullato", non tolti;
scadenze e righe nuove del motore tolte; le due righe di sql/64 tornano a
1 giorno) provato: schema identico a prima. Senza sql/70 nessun riquadro,
nessuna riga, nessun errore (smoke test TUTTO OK con e senza sql/70).
Dopo sql/71 (F14.18 "Entra come" parte 2, ESEGUITO il 06/11, backup pre71, richiede 07, 47,
67): nessuna tabella nuova; nessuna RPC nuova (il banner chiama ruolo_corrente);
funzioni nuove utente_effettivo, agito_come_risolto; ridefinite
ruolo_corrente, ruolo_reale, ruolo_effettivo, agito_come_utente,
agito_come_intestazione, get_mio_utente_id, registra_azione, motore_applica
e, con auth.uid() → utente_effettivo(), 121 funzioni e 69 policy (dettagli
in "Entra come", parte 2, più sotto).
Dopo sql/72 (F14.19 "Annulla" e richiesta di correzione per tutti, ESEGUITO il 06/11
con il -REGISTRO-CANCELLAZIONI, backup pre72, controllo in regola, richiede 07, 47, 62,
63, 64, 65, 67, 68, 71 (si ferma senza); poi
72-annulla-richiesta-correzione-tutti-REGISTRO-CANCELLAZIONI.sql dall'editor;
provato sul backup pre71 + sql/71 il 06/11). Chi ha fatto un'azione la
ANNULLA da solo finché il passo successivo non è partito e comunque entro
annulla_entro_ore (regola NUOVA, 24 ore); dopo, "Chiedi correzione" al
responsabile con motivo (avviso 'correzione_richiesta' al ruolo, scadenza
correzione_risposta_gg = regola NUOVA, 1 g lav., poi risale al titolare
con la risalita generale di sql/65). RPC del sito:
annullamenti_possibili(oggetto, ids[]) (modo annulla con "entro" /
correzione con il perché / in_attesa, solo sulle azioni di chi chiama),
annulla_azione(oggetto, id, motivo facoltativo), chiedi_correzione(oggetto,
id, motivo), rispondi_correzione(id, 'applica'|'corretta'|'rifiutata',
esito) (ruolo responsabile, non chi ha chiesto, o titolare; l'autore riceve
'correzione_esito'), ritira_correzione(id, nota). Interne: annullabile_config,
responsabile_correzione (quello dell'oggetto, se no responsabile_avviso;
stesso ruolo o nessuno = titolare), annulla_leggi_riga, annullamento_stato,
adattatori annullabile_avvisi / annulla_azione_avvisi (avviso segnato fatto
A MANO: torna aperto; passo successivo = scadenza collegata chiusa o avviso
nuovo uguale aperto; chiusi da soli = nessun pulsante), annullabile_motore /
annulla_azione_motore (TUTTI gli oggetti del motore di sql/68: l'ultima
azione, stato di prima con il segno toli.motore_azione, avvisi mandati
annullati, chiusi riaperti, scadenze invertite, riga "↩️ Annulla «...»" in
motore_azioni_storico; la nascita non si annulla, passo successivo =
un'altra azione), annullabile_esito_presidio (schede_presidi,
schede_manichette) e annullabile_giornale (commesse_giornale): SOLO
correzione al capo tecnico (annullarli sarebbe una cancellazione).
SCELTE DA CONFERMARE: il titolare annulla le sue azioni anche dopo 24 h
(mai col passo partito) e non chiede correzioni; le RPC e gli
annullamenti di prima (pagamento, RIBA, sollecito, ordine, richieste,
lavori extra, documento team) e i loro stati NON si toccano; le domande
hanno già "Ritira la domanda". Persona = utente_effettivo() (con "Entra
come" la persona impersonata, utente_reale = il titolare). Ogni task
successivo che crea un'azione: oggetto del motore = niente da fare; se no
una riga in annullabili con annullabile_* e annulla_azione_* (e
passo_successivo_* se il passo dopo è altrove) nel suo sql/NN. Nel sito
(js/64-annulla-correzione.js): segnapostoAnnulla(oggetto, id) +
riempiPulsantiAnnulla(contenitore) (una RPC per oggetto), finestra
m-annulla (anl-: motivo facoltativo per Annulla, obbligatorio per la
correzione, a chi va), m-correzione (crz-: ↩️ Annulla l'azione per lui,
✓ Corretta a mano, ✖ Non serve, Ritira), registraDopoAnnulla; tipi di
avviso ✏️ correzione_richiesta (senza "✓ Fatto": si chiude dalla
richiesta) e ↩️ correzione_esito con azioni rapide (anche sui chiusi:
anche_chiuso). Pulsanti in: finestra 🔔 Avvisi con "Anche i chiusi" (js/58),
finestra dell'oggetto del motore e oggetti di prova (js/61), scheda comune
per gli oggetti del motore (js/63), scheda del presidio "Ultimo esito
registrato da te" (js/07, msp-annulla). REGOLE_PREDEFINITE di js/01 con le
2 regole nuove. LIMITI (controllo del 06/11): annullando un'azione del
motore quello che ha fatto la sua funzione_dopo (azione_dopo_*) NON si
disfa: un modulo con funzione_dopo deve prevedere da sé come tornare
indietro; giornale di cantiere: solo la parte del database
(annullabile_giornale), nessun pulsante in js/35 (lo scrivono capo
tecnico e titolare, che lo correggono da soli); sull'avviso
correzione_richiesta il titolare non ha "✖ Annulla" (si chiude dalla
finestra della correzione). Guide: info-tit-22, seg-23, con-14, ct-25, tec-21, com-19,
rap-24, ing-17. Prove: sql/72-annulla-richiesta-correzione-tutti-PROVA.sql
(solo database di prova, rollback: tecnico annulla entro 24 h, altro
tecnico no, dopo 25 h correzione al capo tecnico con scadenza 1 g lav.,
applica, ritira, passo partito, chiusi da soli, motore con avvisi e
storico, Entra come, esito presidio corretto a mano, niente scritture né
cancellazioni dirette); test/annulla-correzione.spec.js (Chrome headless,
tecnico a 390 px: Annulla → Chiedi correzione → il capo tecnico annulla
per lui); matrice dei permessi TUTTO OK (anche MATRICE_AGITO_COME=1, 20
righe nuove); smoke test TUTTO OK con e senza sql/72; rollback provato
(schema identico; avvisi delle richieste chiusi "annullato"; regole tolte
solo se mai cambiate). File principale senza parole di cancellazione
(server MCP). Senza sql/72 nessun pulsante, nessun errore.
Dopo sql/73 (F14.20 deleghe del titolare, ESEGUITO il 06/11 (backup pre73, controllo in regola): backup, poi
73-deleghe-titolare.sql (senza parole di cancellazione, server MCP), poi
73-deleghe-titolare-REGISTRO-CANCELLAZIONI.sql dall'editor, poi il controllo
in fondo al 73; richiede 07, 28, 33, 39, 63, 65, 67, 71, tutti in
produzione; 66 facoltativo per la notifica dell'urgente; 72 non serve).
Tipi delegabili = funzione tipi_delega_titolare() (catalogo, non tabella;
un modulo che aggiunge un tipo la ridefinisce nel suo sql/NN): generale
(delegato per le assenze), decisioni con importo sblocco_margine,
ratifica_spesa, anticipo_parziale, voce_fuori_modello,
commessa_senza_preventivo, urgenza (a segreteria, capo_tecnico,
commerciale, rappresentante, contabile, ingegnere), sblocchi senza importo
consegna_forzata_faldone e chiusura_forzata_commessa (solo segreteria: le
RPC ammettono titolare e segreteria), riporto_indietro_commessa (segreteria,
capo_tecnico). RPC del sito: salva_delega_titolare(tipo, delegato, tetto,
fino_al, nota) (solo titolare; persona attiva del ruolo ammesso, tetto solo
per i tipi con importo, fino al obbligatorio max 366 giorni; sostituisce la
precedente), revoca_delega_titolare(id, motivo) (le decisioni ancora
aperte tornano al titolare), segna_assenza_titolare(dal, al, nota) (max 93
giorni, niente sovrapposizioni; passa subito le decisioni ferme),
togli_assenza_titolare(id), controlla_deleghe_ora(),
crea_decisione_prova_delega(tipo, importo, testo, ferma_da_1_giorno)
(titolare; max 20 prove aperte), mie_deleghe_titolare() (tutti: deleghe
valide ora, modo delega o assenza), tipi_delega_titolare(). Interne (per i
moduli): apri_decisione_titolare(tipo, testo, importo, rif, scadenza,
urgente, prova) = UNICA STRADA per chiedere una decisione al titolare
(avviso con esito obbligatorio al delegato del tipo se l'importo è entro il
tetto e chi chiede non è il delegato, altrimenti al titolare; i moduli
F16.1, F18.12... la usano al posto di crea_avviso), delega_sblocco(tipo,
importo, rif) (vero per titolare, delegato del tipo entro il tetto, e con
il titolare assente per il delegato generale entro il suo tetto se il suo
ruolo è tra quelli del tipo; scrive il registro: le RPC di approvazione dei
moduli la usano al posto di "ruolo = titolare"), passa_decisioni_al_delegato
(titolare assente: decisioni al titolare ferme da 1 g lav. o con la
scadenza superata → al delegato generale entro il tetto, testo "Passata a
te (titolare assente): "; oltre il tetto, importo sconosciuto con un tetto
o chieste dal delegato stesso: restano al titolare e diventano urgenti, una
volta; pg_cron toli_deleghe_assenze al minuto 7 di ogni ora se pg_cron
c'è), titolare_assente, delega_valida_per, delega_attiva_tipo,
ho_delega_generale (policy), avviso_e_decisione, registra_uso_delega,
chi_sblocca_testo, trigger trg_avvisi_deleghe_chiusura (decisione delegata
chiusa → registro con l'esito). AGGANCIO SUL POSTO (pg_get_functiondef +
replace, il file si ferma se il testo non c'è una volta sola; rollback =
replace al contrario): consegna_faldone_commessa (sql/33),
chiudi_commessa (sql/39) e cambia_stato_commessa (sql/28, solo il ramo
"indietro") hanno "v_ruolo <> 'titolare' and not delega_sblocco(...)" e
nello storico "da <nome> (delega del titolare)"; annullare e riattivare
restano solo del titolare. SCELTE DA CONFERMARE DA TOLI: delega a una
persona con scadenza obbligatoria; importo sconosciuto con tetto = fuori
delega; chi chiede non decide da delegato; il delegato generale in assenza
fa anche gli sblocchi senza importo del suo ruolo; senza delegato generale
l'assenza non cambia nulla; le decisioni passate restano al delegato anche
al rientro. Nel sito (js/65): Impostazioni > "🤝 Deleghe del titolare"
(si-deleghe-card, da loadImp di js/10; id dlg-, dla-, dlp-: assenze con
"🏖️ Segna assenza" e "▶️ Controlla ora", una riga per tipo con A chi, Fino
a €, Fino al, Nota, 💾 Delega/Cambia, ✖ Revoca, "🧪 Decisione di prova con
importo", "📒 Registro delle deleghe" ultime 40 righe); caricaMieDeleghe()
al login (boot di js/01) e haDelegaTitolare(tipo)/testoMiaDelega(tipo):
"Consegna comunque" (js/31), "Chiudi comunque" (js/38, js/36) e "←
Indietro a ..." in "Stato e storico" (js/18) anche al delegato; js/60
puoDecidereAvviso: "⚖️ Decidi" (campanella, barra del link #/avviso) e la
finestra m-decisione anche per il delegato destinatario dell'avviso
(chiude con segna_avviso_fatto). Guida titolare info-tit-23. Prove:
sql/73-deleghe-titolare-PROVA.sql (solo database di prova, rollback: spese
fino a 150 € al commerciale → 120 € al commerciale, 200 € al titolare;
chi chiede non decide; ruolo cambiato = delega non vale; delegato generale
5.000 € e ferie: 3.000 € fermo da 1 giorno passa, 8.000 € urgente al
titolare, appena arrivata aspetta; consegna e chiusura forzata della
segreteria rifiutate senza delega e riuscite con; riporto indietro del
capo tecnico solo in assenza; revoca; rifiuti di segreteria, tecnico,
titolare "come" segreteria, insert diretto, funzioni interne);
test/deleghe-titolare.spec.js (Chrome headless: titolare delega da
Impostazioni, commerciale e capo tecnico decidono da "⚖️ Decidi" a 390 px);
matrice dei permessi TUTTO OK (30 righe nuove); smoke test TUTTO OK con e
senza sql/73; rollback provato (schema identico). Senza sql/73: riquadro
"non ancora attive", nessun bottone in più, nessun errore (la chiamata
mie_deleghe_titolare al login risponde 404 senza conseguenze).
Dopo sql/74 (F14.21 riassegnazione delle pratiche, ESEGUITO il 06/11 (backup pre74, controllo in regola): backup, poi
74-riassegnazione-pratiche.sql (senza parole di cancellazione, server MCP),
poi 74-riassegnazione-pratiche-REGISTRO-CANCELLAZIONI.sql dall'editor, poi
il controllo in fondo al 74; richiede 07, 47, 67, 71, tutti in produzione).
Tipi = funzione tipi_riassegnazione_pratiche() (catalogo): clienti
(clienti.rappresentante_id e commerciale_id, non eliminati), trattative
(pipeline_crm.rappresentante_id, fase non vinto/perso), progetti
(progetti_tecnici.rappresentante_id, stato non approvato/archiviato),
preventivi (rappresentante_id e commerciale_id, stati aperti: bozza, in
attesa di approvazione, approvato, inviato, inviato al rappresentante, in
attesa anticipo), commesse (non chiuse né annullate: si sposta il
rappresentante del loro preventivo accettato, la commessa non ha una
colonna persona). Le pratiche chiuse restano a chi le ha seguite. RPC del
sito, SOLO titolare (informatico compreso; "Entra come" un altro ruolo =
rifiuto 42501): riassegna_pratiche(p_da, p_a, p_tipi, p_motivo) (p_tipi
vuoto = tutti; persona attiva diversa; colonne del venditore a un
rappresentante o al titolare, degli acquisti a un commerciale o al
titolare, le altre restano e si contano in "rimaste"; motivo 3-300
caratteri; max 5000; tutto o niente; registro; search_path public, pg_temp
per il trigger dei 3.000 € con get_user_role() senza schema),
pratiche_aperte_utente(id), pratiche_aperte_utenti() (per l'elenco Team),
stato_uscita_utente(id) ('attivo', 'uscita_da_completare' = non attivo con
pratiche aperte, 'uscita_completata'). Interne: pratiche_aperte_di(id),
uscita_completata(id) (per l'iter di uscita F19.17). Il registro delle
azioni di sql/67 registra da solo il campo cambiato su preventivi e
progetti_tecnici. SCELTE DA CONFERMARE DA TOLI: "⏸️ Disattiva" resta
immediato (l'accesso si toglie subito, caso T7): è l'USCITA che resta "da
completare" finché ci sono pratiche aperte; solo pratiche aperte; motivo
obbligatorio; avvisi, domande, interventi, lead_sito.assegnato_a e
appuntamenti_commerciali NON si spostano qui (F19.17 e assenze di sql/69).
Nel sito (js/10): Impostazioni > Team, per il titolare sotto lo stato
"N pratiche aperte", per chi è disattivato "Uscita da completare" (rossa)
o "✓ Uscita completata", bottone "🔀 Riassegna"; "⏸️ Disattiva" di chi ha
pratiche avvisa, disattiva e apre la riassegnazione; finestra
m-riassegna-pratiche (id rpr-: quali pratiche con i conteggi, a chi
(rappresentanti, commerciali, titolare attivi), motivo, anteprima di cosa
si sposta e cosa resta, "📒 Ultime riassegnazioni" con "▸ Cosa è stato
spostato"). Guida titolare info-tit-24. Prove:
sql/74-riassegnazione-pratiche-PROVA.sql (solo database di prova,
rollback: 20 pratiche di prova spostate in una operazione con 20 righe di
registro e 8 righe nel registro delle azioni, uscita da completare →
completata, chiuse non spostate, rifiuti di segreteria, rappresentante,
commerciale, tecnico, titolare "come" segreteria, funzioni interne, insert
e update diretti, cancellazione del registro anche dal proprietario;
venditore + acquisti a un rappresentante = rimaste);
test/riassegnazione-pratiche.spec.js (Chrome headless a 390 px: Team,
Disattiva, riassegnazione, registro; rifiuti via PostgREST); matrice dei
permessi TUTTO OK (20 righe nuove); smoke test TUTTO OK con e senza
sql/74; rollback provato (schema identico; le pratiche spostate restano
spostate). Senza sql/74: elenco Team come prima, nessun bottone, nessun
errore.
Dopo sql/75 (F15.1 catalogo lavorazioni in tabella, ESEGUITO il 06/11 (backup pre75, controllo in regola): backup, poi
75-catalogo-lavorazioni-tabella.sql (senza parole di cancellazione, server
MCP), poi 75-catalogo-lavorazioni-tabella-REGISTRO-CANCELLAZIONI.sql
dall'editor, poi il controllo in fondo al 75; richiede 07, 67, 71, tutti in
produzione). Nessuna RPC: il sito scrive con insert/update diretti sotto
RLS. Funzioni interne: lavorazioni_chi(), trg_lavorazioni_prima (ruolo:
solo titolare e ingegnere anche dentro il database; "attiva" solo titolare,
anche "Entra come" ingegnere = rifiuto 42501; codici della lavorazione e del
campo e lavorazione di una riga fissi; valori del menu
[{"valore","etichetta"}] senza doppioni; uso a valle obbligatorio; chi e
quando; versione +1 per salvataggio), trg_lavorazioni_dopo (registro con
prima/dopo per colonna, azioni creata, modificata, attivata, disattivata,
tolta, rimessa; versione della lavorazione quando cambia una sua riga),
lavorazioni_registro_immutabile. Fuori dal sito (editor, nessun utente) i
limiti di ruolo non valgono. Dati di partenza: le 11 voci di
etichettaFamigliaTecnica (7 schede attive; comune, manutenzione porte REI,
progettazione, formazione spente) e i 48 menu delle 7 schede di js/18 con
gli stessi valori (uso a valle generico "da precisare dall'ingegnere"); gli
altri campi arrivano con F15.10 (import) e F15.6-F15.7. Nel sito
(js/55-catalogo-lavorazioni.js; stesso numero 55 di
js/55-storico-esegui-intervento.js, nome dato dalla task): etichettaFamigliaTecnica
(js/18) legge prima nomeLavorazioneCatalogo poi l'elenco fisso;
selectPreventivo (js/18) chiede adattaMenuSchedaCatalogo (id = prefisso
della scheda pr, es, ri, cp, vi, co, is + codice del campo con "-": etichetta
e valori dal catalogo, il valore salvato e tolto resta "(non più in
elenco)"); il catalogo si rilegge prima di aprire una scheda
(leggiSchedaRilievo avvolta, 60 s). Pagina: finestra m-catalogo-lavorazioni
(id cl-: lavorazione, ✅ Attiva / ⏸ Disattiva solo titolare, dati, campi,
foto e documenti, checklist, registro) e m-campo-lavorazione (id clc-:
valori del menu con ➕ Aggiungi al menu, ↑, ✖), aperta da Impostazioni >
"📚 Catalogo lavorazioni" (si-catalogo-lav-card, loadImp di js/10) e dal
bottone vt-catalogo-btn nella pagina Verifiche tecniche (titolare e
ingegnere; loadVerificheTecniche avvolta). SCELTE DA CONFERMARE DA TOLI:
documento finale e famiglia delle 11 lavorazioni; il menu "tipo servizio"
delle sigillature è il menu "Intervento" della Compartimentazione (non c'è
una scheda Sigillature a sé); lettura del catalogo per tutti gli utenti
attivi; le formule dei prezzi non sono nel catalogo. Guide info-tit-25,
info-ing-18. Prove: sql/75-catalogo-lavorazioni-tabella-PROVA.sql (solo
database di prova, rollback: titolare aggiunge un valore al menu,
ingegnere modifica campi ma non attiva, nemmeno creando, titolare "come"
ingegnere rifiutato, commerciale e rappresentante rifiutati o zero righe,
cancellazioni e scrittura del registro rifiutate, codici fissi, controlli
dei valori); test/catalogo-lavorazioni.spec.js (Chrome headless: titolare
aggiunge "Sigillatura di canaline" e lo vede nella scheda, nome dalla
tabella, spegni/riaccendi; ingegnere a 390 px aggiunge "EI 240" alle
Coppelle e la console gli rifiuta l'attivazione; console del commerciale
rifiutata); matrice dei permessi TUTTO OK (50 righe nuove); smoke test
TUTTO OK con e senza sql/75; rollback provato (schema identico). Senza
sql/75: elenco fisso e menu di js/18, riquadro "non ancora attivo",
nessun bottone in Verifiche, nessun errore (una lettura 404 della tabella).
Dopo sql/76 (F15.2 posizioni P-xx nelle schede di rilievo, ESEGUITO il 06/11 (backup pre76, controllo in regola):
backup, poi 76-tabella-posizioni.sql (senza parole di cancellazione, server
MCP), poi 76-tabella-posizioni-REGISTRO-CANCELLAZIONI.sql dall'editor
(registro con le cancellazioni + chiavi esterne "a cascata" verso scheda e
progetto: prima di questo file una scheda o un progetto CON posizioni non
si eliminano, errore di chiave esterna), poi il controllo in fondo al 76;
richiede 07, 48, 67, 71, tutti in produzione; non richiede 75). RPC
duplica_posizione(p_posizione_id, p_copie 1-50) (SECURITY INVOKER: le copie
nascono sotto le RLS di chi duplica; ubicazione, quantità e dati uguali,
foto no; posizione tolta = rifiuto). Funzione interna
trg_progetti_tecnici_posizioni_prima (progetto dalla scheda, numero = il più
alto del progetto + 1 sotto pg_advisory_xact_lock per progetto, max 999,
campi fissi, tolta con chi/quando, chi/quando con utente_effettivo()).
Nel sito (js/66-posizioni.js): riquadro "📍 Posizioni" rsm-posizioni nella
scheda di rilievo aperta (js/18 htmlBarraSchedeRilievo, solo con sql/48 e
una scheda già salvata: prima "Salva la scheda per aggiungere le
posizioni") e pd-posizioni-<id scheda> in ogni scheda del tab "📝 Rilievi
tecnici" della scheda progetto (js/17 renderSchedeProgettoCommerciale,
disegnaPosizioniProgetto); righe P-xx con ubicazione, quantità, misure,
foto, campi del catalogo; "+ Aggiungi posizione", "✏️ Modifica", "⧉ Duplica"
(finestra m-posizione-duplica, id posd-), "🗑️ Togli la posizione" /
"↩️ Rimetti" (sotto "Tolte"), chi non scrive "👁 Apri". Finestra m-posizione
(id pos-): ubicazione, quantità (con la virgola), larghezza e altezza in cm
(dati.larghezza/dati.altezza, numeri), note (dati.note), i campi del
catalogo segnati "per posizione" (sql/75, in dati.<codice>), foto con il
metro (bucket progetti-tecnici <utente>/<progetto>/posizioni/, riga in
progetti_tecnici_allegati, poi posizione.foto). Le posizioni si salvano
subito, una per una (non con "Salva" della scheda). SCELTE DA CONFERMARE DA
TOLI: numerazione P-xx per progetto (non per scheda); il rappresentante
scrive solo con il progetto in bozza o da integrare, il commerciale mai;
duplicando non si copiano le foto. Guide info-rap-25, info-ing-19,
info-com-20, info-tit-26. Prove: sql/76-tabella-posizioni-PROVA.sql (solo
database di prova, rollback: P-01 + 9 copie, misura della P-07, letture per
ruolo, commerciale/tecnico/rappresentante fuori stato e titolare "come"
commerciale rifiutati, rappresentante sul progetto da integrare e "Entra
come", codice/scheda fissi, togli/rimetti, numero mai riusato, scheda
eliminata a cascata); test/posizioni.spec.js (Chrome headless a 390 px:
ingegnere P-01..P-10 con "⧉ Duplica" e P-07 a 120 cm; rappresentante in
sola lettura e console rifiutata, poi con il progetto da integrare duplica;
commerciale in sola lettura e console rifiutata; tecnico nessuna riga;
POSIZIONI_SENZA_SQL=1 dopo il rollback); matrice dei permessi TUTTO OK
anche con MATRICE_AGITO_COME=1 (10 righe nuove); smoke test TUTTO OK con e
senza sql/76; rollback provato (schema identico). Senza sql/76: nessun
riquadro, nessun errore (una lettura 404 della tabella).
Dopo sql/77 (F15.3 motore delle schede, parte 1a: disegno e salvataggio,
ESEGUITO il 09/11 (backup pre77, controllo in regola): backup, poi 77-motore-schede.sql (senza parole di
cancellazione, server MCP), poi il controllo in fondo; nessun file
-REGISTRO-CANCELLAZIONI (nessuna tabella nuova); richiede 07, 48, 71, 75,
tutti in produzione; non richiede 76). RPC motore_schede_attivo() (true:
il sito sa che il 77 c'è; execute solo authenticated). Policy nuove su
progetti_tecnici_schede: il rappresentante inserisce e modifica le schede
dei suoi progetti (rappresentante_id = utente_effettivo()) in bozza o da
integrare (ruolo_corrente(), valgono con "Entra come"); gli altri ruoli
come prima (tecnico, segreteria, commerciale in inserimento, altro
rappresentante, progetto inviato all'ingegnere: rifiutati dal database).
Catalogo (dati): porte_rei + quantita (pz, 1-500), larghezza e altezza (cm,
60-300), colore, spessore_parete (mm), note_vano, piano, logistica,
note_tecniche (livello ingegnere); obbligatori tipo_intervento, rei,
tipologia, quantita, larghezza, altezza (D2). NIENTE controlli nel database
su livello ingegnere, plausibilità e obbligatori: sono F15.4 (1b). Nel sito
(js/56-motore-schede.js, caricato dopo js/66 e prima di js/19): riquadro
"📝 Compila una scheda di rilievo" (msm-apri, in cima al tab "📝 Rilievi
tecnici" della scheda progetto, avvolgendo renderSchedeProgettoCommerciale;
rappresentante sui suoi progetti in bozza/da integrare, ingegnere e
titolare sempre): scelta della lavorazione (attive con campi), "📝 Compila
la scheda" (apriSchedaMotore) disegna nella finestra m-rilievo-tecnico
(#msm-motore, id msm-c-<codice>) dai lavorazioni_campi attivi, non "per
posizione", non foto: menu CHIUSI (valori del catalogo, valore salvato
fuori elenco = "non più in elenco"), numeri con la virgola e unità accanto,
Sì/No, testi; "Tipo di richiesta" Definitiva/Indicativa (dati.tipo_richiesta):
"❓ Non noto" (valore 'non_noto') SOLO nell'indicativa (opzione nei menu,
casella per numeri e testi brevi); campi livello ingegnere disabilitati per
il rappresentante (il valore salvato resta); * sugli obbligatori (non
bloccano: dopo il salvataggio "Per il preventivo mancano: ..."); "Luogo dei
lavori e referente" precompilati (sede principale o unica del cliente, se
no indirizzo del cliente; referente e telefono dall'anagrafica):
dati.sede_id (non elencato), indirizzo_lavori, referente_lavori,
telefono_referente. Tab, nome, bozze in memoria, "+ Nuova scheda",
conferma alla chiusura e posizioni = quelle di js/18 (avvolte
datiFormSchedaRilievo e apriFamigliaSchedaRilievo solo con #msm-motore
nella finestra). js/18: etichettaCampoTecnico (nomi delle chiavi del
motore e, per le chiavi non in elenco, il nome del catalogo se unico:
etichettaCampoCatalogo), valoreSchedaTecnica ('non_noto' = "Non noto (da
chiedere al cliente)", numeri con la virgola), campoSchedaDaElencare (non
sede_id), conservaDatiFuoriModulo in salvaRigaSchedaRilievo: salvando
(anche le 7 schede scritte a mano) le chiavi dei dati salvati che il
modulo non ha restano (nessuna scheda cancella i dati dell'altra; il nome
della scheda escluso). Guide info-rap-26, info-ing-20. SCELTE DA
CONFERMARE DA TOLI: rappresentante solo in bozza/da integrare; quali campi
porte REI obbligatori e di livello ingegnere; policy senza limite di
colonne (dati_commerciali scrivibile da console dal rappresentante sui
suoi progetti in bozza: F15.4). Prove: sql/77-motore-schede-PROVA.sql
(solo database di prova, rollback); test/motore-schede.spec.js (Chrome
headless a 390 px: rappresentante compila porte REI, scheda 2 con i tab,
salva, riapre con gli stessi dati, scheda progetto, console del
rappresentante e del tecnico rifiutata, ingegnere con la scheda di js/18
che conserva i dati del motore; MOTORE_SENZA_SQL=1 dopo il rollback);
matrice dei permessi TUTTO OK (nota nella riga del rappresentante); smoke
test TUTTO OK con e senza sql/77; rollback provato (schema identico; i 9
campi diventano "tolti", gli obbligatori tornano come prima). Senza sql/77:
nessun riquadro, nessun errore (una chiamata RPC 404).
Dopo sql/78 (F15.4 motore delle schede, parte 1b: protezioni, plausibilità
e campi del prezzo, ESEGUITO il 09/11 (backup pre77, controllo in regola): backup, 77-motore-schede.sql e il suo
controllo, poi 78-motore-schede.sql (senza parole di cancellazione, server
MCP), poi il controllo in fondo al 78; nessun file -REGISTRO-CANCELLAZIONI
(nessuna tabella nuova); richiede 07, 71, 75, 76, 77, si ferma senza). Nessuna
RPC del sito. Funzioni nuove: campi_ingegnere_lavorazione(famiglia) (campi
livello ingegnere del catalogo, anche tolti, + note_tecniche e note_calcolo di
tutte le schede), motore_valore_vuoto, motore_numero (numero JSON o testo con
la virgola), motore_stesso_valore, motore_testo_numero, motore_in_metri (mm, cm, m; senza unità cm),
interna motore_controlla_dati_rappresentante(famiglia, nuovi, vecchi,
quantità, quantità di prima), trigger trg_progetti_tecnici_schede_motore e
trg_progetti_tecnici_posizioni_motore, trg_lavorazioni_campi_prezzo. REGOLE
(solo ruolo_corrente() = rappresentante con utente_effettivo(); editor SQL,
titolare, ingegnere, commerciale come prima): (a) i campi dell'ingegnere non
si scrivono né cambiano (42501 "«...» lo compila l'ingegnere"); (b) schede:
dati_commerciali e ultima_modifica_commerciale_* mai, progetto, famiglia e
numero fissi, scheda nuova solo di una lavorazione ATTIVA, nasce bozza e
compilata da lui, lo stato resta quello dell'ingegnere; l'upsert del sito
(insert on conflict) si controlla nel ramo update con i dati di prima;
(c) PLAUSIBILITÀ solo sui valori CAMBIATI (22023 con campo e motivo;
"cambiato" con motore_stesso_valore: vuoti uguali, "350" testo della scheda
di js/18 = 350 numero del motore, così un portone salvato dall'ingegnere non
blocca il rappresentante che cambia altro; js/56 rimanda il valore salvato
com'era se è lo stesso numero): numeri
veri (anche "92,5") dentro min/max del catalogo (porte REI larghezza e
altezza 60-300 cm, quantità 1-500 pz), menu chiusi, Sì/No, "non_noto"
sempre ammesso; m² = un campo numerico del catalogo in m²/m2/mq deve tornare
con larghezza × altezza (unità del catalogo, se no cm) di un pezzo o della
quantità (della scheda o della colonna quantita della posizione), 10% di
tolleranza, minimo 0,05 m². Posizioni copiate (duplicata_da, "⧉ Duplica"):
confronto con l'originale. Nel sito (js/56): serveAlPrezzoMotore (* e "Per il
preventivo mancano" dai serve_al_prezzo, senza sql/78 da obbligatorio),
problemiPlausibilitaDati (gemella della funzione SQL),
controlloSchedeRilievoPrimaDelSalvataggio chiamata da salvaRigaSchedaRilievo
di js/18 per TUTTE le schede (motore e le 7 di js/18, tutte le tab
modificate): rappresentante bloccato con il motivo, ingegnere e titolare
conferma "Controlla questi dati... Sono giusti?"; testoErroreSchedaMotore
(i testi del database si mostrano così come sono). js/66: campi 🎓 per
posizione in sola lettura per il rappresentante (non si mandano), stesso
controllo prima di salvare una posizione, errori di sql/78 col loro testo.
js/55 e index.html: "Serve a calcolare il preventivo (obbligatorio)". Guide
info-rap-27, info-ing-21. SCELTE DA CONFERMARE DA TOLI: blocco solo per il
rappresentante (ingegnere e titolare con conferma, portoni oltre 3 m);
note_tecniche e note_calcolo dell'ingegnere in tutte le lavorazioni;
tolleranza dei m² 10%; "non_noto" non controllato contro il tipo di
richiesta (F15.8); il commerciale (policy "commerciale aggiorna rilievi
tecnici" di prima di ottobre) da console può ancora cambiare anche i dati
dell'ingegnere: non toccato. Prove: sql/78-motore-schede-PROVA.sql (solo
database di prova, rollback: 1000 cm, testo, 40 cm, quantità 0, menu fuori
elenco, titolare "come" rappresentante, note dell'ingegnere e note interne,
copia del commerciale, lavorazione spenta o inventata, upsert, stato, numero,
tipo, posizioni e Duplica, m² su scheda e posizione, campi del prezzo e
vincolo; ingegnere, titolare e commerciale come prima);
test/motore-schede-protezioni.spec.js (Chrome headless: rappresentante a
390 px, 1000 cm fermato dal sito e dalla console, note 🎓 intatte, posizione
1000 cm rifiutata; ingegnere salva 400 cm dopo la conferma; tecnico
rifiutato; commerciale scrive la sua copia; MOTORE_PROTEZIONI_SENZA_SQL=1
dopo il rollback); test/motore-schede.spec.js, posizioni.spec.js,
catalogo-lavorazioni.spec.js TUTTO OK con sql/78; sql/77 e 76 -PROVA OK
con sql/78 (75 -PROVA conta i dati di partenza: valida solo prima del 77);
matrice dei permessi TUTTO OK (anche MATRICE_AGITO_COME=1; note nelle righe
del rappresentante); smoke test TUTTO OK con e senza sql/78; rollback
provato (schema identico al backup pre76 + 76 + 77; le righe del registro
del catalogo restano). Senza sql/78: sito come con il 77 (controlli solo
nel sito), nessun errore.
Dopo sql/79 (F15.5 motore delle schede, parte 2: fonte del rilievo e fonte
dei dati normativi [NOTA 11/11: con sql/259, ESEGUITO l'11/11, la fonte del
rilievo mancante NON blocca più l'invio: la scrive il database
'sopralluogo_toli'; il rappresentante non vede più il campo, vedi "Dopo
sql/259"; NOTA 11/11: con sql/261, ESEGUITO l'11/11, il blocco dei dati normativi
senza fonte NON vale più per il RAPPRESENTANTE (anche "come"), vedi "Dopo
sql/261"], ESEGUITO il 09/11 (backup pre79, dal server MCP, controllo in regola): backup, anteprima in fondo al file,
79-motore-schede.sql (senza parole di cancellazione, server MCP), poi il
controllo in fondo; nessun file -REGISTRO-CANCELLAZIONI (nessuna tabella
nuova); richiede 07, 71, 75, 77, 78, tutti in produzione, si ferma senza).
RPC del sito: fonti_dati_attive() (true: il sito sa che il 79 c'è),
fonti_mancanti_progetto(p_progetto) (SECURITY INVOKER: cosa manca per inviare,
righe scheda_id, scheda, campo, etichetta, motivo; vuota = si invia).
Funzioni nuove: campi_normativi_lavorazione(famiglia) (catalogo: normativo,
attivo, non per posizione, non foto; oggi 7: rei, atex, classe, minuti,
classe_r, classe_resistenza, reazione_fuoco), etichetta_fonte_dato, trigger
trg_progetti_tecnici_schede_fonti e trg_progetti_tecnici_fonti. DATI: colonna
progetti_tecnici.fonte_rilievo (sopralluogo_toli, documenti_cliente,
misure_dichiarate); nella scheda dati.fonti_normative.<codice> = { valore,
fonte (documento_cliente | come_esistente | dichiarato_cliente |
ingegnere_toli), allegato_id (riga di progetti_tecnici_allegati DELLO STESSO
progetto), allegato_nome, allegato_percorso, da, da_nome, da_ruolo, il }:
valore, nome e percorso del file, chi e quando li scrive il trigger (da =
utente_effettivo(), da_nome = nome_utente_corrente(), chi agisce davvero).
REGOLE (utenti del sito; editor SQL senza limiti): fonte del rilievo e voci
delle fonti le cambiano solo rappresentante, ingegnere, titolare (42501;
Acquisti dalla policy "commerciale aggiorna rilievi tecnici" rifiutato);
voce solo per un campo normativo della lavorazione, fonte valida, file
obbligatorio per documento/come esistente/dichiarato (22023);
ingegnere_toli solo ingegnere e titolare (42501, anche titolare "come"
rappresentante); le voci non cambiate non si ricontrollano; upsert del sito
controllato nel ramo update. BLOCCO DELL'INVIO: da bozza o da integrare
verso in_verifica_tecnica, inviato_a_commerciale o pronto_per_preventivo
(e un progetto creato già "inviato" dal rappresentante) senza fonte del
rilievo o con un dato normativo compilato (non vuoto, non "non_noto") senza
fonte valida (senza fonte, fonte data per un valore diverso, file tolto) =
22023 "Invio bloccato...", per ogni utente del sito. I passaggi dopo
(ingegnere → pronto, Acquisti, Rimanda indietro, preventivi) non si fermano.
Nel sito: js/56 (in fondo, F15.5): "📐 Fonte del rilievo del progetto" in cima
alla scheda del motore (si salva subito), "📜 Fonte del dato" sotto ogni
campo normativo (id msm-fonte-<codice>, msm-f-, msm-fa-: scelta della fonte,
file del progetto o "📎 Carica"/"📎 Foto" (bucket progetti-tecnici
<utente>/<progetto>/fonti/, riga in progetti_tecnici_allegati), "👁 Apri",
"📄 Modulo da far firmare" (PDF jsPDF con i dati dichiarati,
generaModuloDichiarazioneMotore), stato ✓ / ⚠️ "il dato è cambiato dopo la
fonte" con "✓ Vale per il dato nuovo"); salvataggio con "Senza fonte (il
progetto non si invia): ..."; htmlFonteDatoScheda (fonte sotto il dato nella
scheda progetto di js/17 e nel preventivo di js/18); controllaFontiPrimaDellInvio
(RPC, alert con l'elenco) chiamata da inviaProgettoAUfficioTecnico e
inviaProgettoAlCommerciale (solo da bozza/da integrare) di js/17;
fotoObbligatorieProgetto(progetto) (false con misure dichiarate, per F15.9).
js/17: campo "Fonte del rilievo *" nella finestra del progetto
(mp-fonte-rilievo-box, mostraFonteRilievoProgetto, anche in
apriProgettoDaElenco; disattivato per gli altri ruoli), riga "Fonte del
rilievo" in progetto-detail. js/18: campoSchedaDaElencare esclude
fonti_normative (preventivo, copia di Acquisti, PDF fornitore, scheda
cantiere: i dati si leggono come prima); generaPreventivoClientePDF legge
progetti_tecnici.fonte_rilievo del progetto del preventivo e con
misure_dichiarate stampa la sezione "Misure: Misure fornite dal committente,
da verificare prima dell'ordine." (senza sql/79 la lettura fallisce in
silenzio). Guide info-rap-28, info-ing-22. SCELTE DA CONFERMARE DA TOLI:
blocco solo all'invio del rappresentante (le 7 schede di js/18 non hanno
ancora la fonte: F15.6-F15.7); progetti aperti non migrati (al prossimo
invio chiedono le fonti); "ingegnere TOLI" solo per ruolo, la progettazione
non è verificata; testo del modulo di dichiarazione; file obbligatorio anche
per "dichiarato" (modulo firmato o mail); dati normativi per posizione non
controllati (F15.8); passo "verifica misure" della commessa NON fatto.
Prove: sql/79-motore-schede-PROVA.sql (solo database di prova, rollback, 50
controlli: invio senza fonte del rilievo e senza fonte del dato rifiutato
anche al titolare "come" rappresentante; Acquisti, segreteria, titolare "come"
Acquisti non scrivono la fonte del rilievo; file di un altro progetto, campo
non normativo, fonte inventata, "ingegnere TOLI" del rappresentante e
Acquisti sulle schede rifiutati; come esistente con foto → valore/chi/file dal
database, si invia; dato cambiato dopo e file tolto → bloccato; non noto
passa; ingegnere TOLI con nome e data; passaggio dell'ingegnere non bloccato;
editor libero); test/motore-schede-fonti.spec.js (Chrome headless,
rappresentante a 390 px: porta REI 60 senza fonte salvata ma non inviata,
console rifiutata, fonte del rilievo e foto della targhetta → inviata;
console di rappresentante "ingegnere TOLI", Acquisti e tecnico rifiutati;
ingegnere TOLI con nome; PDF con e senza la frase; FONTI_SENZA_SQL=1 dopo il
rollback); smoke test TUTTO OK con e senza sql/79 (smoke.spec.js sceglie la
fonte del rilievo se il campo c'è); motore-schede, motore-schede-protezioni,
posizioni TUTTO OK con sql/79; matrice dei permessi TUTTO OK (anche
MATRICE_AGITO_COME=1; corrette 7 caselle di lettura di commesse e
commesse_storico, che dal backup pre77 hanno una riga vera); rollback
provato (schema identico). Senza sql/79: nessuna fonte, nessun blocco,
nessun errore (una chiamata RPC 404).
Dopo sql/80 (F15.6 migrazione nel catalogo delle schede scritte a mano di
porte REI, estintori e rilevazione incendi, ESEGUITO il 09/11 (backup pre80, dal server MCP, controllo in regola): backup, anteprima in
fondo al file (chiavi_senza_campo atteso vuoto), 80-migrazione-schede.sql
(senza parole di cancellazione, server MCP), poi il controllo in fondo;
nessun file -REGISTRO-CANCELLAZIONI (nessuna tabella nuova); richiede 07, 71,
75, 77, 78, tutti in produzione, si ferma senza; 79 facoltativo). Le altre 4
schede (compartimentazione, vernice, spegnimento, coppelle): F15.7. RPC del
sito: schede_migrate_motore() (text[]: porte_rei, estintori,
rilevazione_incendi; execute solo authenticated). DATI (lavorazioni_campi,
solo righe che mancano, registrate da lavorazioni_registro e registro_azioni):
un campo per ogni chiave che le schede di js/18 salvano, CODICE = CHIAVE di
dati (i progetti esistenti si leggono senza trasformarli, nessuna riga delle
schede si tocca): estintori numero_esistenti, numero_installare (pz 0-5000),
classe_spegnimento, posizionamento, supporti, registro, foto_postazioni,
note_tecniche (livello ingegnere); rilevazione marca, loop (0-99), indirizzi_loop,
margine_espansione (%), accessori_centrale, comandi_terzi, interfacce, 12
quantità di dispositivi (pz/ml/m, minimi 0), altezza (testo), superficie (m²),
locali, struttura, ambienti_gravosi, cavo_schermato, cavo_resistente,
sigillature, note_posa, collaudo, manutenzione, note_calcolo (livello
ingegnere); ordine come la scheda di js/18 (i menu di sql/75 cambiano solo
l'ordine, se mai cambiato); obbligatori (D2) estintori tipo_intervento,
tipologia, capacita, numero_installare, rilevazione tipo_intervento,
sorveglianza, centrale_tipo, superficie. Il codice non si cambia (trigger di
sql/75, anche il titolare); rinominare solo titolare e ingegnere (Acquisti,
rappresentante, segreteria, tecnico, titolare "come" Acquisti: zero righe o
rifiuto). Nel sito (js/56, in fondo, F15.6): verificaMigrazioneSchedeDisponibile
(RPC, dopo verificaMotoreSchedeDisponibile), famigliaMigrataMotore(famiglia);
apriSchedaPorteReiIngegnere, apriSchedaEstintoriIngegnere,
apriSchedaRilevazioneIngegnere (bottoni della Verifica tecnica) avvolte:
aprono apriSchedaMotore; le schede di js/18 di queste 3 lavorazioni restano IN
SOLA LETTURA (schedaVecchiaInSolaLettura chiamata da apriSchedaPorteRei,
apriSchedaEstintori, apriSchedaRilevazioneIncendi dal progetto: campi spenti,
niente Salva/+ Nuova/Elimina, avviso msm-sola-lettura con "📝 Compila nel
motore"; salvataggioSchedaVecchiaBloccato in salvaScheda*); nel motore
"👁 Modulo di prima (sola lettura)" (msm-modulo-prima, vediModuloDiPrimaMotore)
e l'avviso "Da ricompilare" (msm-da-ricompilare) sulle schede salvate dal
modulo di prima (senza tipo_richiesta e con dati); CAMPI_TESTO_LUNGO_MOTORE
(aree di testo come in js/18); numeri salvati come testo ("12.5") mostrati con
la virgola e rimandati com'erano se uguali. js/18: etichettaCampoTecnico(campo,
famiglia) e valoreSchedaTecnica(valore, campo, famiglia): con la famiglia di
una lavorazione migrata etichetta (con l'unità) e valori dei menu dal catalogo
(anche rinominati: "Estintori da posare (pz): 9" nel PDF per il fornitore);
la famiglia la passano renderSchedePreventivo e generaRichiestaQuotazionePDF
(js/18), la scheda progetto e la copia di Acquisti (js/17), la scheda
cantiere (js/32); preparaSchedeMigrate (catalogo e verifiche pronti) avvolge
renderSchedePreventivo, generaRichiestaQuotazionePDF, caricaSchedaCantiere,
renderSchedeProgettoCommerciale, leggiSchedaRilievo. Guide info-ing-23,
info-tit-27 (e info-ing-22 aggiornata). SCELTE DA CONFERMARE DA TOLI:
obbligatori proposti; livello ingegnere solo le note interne; minimi e
massimi larghi; "classe di spegnimento" non normativa (sql/79 non chiede la
fonte); le posizioni P-xx restano modificabili anche nel modulo di prima.
Prove: sql/80-migrazione-schede-PROVA.sql (solo database di prova, rollback:
chiavi delle schede esistenti tutte con un campo, rinomina del titolare e
dell'ingegnere con codice fisso e dato letto con il codice, cambio del codice
rifiutato, Acquisti/rappresentante/segreteria/tecnico/titolare "come"
Acquisti zero righe o rifiuto, rappresentante: -3 estintori, 1000 loop, note
dell'ingegnere rifiutati); test/migrazione-schede.spec.js (Chrome headless:
le 3 schede esistenti del backup e 3 schede "di prima" con tutte le chiavi si
aprono nel motore con gli stessi valori, modulo di prima in sola lettura,
salvataggio dal motore senza perdite, rinomina del titolare letta da scheda
progetto e PDF per il fornitore, console di Acquisti, rappresentante, tecnico;
MIGRAZIONE_SENZA_SQL=1 dopo il rollback); motore-schede.spec.js e
posizioni.spec.js aggiornati (con sql/80 il bottone apre il motore);
motore-schede, -protezioni, -fonti, posizioni, catalogo-lavorazioni, smoke
TUTTO OK con e senza sql/80 (i 5 test ignorano il 404 voluto di
schede_migrate_motore); matrice dei permessi TUTTO OK con sql/80 (nessuna
tabella nuova); rollback provato (schema identico; i 39 campi
diventano "tolti", obbligatori e ordine tornano come prima; rieseguito il
file: catalogo identico). Senza sql/80: schede di js/18 come prima, nessun
errore (una chiamata RPC 404).
Dopo sql/81 (F15.7 migrazione nel catalogo delle altre 4 schede scritte a
mano: compartimentazione con le pareti in cartongesso del 02/11, vernice
intumescente, coppelle, impianti di spegnimento; ESEGUITO il 09/11 (backup pre81, controllo in regola). ORDINE: PRIMA si
pubblica il sito (il sito di prima non conosce il tipo 'elenco' e nel motore
mostrerebbe le pareti come testo, salvando sopra l'elenco), poi backup,
anteprima in fondo al file (atteso: campi 7/6/9/3, pareti_a_mano 0, schede
coppelle 11 e vernice 2 nel backup pre80, chiavi_senza_campo vuoto),
81-migrazione-schede.sql dall'EDITOR SQL (contiene "drop constraint" del
vincolo del tipo: il server MCP non lo esegue), poi il controllo in fondo
(Claude); nessun file -REGISTRO-CANCELLAZIONI; richiede 07, 71, 75, 77, 78,
80, tutti in produzione, si ferma senza; 79 facoltativo). Nessuna RPC nuova:
schede_migrate_motore() ridefinita con le 7 lavorazioni (rollback = versione
di sql/80). VINCOLO lavorazioni_campi_tipo_check: tipi numero, menu, si_no,
testo, foto + 'elenco'; (tipo = 'elenco') = (codice = 'pareti_cartongesso') e
mai per posizione (anche il titolare: le pareti non diventano testo, nessun
altro elenco). DATI (solo righe che mancano): compartimentazione
numero_attraversamenti (n. 0-10000), dimensioni_foro, spessore_supporto (mm
0-3000), posizione, sistemi_presenti, riempimento_cavi,
certificazione_sistema, pareti_cartongesso (elenco: unita, larghezza,
altezza, angolo, misura_angolo, quantita_angoli come js/18), accessibilita,
foto, note_tecniche; vernice profilo, numero_elementi (pz), sviluppo_lineare
(m), superficie (m²), fattore_sezione, note_supporto, accessibilita, ciclo,
colore, requisito_estetico, foto, certificazione, note_tecniche; coppelle
diametro e spessore (TESTO: nel backup "2\"", "CANALINA MM 50X50"),
lunghezza (m), numero_tratti, numero_attraversamenti_coppelle, ostacoli,
accessibilita, foto, certificazione, note_tecniche; spegnimento area_protetta,
normativa, impianto_esistente, pressione, portata, riserva (testi),
componenti, rete_esistente, percorsi_tubazioni, compartimentazione,
collegamenti, accessibilita, collaudi, foto, note_tecniche. note_tecniche
livello ingegnere; ordine come js/18 (i menu di sql/75 cambiano ordine se mai
cambiato); obbligatori (D2) compartimentazione tipo_intervento, classe,
minuti; vernice elemento, classe_r, superficie; coppelle tipo_intervento,
classe_resistenza, diametro, lunghezza; spegnimento tipo_impianto,
tipo_intervento, area_protetta, componenti. Nel sito: js/56 (in fondo, F15.7)
SCHEDE_VECCHIE_MOTORE, bottoni della verifica tecnica
(apriSchedaCompartimentazioneIngegnere, apriSchedaVerniceIntumescenteIngegnere,
apriSchedaCoppelleIngegnere, apriSchedaImpiantiSpegnimentoIngegnere) e
CAMPI_TESTO_LUNGO_MOTORE con le 4 lavorazioni; tipo 'elenco' in
htmlCampoMotore/datiFormSchedaMotore (htmlElencoMotore, leggiElencoMotore,
elencoPareteMotore: righe di js/18 htmlRighePareteCartongesso con
"+ Aggiungi parete" msm-aggiungi-parete; un valore che non è un elenco resta
com'è); schedaVecchiaInSolaLettura nasconde anche "+ Aggiungi parete" e
"🗑️ Togli". js/18: schedaVecchiaInSolaLettura e salvataggioSchedaVecchiaBloccato
nelle 4 schede; aggiungiPareteCartongesso/togliPareteCartongesso segnano il
tab modificato (pallino). js/55: tipo "Righe ripetibili (pareti)" mostrato,
non scelto né cambiato (select e "per posizione" spenti). Preventivo, copia di
Acquisti, scheda cantiere e PDF per il fornitore: come prima ("Parete 1: 4,5 ×
2,7 m (m²) · angolo interno ed esterno: 2,7 m, n. 2"). Guide info-ing-24,
info-tit-28 (info-ing-23 e info-tit-27 aggiornate). SCELTE DA CONFERMARE DA
TOLI: obbligatori proposti; nessun campo nuovo normativo (normativa dello
spegnimento compresa); nessuna plausibilità sulle righe delle pareti; tipo
'elenco' solo per le pareti; testi lunghi e minimi/massimi larghi. Prove:
sql/81-migrazione-schede-PROVA.sql (solo database di prova, rollback: catalogo
18/19/19/18, chiavi delle 13 schede del backup tutte con un campo, RPC con le
7, rinomina del titolare e dell'ingegnere con codice fisso, pareti che non
diventano testo né per posizione né un altro elenco, ruoli non ammessi zero
righe, rappresentante: -5 m, 99999 mm e note dell'ingegnere rifiutati, due
pareti salvate); test/migrazione-schede-2.spec.js (Chrome headless, anche a
390 px: le 11 coppelle e 2 vernici del backup e 4 schede "di prima" con tutte
le chiavi nel motore, pareti nelle righe, modulo di prima in sola lettura,
parete aggiunta e salvata senza perdite, scheda progetto e PDF per il
fornitore con le pareti e l'etichetta rinominata, tipo delle pareti fisso,
console di Acquisti, rappresentante, tecnico; MIGRAZIONE_SENZA_SQL=1 dopo il
rollback: scheda di js/18 modificabile, stessa riga nel PDF);
catalogo-lavorazioni.spec.js aggiornato (con sql/81 i menu si leggono nel
motore); migrazione-schede, catalogo-lavorazioni, motore-schede, -protezioni,
-fonti, posizioni, smoke TUTTO OK con sql/81 (e migrazione-schede-2,
migrazione-schede, catalogo-lavorazioni, smoke senza); 80 -PROVA accetta le 7
lavorazioni; matrice dei permessi TUTTO OK; rollback provato (schema identico
al backup pre80 + 80; i 49 campi "tolti", le pareti testo "tolto";
rieseguito il file: catalogo identico). Senza sql/81: le 4 schede di js/18
come prima, nessun errore.
Dopo sql/82 (F15.8 blocco comune e controlli di invio [NOTA 11/11: con sql/261,
ESEGUITO l'11/11, il blocco dei dati del prezzo NON vale più per il RAPPRESENTANTE,
anche "come"; vedi "Dopo sql/261"], ESEGUITO il 09/11 (backup pre82, dal server MCP, controllo in regola): backup,
anteprima in fondo al file, 82-blocco-comune-controlli-invio.sql (senza parole
di cancellazione, server MCP), controllo in fondo; nessun file
-REGISTRO-CANCELLAZIONI (nessuna tabella nuova); richiede 07, 26, 34, 71, 75,
76, 77, 78, 79, tutti in produzione, si ferma senza; il sito si pubblica prima o
dopo; provato il 09/11 sul backup pre81 + 81 + 82). D2: CONTROLLI DI INVIO SOLO
sui campi "serve al prezzo" del catalogo. RPC del sito:
controlli_invio_progetto(p_progetto) (SECURITY INVOKER: righe scheda_id,
scheda, campo, etichetta, motivo; vuota = si invia). Funzioni nuove
testo_vietato_rilievo(testo) ("da verificare", "da definire", "?", "xx"; null =
va bene), problema_valore_invio(valore, tipo, valori, indicativa); trigger
trg_progetti_tecnici_invio_completo (security definer, BEFORE UPDATE OF stato:
da bozza o da integrare verso in_verifica_tecnica, inviato_a_commerciale o
pronto_per_preventivo, per ogni utente del sito anche "Entra come", 22023
"Invio bloccato, dati per il preventivo da completare: ..."; editor libero; i
passaggi dopo non si fermano) e trg_commesse_rilievo_comune (alla nascita della
commessa referente_lavori, telefono_referente (solo se valido per il vincolo di
sql/34), accessi e orari della scheda comune nelle colonne cantiere_* vuote,
"chi" = "Blocco comune del rilievo"; un errore resta WARNING). REGOLE: un campo
serve al prezzo (anche per posizione) ferma l'invio se vuoto, "non_noto" in una
richiesta definitiva (nella indicativa è ammesso), o con un testo vietato (nei
menu anche il valore scelto o la sua etichetta: "Classe superiore / da
definire" delle porte REI, "Altro / da definire" della vernice e delle
coppelle); vuoto nella scheda ma compilato in TUTTE le posizioni attive = va
bene; facoltativi mai; schede di lavorazioni non nel catalogo non controllate;
blocco comune con campi "serve al prezzo" (oggi nessuno) e senza scheda comune
= fermo. Nel sito: js/56 (in fondo, F15.8) testoVietatoRilievo e
problemaValoreInvio (gemelle delle funzioni SQL), controlliInvioProgetto (RPC,
senza sql/82 controlliInvioProgettoSito con le stesse regole: il blocco nel
sito vale da subito), controllaDatiPrimaDellInvio (alert con l'elenco),
chiamata da inviaProgettoAUfficioTecnico e inviaProgettoAlCommerciale (solo da
bozza/da integrare) di js/17 dopo le fonti; "Per il preventivo mancano o sono
da precisare" dopo il salvataggio della scheda (obbligatoriMancantiMotore con
le stesse regole). Blocco comune (con sql/82, bloccoComuneAttivo): riquadro
"📋 Blocco comune: le 6 domande del primo contatto" (msm-comune,
htmlRiquadroBloccoComune: domande compilate con ✓, "📋 Compila il blocco
comune" / "✏️ Modifica il blocco comune (N su 6)") in cima al tab Rilievi
tecnici; apre il motore con famiglia 'comune' numero 1 (niente tab "+ Nuova
scheda", niente tipo di richiesta, luogo dei lavori e referente in cantiere,
fonte del rilievo, poi i 7 campi; "Entro quando" con input date,
CAMPI_DATA_MOTORE); 'comune' non è tra le lavorazioni del menu
(lavorazioniMotore); etichette, menu e data in italiano nelle schede salvate
(campoCatalogoMigrato vale anche per 'comune'). js/18: il PDF della richiesta
al fornitore (generaRichiestaQuotazionePDF) NON legge la scheda comune
(contatti del cliente). SCELTE DA CONFERMARE DA TOLI: le "6 domande" = referente
e telefono, chi decide, perché, entro quando, accessi, orari; tutti facoltativi;
"non noto" ammesso nell'indicativa; voci dei menu "perché" ed "entro quando";
menu "da definire" bloccanti solo se il campo serve al prezzo. Guida
info-rap-29. Prove: sql/82-blocco-comune-controlli-invio-PROVA.sql (solo
database di prova, rollback: testi vietati, quantità vuota rifiutata anche al
titolare "come" rappresentante, "xx", "non noto" definitiva e indicativa,
"Classe superiore / da definire", facoltativi "da verificare", posizioni,
ingegnere non bloccato, editor libero, blocco comune del rappresentante,
commessa con referente/telefono/accessi/orari, campo comune "serve al prezzo"
senza scheda); 79 -PROVA aggiornato (il rei "non noto" nella richiesta
indicativa); test/blocco-comune.spec.js (Chrome headless, rappresentante a 390
px; BLOCCO_COMUNE_SENZA_SQL=1 dopo il rollback); smoke TUTTO OK con e senza
sql/82; rollback provato (schema identico; campi comune "tolti", lavorazione
spenta; rieseguito il file: campi di nuovo attivi). Senza sql/82: nessun
riquadro, controlli di invio solo nel sito, nessun errore (una chiamata RPC
404).
Dopo sql/82-foto-video (F15.9 foto e video delle schede di rilievo [NOTA 11/11:
con sql/261, ESEGUITO l'11/11, il blocco delle foto e dei video all'invio NON vale
più per il RAPPRESENTANTE, anche "come"; impronta e foto doppie restano; vedi
"Dopo sql/261"], ESEGUITO
il 10/11 con il -VINCOLO dall'editor (backup pre82fv, controllo in regola); numero 82 dato dal piano anche a F15.8: il file si chiama sempre
"sql/82-foto-video"). ORDINE: 1) PUBBLICARE il sito (dopo il file il database
vuole l'impronta su ogni file nuovo dei progetti: il sito vecchio non la manda,
"Manca l'impronta del file: ricarica la pagina"); 2) backup, anteprima in
fondo, 82-foto-video.sql (senza parole di cancellazione, server MCP),
controllo in fondo (video_ammessi false); 3) 82-foto-video-VINCOLO.sql
dall'EDITOR SQL (toglie e rimette progetti_tecnici_allegati_mime_type_check
con video/mp4 e video/quicktime), controllo (video_ammessi true). Nessun
-REGISTRO-CANCELLAZIONI (nessuna tabella nuova), matrice invariata; richiede
07, 71, 75, 76, 77, 78, 79 (si ferma senza), non 80-81 né 82-blocco.
RPC del sito: foto_video_attivi() (esiste = file eseguito; true = i video si
caricano, cioè -VINCOLO eseguito), foto_video_mancanti_progetto(p_progetto)
(SECURITY INVOKER: righe scheda_id, scheda, campo 'documento_<id>', etichetta,
motivo; vuota = si invia; vuota con fonte del rilievo misure_dichiarate; righe
"per posizione" = ogni posizione P-xx non tolta; video non contati senza il
-VINCOLO). Funzioni: mime_adatto_documento(mime, tipo) (foto = image/*, video
= video/*), motivo_foto_mancante(motivo) (etichetta o null: cliente_non_autorizza,
area_riservata, non_raggiungibile, opera_da_realizzare, rilievo_da_documenti,
altro con nota), interne uso_file_progetto (dove è già usato un file: posizione
non tolta o voce di una scheda) e i 4 trigger (security definer, editor
libero): trg_progetti_tecnici_allegati_impronta (impronta minuscola,
obbligatoria per gli utenti del sito sugli insert, fissa, doppione nello stesso
progetto = 23505 "Questo file è già tra i file del progetto («...»): la stessa
foto non vale per due posizioni"), trg_progetti_tecnici_schede_foto_video
(voci di dati.foto_video scritte o cambiate: solo rappresentante, ingegnere,
titolare, 42501 anche per Acquisti con la policy "commerciale aggiorna rilievi
tecnici" e titolare "come" Acquisti; riga del catalogo della lavorazione; file
del progetto, del tipo giusto, non già in un'altra voce, scheda o posizione;
nome/percorso/mime dal database; mancanza con motivo dalla lista, "altro" con
nota, chi e quando dal database (restano se motivo e nota non cambiano); voce
vuota tolta; upsert del sito nel ramo update), trg_progetti_tecnici_posizioni_foto
(foto nuove di una posizione: file del progetto, immagine o video, non già in
un'altra posizione non tolta o in una voce di scheda),
trg_progetti_tecnici_invio_foto_video (BEFORE UPDATE OF stato, da bozza o da
integrare verso in_verifica_tecnica, inviato_a_commerciale,
pronto_per_preventivo: 22023 "Invio bloccato, foto e video mancanti: ...";
scatta dopo trg_progetti_tecnici_invio_completo). Nel sito: js/56 (in fondo,
F15.9) verificaFotoVideoDisponibile, improntaFileProgetto (crypto.subtle,
file ORIGINALE), preparaFileProgetto (foto oltre 1,2 MB rimpicciolite con
ridimensionaFotoGiornale di js/35, video fino a 50 MB, il resto 10 MB),
caricaFileNelProgetto(progetto, utente, file, {cartella, prefisso}) = UNICA
strada per caricare un file del progetto (prima controlla l'impronta:
{doppione}), usata da js/17 salvaProgetto e caricaAllegatiDaVerifica (doppioni
saltati con l'elenco), js/66 caricaFotoPosizione (doppione = rifiuto) e dalle
fonti dei dati (doppione = si usa quel file); preparaInputVideoProgetto (accept
e nota "🎥 Video mp4 o mov fino a 50 MB: registra in 720p, massimo 2 minuti",
.fv-video-nota in index.html, chiamata all'apertura delle finestre del
progetto e della verifica); riquadro "📷 Foto e video" in fondo alla scheda del
motore (msm-foto-video, voci msm-fv-<id>: "x di N", file con 👁 Apri e ✖,
"📷 Scatta o scegli le foto" / "🎥 Registra o scegli il video" con capture,
"🚫 Non fotografabile" / "🚫 Video impossibile" msm-fvm-<id> con la nota
msm-fvn-<id>, "Segnato da ... il ..."; si salva con 💾 Salva scheda,
scriviFotoVideoNeiDatiMotore; un file già del progetto si può riusare con
conferma), avviso dopo il salvataggio "Mancano foto o video",
controllaFotoVideoPrimaDellInvio chiamata dagli invii di js/17 dopo le fonti e
i dati del prezzo; js/17 fileProgettoValido con mp4/mov solo con il
-VINCOLO. SCELTE DA CONFERMARE DA TOLI: 2 foto per scheda e 1 video nelle 5
lavorazioni come valori di partenza (si cambiano dal catalogo); impronta del
file originale (un altro scatto è un file diverso); "stessa foto" vale per
tutto il progetto, anche PDF e documenti (le fonti possono riusare un file già
usato da una foto richiesta); blocco solo all'invio del rappresentante;
progetti aperti con schede: al prossimo invio chiedono foto e video o il
motivo; motivi della lista. Guide info-rap-30, info-ing-25. Prove:
sql/82-foto-video-PROVA.sql (solo database di prova, rollback: file senza
impronta rifiutato, doppione rifiutato, stessa foto su un altro progetto
ammessa, impronta fissa, video mp4 40 MB e mov ammessi, webm rifiutato, invio
senza foto rifiutato anche al titolare "come" rappresentante, immagine come
video, stesso file due volte, file di un altro progetto, voce inventata,
Acquisti e titolare "come" Acquisti rifiutati, tecnico zero righe, stessa foto
su due posizioni e tra posizione e scheda, PDF come foto, invio con foto,
motivo inventato, "altro" senza nota, chi e quando dal database, misure
dichiarate, per posizione, editor libero); 79 e 82-blocco -PROVA spengono le
righe di lavorazioni_documenti nella loro transazione; test/foto-video.spec.js
(Chrome headless: rappresentante a 390 px senza foto fermato da sito e console,
2 foto e video mp4 di 40 MB salvati con l'impronta, stessa foto su P-01 e P-02
rifiutata dal sito e dalla console, inviato; console di Acquisti rifiutata;
ingegnere a 390 px "Video impossibile: Area riservata" con nota;
FOTO_VIDEO_SENZA_SQL=1 dopo il rollback); blocco-comune e motore-schede-fonti
spengono le righe del catalogo durante la prova; rollback provato (schema
identico; righe del catalogo spente; rieseguito il file: righe di nuovo
attive). Senza sql/82-foto-video: niente impronta, niente video, niente
riquadro né blocco, nessun errore (una chiamata RPC 404).
Dopo sql/83 (F15.13 smistamento automatico per famiglia, decisione di Toli
T2, ESEGUITO l'11/11 dal server MCP + -REGISTRO-CANCELLAZIONI dall'editor (backup pre83, controllo in regola); ORDINE: pubblicare il sito, backup, anteprima in fondo al
file, 83-smistamento-automatico-famiglia.sql (senza parole di cancellazione,
server MCP), 83-...-REGISTRO-CANCELLAZIONI.sql dall'EDITOR, controllo in
fondo al file: regole 8, attive 3, funzioni 11, trigger 6, policy 5;
richiede 07, 21, 48, 62, 65, 67, 71, 75, 76, 78, 79, 82-blocco, si ferma
senza). RPC del sito: smistamento_attivo() (almeno una regola attiva),
anteprima_smistamento(p_progetto, p_regola_prova) (SECURITY INVOKER, non
scrive: scheda_id, famiglia, numero, nome_scheda, lavorazione, esito
acquisti/ingegnere, motivi; regola di prova solo titolare; senza schede una
riga "ingegnere"), smista_progetto(p_progetto) (rappresentante del progetto o
titolare, da bozza/da integrare, regole attive: scrive lo stato delle schede
e porta il progetto in inviato_a_commerciale se tutte verdi, altrimenti
in_verifica_tecnica; blocchi di sql/79 e 82 come prima), smistamento_progetto
(p_progetto) (famiglie e stato senza i dati: titolare, ingegnere, Acquisti,
rappresentante del progetto), salva_regola_smistamento(p_id, p_regola, p_nota)
(solo titolare: aggiungi, modifica, attiva false = Disattiva; registro).
Interne: smistamento_condizione_vera, smistamento_controlla_regola,
progetto_smistato_ad_acquisti (per le policy), trigger
trg_progetti_tecnici_smistamento (con regole attive OGNI uscita da bozza, da
integrare o archiviato verso uno stato di lavoro: in_verifica_tecnica,
inviato_a_commerciale, pronto_per_preventivo, in_preventivazione,
in_valutazione, approvato, solo con smista_progetto: 42501 per ogni utente
del sito, anche il titolare; archiviare resta permesso e le schede
'ingegnere' restano nascoste ad Acquisti; con regole attive un progetto
NUOVO di un utente del sito che non è titolare né ingegnere, anche il
titolare "come" uno di loro, nasce solo fuori dagli stati di lavoro (bozza,
da integrare: 22023 "nasce in bozza"), tranne il lavoro extra creato da
registra_lavoro_extra di sql/38; il RAPPRESENTANTE, anche "come", porta il
progetto verso uno stato di lavoro da QUALUNQUE stato solo con
smista_progetto o le RPC che lo fanno già (sql/56
salva_preventivo_extra_rappresentante e lascia_preventivo_extra_al_commerciale,
anche da bozza; sql/57 rinvia_preventivo_al_commerciale_da_rappresentante),
riconosciute dalla pila delle chiamate (PG_CONTEXT): niente update diretto
da in_valutazione o approvato a inviato_a_commerciale (quarto controllo del
10/11); i passaggi di Acquisti (avvia il preventivo, Rimanda indietro),
dell'ingegnere e del titolare restano; editor libero), trg_progetti_tecnici_schede_smistamento (stato della scheda
solo dal database; scheda aggiunta durante la verifica = gialla),
trg_progetti_tecnici_smistamento_dopo (da in_verifica_tecnica a
in_preventivazione/pronto/inviato/in_valutazione/approvato: gialle →
'verificata' e, se c'è il preventivo, avviso 'smistamento_verificato' ad
Acquisti; verso da integrare, bozza, archiviato restano gialle; uscita da
bozza/da integrare/archiviato verso uno stato di lavoro SENZA
smista_progetto, a regole spente o dall'editor: stato,
motivo e data dello smistamento delle schede azzerati, così nessuna scheda
resta "all'ingegnere" nascosta ad Acquisti). Regole di partenza
ATTIVE: Lavoro grande (soglia vuota = leggi_regola('soglia_lavoro_grande'),
se vuota 30.000 €: tutto il progetto all'ingegnere; progetto senza importo
non scatta), fuori catalogo, vernice intumescente; SPENTE: porte REI classe
superiore (non scatterebbe mai: sql/82 ferma prima l'invio con "Classe
superiore / da definire", testo vietato su un campo del prezzo), doppia anta
oltre 180 cm, sostituzione, lana minerale, più di 30 posizioni. Uscita dalla
verifica tecnica (verso qualunque stato tranne da_integrare, bozza e
archiviato) con schede ancora 'ingegnere': solo ingegnere e titolare (42501
per gli altri ruoli del sito, anche titolare "come" Acquisti o
rappresentante; editor libero), così Acquisti, segreteria e rappresentante
non rendono "verificate" le gialle né saltano l'ingegnere da console (terzo
controllo del 10/11: prima si guardavano solo 3 stati di arrivo). LIMITE
NOTO, non corretto qui: i blocchi di invio di sql/79 (trg_progetti_tecnici_
fonti) e sql/82 (trg_progetti_tecnici_invio_completo, _invio_foto_video)
guardano ancora solo i 3 stati di arrivo: con le regole SPENTE da console si
salta in in_preventivazione/in_valutazione/approvato senza fonti, dati del
prezzo e foto (proposta: file a parte sql/83b con la sola lista degli stati,
in attesa di decisione). js/18 e js/63:
"↩ Rimanda indietro" non c'è (spiegazione al suo posto) finché il progetto
del preventivo è in verifica tecnica CON schede ancora all'ingegnere
(progettoConSchedeIngegnere di js/67, RPC smistamento_progetto; senza sql/83
o senza schede gialle come prima); in "Da preventivare" la riga "🟡 Altre
schede sono ancora dall'ingegnere" solo con schede gialle. SCELTE DA CONFERMARE DA TOLI: progetto senza schede
all'ingegnere; solo regole "gialle"; il preventivo nasce con le schede verdi
mentre il progetto resta all'ingegnere (in_verifica_tecnica, il progetto
non passa in preventivazione); l'ingegnere approva tutto il progetto (niente
"passa una famiglia"); file del progetto visibili ad Acquisti appena c'è una
famiglia verde; regole di partenza e valori spenti. Nel sito
(js/67-smistamento-famiglie.js, caricato dopo js/57-coda-offline):
verificaRegoleSmistamentoDisponibili (legge regole_smistamento, cache 60 s;
senza sql/83 una lettura 404), inviaProgettoConSmistamento (controlli di
js/56, allegato, conferma con dove va ogni scheda e perché, RPC),
aggiungiRiquadroSmistamento ("🚦 Smistamento automatico delle schede" in
Rilievi tecnici di js/17, nel preventivo di js/18 e nella Verifica tecnica);
Impostazioni > "🚦 Regole di smistamento" (si-smistamento-card, loadImp di
js/10, solo titolare: ➕ Aggiungi, ✏️ Modifica, ⏸ Disattiva / ▶️ Riattiva,
🧪 Anteprima su un progetto di prova anche con la regola non salvata,
📒 Registro; finestre m-regola-smistamento id rgs-, m-anteprima-smistamento
ans-, m-registro-smistamento rgr-). js/17: con regole attive niente "🔧
Invia a ufficio tecnico" né "📤 Invia ad Acquisti" da bozza/da integrare ma
"📤 Invia il progetto" (inviaProgettoAUfficioTecnico e
inviaProgettoAlCommerciale rimandano lì); avviso della soglia "tutto il
progetto va all'ingegnere" (regola spenta: nessun avviso); "Da preventivare"
anche con i progetti in verifica con schede verdi ("🚦 Per te: ...", senza
"Richiedi integrazione"), in ordine di arrivo; avviaPreventivo non cambia lo
stato di un progetto in verifica tecnica. js/46: "Progetti da preventivare"
con le stesse regole. Guide info-rap-33, info-com-22, info-ing-28,
info-tit-31. Prove: sql/83-...-PROVA.sql (solo database di prova, rollback:
porte + vernice, 35.000 €, senza schede, regole spente, ruoli rifiutati
anche "come", registro immutabile; rappresentante, Acquisti, segreteria e
titolare da bozza/da integrare/archiviato verso in_preventivazione,
in_valutazione, approvato rifiutati; Acquisti, rappresentante e titolare
"come" rappresentante da in verifica verso approvato rifiutati, titolare
ammesso con le gialle verificate; archiviato ammesso con le gialle nascoste
ad Acquisti; 104 controlli); 79, 82-blocco e 82-foto-video -PROVA
spengono le regole nella loro transazione; test/smistamento-famiglie.spec.js
(Chrome headless: rappresentante a 390 px, Acquisti, ingegnere, titolare;
SMISTAMENTO_SENZA_SQL=1 dopo il rollback); matrice TUTTO OK; rollback
provato (schema identico). Senza sql/83 o con tutte le regole spente: sito
come prima, nessun errore.
Dopo sql/84 (F15.14 migrazione dei progetti e preventivi aperti allo
smistamento automatico, decisione di Toli T2, ESEGUITO l'11/11 (backup pre84, controllo in regola); richiede 83, si
ferma senza): nessuna RPC, nessuna tabella, funzione o policy nuova; NESSUN
cambio nel sito (js invariati). ORDINE: backup (sql/BACKUP.md), ANTEPRIMA in
fondo al file (pg_temp.anteprima_84_progetti: un progetto aperto per riga
bozza/in_verifica_tecnica/da_integrare/inviato_a_commerciale/pronto/
in_preventivazione con cliente, rappresentante, importo, schede, "da
ricompilare", cosa_fa_sql84, regole_di_oggi (anteprima_smistamento, solo
informazione), preventivi; anteprima_84_preventivi: preventivi non chiusi con
gia_al_cliente = inviato o inviato_a_rappresentante; anteprima_84_conteggi) =
ELENCO DA MANDARE A TOLI, poi "CONFERMATO DA TOLI: sql/84", file (UN blocco
DO, senza parole di cancellazione: server MCP; da un utente del sito 42501),
CONTROLLO pg_temp.controllo_84. Cosa scrive: SOLO
progetti_tecnici_schede.stato_smistamento/smistamento_motivo/smistamento_il
(segno set_config toli.smistamento di sql/83) sulle schede non comuni dei
progetti in in_verifica_tecnica (→ 'ingegnere'), pronto_per_preventivo (→
'verificata'), inviato_a_commerciale e in_preventivazione (→ 'verificata' se
l'ultima uscita dalla verifica tecnica nello storico è dopo l'ultima uscita da
bozza/da integrare/archiviato, altrimenti 'acquisti'), solo se il progetto non
ha nessuna scheda già smistata; motivo "Inviato prima dello smistamento
automatico: ..." (è il segno del ROLLBACK), smistamento_il = aggiornato_il (o
creato_il) del progetto, così l'ordine di "Da preventivare" non cambia. NON
tocca: progetti_tecnici.stato (inviato_a_commerciale resta: js/17, sql/56,
sql/57), preventivi, bozza, da integrare, in valutazione, approvato,
archiviato, blocco comune; le regole non si riapplicano. CONTROLLI DENTRO IL
FILE (un errore = niente cambiato): nessuno stato fuori dai 9, conteggi per
stato uguali, "Da preventivare" (regole di js/17 e js/46 con lo smistamento
attivo) con gli stessi progetti, nessuna scheda verde in verifica tecnica;
rieseguibile (la seconda volta 0 schede). Effetti: Acquisti legge ora schede e
file dei progetti pronto_per_preventivo (✅, policy di sql/83); le schede in
verifica erano già chiuse per lui e restano chiuse; progetto in verifica con
preventivo in bozza: niente "↩ Rimanda indietro" per Acquisti finché
l'ingegnere non approva (poi ✅ e avviso smistamento_verificato); nelle carte di
"Da preventivare" dei progetti già da Acquisti può comparire "🚦 Per te". SCELTE
DICHIARATE (da confermare da Toli): "flag" dei preventivi già al cliente =
colonna dell'elenco e criterio scritto nel file (nessuna colonna nuova,
vincolo T2), lo stato inviato_cliente della fase 7 li prenderà con lo stesso
criterio; schede "da ricompilare" = avviso già esistente di sql/80-81 e js/56
(obbligatorie solo al prossimo invio, sql/79 e 82); progetti in verifica con
preventivo in bozza → 'ingegnere' (non verdi: "Da preventivare" resta uguale).
ROLLBACK: 84-...-ROLLBACK.sql (un blocco, senza parole di cancellazione):
schede con il motivo di sql/84 di nuovo non smistate (anche quelle diventate ✅
dopo), le altre e gli avvisi restano. Guida info-tit-33. Prove:
sql/84-migrazione-progetti-preventivi-aperti-PROVA.sql (solo database di prova,
transazione annullata: progetti di prova in verifica, verifica con preventivo
in bozza, pronto, preventivazione dopo l'ingegnere, ad Acquisti dalla bozza,
già smistato con sql/83, bozza, in valutazione; anteprima = risultato,
controllo, letture di Acquisti, rifiuti di rappresentante, Acquisti,
ingegnere, segreteria, tecnico, titolare e titolare "come" Acquisti,
riesecuzione senza cambi, approvazione dell'ingegnere con avviso, ROLLBACK);
test/migrazione-progetti-aperti.spec.js (Chrome headless, database locale:
"Da preventivare" di Acquisti e del titolare e "Cosa tocca a me" uguali prima
e dopo, riquadro 🚦 del titolare, console di titolare, Acquisti e ingegnere
rifiutata, ROLLBACK). Senza sql/84: sito come prima.
Dopo sql/262 (richiesta di Erika dell'11/11, ESEGUITO l'11/11 con sql/87, backup
pre87, controllo in regola): il rappresentante crea e modifica progetti tecnici
solo per i SUOI clienti anche da console: with check di progetti_rapp_insert e
progetti_rapp_update con public.cliente_visibile(cliente_id) (alter policy;
rollback 262-...-ROLLBACK.sql). In produzione 78 progetti dei rappresentanti,
0 su clienti non loro.
Dopo sql/87 (F15.17 controllo dei progetti doppi, ESEGUITO l'11/11 (backup pre87); era DA ESEGUIRE con "CONFERMATO
DA TOLI: sql/87": backup, anteprima in fondo al file, 87-controllo-duplicati.sql
(senza parole di cancellazione, server MCP), controllo in fondo; nessun
-REGISTRO-CANCELLAZIONI; richiede 07, 65, 71, tutti in produzione, si ferma
senza; il sito si pubblica prima o dopo). REGOLA DI ERIKA (11/11): SOLO UN
AVVISO, mai un blocco; la finestra del progetto resta com'era (titolo,
tipologia, descrizione, allegati, poi "🔧 Invia a ufficio tecnico" o "📤 Invia
ad Acquisti"); ingegnere e Acquisti invariati. RPC del sito (solo
rappresentante, sui clienti che vede, e titolare, anche "Entra come"; gli
altri 42501): progetti_simili_cliente(p_cliente, p_escludi) (security definer:
progetti non archiviati dello stesso cliente creati negli ultimi 90 giorni,
ANCHE di altri rappresentanti: solo id, titolo, tipologia, stato, data, nome
del rappresentante, mio, apribile = titolare o suo; max 20),
registra_doppione_progetto(p_progetto, p_esistente, p_motivo) (motivo 3-500,
progetto nuovo suo (rappresentante) o qualunque (titolare), progetto che c'era
dello stesso cliente, uno per progetto: riga 'doppione_confermato' nella
cronologia "Creato anche se lo stesso cliente aveva già il progetto «...» del
GG/MM/AAAA (di ...). Motivo: ..."; se chi crea è un rappresentante e il
progetto che c'era è di un ALTRO rappresentante, crea_avviso 'progetto_doppione'
al ruolo titolare, regola propria, rif = progetto nuovo; risponde
{registrato, avviso_titolare}). SCELTA (via più semplice): l'avviso al
titolare è un avviso di sql/65 (campanella e riga "🔔 Avvisi aperti" di Cosa
tocca a me), nessuna fonte nuova in js/46. Nel sito (js/17, nessun file
nuovo): salvaProgetto, SOLO per un progetto NUOVO e solo per rappresentante e
titolare, prima dell'insert chiama controllaProgettoDoppione (finestra
m-progetto-doppione, id pdp-: elenco con "📂 Apri quello che c'è" sui progetti
apribili, spiegazione su quelli di un altro rappresentante, motivo
obbligatorio per "➕ Crea comunque", Annulla = torna alla finestra senza
salvare); "Apri" chiude la finestra e apre quel progetto (il nuovo non si
crea, la bozza locale resta); dopo l'insert registraDoppioneProgetto (un
errore = toast, il progetto resta). Per "Crea comunque" si collega il primo
progetto di un altro rappresentante, se no il più recente. Cronologia del
progetto con ⚠️; TIPI_AVVISO di js/58 con ⚠️ Progetto doppio. SCELTE DA
CONFERMARE DA TOLI: 90 giorni fissi (non una regola); aperto = non archiviato
(anche approvato); la sede non conta (il progetto non ha sede_id, nasce sulla
commessa); avviso solo al titolare, non all'altro rappresentante; il
rappresentante vede titolo, stato e nome dei progetti degli altri
rappresentanti sullo stesso cliente. Guide info-rap-35, info-tit-34. Prove:
sql/87-controllo-duplicati-PROVA.sql (solo database di prova, rollback:
progetto di un altro rappresentante elencato non apribile, vecchio e
archiviato esclusi, motivo corto, altro cliente, altro rappresentante,
secondo motivo, insert diretto nella cronologia rifiutati, avviso al titolare
solo per il progetto di un altro, cliente non suo, ingegnere, Acquisti,
segreteria, titolare "come" Acquisti, anon rifiutati, titolare senza avviso a
se stesso, titolare "come" rappresentante); test/progetto-doppio.spec.js
(Chrome headless, rappresentante a 390 px; DOPPI_SENZA_SQL=1 dopo il
rollback); progetto-rappresentante e smoke TUTTO OK con sql/87 (smoke anche
senza); foto-video, motore-schede-fonti e smoke creano comunque se compare
l'avviso (questi due non rilanciati in F15.17); rollback
provato (schema identico). Senza sql/87: l'avviso elenca solo i progetti che
chi crea già legge (rappresentante: i suoi), nota "il motivo non si salva
ancora", nessun errore (una chiamata RPC 404).
Dopo sql/88 (F15.18 promemoria delle integrazioni, VERSIONE RIDOTTA decisa da
Erika l'11/11: "le funzioni esistenti sono volute, solo miglioramenti, niente
cambi di flusso"; ESEGUITO il 12/11 (backup pre88-265, controllo in regola) con "CONFERMATO DA TOLI: sql/88": backup,
anteprima in fondo al file, 88-integrazioni-motivo-promemoria.sql (senza
parole di cancellazione, server MCP), controllo in fondo; nessun
-REGISTRO-CANCELLAZIONI; richiede 62 e 64, si ferma senza; 65 per gli avvisi;
il sito si pubblica prima o dopo). "Richiedi integrazione" INVARIATO (nota
obbligatoria, niente motivo da lista, niente domande strutturate). C'ERA GIÀ
(sql/64-65): riga "Integrazione chiesta al venditore" con promemoria al
rappresentante dopo integrazione_venditore_gg (2 giorni lavorativi) e
risalita al titolare dall'inizio dopo integrazione_avviso_titolare_gg (7, ma
giorni DI CALENDARIO); si chiudono da sole quando il progetto esce da
da_integrare. IL FILE (solo dati, nessuna tabella, funzione, policy;
matrice invariata): integrazione_avviso_titolare_gg da 'giorni' a
'giorni_lav' (solo se ancora 'giorni'; valore invariato), riga in
regole_storico 'sql/88 (F15.18)...', sincronizza_scadenze() (le aperte non
ancora risalite si spostano). La regola integrazione_promemoria_ore (48 ore)
di sql/62 resta NON usata dal motore (il promemoria segue
integrazione_venditore_gg). Nel sito (js/46, nessun file nuovo):
integrazioniOltreTAM (scadenze aperte superate dei progetti ANCORA da
integrare), tempoRegolaTAM; riga "🔧 Progetti da integrare" del
rappresentante rossa con "di cui N da più di 2 giorni lavorativi"; riga NUOVA
del titolare "⏰ Integrazioni ferme dal rappresentante" (risale_il passata;
un progetto = la sua scheda, se no la pagina Progetti; anche in ⚖️
Decisioni); REGOLE_PREDEFINITE di js/01 con giorni_lav. Guide info-rap-36,
info-tit-35, info-com-24, info-ing-29 (e esempi di info-tit-12, -13). Prove:
sql/88-...-PROVA.sql (solo database di prova, rollback: 4/12 + 2 = 9/12, + 7
= 16/12; orologio di prova +1/+3/+6/+8 gg lav. con genera_avvisi_scadenza:
promemoria dopo 3, nessuna risalita a 6 (oltre 7 di calendario), risalita al
titolare a 8; progetto rimandato = scadenza e avvisi chiusi; rappresentante,
ingegnere, Acquisti, tecnico rifiutati su salva_regola e update di regole e
scadenze); test/integrazioni-promemoria.spec.js (Chrome headless,
rappresentante a 390 px, titolare, ingegnere e Acquisti a 390 px;
INTEGRAZIONI_SENZA_SQL=1 senza il file); 64-PROVA accetta 11/12 o 16/12
secondo l'unità; smoke TUTTO OK senza sql/88. Senza sql/88: avviso al
titolare dopo 7 giorni di calendario come prima, nessun errore.
Dopo sql/226 (F15.22 agenti esterni e venditore interno, decisione di Toli E2;
approvata da Erika il 12/11 come SOLA ETICHETTA: stesso ruolo rappresentante,
stesse pagine, stessi bottoni, stessi clienti; provvigioni uguali, E12). ESEGUITO il 12/11 (backup pre88-265, controllo in regola)
con "CONFERMATO DA TOLI: sql/226": backup, anteprima in fondo al file,
226-agenti-esterni-venditore-interno.sql (senza parole di cancellazione, server
MCP), controllo in fondo; nessun -REGISTRO-CANCELLAZIONI; richiede 07 e 71, si
ferma senza; il sito si pubblica prima o dopo. Nessuna RPC, nessuna policy
nuova o cambiata (PAGINE_RUOLO.rappresentante e policy di sql/08 identiche).
Colonne utenti.esterno (default false = Venditore interno) e
utenti.partita_iva_venditore (null o 11 cifre; il trigger toglie spazi, punti,
trattini e "IT", vuota = null). Trigger trg_utenti_esterno (BEFORE INSERT OR
UPDATE OF esterno, partita_iva_venditore; security definer): solo
ruolo_corrente() = 'titolare' (informatico compreso), 42501 per gli altri ruoli
del sito, compreso il rappresentante sulla propria riga (utenti_update gli
lascia aggiornare sé stesso: telefono come prima) e il titolare "Entra come";
editor libero. Chi e quando: registro delle azioni di sql/67 (già su utenti).
SCELTA DICHIARATA: utenti_select è "true" per authenticated, quindi le due
colonne le leggono tutti gli utenti del sito (come nome, email, telefono).
Nel sito (js/10, nessun file nuovo; js/17 non toccato): nel Team accanto al
ruolo dei Rappresentanti "Venditore interno" / "Agente esterno" e la P.IVA
(htmlVenditoreEsterno), per il titolare "🏷️ Interno/esterno"
(apriVenditoreEsterno, finestra m-venditore-esterno, id vde-, salvaVenditoreEsterno
con update diretto; P.IVA controllata anche nel sito). Senza sql/226 le colonne
non arrivano nella select * del Team: niente etichetta né bottone, nessun
errore. Guide info-rap-37, info-tit-38. Prove:
sql/226-agenti-esterni-venditore-interno-PROVA.sql (solo database di prova,
rollback: titolare e informatico, P.IVA normalizzata e sbagliata 23514,
registro, rappresentante sulla propria riga 42501 e telefono sì, altro
rappresentante 0 righe, segreteria, Acquisti, capo tecnico, tecnico, ingegnere,
contabile 42501, titolare "come" rappresentante e segreteria 42501, insert,
stessi conteggi di clienti/progetti/preventivi/commesse/trattative da interno
e da esterno, solo i clienti visibili); test/venditore-esterno.spec.js
(Chrome headless, rappresentante a 390 px prima e dopo: menu, PAGINE_RUOLO,
conteggi e bottoni uguali; titolare nel Team; console rifiutate;
VENDITORE_SENZA_SQL=1 dopo il rollback); smoke TUTTO OK con e senza sql/226;
matrice invariata; rollback provato (schema identico con pg_dump).
Dopo sql/89 (F15.19 coda dell'ingegnere, tempi e urgenza, VERSIONE RIDOTTA
decisa da Erika il 12/11: "solo informazioni in più, l'ingegnere lavora come
oggi"; NON FATTI il controllo a campione 1 su 10 e la colonna
campione_ingegnere (smistamento spento da sql/260), corsie nuove, cambi a
bottoni o passaggi di ingegnere e Acquisti; ESEGUITO il 12/11 (backup pre88-265, controllo in regola) con "CONFERMATO DA
TOLI: sql/89": backup, anteprima in fondo al file,
89-coda-ingegnere-campione-tempi.sql (senza parole di cancellazione, server
MCP), controllo in fondo; nessun -REGISTRO-CANCELLAZIONI; richiede 07 e 71,
si ferma senza; il sito si pubblica prima o dopo). Colonna
progetti_tecnici.urgente (boolean not null default false); trigger
trg_progetti_tecnici_urgente (BEFORE INSERT OR UPDATE OF urgente, security
definer): 42501 "Solo il titolare segna o toglie l'urgenza di un progetto"
per ogni ruolo del sito che non è titolare (informatico compreso nel
titolare; anche il titolare "Entra come" un altro ruolo e un progetto nuovo
già urgente), editor libero; chi e quando dal registro delle azioni di
sql/67 (campo urgente). RPC del sito urgente_progetti_attivo() (true = il 89
c'è; execute solo authenticated; tra le letture tenute sul telefono di js/57
perché finisce in _attivo). Nel sito (js/16, js/17, js/46, nessun file
nuovo): verificaUrgenzaProgettiDisponibile, ingressiVerificaProgetti (data di
ingresso = ultimo passaggio a in_verifica_tecnica in progetti_tecnici_storico,
riga con stato_successivo in_verifica_tecnica e stato_precedente diverso; se
manca aggiornato_il), giorniAttesaVerifica (giorniLavorativiTra di js/01),
progettiVerificaInAttesa, ATTESA_VERIFICA_LIMITE_GG = 1 (fisso, non una
regola); pagina Verifiche tecniche: "Ricevuto: <data di ingresso> · ⏳ In
attesa da N giorni lavorativi" (rosso oltre 1), ordine urgenti poi arrivo (il
più vecchio in alto), badge "🚨 Urgente", per il titolare "🚨 Segna urgente" /
"Togli urgente" (cambiaUrgenzaProgetto, update diretto); scheda progetto
(js/17, riquadro pd-attesa-urgenza, mostraAttesaUrgenzaProgetto): badge,
attesa se in verifica, bottone del titolare. Cosa tocca a me (js/46): riga
NUOVA del titolare "⏳ Progetti fermi dall'ingegnere" (rossa, in verifica da
più di 1 giorno lavorativo; un progetto = la sua scheda, se no Verifiche
tecniche; anche in ⚖️ Decisioni); riga dell'ingegnere "Verifiche tecniche
aperte" con la sola nota "di cui N da più di 1 giorno lavorativo · 🚨 N
urgenti". SCELTA DICHIARATA: avviso al titolare come riga di Cosa tocca a me
calcolata nel sito (come F15.18), NON una riga del motore delle scadenze
(servirebbe una fonte nuova in sincronizza_scadenze); niente campanella né
notifica. SCELTE DA CONFERMARE DA TOLI: 1 giorno lavorativo fisso; l'urgenza
resta anche quando il progetto esce dalla verifica; un progetto rimandato al
rappresentante e tornato riparte da zero. Guide info-ing-30, info-tit-36.
Prove: sql/89-coda-ingegnere-campione-tempi-PROVA.sql (solo database di
prova, rollback: titolare e informatico segnano e tolgono, registro delle
azioni; ingegnere, Acquisti, segreteria, rappresentante, titolare "come"
ingegnere e "come" Acquisti rifiutati 42501; progetto nuovo urgente del
rappresentante rifiutato, del titolare ammesso; altre modifiche
dell'ingegnere invariate; editor libero; RPC chiusa ad anon);
test/coda-ingegnere-tempi.spec.js (Chrome headless, database locale dal
backup pre88 + sql/88: tre progetti arrivati 5, 2 e 0 giorni lavorativi fa,
ordine e attesa, "🚨 Segna urgente" del titolare, riga ⏳ uguale al calcolo
del database con giorni_lavorativi_tra, ingegnere a 390 px con badge e senza
bottone, console di ingegnere, Acquisti, segreteria e titolare "come"
ingegnere rifiutate; CODA_SENZA_SQL=1 dopo il rollback); smoke TUTTO OK con
e senza sql/89; matrice uguale con e senza; rollback provato (schema
identico con pg_dump). Senza sql/89: attesa, ordine e righe di Cosa tocca a
me ci sono, niente badge né bottone, nessun errore (una chiamata RPC 404).
Dopo sql/258 (sconto del rappresentante, decisioni di Erika del 10/11, ESEGUITO l'11/11 (backup pre258, controllo in regola); era DA
ESEGUIRE; ordine e requisiti nella riga di preventivi_sconti in "Tabelle
Supabase"): RPC del sito sconto_rappresentante_attivo() (true = il 258 c'è),
applica_sconto_preventivo(p_preventivo, p_sconto, p_motivazione) (SOLO con il
preventivo 'inviato_a_rappresentante'; rappresentante del cliente o del
preventivo come accetta_preventivo, titolare anche "Entra come"; percentuale
> 0 e < 100, max 2 decimali, 0 = togli; motivazione OBBLIGATORIA sopra il 2%,
max 1000; rifiuta con il PDF esterno del titolare se non è il titolare e con
l'anticipo in importo oltre il totale scontato; chiama
controllo_sconto_preventivo = AGGANCIO per F16.1 margine 29% e F16.42 sconti
degli agenti, oggi null), dati_pdf_preventivo_cliente(p_preventivo)
(preventivo e voci con il prezzo al cliente, senza costi: il rappresentante
non legge preventivi_voci), registra_pdf_preventivo_cliente(p_preventivo,
p_path, p_nome) (correzione C del controllo dell'11/11: solo
<id>/cliente/<prefisso>....pdf con il prefisso dello sconto attuale,
prefisso_pdf_sconto_preventivo(numero, sconto_il) = "Preventivo_<n>_sconto_
<data e ora UTC dello sconto>_", restituito da dati_pdf_preventivo_cliente
come prefisso_pdf; con lo Storage il file deve esserci e avere created_at >=
sconto_il; generato_il = data del caricamento; senza sconto rifiutato). SCELTA
DICHIARATA: con lo sconto preventivi.totale_imponibile È GIÀ SCONTATO
(totale_prima_sconto = somma delle voci): commessa (sql/26), anticipo
(sql/24, 25, 46), calcolo e fattura finale (sql/39, 46),
importi_extra_commesse (sql/56), dashboard lo usano da soli, nessuna loro
ridefinizione. Trigger trg_preventivi_00_sconto (BEFORE, primo dei
preventivi): fuori dalla RPC le colonne dello sconto non si cambiano (42501,
editor libero); un preventivo nuovo nasce senza sconto; con lo sconto, il
totale delle voci riscritto (js/18, sql/56) diventa il "prima" e lo sconto si
rimette, anche se il nuovo totale delle voci è uguale al totale scontato di
prima (confronto con la somma delle voci salvate: correzione D) e con la
stessa formula della RPC, base arrotondata al centesimo e poi lo sconto
(correzione E). Secondo controllo (punto 1): il rappresentante (anche titolare
"come") non cambia preventivi.stato né commerciale_id con un update diretto
(42501; la policy di sql/10 glielo lasciava fino a 3.000 €: es. bozza di
Acquisti portata a 'inviato_a_rappresentante' per scontarla), solo con le
RPC accetta_/rifiuta_preventivo (sql/22),
rinvia_preventivo_al_commerciale_da_rappresentante (sql/57),
salva_/invia_preventivo_extra_rappresentante (sql/56), riconosciute con
PG_CONTEXT; da console crea solo bozze (22023). Punto 3:
applica_sconto_preventivo vuole almeno una voce e il totale uguale alla
somma delle voci al centesimo ("Il totale non torna con le voci: lo sistema
Acquisti"). Punto 2: senza uno sconto in corso (sconto_perc > 0) il
rappresentante non carica né registra il PDF (tolto lo sconto lo rifà
Acquisti o il titolare). Correzioni A e B: il RAPPRESENTANTE (anche titolare "come")
non cambia totale_imponibile con un update diretto, con o senza sconto
(42501; la policy di sql/10 glielo lasciava fino a 3.000 €), salvo dentro
salva_preventivo_extra_rappresentante di sql/56 (PG_CONTEXT); né collega a
mano il PDF per il cliente (preventivo_cliente_pdf_*: solo
registra_pdf_preventivo_cliente e le RPC di sql/56). Correzione F:
prezzi_contratto_cliente (sql/44) ridefinita: con lo sconto sul preventivo
del contratto prezzo_unitario delle voci scontato per voce (prezzo_listino
= quello delle voci, preventivo.sconto_perc), rollback = versione di sql/44.
js/18: importoScontatoPreventivo (centesimi interi, formula del database),
riga "🏷️ Con lo sconto del X%" (imponibile e margine) nell'editor delle
voci, anticipo controllato sul totale scontato; senza sql/258 (dopo il
rollback) con sconto_perc > 0 rimasto sui preventivi con l'esito scrive il
totale già scontato (nota G del -ROLLBACK). Soglia 3.000 € (D14): aggancio sul posto in
preventivi_blocca_3k_rappresentante (non blocca l'update fatto dentro la RPC,
segno toli.sconto_preventivo); il resto invariato. Regola storage NUOVA
preventivi_documenti_cliente_sconto (il rappresentante carica il PDF rifatto
dei suoi preventivi inviati a lui, senza PDF esterno del titolare, solo con
il nome del prefisso dello sconto attuale, .pdf). Nel sito (js/69-sconto-rappresentante.js,
caricato dopo js/68 e prima di js/19): in "I miei preventivi" (js/13
segnaposto .sconto-rapp + caricaScontiRappresentante) totale, "🏷️ Applica
uno sconto" / "✏️ Cambia lo sconto", la propria motivazione, "⚠️ Il PDF non ha
ancora lo sconto" con "📄 Rifai il PDF"; finestra m-sconto-rappresentante
(id scr-: percentuale con la virgola, anteprima con IVA, motivazione,
"Togli lo sconto", "💾 Applica e rifai il PDF" = RPC + dati_pdf +
generaPreventivoClientePDF(datiEsterni) + upload + registra_pdf); scheda del
preventivo (js/18 segnaposto pvd-sconto + caricaScontoPreventivoDettaglio):
percentuale, totali, chi e quando per chi legge il preventivo, motivazione e
"▸ Tutti i cambi" solo al titolare, che applica lo sconto anche da lì. PDF del
cliente (js/18 generaPreventivoClientePDF, legge sconto_perc che c'è già):
"Totale voci", "Sconto N%", "Imponibile scontato", IVA e totale sullo
scontato; mai la motivazione. SCELTE DA CONFERMARE DA TOLI: sconto solo prima
dell'esito anche per il titolare; lo sconto resta se il preventivo torna in
bozza (Rinvio ad Acquisti) e si rimette sul nuovo totale; con il PDF esterno
del titolare lo sconto lo mette lui; nessun avviso al titolare per gli
sconti; nessun tetto (F16.1, F16.42); il database non blocca l'accettazione
con un PDF vecchio (solo l'avviso nel sito). SCELTE DICHIARATE dopo il secondo controllo: il
CONTENUTO del PDF non è verificato dal database (solo cartella, nome legato
allo sconto, data di caricamento, sconto in corso); preventivo cancellato
(una bozza, dal commerciale autore o dal titolare): lo storico dello sconto
segue a cascata, ma la motivazione resta nel registro delle azioni (riga
"cancellazione" di preventivi_sconti, lettura del titolare): così Acquisti
cancella ancora le sue bozze dopo un rinvio. Guide info-rap-34, info-tit-32,
info-com-23. Prove: sql/258-sconto-rappresentante-PROVA.sql (solo database di
prova, nel Postgres locale con -U supabase_admin per lo Storage finto,
rollback: 1,5% senza motivo, 5% senza motivo rifiutato e con motivo, decimali,
altro rappresentante, Acquisti, segreteria, tecnico, titolare "come"
Acquisti rifiutati; motivazione illeggibile ad Acquisti, segreteria,
contabile, tecnico, altro rappresentante; scritture dirette rifiutate;
voci risalvate; titolare "come" rappresentante; PDF; anon; preventivo nuovo
senza sconto; commessa e fattura finale a 9.600 €; anticipo 30% di 9.000 =
2.700 €; dopo l'esito bloccato; correzioni dell'11/11: A 3.200 → 2.880 e
totale 1.000 da console rifiutato anche "come", B 2.500 senza sconto → 1.200
rifiutato, note, rinvio sql/57 e rifiuto sql/22 ammessi, C PDF con un altro
nome, caricato prima dello sconto o collegato a mano rifiutati e regola dei
file con lo Storage finto, D voci 900 con il 10% → 810, E 3 x 333,335 → 900,01
uguale tra trigger e RPC e dopo l'esito, F prezzi del contratto al 96%,
annulla_leggi_riga e motore_leggi_riga revocate come in produzione e
registro delle azioni senza motivazioni per Acquisti, segreteria, contabile,
altro rappresentante); test/sconto-rappresentante.spec.js (Chrome
headless, rappresentante a 390 px: 1,5% e 5% con PDF rifatto e caricato,
console di Acquisti e segreteria, console del rappresentante con totale e PDF
a mano rifiutati, scheda del titolare e di Acquisti;
SCONTO_SENZA_SQL=1 dopo il rollback); matrice TUTTO OK (anche
MATRICE_AGITO_COME=1; 10 righe nuove); smoke TUTTO OK con e senza sql/258;
rollback provato (schema identico; i preventivi senza esito tornano al totale
delle voci). Senza sql/258: nessun riquadro, nessun errore (una chiamata RPC
404).
Dopo sql/259 (fonte del rilievo automatica, richiesta di Erika dell'11/11,
scelta 1, numero fuori piano; ESEGUITO l'11/11 dal server MCP (backup pre259-261, controllo in regola): backup, anteprima in fondo al file,
259-fonte-rilievo-automatica.sql (senza parole di cancellazione, server MCP),
controllo in fondo; nessun -REGISTRO-CANCELLAZIONI, matrice invariata;
richiede 07, 71, 79, si ferma senza; il sito si pubblica prima o dopo):
ridefinisce SOLO trg_progetti_tecnici_fonti (create or replace, permessi NON
toccati: in produzione la funzione ha i grant di default ad anon e
authenticated, il rollback la rimette identica, testo di produzione senza
commenti preso dal backup). All'invio da bozza o da integrare verso
in_verifica_tecnica, inviato_a_commerciale, pronto_per_preventivo (o progetto
creato già inviato dal rappresentante) una fonte_rilievo vuota diventa
'sopralluogo_toli' (BEFORE, per ogni utente del sito; editor senza fonte
automatica) invece del 22023. Restano: il blocco delle FONTI DEI DATI
NORMATIVI (trg_progetti_tecnici_schede_fonti e il controllo nel trigger,
decisione a parte di Erika), chi scrive la fonte a mano (rappresentante,
ingegnere, titolare; 42501 per gli altri, controllato prima del valore
automatico), fonti_mancanti_progetto (dice ancora "manca la fonte del rilievo":
il sito la ignora per il rappresentante). Ordine dei BEFORE su
progetti_tecnici: _fonti, _invio_completo, _invio_foto_video, _smistamento
(foto_video_mancanti_progetto rilegge la tabella: vuoto e sopralluogo_toli
chiedono le stesse foto); smista_progetto di sql/83 passa dallo stesso
trigger. CHI E QUANDO: nessuna colonna nuova, il registro delle azioni di
sql/67 scrive fonte_rilievo null → sopralluogo_toli con chi invia (con "Entra
come" il titolare reale e agito_come_*), quando = invio. Segno nel codice
v_versione 'sql/259' (i commenti si perdono dal server MCP). SITO (vale con e
senza sql/259; richiesta di Erika dell'11/11 con sql/260, che spegne le
regole di smistamento): per ROLE === 'rappresentante' (anche "Entra come")
il progetto tecnico torna come prima del 06/11: js/17 niente campo "Fonte del
rilievo" nella finestra (mostraFonteRilievoProgetto, non si manda) né riga
"Fonte del rilievo" in progetto-detail (nascosta); js/56 niente "📐 Fonte del
rilievo" nel motore (htmlFonteRilievoMotore), niente "📝 Compila una scheda
di rilievo" (msm-apri) né "📋 Blocco comune" (msm-comune) nel tab Rilievi
tecnici (disegnaApriMotoreProgetto); le schede già salvate restano leggibili
nel tab, le posizioni P-xx delle schede salvate restano modificabili (js/66
invariato), le anteprime delle foto della finestra del progetto restano
(mp-file-selezionati). SCELTA SOLO DEL SITO: le policy di sql/77 sulle schede
del rappresentante restano (apriSchedaMotore funziona ancora da console).
controllaFontiPrimaDellInvio (js/56, chiamata da inviaProgettoAUfficioTecnico,
inviaProgettoAlCommerciale, inviaProgettoConSmistamento) per il rappresentante
ignora la riga fonte_rilievo e, se manca, scrive lei
fonte_rilievo='sopralluogo_toli' (mettiFonteRilievoAutomatica, update del
progetto in bozza/da integrare permesso dalla policy e da sql/79) prima
dell'invio: così l'invio passa anche senza sql/259. Restano i blocchi dei
dati normativi, dati del prezzo e foto delle schede già salvate (un progetto
senza schede chiede solo titolo, tipologia, descrizione e allegati, come prima
del 06/11). Ingegnere e titolare come prima. Guide info-rap-25..33 adattate
(26 schede all'ingegnere, 28 fonte automatica, 29 cosa serve all'invio, 30
foto del progetto, 33 due bottoni), note in info-ing e info-tit (catalogo e
fonti); info-rap-35 (F15.15) non toccata. LIMITE: un dato normativo senza
fonte in una scheda salvata dal rappresentante prima ferma il suo invio e lui
non apre più il motore: deve farlo l'ingegnere o il titolare. Prove:
sql/259-fonte-rilievo-automatica-PROVA.sql (solo database di prova,
rollback: rappresentante e titolare "come" rappresentante inviano senza fonte
→ sopralluogo_toli con il registro, titolare da da_integrare, progetto creato
già inviato, porta REI 60 senza fonte del dato bloccata (fonte resta vuota),
RPC invariata, ingegnere e titolare scrivono la fonte, Acquisti rifiutato,
fonte già indicata invariata, editor senza fonte, smista_progetto con le
regole accese); 79-PROVA aggiornato (con 259 aspetta il blocco dei dati
normativi); test/progetto-rappresentante.spec.js NUOVO (rappresentante a 390
px, regole di smistamento spente come dopo sql/260: titolo, tipologia,
descrizione e foto con l'anteprima, niente fonte né riquadri delle schede,
"🔧 Invia a ufficio tecnico" e "📤 Invia ad Acquisti"); motore-schede-fonti,
smoke, foto-video, smistamento-famiglie, migrazione-progetti-aperti,
motore-schede, motore-schede-protezioni, blocco-comune aggiornati (apriMotore
del rappresentante: riquadro assente, scheda aperta con apriSchedaMotore;
404 voluti di sql/85 e 258 ignorati); smoke TUTTO OK con e senza sql/259;
matrice invariata; rollback provato (schema identico con pg_dump).
Dopo sql/260 (spegni lo smistamento, richiesta di Erika dell'11/11, ESEGUITO
l'11/11 dal server MCP, backup pre260, controllo in regola: regole attive 0,
smistamento_attivo false, 3 righe 'disattivata' nel registro
regole_smistamento_storico): le regole di sql/83 sono SPENTE, il rappresentante
ha di nuovo "🔧 Invia a ufficio tecnico" e "📤 Invia ad Acquisti" (decide lui);
si riaccendono da Impostazioni > 🚦 Regole di smistamento (▶️ Riattiva). Lo
smistamento automatico era la decisione T2 di Toli: spento su richiesta di Erika.
REGOLA DI ERIKA (11/11): le funzioni esistenti sono volute; solo miglioramenti,
mai cambiare flussi, bottoni o obblighi di un ruolo senza chiederle prima.
Dopo sql/261 (invio del rappresentante libero, richiesta di Erika dell'11/11:
flusso come prima del 06/11, commit 449208b; numero fuori piano; ESEGUITO l'11/11 dal server MCP dopo sql/259 (backup pre259-261, controllo in regola):
backup, anteprima in fondo al file, 261-invio-rappresentante-libero.sql (senza
parole di cancellazione, server MCP), controllo in fondo; nessun
-REGISTRO-CANCELLAZIONI, matrice invariata; richiede 07, 71, 79, 82-blocco,
82-foto-video, si ferma senza; ORDINE CON sql/259 QUALUNQUE: 261 dopo 259
aggancia la funzione di 259, 259 dopo 261 rimette da solo l'aggancio di 261
(blocco in fondo a 259 e al suo -ROLLBACK); il sito si pubblica prima o
dopo). SCELTA b (indicazione di Erika dell'11/11): i tre blocchi dell'invio
da bozza o da integrare NON scattano quando ruolo_corrente() = 'rappresentante'
(anche il titolare "Entra come" un rappresentante); per ingegnere, titolare,
Acquisti e gli altri tutto come prima, la parte dell'ingegnere non cambia.
I tre blocchi: dati normativi senza fonte (trg_progetti_tecnici_fonti di sql/79
o 259: AGGANCIO SUL POSTO con pg_get_functiondef + replace, la riga "if tg_op =
'UPDATE' then" diventa "... and v_ruolo is distinct from 'rappresentante'
then"; si ferma se il testo non c'è una volta sola), dati del prezzo
(trg_progetti_tecnici_invio_completo di sql/82) e foto e video
(trg_progetti_tecnici_invio_foto_video di sql/82-foto-video): create or
replace con il testo di produzione + la condizione + v_versione 'sql/261',
commenti delle funzioni aggiornati. La fonte del rilievo la toglie sql/259 (non
duplicata). Restano: chi scrive fonti e fonte del rilievo, "ingegnere TOLI"
solo ingegnere e titolare, impronta dei file, foto doppie, tipi dei file,
controlli dei valori di sql/78, le RPC fonti_mancanti_progetto,
controlli_invio_progetto, foto_video_mancanti_progetto; smista_progetto di
sql/83 (regole spente da sql/260) passa dagli stessi trigger: anche lì il
rappresentante non è fermato. Rollback: le due funzioni con il testo esatto
del backup 2026-11-11-pre260 e i loro commenti, l'aggancio tolto con il
replace al contrario (testo esatto di 79 o 259). SITO (vale con e senza
sql/261): js/56 controllaFontiPrimaDellInvio, controllaDatiPrimaDellInvio,
controllaFotoVideoPrimaDellInvio restituiscono true per ROLE ===
'rappresentante' (nessun elenco, nessun blocco; per ingegnere e titolare come
prima, testi invariati); preparaInvioRappresentante (js/56) scrive la fonte
del rilievo 'sopralluogo_toli' con mettiFonteRilievoAutomatica DOPO la
conferma dell'invio e dopo il controllo dell'allegato (js/17
inviaProgettoAUfficioTecnico e inviaProgettoAlCommerciale; prima la scriveva
prima della conferma); messaggioInvioBloccatoRappresentante (js/56, usata dagli
errori dell'invio di js/17 e da testoErroreSchedaMotore, quindi anche da
js/67): senza sql/261 un 22023 "Invio bloccato..." al rappresentante diventa
"Il progetto non si può ancora inviare: le schede di rilievo non sono
complete. Chiedi all'ingegnere di completare la scheda." (niente rimandi a
"📝 Compila la scheda"). js/67 NON toccato: con le regole accese (l'invio passa da
inviaProgettoConSmistamento) controllaFontiPrimaDellInvio per il
rappresentante scrive la fonte del rilievo come prima (prima della conferma
dello smistamento), così senza sql/259 smista_progetto non si ferma.
Per il rappresentante l'invio chiede solo titolo, tipologia, descrizione
(salvaProgetto) e almeno un allegato, come in 449208b. Guide info-rap-10, 28,
29, 30, 33 (decide lui ingegnere o Acquisti, basta una foto, nessun altro
blocco); guide dell'ingegnere NON toccate. Prove:
sql/261-invio-rappresentante-libero-PROVA.sql (solo database di prova,
rollback: rappresentante e titolare "come" rappresentante da bozza e da
integrare verso ingegnere e Acquisti con una scheda porte REI senza foto, senza
dati del prezzo e REI 60 senza fonte; ingegnere "Richiedi integrazione" e
verso Acquisti con salva_esito_verifica; titolare fermato da ciascuno dei tre
blocchi; "ingegnere TOLI" del rappresentante, foto doppia, file senza impronta
rifiutati; fonte del rilievo vuota con e senza 259; editor; smista_progetto con
le regole accese); 259-PROVA adattato (con 261 il blocco dei dati normativi si
prova con il titolare); 79-, 82-blocco- e 82-foto-video-PROVA valgono SOLO
senza sql/261 (si fermano con il messaggio); controllo in fondo a 259
corretto (con sql/85 c'è trg_progetti_tecnici_appuntamento prima di _fonti: si
controlla solo che _fonti venga prima di _invio_completo, _invio_foto_video e
_smistamento); test/progetto-rappresentante.spec.js esteso (ingegnere compila
senza foto → Richiedi integrazione → il rappresentante rinvia, con e senza
sql/261; con "Annulla" alla conferma la fonte del rilievo resta vuota;
senza allegati il sito lo ferma; barra "🔍 Cerca" della pagina Progetti del
rappresentante: solo le schede con le parole scritte); motore-schede-fonti,
foto-video, blocco-comune (ora con le regole di smistamento spente come dopo
sql/260) adattati: riconoscono da soli se sql/261 c'è; tutti TUTTO OK con e
senza sql/261, smoke TUTTO OK con e senza; matrice uguale con e senza
sql/261; rollback provato in tutti gli ordini con 259 (schema identico con
pg_dump). Nello stesso commit: barra "🔍 Cerca" nella pagina Progetti
(index.html cerca-prev-progetti, js/18 PAGINE_CERCA_PREVENTIVI con 'progetti'
e il testo "N progetti trovati"), richiesta di Erika dell'11/11.
Dopo sql/263 (campi nuovi di vernice intumescente e porte REI, richiesta di
Erika del 12/11, numero fuori piano; ESEGUITO il 12/11 (backup pre88-265, controllo in regola) con "CONFERMATO DA TOLI:
sql/263": backup, anteprima in fondo al file, 263-campi-vernice-porte-rei.sql
(senza parole di cancellazione, server MCP), controllo in fondo; nessun
-REGISTRO-CANCELLAZIONI, matrice invariata; richiede 71, 75, 78, 81,
82-blocco, si ferma senza; il sito si pubblica prima o dopo). Solo dati del
catalogo + una funzione: campi NUOVI (menu, facoltativi, base, non per
posizione) vernice materiale_supporto (5), tipo_protezione (7), rivestimento
(15), porte REI funzionamento (42), dispositivo_sgancio (44),
collegato_rilevazione (46, "Da definire" non ferma: non servono al prezzo);
voci in fondo: elemento + capriata, stato_supporto + legno_grezzo,
legno_trattato, legno_degradato, calcestruzzo_integro,
calcestruzzo_da_ripristinare; profilo solo etichetta "Tipo e dimensione della
sezione (metallo o legno)". QUANTITÀ DELLA VERNICE, "basta uno dei tre":
superficie serve_al_prezzo = false e controlli_invio_progetto (sql/82)
ridefinita (testo di produzione backup pre88 + blocco "sql/263"; il file si
ferma se il corpo in produzione ha un'altra impronta md5) con la regola
"almeno uno tra numero_elementi, sviluppo_lineare, superficie" (stesse regole
di problema_valore_invio; vuoti nella scheda e almeno uno in ogni posizione
attiva = va bene; vale solo se nessuno dei tre serve al prezzo da solo),
riga campo "numero_elementi,sviluppo_lineare,superficie", motivo "Indica
almeno uno tra numero di elementi, sviluppo lineare e superficie".
trg_progetti_tecnici_invio_completo (sql/261) NON toccato: il rappresentante
resta libero, ingegnere e titolare fermati solo senza nessuno dei tre (blocco
più stretto di prima), altre lavorazioni invariate. Nel sito (js/56, vale
anche senza il file: senza sql/263 superficie è ancora obbligatoria e il
gruppo non scatta) GRUPPI_ALMENO_UNO_MOTORE, gruppiAlmenoUnoMotore,
gruppoCompilatoMotore (gemelle): "* (basta uno tra ...)" sui tre campi,
"Per il preventivo mancano: Quantità (...)" in obbligatoriMancantiMotore, riga
in controlliInvioProgettoSito. Guida info-ing-31 (e info-ing-24). Prove:
sql/263-campi-vernice-porte-rei-PROVA.sql (solo database di prova, rollback:
campi e voci, valori vecchi e nuovi del rappresentante e valore inventato
rifiutato, rappresentante e titolare "come" liberi, titolare fermato senza
nessuno dei tre e non con il solo numero, non noto definitiva/indicativa, "da
verificare", posizioni, porte REI con "Da definire" inviata, tutti i progetti
uguali alla versione di sql/82 tranne il gruppo); test/campi-vernice-porte-
rei.spec.js (ingegnere a 390 px: legno, capriata, solo numero degli elementi,
salva e invia; porta REI con sgancio e rilevazione Sì nel preventivo, nella
copia di Acquisti e nel PDF delle schede; CAMPI_SENZA_SQL=1 dopo il
rollback); motore-schede, pdf-schede-tecniche, progetto-rappresentante, smoke
TUTTO OK con e senza; rollback provato (schema identico con pg_dump; i 6 campi
restano "tolti"). NOTA: 81-PROVA conta 3 obbligatori della vernice: dopo
sql/263 sono 2 (vale solo prima). SCELTE DICHIARATE: etichetta del profilo
cambiata solo se è ancora quella di sql/81; il rollback toglie dai menu le 6
voci anche se fossero state aggiunte a mano.
Dopo sql/91 (F15.21 proposte di nuovi campi, approvata da Erika il 12/11 come
"solo un bottone in più per l'ingegnere più una lista per il titolare"; DA
ESEGUIRE: backup, anteprima in fondo al file, 91-proposte-nuovi-campi.sql
(senza parole di cancellazione, server MCP), 91-...-REGISTRO-CANCELLAZIONI.sql
dall'EDITOR, controllo in fondo al 91; richiede 07, 67, 71, 75, si ferma
senza; 78 facoltativo; il sito si pubblica prima o dopo). Tabella
lavorazioni_proposte_campi (vedi "Tabelle Supabase"). RPC del sito:
proposte_campi_attive() (true = il 91 c'è), proponi_campo_lavorazione(
p_lavorazione codice, p_etichetta, p_tipo, p_unita, p_valori, p_uso, p_nota)
(ingegnere e titolare; tipi numero, menu, si_no, testo, NON foto né elenco;
menu [{"valore","etichetta"}] senza doppioni né per valore né per etichetta;
uso a valle 3-500; stessa domanda già in attesa nella lavorazione = rifiuto;
max 30 in attesa per persona), approva_proposta_campo(p_id, p_etichetta,
p_codice, p_tipo, p_unita, p_valori, p_uso, p_livello) (SOLO titolare, anche
"Entra come" un altro ruolo = 42501; il titolare corregge tutto; codice nuovo
nella lavorazione anche tra i tolti, non riservato: stessa lista di
CODICI_RISERVATI_LAV di js/55; inserisce in lavorazioni_campi FACOLTATIVO
(obbligatorio false, quindi serve_al_prezzo false con sql/78: non ferma nessun
invio), livello base o ingegnere a scelta del titolare, non normativo, non per
posizione, attivo, ordine = il più alto della lavorazione + 10 (max 9999);
l'inserimento passa dal trigger di sql/75 e scrive il registro del catalogo),
rifiuta_proposta_campo(p_id, p_motivo) (SOLO titolare, motivo 3-500). Interna
proposta_campo_controlla. Registro delle azioni sulla tabella. REGOLA DI ERIKA:
nessun flusso, bottone, obbligo o blocco di prima cambia ("➕ Aggiungi campo"
del catalogo resta per titolare e ingegnere). Nel sito (js/55 in fondo,
F15.21; index.html): nel catalogo m-catalogo-lavorazioni, sotto "➕ Aggiungi
campo", riquadro cl-proposte (disegnaCatalogoLavorazioni avvolta): ingegnere
"➕ Proponi un campo" (cl-proponi-campo) e le sue proposte con lo stato e il
motivo del rifiuto; titolare le proposte in attesa della lavorazione con
"✅ Approva o rifiuta" e "📝 Tutte le proposte"; nella scheda del motore aperta
dall'INGEGNERE link "➕ Proponi un campo" (msm-proponi-campo, dopo msm-campi;
disegnaSchedaMotore di js/56 avvolta a DOMContentLoaded perché js/56 è caricato
dopo js/55); finestre m-proposte-campi (pce-: Da valutare / Tutte) e
m-proposta-campo (pcl-: modo proponi o decidi: lavorazione, domanda, tipo,
unità, risposte del menu, uso a valle, perché; per il titolare codice, chi lo
compila, motivo, "✖ Rifiuta", "✅ Approva e aggiungi"); Impostazioni > 📚
Catalogo lavorazioni: "📝 N proposte di campi da valutare" (si-proposte-campi,
mostraCatalogoLavorazioniImpostazioni avvolta); Cosa tocca a me del titolare
"📝 Proposte di campi da valutare" (fonte proposte-campi-titolare, apre
l'elenco). NON FATTI (indicazione di Erika): contatore nel report del venerdì
(non esiste ancora); "obbligatorio" proposto dall'ingegnere (il campo entra
sempre facoltativo); avviso all'ingegnere dell'esito (lo legge nel catalogo).
Guide info-ing-32, info-tit-37. Prove: sql/91-proposte-nuovi-campi-PROVA.sql
(solo database di prova, rollback: proposte di ingegnere e titolare, doppione,
foto, elenco, menu ripetuto o vuoto, uso a valle vuoto, lavorazione inventata,
Acquisti, rappresentante, tecnico, titolare "come" Acquisti, anon rifiutati;
letture per ruolo; insert, update e cancellazione diretti rifiutati;
approvazione di ingegnere, Acquisti, titolare "come" ingegnere rifiutata,
codice riservato, già usato, non valido, tipo foto, livello inventato;
approvato con le correzioni: facoltativo, non al prezzo, base, in fondo,
registro; livello ingegnere; rifiuto con motivo; cancellazione bloccata anche
dal proprietario); test/proposte-campi.spec.js (Chrome headless, database
locale: ingegnere a 390 px dal catalogo e dalla scheda del motore, titolare
approva e rifiuta, il campo compare in fondo alla scheda senza *, console di
ingegnere, Acquisti e titolare "come" ingegnere rifiutate;
PROPOSTE_SENZA_SQL=1 dopo il rollback); catalogo-lavorazioni TUTTO OK con
sql/91, smoke TUTTO OK con e senza; matrice TUTTO OK per la tabella nuova (anche
MATRICE_AGITO_COME=1); rollback provato (schema identico con pg_dump; i campi
approvati restano nel catalogo). Senza sql/91: nessun bottone, link o riga,
nessun errore (una chiamata RPC 404 per titolare e ingegnere).
Dopo sql/264 (oggetto e nota prima della tabella dei prezzi, richiesta di Erika
del 12/11, fuori piano, + computo dell'ingegnere, stessa richiesta del 12/11 nello
STESSO file; ESEGUITO il 12/11 (backup pre88-265, controllo in regola) con "CONFERMATO DA TOLI: sql/264": backup,
anteprima in fondo al file, 264-preventivo-oggetto-nota.sql DALL'EDITOR SQL (con
il computo contiene "for delete" nelle regole dei file: il server MCP lo
rifiuta), controllo in fondo (Claude); nessun -REGISTRO-CANCELLAZIONI;
richiede 07, 10, 25, 71, 258, si ferma senza; il sito si pubblica prima o dopo).
preventivi.oggetto e nota_introduttiva (vedi "Tabelle Supabase"). Trigger NUOVO
trg_preventivi_oggetto_nota (BEFORE INSERT OR UPDATE OF le due colonne: spazi
tolti, vuoto = null; dopo l'esito, old.stato in_attesa_anticipo, accettato,
rifiutato, 42501 per ogni utente del sito tranne il titolare, anche "come";
editor libero). Policy, trigger di sql/25, sql/258 (trg_preventivi_00_sconto) e
dei 3.000 € NON toccati: prima dell'esito li scrive chi scrive il preventivo
(Acquisti, titolare, rappresentante sui suoi fino a 3.000 €, come le note). Il
registro delle azioni li registra da solo. dati_pdf_preventivo_cliente (sql/258)
ridefinita = testo di produzione + 'oggetto' e 'nota_introduttiva' (permessi
uguali; rollback = testo esatto, md5 b942ded726b9430606910116963cf4d4). Nel sito
(js/18, nessun file nuovo): verificaOggettoNotaPreventivoDisponibile (legge
una riga con select * e guarda se la colonna c'è: nessuna richiesta in errore,
un 400 "does not exist" faceva fallire smoke e sconto-rappresentante), riquadro "🏷️ Oggetto e nota iniziale" sopra "💳
Modalità di pagamento" nell'editor di Acquisti e del titolare (pvv-oggetto,
pvv-nota-introduttiva, htmlOggettoNotaEditorPreventivo), salvati da "💾 Salva
preventivo" (eseguiSalvataggioVociPreventivo, solo con sql/264); PDF del
cliente (generaPreventivoClientePDF, anche con datiEsterni di js/69):
scriviOggettoNotaPdfPreventivo dopo i dati del cliente e prima della tabella,
"Oggetto: ..." in grassetto e la nota, solo se compilati (vuoti = PDF identico).
La sezione "Note" in fondo NON cambia. NON FATTO (dichiarato): il preventivo
integrativo del rappresentante (js/53, salva_preventivo_extra_rappresentante di
sql/56): servirebbe una firma nuova della RPC o toglierla (drop); il suo PDF resta
come prima. Guide info-com-25 (e info-com-4), info-tit-39. Prove:
sql/264-preventivo-oggetto-nota-PROVA.sql (solo database di prova, rollback:
Acquisti scrive e svuota nella bozza, titolare, insert con i due campi; 201
caratteri, a capo nell'oggetto, 2001 nella nota rifiutati; rappresentante su
cliente non suo zero righe, sopra 3.000 € rifiutato, li legge e li trova in
dati_pdf_preventivo_cliente, altro rappresentante e Acquisti rifiutati; dopo
accettato/rifiutato/in attesa anticipo Acquisti, rappresentante, titolare
"come" Acquisti rifiutati, segreteria zero righe, titolare ammesso; registro
delle azioni); test/preventivo-oggetto-nota.spec.js (Chrome headless, database
locale: Acquisti compila e salva, PDF con cliente → Oggetto in grassetto →
nota → prima voce → Note, PDF con datiEsterni, campi vuoti = PDF uguale a
prima; senza sql/264 nessun campo, PDF uguale, nessuna richiesta in errore);
sconto-rappresentante e smoke TUTTO OK con e senza sql/264; matrice
uguale con e senza; rollback provato (schema identico con pg_dump). Senza
sql/264: nessun campo, nessun errore.
COMPUTO DELL'INGEGNERE (sql/264 esteso, richiesta di Erika del 12/11):
preventivi.computo_path e computo_nome (vedi "Tabelle Supabase"). Trigger
trg_preventivi_oggetto_nota esteso (BEFORE INSERT OR UPDATE OF oggetto,
nota_introduttiva, computo_path, computo_nome): percorso vuoto = null e nome
vuoto; nome vuoto con il percorso = nome del file del percorso; il computo lo
cambiano SOLO il titolare (anche "come") e Acquisti autore (commerciale_id =
utente_effettivo()): 42501 per gli altri, anche il rappresentante che la
policy di sql/10 lascia scrivere fino a 3.000 €; percorso di un altro
preventivo, fuori dalla cartella computo o con un'altra estensione = 22023 (il
vincolo resta per l'editor); con lo Storage il file deve esserci in
storage.objects (execute: senza Storage si salta); dopo l'esito solo il
titolare (42501). dati_pdf_preventivo_cliente con 'computo_path' e
'computo_nome' (l'aggancio di sql/265 sulle voci invariato, in ogni ordine).
REGOLE DEI FILE (solo con lo Storage), cartella <id>/computo/ del bucket
preventivi-documenti: le regole di sql/14 di produzione fanno già leggere
tutta la cartella del preventivo al titolare e ad Acquisti autore, al
rappresentante solo la cartella cliente; il caricamento non comprende
'computo'; l'eliminazione è di titolare e Acquisti autore in ogni stato.
NUOVE: preventivi_documenti_computo_lettura (titolare, Acquisti autore,
rappresentante del cliente, del preventivo o del progetto con il preventivo
inviato_a_rappresentante, inviato, in_attesa_anticipo, accettato, rifiutato,
scaduto; segreteria, tecnico e gli altri no), _caricamento (titolare e
Acquisti autore, prima dell'esito, un file .xlsx/.xls/.csv/.pdf direttamente
nella cartella; niente update: nessuna sovrascrittura), _eliminazione
(stessi, prima dell'esito; titolare sempre) e _dopo_esito (RESTRITTIVA per
delete, la PRIMA restrittiva su storage.objects: vale solo per la cartella
computo del bucket, ogni altro file risponde vero; dopo l'esito il computo lo
toglie solo il titolare). Rollback: toglie le 4 regole (i file caricati
restano nel bucket), le due colonne e rimette il resto come prima. Nel sito
(js/18): verificaOggettoNotaPreventivoDisponibile guarda anche computo_path
dalla stessa riga (verificaComputoPreventivoDisponibile, nessuna richiesta in
errore); nell'editor di Acquisti e del titolare, tra Oggetto e nota, il
riquadro pvv-computo "📐 Computo (facoltativo)" (htmlComputoEditorPreventivo,
input nascosto pvv-computo-file) con "📎 Carica Excel o PDF", poi "🔁
Sostituisci" e "✖ Togli" (caricaComputoPreventivo, togliComputoPreventivo):
SCELTA, il file si carica e si collega SUBITO (upload upsert false in
<id>/computo/<ora>_<nome>, update delle due colonne, se l'update fallisce il
file si toglie; sostituendo o togliendo il file di prima si toglie dallo
Storage), non con "💾 Salva preventivo" (che non manda le due colonne);
bottoni solo a titolare e Acquisti autore, dopo l'esito solo il titolare
(bloccaEditorVociPreventivo li nasconde come gli altri). PDF del cliente
(generaPreventivoClientePDF, anche con datiEsterni di js/69; js/53 non ha
computo): leggiComputoPerPdfPreventivo (download dal bucket) → Excel: primo
foglio con XLSX.utils.sheet_to_json raw false (valori formattati della
libreria: 12.5, non 12,5), righe e celle vuote in fondo tolte, max 300 righe
(oltre: avviso nel sito e riga in corsivo nel PDF), oltre 10 colonne avviso
nel sito ma PDF fatto; scriviComputoExcelPdfPreventivo (titolo "Computo",
autoTable a 178 mm, prima riga = intestazione, carattere da 8 a 4,5 secondo le
colonne, testi puliti con pulisciTestoPDF di js/00) DOPO "Oggetto:" e PRIMA
della nota (scriviOggettoNotaPdfPreventivo con il parametro
traOggettoENota). PDF (dal 12/11, segnalazione di Erika): nello STESSO punto
dell'Excel, ogni pagina disegnata con pdf.js 3.11.174 di cdnjs
(caricaLibreriaPdfJs di js/00, solo quando serve) su un canvas a circa 2x
(max 2000 px), margini bianchi tagliati e inserita con doc.addImage
(immaginiComputoPdfPreventivo, scriviComputoPdfImmaginiPreventivo: larga al
massimo 178 mm, mai oltre la scala 1:1, pagina nuova come le altre se non c'è
posto, rimpicciolita se più alta di una pagina), niente pagine a sé né pdf-lib;
PDF illeggibile o pdf.js non caricato = PDF non generato con il motivo; prova
test/preventivo-computo.spec.js (A4 orizzontale con tabellina 7 x 7).
Il piè di pagina del preventivo ("approvazione specifica delle clausole",
"Documento generato il ...", nessun numero di pagina) resta sulle pagine del
preventivo, non su quelle del computo. Computo che non si scarica o non si
legge (PDF protetto) = PDF NON generato con il motivo. Senza computo il PDF è
identico a prima. Guide info-com-27, info-tit-41, riga in info-rap-34. Prove:
sql/264-preventivo-oggetto-nota-PROVA.sql sezione 6 (con la tabella finta
storage.objects con RLS creata con -U supabase_admin PRIMA di sql/264, come
la PROVA di sql/258; lo schema storage dell'immagine locale NON si tocca, alla
fine si toglie solo la tabella): Acquisti carica e collega, .exe,
sottocartella, rappresentante e segreteria che caricano rifiutati, percorso di
un altro preventivo, fuori cartella, .docx, file non caricato rifiutati,
rappresentante e titolare "come" rappresentante che collegano rifiutati,
titolare "come" Acquisti ammesso, togli, rappresentante legge il file inviato
e lo trova in dati_pdf, altro rappresentante, tecnico e segreteria no, dopo
l'esito Acquisti non cambia, non toglie, non carica, titolare sì, la
restrittiva non tocca un file fornitori; 102 controlli);
test/preventivo-computo.spec.js (Chrome headless, database locale, Storage
finto in memoria: Acquisti carica un Excel generato con xlsx (3 colonne, 5
righe) → PDF con Oggetto → tabella → nota → prima voce, secondo foglio no;
Sostituisci con un PDF di 2 pagine → pagine 2 e 3 del computo, prezzi a
pagina 4, file di prima tolto; Togli → PDF uguale a quello senza computo; il
rappresentante a 390 px applica il 5% e "Rifai il PDF" con il computo; senza
sql/264 nessun riquadro, COMPUTO_SENZA_SQL=1); ordini 264, 264+265, 265 poi
264 e rollback in ogni ordine: schema identico con pg_dump.
Dopo sql/265 ("Quantità x UM" nelle voci del preventivo, richiesta di Erika del
12/11, fuori piano; ESEGUITO il 12/11 (backup pre88-265, controllo in regola) con "CONFERMATO DA TOLI: sql/265": backup,
anteprima in fondo al file, 265-voci-quantita-um.sql (senza parole di
cancellazione, server MCP), controllo in fondo; nessun -REGISTRO-CANCELLAZIONI,
matrice invariata; richiede 07, 25, 71, 258, si ferma senza; ORDINE CON sql/264
QUALUNQUE; il sito si pubblica prima o dopo). preventivi_voci.quantita_um: TESTO
LIBERO facoltativo ("rimangono campi liberi": "2,5", "12 m²", "circa 30"), max
50, una riga (vincolo preventivi_voci_quantita_um_check), NESSUN CALCOLO: il
totale della riga resta quantita × prezzo_unitario, come costo, margine,
totali, sconto, commessa e fatture. Trigger NUOVO trg_preventivi_voci_quantita_um
(BEFORE INSERT OR UPDATE OF quantita_um: spazi tolti, vuoto = null; dopo l'esito
42501 per ogni utente del sito tranne il titolare, anche "come": serve perché
trg_preventivi_voci_blocco di sql/25 confronta solo le sue 8 colonne e non si
tocca). dati_pdf_preventivo_cliente (sql/258 e 264): AGGANCIO SUL POSTO
(pg_get_functiondef + replace di "'quantita', v.quantita," con in più
'quantita_um', si ferma se il pezzo non c'è una volta sola); sql/264 e il suo
-ROLLBACK, se arrivano dopo, rimettono da soli l'aggancio (blocco 4 in fondo);
il -ROLLBACK di 265 fa il replace al contrario. NON toccate: sql/56 (le voci del
preventivo integrativo del rappresentante nascono senza, colonna vuota nel
PDF), scheda_cantiere_commessa, voci_lavori_extra_commessa, prezzi del
contratto, ordini; nessuna funzione copia le voci tra preventivi. Nel sito
(js/18): verificaQuantitaUmVociDisponibile (righe lette con select * o una voce
leggibile: nessuna richiesta in errore senza sql/265), campo "Quantità x UM"
(.pvv-quantita-um, input di testo, niente virgola automatica) accanto a "Unità
di misura" (riga a 3 colonne .fr.fr3, sul telefono una), salvato con "💾 Salva
preventivo" solo con sql/265; "Quantità" diventa "Quantità (pz)"; PDF del
cliente (generaPreventivoClientePDF, anche con datiEsterni di js/53 e js/69)
colonne "Q.tà (pz)" e "Q.tà x UM" (testo così com'è, vuota se manca), larghezze
58/19/14/21/33/33 mm. Nello stesso giro (richiesta di Erika del 12/11, vale
senza SQL): Quantità (pz), Costo unitario interno e Prezzo unitario cliente a 0
o vuoti si vedono VUOTI nei campi (campoNumeroVocePreventivo, anche all'uscita
dal campo); valore salvato, calcoli, totali, margine e PDF come prima (0,00);
la voce nuova propone ancora quantità 1. Guide info-com-26 (e info-com-4),
info-tit-40. Prove: sql/265-voci-quantita-um-PROVA.sql (solo database di prova,
rollback: Acquisti salva '2,5' con spazi tolti, voce nuova, vuoto = null, 50
caratteri sì, 51 e a capo rifiutati, totale 300 invariato, il rappresentante la
trova in dati_pdf_preventivo_cliente e un altro no, dopo accettato/rifiutato/in
attesa anticipo Acquisti e titolare "come" Acquisti rifiutati, riscrittura
uguale ammessa, titolare ammesso, rappresentante zero righe, registro delle
azioni); provati gli ordini solo 265, 264 poi 265, 265 poi 264 e i rollback in
entrambi gli ordini (schema identico con pg_dump); test/voci-quantita-um.spec.js
(Chrome headless, database locale, con e senza sql/265: campi vuoti invece di
0,00 anche dopo l'uscita dal campo, voce nuova 1, m³ 3 pz 100 € "2,5" = 300,
salvate, PDF con le due colonne, voce senza = colonna vuota, dati esterni "12
m²"); preventivo-oggetto-nota, sconto-rappresentante e smoke TUTTO OK con
264+265 e senza. Senza sql/265: nessun campo "Quantità x UM", nessun errore.
Dopo sql/93 (F16.2 catalogo stabile: pulizia e import senza cancellazione,
approvata da Erika il 13/11: "l'import aggiorna i prodotti con lo stesso
codice, aggiunge i nuovi e mette non attivo quelli che mancano, SENZA
cancellarli; i bottoni restano gli stessi"). DA ESEGUIRE con "CONFERMATO DA
TOLI: sql/93": backup, ANTEPRIMA in fondo al file (doppioni "a meno di
maiuscole e spazi" e codici vuoti con le righe di ddt_righe e fatture_righe
che li usano, solo codici e conteggi; atteso nessuna riga: nel backup
pre88-265 1.364 prodotti, 0 doppioni, 0 vuoti), 93-catalogo-stabile-pulizia-
import-senza.sql DALL'EDITOR SQL (contiene "before delete": il server MCP lo
rifiuta), controllo in fondo; nessun -REGISTRO-CANCELLAZIONI (il registro
delle azioni con le cancellazioni è nel file); richiede 07, 71, si ferma
senza; 67 facoltativo; il sito si pubblica prima o dopo. Il file SI FERMA
con l'elenco dei codici doppi o con il numero dei codici vuoti (si decide
prima con Toli quale prodotto tenere; provato nel locale con 2 doppioni in
minuscolo). Nessuna RPC, nessuna policy cambiata (cat_modify: solo titolare,
informatico compreso). Fa: vincolo unico su codice se manca (in produzione
c'è già: prodotti_catalogo_codice_key; se lo crea il 93 il commento lo dice e
il rollback lo toglie), indice unico prodotti_catalogo_codice_normalizzato_unico
su upper(btrim(codice)), vincolo prodotti_catalogo_codice_check (btrim(codice)
<> ''), trigger trg_prodotti_catalogo_niente_cancellazione (BEFORE DELETE,
security definer: per gli utenti del sito, utente_effettivo() non vuoto, un
prodotto usato in ddt_righe.prodotto_id non si cancella, 23503 "... mettilo
non attivo"; editor libero), trg_registro_azioni (sql/67) after insert,
update, delete su prodotti_catalogo, commento della tabella. ddt_righe.
prodotto_id non ha una chiave esterna; fatture_righe NON ha prodotto_id
(arriva al prodotto da ddt_id). NON FATTI (dichiarato: non servono all'import
stabile, prezzi e fasce rimandati con F16.3-F16.5): colonne tipo, um (c'era),
famiglia_lavoro, costo_ultimo(_il), prezzo_riferimento(_il); codici
provvisori di Acquisti (bottoni nuovi). SITO (js/14, vale con e senza sql/93
perché il vincolo unico c'è già): importaExcelCatalogo legge il file e
calcola i prezzi COME PRIMA (sconto, ×1,70/×1,85/×1,25, minimo 3 €), poi
importaCatalogoSenzaCancellare: (1) report dei codici ripetuti nel file (si
tiene la PRIMA riga, come faceva l'insert uno per uno) e delle righe con il
listino ma senza codice (saltate come prima), in un confirm: Annulla = nulla
cambia; (2) lettura id, codice, attivo dei prodotti a pagine da 1000
(leggiCodiciCatalogoEsistenti); un codice uguale a meno di maiuscole e spazi
usa il codice scritto nel database (stesso id); (3) upsert onConflict codice a
blocchi di 50 (attivo = true, aggiornato_il), un blocco in errore si rifà
riga per riga; (4) SOLO se tutto è entrato, i prodotti attivi assenti dal
file diventano attivo = false con update .in('id') a blocchi di 100 (mai
delete); messaggio "N aggiornati, N nuovi, N messi non attivo, N tornati
attivi". Richieste una alla volta (fila di js/01). loadCatalogo legge già
solo gli attivi: i non attivi spariscono da pagina Catalogo e ricerca DDT,
le righe dei DDT restano collegate. Bottoni, finestra e permessi
invariati (import solo titolare). SCELTA DICHIARATA: anche i prodotti
aggiunti a mano con "+ Aggiungi prodotto" e assenti dal file diventano non
attivi (prima venivano cancellati). Guide info-com-28, info-tit-42. Prove:
sql/93-catalogo-stabile-pulizia-import-senza-PROVA.sql (solo database di
prova, rollback, 22 controlli: upsert del titolare con lo stesso id due
volte, codice nuovo, assente non attivo, "prova93-a " in minuscolo 23505,
codice vuoto 23514, Acquisti, rappresentante e titolare "come" Acquisti
rifiutati 42501 o zero righe, prodotto usato in un DDT non cancellabile
23503, non usato sì, editor libero, registro delle azioni);
test/catalogo-stabile.spec.js (Chrome headless, database locale: titolare
importa dal bottone un Excel con tutto il catalogo, 1.367 righe, + prezzo
nuovo, codice ripetuto e riga senza codice: report, stessi id, prodotto tolto
non attivo e non cancellato, riga di DDT collegata; secondo import = id
identici; Annulla = nulla cambia; Acquisti a 390 px da console rifiutato;
con sql/93 cancellazione da console rifiutata; CATALOGO_SENZA_SQL=1 dopo il
rollback); smoke TUTTO OK con e senza sql/93; matrice uguale (errori di
fatture, fatture_righe, fatture_scadenze già presenti prima); rollback
provato (schema identico con pg_dump). Senza sql/93: import senza
cancellazione uguale, nessun errore.
Dopo sql/98 (F16.7 motore unico dei PDF da modello, REGOLA DI ERIKA del
13/11: nessun flusso, bottone, obbligo o PDF di oggi cambia; ESEGUITO il
13/11 con il -REGISTRO-CANCELLAZIONI (backup pre98, controllo in regola): backup, anteprima in fondo al file,
98-motore-unico-pdf-modello.sql (senza parole di cancellazione, server MCP),
98-...-REGISTRO-CANCELLAZIONI.sql dall'EDITOR, controllo in fondo al 98;
richiede 07, 67, 71, si ferma senza; il sito si pubblica prima o dopo).
Tabella modelli_pdf (vedi "Tabelle Supabase") con il modello di prova
'prova' (titolo DOCUMENTO DI PROVA, testi premessa e note_finali, rev. 1).
Trigger trg_modelli_pdf_prima (BEFORE INSERT OR UPDATE, security definer):
blocchi = elenco di oggetti chiave/etichetta/testo (chiave unica
^[a-z][a-z0-9_]{0,39}$, testo max 4.000), codice fisso anche dall'editor;
per gli utenti del sito (utente_effettivo() non vuoto) solo
ruolo_corrente() = 'titolare' (42501, anche "Entra come"), niente insert,
chiavi, etichette, nome, descrizione e attivo fissi; revisione +1, chi e
quando a ogni cambio di titolo o testi (editor = "Editor SQL"), invariata se
non cambia nulla. RPC del sito: modelli_pdf_attivi() (true = il 98 c'è; il
sito oggi legge direttamente la tabella), salva_testi_modello_pdf(p_codice,
p_titolo, p_testi jsonb {chiave: testo}) (SOLO titolare, informatico
compreso; chiave sconosciuta 22023, modello sconosciuto P0002; spazi in
fondo tolti; risponde {revisione, cambiato}). Registro delle azioni di
sql/67 sulla tabella. Matrice: 10 righe nuove (lettura sì per i 9 ruoli,
nessuna scrittura; anon no). NEL SITO: js/00 (in fondo, F16.7) il motore
unico SOLO PER I PDF NUOVI (POS, verbale di consegna, DiCo, moduli: i PDF
di prima non lo usano e restano identici): TOLI_PDF_AZIENDA,
intestazionePdfToli(doc, {dicitura, revisione}) (fascia verde come js/27 e
js/71, restituisce la y), piedePdfToli(doc, {sinistra}) (su ogni pagina:
modello e revisione, "Generato il", "Pagina N di M"), improntaSha256,
scaricaBlobPdf, registraModelloPdf(codice, {nome, titolo, testi
predefiniti, sezioni, leggiDati, nomeFile}) (sezioni: campi, testo =
testo fisso del modello, tabella con colonne e righe dai dati, allegati,
firme; le "tabelle da query" le fa leggiDati), unisciModelloPdf,
disegnaPdfDaModello, generaPdfDaModello(codice, contesto, {scarica}) →
{blob, impronta SHA-256 del file scaricato, revisione, nomeFile, modello}.
js/72-modelli-pdf.js (caricato prima di js/19): leggiModelliPdf (cache 60
s; senza sql/98 una lettura 404, poi più nulla), verificaModelliPdfDisponibili,
leggiModelloPdf (riga attiva per il generatore, null = testi predefiniti del
sito), modello 'prova' (campi, premessa, tabella dei modelli letta dal
database, allegati, note finali, firme; stessi testi del file SQL);
Impostazioni > "🧾 Modelli dei PDF" (si-modelli-pdf-card, loadImp di js/10,
solo titolare): modelli con revisione e chi/quando, "✏️ Cambia i testi"
(finestra m-modello-pdf, id mpdf-: titolo e un'area di testo per testo
fisso, "💾 Salva i testi", "🧪 PDF di prova" con l'impronta mostrata).
modelli_pdf in LETTURE_QUASI_FISSE di js/01. SCELTE DICHIARATE: in tabella
solo titolo e testi fissi (la struttura del documento, tabelle e campi è nel
codice del modulo, come deciso dal piano); nessun modello vero (POS, verbale,
DiCo) creato ora: li aggiunge il modulo che li usa con il suo sql/NN e i suoi
testi da far confermare a Toli; l'impronta è del file generato e la
restituisce il generatore (salvarla è compito del modulo che archivia il
documento: nessuna tabella dei PDF generati qui); lettura per tutti gli
utenti attivi (i testi non sono riservati). Guida info-tit-43. Prove:
sql/98-motore-unico-pdf-modello-PROVA.sql (solo database di prova, rollback:
letture dei 9 ruoli e anon rifiutato, titolare e informatico salvano con
revisione, chi e registro, stessi testi = revisione invariata, chiave e
modello sconosciuti, titolo vuoto, oltre 4.000, Acquisti, rappresentante,
segreteria, tecnico, ingegnere, titolare "come" Acquisti e anon rifiutati,
insert/update/cancellazione diretti rifiutati, codice fisso, editor libero
con "Editor SQL", chiave ripetuta, cancellazione bloccata anche dal
proprietario); test/modelli-pdf.spec.js (Chrome headless, database locale:
titolare in Impostazioni scarica il PDF di prova rev. 1 con impronta uguale
al file, cambia la premessa → rev. 2 e il PDF successivo ha il testo nuovo e
"Modello prova - rev. 2"; Acquisti a 390 px genera lo stesso PDF ma la
console gli rifiuta RPC e update; titolare "come" Acquisti rifiutato;
MODELLI_SENZA_SQL=1 dopo il rollback: "non ancora attivi", PDF con i testi
predefiniti, un solo 404 della tabella); pdf-schede-tecniche TUTTO OK; smoke
TUTTO OK con e senza sql/98 (senza: un 404 di modelli_pdf solo per titolare e
informatico in Impostazioni, come avviso); matrice: nessuna differenza per
modelli_pdf (restano gli errori già noti di fatture*); rollback provato
(schema identico con pg_dump). Senza sql/98: riquadro "non ancora attivo",
PDF di prova con i testi predefiniti, nessun PDF di prima cambia, nessun
errore.
Dopo sql/266 (scheda tecnica Cartellonistica, richiesta di Erika del 13/11,
fuori piano; ESEGUITO il 13/11 dal server MCP, backup 2026-11-13-pre98,
controllo in regola; rollback 266-...-ROLLBACK.sql = campi tolti e
lavorazione spenta): solo dati del catalogo, nessuna tabella o policy,
matrice invariata. Lavorazione 'cartellonistica' (famiglia presidi, ACCESA)
con 18 campi: tipo_intervento (unico serve al prezzo), materiale_cartelli,
formato_cartelli, un numero in pz per cartello della legenda delle
planimetrie (cartello_chiamata_soccorsi, _punto_raccolta, _uscita_emergenza,
_direzione_esodo, _quadro_elettrico, _sgancio_energia, _divieto_fumo,
_divieto_fiamme, _estintore, _estintore_carrellato), planimetria_evacuazione
(al posto di "Voi siete qui") con formato_planimetria e supporto_planimetria,
altri_cartelli, note_tecniche (ingegnere). Estintori: numero_carrellati_
esistenti (ordine 25) e numero_carrellati_installare (35), facoltativi; il
menu "carrellati" resta. Nel sito (js/56, nessun file nuovo):
ICONE_CARTELLI_MOTORE e iconaCartelloMotore (icona del cartello accanto al
campo, per codice); aggiungiBottoniLavorazioniVerifica (apriVerificaTecnica
avvolta): nella Verifica tecnica (contenitore mvt-bottoni-schede di
index.html) un bottone "Compila ..." per ogni lavorazione ATTIVA del catalogo
che non è tra le 7 di SCHEDE_VECCHIE_MOTORE né il blocco comune ("🪧 Compila
cartellonistica"), i 7 bottoni di prima invariati; lavorazioneNuovaCatalogo:
per queste lavorazioni etichette e valori dei menu dal catalogo anche in
preventivo, copia di Acquisti e PDF (campoCatalogoMigrato). Voce
"Solo stampa plastificata" del supporto della planimetria: cambiata da Erika
dal catalogo (sql/267 preparato con lo stesso cambio, NON eseguito, non
serve). DECISIONE DI ERIKA del 13/11: il catalogo lavorazioni lo gestisce il
titolare; il bottone "📚 Catalogo lavorazioni" della pagina Verifiche
tecniche (vt-catalogo-btn, mostraBottoneCatalogoVerifiche di js/55) solo al
titolare, all'ingegnere resta "➕ Proponi un campo" nella scheda; SOLO IL
SITO (le regole di sql/75 lasciano ancora scrivere l'ingegnere da console).
Guide info-ing-18, 26, 32 riscritte.
PDF della richiesta al fornitore per sezione (F16.9, js/73-richiesta-
fornitore-sezioni.js caricato dopo js/72 e prima di js/19 + agganci in js/18
generaRichiestaQuotazionePDF, NESSUN SQL; decisione di Erika del 13/11: si fa
così e si corregge dopo la prova di Acquisti). renderFornitoriPreventivo
avvolta: nel riquadro di ogni fornitore, sopra "Salva dati fornitore",
"📑 Schede da mandare a questo fornitore" (data-rq-sezioni, spunte
data-rq-scheda per scheda di rilievo, blocco comune escluso, tutte spuntate
all'inizio) e "Rispondere entro il" (rq-entro-<id>). PDF: solo le schede
spuntate (tutte spuntate = come prima), titolo con la numerazione di tutte
le schede, tabella delle posizioni P-xx non tolte (regole e testi di js/71),
"Rispondere entro il", riquadro "PREZZO INDICATIVO" se una scheda ha
tipo_richiesta 'indicativa' (e "(prezzo indicativo)" nel suo titolo),
"Condizioni della richiesta" (TESTI_FISSI_RICHIESTA_FORNITORE); niente campi
livello ingegnere né note_tecniche/note_calcolo quando la scheda NON ha la
copia di Acquisti (con la copia vale la copia). SCELTA: spunte e data solo
in memoria (RQ_SEZIONI), non nel database: restano dopo "Salva dati
fornitore", ripartono ricaricando. Nessun bottone né flusso di prima
cambia. F16.8 (dati da chiedere al cliente): NON FARE, decisione di Erika
del 13/11. Guida info-com-29. Prova test/richiesta-fornitore-sezioni.spec.js
(database locale: Acquisti a 390 px e titolare, estintori tolti, data, PDF
con le sole porte, P-01/P-02, entro il, PREZZO INDICATIVO, condizioni, senza
note interne né posizione tolta; spunte dopo Salva; tutte spuntate = anche
gli estintori): TUTTO OK.
Dopo sql/100 (F16.11 stati del fornitore con controlli, VERSIONE RIDOTTA
decisa da Erika il 13/11, senza l'offerta per posizione di F16.10; ESEGUITO
il 13/11 con il -VINCOLO (backup pre100, controllo in regola): backup, anteprima in fondo,
100-stati-fornitore-controlli.sql (senza parole di cancellazione, server
MCP), 100-...-VINCOLO.sql dall'EDITOR (drop e add di
preventivi_fornitori_stato_check), controllo in fondo; richiede 71; nessuna
tabella nuova, matrice invariata; il sito si pubblica prima o dopo).
Trigger trg_preventivi_fornitori_stato (BEFORE INSERT OR UPDATE OF stato,
security definer): quando lo stato DIVENTA 'risposta_ricevuta' servono
prezzo_offerto > 0 e almeno una riga in preventivi_fornitori_allegati (22023
con il testo per l'utente), per ogni utente del sito anche "come"; editor
libero; le righe già in quello stato non si toccano. 'selezionato' e "Usa
nel preventivo cliente" come prima. -VINCOLO: stati NUOVI 'rifiutata' ("Il
fornitore non quota") e 'scaduta' ("Offerta scaduta"): restano nell'elenco
(solo 'scartato' esce), niente "Usa nel preventivo". RPC
stati_fornitore_controlli() -> {controlli, stati_nuovi} (in
RPC_SOLA_LETTURA_DB di js/01). Nel sito (js/18): STATI_FORNITORE,
verificaStatiFornitore, statiOffertaAmmessi (i 2 stati nel menu solo con il
-VINCOLO), mancaPerRispostaRicevuta (stesso controllo nel sito, vale anche
senza sql/100) in salvaDettagliFornitorePreventivo; caricando il PDF
(caricaPreventivoRicevutoFornitore) lo stato diventa 'risposta_ricevuta' da
solo SOLO con il prezzo già salvato, se no "PDF caricato: scrivi il prezzo
offerto...". In produzione al 13/11: 49 da_contattare, 1 risposta_ricevuta
senza prezzo (resta così). Guida info-com-30. Prove:
sql/100-...-PROVA.sql (17 controlli: Acquisti, titolare e titolare "come"
Acquisti senza prezzo/PDF 22023, con prezzo e PDF sì, insert già in
risposta, scelto come prima, stati nuovi, stato inventato 23514, editor
libero, permessi); test/stati-fornitore.spec.js (Acquisti a 390 px, con e
senza sql/100 con STATI_SENZA_SQL=1): TUTTO OK; rollback e riesecuzione
provati (vincolo identico a prima).
Dopo sql/268 (richieste di acquisto del capo tecnico ad Acquisti, richiesta
di Erika del 13/11, fuori piano; ESEGUITO il 13/11 con il
-REGISTRO-CANCELLAZIONI (backup pre100, controllo in regola): backup, anteprima in fondo, 268-richieste-acquisto.sql (senza
parole di cancellazione, server MCP), 268-...-REGISTRO-CANCELLAZIONI.sql
dall'EDITOR, controllo in fondo; richiede 07, 65, 67, 71; matrice: 10 righe
nuove; il sito si pubblica prima o dopo). Tabella richieste_acquisto (vedi
"Tabelle Supabase"). DECISIONI DI ERIKA: niente prezzi, niente fornitore nel
PDF, passi "Inviata al fornitore" e "Arrivato" con avviso al capo tecnico,
titolare fa tutto, segreteria sola lettura. RPC del sito:
richieste_acquisto_attive(), salva_richiesta_acquisto(p_id, p_oggetto,
p_note, p_righe) (nuova: capo_tecnico e titolare, numero per anno sotto
pg_advisory_xact_lock, avviso 'richiesta_acquisto' al ruolo commerciale;
correzione: capo tecnico solo 'inviata_acquisti', commerciale e titolare
fino alla presa in carico compresa; righe 1-100, quantità > 0 anche con la
virgola), prendi_in_carico_richiesta_acquisto (commerciale, titolare; chiude
l'avviso ad Acquisti), segna_richiesta_acquisto_inviata(p_id, p_nota)
(commerciale, titolare; avviso 'richiesta_acquisto_inviata' a chi l'ha
chiesta), segna_richiesta_acquisto_arrivata (commerciale, titolare,
capo_tecnico; avviso 'richiesta_acquisto_arrivata' a chi l'ha chiesta se non
è lui), annulla_richiesta_acquisto(p_id, p_motivo) (capo tecnico solo
'inviata_acquisti', commerciale e titolare prima dell'invio; motivo 3-500;
avviso 'richiesta_acquisto_annullata' al richiedente). Interne
righe_richiesta_acquisto, chiudi_avvisi_richiesta_acquisto. Nel sito
(js/74-richieste-acquisto.js, caricato dopo js/73 e prima di js/19): voce
"🛒 Richieste di acquisto" nel menu di titolare, capo tecnico, segreteria,
Acquisti e 'richieste-acquisto' in PAGINE_RUOLO; pagina pg-richieste-acquisto
(Aperte / Tutte, "➕ Nuova richiesta" a capo tecnico e titolare); finestra
m-richiesta-acquisto (id rqa-: oggetto, note, righe con "+ Aggiungi riga",
storico chi/quando, bottoni secondo ruolo e stato: Invia ad Acquisti, Salva
le modifiche, Prendi in carico, Scarica il PDF, Segna inviata al fornitore
(nota facoltativa), Segna arrivato, Annulla la richiesta (motivo)); PDF con
il motore unico di js/00 (registraModelloPdf('richiesta_acquisto'): campi,
testo "premessa", tabella del materiale, note; nessuna riga in modelli_pdf:
testi predefiniti del sito); avvisi (TIPI_AVVISO, OGGETTO_DA_TABELLA_AVVISO,
SCHEDE_CON_INDIRIZZO 'richiesta_acquisto' = pagina + finestra); Cosa tocca a
me di Acquisti "🛒 Richieste di acquisto da gestire". Guide info-ct-28,
info-com-31, info-seg-25, info-tit-44. Prove: sql/268-...-PROVA.sql (45
controlli) e test/richieste-acquisto.spec.js (capo tecnico a 390 px,
Acquisti, segreteria, tecnico; RICHIESTE_SENZA_SQL=1 dopo il rollback):
TUTTO OK; matrice TUTTO OK per la tabella nuova (restano gli errori noti di
fatture*); rollback e riesecuzione provati.
Dopo sql/269 (cancellare le richieste di acquisto, richiesta di Erika del
13/11; ESEGUITO il 13/11 dall'EDITOR (contiene "delete"; backup pre100,
controllo in regola); richiede 268 e il suo -REGISTRO-CANCELLAZIONI): RPC
elimina_richiesta_acquisto(p_id) (titolare e Acquisti qualunque richiesta in
qualunque stato; capo tecnico solo le sue in 'inviata_acquisti'; altri 42501;
p_id vuoto = niente, serve al sito per sapere se c'è). La riga si cancella e
resta nel registro delle azioni; avvisi aperti chiusi "Richiesta
cancellata"; se cancella un altro, avviso 'richiesta_acquisto_cancellata'
(senza collegamento) a chi l'aveva chiesta. Delete diretto ancora vietato,
matrice invariata. Sito (js/74): "🗑️ Cancella" con conferma
(puoCancellareRichiestaAcquisto, verificaCancellazioneRichiesteAcquisto);
guide ct-28, com-31, tit-44. Prove: sql/269-...-PROVA.sql (15 controlli) e
test/richieste-acquisto.spec.js con e senza sql/269: TUTTO OK.
Margine per categoria (F16.48, js/75-margine-categorie.js caricato dopo
js/74, NESSUN SQL; decisione di Erika del 13/11, E3 = solo avviso): gruppo =
categoria della voce (le voci a gruppi di F16.15 e i modelli non si fanno),
margine prima della provvigione (prezzi rimandati), soglia FISSA
SOGLIA_MARGINE_CATEGORIA = 20 (nelle Regole serve SQL: con i prezzi).
Riquadro "📊 Margine per categoria" sotto i totali dell'editor delle voci
(pvv-margine-gruppi in js/18, aggiornato da aggiornaRiepilogoVociPreventivo),
righe gialle sotto la soglia; generaPreventivoClientePDF avvolta: il PDF
esce e compare l'avviso; titolare: riga di Cosa tocca a me "📊 Preventivi con
una categoria sotto il 20% di margine" sui preventivi di Acquisti da
controllare (preventiviConCategoriaSottoSoglia). F16.12-F16.46 tranne 34, 35,
47, 48: saltate o rimandate (decisione di Erika del 13/11, note nell'Excel).
Guide info-com-32, info-tit-45. Prova test/margine-categorie.spec.js: TUTTO OK.
Dopo sql/112 (F16.34 preventivo a computo del cliente per le gare, versione
decisa da Erika il 13/11: le righe del computo DIVENTANO le voci, nessuna
tabella a parte; ESEGUITO il 13/11 dal server MCP (backup pre112, controllo in regola): backup,
anteprima in fondo, file (senza parole di cancellazione, server MCP),
controllo; richiede 07, 25, 71, 258, 265; matrice invariata): colonna
preventivi_voci.codice_cliente (max 50, una riga; vincolo
preventivi_voci_codice_cliente_check), trigger
trg_preventivi_voci_codice_cliente (spazi tolti; dopo l'esito solo il
titolare, come sql/265), dati_pdf_preventivo_cliente agganciata sul posto
("'quantita_um', v.quantita_um," + 'codice_cliente'; se 265 o 264 si
rieseguono o fanno rollback dopo, rifare l'aggancio). Sito
(js/76-computo-gare.js caricato dopo js/75 + agganci in js/18): "📥 Importa
computo del cliente" nell'editor delle voci (Excel/CSV max 5 MB, primo
foglio, intestazione cercata nelle prime 15 righe: Codice, Descrizione, U.M.,
Quantità con la virgola; righe senza descrizione o quantità saltate e
elencate; conferma con anteprima; voci nuove categoria 'altro', costo e
prezzo vuoti, si salvano con "💾 Salva preventivo"); campo "Cod. ente" sulla
voce solo nei preventivi con almeno un codice
(verificaCodiceClienteVociDisponibile, select *); PDF del cliente colonna
"Cod." se una voce ce l'ha (anche con i dati esterni del rappresentante).
Senza sql/112 il codice va all'inizio della descrizione "[A.01.003] ...".
Guide info-com-33, info-tit-46. Prove: sql/112-...-PROVA.sql (stessa
struttura di 265-PROVA) e test/computo-gara.spec.js (Acquisti a 390 px, 20
righe, con e senza sql/112): TUTTO OK.
Dopo sql/113 (F16.35 scheda gara, pagina "🏛️ Gare" decisa da Erika il 13/11;
ESEGUITO il 13/11 con il -REGISTRO-CANCELLAZIONI (backup pre112, controllo in regola): backup, anteprima in fondo,
113-scheda-gara.sql (senza parole di cancellazione, server MCP),
113-...-REGISTRO-CANCELLAZIONI.sql dall'EDITOR, controllo in fondo; richiede
07, 67, 71; matrice: 10 righe nuove). Tabella gare (codice GA-AAAA-NNN dal
database, ente, oggetto, CIG ^[A-Z0-9]{10}$, scadenza_presentazione,
sopralluogo_obbligatorio e _il, preventivo_id facoltativo, note, checklist
jsonb [{voce, stato da_fare|fatto|non_serve, nota}] max 40, decisione
da_decidere|partecipa|non_partecipa con nota e chi/quando, stato
aperta|presentata|non_presentata|aggiudicata|persa, chi e quando). RLS:
lettura, inserimento e modifica DIRETTI titolare, commerciale, segreteria;
nessuna cancellazione. Trigger trg_gare_prima (per gli utenti del sito,
anche "come"; editor libero): decisione solo titolare (42501); 'presentata'
solo con decisione 'partecipa' e nessun documento 'da_fare' (22023); da
presentata solo aggiudicata o persa (salvo titolare); codice, numero, chi
l'ha creata fissi. RPC gare_attive(). Sito (js/77-gare.js caricato dopo
js/76): voce "🏛️ Gare" nel menu e 'gare' in PAGINE_RUOLO di titolare,
segreteria, commerciale; pagina pg-gare (Aperte/Tutte, scadenza in rosso
entro 5 g lav.), finestra m-gara (id gar-: dati, checklist predefinita
CHECKLIST_GARA_PREDEFINITA, decisione con i bottoni del titolare, Salva,
Segna presentata, Non presentata, Aggiudicata, Persa, preventivo collegato
per numero con "Apri"); Cosa tocca a me "Gare in scadenza entro 5 giorni
lavorativi" (titolare, Acquisti, segreteria; calcolata nel sito con
giorniLavorativiTra, SCELTA come F15.18: niente motore delle scadenze) e
"Gare da decidere" (titolare); SCHEDE_CON_INDIRIZZO 'gara'. Guide
info-com-34, info-seg-26, info-tit-47. Prove: sql/113-...-PROVA.sql (27
controlli), test/gare.spec.js (Acquisti a 390 px, titolare, segreteria,
capo tecnico e rappresentante senza pagina; GARE_SENZA_SQL=1): TUTTO OK;
smoke TUTTO OK (ATTESE con 'gare'); matrice TUTTO OK per la tabella nuova.
Dopo sql/227 (F17.14 solo Acquisti ordina ai fornitori, decisione di Toli E8
approvata da Erika il 13/11; ESEGUITO il 16/11 (backup pre227-147, controllo in regola) con "CONFERMATO DA TOLI: sql/227":
backup, anteprima in fondo, file (senza parole di cancellazione, server MCP),
controllo; richiede 30, 42, 71; matrice invariata): AGGANCIO SUL POSTO
(pg_get_functiondef + replace) di crea_ordine_fornitore (verifica_ruolo
senza 'rappresentante') e cambia_stato_ordine_fornitore (conferma e
annullamento solo titolare e commerciale, messaggi "Acquisti o il
titolare"); rollback = replace al contrario (funzioni identiche, md5
provato). NON cambiano: offerte_ordinabili_commessa (il rappresentante vede
le offerte da ordinare), lettura degli ordini, "Arrivato", passo "Materiali
ordinati" della commessa (cambia_stato_commessa: SCELTA del 13/11, lo segna
ancora il rappresentante; la task proponeva di spostarlo ad Acquisti). Sito:
js/27 RUOLI_CREANO_ORDINI = titolare, commerciale (+ RUOLI_VEDONO_OFFERTE_ORDINI
con il rappresentante per offerte e suggerimento), js/29 vede le offerte con
RUOLI_VEDONO_OFFERTE_ORDINI, js/46 "Commesse da ordinare (passo 7)" anche ad
Acquisti. Guide info-rap-14 riscritta, info-com-35, info-tit-48. Prova
sql/227-...-PROVA.sql: rappresentante e titolare "come" rappresentante
rifiutati (crea, conferma, annulla), Acquisti crea e conferma, titolare
annulla, il rappresentante legge ordine e offerte: OK.
Dopo sql/126 (F17.2 scadenze delle richieste ai fornitori, approvata da
Erika il 13/11 come solo promemoria; ESEGUITO il 16/11 (backup pre227-147, controllo in regola) con "CONFERMATO DA TOLI: sql/126": backup, file (senza parole di cancellazione, server MCP),
controllo; richiede 71; matrice invariata): preventivi_fornitori colonne
risposta_entro, esito_telefonata (max 500), telefonata_il, telefonata_da,
telefonata_da_nome (chi e quando dal trigger
trg_preventivi_fornitori_telefonata); scrive chi oggi scrive le offerte
(policy di prima); RPC fornitori_scadenze_attive(). Sito
(js/78-scadenze-fornitori.js caricato dopo js/77): riquadro "⏰ Risposta del
fornitore" nel riquadro del fornitore (renderFornitoriPreventivo avvolta):
data con "💾 Salva la data", "📞 Ho telefonato" (esito nel prompt, nuova
scadenza a 2 g lav.), rosso oltre la data; segnaRichiestaFornitoreInviata
avvolta: data proposta a 3 g lav. se vuota; Cosa tocca a me: Acquisti "📞
Fornitori da sollecitare", titolare "Richieste ai fornitori ferme da più di 2
giorni lavorativi" (aprono il preventivo sulla scheda Fornitori). Scelte:
giorni fissi (3, 2, 2), niente motore delle scadenze. Guide info-com-36,
info-tit-49. Prove: sql/126-...-PROVA.sql e test/scadenze-fornitori.spec.js
(Acquisti a 390 px, titolare): TUTTO OK.
Dopo sql/245 (F17.11 affidabilità del fornitore, approvata da Erika il 13/11
come SOLA INFORMAZIONE: niente motivo obbligatorio né avviso per i "rossi";
ESEGUITO il 16/11 (backup pre227-147, controllo in regola) con "CONFERMATO DA TOLI: sql/245": backup, file (server MCP),
controllo; richiede 30, 42, 71, 240; nessuna tabella, matrice invariata): RPC
affidabilita_fornitore(p_fornitore) -> jsonb (solo titolare e commerciale,
42501 per gli altri anche "come"; ultimi 12 mesi: puntualità 40 = arrivati
entro arrivo_previsto_iniziale + 3 gg, errori 30 = ordini senza
arrivo_annullato_il, risposte 15 = richieste inviate da più di 5 giorni con
risposta; pesi ridistribuiti; meno di 3 ordini = pochi_dati, 70). Sito
(js/79-affidabilita-fornitori.js, dopo js/78; in RPC_SOLA_LETTURA_DB): badge
nel riquadro del fornitore del preventivo e sotto il nome nella scheda del
fornitore (openFornitoreDetail avvolta), cache 2 minuti. Guide info-com-37,
info-tit-50. Prove: sql/245-...-PROVA.sql (5 ordini = 69, 2 ordini = pochi
dati, data spostata non conta) e test/affidabilita-fornitori.spec.js: TUTTO OK.
Dopo sql/128 (F17.12 ordini liberi senza offerta, destinazione COMMESSA,
decisione di Toli D3 approvata da Erika il 13/11; ESEGUITO il 16/11 (backup pre227-147, controllo in regola) con "CONFERMATO DA TOLI: sql/128": backup, 128-...-VINCOLO.sql dall'EDITOR (drop e add di
ordini_fornitori_stato_check con 'da_approvare'), poi 128-ordini-liberi-senza-
offerta.sql (senza parole di cancellazione, server MCP), controllo in fondo;
richiede 30, 62, 65, 71; matrice invariata): ordini_fornitori colonne origine
('offerta' | 'libero', default 'offerta'), allegato_path, allegato_nome,
approvato_da, approvato_da_nome, approvato_il; regola NUOVA soglia_ordine_libero
(2.000 € IVA esclusa, sopra = approvazione; REGOLE_PREDEFINITE di js/01). RPC
crea_ordine_libero(commessa, fornitore, data, arrivo, voci, luogo, note,
allegato_path, allegato_nome) (solo commerciale e titolare, anche "come"; voci
con prezzo; sopra la soglia stato 'da_approvare' e avviso 'ordine_da_approvare'
al titolare), approva_ordine_libero(id, approva, motivo) (SOLO titolare: sì =
'ordinato' con chi/quando, no = 'annullato' con "Non approvato dal titolare:
..."; avviso 'ordine_libero_esito' a chi l'ha creato), ordini_liberi_attivi().
Sito (js/80-ordini-liberi.js, dopo js/79, + js/27 e index.html mof-libero):
"➕ Ordine libero (senza offerta)" nel box Ordini della commessa (Acquisti e
titolare), stessa finestra m-ordine-fornitore con fornitore dall'anagrafica e
allegato (cartella "ordini" della commessa, registra_documento_commessa);
PDF solo se non è da approvare; badge "Ordine libero", "📎 Preventivo del
fornitore", "✅ Approva" / "✖ Non approvare" del titolare; Cosa tocca a me del
titolare "Ordini liberi da approvare"; avvisi con rotta 'ordine' (apre la
commessa). Il capo tecnico vede gli ordini senza prezzi come prima. NON FATTO:
destinazione magazzino (modulo Magazzino). Guide info-com-38, info-tit-51.
Prove: sql/128-...-PROVA.sql e test/ordini-liberi.spec.js (Acquisti a 390 px
300 € ordinato con PDF, 3.000 € da approvare, titolare approva, capo tecnico e
rappresentante): TUTTO OK; smoke TUTTO OK; rollback e riesecuzione provati.
Dopo sql/129 (F17.13 mezzo fermo e multe, VERSIONE RIDOTTA decisa da Erika il
13/11: niente scadenze di assicurazione/revisione/bollo/tagliando, niente
incidenti, niente pagina nuova; conducente proposto solo dalla squadra del
cantiere. ESEGUITO il 16/11 (backup pre227-147, controllo in regola) con "CONFERMATO DA TOLI: sql/129": backup, file (senza
parole di cancellazione, server MCP), -REGISTRO-CANCELLAZIONI dall'EDITOR,
controllo in fondo; richiede 07, 35, 67, 71; matrice: 10 righe nuove;
il sito si pubblica prima o dopo). mezzi_attrezzature: fermo_dal, fermo_causa
(vincolo mezzi_attrezzature_fermo_check: con la data la causa 3-300), scritte
dai ruoli di sql/35 con update diretto; registro delle azioni ora anche su
mezzi_attrezzature. Tabella mezzi_multe (vedi "Tabelle Supabase"); trigger
trg_mezzi_multe_prima (security definer: ruoli, addebito solo titolare 42501
anche "come", data non futura e notifica non prima 22023, scadenza, nomi, chi
e quando; editor libero). RPC mezzi_multe_attive(). Sito
(js/81-mezzi-fermo-multe.js dopo js/80; js/33 legge i mezzi con select *;
index.html m-mezzo-fermo id mzf-, m-mezzo-multe id mlt-): nel box della
squadra della scheda Cantiere "🚐 Mezzi: fermo e multe" (titolare, segreteria,
capo tecnico; apre l'Elenco mezzi e attrezzature, che prima si apriva solo
dalla squadra del giorno), su ogni mezzo "🛑 Segna fermo" / "🛑 Fermo" e
"🧾 Multe", "🧾 Tutte le multe"; nella squadra del giorno il mezzo fermo resta
sceglibile con l'avviso rosso (solo avviso); la multa propone come conducente
chi era nella squadra di quel giorno con quel mezzo (commesse_squadra_*, letti
dai tre ruoli). Cosa tocca a me: segreteria e titolare "Multe: conducente da
comunicare" (entro 15 giorni o scaduto) e "Multe da pagare", titolare "Multe:
addebito da decidere". NON FATTO: mezzo sugli interventi di manutenzione,
targa nella ricerca globale, allegato del verbale. Guide info-seg-27,
info-ct-29, info-tit-52. Prove: sql/129-...-PROVA.sql (multa del 10/03 →
09/05, notifica, addebito di segreteria, capo tecnico, titolare "come"
segreteria rifiutato, tecnico, Acquisti, "come" rappresentante rifiutati,
cancellazione rifiutata, annullata con motivo, fermo con e senza causa,
registro) e test/multe-mezzi.spec.js (segreteria a 390 px registra la multa
con il tecnico proposto, Cosa tocca a me, titolare addebito, capo tecnico a
390 px fermo e avviso nella squadra, console di tecnico e segreteria
rifiutate): TUTTO OK; smoke TUTTO OK con e senza; rollback e riesecuzione
provati.
Anticipo atteso, promemoria (F18.4, js/82-anticipi-attesa.js dopo js/81 +
js/13, NESSUN SQL; decisione di Toli E7, task scelta da Erika il 16/11):
giorni di calendario dall'accettazione del cliente (esito_registrato_il) dei
preventivi in_attesa_anticipo, fissi nel sito (ANTICIPO_PROMEMORIA_GG di js/13:
7, 15, 30, 60; nelle Regole servirebbe SQL). Cosa tocca a me: rappresentante
"Anticipo non ancora pagato da 7 giorni: richiama il cliente" (7-14) e, rossa,
"... da più di 15 giorni: sollecita il cliente"; titolare "Anticipi non pagati
da più di 30 giorni" (30-59) e, rossa, "... da più di 60 giorni: decidi se
rifiutare il preventivo" (anche nella pagina ⚖️ Decisioni, sezione delle
fonti), che apre apriRifiutoAnticipoNonVersato (js/18) sul più vecchio. Box
"Ricorda l'anticipo" del rappresentante: "· richiama il cliente" / "· sollecita
il cliente" (rossa) sull'etichetta dei giorni. NESSUN annullamento automatico:
il rifiuto resta "Rifiuta: anticipo non versato" di segreteria o titolare.
NON FATTO: anticipo di default dal cliente (dipende da F16.39, rimandata).
Guide info-rap-38, info-tit-53, info-seg-28. Prova test/anticipi-attesa.spec.js
(database locale, preventivo accettato 8/16/31/61 giorni fa; rappresentante a
390 px, titolare con la pagina Decisioni, segreteria): TUTTO OK; smoke TUTTO OK.
Dopo sql/141 (F18.14 noli con restituzione e inventario delle attrezzature,
versione decisa da Erika il 16/11: restituzione e proroga, a chi è assegnata
e dove, stato; NON il "nolo contestato". ESEGUITO il 16/11 (backup pre227-147, controllo in regola) con "CONFERMATO DA TOLI: sql/141": backup, file (senza parole di cancellazione, server MCP), controllo
in fondo; richiede 07, 31, 35, 71, 129 (si ferma senza: va eseguito DOPO
sql/129); nessuna tabella nuova, matrice invariata). mezzi_attrezzature:
stato (in_uso, fuori_uso, rubata, dismessa; vincolo
mezzi_attrezzature_stato_fermo_check: diverso da in uso = fermo_dal e
fermo_causa di sql/129 compilati, i mezzi già fermi diventano fuori_uso),
assegnata_a (utente), dove (max 200): update diretto dei ruoli di sql/35,
chi e quando nel registro delle azioni. commesse_richieste_integrazione
(solo noli): restituito_il, restituito_da/_nome, restituzione_registrata_il,
nota_restituzione, proroghe jsonb [{da, a, motivo, chi, il}]. RPC
segna_nolo_restituito(p_richiesta_id, p_data, p_nota) (titolare, capo
tecnico, Acquisti, segreteria; noli evasi o arrivati; data non futura; anche a
commessa chiusa), proroga_nolo(p_richiesta_id, p_fino_al, p_motivo)
(titolare, capo tecnico, Acquisti; data dopo quella di prima, motivo 3-300),
annulla_restituzione_nolo(p_richiesta_id) (solo titolare),
noli_restituzione_attiva(); interna nome_utente_nolo(). Sito
(js/83-noli-restituzione.js dopo js/82 + js/81, index.html m-nolo id nol-,
m-mezzo-fermo esteso): sulle righe dei noli di js/28 "Da restituire entro il"
(gialla entro 2 giorni, rossa se scaduta), "↩️ Restituito", "📅 Proroga",
"↩️ Restituito il" con "Togli (errore)" del titolare, proroghe nei "Dettagli e
passaggi"; Cosa tocca a me di capo tecnico e Acquisti "Noli da restituire entro
2 giorni" e, rossa, "Noli scaduti da restituire" (calcolate nel sito); js/81:
con sql/141 "📍 Stato e posizione" su mezzi e attrezzature (stato, dal, causa,
assegnata a, dove; dismessa = anche non attiva), nell'elenco stato e
"👤 ... · 📍 ...", nella squadra del giorno fuori uso e rubata con l'avviso
rosso (solo avviso, decisione di Erika). Guide info-ct-30, info-com-39,
info-tit-54. Prove: sql/141-...-PROVA.sql e test/noli-attrezzature.spec.js
(capo tecnico a 390 px proroga e trapano fuori uso, Acquisti restituito,
titolare toglie, console di tecnico e segreteria rifiutate): TUTTO OK;
multe-mezzi aggiornato e TUTTO OK; smoke TUTTO OK con e senza; rollback e
riesecuzione provati.
Dopo sql/147 (F18.21 reso: materiale sbagliato o danneggiato, scelta da Erika
il 16/11; ESEGUITO il 16/11 (backup pre227-147, controllo in regola) con "CONFERMATO DA TOLI: sql/147": backup, file (senza
parole di cancellazione, server MCP), -REGISTRO-CANCELLAZIONI dall'EDITOR,
controllo in fondo; richiede 07, 29, 30, 65, 67, 71; 128 per il riordino;
matrice: 10 righe nuove). Tabella ordini_fornitori_resi (vedi "Tabelle
Supabase"); policy di lettura con la sottoquery su ordini_fornitori (RLS di
sql/30). RPC segnala_reso_ordine(p_ordine_id, p_problema, p_descrizione,
p_voci, p_foto) (titolare, capo tecnico, Acquisti; ordine 'arrivato'; voci con
quantità; foto solo <commessa>/ordini/; avviso 'reso_segnalato' al ruolo
commerciale con rif l'ordine, se non segnala lui), aggiorna_reso_ordine(p_id,
p_azione reso_inviato|riordine|chiudi, p_esito, p_nota, p_riordine_ordine_id)
(titolare, Acquisti; riordino = altro ordine non annullato della stessa
commessa; esito sostituito/rimborsato/tenuto/altro con nota; chiude l'avviso),
imposta_causale_reso(p_id, p_causale, p_nota) (SOLO titolare, anche "come" =
42501: fornitore, rilievo, trasporto, progetto), resi_ordini_attivi(); interne
nome_utente_reso, chiudi_avvisi_reso_ordine, segna_reso_controlla_elenchi.
Sito (js/84-resi-ordini.js dopo js/83; js/27: data-ordine-id sulla riga
dell'ordine; js/80: dopoOrdineLibero(id), aggancio dopo la creazione
dell'ordine libero, azzerato a ogni apertura; index.html m-reso id rso-): sotto
l'ordine arrivato "⚠️ Segnala problema" (problema, descrizione, voci con
quantità, foto rimpicciolite con ridimensionaFotoGiornale di js/35 nella
cartella "ordini" con registra_documento_commessa) e l'elenco dei resi con
stato e causale; "Apri": passaggi e foto, Acquisti e titolare "📦 Reso al
fornitore", "🔁 Riordina (ordine libero)" (finestra di js/80 già compilata con
fornitore, voci, prezzi, nota; il nuovo ordine si collega al reso), "✅ Chiudi
il reso" con l'esito; titolare la causale. Cosa tocca a me: Acquisti "Resi da
gestire", titolare "Resi: causale da decidere"; TIPI_AVVISO reso_segnalato.
NON FATTI: magazzino "fuori standard" (modulo Magazzino), riga nel report del
venerdì (non esiste). Guide info-ct-31, info-com-40, info-tit-55. Prove:
sql/147-...-PROVA.sql e test/resi-ordini.spec.js (capo tecnico a 390 px
segnala, Acquisti reso/riordino/chiusura, titolare causale, console di tecnico
e Acquisti rifiutate): TUTTO OK; caricamento delle foto NON provato in locale
(niente Storage); ordini-liberi e smoke TUTTO OK con e senza; rollback e
riesecuzione provati.
Dopo sql/270 (stato dei pagamenti del cliente per tecnici e capo tecnico,
richiesta di Erika del 16/11, fuori piano; ESEGUITO il 16/11 (backup pre270, controllo in regola) con "CONFERMATO DA TOLI: sql/270": backup, file (senza parole di cancellazione, connettore), controllo in
fondo; richiede 07, 71; nessuna tabella nuova, matrice invariata). DECISIONI DI
ERIKA: il flag lo mettono A MANO segreteria e titolare (le fatture vere si fanno
fuori dal gestionale: in produzione 1 fattura emessa); tre stati; SOLO AVVISO;
tecnici e capo tecnico vedono flag e motivo, mai importi. clienti colonne NUOVE
stato_pagamenti ('regolare' predefinito, 'ritardo' 🟡 si interviene avvisando la
segreteria, 'bloccato' 🔴 non intervenire), stato_pagamenti_nota (motivo
obbligatorio 3-300 se non regolare), stato_pagamenti_da/_da_nome/_il. Trigger
trg_clienti_stato_pagamenti: le colonne si cambiano solo dentro la RPC (segno
toli.stato_pagamenti), 42501 per gli update diretti degli utenti del sito, editor
libero. RPC imposta_stato_pagamenti_cliente(p_cliente_id, p_stato, p_nota) (solo
titolare e segreteria, anche "come"), stato_pagamenti_clienti() (clienti non
regolari con stato, motivo, chi, quando e odl_ids degli interventi da pianificare
o pianificati NON eliminati; titolare, segreteria, capo_tecnico, tecnico,
rappresentante, commerciale, contabile; non ingegnere né anon; in
RPC_SOLA_LETTURA_DB di js/01). Sito (js/85-stato-pagamenti.js dopo js/84,
index.html m-stato-pagamenti id spg-): scheda cliente riquadro cd-pagamenti
("✅ Pagamenti regolari" o il banner) e "💶 Stato dei pagamenti" per segreteria e
titolare; un controllore della pagina (MutationObserver) cerca negli attributi
onclick e data-* l'id di un cliente segnato o di un suo intervento aperto e mette
il badge 🟡/🔴 sulla riga (tr, li, .card, righe con bordo) di ogni pagina aperta
(dashboard, Piano mensile, ripartenza, appuntamenti, calendari, Interventi);
banner sotto mo1 (finestra dell'intervento), tc1 e tc-odl (Esegui intervento);
Cosa tocca a me di capo tecnico e segreteria "Interventi aperti di clienti da non
contattare (pagamenti)"; lettura ogni 5 minuti e dopo ogni cambio. Guide
info-tec-25, info-ct-32, info-seg-29, info-tit-56. Prove:
sql/270-...-PROVA.sql e test/stato-pagamenti.spec.js (segreteria a 390 px,
capo tecnico con Interventi, finestra e Cosa tocca a me, tecnico a 390 px in
Esegui intervento, console di tecnico, ingegnere e capo tecnico): TUTTO OK; smoke
TUTTO OK con e senza (senza: un 404 per utente, solo avviso); rollback e
riesecuzione provati.
Dopo sql/302 (30/11, decisione di Erika: i corsi richiesti dal preventivo
diventano SOLO AVVISO; ESEGUITO il 30/11, backup 2026-11-30-171524-pre173-300-301, controllo in regola): spegne (alter table ... disable trigger,
non cancella) trg_preventivi_corsi_mancanti di sql/156, che fermava l'uscita
del preventivo dalla bozza senza la scelta per i corsi senza persone
abilitate. Il riquadro "🎓 Corsi richiesti" e le scelte "Faremo il corso" /
"Lo fa un subappaltatore" restano, facoltative. Sito: js/94 non avvolge più
l'invio (tolta corsiMancantiSenzaScelta), testo del riquadro "non serve per
inviare il preventivo", guide info-com-45 e info-tit-64. File con -PROVA
(fallisce senza il file) e -ROLLBACK (riaccende il trigger). Prova
test/corsi-preventivo.spec.js aggiornata: TUTTO OK. Controllo in fondo al
file: spento true, commento true.

Dopo sql/301 (correzione del 30/11, chiesta da Erika: rilievi dell'ingegnere
nel preventivo; ESEGUITO il 30/11, backup 2026-11-30-171524-pre173-300-301, controllo in regola): la policy schede_progetto_lettura di
progetti_tecnici_schede fa leggere al commerciale (Acquisti) le schede anche
quando sul progetto c'è un preventivo che vede, non solo con il progetto in
inviato_a_commerciale o in_preventivazione. Prima, con il progetto tornato
"da integrare" dopo il preventivo, il tab "📝 Rilievi dell'ingegnere" era
vuoto per Acquisti e pieno per il titolare. Restano nascoste ad Acquisti le
schede ancora dall'ingegnere (policy restrittiva di F15.13); inserimento e
modifica invariati; nessuna tabella nuova. File con -PROVA (5 prove, fallisce
senza il file) e -ROLLBACK (testo della policy di prima). Controllo in fondo
al file: nuova true, commento true.

Dopo sql/300 (R.56 del Regista, ruoli a colonne e vista esterna; primo file del
blocco Regista dal 300; DA ESEGUIRE: backup, "CONFERMATO DA TOLI: sql/300",
file dall'editor come postgres (crea ruoli), controllo in fondo; provato in
locale con 300-...-PROVA.sql come supabase_admin: 44 ok, rollback provato; test
gestione-task/regista/test/r56-ruoli-vista-esterna.sh; richiede 13): nessuna
tabella nuova. Ruoli Postgres NUOVI pdf_esterno (solo il server che genera PDF
ed email verso il cliente, R.61b) e portale (portale clienti), NOLOGIN, NON dati
ad authenticator: oggi nessuno li raggiunge dall'API, li collega il task che li
usa. Permessi SOLO a colonne sui campi esterni: preventivi (id, numero,
revisione, cliente_id, stato, tipo, date, oggetto, nota_introduttiva, note,
condizioni_pagamento, iva_perc, totale_imponibile, sconto_perc), preventivi_voci
(id, preventivo_id, ordinamento, descrizione, unita_misura, quantita,
quantita_um, codice_cliente, prezzo_unitario), clienti (id, ragione_sociale,
indirizzo, cap, citta, provincia); costo_unitario, preventivo_fornitore_id e
ogni altra colonna o tabella danno "permission denied". Policy di sola lettura
per i due ruoli su preventivi, preventivi_voci, clienti (pdf_esterno tutte le
righe; portale solo cliente_id = portale_cliente_richiesta(), cioè il cliente
del link segreto di sql/13, e solo stati inviato, in_attesa_anticipo,
accettato, rifiutato, scaduto). Vista NUOVA v_preventivo_esterno
(security_invoker = true, security_barrier; una riga per voce con testata e
cliente; stesso filtro del portale nella WHERE) solo per i due ruoli: anon,
authenticated e service_role non la leggono. Il portale non usa utenti Auth:
il filtro è sul codice del link, non su auth.uid(). Classe, riferimento
normativo, certificazione e posa non hanno ancora colonne: si aggiungono ai
permessi quando nascono. Matrice dei 10 ruoli identica con e senza sql/300.
Dopo sql/304 (CA.2, tabelle e sicurezza della Cassa; ESEGUITO in produzione il 22/12/2026 via MCP con il suo
-REGISTRO-CANCELLAZIONI (backup pre304, CONTROLLO come atteso, titolare registrato = il titolare; tabelle vuote,
nessun dato vero prima della MFA del titolare); era DA ESEGUIRE: backup,
"CONFERMATO DA TOLI: sql/304", file (senza drop né delete), -REGISTRO-CANCELLAZIONI
dall'editor, controllo in fondo atteso 11, 11, 3, 0, 0, 17, 9, 0, 0, 11, 11, 7, 0, 1, 2, 0,
0 e il nome del titolare da leggere, poi Advisors > Security; il file si ferma se i
titolari attivi non sono esattamente 1; provato in locale con 304-...-PROVA.sql come
supabase_admin: 218 ok tre volte, rollback con impronte identiche, matrice TUTTO OK con e senza, 110 righe
nuove tutte "no"; test gestione-task/regista/test/ca2-cassa-sicurezza.sh; richiede 47, 67,
71): tabelle NUOVE cassa_parametri, cassa_conti, cassa_saldi, cassa_movimenti_banca,
cassa_fidi, cassa_fidi_utilizzi, cassa_finanziamenti, cassa_finanziamenti_rate,
cassa_uscite_fisse, cassa_prospetti, cassa_richieste; viste (security_invoker)
v_cassa_saldi, v_cassa_incassi_da_abbinare, v_cassa_contratti. Nessun permesso di
tabella per anon e authenticated, titolare compreso: si entra solo dalle funzioni
(security definer, search_path vuoto); policy di lettura con cassa_accesso_ok() come
seconda serratura. Funzioni: cassa_accesso() (stato ok | senza_mfa | sessione_scaduta |
non_configurata | entra_come e secondi rimasti), cassa_apri() e cassa_accesso_ok(): solo
L'UTENTE registrato dal file in cassa_parametri (chiave titolare_utente), se è ancora
titolare e attivo: il ruolo da solo non basta (informatico ESCLUSO, "Entra come"
escluso; nessun ruolo del sito né service_role scrive cassa_parametri; se cambia la
persona: 304-...-CAMBIO-TITOLARE.sql, editor, con conferma) con aal2 e codice
TOTP verificato (amr del token) da non più di 15 minuti (parametro sessione_minuti, mai
oltre 15). Segreteria: incassi_da_abbinare_seg(), abbina_incasso_seg(incasso, scadenza),
scadenziario_fornitori_seg(), contratti_fidi_seg(), salva_contratto_fidi_seg(tipo, id,
dati, percorso, nome) (le due dei contratti anche l'informatico; copia del contratto
obbligatoria nel bucket privato NUOVO cassa-contratti, regole cassa_contratti_lettura e
_caricamento, percorso controllato, niente modifiche né cancellazioni). Il titolare in "Entra come" segreteria
passa solo con la MFA. abbina_incasso_seg e scadenziario_fornitori_seg danno 0A000 e non
scrivono niente finché non ci sono CA.12 e CA.7/CA.17, che ne sostituiscono il corpo.
Interne senza permessi: cassa_ruolo_vero, cassa_titolare_vero, cassa_mfa, cassa_richiedi_accesso,
cassa_richiedi_segreteria, cassa_candidate_incasso, cassa_testo_uguale,
cassa_campi_contratto. Registro azioni su tutte: le colonne dei dati sono escluse
dal trigger (tranne cassa_parametri; una colonna nuova va aggiunta agli argomenti), quindi
la correzione di un campo escluso non lascia righe. service_role senza delete e truncate
sulle 11 tabelle. I dati si caricano solo dopo che il titolare ha iscritto la MFA. Niente
altro nel gestionale chiede la MFA; nessun file del sito la usa ancora (CA.22).
ROLLBACK: 304-...-ROLLBACK.sql (editor, contiene drop; si ferma se ci sono dati o file).
Condizione: nessun dato vero, contratti compresi, prima che il titolare abbia iscritto
la verifica in due passaggi e prima di R.85 (o di una decisione scritta di Toli).
Dopo sql/305 (CA.3, calendario bancario e calendario fiscale della Cassa; ESEGUITO in produzione il 22/12/2026 via MCP
con il suo -REGISTRO-CANCELLAZIONI (backup pre304, CONTROLLO come atteso, slitta ok; differenze con Festività: 24/12/2026
in più e 04/10/2027 mancante, da correggere in Impostazioni > Festività); era DA ESEGUIRE dopo
sql/304: backup, "CONFERMATO DA TOLI: sql/305", file (senza drop né delete),
-REGISTRO-CANCELLAZIONI dall'editor, controllo in fondo atteso 18, 84, 6, 0, 0, 2, 0, 5, 0, 0,
2, 2, 2, 0, ok; provato in locale con 305-...-PROVA.sql come supabase_admin: 114 ok tre volte,
rollback con impronte identiche, matrice TUTTO OK con e senza, 20 righe nuove tutte "no"; test
gestione-task/regista/test/ca3-calendario.sh; richiede 304, 63): tabelle NUOVE
calendario_bancario (regole di legge dei giorni chiusi: 12 festività nazionali e 6 chiusure
TARGET, con fonte, data di lettura e chi l'ha letta; valgono per gli anni verificati,
2026-2028) e cassa_calendario_fiscale (84 scadenze 2026-2028 con la norma o la pagina letta,
SENZA importi; 13ª e 14ª senza data, da chiedere: quando la
comunica il consulente si registra con fonte, data di lettura e chi l'ha verificata, l'URL è
obbligatorio solo per le voci di legge; per le norme sostituite dai testi unici dal 01/01/2027
sono citate tutte e due). Funzioni interne, senza permessi per
anon e authenticated (solo service_role): slitta(data, regola) con regola entrata, addebito,
fiscale, stipendi, bonifico o nessuna (verso e calendario in cassa_parametri, chiave
slittamento), cassa_giorno_lavorativo(data, 'banca' o 'fiscale'), cassa_pasqua(anno),
cassa_calendario_differenze() (differenze con festivita, che si legge e basta: la Cassa usa
le regole di legge, perché festivita è il calendario interno; patrono e chiusure aziendali non
contano), cassa_voci_fiscali(oggi): per ogni voce data di legge, data slittata
(13ª e 14ª come gli stipendi, le altre come fiscali), importo vero o
stima (importo vero della stessa voce dell'anno prima, mai scritta in tabella; senza l'anno
prima nessuna stima) e condizione chiedi_importo quando manca l'importo a 30 giorni o meno
(parametro fiscale_avviso_giorni) o chiedi_data (una richiesta alla volta per
voce, anni finiti esclusi). Il compito alla Segreteria lo creerà il
motore del Regista (R.1a, fermo): oggi non nasce niente. Anno non verificato, regola, data o
parametro mancanti: le funzioni si fermano con un messaggio. Permessi, policy e registro come
sql/304 (fuori dal registro importo, importo_fonte, importo_data, nota); service_role scrive
solo il calendario fiscale, mai le regole. Dopo sql/305 il controllo di sql/304 conta una
tabella, una policy e un registro in più, 4 funzioni in più e 9 parametri; la sua PROVA passa con e
senza 305, il test ca2-cassa-sicurezza.sh si lancia senza 305. ROLLBACK:
305-...-ROLLBACK.sql (editor, contiene drop; si ferma se ci sono importi; prima di quello di 304).
Dopo sql/306 (CA.7, fatture dei fornitori da file XML; ESEGUITO in produzione il 22/12/2026 via MCP con il suo
-REGISTRO-CANCELLAZIONI (backup pre304, CONTROLLO 4, 4, 0, 9, 0, 5, 0, 4, 4, 0, ok, 1; tabelle vuote, Edge Function
non pubblicata); era DA ESEGUIRE dopo sql/304 e 305: backup,
"CONFERMATO DA TOLI: sql/306", file (senza drop né delete), -REGISTRO-CANCELLAZIONI dall'editor,
controllo in fondo atteso 4, 4, 0, 9, 0, 5, 0, 4, 4, 0, ok, 1; provato in locale con 306-...-PROVA.sql
come supabase_admin: 176 ok tre volte, rollback con impronte identiche, matrice TUTTO OK con e
senza, 40 righe nuove tutte "no"; test gestione-task/regista/test/ca7-xml.sh; richiede 304, 305):
tabelle NUOVE fatture_fornitori (chiave unica: paese e P.IVA del cedente, tipo, anno, numero senza
spazi e maiuscole; stessa chiave con totale, IVA, ritenute, rate, IBAN o righe diverse = conflitto
segnalato, mai sovrascritto; totale, imponibile, IVA, ritenuta, da_pagare calcolato, esigibilità I/D/S o
misto, riepilogo con Natura, data di ricezione SDI con la fonte, note di credito collegate o
proposte, segnalazioni), fatture_fornitori_scadenze (importo netto per rata, scadenza dell'XML;
pagata_il e importo_pagato li scriverà solo segna_pagata, CA.12), fatture_fornitori_righe, fatture_xml
(solo registro dei file: impronta SHA-256, canale, esito, motivo). Un solo scrittore:
importa_fattura_fornitore(p), chiamata dalla Edge Function supabase/functions/cassa-import-xml
(NON pubblicata, vedi il suo LEGGIMI.md; legge anche i .p7m, CA.8, senza verificare la firma;
test gestione-task/regista/test/ca8-p7m.sh); fatture_xml_scarta(p) scrive gli scarti. Solo il canale
aruba crea fatture; da email, pec, pec_sdi si registra una copia di cortesia, collegata per P.IVA,
numero e data (anche se la fattura arriva dopo). Parametro nc_proposte_massimo in cassa_parametri
(3, da confermare con Toli). Campo assente = vuoto e segnalato, mai zero. P.IVA
dell'azienda da impostazioni.piva: se manca si ferma. Lettura, solo service_role:
ritenuta_f24_il(data del pagamento) (F24 del mese dopo, dal calendario di sql/305),
fatture_fornitori_f24() (vera, prevista o da_verificare), fatture_fornitori_da_completare() (cosa
manca; il compito lo creerà il motore del Regista). Ritenute fino a 100 €: data prudente, da
chiedere al commercialista. Nessun permesso di tabella, nemmeno a service_role; policy con cassa_accesso_ok() come seconda serratura; registro azioni senza le
colonne dei dati. F23.2 non crea fatture_fornitori: estende queste. ROLLBACK:
306-...-ROLLBACK.sql (editor, contiene drop; si ferma se ci sono righe; prima di quello di 305).
Dopo sql/307 (CA.16, fidi, finanziamenti e uscite fisse dai contratti; DA ESEGUIRE dopo sql/304 e
305, con o senza 306: backup, "CONFERMATO DA TOLI: sql/307", file DALL'EDITOR (contiene un drop: il
controllo della categoria, sostituito nella stessa transazione), -REGISTRO-CANCELLAZIONI dall'editor,
controllo in fondo atteso 3, 3, 0, 0, 17, 6, 1, 0, 0, 6, 3, 3, 7, ok, 0; provato in locale con
307-...-PROVA.sql come supabase_admin: 206 ok tre volte, rollback con impronte identiche, matrice
TUTTO OK con e senza, 30 righe nuove tutte "no"; test gestione-task/regista/test/ca16-contratti.sh):
nessuna funzione di sql/304 cambia. Categoria 'utenza' in cassa_uscite_fisse (importo stimato);
colonna attivo in cassa_finanziamenti_rate (una rata tolta si spegne). Tabelle NUOVE
contratti_cassa_importi (importo che cambia da una data, con documento allegato),
contratti_cassa_storico (chi, quando, prima e dopo di ogni inserimento, correzione o cancellazione
di contratti, rate e cambi; la scrive solo il trigger trg_storico_contratti),
contratti_cassa_regole (regole con fonte e data). Nessun permesso di tabella, nemmeno a service_role;
policy using (false); registro azioni senza dati per storico e importi. Funzioni per la Segreteria e
l'informatico (porta di sql/304, solo campi del contratto): salva_piano_rate_seg(finanziamento,
rate, debito_nuovo: obbligatorio), cambia_importo_uscita_seg(uscita, dal, importo, percorso, nome, attivo),
dettagli_contratti_seg(). Solo il titolare con la MFA (porta della Cassa):
cassa_storico_contratti(contratto), cassa_usato_da_collegare(oggi) e cassa_collega_usato(usato,
rata, RiBa) (decisioni di Erika del 03/12: l'usato dei fidi lo collega solo il titolare, mai la Segreteria,
eccezione TEMPORANEA alla Regola d'oro 13 finché CA.5/CA.13 non lo fanno dai movimenti; il
collegamento conta gli altri anticipi aperti sulla stessa rata, un SBF solo su RiBa presentate alla
stessa banca, e finisce nello storico). Interne, senza permessi: cassa_uscite_contratti(da, a, oggi)
(uscite fisse, rate, commissioni trimestrali e interessi annui con la data slittata; una riga per
origine, origine_id e scadenza; l'utenza è 'stima': CA.26 e CA.17 mettono la fattura passiva al suo
posto, mai insieme), cassa_interessi_fidi, cassa_fidi_usato(oggi), cassa_anticipi_fatture(oggi)
(l'usato collegato alla rata o alla RiBa riduce l'entrata), cassa_debito_nuovo(),
cassa_regola_contratti (una regola assente o con un campo vuoto o sbagliato ferma chi la legge),
cassa_fidi_periodi(oggi) (rinnovo di un fido: il vecchio finisce dove comincia il nuovo, ogni giorno
e ogni trimestre contati una volta, il maturato di un fido spento resta; alla chiusura definitiva gli
interessi sono subito esigibili), cassa_contratto_caricato, cassa_storico_scrivi. Solo service_role:
cassa_condizioni_contratti(oggi): usato non collegato, affidamento entro i giorni della regola,
dato o piano delle rate mancante (P.IVA chiesta per tutte le categorie tranne l'affitto), fido spento senza giorno di chiusura, più contratti attivi, rinnovo
sulla stessa riga, leasing anche tra i finanziamenti (solo avviso da rifinire, tolleranze nella regola leasing_doppio), con destinatario segreteria (l'usato dei fidi: titolare, da mostrare nella Cassa) e testo senza
importi; il compito lo
creerà il motore del Regista (R.1a, fermo): oggi non nasce niente, nessun avviso. Le PROVE di 304, 305
e 306 passano senza modifiche. Il controllo di sql/304 conta 14 funzioni in più (3 per login).
Condizione di sql/304: nessun contratto vero prima della MFA del titolare e di R.85 (query in fondo
al file). ROLLBACK: 307-...-ROLLBACK.sql (editor, contiene drop; si ferma se ci sono dati; prima di
quelli di 305 e 304).
Dopo sql/308 (CA.9 del Regista, campi fiscali delle fatture attive; il pacchetto F non li copre,
esiti/CA.1-fonti.md V14; ESEGUITO il 03/12/2026 dopo il backup pre308 e "CONFERMATO DA TOLI: sql/308": file e
-REGISTRO-CANCELLAZIONI lanciati da Erika nell'editor, controllo in regola (1, 1, 25, 13, 1, 3, 9, 1, 0, 4, 1, 1, 5, t,
0, 0, 0) e impronta dei totali delle fatture identica prima e dopo; richiede 59,
67, 71, NON la Cassa (304); provato in locale con 308-...-PROVA.sql come supabase_admin: 77 ok tre volte,
rollback con impronte identiche, test gestione-task/regista/test/ca9-campi-fiscali.sh e
test/campi-fiscali-fatture.spec.js). SCELTE DI ERIKA del 03/12: nella fattura resta UNA aliquota
(fatture.iva_perc); con «Aliquote diverse» colonna NUOVA fatture_righe.aliquota_iva (vuota = quella della
fattura). Natura delle righe: N1 come sql/59, in più N6.1-N6.9 (inversione contabile, imponibile senza
IVA; F23.7 non deve aggiungerla di nuovo). Colonne NUOVE di fatture: esigibilita_iva (I, D, S; S solo e
sempre con lo split; vuota per le fatture di prima), ritenuta_aliquota e ritenuta_importo (oggi solo il
condominio, dalla tabella dei valori; il totale da pagare è al netto), ritenuta_tipo e ritenuta_causale
(vuote: le decide CA.10), garanzia_pct (trattenuta a garanzia: NON cambia totale né rate), stato_sdi e
stato_sdi_il (le scrive SOLO il collegamento Aruba, CA.11: dal sito 42501), contestata (un solo flag, Z-32)
con contestata_motivo, _da, _da_nome, _il: lo scrive solo segna_fattura_contestata(fattura, sì/no,
motivo) (oggi solo il titolare, motivo 3-500, solo fatture emesse; quando arriverà il motore R.1a lo
chiamerà la conferma del compito R-FAT-06). Colonne NUOVE di clienti: condominio_ritenuta,
bonifico_detrazione, in_procedura (split_payment c'era già): li cambiano solo segreteria e titolare
(trigger trg_clienti_dati_fiscali, anche "come"; il rappresentante li vede). Tabella NUOVA
fatture_parametri_fiscali (valori, diciture e norme per periodo con la fonte: ritenuta del condominio 4%,
ritenuta dei bonifici con detrazione 11%, «scissione dei pagamenti», «inversione contabile», norme N1,
N6.3, N6.7 fino al 31/12/2026 e dal 2027 del Testo unico IVA, descrizioni Natura dello schema FatturaPA;
lettura titolare, informatico, segreteria, contabile, commerciale, rappresentante; scrive solo
l'editor; matrice 10 righe; registro azioni). RIDEFINITE: fatture_aggrega_totali (IVA per aliquota,
arrotondata per aliquota: con l'aliquota unica identica a sql/59), fatture_split_payment (meno la
ritenuta), salva_bozza_fattura (+ p_fiscali {esigibilita, garanzia_pct, ritenuta_condominio}, facoltativo;
righe con aliquota_iva; split con N6 rifiutato). NUOVE: fattura_importi_fiscali(fattura) (riepilogo
per aliquota e natura, IVA scissa, ritenuta, garanzia, incasso, diciture e segnalazioni; RLS di chi
legge la fattura; incasso vuoto se il cliente paga con bonifico per detrazione o i totali non tornano;
per la Cassa CA.18, il PDF e l'XML di CA.10), campi_fiscali_fatture_attivi(); interne
fatture_parametro_fiscale, fatture_valori_fiscali (trigger: esigibilità, guardie di stato SDI e
contestata, nota di credito FERMA per le fatture con aliquote per riga, N6, ritenuta, garanzia o IVA
differita: CA.41; all'EMISSIONE ricalcola i totali con le righe e i dati fiscali di adesso e rifiuta se
non tornano, se la ritenuta non è quella in vigore o se il cliente non è condominio: un cambio da console
su una bozza non si emette), clienti_dati_fiscali. Fatture d'anticipo e finali: senza ritenuta del
condominio (segnalazione condominio_senza_ritenuta e incasso VUOTO). «Dati fiscali» della bozza: l'inversione
contabile scelta vale per TUTTE le righe non N1. Dicitura dell'IVA differita (IVA per cassa, D.L. 83/2012
art. 32-bis) in tabella fino al 31/12/2026. DA CONFERMARE CON IL COMMERCIALISTA: base della trattenuta a
garanzia (totale documento senza IVA scissa), testo e caso della dicitura dell'IVA differita, norme del
Testo unico IVA dal 2027 (lette nella GU del 30/01/2026: il correttivo del 28/10/2026 può aver cambiato
numeri o lettere). Sito: js/132 (con e senza sql/308), aggancio in js/43
(campiFiscaliBozza) e js/45 (datiFiscaliPdf: riepilogo per aliquota e diciture solo per le fatture con i
campi nuovi o del 2027; le altre escono identiche). ROLLBACK: 308-...-ROLLBACK.sql (editor, contiene
drop; si ferma se i campi nuovi sono usati).
Dopo sql/309 (sconto del rappresentante anche SULLE VOCI e sconto di Acquisti per voce, richieste
di Erika del 03/12, fuori piano; ESEGUITO il 03/12/2026 dopo la pubblicazione del sito, il backup pre308,
l'anteprima in regola e "CONFERMATO DA TOLI: sql/309": file lanciato da Erika nell'editor, controllo in
regola (6, 4, 5, 1, t, t, t, t, t, f, t, t, 0, 1, t); nessun -REGISTRO-CANCELLAZIONI (nessuna tabella nuova), matrice
invariata; richiede 258 (e il suo -REGISTRO-CANCELLAZIONI), 161, 67, 71; il ROLLBACK di sql/161
dopo questo file va fatto dopo il ROLLBACK di sql/309). Colonne NUOVE: preventivi_voci.sconto_perc
(sconto del RAPPRESENTANTE sulla voce, 0 = nessuno; la legge chi legge le voci, il rappresentante
la vede con dati_pdf_preventivo_cliente), preventivi_voci.sconto_acquisti_perc (sconto di
ACQUISTI sulla voce, 0 = nessuno), preventivi.sconto_voci_importo (somma degli sconti del
rappresentante sulle voci, vuota senza), preventivi_sconti.sconti_voci (jsonb: voci con lo sconto
prima/dopo quel cambio, prezzo al cliente), sconto_voci_max, sconto_voci_importo (storico del
rappresentante con le voci; motivazione con le stesse regole di sql/258). ORDINE DICHIARATO E
ARROTONDAMENTI: 1) prezzo al cliente = round(round(prezzo, 2) x (100 - sconto Acquisti) / 100, 2)
(prezzo_cliente_voce; il cliente e il rappresentante vedono solo questo, mai la percentuale né
il prezzo pieno); 2) voce scontata dal rappresentante = round(round(q x prezzo al cliente, 2) x
(100 - sconto voce) / 100, 2), arrotondamento PER RIGA; 3) imponibile = round((totale delle voci
ai prezzi al cliente - sconti del rappresentante sulle voci) x (100 - sconto sul totale) / 100,
2). preventivi.totale_imponibile resta GIÀ SCONTATO (scelta di sql/258: commessa, anticipo,
fattura finale, extra, soglia dei 3.000 € e dashboard senza cambi); con uno sconto del
rappresentante totale_prima_sconto = totale delle voci ai prezzi al cliente; con il solo sconto
di Acquisti nessuno sconto "in corso" (totale_prima_sconto vuota). RPC NUOVE:
sconto_per_voce_attivo() (il sito sa che il 309 c'è; js/69 ricorda false solo con PGRST202/42883),
applica_sconto_preventivo_voci(p_preventivo, p_sconto, p_sconti_voci, p_motivazione)
(p_sconti_voci = [{"id", "sconto"}], voci non elencate invariate; stesse condizioni di
applica_sconto_preventivo: stato inviato_a_rappresentante, rappresentante del cliente o del
preventivo, capo con rappresentante_gestito, titolare anche "Entra come", 3.000 € con il segno
toli.sconto_preventivo, anticipo in importo, "il totale non torna con le voci"; motivazione
obbligatoria se il totale O una voce supera il 2%, 2% + 2% no; controllo_sconto_preventivo
chiamata con lo sconto EFFETTIVO sul totale delle voci). applica_sconto_preventivo (sql/258)
ora passa dalla nuova: sconto > 0 = sconti delle voci invariati, 0 = toglie anche quelli
delle voci. Ridefinite: trg_preventivi_sconto (protegge sconto_voci_importo, rimette i
sconti quando le voci si risalvano, con il solo sconto di Acquisti rifà da sé il totale delle
voci ai prezzi al cliente anche se il totale scritto è a prezzo pieno), prezzi_contratto_cliente
(prezzo della voce del contratto = round(prezzo al cliente x (100 - sconto voce)/100 x (100 -
sconto totale)/100, 2), prezzo_listino = prezzo al cliente, sconto_voce_perc). Agganci sul
posto: dati_pdf_preventivo_cliente (voci con id, sconto_perc e prezzo al cliente; nel preventivo
sconto_voci_importo), registra_pdf_preventivo_cliente (il rappresentante rifà il PDF anche con i
soli sconti delle voci). Regola dei file preventivi_documenti_cliente_sconto riscritta (anche
con i soli sconti delle voci e per il capo dei rappresentanti, che prima la RPC lasciava fare
ma il caricamento no). Trigger NUOVO trg_preventivi_voci_sconto: lo sconto del rappresentante
sulla voce solo con la RPC (42501), una voce nuova nasce a 0 (anche revisione F18.2 e sql/56);
lo sconto di Acquisti solo commerciale e titolare (altri: 42501 / a 0 se inseriscono), due
decimali, dopo l'esito del cliente (in attesa anticipo, accettato, rifiutato) solo il titolare,
si COPIA nella revisione (come il prezzo), aggancio controllo_sconto_preventivo(preventivo,
sconto della voce, 'acquisti_voce'). Storico dello sconto di Acquisti = registro delle azioni
(chi, quando, prima/dopo; lettura del titolare), non preventivi_sconti. SCELTE DA FAR VEDERE A
ERIKA: Acquisti mette lo sconto nell'editor delle voci senza motivazione e senza RPC (scrittura
normale della voce); se lo cambia dopo il rappresentante il totale si ricalcola e il PDF lo rifà
Acquisti con "Genera PDF cliente" (come oggi quando cambia una voce: nessun avviso nuovo al
rappresentante); nel PDF lo sconto di Acquisti non si vede (solo il prezzo finale); revisioni e
varianti non copiano lo sconto del rappresentante (come quello sul totale) ma copiano quello di
Acquisti; il PDF mostra il prezzo unitario scontato arrotondato al centesimo (quantità x prezzo
scontato può differire di qualche centesimo dal totale della riga); la motivazione è una per
cambio. Sito: js/69 (finestra m-sconto-rappresentante con l'elenco delle voci creato da js,
index.html invariato; "1. Sconto sulle singole voci", "2. Sconto su tutto il preventivo";
riquadri "Sconti: sulle voci − X, poi Y% sul totale"; scheda con le voci scontate e lo storico
con le voci), js/18c (prezzoClienteVoce, scontoVoceEuro, imponibileConScontiPreventivo, campo
"Sconto di Acquisti sulla voce %" con il prezzo al cliente, riga dello sconto del
rappresentante sulla voce, margine con gli sconti), js/18e (anticipo controllato sul totale
con tutti gli sconti; PDF del cliente: prezzo = prezzo al cliente, colonne "Sconto" e "Prezzo
scontato" se una voce ha lo sconto del rappresentante, "Totale voci a prezzo pieno", "Sconti
sulle voci", "Totale voci scontate", "Sconto N% sul totale", mai la motivazione), js/75
(margine per categoria al prezzo al cliente, anche nella lista del titolare di «Cosa tocca a me»).
Centesimi nel sito come nel database (correzione del controllo del 03/12, vale anche senza
sql/309): js/18c calcola round(x, 2) e round(Σ quantità x prezzo, 2) con interi esatti dal testo
del numero (metà lontano dallo zero, come Postgres): 1,5 x 34,87 = 52,31 (prima il sito scriveva
52.30499999999999 e lo sconto del rappresentante diceva "il totale non torna con le voci");
provato su 602 preventivi a caso con quantità x,5 contro il calcolo SQL: 0 differenze.
Guide info-rap-50, info-tit-98, info-com-53.
Prove: 309-...-PROVA.sql (supabase_admin, copia del database locale con lo Storage finto e la
regola dei file: 126 ok due volte; rotture viste: sconti delle voci a 0, trigger delle voci
aperto, regola dei file aperta, capo senza rappresentante_gestito, aggancio del margine, prezzo
al cliente ignorato, blocco dopo l'esito tolto); ROLLBACK con schema identico (pg_dump) e numeri
provati (senza esito: sconti del rappresentante sulle voci tolti, totale = voci meno lo sconto
sul totale; con l'esito: totale invariato; sconto di Acquisti dentro il prezzo della voce);
test/sconto-per-voce.spec.js (rappresentante a 390 px, Acquisti in bozza e dopo l'invio,
console 42501, scheda di titolare e Acquisti; SCONTO_VOCE_SENZA_SQL=1 senza sql/309) TUTTO OK
due volte; test/sconto-rappresentante.spec.js TUTTO OK con e senza sql/309; matrice TUTTO OK con
e senza. Senza sql/309: tutto come prima (una chiamata RPC 404).
Dopo sql/310 (lo sconto messo dal titolare vale da sblocco del margine; richiesta di Erika del
04/12/2026; ESEGUITO il 04/12/2026 via MCP, backup 2026-12-04-163036-pre310, controllo t, corpo md5 9c1bc5b9…, permessi invariati: anon no, autenticati sì; database locale allineato). Cambia solo
applica_sconto_preventivo_voci (copiata dalla produzione del 04/12, corpo md5 e104c82c…): se lo
sconto porta il margine sotto il minimo di sql/92, il rappresentante resta fermato come prima; il
titolare (ruolo_corrente() = 'titolare') passa e il database scrive lo sblocco del margine
(margine dopo lo sconto meno 0,01; chi, quando; motivo "Sconto del titolare: <motivazione>"), così
PDF e invio passano. Nessuna tabella nuova. Richiede 92 e 309. Rollback: il corpo di sql/309.
Provato su una copia del database di prova: rappresentante al 40% fermato; titolare al 40% passa,
sblocco a −8,01, PDF del cliente accettato dal trigger del margine; sconto dell'1% senza sblocco.
Controllo: pg_get_functiondef di applica_sconto_preventivo_voci contiene 'sql/310' (t).
Insieme: js/133, la finestra dello sblocco non propone più il margine di oggi quando è sopra il
minimo (veniva rifiutato) e spiega di scrivere fino a che margine si accetta di scendere.
Dopo sql/311 (soluzioni alternative nello stesso preventivo, richiesta di Erika del 10/12/2026,
lavori sull'interfaccia; DA ESEGUIRE: backup (sql/BACKUP.md), anteprima in fondo al file, "CONFERMATO DA
TOLI: sql/311", poi il CONTROLLO in fondo al file; nessun drop/delete nel file principale). Richiede 07,
25, 67, 71, 258, 309 (in produzione); 131 facoltativo (se c'è, nuova_revisione_preventivo copia anche
i titoli). Nessuna tabella nuova: matrice dei permessi invariata (provata TUTTO OK), registro delle
azioni già sulle due tabelle. Colonne NUOVE: preventivi_voci.soluzione smallint not null default 1,
vincolo preventivi_voci_soluzione_check 1-4 (le voci di oggi = soluzione 1); preventivi.soluzioni_titoli
jsonb ({"1": "Porte REI 60", "2": "Porte REI 120"}; null = una sola soluzione, come oggi). Seguono i
permessi di oggi delle tabelle (le voci le leggono e scrivono solo Acquisti sui suoi e il titolare; il
rappresentante le vede solo con dati_pdf_preventivo_cliente, senza costi). Trigger NUOVI:
trg_preventivi_voci_soluzione (dopo l'esito del cliente, in attesa anticipo, accettato, rifiutato, la
soluzione di una voce la cambia solo il titolare, 42501) e trg_preventivi_soluzioni_titoli (chiavi 1-4,
testo su una riga fino a 80 caratteri, spazi tolti, {} = null; li cambiano solo Acquisti e il titolare,
dopo l'esito solo il titolare, 42501). Agganci sul posto (pg_get_functiondef + replace, il file si ferma
se il pezzo non c'è una volta sola): dati_pdf_preventivo_cliente (soluzione nelle voci, soluzioni_titoli
nel preventivo: il rappresentante rifà il PDF con le soluzioni) e nuova_revisione_preventivo (copia
soluzioni_titoli; la soluzione delle voci la copiava già perché copia tutte le colonne). SCELTA
DICHIARATA: preventivi.totale_imponibile resta la SOMMA DI TUTTE LE VOCI come oggi (non quello della
soluzione 1): in produzione il trigger del margine (sql/92), lo sconto del rappresentante (sql/258,
309, 310: "il totale non torna con le voci") e trg_preventivi_sconto ragionano su tutte le voci;
salvare il totale della soluzione 1 fermerebbe il PDF e gli sconti. Quindi commessa, fatture,
anticipo, provvigioni, soglie e dashboard vedono la somma di tutte le soluzioni finché non si tolgono
le voci non scelte (avviso nella finestra «Accettato dal cliente»). Sito: js/150 (schede delle
soluzioni nell'editor, titolo, + Aggiungi, ⧉ Duplica, ↔ Sposta in…, Togli solo se vuota, margine
controllato per soluzione prima di PDF e invio, avviso all'accettazione), agganci in js/18c (fotografie,
Annulla, Sposta, Totali provvisori) e js/18e (caricamento, salvataggio di tutte le voci, PDF con una
sezione per soluzione e «Soluzioni alternative: il totale vale per la soluzione scelta»). Senza
sql/311 il sito resta identico (nessun bottone, nessuna richiesta alle colonne nuove). ROLLBACK:
311-...-ROLLBACK.sql (editor, contiene drop: toglie colonne, trigger e agganci; le voci delle soluzioni
2-4 restano nel preventivo come voci normali). Guide info-com-63, info-tit-116, info-rap-60.
Prove (10/12, copia del database locale): 311-...-PROVA.sql OK (soluzione 0/5/null rifiutate, titoli
validati, rappresentante rifiutato sui titoli e senza voci, dati del PDF con soluzione e titoli senza
costi, revisione con soluzioni e titoli, blocco dopo l'esito per Acquisti e per il titolare "come"
Acquisti, registro delle azioni); ROLLBACK con pg_dump identico; matrice TUTTO OK;
test/soluzioni-preventivo.spec.js TUTTO OK con sql/311 e con SOLUZIONI_SENZA_SQL=1 (editor e PDF
identici al sito di prima); smoke test sulla copia con sql/311.
Dopo sql/312 (scheda di rilievo della COMPARTIMENTAZIONE: zona di lavorazione, classe unica, fonti più
precise, righe degli attraversamenti; richiesta di Erika del 10/12/2026, lavori sull'interfaccia; DA
ESEGUIRE. ORDINE: (1) pubblicare il sito con js/151 in index.html (senza sql/312 il sito resta identico),
(2) backup (sql/BACKUP.md), (3) anteprima in fondo al file, (4) "CONFERMATO DA TOLI: sql/312", (5) eseguire
il file DALL'EDITOR SQL (contiene "drop constraint": il server MCP lo rifiuta), quando nessuno ha una
scheda di compartimentazione aperta (chi ha il sito aperto ricarica la pagina), (6) il CONTROLLO in fondo
al file (valori attesi scritti lì). Richiede 07, 71, 75, 77, 78, 79, 81 (in produzione; il file si ferma
se mancano). Nessuna tabella nuova: matrice dei permessi invariata (provata TUTTO OK), registro delle
azioni già su progetti_tecnici e progetti_tecnici_schede, nessun -REGISTRO-CANCELLAZIONI. CATALOGO
(lavorazione compartimentazione): campi NUOVI zona_piano (testo), zona_locale (testo, «Locale o
corridoio»), zona_elemento (menu parete/solaio/controsoffitto/pavimento), zona_orientamento (menu nord,
nord_est, est, sud_est, sud, sud_ovest, ovest, nord_ovest, nessuno = «— (solaio o pavimento)») e
attraversamenti (tipo 'elenco': il vincolo lavorazioni_campi_tipo_check ammette 'elenco' per
pareti_cartongesso E attraversamenti), tutti livello base, non obbligatori, non normativi, non "serve al
prezzo". classe diventa «Classe di resistenza al fuoco» con ei_30…ei_180, rei_30…rei_180 («EI 30»…) e
da_definire («Da definire»; resta normativo, obbligatorio e serve al prezzo come prima: per ingegnere e
titolare "Da definire" ferma l'invio come ogni "da definire", sql/82; il rappresentante non è fermato,
sql/261). Spenti (attivo = false, dati e etichette restano per leggere le schede vecchie): minuti,
tipo_attraversamento, dimensioni_foro, posizione. numero_attraversamenti si chiama «Numero
attraversamenti (si conta dalle righe)». Righe di dati.attraversamenti: {tipo (valori del vecchio menu
tipo_attraversamento), quanti, unita 'mm'|'cm', diametro (mm) oppure base e altezza (cm), come_sopra
(true = zona della scheda), piano, locale, elemento, orientamento (zona della riga), nota, misura_testo
(solo misura di prima non numerica)}. COLONNE NUOVE: progetti_tecnici_schede.copia_prima_312 jsonb
({dati, dati_commerciali} di prima della migrazione; la scrive solo l'editor SQL: dal sito un update la
lascia com'era, una scheda nuova nasce null), progetti_tecnici.fonte_rilievo_data date (dal 1950) e
fonte_rilievo_dettaglio text (fino a 300; chi ha fatto il sopralluogo, quali documenti, chi ha
dichiarato). TRIGGER NUOVI: trg_progetti_tecnici_schede_attraversamenti (compartimentazione con
dati.attraversamenti: numero_attraversamenti = somma dei quanti, '' se nessuna riga ha il numero; anche
da console) e trg_progetti_tecnici_fonte_dettaglio (data e dettaglio li scrivono rappresentante,
ingegnere e titolare come fonte_rilievo; data non oltre domani, 22023; dettaglio senza spazi ai lati,
vuoto = null; editor libero). RPC scheda_compartimentazione_attiva() (authenticated; js/151 la usa per
sapere se c'è sql/312). Funzioni di migrazione compartimentazione_312_classe/_vuoto/_migra (nessun ruolo
del sito; servono alla prova; le toglie il ROLLBACK). MIGRAZIONE delle schede salvate (dati e
dati_commerciali, solo quelle con chiavi vecchie e copia_prima_312 vuota: si può rieseguire): classe +
minuti → una classe (ei/rei + 30-180 → ei_60 ecc.; già nuova = resta; "non_noto" in una delle due =
non_noto; tutto il resto, minuti «superiore», solo classe senza minuti o valori strani → da_definire).
Fonti: la voce della classe (se no quella dei minuti) diventa la fonte della classe nuova; il suo valore
passa alla classe nuova SOLO se classe e minuti avevano la stessa fonte e lo stesso file ed erano
validi, altrimenti resta quello di prima e la fonte risulta "il dato è cambiato dopo la fonte" (va
riconfermata: è il caso della scheda di produzione del 10/12, classe da una foto di targhetta e minuti
da un documento); la voce tiene prima_312 con le due voci di prima e la voce dei minuti si toglie (niente
fonte persa). Attraversamenti: tipo, numero, foro e posizione di prima → prima riga (foro "80" o "92,5
mm" → diametro in mm; altrimenti misura_testo col testo com'era, es. "300 × 200"; posizione → nota della
riga e come_sopra false; numero non numerico → nella nota). Sito: js/151 (riquadro «📍 Zona di
lavorazione» con la frase composta, righe con «+ Aggiungi attraversamento» e «🗑️ Togli», numero in sola
lettura, riferimento e data sotto «📜 Fonte del dato» con avviso giallo oltre 5 anni o data nel futuro,
data e dettaglio della fonte del rilievo nella scheda e nella finestra del progetto di js/17, «👁 Modulo
di prima» nascosto per la compartimentazione), agganci in js/56 (colonne del progetto in
apriSchedaMotore), js/17 (salvataggio del progetto, riga «Fonte del rilievo» del dettaglio), js/55
(etichetta del tipo 'elenco'). A valle (preventivo, copia di Acquisti, PDF per il fornitore e delle
schede, scheda cantiere js/32, vista dei rilievi del progetto) le righe si leggono come frasi
(valoreSchedaTecnica: «1) Cavi × 12 · Ø 80 mm · zona: come sopra»), la zona come 4 righe con le
etichette del catalogo, la fonte con «Rif. … · documento del …». ROLLBACK: 312-...-ROLLBACK.sql (editor,
contiene drop): schede migrate rimesse dalla copia (se la classe non è cambiata dopo la migrazione,
altrimenti la classe nuova divisa in classe + minuti), schede nate dopo: classe divisa e prima riga →
campi vecchi; catalogo, vincolo, colonne, trigger e funzioni come prima (provato: pg_dump dello schema
identico, dati rimessi uguali). Guide info-ing-36 e info-rap-61 (da aggiungere a index.html con lo
script). Prove (10/12, copia del database locale): 312-...-PROVA.sql OK (permessi, catalogo, migrazione
con 8 casi e ripetibile, numero dal database, copia_prima_312 protetta, data e dettaglio per ruolo e data
futura, rappresentante con classe vecchia rifiutata, riferimento e data tenuti dal trigger delle fonti);
CONTROLLO come atteso; matrice TUTTO OK; test/scheda-compartimentazione.spec.js TUTTO OK con sql/312
(1280 e 390 px, titolare e ingegnere) e con COMP_SENZA_SQL=1 dopo il ROLLBACK (scheda e dati salvati
identici con e senza js/151). Da sapere: test/migrazione-schede-2.spec.js usa i campi di prima della
compartimentazione (minuti, tipo, foro): sul database di prova con sql/312 va aggiornato.
Dopo sql/92 (F16.1 prezzo a scaglioni progressivi sul COSTO TOTALE, riserva imprevisti 3% e
blocco del margine 29% dopo la provvigione; decisioni di Toli E4, E3, E12, G1, G2 e scelte di
Erika del 03/12/2026; ESEGUITO il 03/12/2026 dall'editor (backup 2026-12-03-160847-pre92,
"CONFERMATO DA TOLI: sql/92"; anteprima: 85 preventivi aperti, 17 già sotto il 29% e liberi perché
vecchi; controllo in regola: 8, 3, 3, 16, 2, t, 2626.50, 19222.00, 31212.12, 10131.15, f, t, t, 0;
93 preventivi esistenti con controllo_margine false, nessuna riserva scritta; dall'editor perché
"on delete set null" ferma il server MCP); richiede
62, 67, 71, 73, 258, 309, tutti in produzione). Nessuna tabella nuova (matrice invariata, nessun
-REGISTRO-CANCELLAZIONI). Colonne NUOVE: impostazioni.ricarico_scaglioni jsonb (predefinito
[{fino_a:2000,ricarico:70},{fino_a:10000,ricarico:55},{fino_a:50000,ricarico:45},{fino_a:null,
ricarico:41}], vincolo ricarico_scaglioni_validi: fino_a crescenti, ultimo vuoto, ricarico 0-500;
la scrive solo il titolare: policy impo_update + trigger trg_impostazioni_ricarico, registro delle
azioni di impostazioni), preventivi.margine_sblocco_fino_a / _da / _da_nome / _il / _motivo (solo
con sblocca_margine_preventivo: trigger, 42501 per ogni altra scrittura del sito; un preventivo
nuovo o una revisione nascono senza) e preventivi.riserva_imprevisti (la scrive il database al PDF
o all'invio, solo sui preventivi con controllo_margine: budget della squadra per F18.12, mai nel
PDF del cliente) e preventivi.controllo_margine boolean (vedi "preventivi già fatti").
PREVENTIVI GIÀ FATTI (scelta vincolante di Erika del 03/12): sql/92 NON aggiorna nessuna riga di
preventivi né di preventivi_voci (provato: impronta md5 delle due tabelle, con le colonne di prima,
identica prima e dopo il file). Il blocco del 29% (PDF, invio, sconto del rappresentante), la riserva
scritta e lo sblocco valgono solo con preventivi.controllo_margine = true. Modo scelto (il più
solido): colonna aggiunta con default false (le righe esistenti lo leggono senza essere riscritte,
nessun trigger lanciato), poi default true, e il trigger d'inserimento la imposta sempre da sé;
nessun utente del sito la cambia (42501). Scartati data di creazione o numero di confine perché
creato_il e numero si possono scrivere in un inserimento dal sito. I preventivi di prima si
comportano come oggi anche se rifanno il PDF, si rinviano o ricevono sconti; nel sito riquadro e
bottone compaiono anche su di loro solo come informazione ("Preventivo fatto prima delle nuove
regole del margine"), senza blocco né sblocco; i prezzi cambiano solo se Acquisti preme il bottone.
REVISIONI (sql/131, decisione di Erika del 03/12): una revisione segue il suo preventivo di partenza
R0 (si risale preventivo_padre_id, che scrive solo nuova_revisione_preventivo): R0 di prima = nessun
blocco, R0 nato dopo sql/92 = regole nuove. Lo decide UNA funzione,
preventivo_soggetto_al_blocco(padre) (interna): se il titolare chiede il contrario si ridefinisce
solo lei (es. "select true" = anche le revisioni dei preventivi di prima col blocco).
CORREZIONE DEL CONTROLLO (03/12): il blocco, il riepilogo e la richiesta di sblocco usano il MINORE
tra il totale scritto dal sito e l'imponibile RICALCOLATO dalle voci (imponibile_voci_preventivo,
interna: round(Σ quantità x prezzo al cliente, 2) meno gli sconti del rappresentante sulle voci,
poi lo sconto sul totale, come sql/309): voci abbassate dopo il salvataggio o un totale alzato a
mano da console non passano più. puo_sbloccare del riepilogo come delega_sblocco (anche il
delegato generale con il titolare assente). Regole NUOVE (tabella di
sql/62, le cambia il titolare da Regole, storico regole_storico): riserva_imprevisti_perc 3,
provvigione_forniture_perc 5, provvigione_manutenzione_perc 10; il margine minimo è la regola GIÀ
esistente margine_minimo_totale 29 (nessuna colonna impostazioni.margine_minimo, sarebbe un
doppione); le 3 regole NON sono in REGOLE_PREDEFINITE di js/01 (senza sql/92 comparirebbero tra le
Regole e salvarle darebbe errore). CONTI (in centesimi, uguali nel sito): costo = round(Σ quantità x
costo di TUTTE le voci, 2); riserva = round(costo x 3%, 2); ricarico_progressivo(costo con riserva)
a tranche (70% sui primi 2.000, 55% fino a 10.000, 45% fino a 50.000, 41% oltre; il prezzo cresce
sempre); pavimento = round(costo con riserva / (1 - 29% - provvigione), 2) con provvigione 0 senza
venditore (clienti.rappresentante_id con ruolo rappresentante), 10% se il preventivo è di un
contratto (clienti_periodicita.preventivo_id o un rinnovo), altrimenti 5% (E12); prezzo proposto =
il maggiore; margine = (totale_imponibile già scontato - costo con riserva - provvigione) /
imponibile, in % con 2 decimali (31.212,12 con costo 20.600 e 5% = 29,00%). RPC del sito:
ricarico_scaglioni_attivo(), parametri_ricarico_scaglioni() (tutti gli utenti attivi),
ricarico_progressivo(costo, scaglioni), riepilogo_prezzo_preventivo(id) (jsonb con costo,
riserva, tranche, ricarico medio, pavimento, prezzo proposto, provvigione, margine, sblocco,
puo_sbloccare; solo titolare e commerciale, 42501 agli altri), costo_totale_preventivo(id),
prezzo_proposto_preventivo(id), margine_preventivo(id) (stessi permessi),
sblocca_margine_preventivo(id, fino_a, motivo) (delega_sblocco('sblocco_margine'): titolare o
delegato entro il tetto; fino_a sotto il minimo, max 2 decimali, motivo 3-1000; fino_a vuoto =
togli), chiedi_sblocco_margine_preventivo(id, motivo) (Acquisti e titolare: decisione
'sblocco_margine' con apri_decisione_titolare). Interne (nessun utente del sito):
calcolo_prezzo_preventivo, aliquota_provvigione_preventivo, imponibile_voci_preventivo,
preventivo_soggetto_al_blocco, trg_preventivi_margine; il trigger
trg_preventivi_zz_margine (BEFORE, ultimo dei preventivi, dopo trg_preventivi_00_sconto) rifiuta
(22023, "Margine del X% dopo la provvigione, sotto il minimo del 29%...", al rappresentante senza
numeri) preventivo_cliente_pdf_path e inviato_a_rappresentante_il nuovi sotto la soglia (minimo o
sblocco più basso), anche per il titolare; liberi: editor SQL, costo 0 (preventivo integrativo del
rappresentante di sql/56), PDF esterno del titolare. controllo_sconto_preventivo (aggancio di
sql/258/309) ridefinita: lo sconto del rappresentante che porta il margine sotto si ferma
(prudente sul centesimo), togliere o abbassare uno sconto sempre ammesso, sconto di Acquisti sulla
voce mai fermo (E3). SCELTE DA CONFERMARE DA TOLI: 10% solo con il preventivo collegato a un
contratto (prima vale il 5%); il titolare non è esentato (sblocca anche per sé, con il motivo);
costo 0 = niente controllo; la riserva usa la percentuale di oggi (quella al PDF resta sul
preventivo). Nel sito: js/133-ricarico-scaglioni.js (caricato dopo js/132 e prima di js/19):
riquadro "💶 Prezzo a scaglioni e margine" sotto i totali dell'editor delle voci
(pvv-ricarico-scaglioni: costo, riserva, tranche, ricarico medio, pavimento, prezzo proposto,
imponibile dopo gli sconti, provvigione, margine; 🔒 sotto il minimo; sblocco con motivo),
bottone "📈 Applica prezzi a scaglioni (P)" (applicaPropostaPrezziPreventivo in js/18c: il
prezzo del totale ripartito sulle voci in proporzione al costo, voci a costo 0 invariate,
resto di arrotondamento sulla voce più costosa con quantità 1); avviso giallo sulla riga sotto il
minimo (solo avviso); controllaMarginePrimaDiPdf in generaPreventivoClientePDF (dopo il
salvataggio delle voci) e in inviaPdfClienteATitolareERappresentante (NON in
inviaPreventivoPerApprovazione, non collegata): finestra m-sblocco-margine (titolare "🔓 Sblocca e
continua" con fino a e motivo, poi rifà l'azione; Acquisti "🙋 Manda la richiesta al titolare");
PDF caricato e rifiutato dal database = file tolto (js/18e, js/53); quotazione del fornitore
(js/18b) con il fattore del preventivo; Impostazioni > "📈 Ricarico a scaglioni dei preventivi"
(si-ricarico-card, solo titolare, con esempi). ricaricoFornituraDaCosto (70/45/35/30/25 per
riga) resta in js/18c per il sito senza sql/92, finché Toli non dice di toglierla. F16.3 (fasce dei
prodotti con fascia attiva): vedi "Dopo sql/94". Guide info-com-54, info-rap-51, info-tit-99.
Prove: 92-...-PROVA.sql (copia del database locale: 0-11, PROVA sql/92 OK due volte; in più dopo
il controllo: voci abbassate a 12.500 con il totale vecchio e totale alzato a 50.000 da console
rifiutati; punto 10 preventivi di prima sotto il 29% con PDF, invio, sconto e PDF rifatto come
oggi, 5 preventivi veri del backup con PDF ammesso, segno non falsificabile; punto 11 revisioni R1 e
R2 di un preventivo di prima senza blocco, revisione di un preventivo nuovo bloccata; conti 2.626,50 /
19.222 / 31.212,12 / 10.131,15, prezzo crescente da 0 a 70.000, blocco di PDF e invio, sblocco e
revoca, richiesta, permessi di rappresentante, segreteria, tecnico, anon, scaglioni e riserva solo
del titolare, sconto del rappresentante fermo e con lo sblocco ammesso); ROLLBACK con schema
identico (pg_dump); test/ricarico-scaglioni.spec.js (Acquisti, titolare, rappresentante; copia
con SMOKE_REST_URL di un PostgREST sulla copia e SMOKE_DB_NAME, variabile aggiunta anche a
sconto-per-voce, sconto-rappresentante, annulla-preventivo, revisioni-preventivo,
margine-categorie) TUTTO OK con sql/92 e con RICARICO_SENZA_SQL=1 dopo il rollback; le cinque
regressioni e lo smoke TUTTO OK con e senza sql/92. Senza sql/92: tutto come prima (anche l'impronta dei dati), nessuna
richiesta in errore (il sito sa che il 92 c'è dalla regola riserva_imprevisti_perc, letta con le
regole al login; solo allora chiama parametri_ricarico_scaglioni).
Dopo sql/94 (F16.3 pavimento per riga con la provvigione e le tre fasce dei prodotti con
fascia attiva; decisione di Toli T3 del 03/11 e vincoli di Erika del 03/12/2026; DA ESEGUIRE:
preparato e provato il 03/12 su una copia del database locale con sql/92, in produzione solo dopo
la pubblicazione del sito, il backup (sql/BACKUP.md), l'anteprima e "CONFERMATO DA TOLI: sql/94";
nessuna parola di cancellazione, anche dal server MCP; richiede 62; sql/92 non serve ma ne usa le
regole delle provvigioni nell'anteprima del sito). Nessuna tabella nuova (matrice invariata,
nessun -REGISTRO-CANCELLAZIONI: il registro delle azioni del catalogo c'è già da sql/93).
NULLA DI GIÀ FATTO SI TOCCA (vincolo di Erika): nessun UPDATE/INSERT di prodotti, DDT, preventivi o
fatture; colonne con default costante (nessuna riga riscritta); fascia_attiva parte false per
tutti (provato: impronta md5 del catalogo con le 14 colonne di prima e di ddt_righe,
preventivi_voci, fatture_righe, ddt, preventivi identica prima e dopo il file e dopo il rollback).
Il listino di prezzi-v2.md §2.3 NON si carica (serve l'ok del titolare); l'elenco dei prodotti da
accendere lo approva Toli (seconda query dell'anteprima: candidati estintori, piantane, cartelli,
registro, manichette, maniglioni con le righe di DDT del 2026 e il prezzo con la fascia).
Colonne NUOVE di prodotti_catalogo: fascia_attiva (false), unita_prezzo, famiglia_gq, soglia_gq
(> 0), minuti_lavoro, materiale_costo (voci di servizio), provvigionabile (true),
tipo_provvigione (manutenzione | fornitura_lavori), sotto_minimo_ammesso (false), costo_ultimo,
costo_ultimo_il (scritta dal trigger se non data), costo_fasce e costo_fasce_fonte (servizio |
ultimo | listino: il costo dell'ultimo calcolo, solo il trigger); vincolo
prodotti_catalogo_fasce_check. Regole NUOVE (gruppo margini, NON in REGOLE_PREDEFINITE di js/01;
il sito sa che sql/94 c'è dalla regola fascia_cliente_perc): fascia_grandi_quantita_perc 3,
fascia_cliente_perc 15, fascia_non_cliente_perc 30, prezzo_minimo_voce 3,
sconto_listino_fornitore_perc 70, costo_mezzo_giorno 30, resa_lavoro_perc 85,
tecnici_voce_servizio 1 (margine = margine_minimo_totale 29 già esistente). CONTI: pavimento =
costo / (1 − 29% − p), p provvigione in frazione (0 di default, F16.43 la passerà dal cliente);
fasce = pavimento × 1,03 / 1,15 / 1,30 per eccesso a 0,10 € (ceil sul valore a 6 decimali), mai
sotto 3 € salvo sotto_minimo_ammesso; costo 100: 145,10 / 162,00 / 183,10, con p 10% GQ 168,90.
Costo: voce di servizio (minuti_lavoro > 0) = materiale + minuti × (costo_operaio_giorno ×
tecnici + costo_mezzo_giorno) / (8 × resa) (26,47 €/ora); poi costo_ultimo; altrimenti listino ×
(1 − sconto_listino_fornitore_perc) = stima (in giallo nel sito). Funzioni: pavimento_prodotto(costo,
p, margine) e fasce_prodotto(costo, p, margine, minimo, sotto_minimo, gq, cliente, non_cliente)
(immutable, calcoli puri, utenti collegati sì, anon no); interne costo_prodotto_fasce e
trg_prodotti_catalogo_fasce (BEFORE INSERT OR UPDATE: con fascia_attiva riscrive SEMPRE i 3 prezzi
con p = 0, anche dopo l'import o un prezzo scritto a mano; senza fascia non tocca niente; spenta la
fascia i prezzi restano gli ultimi). Permessi invariati: il catalogo lo scrive solo il titolare
(cat_modify); Acquisti e gli altri da console: update 0 righe, insert 42501. SCELTE DA CONFERMARE
DA TOLI: prezzi salvati con p = 0; cliente = contratto non scaduto e non "non rinnovato" (la soglia
dei 300 € e la tolleranza di 30 giorni sono di F7.21); prodotto acceso con costo 0 = 3 €.
Nel sito: js/14 "una sola funzione" prezziCatalogo (fascia attiva = prezziDaCosto, gemella di
fasce_prodotto: uguale al database su 1.000.000 di conti, ogni centesimo da 0,01 a 2.000 € per p 0;
2,5; 5; 10; 12,5%; altrimenti i moltiplicatori di sempre 1,70/1,85/1,25, che restano) usata da
anteprima e import (moltiplicatori; i prodotti accesi li ricalcola il trigger), Modifica (sconto
del fornitore dalla regola: 70 = come prima, non più fisso) e + Aggiungi prodotto (senza fascia la
formula di prima base = listino − listino × 0,70, base + base × 0,70 / 0,85 / 0,25: correzione del
controllo, 0 differenze al centesimo su 300.000 listini, listino 7 = 3,57 / 3,89 / 3,00); js/134-fasce-
prodotti.js (dopo js/133, prima di js/19): riga "🏷️ Fascia attiva" sotto la descrizione dei
prodotti accesi (soglia GQ; costo per titolare e Acquisti, stima in giallo), bottone "🏷️ Fasce"
del titolare → finestra m-fasce-prodotto con anteprima con e senza provvigione del tipo (5%/10%,
regole di sql/92); js/42 DDT: righe del catalogo di un prodotto acceso (solo per chi vede i prezzi)
al prezzo cliente (contratto valido) o non cliente, grandi quantità dalla soglia (somma della
famiglia_gq), prezzo cambiato a mano non toccato, sotto il pavimento solo avviso giallo; "non cliente" solo se la
lettura del contratto è riuscita: se va in errore la riga resta al prezzo cliente come oggi con
l'avviso giallo "contratto del cliente non letto"; js/43
invariato (le bozze prendono il prezzo del DDT). Guide info-com-55, info-tit-100.
Prove: 94-...-PROVA.sql (supabase_admin, copia del database locale con sql/92: 0-5, PROVA sql/94
OK due volte; conti, minimo, sotto minimo, nessuna fascia sotto il 29% su 5.000 costi × 5 p, fascia
accesa con stima e ultimo costo, prezzo a mano e import riscritti, regola cambiata, fascia spenta,
voce di servizio, vincolo, permessi di Acquisti, tecnico, anon); ROLLBACK con schema identico
(pg_dump) e impronte identiche; test/fasce-prodotti.spec.js (titolare, Acquisti a 390 px; copia con
SMOKE_REST_URL e SMOKE_DB_NAME) TUTTO OK con sql/94 e con FASCE_SENZA_SQL=1 dopo il rollback;
regressioni ricarico-scaglioni, sconto-per-voce, annulla-preventivo e smoke TUTTO OK con sql/94
(smoke anche senza); matrice dei permessi TUTTO OK con e senza sql/94.
Nota: la pagina Catalogo e la ricerca del DDT leggono al massimo 1.000 prodotti (limite di PostgREST,
già oggi: 1.364 nel catalogo); non toccato.
Dopo sql/95 (F16.4 storico dei costi, avviso quando il costo cambia oltre la soglia, preventivi
"da rivalidare"; piano del titolare e vincoli di Erika del 03/12/2026; DA ESEGUIRE: preparato e
provato il 03/12 su una copia del database locale con sql/92 e sql/94; in produzione DOPO sql/94,
la pubblicazione del sito, il backup (sql/BACKUP.md), l'anteprima e "CONFERMATO DA TOLI: sql/95";
nessuna parola di cancellazione nel file (va anche dal server MCP), poi il
-REGISTRO-CANCELLAZIONI dall'editor; richiede 62, 67, 92, 94). NULLA DI GIÀ FATTO SI TOCCA: nessun
UPDATE/INSERT di prodotti, preventivi, voci, DDT o fatture; nessun ricalcolo automatico di prezzi
quando cambia un costo (solo storico, avviso ed elenco da ricontrollare; chi vuole aggiorna a mano);
il blocco del 29% resta quello di sql/92 (qui nessun blocco). Provato: impronte md5 di catalogo,
preventivi, voci (colonne di prima), ddt, ddt_righe, fatture_righe identiche prima e dopo il file e
dopo il rollback. TABELLA NUOVA storico_costi (id, prodotto_id, codice, costo_prima, costo,
variazione_perc, soglia_perc, oltre_soglia, origine catalogo | editor | arrivo_merce | import,
utente_id, utente_nome, creato_il, visto_il, visto_da, visto_da_nome; vincolo storico_costi_check;
nessuna chiave esterna, come ddt_righe.prodotto_id): RLS, policy storico_costi_lettura (titolare e
commerciale), nessuna scrittura dal sito (grant solo select), 10 righe nella matrice, registro delle
azioni (insert/update nel file, delete nel -REGISTRO-CANCELLAZIONI). La scrive il trigger
trg_prodotti_catalogo_storico_costi (AFTER INSERT OR UPDATE OF costo_ultimo su prodotti_catalogo:
una riga per ogni costo nuovo e diverso; primo costo = storico senza avviso; origine dal parametro
di sessione toli.origine_costo per F16.13, altrimenti catalogo dal sito o editor). COLONNA NUOVA
preventivi_voci.prodotto_id (senza default né chiave esterna, indice parziale): la scrive il sito
solo per le voci nuove prese con "📦 Dal catalogo"; nuova_revisione_preventivo la copia da sola
(copia tutte le colonne). REGOLA NUOVA variazione_costo_avviso_perc 3 (gruppo margini, verso sopra,
NON in REGOLE_PREDEFINITE di js/01: il sito sa che sql/95 c'è da questa regola). Le fasce dei
prodotti accesi le ricalcola già il trigger di sql/94 (nessun cambio). "DA RIVALIDARE" (non una
colonna né uno stato: preventivi_stato_check intatto, il preventivo non si riscrive) = calcolato da
rivalidazione_calcolo(preventivo) (interna): stato inviato o inviato_a_rappresentante, non
sostituito, controllo_margine (solo i preventivi nuovi di sql/92), una voce con prodotto_id il cui
costo_ultimo è salito sopra costo_unitario e margine dopo la provvigione con i costi di oggi sotto la
soglia (minimo o sblocco); conto = calcolo_prezzo_preventivo di sql/92 con il costo sostituito dal
MAGGIORE tra costo della voce e costo di oggi (il calo non conta sui preventivi già fatti). Esce
dall'elenco da solo: revisione (R0 sostituita), esito, sblocco del titolare, costo che torna giù.
RPC del sito (solo titolare e commerciale, 42501 agli altri anche da console; anon no):
rivalidazione_preventivo(id), preventivi_da_rivalidare() (jsonb: numero, revisione, cliente,
margine_perc, margine_oggi_perc, soglia, prodotti_saliti...), avvisi_costi() (variazioni oltre la
soglia non viste, con preventivi_inviati che contengono il prodotto), segna_variazione_costo_vista(id).
Esempio (PROVA e test): costo 100 → 105 (+5%): fasce 152,40 / 170,10 / 192,30, preventivo inviato
a 148 € da 30,41% a 26,93% = da rivalidare; 148 € e la voce a 100 restano. SCELTE DA CONFERMARE DA
TOLI: storico solo da sql/95 in poi; avviso anche quando il costo scende oltre il 3%; Acquisti vede
tutti i preventivi da rivalidare (come il riepilogo di sql/92); i preventivi di prima non entrano.
Nel sito: js/135-costi-catalogo.js (dopo js/134, prima di js/19): bottone "📦 Dal catalogo" accanto
a "+ Aggiungi voce" (js/18c, sopra e in fondo) → finestra m-catalogo-voce (voce con descrizione,
unità NR = pz, costo del catalogo come costoProdottoFasce, prezzo cliente, prodotto_id; js/18e lo
salva solo per le voci nuove); sotto la voce collegata "📦 Dal catalogo: codice" e, se il costo di
oggi è diverso, "Usa il costo di oggi" (solo se premuto); in cima all'editor avviso giallo
"🔁 Preventivo da rivalidare" (renderCostiPreventivo avvolta: legge i prodotti delle voci e
rivalidazione_preventivo solo se c'è una voce collegata); js/14 Catalogo "📈 Costi" (prodotti con
l'ultimo costo, titolare e Acquisti) → finestra m-storico-costi; js/46 righe "📈 Costi dei prodotti
cambiati oltre la soglia" e "🔁 Preventivi inviati da rivalidare" (Acquisti e titolare) → finestra
m-costi-cambiati con "✓ Visto" e "Apri"; js/134 dopo 💾 Salva del titolare messaggio con la
variazione e i preventivi da rivalidare. Guide info-com-56, info-tit-101. Prove:
95-...-PROVA.sql (supabase_admin, copia del database locale con sql/92 e sql/94: 0-12, PROVA sql/95
OK due volte; storico, soglia, fasce, nessuna riscrittura, avvisi, elenco, preventivo di prima e
bozza esclusi, calo, sblocco, esito, revisione, origine, permessi di tecnico, rappresentante,
segreteria, anon, storico non scrivibile nemmeno dal titolare, Acquisti non cambia il costo);
ROLLBACK con schema identico (pg_dump) e impronte identiche; test/costi-catalogo.spec.js (Acquisti
anche a 390 px, titolare, rappresentante da console; copia con SMOKE_REST_URL e SMOKE_DB_NAME) TUTTO
OK con sql/95 e con COSTI_SENZA_SQL=1 dopo il rollback; regressioni ricarico-scaglioni,
fasce-prodotti, annulla-preventivo, sconto-per-voce e smoke TUTTO OK con sql/95 (smoke anche
senza); matrice dei permessi TUTTO OK con sql/95. Senza sql/95: tutto come prima, nessuna richiesta
in errore.
Dopo sql/96 (F16.5 regole dei prezzi: chiavi del piano dei prezzi; decisioni di Toli E11, E12, E4 e
vincoli di Erika del 03/12/2026; DA ESEGUIRE: preparato e provato il 03/12 su una copia del database
locale con sql/92, 94 e 95; in produzione dopo la pubblicazione del sito, il backup (sql/BACKUP.md),
l'anteprima e "CONFERMATO DA TOLI: sql/96", DALL'EDITOR (cambia il vincolo delle unità con drop
constraint: il server MCP lo rifiuta); richiede 62 (e 07, 11); NON richiede 92, 94, 95; l'ordine con
sql/94 non conta). Nessuna tabella nuova (matrice invariata, nessun -REGISTRO-CANCELLAZIONI: regole ha
già regole_storico). NULLA DI GIÀ FATTO SI TOCCA: nessun UPDATE di prodotti, preventivi, voci, DDT,
fatture, impostazioni (provato: impronte md5 identiche prima e dopo il file e dopo il rollback).
CHIAVI RIUSATE (nessun doppione): costo_operaio_giorno 150 (sql/62, E11, UNICA chiave del costo),
margine_minimo_totale 29, anticipo_percentuale 50, controllo_km_oltre 150 (F16.16), giorni_preavviso_
rinnovo (colonna), provvigione_forniture_perc 5 e provvigione_manutenzione_perc 10 (sql/92, E12, uguali
per venditore interno ed esterno: il 2,5% non c'è), scaglioni impostazioni.ricarico_scaglioni (sql/92,
E4), fasce e prezzo_minimo_voce (sql/94: NON inserite qui, il sito riconosce sql/94 da
fascia_cliente_perc). costo_mezzo_giorno 30 e resa_lavoro_perc 85: stesse righe di sql/94, inserite
solo se mancano. REGOLE NUOVE (34, NON in REGOLE_PREDEFINITE di js/01; il sito sa che sql/96 c'è da
giornata_prezzo_ore): gruppo prezzi (21) giornata_prezzo_ore 8, minuti_fissi_intervento 15,
maggiorazione_viaggio_perc 25 (K_viaggio 1,25), pasto_oltre_ore 3, costo_pasto 25, costo_pernotto 35,
pratica_ufficio_euro 6, diritto_uscita_minimo 35, attesa_compresa_min 10 (oltre si fattura),
pedaggio_euro_km 0,06, pedaggio_oltre_km 30, km_limite_contratti 300, zona_1..4_km 30/60/100/180,
maggiorazione_urgenza_perc 50, maggiorazione_notte_perc e maggiorazione_festivi_perc VUOTE (consulente
del lavoro), annullamento_penale_ore 24, coordinamento_subappaltatore 25; gruppo contratti_prezzi (13)
soglia_contratto_cliente 300, tolleranza_contratto_gg 30, tetto_aumento_annuo_perc 25,
clausola_adeguamento_perc 5, clausola_adeguamento_preavviso_gg 30, quota_giro_divisore 4,
quota_giro_minima 15, giro_minimo_clienti 4, attribuzione_cliente_mesi 24, soglia_revisione_perc 80
(uso da confermare), anticipo_sopra_euro VUOTA (= sempre), capacita_ore_mese 145, soglia_capacita_perc
85. Vincolo regole_unita_check con le unità nuove euro_km e mesi. Prezzo dell'abbonamento della sede:
di F22.15, non qui. Soglia 3.000 € del rappresentante: NON nelle regole (D14). Descrizioni nuove di
costo_operaio_giorno (unica chiave del costo) e tariffa_oraria_standard (tariffa FATTURATA).
TARIFFA ORARIA: costo_orario_regole(tecnici default 1, con_mezzo default true) (utenti attivi, anon
no) = (costo_operaio_giorno × tecnici [+ costo_mezzo_giorno]) / (giornata_prezzo_ore × resa), 4
decimali: 22,0588 a persona, 26,4706 con il mezzo (come il costo orario delle voci di servizio di
sql/94). Il calcolo NON torna i 35 € di impostazioni.tariffa_oraria_standard (prezzo, non costo):
per il vincolo di Erika la colonna resta com'è (la leggono js/43 e le bozze; sql/45-46 invariati) e
il calcolo si mostra solo come informazione. DOPO OGNI MODIFICA di una regola dei gruppi margini,
prezzi, contratti_prezzi il trigger trg_regole_prezzi_dopo_modifica (AFTER UPDATE OF valore su regole)
(a) per le regole che entrano nel conto delle fasce chiama ricalcola_fasce_prodotti() (interna: ri-
salva i prodotti con fascia_attiva, il trigger di sql/94 riscrive i 3 prezzi; senza sql/94 = 0; oggi
in produzione nessun prodotto acceso) e (b) AGGANCIO F16.38: se esiste public.prova_margine_uscita()
la chiama; un suo errore annulla il salvataggio della regola (F16.38, sql/116, crea solo quella
funzione). Il diritto di uscita (calcola_uscita di F16.36) dovrà leggere queste regole al momento.
NON allineato: costo_prodotto_fasce di sql/94 usa ancora 8 ore fisse invece di giornata_prezzo_ore
(da allineare dopo l'esecuzione di 94, con conferma). Nel sito: js/136-regole-prezzi.js (dopo js/135,
prima di js/19): riquadro "🧮 Conti delle regole dei prezzi" (si-regole-conti) in cima alle Regole
(costo orario, con il mezzo, 2 tecnici, minimo di un'ora al margine minimo, tariffa fatturata con
avviso giallo se sotto il minimo, voce di servizio da 10 minuti con le fasce se c'è sql/94 e quanti
prodotti accesi), aggiornato mentre si scrive; riga si-tariffa-calcolata sotto la tariffa di Soglie e
tariffe (solo informazione); js/10 chiama mostraContiRegolePrezzi e aggiunge al messaggio di Salva
regole "fasce dei prodotti accesi ricalcolate"; js/01 gruppi prezzi e contratti_prezzi, unità euro_km
e mesi; js/43 non toccato. Guida info-tit-102 (e info-tit-100 aggiornata). Prove:
96-regole-prezzi-PROVA.sql (supabase_admin, copia con 92, 94, 95: 0-5, PROVA sql/96 OK; anche con la
prova finta del 29% che rifiuta la resa 75; permessi di Acquisti, tecnico, rappresentante, segreteria,
anon); ROLLBACK con schema identico (pg_dump) e impronte identiche; test/regole-prezzi.spec.js
(titolare, Acquisti a 390 px e rappresentante da console; copia con SMOKE_REST_URL e SMOKE_DB_NAME)
TUTTO OK con sql/96 e con REGOLE_PREZZI_SENZA_SQL=1 dopo il rollback. Senza sql/96: tutto come prima.
Dopo sql/104 (F16.18 rese e giorni uomo; piano del titolare, decisione di Toli E11 e vincoli di
Erika del 03/12/2026; DA ESEGUIRE: preparato e provato il 03/12 su una copia del database locale con
sql/92, 94, 95 e 96; in produzione dopo la pubblicazione del sito, il backup (sql/BACKUP.md),
l'anteprima e "CONFERMATO DA TOLI: sql/104", DALL'EDITOR (la chiave esterna "on delete cascade"
verso preventivi ferma il server MCP), poi il -REGISTRO-CANCELLAZIONI dall'editor; richiede 07, 37,
62, 67, 75; NON richiede 92, 94, 95, 96). NULLA DI GIÀ FATTO SI TOCCA: nessuna riga di preventivi,
voci, commesse, lavorazioni della commessa, ore o regole esistenti scritta o cambiata; nessuna
colonna aggiunta a tabelle esistenti (provato: impronte md5 identiche prima e dopo il file e dopo il
rollback; schema identico dopo il rollback con pg_dump). TABELLE NUOVE (RLS, policy per ruolo con
ruolo_corrente(), 30 righe nella matrice, registro delle azioni; cancellazioni nel
-REGISTRO-CANCELLAZIONI): rese (lavorazione_codice → lavorazioni.codice, descrizione, unita_misura,
quantita_giorno, persone 1-30, fonte titolare | capo_tecnico | scheda_fornitore | lavoro_simile |
giornali, fonte_nota, provvisoria, attiva, versione +1 a ogni cambio dei numeri (trigger
trg_rese_prima, interna), creata_*/aggiornata_*; una sola attiva per lavorazione, unità e
dettaglio; lettura titolare, capo tecnico, commerciale; inserimento e modifica titolare e capo
tecnico, commerciale solo inserimento con provvisoria = true; nessuna cancellazione: Spegni),
fattori_resa (condizione altezza | accessi | piano_senza_ascensore | notturno_festivo |
cantiere_abitato, descrizione, moltiplicatore 0,5-5, lavorazione_codice o null = tutte, attivo,
versione; trigger trg_fattori_resa_prima; stessi permessi, Acquisti solo lettura),
preventivi_giorni_uomo (una riga per preventivo, on delete cascade: righe jsonb con resa, versione,
quantità, fattore, giorni squadra e giorni uomo per resa, fattori jsonb, passo, giorni_calcolati,
giorni_uomo, giorni_squadra, persone, motivo_correzione dalla lista accesso_difficile |
quantita_rilievo | indicazione_capo_tecnico | lavoro_simile | squadra_diversa | vincoli_cliente
(obbligatorio se giorni_uomo è diverso dai calcolati), costo_giorno = regola costo_operaio_giorno al
momento del salvataggio (E11: chiave letta, nessun valore nel codice), costo_manodopera, provvisoria,
tempi_consegna; lettura titolare e commerciale, scrittura solo con la RPC). REGOLA NUOVA
giorni_uomo_arrotondamento 0,5 giorni (gruppo margini, NON in REGOLE_PREDEFINITE di js/01: il sito sa
che sql/104 c'è da questa regola). CONTI (calcolo_giorni_uomo, interna; gemella calcoloGiorniUomo di
js/137): voci con la stessa resa sommate; giorni squadra = per eccesso al passo di (quantità ×
prodotto dei fattori che valgono per quella lavorazione / quantità al giorno); giorni uomo = giorni
squadra × persone; costo = giorni uomo × costo_operaio_giorno (6 porte, resa 3 con 2 persone = 2 gg ×
2 persone = 4 giorni uomo = 600 €; con altezza 1,2: 2,5 × 2 = 5). RPC: salva_giorni_uomo_preventivo
(preventivo, righe [{resa_id, quantita, voce}], fattori uuid[], giorni_uomo o null, motivo,
tempi_consegna) (titolare e commerciale; dopo l'esito del cliente solo il titolare; NON scrive voci),
giorni_uomo_commessa(commessa) (titolare e capo tecnico: lavorazioni con le ore stimate = giorni uomo
della riga, scalati se il totale è corretto, × giornata_prezzo_ore di sql/96 o 8, a quarti d'ora;
niente costi). Gli altri ruoli 42501 anche da console, anon niente. SCELTE DA CONFERMARE DA TOLI:
arrotondamento per eccesso riga per riga; fattori moltiplicati tra loro; correzione sul totale;
nessuna resa di partenza (i numeri "una resa per famiglia" li dà Toli: l'anteprima conta 8
lavorazioni attive senza resa); le revisioni (nuova_revisione_preventivo, non toccata) non copiano i
giorni uomo; avviso all'invio solo per preventivi con un progetto o con i giorni già calcolati.
Nel sito: js/137-rese-giorni-uomo.js (dopo js/136, prima di js/19): riquadro "👷 Giorni squadra e
manodopera" (pvv-giorni-uomo, aggancio in disegnaVociPreventivo di js/18c; renderCostiPreventivo
avvolta per leggere la riga) con avviso giallo se mancano giorni squadra o tempi di consegna;
finestra m-giorni-uomo ("👷 Calcola dalle rese": resa proposta per voce dalle parole della
descrizione e dall'unità, condizioni del cantiere, correzione con il motivo della lista, tempi di
consegna, anteprima della voce; "💾 Salva giorni e tempi"; "➕ Salva e aggiungi la voce" = voce NUOVA
di manodopera in giorni al costo del giorno, prezzo 0 da mettere, nessuna voce già scritta cambiata;
"➕ Resa provvisoria" con la fonte obbligatoria); finestra m-rese ("📏 Rese e fattori": elenco,
➕ Resa, ✏️ Modifica, ✅ Conferma, ⏸ Spegni, ➕ Fattore; Acquisti in lettura più resa provvisoria);
Impostazioni > "📏 Rese e giorni uomo" (si-rese-card, titolare; riga in loadImp di js/10);
avvisoGiorniSquadraPrimaInvio in inviaPdfClienteATitolareERappresentante e
inviaPreventivoPerApprovazione (js/18e): confirm "Non è un blocco: OK = invia comunque"; js/35
caricaProposteLavorazioni: righe "dalla resa" con le ore stimate (proposteLavorazioniDalleRese),
spuntate al posto delle voci, bottone "📏 Rese" (lvo-rese). Guide info-com-57, info-ct-64,
info-tit-103. Prove: 104-...-PROVA.sql (supabase_admin, copia: 67 ok due volte; rese, versione,
lavorazione fissa, doppioni, Acquisti solo provvisorie, conti 4 / 5 / 6 giorni, correzione con e
senza motivo, multipli del passo, costo che segue la regola (160 → 640), permessi di capo tecnico,
tecnico, rappresentante, segreteria, anon, ore della commessa scalate, esito, resa spenta, bozza
cancellata); ROLLBACK con schema identico (pg_dump) e impronte identiche;
test/rese-giorni-uomo.spec.js (capo tecnico, Acquisti anche a 390 px, titolare, tecnico e
rappresentante da console; copia con SMOKE_REST_URL e SMOKE_DB_NAME, variabile aggiunta anche a
giornale-caposquadra) TUTTO OK con sql/104 e con RESE_SENZA_SQL=1 dopo il rollback; regressioni
ricarico-scaglioni, regole-prezzi, annulla-preventivo, giornale-caposquadra e smoke; matrice dei
permessi TUTTO OK con sql/104. Senza sql/104: tutto come prima, nessuna richiesta in più.
ROLLBACK: 104-...-ROLLBACK.sql (editor; le voci di manodopera aggiunte restano voci normali).
Dopo sql/111 (F16.33 prezzo a mercato: storico dei prezzi, semaforo delle voci e delle offerte,
due offerte sopra 5.000 €, prezzo di riferimento del titolare, segnale delle voci di listino con la
MODIFICA PREZZI; piano del titolare e vincoli di Erika del 03/12/2026; DA ESEGUIRE: preparato e
provato il 04/12 su una copia del database locale (con sql/92, senza 94/95/96/104 come la
produzione); in produzione dopo la pubblicazione del sito, il backup (sql/BACKUP.md), l'anteprima
e "CONFERMATO DA TOLI: sql/111" (nessuna parola di cancellazione: va anche dal server MCP), poi il
-REGISTRO-CANCELLAZIONI dall'editor; richiede 07, 62, 67; NON richiede 92, 94, 95, 96, 104; F16.13
(offerte strutturate con il costo arrivato) NON fatta: quando ci sarà entra come quarta fonte).
NULLA DI GIÀ FATTO SI TOCCA: nessun UPDATE/INSERT di prodotti, preventivi, voci, offerte, DDT o
fatture; nessuna colonna aggiunta; solo letture e segnali, mai un prezzo automatico né un blocco
(provato: impronte md5 di catalogo, preventivi, voci, offerte, ddt_righe, fatture, fatture_righe
identiche prima e dopo il file). STORICO (storico_prezzi_calcolo, interna): voce_accettata (voci dei
preventivi accettato o in_attesa_anticipo non sostituiti; costo e prezzo netto dopo sconto di
Acquisti e sconto della voce; data = esito o emissione), fattura (righe delle fatture emesse, tipo
fattura; prezzo netto dello sconto della riga; prodotto dalla riga del DDT con la stessa
descrizione), offerta_fornitore (preventivi_fornitori con prezzo e stato risposta_ricevuta o
selezionato, prezzo unico dell'offerta). CHIAVE: p:<prodotto> (preventivi_voci.prodotto_id di sql/95
se c'è, letto con to_jsonb così il file vale anche senza; oppure descrizione = articolo unico del
catalogo), d:<descrizione minuscola, spazi uniti>|<unità> (unita_prezzo: NR, pz, cad → pz; mq → m²;
metri → ml; a corpo), t:<tipologia> per le offerte. CLASSE di quantità (classe_quantita_prezzo): 1-9,
10-99, 100+, corpo. TABELLA NUOVA prezzi_riferimento (chiave unica, descrizione, unita_misura,
costo_riferimento, prezzo_riferimento (almeno uno), nota, confermato_il, confermato_da,
confermato_da_nome, creato_il, aggiornato_il; vincolo prezzi_riferimento_check): RLS, policy
prezzi_riferimento_lettura (titolare e commerciale), grant solo select (scrive solo la RPC), 10 righe
nella matrice, registro delle azioni (delete nel -REGISTRO-CANCELLAZIONI). VISTA storico_prezzi
(security_invoker, ultimi 12 mesi) = storico_prezzi_righe(365). REGOLE NUOVE (gruppo margini, ordine
100-107, NON in REGOLE_PREDEFINITE di js/01; il sito sa che sql/111 c'è da offerte_doppie_sopra_euro):
offerte_doppie_sopra_euro 5000, prezzo_mercato_tolleranza_perc 10, prezzo_mercato_campioni_minimi 3,
prezzo_mercato_giorni 180, prezzo_mercato_listino_giorni 365, prezzo_mercato_margine_perc 30,
prezzo_mercato_rischio_perc 50, prezzo_riferimento_validita_giorni 180. RPC (titolare e commerciale,
42501 agli altri anche da console; anon no): storico_prezzi_righe(giorni), prezzo_mercato_voci
(preventivo, voci jsonb [{k, descrizione, unita_misura, quantita, prodotto_id, costo_unitario,
prezzo_netto}]) → jsonb {regole, voci [chiave, classe, campioni e max del costo, campioni e min del
prezzo (6 mesi, voci accettate), mediana e campioni del mercato (12 mesi, voci accettate e fatture),
fascia = prezzo_cliente del prodotto, semaforo_costo, semaforo_vendita, segnale_listino
(lasciando_margine | rischio_cliente | in_linea | nessun_riferimento), riferimento con
da_riconfermare], offerte [semaforo sulle offerte della stessa tipologia di altri preventivi],
gruppi_sopra_soglia [tipologie con offerta oltre 5.000 € e meno di 2 offerte]}; il preventivo aperto
non entra nel proprio confronto; salva_prezzo_riferimento(chiave, descrizione, unità, costo, prezzo,
nota) SOLO titolare (upsert, data di oggi = riconferma). SEMAFORO: costo > max × (1 + 10%) giallo,
prezzo < min × (1 − 10%) giallo, meno di 3 campioni = riferimento del titolare se c'è, altrimenti
grigio; listino: fascia < mediana × 0,70 "stai lasciando margine", > mediana × 1,50 "rischio di
perdere il cliente". SCELTE DA CONFERMARE DA TOLI: "gruppo" dei 5.000 € = tipologia dell'offerta;
l'OK del titolare non si registra (l'avviso resta, solo avviso); offerte confrontate sul prezzo
totale (senza quantità fino a F16.13); Acquisti vede i prezzi di tutti i preventivi accettati; classi
1-9 / 10-99 / 100+; fascia = prezzo cliente del catalogo. Nel sito: js/138-prezzo-mercato.js (dopo
js/137, prima di js/19): riga "📊 Mercato" sotto ogni voce (htmlPrezzoMercatoVoce in
disegnaVociPreventivo di js/18c, aggiornata mentre si scrive da aggiornaCampoVocePreventivo con
semaforoMercatoVoce, gemella dei conti del database; nuova voce o descrizione cambiata = rilettura
dopo 0,9 s), avviso giallo dei 5.000 € in cima all'editor (pvv-mercato-avvisi) e nella scheda dei
fornitori (renderFornitoriPreventivo avvolta: semaforo sotto il prezzo di ogni offerta, avviso
pvf-mercato-due-offerte), finestra m-storico-prezzi ("📈 Storico": righe della chiave; per il
titolare "📌 Prezzo di riferimento" con "💾 Salva riferimento" / "✓ Salva e riconferma");
renderCostiPreventivo avvolta per la lettura. Guide info-com-58, info-tit-104. Prove:
111-prezzo-mercato-PROVA.sql (supabase_admin, copia: PROVA sql/111 OK; fonti, rifiutati e bozze
esclusi, 6 e 12 mesi, classi, 3 a 1.000 € e 1.300 € giallo, 1.100 € verde, prezzo sotto il minimo,
fascia 4,10 / mediana 7 "lasciando margine", 10,51 rischio, 4,90 in linea, offerte gialla e grigia,
avviso 5.000 € che sparisce con la seconda offerta, riferimento e da riconfermare, permessi di
Acquisti, rappresentante, tecnico, anon; con sql/95 anche prodotto_id); ROLLBACK con schema identico
(pg_dump) e impronte identiche; test/prezzo-mercato.spec.js (Acquisti anche a 390 px, titolare,
rappresentante e tecnico da console; copia con SMOKE_REST_URL e SMOKE_DB_NAME) TUTTO OK con sql/111
e con PREZZO_MERCATO_SENZA_SQL=1 dopo il rollback; regressioni ricarico-scaglioni, fasce-prodotti,
annulla-preventivo e smoke; matrice dei permessi TUTTO OK con sql/111. Senza sql/111: tutto come
prima, nessuna richiesta in più. ROLLBACK: 111-...-ROLLBACK.sql (editor; si perdono solo i
riferimenti del titolare).
Dopo sql/114 (F16.36 diritto di uscita e visita minima, formula sui km reali; piano del titolare,
vincoli di Erika del 03-04/12/2026; DA ESEGUIRE: preparato e provato il 04/12 su una copia del database
locale con sql/96; in produzione DOPO sql/96 e la pubblicazione del sito, il backup (sql/BACKUP.md),
l'anteprima e "CONFERMATO DA TOLI: sql/114"; il file NON ha drop né delete: editor o server MCP; poi
il CONTROLLO in fondo; richiede 96 (e quindi 62, 07, 11); NON richiede 92, 94, 95, 104, 111. Annullare
sql/96 solo DOPO il rollback di sql/114: il rollback di 96 toglie il gruppo prezzi e costo_orario_regole).
SOLO UNA CALCOLATRICE: nessun UPDATE di preventivi, voci, schede di lavoro, DDT, fatture, impostazioni o
regole esistenti (impronte md5 identiche prima e dopo il file e dopo il rollback; schema identico dopo il
rollback con pg_dump); nessuna tabella e nessuna colonna nuova (matrice invariata, nessun
-REGISTRO-CANCELLAZIONI); impostazioni.tariffa_oraria_standard, js/43 e le bozze di fattura invariati.
REGOLE NUOVE (gruppo prezzi, solo se mancano): costo_km_euro 0,154 €/km (carburante e usura, dalla tabella
delle corse), trasferta_oltre_ore 8, visita_minima_minuti 30. Le altre sono quelle di sql/62-96
(costo_operaio_giorno, costo_mezzo_giorno, resa_lavoro_perc, giornata_prezzo_ore, margine_minimo_totale,
maggiorazione_viaggio_perc, minuti_fissi_intervento, attesa_compresa_min, pasto_oltre_ore, costo_pasto,
costo_pernotto, pratica_ufficio_euro, diritto_uscita_minimo, pedaggio_euro_km, pedaggio_oltre_km,
km_limite_contratti). RPC NUOVA calcola_uscita(p_sede_id, p_tecnici 1, p_ore_lavoro 0, p_uscita 0,
p_lavoro 0, p_km, p_durata_min, p_pedaggi null = stimati, p_spese_accesso, p_materiale 0) → jsonb
(diritto_uscita, visita_minima, giorni, notti, pasti, costo_totale e il dettaglio, oltre_limite, avviso);
stable, security definer; p_uscita e p_lavoro = provvigione in percentuale (il diritto di uscita non è
provvigionabile: il sito passa 0); km e minuti delle mappe SOLO ANDATA, passati come parametri
(sedi_cliente non ha km né durata: F16.17, F16.46; se un giorno avrà km_base, durata_base_min,
pedaggi_euro, spese_accesso_euro la funzione li usa quando il parametro è vuoto, letti con to_jsonb:
senza colonne nessun errore). FORMULA: c = costo_orario_regole(n, con il mezzo) (26,47 €/h con 1
tecnico); viaggio di prezzo = 2 × minuti × 1,25; tempo = viaggio + 15 + 10 min; costo = tempo × c +
km A/R × 0,154 + pedaggi (veri, o 0,06 × km A/R oltre 30 km) + spese di accesso + pasto 25 € a persona
se viaggio + lavoro > 3 h + 6 €; oltre 8 h trasferta: giorni = ceil(ore / 8), notti giorni − 1 (35 € a
persona), pasti 2 × giorni − 1, tempo almeno giorni × (150 × n + 30); D = costo / (1 − 29% − p_uscita),
per eccesso a 5 €, minimo 35 €; visita minima = D + (30 min × c + materiale) / (0,71 − p_lavoro), per
eccesso a 5 €. Oltre km_limite_contratti (300 km, «oltre» = più di 300): oltre_limite e avviso
«niente contratto ordinario, preventivo dedicato con lo sblocco del titolare»: SOLO AVVISO, il calcolo
si fa e nessun flusso si ferma. Ruoli: commerciale, capo_tecnico, segreteria, titolare (anche
l'informatico, da ruolo_corrente), rappresentante con verifica_ruolo; tecnico, ingegnere, contabile
rifiutati 42501; anon senza execute; dall'editor e dalle funzioni del database (auth.uid() vuoto, es.
la prova del 29% di F16.38) sempre. FATTO QUANDO (regole di partenza, 1 tecnico; il piano non dà le
durate delle mappe, quelle usate sono le prime che danno i suoi numeri): 10 km/15 min 55 € e visita
75 €, 30/42 105/125, 60/73 205/225 (con il pasto), 150/134 355/375: tornano. 220 km: con durate
realistiche da 193 a 317 min trasferta di 2 giorni con D 800 € e visita 820 € (non 815/835): il tempo
vale il minimo di 2 giornate (2 × 180 = 360 €) + 67,76 km + 22,80 pedaggi + 75 pasti + 35 notte + 6 =
566,56 € / 0,71 = 797,97 → 800; 815 solo con 325-327 minuti di mappe (5 h 25 min per 220 km); sotto 193 min un giorno solo (490 € a 192 min). Mancano circa
10,6 € di costo (15 € di prezzo): DOMANDA PER TOLI (cosa c'è in più nella sua tabella a 220 km: pedaggi
su tutti i km, la pratica per ogni giorno, il mezzo per ogni giorno di viaggio?). Con 2 tecnici la
formula dà 85/120, 170/205, 350/385, 575/610, 1380/1415 contro 90/125, 175/210, 345/380, 560/595,
1375/1410 della tabella del piano (scarti di 5-15 € che dipendono dalle durate delle mappe, non date).
Agente al 10% sul lavoro: visita minima +5 € (80 €), come dice il piano. Nel sito: js/139-diritto-
uscita.js (dopo js/138, prima di js/19): finestra «🚐 Diritto di uscita e visita minima»
(m-diritto-uscita, in index.html dopo m-scheda così sta sopra la scheda del buono): km e minuti (solo
andata) a mano, tecnici, ore di lavoro, pedaggi veri, spese di accesso, provvigione sul lavoro,
materiale; conto mentre si scrive con calcolaUscita (gemella: 500 casi casuali identici alla funzione
del database), avviso giallo oltre 300 km, «🧮 Conferma con il database» (RPC; se le Regole sono appena
cambiate vale il database). Si apre da: editor delle voci del preventivo (riquadro pvv-diritto-uscita
in js/18c sotto i giorni uomo, Acquisti e titolare; «➕ Aggiungi come voce» aggiunge dopo la conferma
del database una voce NUOVA Trasporto «Diritto di uscita (N km dalla base, 1 tecnico)», 1 a corpo,
costo = costo dell'uscita, prezzo = D, non salvata finché non si preme 💾 Salva; nessuna voce già
scritta cambia), buono di lavoro (js/42: riga «🚐 Calcola uscita» con le ore della scheda, SOLO
proposta: il buono e la bozza della fattura di js/43 calcolano come prima) e scheda del cliente
(bottone «🚐 Uscita» cli-det-uscita, tutti e 5 i ruoli; menu delle sedi del cliente per quando avranno
km e minuti). Senza sql/114 (regola costo_km_euro assente) niente riquadro, bottoni né richieste.
Guide info-com-59, info-ct-65, info-seg-57, info-tit-105, info-rap-52. Prove:
114-diritto-uscita-visita-minima-PROVA.sql (supabase_admin, copia con sql/96: PROVA sql/114 OK; casi
del Fatto quando, 320 km, 300 km esatti, minimo 35, agente 10%, 2 tecnici, pedaggi veri e stimati,
lavoro lungo, sede senza colonne, errori, titolare, informatico, Acquisti, capo tecnico, segreteria,
rappresentante ammessi, tecnico 42501, anon rifiutato, regola letta al momento); ROLLBACK con schema
identico e impronte identiche; test/diritto-uscita.spec.js (Acquisti anche a 390 px, capo tecnico,
segreteria dal buono, rappresentante e tecnico da console; copia con SMOKE_REST_URL e SMOKE_DB_NAME)
TUTTO OK con sql/114 e con DIRITTO_USCITA_SENZA_SQL=1 dopo il rollback; regressioni smoke e
regole-prezzi (ora conta 21 + 3 regole del gruppo prezzi con sql/114) TUTTO OK; matrice dei permessi
TUTTO OK con sql/114.
Dopo sql/115 (F16.37 basi operative e subappaltatori locali; piano del titolare, vincoli di Erika del
03-07/12/2026; DA ESEGUIRE: preparato e provato il 07/12 su una copia del database locale con 96 e 114;
in produzione DOPO sql/96, sql/114, la pubblicazione del sito, il backup (sql/BACKUP.md), l'anteprima e
"CONFERMATO DA TOLI: sql/115"; il file NON ha drop né delete: editor o server MCP; poi
115-...-REGISTRO-CANCELLAZIONI.sql dall'editor e il CONTROLLO in fondo (atteso tabella 1, rls true,
policy 3, regola_doc 1, basi 0, funzioni 3, trigger_registro 1, cancellazioni_registrate 1, cancella_sito
false, anon_legge false, conto_al_sito false, sito_esegue true, d10 55, v10 75, d220 800); richiede 114
(quindi 96, 62, 07, 11), 32, 67. Annullare sql/114 solo DOPO il rollback di sql/115). TABELLA NUOVA
basi_operative (id, nome unico senza maiuscole e spazi, indirizzo, citta, tipo interna | subappaltatore,
subappaltatore_id -> subappaltatori on delete restrict, obbligatorio solo per il tipo subappaltatore;
lavori_abilitati text[] tra manutenzione_ordinaria, manutenzione_straordinaria, installazione, almeno
uno; costo_operaio_giorno e costo_mezzo_giorno solo interna, vuoti = Regole; prezzo_uscita_euro (a corpo,
viaggio compreso), prezzo_ora_euro e prezzi_voci jsonb [{voce, prezzo}] solo subappaltatore; attiva,
attiva_dal, attiva_al; note; creato_da, creato_il, aggiornato_il; vincoli basi_operative_*_check, indice
unico basi_operative_nome_key; trigger trg_basi_operative_prima: spazi, aggiornato_il, creatore che non
cambia). Nessuna colonna di distanza né coordinate: km e minuti si scrivono nella calcolatrice (F16.46
non c'è). subappaltatori (sql/32) NON cambia. RLS: basi_operative_lettura (commerciale, capo_tecnico,
segreteria, titolare, rappresentante), basi_operative_inserimento e basi_operative_modifica (solo
titolare, da ruolo_corrente: anche l'informatico); grant select, insert, update (niente delete: una base
si mette non attiva); 10 righe in sql/matrice_permessi.csv; trg_registro_azioni (insert/update, senza
aggiornato_il) e la versione con delete nel -REGISTRO-CANCELLAZIONI. REGOLA NUOVA (gruppo prezzi, solo
se manca): documentazione_subappaltatore 6 € per uscita; il sito sa che sql/115 c'è da questa regola
(letta al login, nessuna richiesta in più). FUNZIONI: conto_uscita(...) interna (il conto di sql/114
spostato, con costo del tecnico e del mezzo della base e un costo aggiunto facoltativi; revocata ad anon
e authenticated); calcola_uscita RIDEFINITA con create or replace, stessa firma e stessi numeri (500 casi
casuali: jsonb identici prima e dopo il file e dopo il rollback, che rimette il testo di sql/114);
RPC NUOVA calcola_uscita_basi(p_distanze jsonb [{base_id, km, durata_min}], p_tipo_lavoro
'manutenzione_ordinaria' (null = qualsiasi), p_sede_id, p_tecnici, p_ore_lavoro, p_uscita, p_lavoro,
p_pedaggi, p_spese_accesso, p_materiale) → jsonb: base più vicina (km, poi minuti) tra quelle attive oggi
(attiva, attiva_dal, attiva_al, ora italiana) e abilitate al lavoro; elenco basi con motivo («non
attiva», «non abilitata a questo lavoro»...). Interna: conto dei km di sql/114 con i suoi costi (modo
km). Subappaltatore con prezzo a corpo (modo prezzo_subappaltatore): costo = prezzo + coordinamento
(coordinamento_subappaltatore di sql/96, 25 €) + documentazione (6 €) + spese di accesso; D = costo /
(1 − 29% − p_uscita), per eccesso a 5 €, minimo 35 €; visita minima = D + (30 min × prezzo orario del
subappaltatore × tecnici, o costo orario delle Regole, + materiale) / (0,71 − p_lavoro). Subappaltatore
senza prezzo (modo km_subappaltatore): conto dei km più il coordinamento. Oltre km_limite_contratti o
nessuna base usabile (nessuna_base): AVVISO «niente contratto ordinario» (vincolo di Erika: mai blocco,
nessun flusso si ferma, nessun contratto toccato). Ruoli: i 5 della calcolatrice con verifica_ruolo;
tecnico, ingegnere, contabile 42501; anon senza execute. FATTO QUANDO: subappaltatore a Bologna (40 € a
corpo, 30 €/ora), sede a 15 km da lui e 380 km dalla sede centrale: base Bologna, (40 + 25 + 6) / 0,71 =
D 100 €, visita 125 €; base di Bologna non attiva: la stessa sede parte dalla sede centrale a 380 km,
oltre_limite e avviso (D 895 €, il conto si fa). Nel sito: js/140-basi-operative.js (dopo js/139, prima
di js/19): riquadro si-basi-card in Impostazioni (solo titolare, finestre m-basi-operative e
m-base-operativa: nuova, modifica, ⏸️ Non attiva / ▶️ Riattiva, listino «voce = prezzo» per riga),
riquadro «🏠 Basi operative» nella scheda del subappaltatore (js/30: le sue basi; il titolare ne aggiunge
con il subappaltatore già scelto); calcolatrice di js/139 (calcolaUscita ha un secondo argomento
facoltativo con i costi della base: senza, numeri di sql/114): con basi inserite menu «Lavoro» e tabella
km/minuti per base (solo quelle attive e abilitate), riga «📍 Base più vicina», conferma con
calcola_uscita_basi, voce «Diritto di uscita (N km dalla base <nome>, …)»; nessuna base usabile per quel
lavoro = avviso giallo e km a mano come prima; nessuna base inserita = calcolatrice di F16.36.
calcolaUscitaBasi gemella: 400 casi casuali identici a calcola_uscita_basi. Guide info-tit-106 (nuova) e
una riga in info-tit-105, info-com-59, info-ct-65, info-seg-57, info-rap-52. Prove:
115-...-PROVA.sql (supabase_admin, copia con 96 e 114: PROVA sql/115 OK); ROLLBACK con schema identico
(pg_dump), impronte e numeri identici; test/basi-operative.spec.js (titolare da Impostazioni e dalla
scheda del subappaltatore, Acquisti con Bologna e oltre 300 km anche a 390 px, tecnico, segreteria e
rappresentante da console) TUTTO OK con sql/115 e con BASI_SENZA_SQL=1 dopo il rollback (nessuna
richiesta in più); diritto-uscita.spec.js TUTTO OK con sql/115, dopo il rollback e senza sql/114;
regole-prezzi.spec.js (ora conta anche la regola di sql/115) e smoke TUTTO OK; matrice dei permessi
TUTTO OK con sql/115.
Dopo sql/116 (F16.38 prova automatica del 29% sull'uscita; piano del titolare, vincoli di Erika del
03-07/12/2026; DA ESEGUIRE: preparato e provato il 07/12 su una copia del database locale con 96, 114, 115;
in produzione DOPO sql/96, 114, 115, la pubblicazione del sito, il backup (sql/BACKUP.md), l'ANTEPRIMA e
"CONFERMATO DA TOLI: sql/116"; il file NON ha drop né delete: editor o server MCP; poi il CONTROLLO in fondo
(atteso regola 1, funzioni 5, superata true, coerente true, puntuale 29.85, viaggio_115 30.34, viaggio_125
29.15, con_k110 false, anon false, sito_prova false, sito_esito true, sito_motivo true, circa 1300 ms);
richiede 96 (l'aggancio nel trigger), 114, 115 (conto_uscita), quindi 62, 07, 11; NON richiede 94.
Annullare 96, 114 o 115 solo DOPO il rollback di sql/116). NESSUNA TABELLA NUOVA (matrice invariata,
TUTTO OK; nessun -REGISTRO-CANCELLAZIONI): le forzature vanno in regole_storico di sql/62. NULLA DI GIÀ
FATTO SI TOCCA: nessun UPDATE di regole, impostazioni, preventivi, voci, prodotti, DDT, fatture (impronte
md5 identiche prima e dopo il file; schema identico dopo il rollback con pg_dump); salva_regola,
calcola_uscita, conto_uscita e il trigger di sql/96 invariati. REGOLA NUOVA margine_prova_uscita (gruppo
margini, 29, minimo 29, massimo 60: la soglia si può solo alzare; il sito sa che sql/116 c'è da questa
regola, letta al login). FUNZIONI: prova_margine_uscita_esito(p_regole jsonb default '{}') → jsonb
(superata, soglia = max(29, margine_prova_uscita), coerente_con_calcolatrice, casi, millisecondi e i tre
casi peggiori puntuale / viaggio_115 / viaggio_125 con margine, km, durata, tecnici, voce, pezzi,
provvigione sul lavoro e sull'uscita, diritto di uscita, visita minima, prezzo della voce, incasso, costo
vero); p_regole = valori da provare senza salvarli; RPC solo titolare (verifica_ruolo; informatico da
ruolo_corrente), dall'editor e dalle funzioni sempre, anon senza execute. prova_margine_uscita() (la
chiama l'AGGANCIO di sql/96 dopo il cambio di valore di una regola dei gruppi margini, prezzi,
contratti_prezzi; interna, nessun execute agli utenti): gira solo se tra le regole cambiate nella
transazione (modificata_il = now(), scritto da salva_regola) c'è una delle 26 che entrano nel conto
(dall'editor, senza modificata_il, sempre); sotto la soglia errore P0001 con hint prova_29_uscita,
dettaglio = l'esito, messaggio «Prova del 29% sull'uscita: con questo valore il margine peggiore scende al
X% (sotto il 29%): N km, N pezzi (voce), N tecnici, provvigione N% sul lavoro|su tutto, viaggio …
(diritto di uscita, incasso, costo vero). Regola non salvata: …» e salva_regola si annulla.
testo_prova_margine_uscita(jsonb) e numero_prova_29(numeric, boolean) interne (testo e numeri
all'italiana senza dipendere dal locale). RPC salva_regola_con_motivo(p_chiave, p_valore, p_motivo
10-300 caratteri, p_nota) solo titolare: prova con il valore nuovo; se passa = salva_regola con la nota;
se no salva lo stesso con la nota «PROVA DEL 29% FORZATA: margine peggiore X% (km, pezzi, tecn., provv.,
viaggio x1,25). Motivo: … — nota» (max 500) in regole_storico (chi, ruolo, quando, prima, dopo); la prova
del trigger non si rifà (toli.prova_29_fatta locale alla transazione, poi svuotata).
MODELLO (uguale a sql/116-prova-automatica-29-sull-uscita-VERIFICA.py, la verifica esterna in Python: gli
script prezzi_calc/calc3.py e stress3.py del piano non ci sono più, cercati in /private/tmp, nel repo e in
gestione-task; ricostruiti dalla formula del piano): km 0-600 a passi di 5 (viaggio vero = mappe) e 0-300
(viaggio vero x1,15 e x1,25); durata delle mappe = spezzata per i punti del CONTROLLO di sql/114 (10 km
15', 30 km 42', 60 km 73', 150 km 134', 220 km 200', poi 0,8'/km); 1 e 2 tecnici; 4 voci tipo (STIME:
controllo estintore 6 min + 0,20 €, idrante o naspo 12 min + 0,20 €, porta REI 15 min, lampada di
emergenza 4 min); provvigione 0 / 2,5 / 5 / 10 / 12,5% sul lavoro (più le due delle Regole) e 12,5% su
tutto. Prezzo = D di conto_uscita (ore di lavoro = pezzi x minuti / tecnici, p_uscita 12,5 nel caso «su
tutto») + pezzi x prezzo della voce (pavimento costo / (0,71 − p) x fascia più bassa, per eccesso a 0,10,
minimo prezzo_minimo_voce), mai sotto la visita minima. Costo vero = costo orario delle Regole x (viaggio
VERO A/R + minuti fissi + attesa + lavoro), km, pedaggi stimati, pratica, materiale, pasto oltre 4 ore
(fatto del piano, non la regola di prezzo di 3 h), oltre la giornata giornate intere, notti, 2 pasti al
giorno meno uno. Superata se puntuale e x1,25 sono almeno alla soglia (x1,15 solo informazione). Conti in
double precision; i tre casi peggiori rifatti con conto_uscita (D e visita minima identici, altrimenti
non superata). VELOCITÀ (vincolo di Erika): griglia completa (pezzi 1-300, 3 fasce, circa 12 milioni di
casi) 44 s in Python e oltre 40 s in SQL; ridotta: SOLO la fascia più bassa (a parità di costo un prezzo
più alto dà un margine più alto) e pezzi 1-15 uno per uno, poi 20, 25, 30, 40, 50, 60, 80, 100, 125, 150,
200, 250, 300 (326.592 casi): circa 1,3 s sul Postgres locale. I casi peggiori stanno sui pezzi piccoli
(scambio con la visita minima tra 1 e 15 pezzi) o sui salti delle giornate. Griglia completa e ridotta
in Python: regole di partenza 29,8518 / 30,3402 / 29,1503 (completa) e 29,8518 / 30,3402 / 29,1503
(ridotta), stesso minimo; K 1,10 stesso esito (puntuale 29,8135 uguale, x1,25 −34,6689 uguale, x1,15
−27,88 contro −27,42 solo informazione); cambi vicini alla soglia (K 22 e 24, pasto 4 h, margine 28,5: stesso minimo; trasferta 9 h: −25,41 contro
−22,92, stesso esito) e 8 insiemi di regole a caso (stesso esito in tutti e 8; il minimo esatto cambia
solo nei casi già molto sotto lo zero). Con la prova a x1,25 ogni K_viaggio sotto 25 è rifiutato (anche
24: a 200-220 km il viaggio vero più lungo fa scattare una giornata in più non pagata). NUMERI DEL PIANO (29,01% puntuale 0-600 km,
29,03% con il viaggio x1,25 0-300 km) NON tornano e NON sono stati forzati: questa prova dà 29,85% (565
km, 4 controlli estintore, 1 tecnico, 12,5% su tutto) e 29,15% (180 km, 2 porte REI, 1 tecnico, 2,5% sul
lavoro); la differenza dipende da ciò che gli script del piano non scrivono: le voci e i loro minuti, le
durate delle mappe, come si conta il costo vero (pasto, giornate, attesa) e cosa vuol dire «puntuale»
(qui viaggio vero = mappe). DOMANDA PER TOLI: voci, minuti e durate di calc3.py, se ci sono ancora.
K_viaggio 1,10 → RIFIUTATO (x1,25: 200 km, 4 porte REI, 2 tecnici, margine −34,67%: con il viaggio vero
più lungo scatta la seconda giornata non pagata), come chiede il Fatto quando. Altri rifiuti provati:
margine minimo 27% (27,91%), pasto di prezzo oltre 6 h (19,97%), soglia 30% (29,85%). LIMITI DICHIARATI:
ogni regola si prova da sola nell'ordine della pagina (salva_regola è una richiesta per regola): se un
cambio a metà scende sotto, serve il motivo anche se il cambio finale terrebbe (il bottone 🧪 prova i
valori scritti tutti insieme); con le regole già sotto il 29% (forzate) ogni cambio di una delle 26 regole
chiede di nuovo il motivo. Nel sito: js/141-prova-29-uscita.js (dopo js/140, prima di js/19): bottone
«🧪 Prova del 29%» (si-prova29-bt, riquadro si-prova29-esito) nelle Regole, con le regole salvate o con i
valori scritti e non salvati (p_regole, niente si salva); finestra m-prova-29 (in index.html dopo
m-registro-regole) aperta da salvaRegoleImpostazioni di js/10 quando l'errore ha hint prova_29_uscita:
messaggio, regola rifiutata, dettaglio, motivo obbligatorio, «💾 Salva lo stesso con il motivo» (le
modifiche rimaste con salva_regola_con_motivo, toast «prova del 29% forzata con il motivo (nel
registro)»), «Annulla». js/10: due righe (bottone e finestra), nessun altro cambio. Guida info-tit-107
(nuova) e avviso di info-tit-102 aggiornato. Senza sql/116: niente bottone, Regole salvate come prima,
nessuna richiesta in più. Prove: 116-...-PROVA.sql (supabase_admin, copia con 96, 114, 115: PROVA sql/116
OK; esito, valori da provare, K 1,10 rifiutato con messaggio e dettaglio, regola e registro invariati,
K 1,30 salvato, margine 27 e pasto 6 h rifiutati, soglia 28 e 30 rifiutate, motivo corto e vuoto, forzatura
con nota e chi, regola fuori dal conto senza prova, informatico, Acquisti, capo tecnico, segreteria,
rappresentante, tecnico 42501, prova interna negata anche al titolare, anon, update dall'editor
rifiutato); ROLLBACK con schema identico (pg_dump); test/prova-29-uscita.spec.js (titolare: 🧪, valori
scritti, finestra, motivo corto, forzatura, registro, ritorno a 25; Acquisti a 390 px e rappresentante da
console 42501; copia con SMOKE_REST_URL e SMOKE_DB_NAME) TUTTO OK con sql/116 e con PROVA29_SENZA_SQL=1
dopo il rollback (PGRST202 da console, nessun bottone); regole-prezzi.spec.js (con sql/116 salta la prova
finta) e smoke TUTTO OK con sql/116; matrice dei permessi TUTTO OK con sql/116.
Dopo sql/118 (F16.40 contratto attivo con soglia di valore; decisioni di Toli D1 e T3, vincoli di Erika
del 03-07/12/2026; DA ESEGUIRE: preparato e provato il 07/12 su una copia del database locale con 94 e 96;
in produzione DOPO sql/94 e sql/96, la pubblicazione del sito, il backup (sql/BACKUP.md), l'ANTEPRIMA e
"CONFERMATO DA TOLI: sql/118"; il file NON ha drop né delete: editor o server MCP; poi il CONTROLLO in fondo
(atteso colonne 3, vincolo true, trigger 1, regola 30, funzioni 3, tutti_manutenzione true, valori_vuoti
true, stessi_clienti true, anon false, sito true, interne_chiuse true); richiede 07, 40, 58, 46, 62, 94, 96
(si ferma da solo se manca qualcosa). D1: NESSUNA TABELLA NUOVA (matrice invariata, TUTTO OK; nessun
-REGISTRO-CANCELLAZIONI), la tabella contratti NON si usa e NON si tocca. COLONNE NUOVE su
clienti_periodicita: tipo_contratto text not null default 'manutenzione' (manutenzione | accordo_quadro |
subappalto_continuativo | appalto_pubblico), valore_annuo numeric(12,2) (vuoto per tutti i contratti di
oggi), documento_firmato_path text (bucket documenti-clienti, <cliente>/contratto/<file>); vincolo
clienti_periodicita_soglia_check; TRIGGER trg_clienti_periodicita_contratto_soglia (le tre colonne le
cambiano solo titolare, anche l'informatico, e segreteria, 42501 agli altri; dall'editor sempre; il capo
tecnico salva la Periodicità come prima, il rappresentante corregge i presidi con sql/58 come prima).
REGOLA NUOVA insoluto_non_cliente_gg (contratti_prezzi, 30 giorni); riusate soglia_contratto_cliente 300 e
tolleranza_contratto_gg 30 (sql/96), giorni_preavviso_rinnovo 60 (sql/62, colonna di impostazioni) per
"in rinnovo". Il sito sa che sql/118 c'è dalla regola insoluto_non_cliente_gg (contrattoSogliaPronto di
js/39). FUNZIONI: fascia_cliente(p_cliente_id uuid, p_data date default null) → jsonb (RPC: titolare,
segreteria, commerciale, contabile, rappresentante per i suoi clienti con cliente_visibile, come
prezzi_contratto_cliente di sql/44; capo tecnico, tecnico, ingegnere 42501; anon senza execute) = {fascia
cliente|non_cliente, etichetta, regola come_oggi|soglia|nessun_contratto, data, motivi[], avvisi[], soglia,
tolleranza_gg, insoluto_gg, contratto{tipo, valore_annuo, stato, inizio, fine, documento_firmato,
in_rinnovo}, prima_fattura{numero, data, incassata}|null, insoluto{scadenze, importo, dal}};
fascia_cliente_calcolo(uuid, date) interna (nessun execute) e clienti_periodicita_contratto_soglia()
(trigger). REGOLA DELLA FASCIA (solo prodotti con fascia_attiva e sola fornitura, T3): SENZA valore annuo
= regola di prima, identica a fasciaClienteDDT di js/42 (contratto non "non rinnovato" e fine >= data =
Cliente) + avvisi «Valore annuo da scrivere» e, con un insoluto, «… sarebbe Non cliente»: nessun cliente
cambia fascia con il file (controllo stessi_clienti). CON valore annuo = Cliente solo se attivo, già
iniziato, non scaduto oltre la tolleranza, valore >= soglia, prima fattura del contratto incassata (quella
collegata al preventivo del contratto, altrimenti la prima emessa dall'inizio del contratto che non sia una
vendita; incassata = rate pagate entro la data con fatture_pagamenti, o stato_pagamento pagata se non ha
rate) e nessuna rata scaduta da più di insoluto_non_cliente_gg giorni con residuo (fatture emesse non
contestate né cancellate). Solo AVVISI: documento firmato da caricare, in rinnovo / scaduto in tolleranza,
insoluto («gli interventi del contratto restano come sono, decide il titolare»: nessun flusso cambia),
appalto pubblico («durata e revisione come da bando, niente pagamento anticipato»). DOMANDE PER TOLI:
default senza valore annuo (come prima + avviso), quale è la "prima fattura del contratto", documento
firmato solo avviso, appalto pubblico con le stesse regole, fattura contestata non è insoluto, la regola
insoluto_non_cliente_gg nuova accanto a cliente_bloccato_scaduto_gg (sql/62, non usata) o una sola.
SITO: js/39 (scheda cliente, tab Periodicità: Tipo di contratto, Valore annuo per chi vede i prezzi,
Contratto firmato con «📄 Apri il contratto firmato» e il file che si carica con «Salva periodicità», solo
titolare e segreteria; riquadro «🏷️ Fascia del cliente» con motivi e avvisi per chi vede i prezzi;
fasciaClienteContratto/fasciaClienteInMemoria; valore annuo nei Contratti in scadenza), js/42 (il DDT legge
fascia_cliente alla scelta del cliente e fasciaClienteDDT la usa per prima; motivo accanto alla fascia
"non cliente" e riga «🏷️ Fascia dei prodotti con fascia» nel riquadro del contratto; lettura non riuscita
= regola di prima), js/54 (tipo e valore annuo nei Contratti da richiamare). js/18 non toccato
(preventivi: lavori, fuori dalla fascia per T3). Guide info-seg-58, info-rap-53, info-tit-108. Senza
sql/118: nessun campo nuovo, nessuna richiesta a fascia_cliente, DDT come prima. NULLA DI GIÀ FATTO SI
TOCCA: impronte md5 di clienti_periodicita (colonne di prima), fatture, fatture_pagamenti,
prodotti_catalogo, rinnovi, preventivi identiche prima e dopo il file; schema identico dopo il rollback
(pg_dump). Prove: 118-...-PROVA.sql (supabase_admin, copia con 94 e 96: PROVA sql/118 OK; contratti di oggi
= regola di prima, 15 € Non cliente, 400 € non incassato Non cliente e incassato Cliente (anche alla data
di ieri Non cliente), abbonamento 95 € Non cliente, tolleranza 10/31 giorni, in rinnovo, insoluto 31/29
giorni e regola a 20, contestata, soglia a 600, appalto pubblico, non iniziato; lettura per titolare,
informatico, segreteria, rappresentante (un cliente non suo 42501), commerciale, contabile; capo tecnico,
tecnico, ingegnere 42501, anon, calcolo interno negato; scrittura segreteria e titolare sì, capo tecnico
42501 sulle colonne nuove ma Periodicità e contratto nuovo come prima, rappresentante 0 righe e presidi con
sql/58, vincoli, rinnovo che lascia valore e documento); test/contratto-soglia.spec.js (segreteria: 400 €
Non cliente → scrive tipo, valore 450 e file → pagamento → Cliente; DDT 183,10 per 15 € e 95 €, 162,00 per
400 € incassato e per il contratto senza valore; rappresentante a 390 px campi bloccati e console; titolare;
capo tecnico e tecnico 42501 da console) TUTTO OK con sql/118 e con CONTRATTO_SENZA_SQL=1 dopo il rollback;
fasce-prodotti.spec.js (il caso "contratto non letto" ora rompe anche fascia_cliente) e smoke TUTTO OK con
sql/118; matrice dei permessi TUTTO OK. ROLLBACK: 118-...-ROLLBACK.sql (editor: drop delle tre colonne,
che perdono i valori scritti; query per salvarli prima; i file restano nel bucket).
Dopo sql/120 (F16.42 agenti: attribuzione del cliente e sconti sotto il minimo; piano del titolare, decisioni
di Toli E10 ed E12, vincoli di Erika del 07/12/2026; DA ESEGUIRE: preparato e provato il 07/12 su una copia del
database locale con sql/94 e 95; in produzione dopo la pubblicazione del sito (js/143), il backup (sql/BACKUP.md),
l'ANTEPRIMA e "CONFERMATO DA TOLI: sql/120"; il file NON ha drop né delete (editor o server MCP), poi
120-...-REGISTRO-CANCELLAZIONI dall'editor; ANTEPRIMA e CONTROLLO in fondo (copiarli fino alla riga "====" e
togliere i primi "-- ": le righe di spiegazione restano commenti; atteso tabelle 3, rls 3, policy 3, regole 2, funzioni
16, trigger 4, cancellazioni_registrate 3, periodi = clienti_con_venditore dell'anteprima, aperti_uguali true,
richieste 0, zone 0, anon false, sito true, interne_chiuse true, scrittura_sito false); richiede 07, 58, 62, 65, 67,
73, 92, 161, 309 (si ferma da solo se manca qualcosa). ORDINE: sql/94 e sql/95 vanno eseguiti PRIMA di sql/120:
sql/94 (prodotti_catalogo.tipo_provvigione) serve per il 10% sulle voci di manutenzione FUORI da un contratto (es.
il controllo ordinato all'ufficio), sql/95 (preventivi_voci.prodotto_id) per riconoscere la voce dal prodotto.
Senza sql/94 il file si esegue lo stesso con un WARNING, ma il 10% vale solo sui preventivi di un contratto e
tutto il resto al 5%; senza sql/95 la voce si riconosce solo dalla descrizione uguale a un prodotto. L'ANTEPRIMA
lo dice (tipo_provvigione e prodotto_voce devono essere true); la PROVA senza sql/94 scrive "PROVA sql/120 OK
SENZA sql/94: il 10% ... NON è stato provato".
NULLA DI GIÀ FATTO SI TOCCA: clienti.rappresentante_id resta il venditore attuale; policy di sql/08 e sql/161,
assegna_rappresentante_cliente (sql/58), sconto del rappresentante (sql/258, 309), rifiuto sotto il minimo (sql/92),
sblocco del titolare (sql/92, 310) identici; nessuna funzione esistente ridefinita; nessun UPDATE di clienti,
preventivi, voci, fatture (provato: impronte md5 di clienti e preventivi identiche prima e dopo il file e dopo il
rollback; schema dopo il ROLLBACK identico con pg_dump). TABELLE NUOVE (RLS, grant solo select, 30 righe nella
matrice, registro delle azioni insert/update nel file e delete nel -REGISTRO-CANCELLAZIONI):
attribuzioni_cliente (id, cliente_id -> clienti on delete cascade, venditore_id -> utenti on delete set null,
venditore_nome, dal, al, origine esistente | assegnazione, note, modificato_da/_nome/_il, creato_il,
aggiornato_il; indice unico: un solo periodo aperto per cliente): policy attribuzioni_cliente_lettura (titolare
e rappresentante con rappresentante_gestito(venditore_id)); nasce con una riga per ogni cliente col venditore
(dal = creato_il del cliente, origine esistente); trigger trg_clienti_zz_attribuzione (AFTER INSERT OR UPDATE OF
rappresentante_id su clienti: chiude il periodo aperto fino a ieri, o a oggi se è nato oggi, e ne apre uno da
oggi; non ferma MAI il salvataggio del cliente: in caso di errore solo un warning nel log). zone_esclusive (id,
venditore_id -> utenti, venditore_nome, zona, stato concessa | non_concessa, dal, al, fatturato, motivo,
deciso_da/_nome, creato_il, aggiornato_il; una sola esclusiva aperta per zona): policy zone_esclusive_lettura
(titolare e rappresentante per le sue). richieste_sconto_venditore (id, preventivo_id -> preventivi on delete
cascade, cliente_id, venditore_id/_nome, sconto_perc, sconti_voci jsonb = sconto finale di TUTTE le voci,
motivo, imponibile_prima/_dopo, sconto_importo, sconto_effettivo_perc, pavimento, sotto_pavimento,
provvigione_perc/_prima/_dopo/_scalata, margine_dopo_perc, stato in_attesa | approvata | rifiutata | annullata,
avviso_id, esito_motivo, sblocco_fino_a, deciso_da/_nome/_il; una sola in attesa per preventivo): policy
richieste_sconto_venditore_lettura SOLO titolare (pavimento e margine). REGOLE NUOVE (contratti_prezzi, unità
numero, NON in REGOLE_PREDEFINITE di js/01; il sito sa che sql/120 c'è da attribuzione_cliente_mesi):
attribuzione_cliente_mesi 24, esclusiva_zona_dopo_mesi 12. CONTI: zona del cliente = provincia, se vuota
provincia di fatturazione, se vuota città (maiuscole); prima fattura incassata = la prima fattura emessa e
pagata dal giorno di inizio del periodo, data dell'incasso = data_pagamento, o l'ultimo pagamento, o
l'emissione; protetto fino al = incasso + 24 mesi (solo informazione). Provvigione per riga
(provvigione_venditore_preventivo, calcolo nell'interna provvigione_voci_venditore, la STESSA usata per lo
sconto chiesto al titolare): venditore = periodo in corso alla data del preventivo (data_emissione o
creato_il), anche se il preventivo l'ha fatto l'ufficio; aliquota 10% (provvigione_manutenzione_perc) se il
preventivo è di un contratto (clienti_periodicita o rinnovi, come sql/92) o se il prodotto della voce ha
tipo_provvigione 'manutenzione' (sql/94), 0 se provvigionabile false o nessun venditore, altrimenti 5%
(provvigione_forniture_perc); imponibile della riga = q × prezzo al cliente, meno lo sconto della voce, meno lo
sconto sul totale (arrotondato per riga); pavimento della riga = costo con la riserva / (1 − 29% − aliquota).
SOLO MOSTRATA: il blocco del 29% resta quello di sql/92 (aliquota del preventivo intero). Sconto ipotetico
(sconto_venditore_calcolo, interna): stessi controlli e stesso ordine di applica_sconto_preventivo_voci, rifiuto =
controllo_sconto_preventivo di sql/92, margine e pavimento = calcolo_prezzo_preventivo (come sql/310: base ×
(100 − sconto effettivo − 0,005)), IDENTICI a oggi; provvigione_prima e provvigione_dopo RIGA PER RIGA con
provvigione_voci_venditore (oggi e con gli sconti ipotetici: coincidono con il riquadro «🤝 Venditore e
provvigione» prima e dopo lo sconto), provvigione_perc = aliquota media delle righe dopo lo sconto (solo da
leggere), sotto_pavimento = pavimento di sql/92 − imponibile scontato (mai sotto 0), provvigione_scalata =
provvigione_dopo − sotto_pavimento (mai sotto 0). Esempio (PROVA e test): costo 50 + 40, controllo 90 al 10% ed
estintori 80 al 5% = 170, pavimento di sql/92 140,45; sconto 20% = 136,00, margine 26,83%, 4,45 sotto,
provvigione 13,00 oggi, 10,40 con lo sconto (72 al 10% + 64 al 5%), scalata 5,95 se approvata. RPC del sito (security definer, search_path vuoto; anon nessun execute):
attribuzione_cliente_scheda(cliente) (titolare; rappresentante con cliente_visibile, solo i suoi periodi, senza
chi ha modificato; avvisi al titolare: periodo chiuso con il venditore ancora sul cliente, periodo in corso di un
altro, cliente nuovo di una zona in esclusiva), imposta_attribuzione_cliente(id, dal, al, note) (titolare: niente
periodi sovrapposti, un solo aperto; NON cambia clienti.rappresentante_id), provvigione_venditore_preventivo(id)
(titolare e Acquisti con costi e pavimenti; rappresentante del cliente o del preventivo senza), anteprima_sconto_
venditore(id, sconto, sconti_voci) (rappresentante come sql/310 e titolare; al rappresentante senza pavimento,
margine, sblocco, base, parte sotto il pavimento e provvigione scalata), chiedi_sconto_venditore(id, sconto, sconti_voci, motivo) (solo rappresentante; preventivo inviato al
rappresentante, motivo 3-1000, solo se lo sconto è davvero sotto il minimo; la richiesta in attesa precedente si
annulla; risposta al rappresentante con gli stessi campi tolti dell'anteprima; decisione al titolare con apri_decisione_titolare('decisione_sconto_venditore', testo con i numeri,
imponibile, 'richieste_sconto_venditore', id)), decidi_sconto_venditore(id, approva, motivo) (titolare: approvata
= sblocca_margine_preventivo di sql/92 fino al margine dopo lo sconto meno 0,01, o lo sblocco già più basso, con
il motivo "Sconto del venditore approvato: …"; numeri rifatti e salvati; la decisione si chiude con
segna_avviso_fatto e l'esito; avviso esito_sconto_venditore al venditore), richieste_sconto_venditore_elenco(
preventivo) (titolare tutte con pavimento, margine, parte sotto il pavimento e scalata; rappresentante le sue,
mai pavimento, margine e parte sotto, la provvigione scalata solo quando la richiesta è approvata; da_applicare = approvata, preventivo ancora inviato al
rappresentante e sconto non ancora rimesso dopo la decisione), proposte_esclusiva_zona() (titolare: per ogni
rappresentante attivo con il primo periodo più vecchio di 12 mesi, senza esclusiva in corso e senza un "non ora"
degli ultimi 12 mesi, la zona col fatturato più alto degli ultimi 12 mesi (fatture emesse dei clienti suoi alla
data della fattura, note di credito in meno); zone concesse; clienti nuovi delle zone (ultimi 90 giorni, dopo
l'inizio dell'esclusiva) con un altro venditore o senza), decidi_esclusiva_zona(venditore, zona, concedi, dal,
motivo, fatturato) e revoca_esclusiva_zona(id, motivo) (titolare, motivo obbligatorio). Interne: zona_cliente,
attribuzione_cliente_alla_data, prima_fattura_incassata, provvigione_voci_venditore, sconto_venditore_calcolo,
trg_clienti_attribuzione.
SITO: js/143-agenti-attribuzione.js (dopo js/142, prima di js/19; finestre create da sé m-ag-date, m-ag-sconto,
m-ag-zone, m-ag-richieste): js/09 riquadro «🤝 Venditore del cliente» nella scheda del cliente (tab Info, sopra
«Modifica cliente») per titolare e rappresentante, «✏️ Date» del titolare; js/18 riquadro «🤝 Venditore e
provvigione» nel riepilogo del preventivo (titolare, Acquisti, rappresentante; pavimento della riga solo a
titolare e Acquisti); js/69 dopo il rifiuto dello sconto per il margine (messaggio "serve lo sblocco del
titolare", il rifiuto resta com'è) finestra «🙋 Chiedi lo sconto al titolare» con imponibile, provvigione riga per riga oggi e
con lo sconto e la frase "con lo sconto sotto il minimo la provvigione cala ancora: decide il titolare" (niente
parte sotto il minimo né provvigione scalata prima della risposta); dopo l'approvazione «la tua provvigione …» nelle
richieste; nelle schede di «I miei preventivi» lo stato della
richiesta e «🏷️ Applica lo sconto approvato» (applica_sconto_preventivo_voci con i valori della richiesta, poi il
PDF rifatto come sempre); js/60 tipo di decisione decisione_sconto_venditore (✅ Approva / ❌ Rifiuta con il motivo,
«📄 Apri il preventivo»); fonti di Cosa tocca a me 'esclusiva-zona' (titolare, anche in ⚖️ Decisioni: ✅ Concedi /
✋ Non ora / Revoca, «👤 Assegna a …» con assegna_rappresentante_cliente di sql/58 solo se il cliente non ha
venditore) e 'sconti-approvati' (rappresentante). Guide info-tit-110, info-rap-55. Senza sql/120 (regola
assente): nessun riquadro, nessuna finestra, nessuna fonte, nessuna richiesta in più (provato).
SCELTE DICHIARATE / DOMANDE PER TOLI: provvigione scalata = solo la parte di sconto sotto il pavimento (non tutto lo
sconto); zona = provincia (poi provincia di fatturazione, poi città); fatturato dell'esclusiva = fatture emesse
degli ultimi 12 mesi; mandato iniziato = primo periodo del venditore (i clienti di oggi partono dalla data di
creazione del cliente: il titolare corregge con «✏️ Date»); 24 mesi dalla prima fattura incassata dal giorno di
inizio del periodo, solo informazione (nessun cliente torna libero da solo); periodo chiuso con il venditore
ancora sul cliente = solo avviso; il blocco del margine resta con l'aliquota del preventivo intero (5% o 10%), la
provvigione per riga è solo mostrata (il calcolo delle provvigioni è F16.45); COSA VEDE IL RAPPRESENTANTE: mai
pavimento, costo, margine, sblocco proposto, parte sotto il pavimento; la provvigione scalata solo DOPO
l'approvazione (prima, da provvigione con lo sconto − scalata si ricaverebbe la parte sotto il pavimento e quindi
il pavimento). Restano imponibile scontato e provvigione con lo sconto (li calcola da sé dallo sconto che sceglie
e dalle aliquote delle Regole) e il sì/no "serve il titolare", che è lo stesso rifiuto di oggi di
applica_sconto_preventivo_voci. Dopo l'approvazione la scalata dice al venditore di quanto lo sconto approvato
era sotto il pavimento di QUEL preventivo: è la regola stessa ("scala la provvigione dello stesso importo"), la
decide il titolare approvando. La decisione con i numeri è un avviso al titolare, illeggibile al rappresentante
(policy di sql/65). Il titolare vede tutto; il titolare non chiede a sé stesso (il suo sconto vale già da
sblocco, sql/310); decide solo il titolare (nessuna delega per questo tipo).
PROVE (rifatte il 07/12 dopo il controllo: provvigione per riga nello sconto, campi tolti al rappresentante, 94
prima di 120): 120-...-PROVA.sql (supabase_admin sulla copia con 94 e 95: PROVA sql/120 OK; su una copia senza 94
e 95 i WARNING del file e "PROVA sql/120 OK SENZA sql/94"; oltre 100 controlli:
periodi di partenza, trigger di inserimento, cambio e tolto, altre modifiche senza storico, date del titolare,
rappresentante/scrittura diretta rifiutati, scheda di titolare, rappresentante, non suo, segreteria, anon;
provvigione per riga 10%/5% con pavimenti 84,43 e 62,42, rappresentante senza costi, Acquisti, tecnico e
segreteria rifiutati; sconto del 20% fermato come prima, anteprima del rappresentante 136 e provvigione per riga
13,00 → 10,40 senza pavimento, parte sotto né scalata (nemmeno 140.45 o 4.45 nel testo della risposta), del
titolare con pavimento 140,45, 4,45 sotto e scalata 5,95, risposta della richiesta ed elenco del rappresentante
senza quei campi, decisione del titolare illeggibile al rappresentante, riquadro dopo lo sconto = 10,40 come
l'anteprima, richiesta per riga 11,00, richiesta non necessaria,
senza motivo, titolare e tecnico rifiutati, decisione aperta con i numeri, tabella illeggibile al rappresentante,
approvazione con sblocco di sql/92 e avviso al venditore, sconto applicato con la RPC di sempre, da_applicare,
rifiuto senza cambi, sconto sulla voce, sql/310 invariato; esclusiva: proposta LU 900.000, nessuna esclusiva da
sola, protetto fino al +24 mesi, concessa, doppia rifiutata, cliente nuovo segnalato senza assegnarlo, avviso
nella scheda, lettura del rappresentante e della segreteria, revoca, non ora; registro delle azioni); ROLLBACK
con schema identico (pg_dump) e impronte identiche; test/agenti-attribuzione.spec.js (titolare, rappresentante a
390 px, segreteria e tecnico rifiutati da console e dal database; SMOKE_REST_URL e SMOKE_DB_NAME della copia)
TUTTO OK con sql/120 (anche: finestra senza 4,45/5,95, console del rappresentante senza campi del pavimento,
decisione del titolare con 4,45 e 10,40 → 5,95, «la tua provvigione 5,95» dopo l'approvazione, riquadro a 10,40)
e con AGENTI_SENZA_SQL=1 dopo il rollback; regressioni sconto-rappresentante,
sconto-per-voce, ricarico-scaglioni TUTTO OK con e senza sql/120; matrice dei permessi TUTTO OK con e senza.
Dopo sql/121 (F16.43 fasce e grandi quantità nel preventivo; piano del titolare, decisione di Toli T3 del
03/11, vincoli di Erika del 03-07/12/2026; DA ESEGUIRE: preparato e provato il 07/12 su una copia del database
locale con 94, 95, 96, 118, 119 e 120; in produzione DOPO sql/94 (obbligatorio: senza, il file si ferma) e
possibilmente dopo 95, 118, 119, 120 (ordine 94 → 95 → 96 → 118 → 119 → 120 → 121), la pubblicazione del sito
(js/144), il backup (sql/BACKUP.md), l'ANTEPRIMA e "CONFERMATO DA TOLI: sql/121"; il file NON ha drop né
delete (editor o server MCP); ANTEPRIMA e CONTROLLO in fondo (copiarli fino alla riga "====" e togliere i primi
"-- "; atteso nell'anteprima sql94 true, gia_121 false, sql95/118/119/120 true; nel controllo regola 1, funzioni
7, anon false, sito true, interne_chiuse true, tabelle_nuove 0, valore_regola 1); richiede 07, 54, 62, 65, 92,
94, 161, 309; FACOLTATIVI con WARNING: 95 (senza: voci riconosciute solo dalla descrizione), 118 (senza: fascia
con la regola di prima, contratto attivo e non scaduto = Cliente), 119 (senza: nessun controllo dei prezzi
bloccati), 120 (senza: venditore = quello scritto sul cliente)). NESSUNA TABELLA NUOVA (matrice invariata,
nessun -REGISTRO-CANCELLAZIONI: gli avvisi hanno già il registro). NULLA DI GIÀ FATTO SI TOCCA: nessun
UPDATE/INSERT di prodotti, preventivi, voci, DDT, fatture; nessuna funzione esistente ridefinita; schema dopo il
ROLLBACK identico (pg_dump). NESSUNA RISCRITTURA AUTOMATICA DEI PREZZI: le funzioni danno una PROPOSTA che il
sito mostra accanto alla riga con un bottone per usarla; il DDT resta al prezzo di oggi (Toli 10.5).
REGOLA NUOVA proposta_prezzo_fornitura (margini, ordine 98, numero 0/1, predefinita 1, NON in
REGOLE_PREDEFINITE di js/01): il sito sa che sql/121 c'è da questa regola (proposteFasceInstallate e
propostePrezzoPronte in js/14); con 0 le funzioni rispondono "spento" e il sito non mostra proposte.
CONTI (prezzo_proposto_calcolo, interna): SOLO prodotti con fascia_attiva e righe di sola fornitura (T3):
categoria della voce diversa da "materiale" = "Voce di lavoro o di servizio: resta al prezzo del preventivo";
prodotto con tipo_provvigione 'manutenzione' o minuti di lavoro = "Voce di manutenzione: resta al prezzo del
contratto o del preventivo"; preventivo di un contratto (clienti_periodicita o rinnovi) e prezzo bloccato del
contratto (prezzi_contratto, sql/119) = prezzi del contratto. DECISO (T3): niente prezzo storico 12 mesi del
cliente. Fascia del cliente = fascia_cliente_calcolo di sql/118 (o la regola di prima). p = provvigione_
forniture_perc (5%) se il cliente ha il venditore alla data (attribuzione_cliente_alla_data di sql/120, o
clienti.rappresentante_id) e il prodotto è provvigionabile, altrimenti 0. Prezzi = fasce_prodotto di sql/94
con quel p (costo da costo_prodotto_fasce, regole del momento). GRANDI QUANTITÀ = quantità della stessa
famiglia_gq (o dello stesso prodotto) nello stesso documento (preventivo o DDT, solo righe di sola fornitura)
>= soglia_gq. SENZA SCALINI: sotto la soglia prezzo proposto = min(prezzo della fascia, soglia × prezzo GQ /
quantità), per difetto al centesimo (mai sotto il prezzo GQ): esempio della prova, costo 20, venditore al 5%:
GQ 31,30, Cliente 34,90, 24 pz a 32,60 = 782,40 ≤ 25 × 31,30 = 782,50. Agente al 10%: nessuna proposta sotto
costo / 0,61 (provato da 1 a 60 pezzi per riga). RPC (security definer, search_path vuoto, anon nessun
execute): prezzo_proposto_riga(cliente, prodotto, quantità, quantità della famiglia, data) e
prezzi_proposti_righe(preventivo | cliente, righe [{chiave, prodotto_id, quantita, categoria, prezzo}], data)
(titolare, commerciale, segreteria, rappresentante per i suoi clienti/preventivi con cliente_visibile e
rappresentante_gestito; costo, fonte del costo, provvigione e PAVIMENTO solo a titolare e commerciale;
sotto_proposto = prezzo scritto sotto la proposta, solo avviso); prezzi_proposti_preventivo(preventivo,
sconto, sconti_voci) (titolare, commerciale, rappresentante del preventivo: voci salvate con gli sconti di oggi
o ipotetici, come sql/309/120, contro la proposta: "il venditore alza ma non abbassa", solo avviso);
ricontrollo_grandi_quantita_fattura(fattura, avvisa) (titolare, segreteria, commerciale: righe della fattura
→ prodotto dalla riga del DDT con la stessa descrizione, o dall'articolo uguale del catalogo; resi = righe con
la stessa descrizione delle note di credito emesse sulla fattura; per famiglia: fatturata >= soglia e netta <
soglia → ricalcolo proposto alla data della fattura sulla quantità che resta, differenza in euro; con avvisa
l'avviso grandi_quantita_reso al venditore del cliente (o al titolare senza venditore) con crea_avviso di
sql/65, uno solo aperto per fattura; NESSUN importo cambia; una consegna parziale con fatture separate sotto la
soglia non dà avviso). Interne: prezzo_proposto_calcolo, prezzi_proposti_calcolo, prezzo_proposto_senza_costi.
SITO: js/144-prezzo-proposto.js (dopo js/143, prima di js/19): editor delle voci (titolare e Acquisti) riga
«🏷️ Prezzo proposto» sotto le voci prese «📦 Dal catalogo» (fascia o grandi quantità o senza scalini, minimo
con la provvigione del venditore) con «Usa il prezzo proposto» (solo se premuto; la voce si salva con 💾 Salva),
avviso giallo «si può alzare, non abbassare» e, se la quantità scende sotto la soglia col prezzo GQ,
«Ricalcolo proposto»; righe grigie per lavoro, manutenzione, contratto; finestra dello sconto del
rappresentante (js/69) avviso se con lo sconto una voce di fornitura scende sotto la proposta (lo sconto si
salva come sempre); nota di credito parziale (js/52, salvaNotaCredito avvolta) dopo l'emissione ricontrollo e
messaggio «Avviso mandato al venditore»; tipo di avviso grandi_quantita_reso; PDF del cliente: avviso (toast,
e riquadro giallo pvv-parole-interne nell'editor) se oggetto, nota, note, modalità di pagamento o voci
contengono pavimento, fascia, quota di giro, integrazione (il PDF si genera lo stesso: "a pavimento" o "fascia
intumescente" possono essere il significato vero), e nelle condizioni generali "prodotti di fascia premium" →
"prodotti di gamma superiore" (js/18e, solo con sql/121). js/42 DDT (titolare, segreteria, Acquisti): accanto
alle righe con la fascia «💡 Proposto … (grandi quantità / non più del totale di N in grandi quantità)» con
«Usa» solo se diverso dal prezzo della riga; il prezzo del DDT resta quello di F16.3. js/14:
proposteFasceInstallate, propostePrezzoPronte. Guide info-com-60, info-rap-56, info-tit-111. Senza sql/121:
nessuna riga, nessun avviso, nessuna richiesta, PDF identico (provato).
PROVE: 121-...-PROVA.sql (supabase_admin sulla copia con 94, 95, 96, 118, 119, 120: PROVA sql/121 OK; 10/24/25
pezzi, famiglia a 30, non cliente senza venditore = prezzo del catalogo, manutenzione, senza fascia, righe
dell'editor con famiglia 15 + 10 = 25, manodopera/servizio/voce senza prodotto, sotto_proposto, 20 pz al
prezzo GQ, agente al 10% da 1 a 60 pezzi, sconto del 20% del rappresentante senza costi, preventivo del
contratto, prezzo bloccato di sql/119, permessi di rappresentante (cliente non suo 42501), segreteria senza
costi e rifiutata sul preventivo, tecnico, capo tecnico, anon, interne chiuse; reso di 10 su 30: ricalcolo
+22,00, avviso al rappresentante senza costi, nessun doppione, fattura invariata; regola a 0; prezzi del
catalogo e voci non riscritti); ROLLBACK con schema identico (pg_dump); test/prezzo-proposto.spec.js
(commerciale, rappresentante a 390 px, segreteria, titolare, capo tecnico e tecnico da console/database; il
reso con emetti_nota_credito_parziale e ricontrolloGrandiQuantitaDopoReso chiamata dalla pagina)
TUTTO OK con sql/121 e con PROPOSTE_SENZA_SQL=1 dopo il rollback. GIÀ OGGI (non di sql/121, da decidere con
Toli/Erika): la policy cat_select di prodotti_catalogo fa leggere a tutti gli utenti collegati anche
costo_ultimo e costo_fasce (il rappresentante li legge da console): le RPC di sql/121 non li danno, ma la
tabella sì. DOMANDE PER TOLI: p solo dalla provvigione delle forniture (5%) anche per i clienti con venditore
al 10%?; avviso del reso senza venditore al titolare; categoria "Materiale" = sola fornitura; parole vietate
anche quando hanno il significato vero (fascia intumescente, a pavimento): oggi solo avviso; diciture del
diritto di uscita (oggi la voce di js/139 è «Diritto di uscita (N km dalla base …)»: il piano vuole «Diritto
di uscita (viaggio e mezzo)», non cambiata qui).
Dopo sql/122 (F16.44 passaggio dal prezzo storico al nuovo listino al rinnovo; piano del titolare, decisioni di
Toli D1 e T3 del 03/11, vincoli di Erika del 03-07/12/2026; DA ESEGUIRE: preparato e provato il 07/12 su una copia
del database locale con 94, 95, 96, 118, 119, 120 e 121; in produzione DOPO sql/119 (INDISPENSABILE: senza, il
file si ferma; quindi anche 94, 96, 118), ordine 94 → 95 → 96 → 118 → 119 → 120 → 121 → 122, la pubblicazione del
sito (js/145), il backup (sql/BACKUP.md), l'ANTEPRIMA e "CONFERMATO DA TOLI: sql/122"; il file NON ha drop né
delete (editor o server MCP), poi il -REGISTRO-CANCELLAZIONI dall'editor; ANTEPRIMA e CONTROLLO in fondo
(copiarli fino alla riga "====" e togliere i primi "-- "; atteso nel controllo tabella 1, rls true, policy 1,
vista 1, regole 3, funzioni 7, trigger 1, cancellazioni 1 (dopo il -REGISTRO-CANCELLAZIONI), decise 0,
righe_rinnovo 0, anon false, sito true, interne_chiuse true, scrittura_sito false, vista_chiusa true, modello 1);
richiede 07, 40, 62, 63, 65, 67, 92, 94, 96, 118, 119, 309; FACOLTATIVI con WARNING: 120 (senza: il venditore
avvisato è quello scritto sul cliente), 98 (senza: niente modello in modelli_pdf, la lettera usa i testi del
sito); 95 e 121 non servono). TABELLA NUOVA proposte_rinnovo_prezzi (RLS: lettura solo titolare con
ruolo_corrente(), anche l'informatico; grant solo select, scrivono le RPC; 10 righe in sql/matrice_permessi.csv;
trigger del registro trg_registro_azioni con 'aggiornato_il' fuori, la versione "or delete" nel
-REGISTRO-CANCELLAZIONI); VISTA NUOVA prezzo_storico_cliente (interna, revocata a authenticated e anon).
NULLA DI GIÀ FATTO SI TOCCA: nessuna funzione esistente ridefinita, nessun UPDATE di preventivi, voci,
contratti, DDT, fatture, catalogo; prezzi_contratto_cliente e il DDT restituiscono lo stesso di oggi per ogni
contratto finché il titolare non decide, e dopo la decisione cambiano solo dalla decorrenza (provato contratto
per contratto a +0/+60/+200/+400 giorni). NESSUNA RISCRITTURA AUTOMATICA DEI PREZZI: solo proposte.
CONTI (prezzi_rinnovo_calcolo, interna): contratti attivi che scadono entro giorni_preavviso_rinnovo (60, la
lista "Contratti in scadenza" di js/39), con il preventivo collegato, non appalto pubblico; per ogni voce in
vigore di prezzi_contratto collegata a un prodotto con costo_ultimo: storico = prezzo in vigore (accanto, per il
titolare, l'ultimo prezzo dei 12 mesi della vista con la fonte), pavimento = costo_ultimo / (1 − (29 +
provvigione)/100) per eccesso al centesimo (provvigione = aliquota_provvigione_preventivo, 10% con venditore,
0 senza), storico < pavimento = voce da alzare dal rinnovo (decorrenza = giorno dopo la fine, non prima di oggi
+ clausola_adeguamento_preavviso_gg); aumento annuo = Σ quantità × prezzo nuovo contro quello di oggi, oltre
tetto_aumento_annuo_perc (25%) "oltre il tetto". Stati: nessun_aumento, da_decidere, in_attesa_tempi (voce in
fascia grandi quantità: fascia_attiva, soglia_gq e quantità della famiglia nel contratto >= soglia, senza
tempi_reali_mesi_gq = 3 mesi di tempi reali: F22.13 non c'è, la funzione facoltativa
public.tempi_reali_mesi_cliente(uuid) → numeric si usa se esiste), decisa, superata (il contratto è cambiato:
rinnovato o non rinnovato). Esempio della prova: controllo a 3,00 € × 10, costo 2,50, venditore al 10% →
pavimento 4,10 €, totale annuo 30,00 → 41,00 = +36,67% oltre il tetto. REGOLE NUOVE (contratti_prezzi):
promemoria_prezzi_rinnovo_1_gg 2 e promemoria_prezzi_rinnovo_2_gg 5 (giorni lavorativi), tempi_reali_mesi_gq 3
(mesi); il sito sa che sql/122 c'è da promemoria_prezzi_rinnovo_1_gg (REGOLE_STATO, letta al login). RPC
(security definer, search_path vuoto, anon nessun execute): proposte_prezzi_rinnovo() (titolare: proposte
aperte con pavimento, costo, storico, giorni lavorativi e massimo dell'intermedio), prezzi_rinnovo_clienti(uuid[])
(titolare, segreteria, rappresentante solo per i suoi clienti con cliente_visibile, altrimenti 42501: stato
in_attesa_titolare / decisa / invariata e i prezzi DECISI, senza costi, pavimenti, aumento né motivo per il
rappresentante), decidi_prezzi_rinnovo(id, scelta, motivo, prezzi, fino, poi_pieno) (titolare, motivo
obbligatorio; applica = prezzo >= pavimento; intermedio = tra oggi e il pavimento con fino entro 12 mesi dalla
decorrenza, ritorno al pavimento dal giorno dopo SOLO con poi_pieno spuntato nella finestra; lascia = nessun
aumento, sulle righe in vigore sotto il minimo SOLO i campi della decisione come «assorbi» di sql/119 (decisione
'assorbi', assorbi_fino = decorrenza + 12 mesi − 1, motivo "Rinnovo: …", mai il prezzo), così «🔒 Prezzi
bloccati» non chiede di nuovo la stessa voce; al contrario un «assorbi» di sql/119 fino alla decorrenza o oltre
toglie la voce dalla proposta (prima della decisione lo stesso contratto può comparire in tutte e due le liste:
decidere in una basta); rifiutate applica/intermedio con in_attesa_tempi; scrive righe origine 'adeguamento' in prezzi_contratto
come decidi_prezzo_contratto, motivo "Rinnovo: …", e avvisa il venditore con prezzi_rinnovo_decisi),
lettera_rinnovo_prezzi(cliente) e segna_lettera_rinnovo_prezzi(proposta) (titolare, segreteria, rappresentante
dei suoi clienti). Interne: prezzi_rinnovo_calcolo, prezzi_rinnovo_allinea (chiamata dalle RPC: proposte,
promemoria con crea_avviso prezzi_rinnovo_promemoria dopo 2 gg lav. e prezzi_rinnovo_sollecito urgente dopo 5,
avviso prezzi_rinnovo_intermedio al titolare alla scadenza dell'intermedio, chiusura dei promemoria senza
proposte da decidere). SENZA DECISIONE IL RINNOVO FUNZIONA COME OGGI (solo avvisi). La riga del report del
venerdì la aggiunge F24.2 (report non ancora fatto): legge proposte_rinnovo_prezzi con stato 'da_decidere'.
MODELLO PDF lettera_rinnovo_prezzi (se c'è sql/98; il rollback lo toglie spegnendo
trg_modelli_pdf_nessuna_cancellazione come il rollback di 119).
SITO: js/145-prezzi-rinnovo.js (dopo js/144, prima di js/19): Decisioni e Cosa tocca a me del titolare (fonti
prezzi-rinnovo, urgente dopo il primo promemoria, e prezzi-rinnovo-tempi «In attesa dei tempi reali: nessun
aumento per …»), finestra «Prezzi dei contratti al rinnovo» con ✅ Applica tutto / 🟡 Prezzo intermedio (proposto
+tetto% sotto il pavimento, data fino al massimo 12 mesi, spunta «dal giorno dopo torna al minimo» NON spuntata di
partenza) / ✋ Lascia andare, sempre con il motivo; js/39: sotto ogni contratto di «Contratti in scadenza» (solo titolare
e rappresentante: la segreteria non ha quella lista e vede i prezzi decisi nel riquadro della scheda del
cliente) la riga 🏷️ (rappresentante: «in attesa della decisione del titolare», poi i prezzi
decisi in giallo fino alla fine dell'intermedio e «📄 Lettera dei prezzi del rinnovo») e il riquadro
perio-prezzi-rinnovo-box nella scheda del contratto; tipi di avviso con azioni rapide. Guide info-rap-57 e
info-tit-112. Senza sql/122: nessuna riga, nessuna richiesta, nessun errore (provato).
PROVE: 122-...-PROVA.sql (supabase_admin sulla copia: PROVA sql/122 OK, 100 controlli, tra cui «dopo lascia la
voce non è più segnalata da sql/119, prezzo identico» e «assorbi di sql/119 = nessun aumento proposto»: contratti A-I, storico da
fattura, GQ in attesa, esclusioni, rifiuti per ruolo, prezzi prima/dopo, promemoria, intermedio 3,75 fino al
30/06 con ritorno a 4,10, applica, lascia, intermedio senza ritorno con avviso alla scadenza, superata);
ROLLBACK con schema identico (pg_dump; le righe di prezzi_contratto create dalle decisioni e gli «assorbi» di «Lascia andare» restano,
sono decisioni del titolare: lo ricorda anche l'ANTEPRIMA); matrice dei permessi TUTTO OK; test/prezzi-rinnovo.spec.js (rappresentante a 390 px con
console, titolare in Decisioni con l'intermedio fino al 30/06, rappresentante con la lettera PDF senza parole
interne, segreteria, capo tecnico e tecnico rifiutati) TUTTO OK con sql/122 e con RINNOVO_SENZA_SQL=1 dopo il
rollback; regressioni prezzi-bloccati, contratto-soglia, prezzo-proposto, agenti-attribuzione,
sconto-rappresentante, ricarico-scaglioni con e senza sql/122. DOMANDE PER TOLI: prezzo storico = prezzo in
vigore del contratto (quello dei 12 mesi solo come informazione)?; anche sotto il tetto decide il titolare
(oggi nulla è automatico)?; «lascia andare» = nessun aumento, il contratto non cambia stato; appalto pubblico
escluso; costo = costo_ultimo come sql/119; un preventivo nuovo collegato al rinnovo fa ripartire la proposta
(le righe decise sul vecchio non valgono più); la segreteria vede anche il motivo del titolare; riga del report
del venerdì rinviata a F24.2; tempi reali in attesa di F22.13 (dal 22/12 sql/368 crea
tempi_reali_mesi_cliente: con sql/368 eseguito il contratto esce da «in attesa» dopo 3 mesi di buoni con i tempi).
Dopo sql/123 (F16.45 calcolo delle provvigioni; piano del titolare, decisioni di Toli E10 ed E12, vincoli di Erika del
10/12/2026; DA ESEGUIRE: preparato e provato il 10/12 su una copia del database locale con 94, 95 e 120; in produzione
DOPO sql/120 (INDISPENSABILE: senza, il file si ferma; quindi anche 94 e 95, ordine 94 → 95 → 120 → 123), la
pubblicazione del sito (js/146), il backup (sql/BACKUP.md), l'ANTEPRIMA e "CONFERMATO DA TOLI: sql/123"; il file NON ha
drop né delete (editor o server MCP), poi 123-...-REGISTRO-CANCELLAZIONI dall'editor; ANTEPRIMA e CONTROLLO in fondo
(copiarli fino alla riga "====" e togliere i primi "-- "; atteso nell'anteprima sql46/92/120/161/65/67/94 true e gia_123
false, più il numero di incassi di questo mese che NON maturano; nel controllo tabelle 2, rls 2, policy 2, regola 1,
funzioni 10, trigger 3, cancellazioni_registrate 2, avvio_ok true, righe 0, anon false, sito true, interne_chiuse true,
scrittura_sito false, pagamenti_uguali true); richiede 07, 46, 62, 65, 67, 92, 120, 161 (si ferma da solo); FACOLTATIVO
con WARNING 94 (senza: niente 10% dal prodotto fuori contratto e nessuna voce non provvigionabile dal catalogo).
REGOLA DI TOLI (memoria "rete agenti", E10, E12): calcolo mensile, la provvigione matura nel mese dell'incasso dal
cliente, si paga a 30 giorni dalla data della fattura dell'agente; venditore interno a partita IVA (ruolo
rappresentante) e agenti esterni uguali: 5% straordinari e forniture (provvigione_forniture_perc), 10% contratti di
manutenzione ordinaria (provvigione_manutenzione_perc), regole di sql/92 NON cambiate; il diritto di uscita NON è
provvigionabile; il pavimento del 29% resta quello di sql/92 (nessun prezzo cambia).
NULLA DI GIÀ FATTO SI TOCCA: nessuna funzione esistente ridefinita (registra_pagamento_fattura, annulla_pagamento_
fattura, RIBA di sql/47, provvigione_voci_venditore di sql/120 identiche), nessun UPDATE di fatture, rate, pagamenti,
preventivi, clienti; schema dopo il ROLLBACK identico (pg_dump, confrontato con una copia mai toccata).
TABELLE NUOVE (RLS, grant solo select, 20 righe in sql/matrice_permessi.csv, registro delle azioni insert/update nel
file e delete nel -REGISTRO-CANCELLAZIONI; nessuna chiave esterna verso fatture, righe e pagamenti: non devono mai
fermare nulla delle fatture): provvigioni (id, tipo maturazione | storno, fattura_id, fattura_riga_id, pagamento_id,
storno_di -> provvigioni, cliente_id, venditore_id/_nome, fattura_numero, fattura_data, descrizione, tipo_provvigione
manutenzione | fornitura | preventivo, aliquota, imponibile_riga, quota_incassata, scalata, importo (storno col segno
meno), maturata_il, mese, stornata_il, origine_storno pagamento_annullato | perdita, motivo, creato_da/_nome/_il; una
maturazione per incasso e riga, uno storno per maturazione): policy provvigioni_lettura (titolare con ruolo_corrente,
anche l'informatico; rappresentante con rappresentante_gestito(venditore_id), come sql/161). provvigioni_liquidazioni
(id, venditore_id/_nome, mese, netto_prospetto, fattura_agente_numero/_data/_importo, pagare_entro, pagata_il,
pagata_nota, note, avviso_id, registrato_da/_nome/_il, pagata_da/_nome, creato_il, aggiornato_il; una per venditore e
mese): policy provvigioni_liquidazioni_lettura uguale. Nella matrice il rappresentante ha lettura "no" con la nota
"tabella vuota no" (la policy valutata su una riga vuota; le sue righe le legge, provato nella PROVA). CONTABILE: ruolo
non usato in azienda, chiuso come gli altri ruoli non ammessi (niente lettura, niente RPC), anche se legge le fatture.
REGOLA NUOVA provvigioni_pagamento_giorni 30 (contratti_prezzi, giorni, NON in REGOLE_PREDEFINITE di js/01: il sito sa
che sql/123 c'è da questa regola, provvigioniPronte in js/146).
CALCOLO PER RIGA (provvigione_righe_fattura, interna): venditore = periodo di attribuzioni_cliente (sql/120) alla data
del preventivo della fattura (se c'è, come sql/120) o alla data della fattura, solo se l'utente ha ruolo
rappresentante (anche non più attivo); imponibile della riga = totale_riga senza IVA, meno le note di credito parziali
emesse (sql/54: la riga con la stessa descrizione, il resto in proporzione). Ordine: N1 → esclusa; "Diritto di uscita
..." (voce di js/139) o prodotto con provvigionabile false (sql/94) → 0; origine 'contratto' → 10%; origine
'preventivo', 'anticipo', 'lavoro_extra' → aliquota MEDIA del preventivo riga per riga (provvigione_voci_venditore di
sql/120 con il diritto di uscita a zero) e, se lo sconto del venditore sotto il minimo è approvato e applicato
(richieste_sconto_venditore approvata con imponibile_dopo uguale a quello di oggi del preventivo), il fattore
provvigione_scalata / provvigione_dopo (registro degli sconti scalati: colonna scalata); prodotto con tipo_provvigione
'manutenzione' (dalla riga del DDT o dall'articolo uguale del catalogo) → 10%; riga di una scheda di un intervento
ordinario (ordini_lavoro.tipo 'ordinario_...') → 10%; le altre (straordinari, forniture, manodopera) → 5%.
MATURAZIONE (provvigioni_matura_pagamento, interna; trigger trg_fatture_pagamenti_zz_provvigioni AFTER INSERT OR UPDATE
OF annullato_il su fatture_pagamenti, funzione trg_fatture_pagamenti_provvigioni): a ogni incasso registrato dopo il
file (registra_pagamento_fattura, anche dall'esito RIBA) per ogni riga dovuta = provvigione piena × incassato /
totale da incassare (somma delle rate), al centesimo; riga nuova = dovuta meno le maturazioni sugli incassi non
annullati (l'ultimo incasso chiude al centesimo). SCELTA DICHIARATA: incasso parziale = provvigione proporzionale
(610 di 1.220 → 40,00). maturata_il = data dell'incasso, mese = mese dell'incasso. Gli incassi registrati prima del file
non maturano (provvigioni_avvio(), data scritta dal file). STORNI: incasso annullato (anche "Annulla esito" RIBA) →
provvigioni_storna_pagamento: una riga di storno per maturazione, nel mese dell'annullamento, e stornata_il sulla
maturazione; fattura passata a perdita → storna_provvigioni_perdita (titolare, motivo): storno delle maturazioni non
stornate; un incasso dopo matura solo la sua parte. IL TRIGGER NON FERMA MAI L'INCASSO: blocco con eccezione, WARNING
nel log e avviso provvigioni_errore al titolare; AFTER, non cambia fatture, rate né pagamenti (provato: stessa
risposta delle RPC e stessi stati con il trigger spento).
RPC del sito (security definer, search_path vuoto; anon nessun execute): provvigioni_prospetto(mese) (titolare tutti;
rappresentante le sue e dei seguiti; mesi con il netto, per venditore maturato, stornato, netto, righe senza costi,
liquidazione, da pagare), provvigioni_fattura(fattura) (titolare; rappresentante se è il venditore: righe con tipo,
aliquota, piena, maturata, movimenti), registra_fattura_agente(venditore, mese, numero, data, importo, nota) (titolare:
mese non futuro, data non futura e non prima del mese, importo > 0; da pagare entro = data + provvigioni_pagamento_
giorni; promemoria provvigioni_da_pagare al titolare con la scadenza (crea_avviso di sql/65); correzione = stessa
riga, promemoria vecchio chiuso; mese già pagato rifiutato), segna_provvigioni_pagate(id, data, nota) (titolare: solo
segnata, promemoria chiuso; NESSUN pagamento automatico), storna_provvigioni_perdita(fattura, motivo) (titolare).
Interne: provvigioni_avvio, provvigione_righe_fattura, provvigioni_matura_pagamento, provvigioni_storna_pagamento,
trg_fatture_pagamenti_provvigioni.
SITO: js/146-provvigioni.js (dopo js/145, prima di js/19; nel piano "js/61", numero già usato): pagina Fatture del
titolare riquadro «🤝 Provvigioni dei venditori» (fat-provvigioni-box, creato da js/146 prima di fat-scadenze-box:
mese, da pagare, per venditore netto, righe, «🧾 Fattura dell'agente» finestra m-prov-agente, «✅ Segna pagata»
finestra m-prov-pagata; loadFatture avvolta, riletto al massimo ogni 20 secondi); fattura emessa (js/44, fine di
caricaScadenzeNellaFattura → decoraProvvigioniFattura) «🤝 Provvigione di …» riga per riga e «📉 Passa a perdita»
(solo titolare); dashboard del rappresentante (js/13, loadDashRappresentante → caricaProvvigioniRappresentante)
sezione «💶 Le mie provvigioni» prima degli insoluti (solo le sue anche per il capo: la dashboard resta sua; righe con
cliente, fattura, imponibile della riga, aliquota, importo e storni, promemoria della fattura del mese precedente);
tipi di avviso provvigioni_da_pagare («🤝 Apri le provvigioni») e provvigioni_errore («🧾 Apri la fattura»). Guide
info-tit-113, info-rap-58 (niente guida del contabile: ruolo non usato). Senza sql/123 (regola assente): nessun
riquadro, nessuna sezione, nessuna richiesta in più (provato).
PROVE: 123-...-PROVA.sql (supabase_admin sulla copia con 94, 95, 120: PROVA sql/123 OK; criterio 1.000 € (800 controlli
del contratto + 200 diritto di uscita) incassati 1.220 → 80,00 nel mese dell'incasso, niente sull'uscita, annullato →
storno −80,00 e netto 0; risposta di registra e annulla e stati di fattura, rate e pagamenti identici con il trigger
spento; parziali 610 → 40, 305 → 60, annullato → 40, saldo → 80; tre terzi = 80,00 esatti; perdita (titolare sì,
segreteria e rappresentante 42501, senza motivo 23514, due volte 22023, incasso dopo = solo la sua parte); nota di
credito sull'uscita = 80, sui controlli = 60; prodotto manutenzione 10%, estintore 5%, non provvigionabile 0,
manodopera 5%, N1 esclusa; preventivo 90 al 10% + 80 al 5% + 30 di uscita = media 6,5%, scalata a metà = 6,50; venditore
non rappresentante 0; incasso di prima dell'avvio 0; permessi di titolare, rappresentante (solo sue, senza costi), capo
(i due seguiti), segreteria, contabile, Acquisti, tecnico, anon, scrittura diretta rifiutata; fattura dell'agente,
promemoria a +30, correzione, pagata, registro delle azioni; calcolo e storno in errore: incasso e annullamento salvati
con l'avviso); ROLLBACK con schema identico (pg_dump); test/provvigioni.spec.js (titolare 1280, segreteria, rappresentante
390 px, contabile e tecnico dal database; SMOKE_REST_URL e SMOKE_DB_NAME della copia) TUTTO OK con sql/123 e con
PROVVIGIONI_SENZA_SQL=1 dopo il rollback (stessi stati di fattura e rate); regressioni agenti-attribuzione,
sconto-rappresentante, contratto-soglia (CONTRATTO_SENZA_SQL=1, registra un incasso) TUTTO OK con e senza sql/123;
matrice dei permessi TUTTO OK con sql/123.
DOMANDE PER TOLI: incasso parziale = provvigione proporzionale (oppure solo a fattura saldata?); venditore alla data del
preventivo (o della fattura); righe delle schede ordinarie e delle voci di contratto al 10%, il resto al 5%; aliquota
media del preventivo sulle fatture di anticipo e finale; perdita = storno anche di quanto già maturato sugli incassi
veri (oggi è una scelta del titolare caso per caso); incassi registrati prima del file senza provvigione; "report del
venerdì" non esiste ancora (prospetto solo nella pagina Fatture).
F16.17 (11/12, solo sito, nessun SQL nuovo: colonne, «verificato da», mappe e avviso oltre 150 km nella scheda della sede
esistono già con sql/124, qui sotto): js/147 avvisoKmSedePrimaInvio, chiamata dai due invii di js/18e dopo le voci
obbligatorie. Sede dalle schede del progetto (dati.sede_id) o l'unica del cliente; oltre controllo_km_oltre (150) con
km_verificato_il vuoto = confirm «OK = invia comunque» (piano del 03/12: niente blocco). Senza sql/124 nessuna richiesta.

Dopo sql/124 (F16.46 dati della sede, km dalle mappe e diritto di uscita nelle voci; piano del titolare, vincoli di
Erika del 03/12/2026: dove il piano dice "obbligatorio" o "non si invia" SOLO AVVISO, nessun prezzo riscritto da
solo; DA ESEGUIRE: preparato e provato il 10/12 su copie del database locale (solo 124; con 96 e 114; con 96, 114 e
115); in produzione DOPO la pubblicazione del sito, il backup (sql/BACKUP.md), l'ANTEPRIMA e "CONFERMATO DA TOLI:
sql/124"; il file NON ha drop né delete (editor o server MCP); poi 124-...-REGISTRO-CANCELLAZIONI dall'editor e il
CONTROLLO in fondo (atteso colonne 24, policy 5, trigger_dati 1, regola 1, funzioni 3, trigger_registro 1,
cancellazioni_registrate 1 (0 prima del -REGISTRO-CANCELLAZIONI), km_scritti 0, sito_salva true, sito_lista true, anon_salva false,
anon_lista false, trigger_al_sito false); richiede SOLO 07, 08, 11, 62 e 67 (già in produzione; senza 67 niente
registro e il resto funziona; si ferma da solo se
mancano o se è già stato eseguito); NON richiede 94-123. Facoltativi: 114/115 (calcola_uscita legge già
km_base, durata_base_min, pedaggi_euro, spese_accesso_euro dalla sede con to_jsonb: con sql/124 il p_sede_id
basta); se basi_operative (sql/115) c'è già, base_id ha la chiave esterna sedi_cliente_base_id_fkey (on delete set
null); se sql/115 si esegue dopo, la chiave non c'è ma salva_dati_sede controlla che la base esista. NESSUNA
TABELLA NUOVA (matrice invariata: TUTTO OK con sql/124). REGISTRO DELLE AZIONI (sql/67) su sedi_cliente, che prima
non l'aveva: trg_registro_azioni after insert or update (creato solo se registra_azione c'è e il trigger non esiste
già), colonne non registrate dati_sede_aggiornati_il, dati_sede_aggiornati_da_nome, km_calcolato_il (una riga per
campo cambiato con prima e dopo, anche per via, civico, città ecc.); la versione con delete in
124-...-REGISTRO-CANCELLAZIONI.sql (create or replace trigger, dall'editor). COLONNE NUOVE su
sedi_cliente (tutte vuote, i sì/no a false; nessuna riga cambia): km_base numeric(7,1) 0-5000 e durata_base_min
0-6000 (SOLO ANDATA, percorso stradale più veloce), pedaggi_euro (andata e ritorno; vuoto = pedaggi di riserva delle
Regole, 0,06 €/km oltre 30 km), base_id (vuota = sede centrale), km_fonte openrouteservice | google | manuale,
km_link (https), km_calcolato_il, km_verificato_da -> utenti, km_verificato_da_nome, km_verificato_il,
sede_provvisoria, zona_giro Z1-Z5 (solo giri), accesso_ztl, accesso_ztl_euro, accesso_parcheggio_euro (€ per uscita),
accesso_badge_min, accesso_accompagnatore, accesso_fasce_orarie, accesso_tecnici_minimi, accesso_quota_piano,
accesso_note, dati_sede_aggiornati_il/_da_nome, spese_accesso_euro = ZTL + parcheggio (generated stored). Vincoli
sedi_cliente_*_check. Policy di sedi_cliente NON cambiate (le colonne nuove si leggono come le altre). TRIGGER
trg_sedi_cliente_dati_sede (before insert or update): le colonne nuove si scrivono solo con salva_dati_sede (flag
di transazione toli.salva_dati_sede), da console 42501 «I dati della sede ... si salvano solo dalla finestra»;
editor SQL (auth.uid() vuoto) libero; via, civico, città ecc. come prima. RPC NUOVE: salva_dati_sede(p_sede_id,
p_dati jsonb) → jsonb, security definer, verifica_ruolo segreteria, commerciale, titolare (anche l'informatico),
rappresentante (solo cliente_visibile); salva tutti i campi insieme; km e minuti insieme o nessuno; verificato da
= chi salva km a mano (fonte manuale, km cambiati) o chi spunta "verificato" (nome e data dal database); km o base
cambiati senza spunta = verifica tolta; km vuoti = fonte, link di calcolo e verifica vuoti; messaggi in italiano
per ogni vincolo. sedi_da_verificare() → righe (sede_id, cliente_id, ragione_sociale, tipo, nome, indirizzo, citta,
km_base, durata_base_min, sede_provvisoria, motivo provvisoria | uguale_legale_oltre_soglia), security invoker
(policy di sedi_cliente: il rappresentante solo le sue), stessi 4 ruoli, non verificate, provvisorie o (km oltre la
regola e tipo legale o stesso via+civico+città di una sede legale dello stesso cliente), massimo 500. REGOLA NUOVA
sede_da_verificare_oltre_km (gruppo spese, 100 km, solo se manca): il sito sa che sql/124 c'è da questa regola
(letta al login, nessuna richiesta in più). Anon senza execute; il trigger non è chiamabile. EDGE FUNCTION
supabase/functions/percorso (prima chiamata dal sito; index.ts + percorso.ts + LEGGIMI.md; NON pubblicata): POST
{sede_id, base_id} con il login dell'utente; ruolo_corrente letto con il token dell'utente (403 agli altri ruoli),
sede e base lette con le policy dell'utente, partenza = base o Impostazioni (indirizzo, cap, città) o il segreto
PERCORSO_PARTENZA; OpenRouteService (predefinito: geocodifica in Italia + directions driving-car fastest; sede
trovata solo come comune o zona = provvisoria) o Google Routes (PERCORSO_SERVIZIO=google); chiave SOLO nei segreti
(ORS_API_KEY / GOOGLE_ROUTES_API_KEY), mai nel sito né nel repository; risposta km, durata_min, provvisoria,
servizio, partenza, arrivo, link; 503/502/404 con ripiego. Il salvataggio lo fa il sito con salva_dati_sede.
Nel sito: js/147-dati-sede.js (dopo js/146, prima di js/19): scheda del cliente, riga di ogni sede
(data-dati-sede in loadSediDetail di js/09, righe in sediSchedaCliente: nessuna richiesta in più) con km, minuti,
base, verificato da / «km da verificare», provvisoria, zona, riassunto dell'accesso, avviso giallo per la sede
uguale alla legale oltre 100 km e il bottone «📍 Dati della sede» (4 ruoli); finestra m-dati-sede (creata da js):
base di partenza (basi di js/140 se ci sono), «🗺️ Calcola dalle mappe» (db.functions.invoke('percorso'); errore o
funzione assente = avviso giallo del ripiego, niente cambia), «🔗 Apri il percorso» (Google Maps nel browser, nessuna
chiave), km, minuti, pedaggi, zona, link, «Ho controllato il percorso», provvisoria, scheda accesso; avvisi gialli:
sede legale, uguale alla legale oltre la soglia, oltre controllo_km_oltre (150 km, controllo di Acquisti),
pedaggi di riserva (importo nascosto al rappresentante), sede senza via. Pagina Clienti: «📍 Sedi da verificare»
(loadCli avvolta; finestra m-sedi-da-verificare con listaCorta). Diritto di uscita (js/139, avvolte
apriDirittoUscita e sedeDirittoUscitaScelta): dal preventivo il cliente del preventivo per il menu delle sedi;
sede scelta = anche pedaggi e spese di accesso (solo se i campi sono vuoti o 0) e chi l'ha verificata. Invio del
preventivo (js/18e, inviaPdfClienteATitolareERappresentante e inviaPreventivoPerApprovazione):
avvisoVociManutenzionePrimaInvio, preventivo di manutenzione (tipo o voci con manutenzione, controllo periodico,
sorveglianza, revisione, collaudo, semestrale) senza voce «Diritto di uscita…», senza registro o, con estintori,
senza cartellini = confirm «Non è un blocco: OK = invia comunque». Guide info-seg-60, info-com-61, info-tit-114,
info-rap-59. README: scelta del servizio. Prove: 124-...-PROVA.sql (supabase_admin, copia: PROVA sql/124 OK;
titolare, informatico, segreteria, Acquisti, rappresentante ammessi; rappresentante su sede non sua, capo tecnico,
tecnico, ingegnere, contabile 42501, anon senza execute; update diretto da console rifiutato (km, verificato da
finto, sede nuova con scheda accesso); colonne di sempre come prima; vincoli; lista da verificare per ruolo e con la
soglia cambiata; registro delle azioni: km da 152,5 a 150 di Acquisti con prima e dopo, fonte e verifica tolta,
colonne di servizio escluse, inserimento; con 114 calcola_uscita dalla sede 150 km/112 min, pedaggi e spese di accesso; con 115 base
salvata); ROLLBACK con schema identico (pg_dump) e impronte identiche; prova della Edge Function con node e fetch
finto (26 controlli); test/dati-sede.spec.js (segreteria, Acquisti anche a 390 px, titolare, rappresentante, capo
tecnico e tecnico da console; copia con SMOKE_REST_URL e SMOKE_DB_NAME) con sql/124 e con DATI_SEDE_SENZA_SQL=1 dopo
il rollback; matrice dei permessi TUTTO OK con sql/124. Senza sql/124: tutto come prima, nessuna richiesta in più.
ROLLBACK: 124-...-ROLLBACK.sql (editor; toglie anche trg_registro_azioni di sedi_cliente, le righe del registro
restano; si perdono i dati della sede scritti).
DOMANDE PER TOLI: servizio di mappe (proposto OpenRouteService gratuito; Google Routes a pagamento oltre 10.000
percorsi al mese); pedaggi di riserva 0,06 €/km oltre 30 km da verificare su 3 tratte vere col furgone; soglia 100 km
della lista; "preventivo di manutenzione" riconosciuto dalle parole delle voci (preventivi.tipo oggi vale sempre
fornitura_e_posa); ZTL o permesso inteso come € per uscita.
Dopo sql/241 (F16.10 offerta del fornitore strutturata per posizione, testata e righe; piano del 03/12 ripreso con il
VINCOLO di Erika (l'aveva fermata il 13/11 perché cambia il lavoro di Acquisti): il modo di oggi resta IDENTICO
(preventivi_fornitori con stato, prezzo_offerto, tempi, allegati, F16.11, js/18b, js/27, offerte_ordinabili e «Usa nel
preventivo cliente» come prima), il dettaglio è un'AGGIUNTA facoltativa, "obbligatorio" = solo avviso, nessun prezzo al
cliente riscritto; DA ESEGUIRE: preparato e provato il 10/12 su una copia del database locale; in produzione dopo il
backup (sql/BACKUP.md), l'ANTEPRIMA e "CONFERMATO DA TOLI: sql/241"; il file HA "delete" (regola delle righe e RPC):
dall'EDITOR SQL, non dal server MCP; poi 241-...-REGISTRO-CANCELLAZIONI dall'editor e il CONTROLLO in fondo (atteso
tabelle 3, rls 3, policy 8, funzioni 10, trigger_registro 3, cancellazioni_registrate 3 (0 prima del
-REGISTRO-CANCELLAZIONI), chiave_posizione 1, anon false, cancella_testata false, interne_al_sito false, netto_prova
45.0000, rpc true, prezzi_invariati true); richiede SOLO 07, 67, 71 e 240 (già in produzione; si ferma da solo se
mancano o se è già eseguito); NON richiede 94-124, 300, 303-307; facoltativo sql/76 (posizioni F15.2, eseguito): se
progetti_tecnici_posizioni c'è, posizione_id ha la chiave esterna preventivi_fornitori_offerta_righe_posizione_fkey
(on delete set null). Il sito si pubblica prima o dopo). TABELLE NUOVE (vedi "Tabelle Supabase"):
preventivi_fornitori_offerte (testata per REVISIONE, perché preventivi_fornitori ha UNIQUE(preventivo_id,
fornitore_id): numero_offerta, data_offerta, validita_fino + validita_presunta, tipo_prezzo per_posizione | a_corpo +
importo_a_corpo, valuta + cambio (€ per 1 unità, obbligatorio se non EUR) + cambio_data, prezzi_iva + aliquota_iva
(obbligatoria se IVA inclusa), consegna_settimane, chiusura_agosto, trasporto_tipo incluso | a_parte | franco_partenza
| non_indicato + trasporto_importo, imballo_importo, sponda_importo, scarico_incluso + scarico_importo,
altre_spese_importo + descrizione, minimo_ordine_importo, pagamento, acconto_percentuale, aumento_tipo nessuno | fisso
| percentuale | clausola_aperta + aumento_valore, totale_dichiarato_pdf, allegato_id -> preventivi_fornitori_allegati
(dello stesso fornitore), metodo manuale | incollata | ai_confermata, note; calcolati dal database totale_merce
(righe quotate o importo a corpo), totale_spese (trasporto a parte/franco, imballo, sponda, scarico non incluso,
altre), totale = merce + spese, senza IVA se inclusa, per il cambio, 2 decimali; inserita_da/_nome/_il,
sostituita_da/_nome/_il; stato in_vigore | sostituita, indice unico di una in_vigore per fornitore del preventivo;
trigger trg_preventivi_fornitori_offerte: all'inserimento revisione = successiva e la precedente 'sostituita'; una
'sostituita' non si modifica più (22023); stato, revisione e fornitore non si cambiano a mano),
preventivi_fornitori_offerta_righe (codice_posizione NOT NULL in maiuscolo, posizione_id facoltativo, richiesto:
richiesta_descrizione, richiesta_quantita, richiesta_unita, richiesta_classe; offerto: quotata, prodotto,
codice_articolo, quantita, unita pz | kg | lt | m2 | ml | corpo | confezione, confezione, fattore_conversione,
prezzo_listino, sconto_testo ('50+10'), netto_diretto, prezzo_netto = listino x prodotto(1 - s/100) con 4 decimali
(trigger trg_preventivi_fornitori_offerta_righe con fattore_sconto_testo, 22023 se lo sconto non è valido) o netto
diretto se manca il listino, importo_riga = netto x quantità, fasce jsonb, classe_dichiarata, documento_tipo +
documento_allegato_id o documento_certificato_id (dello stesso fornitore), posa_coperta, conforme + differenza
(CHECK preventivi_fornitori_offerta_righe_conforme_check: conforme=false vuole la differenza), componenti_compresi,
consegna_settimane, in_piu (conta nel totale se quotata), note; le righe di una revisione in archivio non si
modificano; dopo ogni riga il trigger _totali ricalcola la testata in vigore), fornitori_certificati (fornitore_id,
codice_articolo, descrizione, classe, norma, nome_file, storage_path (un PDF delle offerte, bucket
preventivi-documenti), scadenza, note, caricato_da/_nome/_il). PREZZO OFFERTO: trigger
trg_preventivi_fornitori_offerte_prezzo, quando nasce una revisione o cambia il suo totale e il totale è > 0,
preventivi_fornitori.prezzo_offerto = totale (le pagine di oggi, js/27 e offerte_ordinabili leggono quel numero);
totale vuoto o 0 = non si tocca; un prezzo cambiato poi a mano nel riquadro resta finché il totale non cambia (il sito
mostra la differenza). REGOLE: puo_gestire_offerta_fornitore(pf) (titolare, anche l'informatico e "come", oppure
commerciale con preventivi.commerciale_id = get_mio_utente_id(), come preventivi_fornitori e sql/240) e
puo_gestire_riga_offerta_fornitore(offerta, solo_in_vigore); testate select/insert/update (niente delete: le
revisioni si tolgono solo togliendo il fornitore dal preventivo, a cascata), righe anche delete solo nella revisione
in vigore, certificati titolare e commerciale; nessuna lettura per ingegnere (passerà dall'RPC della coda varianti di
F17.5), capo tecnico, rappresentante, tecnico, segreteria, contabile, anon. Registro delle azioni sulle tre tabelle
(aggiornata_il esclusa). Matrice: 30 righe (tabelle vuote: commerciale e, per le righe, anche il titolare risultano
"no" finché non ci sono righe). RPC: offerte_fornitori_strutturate_attive() → true (in RPC_SOLA_LETTURA_DB per
_attive); salva_offerta_fornitore(p_preventivo_fornitore, p_nuova_revisione, p_testata jsonb, p_righe jsonb) → uuid
(security INVOKER: valgono le regole; 42501 agli altri ruoli; testata + righe in una volta; righe con id della
revisione in vigore = modificate, senza id = nuove, mancanti = tolte; nuova revisione se richiesta o se non c'è
ancora). DECISIONI DI TOLI (20:34) annotate per le task dopo, NON fatte qui: O1/O2 conformità decisa dal gestionale
(libreria, distinta di riferimento, controlli dei numeri; Acquisti conferma solo i numeri letti), regola di scelta
conformità → data del cliente → costo completo → fornitore unico entro il minore tra 3% e 150 € → spareggio entro il
minore tra 1% e 50 €, deroga con motivo, oltre il minore tra 3% e 200 € il titolare (F17.4); O3 ingegnere 1 giorno
lavorativo/4 ore se urgente (F17.5); O4 prezzo sospetto 30% sotto la mediana; O5 stime di default; O6 lettura del PDF
con AI (F16.12, metodo ai_confermata). Nel sito: js/148-offerte-strutturate.js (dopo js/147, prima di js/19;
renderFornitoriPreventivo avvolta dopo js/73, 78, 79, 138): solo Acquisti e titolare, sotto la riga Stato/Prezzo
offerto di ogni fornitore la riga «📋 Dettaglio per posizione» (revisione in vigore, posizioni, totale, avviso se il
prezzo offerto è diverso dal totale) con il bottone; finestra m-offerta-strutturata (creata da js): menu Revisione
(archivio in sola lettura), testata, posizioni (➕ Aggiungi posizione, 📍 Posizioni del progetto da
progetti_tecnici_posizioni, 🗑 Togli), netto e totale calcolati come nel database, avvisi gialli che non bloccano
(validità, trasporto non indicato o senza importo, cambio/aliquota, a corpo senza importo, clausola aperta, sotto il
minimo d'ordine, totale del PDF che non torna, posizioni senza prezzo o quantità, unità diversa, numeri non validi,
posizioni doppie), «💾 Salva» e «📑 Salva come nuova revisione» (confirm), «📚 Certificati del fornitore» (aggiungi,
apri, togli). Guide info-com-62, info-tit-115. Prove: 241-...-PROVA.sql (62 controlli: P-01..P-03, 100 con 50+10 =
45,0000, netto diretto, conforme=false senza differenza rifiutata 23514 (insert, spazi, update) e 22023 dalla RPC,
codice vuoto, unità, sconto, valuta senza cambio, IVA senza aliquota; totali e prezzo offerto 999 → 145 → 77,87 (IVA
22%) → 140 (a corpo, trasporto, scarico) → 110 (titolare); seconda revisione: la prima 'sostituita' con chi e quando,
le sue righe restano e non si modificano, cancellano o aggiungono; stato e revisione non si cambiano; rappresentante,
capo tecnico, ingegnere, tecnico, segreteria e titolare "come" rappresentante leggono 0; RPC rifiutata anche al
titolare "come" capo tecnico e al commerciale su un preventivo non suo; senza prezzi prezzo offerto invariato;
certificati; registro; cascata togliendo il fornitore); ROLLBACK con schema identico (pg_dump) e riesecuzione OK;
matrice TUTTO OK; test/offerte-strutturate.spec.js (Acquisti a 390 px: prezzo unico di oggi come prima, dettaglio,
rifiuto senza differenza anche da console, revisione 2 e archivio in sola lettura; titolare con il certificato;
rappresentante, capo tecnico, ingegnere da console 0 righe e 42501; voci del preventivo invariate) con sql/241 e con
OFFERTE_SENZA_SQL=1 dopo il rollback (riquadro come prima, prezzo unico salvato, nessuna richiesta alle tabelle nuove,
solo il controllo _attive 404): TUTTO OK. Senza sql/241: tutto come prima.
F16.12 inserimento rapido dell'offerta del fornitore (js/152-offerte-fornitori-rapide.js, dopo js/150 e prima di
js/19; NESSUN SQL: usa le tabelle e la RPC salva_offerta_fornitore di sql/241, quindi compare solo DOPO sql/241;
nessuna tabella o colonna nuova, matrice invariata). renderFornitoriPreventivo avvolta dopo js/148: nella riga
«📋 Dettaglio per posizione» il bottone «📥 Inserisci offerta» (data-ofv, dopo il bottone di js/148) per Acquisti e
titolare; finestra m-offerta-fornitore creata da js, campi ofv-... (non ofr- come nel piano: ofr- è già delle righe di
js/148). Griglia: le posizioni P-xx della richiesta al fornitore (F16.9: schede spuntate in RQ_SEZIONI,
posizioniRichiestaFornitore di js/73; descrizione = titolo della scheda · ubicazione · misure, quantità, unità pz,
classe richiesta da dati.classe/rei/classe_resistenza della posizione o della scheda, es. rei_120 → «REI 120») o le righe
della revisione in vigore; senza posizioni una riga P-01. Per riga: prodotto, codice, quantità, unità, confezione,
listino + sconto o netto (calcolo di js/148), classe da menu («Come richiesto» = richiesta_classe, EI/REI/E/EW, «Non
serve» = 'non applicabile', «Altra…»), documento (PDF dell'offerta = documento_allegato_id, libreria =
documento_certificato_id, «Documento mancante» = documento vuoto + «Documento mancante.» IN TESTA alle note della riga,
perché il vincolo documento_tipo di sql/241 non ha quel valore) + tipo, conforme sì/no + differenza, spunte dei
componenti richiesti (campi sì/no per posizione del catalogo e dati della scheda: maniglione, chiudiporta,
elettromagnete, selettore, oblo, serratura = 'si'): uno non spuntato porta «Sì» a «No» con «Manca: ...»;
componenti_compresi = nomi spuntati separati da «; ». Bottoni: Stesso sconto a tutte (prompt), Conforme a tutte
(tranne i componenti mancanti), Incolla da Excel (codice, descrizione, quantità, listino, sconto; tabulazione o «;»,
intestazione saltata, prima colonna P-xx facoltativa, numeri con la virgola e i punti delle migliaia, «70%»; riempie
le posizioni vuote in ordine, le altre righe nuove; metodo 'incollata'), ⤵ stesso documento ad altre posizioni
(prompt), 📚 metti in libreria (fornitori_certificati con codice, prodotto, classe, PDF della riga); in un'altra
offerta dello STESSO FORNITORE lo stesso codice (maiuscole indifferenti, prima i certificati non scaduti) ripropone
il certificato. Testata: numero, data, validità (+ presunta), consegna, trasporto + importo, PDF dell'offerta
(scelto o caricato da qui con caricaPreventivoRicevutoFornitore di js/18b), totale scritto nel PDF; gli altri campi
della revisione in vigore (IVA, valuta, imballo, a corpo...) si ricopiano uguali. BLOCCHI (solo due): conforme No
senza differenza (come il database) e totale calcolato (merce, merce + spese o totale) diverso dal totale del PDF di
oltre 1 € senza il motivo (campo «Perché il totale è diverso dal PDF», salvato nelle note dell'offerta come riga
«Differenza col PDF: ...»). Avvisi gialli che non bloccano (D2 + regola di Erika): PDF, consegna, validità,
trasporto, totale del PDF, prezzo, quantità/unità, classe, documento. Dopo il salvataggio, con la spunta «segna
Risposta ricevuta» (solo se lo stato è da contattare o richiesta inviata), mancaPerRispostaRicevuta di js/18b e poi
stato 'risposta_ricevuta' (il trigger di sql/100 ricontrolla). O1: classe e conforme sono dati dell'offerta, non
decisioni. CSS .ofv-* in style.css: a meno di 700 px la griglia diventa schede. Guide info-com-64, info-tit-117.
Prova test/offerte-fornitori-rapide.spec.js (copia del database con sql/241: 10 posizioni dalla richiesta, 10 righe
incollate con sconto 70%, P-10 senza maniglione «No», ⤵ e 📚, totale +50 € bloccato, +0,60 € salvato (revisione 1
'incollata', prezzo offerto = totale, Risposta ricevuta, 6 s), +5 € con motivo salvato; altro preventivo dello stesso
fornitore: «cod-01» ripropone il certificato; 390 px a schede; titolare con sconto 50; rappresentante senza bottone;
voci invariate) e con OFFERTE_RAPIDE_SENZA_SQL=1 dopo il ROLLBACK di sql/241 (nessun bottone, nessuna richiesta alle
tabelle nuove): TUTTO OK il 10/12; test/offerte-strutturate.spec.js con e senza sql/241 ancora TUTTO OK.
Dopo sql/313 (F16.13 normalizzazione delle quantità e costo "arrivato in cantiere" delle offerte dei fornitori;
il piano riservava sql/242, numero cambiato da Erika il 10/12; DA ESEGUIRE: preparato e provato il 10/12 su una
copia del database locale con sql/241; in produzione DOPO sql/241, il backup (sql/BACKUP.md), l'ANTEPRIMA e
"CONFERMATO DA TOLI: sql/313"; il file riscrive salva_offerta_fornitore di sql/241 che contiene "delete": dall'EDITOR
SQL, non dal server MCP; poi il CONTROLLO in fondo (atteso colonne 2, regole 7, funzioni 5, anon false, invoker
true, salva_313 true, unita kg, attivo true, offerte_invariate = anteprima); richiede 07, 30, 62, 241; NON richiede
111, 245, 94-110, 300-312). Nessuna tabella nuova (matrice invariata: TUTTO OK sulla copia con 241 e 313), nessun
dato cambiato: solo calcolo. COLONNE NUOVE in preventivi_fornitori_offerta_righe: confezione_contenuto
numeric(14,4) > 0 (unità OFFERTE in una confezione: prezzo al kg e fusto da 206 kg -> 206) e quantita_minima
numeric(14,3) >= 0 (minimo della riga nell'unità offerta); significato FISSATO di fattore_conversione (sql/241):
unità RICHIESTE in 1 unità offerta (kg per litro 1,03; kg per fusto 206; pezzi per scatola 12), stessa unità = 1,
unità diverse senza fattore = "non_confrontabile". REGOLE NUOVE (gruppo offerte, NON in REGOLE_PREDEFINITE di js/01;
le cambia solo il titolare da Impostazioni > Regole; valori O5 di Toli): offerte_aumento_prudenziale_perc 3,
offerte_trasporto_stimato_euro 90, offerte_scarico_interno_euro 37,50, offerte_costo_fornitore_in_piu_euro 30
(per F17.4), offerte_validita_predefinita_gg 30, offerte_tolleranza_aumenti_perc 1 e offerte_tolleranza_aumenti_euro
20 (vale il minore, per F18.21/F23.2). FUNZIONI: unita_offerta_normalizzata(text) (calcolo puro: Kg/chili -> kg,
l/litri -> lt, nr/cad/pezzi -> pz, mq -> m2, m/metri -> ml, fusto/scatola/bobina/conf -> confezione; gemella JS
unitaOffertaNormalizzata); media_trasporto_fornitore(fornitore, escludi_offerta) -> numeric (SECURITY DEFINER, solo
titolare e commerciale, gli altri 42501: media in euro IVA esclusa delle ultime 5 spese di trasporto del fornitore,
dalle sue altre offerte in vigore con trasporto a parte/franco e dalle righe "trasporto/spedizione" dei suoi ordini
non annullati; nessuna = null); costo_arrivato_offerta(p_offerta_id uuid, p_righe uuid[] default null) -> jsonb
(SECURITY INVOKER: valgono le regole di sql/241, quindi titolare e commerciale AUTORE del preventivo; altri ruoli
42501 anche da console; p_righe = solo quelle righe, null = quotate non "in più"): per riga fabbisogno = richiesta /
fattore (6 decimali), quantità da comprare a confezioni intere (pz e corpo all'intero) e almeno il minimo,
eccedenza (anche in unità richiesta), merce = netto x quantità (2 decimali), quota spese in proporzione (SOLO da
leggere), costo unitario arrivato; per l'offerta merce, spese (trasporto a parte con importo, imballo, sponda,
scarico a parte con importo, altre), integrazione al minimo d'ordine, aumento fisso / % / clausola aperta = %
prudenziale (stimato), trasporto non indicato = media del fornitore o 90 (stimato), scarico a parte senza importo e
senza sponda = 37,50 (stimato), ogni importo in euro IVA esclusa (round(x / (1+aliquota) x cambio, 2)), totale e
totale_senza_stime, completa, confrontabile, validità (presunta: data offerta + 30 giorni), scaduta, avvisi;
costo_arrivato_offerte_attivo() -> true. salva_offerta_fornitore RISCRITTA (sql/313 nel corpo) con le due colonne,
cambiate solo se la riga le manda. Sito js/153-costo-arrivato-offerta.js (dopo js/148 e js/152): gemella
calcolaCostoArrivatoOfferta (stessi numeri al centesimo), riga "🚚 Arrivato in cantiere" nel riquadro del fornitore
(dal database), riquadro del costo sotto il totale in "📋 Dettaglio per posizione" e "📥 Inserisci offerta"
(aggiornato mentre si scrive), campi "Contenuto della confezione" e "Quantità minima della riga" e "Fattore di
conversione" (prima "Pezzi per confezione") in js/148; gruppo di Regole "🚚 Offerte dei fornitori" (GRUPPI_REGOLE);
costo_arrivato_offerta e media_trasporto_fornitore in RPC_SOLA_LETTURA_DB (js/01). CSS .ca-*. Guide info-com-65,
info-tit-118. Scelte da confermare con Toli: "cantiere senza mezzi di scarico" non esiste nella scheda del cantiere
(lo scarico nostro si stima quando l'offerta dice scarico a parte senza importo né sponda); quantità offerta diversa
segnalata solo se non la spiegano confezioni o minimi; fasce di quantità non ancora usate. Prove: 313-...-PROVA.sql
(30 controlli: 1.000 kg a fusti da 206 = 5 fusti 1.030 kg eccedenza 30, sconto 70% su 25,95 = 7,785, kg con prezzo al
litro, non confrontabile, minimo di riga, riga in più esclusa, 9,90 + 16 + 300 + 2,00, solo P-01, media del fornitore
60 con IVA scorporata, minimo 500 su 420 = 80, clausola 3% -> titolare 5% (Acquisti rifiutato), USD e IVA, predefinito
90, rappresentante e tecnico 42501, commerciale non autore rifiutato, righe di un'altra offerta 22023, salvataggio
senza le colonne nuove le conserva): PROVA sql/313 OK; ROLLBACK provato (poi PROVA sql/241 OK e di nuovo 313).
test/costo-arrivato-offerta.spec.js (copia con 241 e 313: riquadro dei fornitori, SQL = JS al centesimo su 3
offerte, finestra del dettaglio con contenuto cambiato e salvato, inserimento rapido, 390 px, titolare 3% -> 5%,
rappresentante 42501 da console, voci invariate) TUTTO OK; con COSTO_ARRIVATO_SENZA_SQL=1 dopo il ROLLBACK (sito come
prima, solo il controllo _attivo 404) TUTTO OK; offerte-strutturate e offerte-fornitori-rapide con 313 e senza 241
TUTTO OK. ROLLBACK: 313-...-ROLLBACK.sql (editor: si perdono i due campi delle righe e le 7 regole).
Dopo sql/314 (F16.6 richieste ai fornitori: tipo di prodotto e menu chiusi; il piano riservava sql/97, numero
cambiato da Erika il 10/12; DA ESEGUIRE: preparato e provato il 10/12 su una copia del database locale; in
produzione dopo il backup (sql/BACKUP.md), l'ANTEPRIMA e "CONFERMATO DA TOLI: sql/314"; il file NON ha drop né
delete (editor o server MCP), poi 314-...-REGISTRO-CANCELLAZIONI dall'editor; CONTROLLO in fondo (atteso colonne
15, rls true, policy 4, colori 6, confermati 0, trigger_registro 1, anon false, attivo true, richieste_compilate 0,
richieste = anteprima); richiede 07, 67, 71; NON richiede 241, 312, 313 né altri file da eseguire). VINCOLO DEL
03/12: niente obblighi nuovi, solo avvisi gialli; i menu hanno sempre "❓ Non noto" e "Altro (scrivi)"; le
richieste vecchie si aprono e si salvano come prima. TABELLA NUOVA dizionario_colori (id, nome 1-80 con indice
unico su lower(btrim(nome)), codice fino a 40, confermato, attivo, note fino a 500, creato_da/_nome/_il,
confermato_da/_nome/_il, aggiornato_il): RLS, policy dizionario_colori_lettura (titolare, commerciale),
_inserimento (titolare; commerciale solo confermato = false), _modifica (using titolare e commerciale perché
Acquisti riceva il messaggio chiaro del trigger, with check solo titolare), _cancellazione (titolare); trigger
trg_dizionario_colori (security definer: pulisce i testi; dal sito ruoli diversi da titolare e commerciale 42501;
commerciale che inserisce una voce confermata o cambia una voce 42501; chi scrive e chi conferma li mette il
database; editor libero); 10 righe nella matrice; registro delle azioni (insert/update nel file, delete nel
-REGISTRO-CANCELLAZIONI). Dati di partenza: 6 colori RAL (9010, 9016, 7035, 1015, 7016, 9005) TUTTI da confermare.
COLONNE NUOVE in preventivi_fornitori (null = come prima; le regole di chi legge e scrive sono quelle di oggi:
titolare e commerciale autore del preventivo): tipo_richiesta (indicativa | definitiva; null = decide il tipo
delle schede), tipo_prodotto (tagliafuoco_metallica, multiuso_metallica, legno, vetrata, portone, serranda,
esterno_container, fuori_catalogo; "multiuso in legno" non è nel menu (vincolo 23514 sul valore); scritto nel
testo dell'Altro dà solo un avviso giallo nel sito, decisione di Erika del 10/12), tipo_prodotto_testo (fino a 200, solo con fuori_catalogo), colore_id -> dizionario_colori (on delete set
null), colore_testo (Altro o 'non_noto'; con colore_id si toglie), lato_spinta (interno | esterno | non_noto |
testo), lato_cerniere (sinistra | destra viste dal lato in cui si spinge | non_noto | testo), misura_riferimento
(luce_netta | foro_muro | non_noto | testo), chiusura (cerniere_molla | chiudiporta_aereo | non_noto | testo), ante
(una | due | non_noto | testo), selettore_chiusura boolean, classe_chiesta e classe_inviata (ei_30…rei_180 come
js/151, non_noto o testo, fino a 60), note_interne (fino a 2000, MAI nel PDF; note resta "note al fornitore");
vincoli *_check sulle lunghezze; trigger trg_preventivi_fornitori_prodotto (spazi ai lati, vuoto = null).
fornitori.verso_convenzione (spingere | tirare, null = il PDF scrive le due forme). RPC
richieste_fornitori_prodotto_attive() -> true. Sito js/154-richiesta-fornitore-prodotto.js (dopo js/153):
riquadro apribile "🚪 Cosa chiediamo al fornitore" sotto le note nel riquadro di ogni fornitore (solo commerciale e
titolare), proposte dai rilievi per i campi vuoti (schede spuntate di js/73 e posizioni: classe, ante, verso,
colore, tipo di richiesta) che si salvano solo con "💾 Salva cosa chiediamo" o se l'utente scrive nel riquadro
("Salva dati fornitore" e il PDF salvano il riquadro solo se toccato), avvisi gialli (tipo di prodotto mancante,
colore non confermato / non noto / scritto a mano o altri "non noto" in una definitiva, porta EI a due ante senza
selettore, classe al fornitore diversa dalla classe del cliente, richiesta indicativa in risposta ricevuta o
scelta), toast giallo dopo "📄 Genera PDF richiesta" e "📤 Segna come inviata" (nessun blocco), "🎨 Dizionario
colori" (finestra m-dizionario-colori creata da js: titolare conferma, disattiva, aggiunge confermato; Acquisti
propone). js/18f: paragrafo "Prodotto richiesto" nel PDF (datiPdfRichiestaProdotto: tipo, classe inviata o
chiesta, ante, verso convertito per il fornitore, misure, chiusura, selettore, colore) e PREZZO INDICATIVO dalla
colonna tipo_richiesta se scritta (altrimenti dalle schede come prima). Guide info-com-66, info-tit-119. Prove:
314-...-PROVA.sql (richiesta salvata come prima, valore multiuso_legno 23514, Altro «multiuso effetto legno» accettato, Altro e non noto, pulizia, tecnico e
rappresentante senza effetto, dizionario: Acquisti propone, non conferma (42501), titolare conferma, tecnico e
rappresentante non leggono, cancellazione di una voce usata, convenzione del verso, registro, anon): PROVA sql/314
OK; test/richiesta-fornitore-prodotto.spec.js (copia del database: Acquisti a 390 px, proposte, avvisi, multiuso
in legno dal sito e da console, salvataggio, PDF, non noto con Segna come inviata, colore proposto, richiesta vecchia
invariata, console 42501; titolare a 1280 px conferma il colore e PDF indicativo; tecnico e rappresentante da
console) TUTTO OK con 314 e con 241 + 314; con RICHIESTA_PRODOTTO_SENZA_SQL=1 dopo il ROLLBACK TUTTO OK (schema
identico al database di partenza); richiesta-fornitore-sezioni, stati-fornitore, offerte-strutturate,
offerte-fornitori-rapide e smoke (9 ruoli) TUTTO OK con 241 + 314; matrice dei permessi TUTTO OK. ROLLBACK:
314-...-ROLLBACK.sql (editor: si perdono le colonne nuove con i loro valori e il dizionario).
Dopo sql/315 (F16.14 richiesta al fornitore con descrizione standard per posizione e modulo Excel di risposta; il
piano riservava sql/246, numero cambiato l'11/12; DA ESEGUIRE: preparato e provato l'11/12 su una copia del database
locale con 241, 313, 314; in produzione dopo il backup (sql/BACKUP.md), l'ANTEPRIMA e "CONFERMATO DA TOLI: sql/315";
il file NON ha drop né delete (editor o server MCP); CONTROLLO in fondo (atteso colonna 1, vincolo 1, testi_scritti
0, lavorazioni = anteprima, policy = quante erano, anon_scrive false); richiede 75 (eseguito); NON richiede 241,
312, 313, 314). COLONNA NUOVA lavorazioni.testo_standard_richiesta (text, null = descrizione di oggi; vincolo
lavorazioni_testo_standard_richiesta_check fino a 2000 caratteri): testo modello della descrizione di ogni
posizione P-xx nella richiesta al fornitore, con i segnaposto {codice_campo} della scheda e {ubicazione}
{quantita} {unita} {misure} {larghezza} {altezza} {classe} {componenti}. Regole di sql/75 invariate (lettura
utenti attivi; modifica titolare e ingegnere; il commerciale e gli altri: nessuna riga), nessuna policy, tabella,
RPC o riga della matrice nuova; la versione della lavorazione NON sale per questo testo (trigger di sql/75
invariato), registro della lavorazione e registro delle azioni sì. Il sito capisce che c'è dalla colonna nelle
righe del catalogo (select * di js/55). Sito js/155-modulo-risposta-fornitore.js (dopo js/154): (1) testo standard:
campo "📝 Testo standard per la richiesta al fornitore" nel catalogo (js/55, titolare) e finestra "📝 Testi per i
fornitori" (m-testi-fornitori, id tsr-) dal bottone vt-testi-fornitori-btn in Verifiche tecniche, solo
all'ingegnere (decisione del 13/11: l'ingegnere non ha il catalogo), segnaposto da toccare e anteprima; con il
testo la tabella delle posizioni del PDF (js/73 tabellaPosizioniRichiestaFornitore -> tabellaPosizioniStandardRichiesta)
ha Pos., Descrizione, Q.tà, Unità, Classe, Componenti richiesti (classe e componenti come js/152); senza testo o
senza sql/315 la tabella di prima. SENZA SQL (subito): (2) il PDF resta come prima con indirizzo dei lavori, referente e telefono (decisione di Erika dell'11/12; i
segnaposto del testo standard non li riportano); (3) accanto a "📄 Genera PDF
richiesta" i bottoni "📊 Scarica modulo di risposta (Excel)" (SheetJS di js/00, stili, sblocco, menu S/N e
riquadri bloccati scritti ritoccando l'XML del file: rifinisciModuloXlsx) e "✉️ Copia testo della mail" (con
"Rispondete compilando il modulo allegato; le offerte nel modulo hanno la precedenza"). Modulo: foglio Posizioni
(A-F nostre bloccate: posizione, descrizione, quantità, unità, classe, componenti; G-U del fornitore sbloccate:
quotata S/N, marca, codice produttore, descrizione, quantità, unità, confezione, listino, sconto testo, netto,
classe dichiarata, n. certificato/DoP, componenti compresi S/N, consegna settimane, note; foglio protetto senza
password), Voci in più (prime 5 colonne come "📋 Incolla da Excel" di js/152), Condizioni (validità, consegna,
trasporto, imballo, sponda, minimo d'ordine, pagamento, aumenti, totale; risposta in colonna B), _id nascosto
(id_richiesta = preventivi_fornitori.id, revisione = richiesta_versione o 1, riferimento RQ-n-Vn, posizioni,
codice_controllo = codiceControlloModulo: cyrb53 di "id|revisione|P-01,P-02..." in esadecimale "MR-...",
versione_modulo 1, generato_il). Righe intere del foglio Posizioni incollate in "📋 Incolla da Excel" si leggono
(analizzaIncollaExcel avvolta). Il modulo non scrive niente nel database. Guide info-com-67, info-ing-37,
info-tit-120. Prove: 315-...-PROVA.sql (ingegnere e titolare scrivono, oltre 2000 caratteri 23514, Acquisti,
tecnico e rappresentante nessuna riga, Acquisti legge, versione invariata, registro): PROVA sql/315 OK;
test/modulo-risposta-fornitore.spec.js (copia con 241, 313, 314, 315: ingegnere scrive il testo col segnaposto,
titolare lo vede e lo salva dal catalogo, Acquisti a 390 px bottoni nello schermo, PDF con 10 P-xx standard, Luogo
dei lavori: Roma (RM) e senza dati del cliente, modulo con 4 fogli letto con openpyxl (colonne bloccate, _id
nascosto, codice giusto), testo della mail, incolla della riga del modulo, lavorazione senza testo = PDF di prima,
titolare a 1280 px) TUTTO OK; con MODULO_RISPOSTA_SENZA_SQL=1 dopo il ROLLBACK TUTTO OK; richiesta-fornitore-sezioni,
richiesta-fornitore-prodotto, offerte-fornitori-rapide TUTTO OK con 241 + 313 + 314 + 315; matrice dei permessi
TUTTO OK. ROLLBACK: 315-...-ROLLBACK.sql (editor: si perdono i testi scritti).
Dopo sql/316 (F16.15 voci del preventivo strutturate: gruppi, componenti, posizione, componente del catalogo,
origine, quantità calcolata e motivo; tipo di contratto e versione del modello; il piano riservava sql/101, numero
cambiato da Erika; piano F16 del 03/12 con i vincoli di Erika: tutto facoltativo, "obbligatorio" = solo avviso; DA
ESEGUIRE: preparato e provato l'11/12 su una copia del database locale; in produzione dopo il backup (sql/BACKUP.md),
l'ANTEPRIMA e "CONFERMATO DA TOLI: sql/316"; il file NON ha drop né delete (anche dal server MCP), poi il CONTROLLO in
fondo (atteso colonne_voci 7, colonne_prev 2, vincoli 10, trigger 2, voci_strutturate 0, preventivi_con_tipo 0,
revisione true, interne_al_sito false, voci e totale uguali all'anteprima); richiede 07, 25, 67, 71, 76, 131
(facoltativo); NON richiede 94-124, 241, 300, 303-315; compatibile con sql/311 prima o dopo (provati i due ordini e i
due rollback). Nessuna tabella nuova: MATRICE INVARIATA (TUTTO OK sulla copia con 241, 311 e 316), registro delle
azioni già sulle due tabelle, nessun -REGISTRO-CANCELLAZIONI. COLONNE NUOVE di preventivi_voci (vuote per le voci di
oggi): gruppo (80 caratteri, una riga, spazi in più tolti; vincolo preventivi_voci_gruppo_check), padre_voce_id ->
preventivi_voci on delete set null (componente: stesso preventivo, un solo livello, mai sé stessa; vincolo
preventivi_voci_padre_check), posizione_id -> progetti_tecnici_posizioni on delete set null (del progetto del
preventivo), componente_id -> prodotti_catalogo on delete set null, origine (modello | fornitore |
manuale_senza_modello | fuori_modello | obbligatoria; null = voce di prima), quantita_calcolata numeric(14,3) >= 0
(proposta da rilievo, offerta, modello; i conti usano sempre quantita), quantita_motivo (misura_ricontrollata |
sfrido_posa | confezioni_minimo_ordine | richiesta_cliente | indicazione_tecnica | calcolo_da_correggere | altro);
indici parziali su padre, posizione, componente. COLONNE NUOVE di preventivi: tipo_contratto (a_corpo | a_misura,
null = non indicato) e modello_versione (40 caratteri, una riga). TRIGGER NUOVI: trg_preventivi_voci_struttura
(BEFORE INSERT OR UPDATE delle voci: pulisce gruppo e motivo; se cambia una colonna nuova solo Acquisti e titolare,
altri 42501; dopo l'esito solo il titolare; voce sopra e posizione 22023; lo scollegamento ON DELETE SET NULL è
libero; voci senza colonne nuove = nessun controllo, quindi sql/56 del rappresentante invariato) e
trg_preventivi_struttura (BEFORE INSERT OR UPDATE OF tipo_contratto, modello_versione: solo Acquisti e titolare, il
rappresentante 42501 anche da console; dopo l'esito solo il titolare). AGGANCIO SUL POSTO in nuova_revisione_preventivo
(sql/131): copia tipo_contratto e modello_versione e le voci con id nuovi (mappa jsonb vecchio -> nuovo), così la voce
sopra punta alla voce copiata (anche se il componente viene prima nell'ordine). NON CAMBIANO (provato: md5 delle
uscite per tutte le commesse e i preventivi della copia identiche con e senza il file): scheda_cantiere_commessa
(sql/34), voci_lavori_extra_commessa (sql/38), calcolo_fattura_finale_commessa (sql/39), offerte_ordinabili_commessa,
dati_pdf_preventivo_cliente, sconti_voci_importo; trg_preventivi_voci_blocco (sql/25) guarda le sue 8 colonne;
totale, margine (sql/92), sconti (258, 309, 310). SCELTA DICHIARATA: la quantità cambiata senza motivo SI SALVA (solo
avviso giallo, decisione del 03/12), il "Fatto quando" del piano diceva "non salva". Sito: js/156-voci-strutturate.js
(dopo js/155, prima di js/19; avvolge disegnaVociPreventivo, spostaVocePreventivo, usaQuotazioneFornitoreNelPreventivo;
agganci in js/18c: intestazione del gruppo, avviso della quantità, «🧩 Gruppo, posizione, componente», fotografia per
Annulla e "Modifiche non salvate"; in js/18e: caricamento, campi nel salvataggio, voce sopra scritta dopo
l'inserimento delle voci nuove, tipo di contratto). Solo Acquisti e titolare: riquadro in testa (Tipo di contratto,
elenco dei gruppi, avviso delle quantità senza motivo), intestazioni «📂 gruppo · N voci · totale» (✏️ Rinomina, + Voce
nel gruppo), componenti rientrati «↳ componente della voce N», ▲▼ solo dentro il gruppo, posizione con «📐 Usa la
quantità del rilievo» (che riempie anche quantita_calcolata), codice del componente del catalogo, origine (voci nuove
= manuale_senza_modello; voce del catalogo con sql/95 = componente_id dal prodotto). «Usa nel preventivo cliente» con
sql/241: se l'offerta in vigore ha righe quotate con posizione_id uguale a quello di voci principali del preventivo,
confirm «OK = costo su queste voci / Annulla = voce a corpo come sempre»; OK scrive costo_unitario = prezzo netto della
riga, preventivo_fornitore_id, origine 'fornitore', quantita_calcolata = quantità richiesta (e quantita se era 0),
prezzo al cliente solo se la voce non ne ha. PDF per il cliente INVARIATO. Senza sql/316: nessun riquadro, nessuna
richiesta alle colonne nuove (la presenza si vede da select *). CSS .pvv-gruppo-testa, .pvv-componente, .pvv-struttura.
Guide info-com-68, info-tit-121. Prove (11/12, copia del database locale): 316-...-PROVA.sql OK (gruppi puliti, 81
caratteri, voce sopra di un altro preventivo / sé stessa / due livelli / inesistente, posizione di un altro progetto,
prodotto inesistente, origine e motivo fuori elenco, quantità senza motivo salvata, tipo di contratto, rappresentante
0 righe e 42501, voce "come sql/56", dopo l'esito Acquisti e titolare "come" Acquisti 42501, eliminazione della voce
sopra, revisione con la voce sopra copiata, registro); ROLLBACK con pg_dump identico; test/voci-strutturate.spec.js
TUTTO OK con sql/316 (Acquisti a 390 px, 2 gruppi, componente, Annulla, ▲▼, voce nuova sotto voce nuova, quantità e
motivo, tipo di contratto, PDF identico, offerta per posizione OK/Annulla, dopo l'esito, titolare, rappresentante da
console) e con VOCI_SENZA_SQL=1 (editor e PDF identici al sito di prima); soluzioni-preventivo, offerte-strutturate,
margine-categorie, sconto-per-voce, revisioni-preventivo e smoke test TUTTO OK sulla copia con 241, 311 e 316.
ROLLBACK: 316-...-ROLLBACK.sql (editor: si perdono gruppi, componenti, posizione, origine, quantità calcolata e motivo,
tipo di contratto e versione; voci, quantità e prezzi restano).
Dopo sql/317 (F16.16 voci obbligatorie del preventivo, parte 1: tabella e avvisi; il piano riservava sql/102,
numero cambiato da Erika; piano F16 del 03/12 con i vincoli di Erika: "obbligatorio" e "blocco" = SOLO AVVISO,
nessun trigger su preventivi_voci, nessun passaggio nuovo per Acquisti; ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): preparato e provato l'11/12 su
una copia del database locale; in produzione dopo il backup (sql/BACKUP.md), l'ANTEPRIMA e "CONFERMATO DA TOLI:
sql/317"; il file non ha drop né cancellazioni di dati (solo «on delete cascade» e la policy «for delete», come
sql/314), poi 317-...-REGISTRO-CANCELLAZIONI dall'editor; CONTROLLO in fondo (atteso rls 2, policy 8, regole 4 + le
lavorazioni della documentazione presenti nel catalogo (in prova 11), escluse 0, trigger_registro 2, anon false,
attivo true, preventivi e voci = anteprima); richiede 07, 67, 71, 75 (eseguiti); NON richiede 94-124, 241, 300,
303-316. TABELLE NUOVE: voci_obbligatorie (componente trasporto | trasferta | documentazione | smaltimento |
oneri_sicurezza; lavorazione -> lavorazioni(codice) on update cascade, null = qualsiasi; tipo_lavoro installazione |
manutenzione | null; condizione sempre | con_materiale | con_posa | sostituzione; descrizione della voce proposta,
categoria_voce, riconosci = parole separate da virgola (pulite dal trigger: minuscole, nell'ordine, senza doppioni),
nota, attiva, ordine, chi e quando; lettura titolare, commerciale, segreteria, rappresentante; scrive solo il
titolare, gli altri 42501 dal trigger trg_voci_obbligatorie; dati di partenza 4 regole generali + documentazione
per porte_rei, compartimentazione, vernice_intumescente, coppelle (corretta posa), rilevazione_incendi,
impianti_spegnimento (DiCo DM 37/08), estintori (registro e cartellini)) e voci_obbligatorie_escluse (preventivo_id
-> preventivi on delete cascade, voce_obbligatoria_id -> voci_obbligatorie on delete cascade, motivo 5-500
caratteri, escluso_da/nome/il dal trigger, unica per preventivo e regola; lettura titolare, commerciale, segreteria
solo dei preventivi che vedono; scrive solo il titolare, gli altri 42501). RPC voci_obbligatorie_attive() -> true.
Registro delle azioni sulle due tabelle; matrice: 20 righe (TUTTO OK sulla copia). Sito: js/157-voci-obbligatorie.js
(dopo js/156): riquadro giallo «📌 Voci obbligatorie» nell'editor (Acquisti e titolare) con «➕ Aggiungi la voce» (a
corpo, quantità 1, prezzo 0, origine 'obbligatoria' con sql/316) e, per il titolare, «🚫 Non serve…» con il motivo e
«↩ Rimetti»; segno 📌 sulle voci che coprono una regola (parola all'inizio di una parola della descrizione, quantità
> 0, prezzo anche 0); Elimina dell'unica voce obbligatoria = un messaggio con l'avviso (OK elimina), quantità 0 =
avviso in basso; PDF e due invii (js/18e) = confirm «OK = vado avanti lo stesso» (manutenzione: diritto di uscita,
registro e cartellini restano all'avviso di js/147); Impostazioni (titolare) e Catalogo (segreteria, Acquisti in
sola lettura). La lavorazione si legge da progetti_tecnici_schede.famiglia (e tipo_intervento «sostituzione*»), dalla
tipologia del progetto e dal testo delle voci. Le voci tolte non passano alla revisione (preventivo nuovo). Senza
sql/317: una sola richiesta (404 di voci_obbligatorie_attive), editor, Elimina e PDF identici. Guide info-com-69,
info-tit-122, info-seg-61. Prove (11/12, copia del database locale fatta con pg_dump/pg_restore, senza 316 e 124):
317-...-PROVA.sql OK (letture per ruolo, scritture del titolare e dell'informatico, 42501 ad Acquisti, segreteria e
rappresentante, lavorazione inesistente, motivo corto, doppione, voci del preventivo libere come prima, registro);
ROLLBACK con pg_dump -s identico; matrice TUTTO OK (con una riga in voci_obbligatorie_escluse: a tabella VUOTA, come subito dopo l'esecuzione, la matrice dà 6 righe DIVERSO perché le policy fanno exists sul preventivo; non è un errore); test/voci-obbligatorie.spec.js TUTTO OK con sql/317 e con
VOCI_OBBL_SENZA_SQL=1 (editor, Elimina e PDF identici al sito di prima); smoke test TUTTO OK con sql/317.
ROLLBACK: 317-voci-obbligatorie-ROLLBACK.sql (editor: si perdono regole e voci tolte; preventivi e voci restano).
Dopo sql/318 (F16.19 noli: domanda «Nolo necessario?» e regole base; il piano riservava sql/105, numero cambiato
da Erika; piano F16 del 03/12: «obbligatorio/blocco» = SOLO AVVISO, nessun trigger su preventivi_voci, nessun
passaggio nuovo per Acquisti; ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): preparato e provato l'11/12 su una copia del database locale; in
produzione dopo il backup (sql/BACKUP.md), l'ANTEPRIMA e "CONFERMATO DA TOLI: sql/318"; il file non ha drop né
cancellazioni di dati (solo «on delete cascade» e le policy «for delete»), poi 318-...-REGISTRO-CANCELLAZIONI
dall'editor; CONTROLLO in fondo (atteso rls 2, policy 8, regole 6, risposte 0, trigger_registro 2, anon false, attivo
true, preventivi e voci = anteprima); richiede 07, 67, 71, 75 (eseguiti); NON richiede 104 (giorni uomo: senza, la
durata proposta è 1 giorno + consegna e ritiro), 316, 317. TABELLE NUOVE: regole_noli (componente trabattello | ple |
ponteggio | sollevatore | altro; campo = codice del dato della scheda di rilievo o della posizione (altezza,
altezza_lavoro, peso o altro codice, minuscole e _); lavorazione -> lavorazioni(codice), null = qualsiasi; soglia da
(compreso) / sotto (escluso) OPPURE uguale = valore del menu; descrizione_voce, riconosci (parole come sql/317),
costo_giorno, costo_trasporto (consegna e ritiro a corpo), giorni_consegna_ritiro 0-10, nota, attiva, ordine, chi e
quando; lettura titolare e commerciale, scrive solo il titolare (gli altri 42501 dal trigger trg_regole_noli); 6
regole base a costi 0: altezza da 2,5 a sotto 5 m → trabattello, da 5 m → PLE, altezza_lavoro = trabattello / ple /
ponteggio, peso da 150 kg → sollevatore) e preventivi_noli_risposte (preventivo_id -> preventivi on delete cascade,
gruppo_chiave = id della scheda di rilievo, gruppo_nome, componente, risposta confermato | escluso, motivo
attrezzatura_nostra | attrezzatura_cliente | non_serve_altezza | altro (obbligatorio se escluso, con «altro» nota di
almeno 3 caratteri), risposto_da/nome/il dal trigger, unica per preventivo, gruppo e componente; lettura e scrittura
titolare e commerciale solo sui preventivi che vedono, gli altri 42501). RPC noli_regole_attive() -> true. Registro
delle azioni sulle due tabelle; matrice: 20 righe (TUTTO OK sulla copia con una risposta; a tabella VUOTA 12 righe
DIVERSO per l'exists sul preventivo, come sql/317: non è un errore). Sito: js/158-noli-regole.js (dopo js/157):
«gruppo» = ogni scheda di rilievo del progetto del preventivo con le sue posizioni (non tolte); altezza in metri
(posizioni in cm ÷ 100; nella scheda «8 m», «210 cm» o numero: oltre 20 = cm); riquadro giallo «🏗️ Noli» nell'editor
(Acquisti e titolare) con «Nolo necessario?» per scheda e mezzo: «✅ Sì, aggiungi il nolo» (voce categoria nolo:
giorni = giorni squadra di preventivi_giorni_uomo arrotondati in su + giorni di consegna e ritiro, costo al giorno della
regola, prezzo 0; più la voce «… - consegna e ritiro» a corpo se ha un costo; risposta confermato) o «🚫 No…» (motivo
dalla lista), «↩ Cambia risposta»; la domanda sparisce se c'è già una voce che si riconosce dalle parole (quantità >
0; parole fino a 3 lettere solo intere). PDF e due invii: le domande senza risposta entrano nell'avviso di js/157
(avvisoVociObbligatoriePrimaInvio avvolta: UN solo messaggio «OK = vado avanti lo stesso»); senza voci obbligatorie
mancanti (o senza sql/317) un solo avviso dei noli. Impostazioni (titolare): «🏗️ Regole dei noli» (nuova, modifica, non
attiva). Preventivo senza progetto o senza dati: nessuna domanda. Senza sql/318: una sola richiesta (404 di
noli_regole_attive), editor e PDF identici. Guide info-com-70, info-tit-123. Prove (11/12, copia del database locale
con pg_dump/pg_restore, senza 104 e 316): 318-...-PROVA.sql OK (letture per ruolo, scritture del titolare e
dell'informatico, 42501 ad Acquisti, segreteria e tecnico sulle regole e a tecnico, rappresentante e segreteria sulle
risposte, vincoli di soglia, motivo e nota, doppione, voci libere, registro, anche con -REGISTRO-CANCELLAZIONI);
ROLLBACK con pg_dump -s identico; matrice TUTTO OK; test/noli-regole.spec.js TUTTO OK con sql/318, con sql/317+318
(un solo messaggio con voci obbligatorie e noli) e con NOLI_SENZA_SQL=1 (editor, PDF identici al sito di prima).
ROLLBACK: 318-noli-domanda-regole-base-ROLLBACK.sql (editor: si perdono regole e risposte; preventivi e voci,
anche quelle di nolo già aggiunte, restano).
Dopo sql/319 (F16.20 modelli di preventivo in tabella e valutatore sicuro delle formule; il piano riservava
sql/106 e js/58, numeri cambiati da Erika, piano F16 del 03/12; ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): preparato e provato l'11/12 su una
copia del database locale; in produzione dopo il backup (sql/BACKUP.md), l'ANTEPRIMA e "CONFERMATO DA TOLI:
sql/319"; il file non ha drop né cancellazioni di dati (solo la policy «for delete»), poi
319-...-REGISTRO-CANCELLAZIONI dall'editor; CONTROLLO in fondo (atteso rls true, policy 4, modelli 0,
trigger_registro 1, anon false, attivo true, formula_ok true, campo_sbagliato e istruzione con il motivo,
lavorazioni e campi = anteprima); richiede 07, 67, 71, 75 (eseguiti); NON richiede 316, 317, 318. Nulla cambia per
Acquisti e gli altri ruoli: nessun trigger su preventivi e voci, la generazione delle voci dai modelli è F16.21.
TABELLA NUOVA modelli_preventivo: lavorazione_id -> lavorazioni(id) e versione (data dal database: max + 1 per
lavorazione, unica) fisse; stato bozza | attivo | ritirato (nasce in bozza; attivare e ritirare SOLO il titolare,
42501 all'ingegnere; un solo attivo per lavorazione, indice unico parziale: attivandone uno quello di prima passa
a ritirato; mai di nuovo in bozza; un modello senza righe non si attiva; attivo o ritirato: righe e nome fissi,
22023, la nota si cambia); nome, nota; righe jsonb (al massimo 300) di oggetti con SOLO impianto, componente
(obbligatorio), sottocomponente (200 caratteri), componente_id (prodotti_catalogo.id, deve esistere), formula
(obbligatoria), condizione (facoltativa), arrotondamento nessuno | su | giu | vicino, obbligatoria (boolean);
pulite e riscritte dal trigger (modello_preventivo_righe_pulite); chi e quando (creato, aggiornato, attivato),
ritirato_il. Lettura, inserimento e modifica titolare (informatico) e ingegnere; cancellazione solo delle bozze;
gli altri ruoli nessuna riga e 42501 dal trigger trg_modelli_preventivo. CONTROLLO DELLE FORMULE al salvataggio:
formula_modello_errore(testo, campi) (execute solo dal trigger): testi tra virgolette liberi, poi solo i caratteri
lettere, cifre, _ spazio . , ( ) + - * / < > =; un nome seguito da «(» solo arrotonda, min, max, se (e, o, non);
ogni altro nome = codice di un campo ATTIVO della lavorazione di tipo numero, menu, si_no, testo
(lavorazioni_campi) o e, o, non, vero, falso; errore 22023 «Riga N (componente), formula: il campo «x» non c'è
nella lavorazione» / «istruzione non ammessa «eval(»». RPC modelli_preventivo_attivi() -> true. Registro delle
azioni; matrice: 10 righe (cancellazione «no» a titolare e ingegnere perché a tabella vuota la policy delle bozze
non vale: con bozze presenti risulterebbe si). Sito: js/159-modelli-preventivo.js (dopo js/158): VALUTATORE in
JavaScript puro (tokenizzatore + parser a discesa ricorsiva con precedenza o → e → non → confronto → + - → * / →
segno; elenco chiuso; niente eval/new Function; profondità massima 40; chiavi degli elenchi solo proprie, niente
constructor/__proto__): analizzaFormulaModello, calcolaFormulaModello (se calcola solo il ramo scelto; dato
mancante, divisione per zero, testo al posto di un numero = errore), calcolaRigaModello (condizione, formula,
arrotondamento, quantità negativa = errore), controllaRigheModello, campiFormulaLavorazione: per F16.21. Pagina:
«🧮 Modelli di preventivo» in Verifiche tecniche (ingegnere e titolare) e riquadro si-modelli-prev-card in
Impostazioni (titolare): elenco per lavorazione (✏️ Apri, 📄 Nuova versione, ✅ Attiva e ⏹ Ritira solo al titolare,
🗑️ Elimina la bozza), modello con le righe (errore sotto la riga mentre si scrive, bozza non salvata con un
errore), «🧪 Prova su una posizione» (dati scritti a mano → quantità di ogni riga, senza salvare). Senza sql/319:
una sola richiesta (404 di modelli_preventivo_attivi) per titolare e ingegnere, nessun bottone né riquadro. Guide
info-tit-124, info-ing-38. Prove (11/12, copia del database locale con pg_dump/pg_restore, senza 316-318):
319-...-PROVA.sql OK (ruoli non ammessi 42501 e 0 righe, bozza dell'ingegnere con testi puliti, campo inesistente,
eval, «;», condizione, funzione senza parentesi, formula vuota, dato in più, arrotondamento, prodotto inesistente,
virgolette, campo non attivo: tutti 22023; attivare 42501 all'ingegnere, titolare e informatico attivano, un solo
attivo, ritirato fisso, senza righe non si attiva, cancellazione solo bozze, registro anche con
-REGISTRO-CANCELLAZIONI); ROLLBACK con pg_dump -s identico; matrice TUTTO OK; test/modelli-preventivo.spec.js TUTTO
OK con sql/319 (ingegnere: formule sbagliate rifiutate, prova quantita 3, larghezza 130, maniglione Sì → 3 e 6;
titolare attiva e nuova versione; Acquisti, tecnico, rappresentante 0 righe e 42501) e con MODELLI_SENZA_SQL=1
(Verifiche tecniche e Impostazioni identiche al sito di prima); smoke test titolare e ingegnere TUTTO OK con sql/319.
ROLLBACK: 319-modelli-preventivo-valutatore-formule-ROLLBACK.sql (editor: si perdono i modelli; nient'altro cambia).
Dopo sql/320 (F16.21 modelli porte ed estintori e generazione delle voci del preventivo dai modelli; il piano
riservava js/58-59 e nessun SQL, numeri dati da Erika, piano F16 del 03/12; ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): preparato e provato l'11/12
su una copia del database locale con 311, 316 e 319; in produzione DOPO sql/316 e sql/319 (il file si ferma da solo se
mancano), dopo il backup (sql/BACKUP.md), l'ANTEPRIMA e "CONFERMATO DA TOLI: sql/320"; il file NON ha drop né
cancellazioni (anche dal server MCP); CONTROLLO in fondo (atteso policy 5, attiva true, anon false, bozze_partenza 2,
attivi = anteprima, preventivi e voci = anteprima)). Nessuna tabella nuova. POLICY NUOVA
modelli_preventivo_lettura_acquisti (select, commerciale, SOLO stato = 'attivo'; decisione di default, domanda aperta a
Toli, reversibile): Acquisti nessuna scrittura (inserimento 42501 dal trigger di sql/319, modifica e cancellazione 0
righe); titolare, informatico e ingegnere come sql/319; "Entra come" Acquisti = solo gli attivi. RPC
modelli_preventivo_generazione_attiva() -> true (authenticated, anon no). DATI: 2 modelli di partenza in BOZZA (nota
«Modello di partenza (sql/320)…», creato da «Editor SQL», li controlla e li attiva il titolare): porte_rei «Porte
tagliafuoco: nuova e sostituzione» (7 righe: porta tagliafuoco quantita; sotto la porta maniglione antipanico se
maniglione = "si", quantita × 2 per battente_doppio; selettore di chiusura delle ante solo se tipologia =
"battente_doppio"; elettromagnete se dispositivo_sgancio = "si"; posa in opera; smontaggio se tipo_intervento =
"sostituzione"; smaltimento se sostituzione e smaltimento = "si") ed estintori «Estintori: fornitura» (4 righe:
estintore portatile numero_installare con tipo_intervento fornitura o sostituzione, cartello se cartellonistica = "si",
estintore carrellato se carrellati = "si", ritiro e smaltimento degli esistenti con sostituzione e smaltimento); codici
di lavorazioni_campi verificati (sql/75-80), nessun prodotto del catalogo collegato; un modello con un codice mancante
non si crea (solo avviso). «Presidi manutenzione» NON c'è: manutenzione_porte_rei non ha campi (domanda per Toli).
Matrice: righe di modelli_preventivo aggiornate (titolare, informatico, ingegnere cancellazione si perché ci sono
bozze; commerciale no subito dopo il file, si con un modello attivo, nota); TUTTO OK sulla copia. Nessun trigger nuovo
su preventivi e voci: le voci generate usano le colonne di sql/316 con le sue regole. Sito: js/160-genera-voci-
modello.js (dopo js/159): bottone «🧮 Genera voci dal modello» nel riquadro in testa di js/156 (Acquisti e titolare,
solo se il progetto del preventivo ha una scheda di rilievo la cui famiglia ha un modello attivo; facoltativo, mai
automatico) → finestra m-genera-voci-modello: per ogni posizione P-xx (o la scheda intera senza posizioni) un gruppo
«P-01 ubicazione» con le righe del modello calcolate da calcolaRigaModello (js/159) sui dati della scheda + della
posizione (quantità della posizione); righe ➕ nuova (spuntata), ✏️ quantità calcolata cambiata (spuntata: quantità
e calcolata; con una correzione manuale solo la calcolata, la quantità e il motivo restano, avviso «la riga del
modello è cambiata»), = uguale, ✍️ già coperta da una voce scritta a mano (mai toccata), ➖ non più nel modello o
posizione tolta (NON spuntata), ⚠️ non calcolata (manca un dato); per gruppo «📦 Offerta a corpo comprensiva dei
componenti» (solo se il gruppo ha componenti del modello: i componenti con origine 'modello' a costo 0, e a prezzo 0
se ne avevano uno, con «(compreso nel prezzo a corpo)» nella descrizione; le voci a mano restano identiche); quantità
ricalcolata a 0 di una voce generata = ➖ non spuntata. «✅ Applica» cambia solo
l'editor (Annulla funziona), poi 💾 Salva: voci con origine 'modello', quantita_calcolata, gruppo, posizione_id,
componente_id, voce sopra (sottocomponente sotto il componente), categoria dal testo (posa → manodopera, smaltimento →
servizio), costo dal catalogo (costoProdottoFasce) se la riga ha il prodotto, prezzo 0 da scrivere (o «📈 Applica
prezzi a scaglioni»); preventivi.modello_versione = «porte_rei v1 · estintori v1» (codici e versioni dei modelli usati;
oltre 40 caratteri «#id vN»). Il costo non si tocca mai rigenerando. Una nuova versione attivata NON cambia i
preventivi fatti; rigenerando la finestra avvisa «fatto con …, oggi …». Soluzioni alternative (sql/311): lavora
sulla soluzione aperta. Riconoscimento delle voci: stessa posizione (o gruppo della scheda) e stesso prodotto o stessa
descrizione; voce generata con la descrizione cambiata a mano: abbinata («stessa riga, descrizione cambiata», la
descrizione resta) se nel gruppo è l'unica non riconosciuta con una sola riga nuova dello stesso livello, altrimenti le
righe nuove di quel livello partono NON spuntate con «forse è già nel preventivo come “…”». modello_versione si scrive
al salvataggio solo se le voci applicate ci sono ancora (dopo Annulla resta quella di prima). Senza sql/316 nessuna richiesta; senza sql/320 una (404 di modelli_preventivo_generazione_attiva).
Guide info-com-71, info-tit-125 (e info-tit-124 aggiornata). Prove (11/12, copia del database locale con
pg_dump/pg_restore, 311 + 316 + 319 + 320): 320-...-PROVA.sql OK (bozze di partenza, selettore solo a due ante,
Acquisti 0 modelli con sole bozze e solo l'attivo dopo l'attivazione, inserimento 42501, modifica e cancellazione 0
righe, titolare e ingegnere tutti, tecnico, segreteria, rappresentante 0, «Entra come» Acquisti solo l'attivo,
versione 2 attivata: versione 1 ritirata, voci e modello_versione dei preventivi identici, nessun trigger su
preventivi e voci); ROLLBACK con pg_dump -s: tolte solo policy e funzione; matrice TUTTO OK;
test/genera-voci-modello.spec.js TUTTO OK con sql/320 (Acquisti: 3 posizioni porte in due schede, P-01 e P-03 nella
scheda a un'anta, P-02 nella scheda a due ante (la tipologia è della scheda) → 3 gruppi con il selettore solo su P-02 +
estintori, 12 voci; voce rinominata senza doppione; quantità 0 = togli non spuntato; Applica + Annulla = nessuna
versione scritta; costo della porta corretto a mano 450 € e quantità del maniglione 5
con motivo RESTANO dopo il cambio delle quantità delle posizioni; «Nessuna differenza»; console di Acquisti; titolare
attiva la versione 2: preventivo identico, avviso rigenerando; soluzione 2 a 390 px e offerta comprensiva) e con
GENERA_SENZA_SQL=1 (dopo il ROLLBACK di 320, e anche di 319 e 316: editor identico al sito di prima per Acquisti e
titolare); modelli-preventivo.spec.js aggiornato (bozze di partenza nell'elenco, Acquisti legge gli attivi) TUTTO OK;
smoke test 9 ruoli TUTTO OK con 320. soluzioni-preventivo.spec.js: «1a» fallisce anche con il sito di prima (git HEAD)
sulla copia con 316, non dipende da questo lavoro. ROLLBACK: 320-genera-voci-dai-modelli-ROLLBACK.sql (editor: drop
della policy e dell'RPC, delete dei soli modelli di partenza ancora in bozza; voci già generate e modello_versione
restano).
Dopo sql/321 (F16.22 regola di transizione: lavorazione senza modello; il piano riservava sql/107 e js/58, numeri
cambiati, piano F16 del 03/12 con i vincoli di Erika: «obbligatorio» = SOLO AVVISO, nessun campo o passaggio nuovo per
Acquisti; ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): preparato e provato l'11/12 su una copia del database locale con 316-320; in produzione DOPO
sql/319 (il file si ferma da solo se manca), dopo il backup (sql/BACKUP.md), l'ANTEPRIMA e "CONFERMATO DA TOLI:
sql/321"; il file NON ha drop né cancellazioni (anche dal server MCP); CONTROLLO in fondo (atteso colonne 2, vincolo 1,
trigger 1, scritti 0, rpc true, attiva true, anon false, policy 3, lavorazioni e modelli attivi = anteprima)); richiede
07, 71, 75 (eseguiti) e 319; NON richiede 316, 317, 318, 320. Nessuna tabella nuova, nessuna policy nuova: MATRICE
INVARIATA; registro della lavorazione (trg_lavorazioni_dopo) e registro delle azioni già sulla tabella, nessun
-REGISTRO-CANCELLAZIONI. COLONNE NUOVE di lavorazioni (vuote): responsabile_modello (ingegnere | titolare, vincolo
lavorazioni_responsabile_modello_check) e modello_entro date (entro quando il modello di preventivo deve essere attivo);
le scrive SOLO il titolare (e l'informatico): trigger trg_lavorazioni_scadenza_modello (BEFORE INSERT OR UPDATE, 42501
all'ingegnere e agli altri ruoli dal sito se cambiano; editor SQL libero, come sql/75); la versione della lavorazione
NON sale. RPC lavorazioni_senza_modello() (security definer; titolare, commerciale, ingegnere, gli altri 42501):
lavorazioni attive, esclusa «comune», senza modello attivo e con almeno un campo da formula (numero, menu, si/no,
testo) o con responsabile o data; restituisce lavorazione_id, codice, nome, responsabile_modello, modello_entro
(serve perché Acquisti legge solo i modelli attivi). RPC lavorazioni_senza_modello_attiva() -> true (authenticated,
anon no). Sito: js/161-lavorazione-senza-modello.js (dopo js/160): bollino giallo «🏷️ Senza modello» nell'editor
delle voci (Acquisti e titolare) con le lavorazioni del preventivo (famiglie delle schede del progetto, tipologia del
progetto) senza modello attivo, chi lo prepara, entro quando, «in ritardo»; PDF e due invii: NESSUN messaggio nuovo,
gli avvisi che ci sono (voci obbligatorie e noli di js/157-158, giorni squadra di js/137) cominciano con «🏷️
Preventivo senza modello (…)…» (avvolte avvisoVociObbligatoriePrimaInvio e avvisoGiorniSquadraPrimaInvio); Modelli
di preventivo (js/159, titolare e ingegnere): riquadro «⏳ Lavorazioni senza modello attivo» (titolare: «Chi prepara il
modello», «Modello attivo entro», 💾 Salva; ingegnere sola lettura; listaCorta 5); «Cosa tocca a me» e pagina
Decisioni: fonte modelli-in-ritardo (titolare, rossa: data passata e modello non attivo) e modelli-da-preparare
(ingegnere o titolare responsabile con la data; rossa se passata). La riga nel report del venerdì: con F24.2 (il report
non c'è). La regola del piano «voci a mano solo dentro i gruppi delle posizioni» è un consiglio nel bollino, non un
controllo (vincoli di Erika). Senza sql/321: una sola richiesta (404 di lavorazioni_senza_modello_attiva) per
titolare, Acquisti e ingegnere; editor, avvisi, modelli e «Cosa tocca a me» identici. Guide info-com-72, info-tit-126,
info-ing-39. ROLLBACK: 321-regola-transizione-lavorazione-senza-modello-ROLLBACK.sql (editor: drop delle RPC, del
trigger e delle due colonne; si perdono responsabile e data).
Dopo sql/322 (F16.23 voce fuori modello; il piano riservava sql/108 e i file js/18 e js/46, numeri cambiati, piano
F16 del 03/12 con i vincoli di Erika: «approvazione» e «blocco dell'invio» = SOLO AVVISO, motivo FACOLTATIVO,
nessun passaggio nuovo per Acquisti; ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): preparato e provato l'11/12 su una copia del database locale con
311 e 316-321; in produzione DOPO sql/316 (il file si ferma da solo se manca), dopo il backup (sql/BACKUP.md),
l'ANTEPRIMA e "CONFERMATO DA TOLI: sql/322"; il file NON ha drop né cancellazioni (anche dal server MCP); CONTROLLO in
fondo (atteso colonne 4, vincolo 1, trigger 1, viste 0, rpc 3, anon false, interna_al_sito false, policy 4,
fuori_modello, voci e totale = anteprima)); richiede 07, 67, 71 (eseguiti) e 316; NON richiede 317-321. Nessuna
tabella nuova, nessuna policy nuova: MATRICE INVARIATA (sulla copia preventivi_voci TUTTO OK; restano solo le 18
caselle note di voci_obbligatorie_escluse e preventivi_noli_risposte a tabella vuota, vedi sql/317-318); registro
delle azioni già sulla tabella (registra la vista), nessun -REGISTRO-CANCELLAZIONI. COLONNE NUOVE di preventivi_voci
(vuote): fuori_modello_motivo (300 caratteri, una riga, spazi in più tolti; vincolo
preventivi_voci_fuori_modello_motivo_check; Acquisti e titolare, dopo l'esito solo il titolare, gli altri 42501),
approvata_da, approvata_da_nome, approvata_il (la «vista»: la mettono e la tolgono SOLO ingegnere e titolare,
informatico compreso; chi e quando li riscrive il trigger, valori falsi dal titolare riscritti; Acquisti e gli altri
42501 se le cambiano; si vista solo una voce con origine 'fuori_modello', 22023). TRIGGER trg_preventivi_voci_fuori_modello
(BEFORE INSERT OR UPDATE; editor SQL libero; voce nuova con una vista: la tiene solo la copia della revisione,
nuova_revisione_preventivo di sql/131 con toli.revisione_preventivo = 'rpc', per gli altri nasce senza vista come lo
sconto di sql/258; descrizione, quantità o prezzo al cliente cambiati da chi non vista = vista tolta (sconto e costo no); voci senza colonne nuove =
nessun controllo). Nessun trigger sull'invio del preventivo. RPC voci_fuori_modello() (security definer; titolare e
ingegnere, gli altri 42501): voci fuori modello dei preventivi non sostituiti, non rifiutati né scaduti, da vedere e
viste negli ultimi 30 giorni (al massimo 300), con numero, revisione, stato, cliente, preparato_da, gruppo,
descrizione, quantità, prezzo e costo (SOLO al titolare, all'ingegnere null), motivo, vista, uguali (in quanti
preventivi c'è la stessa descrizione, minuscole e spazi a parte, fuori modello e non vista).
voce_fuori_modello_vista(voce, vista default true) (titolare e ingegnere, gli altri 42501; voce inesistente P0002).
voci_fuori_modello_attiva() -> true (authenticated, anon no). Sito: js/162-voce-fuori-modello.js (dopo js/161):
editor (Acquisti e titolare) nei preventivi con voci origine 'modello': voce nuova (non nolo, non obbligatoria)
proposta 'fuori_modello' una volta sola (si cambia da «🧩 Gruppo, posizione, componente»), riga gialla «🧩 Voce
fuori modello» con «Perché? (facoltativo)» (salvato con la voce; "Annulla" e "Modifiche non salvate" lo
comprendono), «✅ Voce fuori modello vista da …» (le copie non salvate, soluzione duplicata o «Annulla», nascono senza vista), per il titolare «✅ Vista, va bene» / «↩ Togli la vista»; in testa
«🧩 N voci fuori modello da vedere». PDF e due invii: righe nell'avviso di js/157-158 (avvolta
avvisoVociObbligatoriePrimaInvio: UN solo messaggio «OK = vado avanti»), da sole se quell'avviso non compare; nessun
messaggio se sono tutte viste. «Cosa tocca a me» e pagina Decisioni (fonti di js/46): voci-fuori-modello
(ingegnere e titolare) e modelli-da-aggiornare (titolare: stessa voce non vista in 2 o più preventivi); finestra
m-voci-fuori-modello (✅ Vista, va bene, ↩ Togli la vista, 📄 Apri il preventivo al titolare, 🧮 Modelli di
preventivo). Senza sql/322: al più una richiesta (404 di voci_fuori_modello_attiva, come js/157-161): titolare e
ingegnere per «Cosa tocca a me»; Acquisti solo se apre un preventivo vuoto e poi ha voci del modello (Genera →
Applica) o se invia senza aver aperto l'editor (con voci già lette la colonna si vede da loro, select *); editor, voci nuove (manuale_senza_modello), avvisi e «Cosa
tocca a me» identici. Guide info-com-73, info-tit-127, info-ing-40. Prove (11/12, copia del database locale con
pg_dump/pg_restore, 311 + 316-322): 322-...-PROVA.sql OK (motivo pulito e 301 caratteri, ruoli che non vedono le voci
0 righe, Acquisti da console 42501 su vista, RPC ed elenco, tecnico, segreteria, rappresentante, capo tecnico 42501,
elenco del titolare con prezzi e dell'ingegnere senza, uguali 2 con maiuscole e spazi diversi, preventivo rifiutato
escluso, vista dell'ingegnere con nome e ora, registro, voce non fuori modello 22023, inesistente P0002, revisione
con motivo e vista copiati, prezzo cambiato da Acquisti = vista tolta, titolare con valori falsi riscritti,
informatico, voce nuova con vista inventata senza vista, dopo l'esito motivo solo titolare e vista possibile, voci di
prima libere); ROLLBACK con pg_dump -s identico; test/voce-fuori-modello.spec.js TUTTO OK con sql/322 (Acquisti a
390 px, un solo messaggio con le voci obbligatorie e da solo, OK = avanti, console 42501; titolare Cosa tocca a me,
Decisioni, finestra con prezzi e ripetute; ingegnere senza prezzi e vista; titolare dall'editor; vista tolta dal
cambio di prezzo; tecnico 42501) e con FUORI_MODELLO_SENZA_SQL=1 (Acquisti, titolare, ingegnere identici al sito di
prima); genera-voci-modello, lavorazione-senza-modello, voci-obbligatorie, noli-regole e smoke test 9 ruoli TUTTO OK
con sql/322 (smoke titolare, ingegnere, rappresentante + Acquisti anche senza). ROLLBACK:
322-voce-fuori-modello-ROLLBACK.sql (editor: drop delle RPC, del trigger e delle quattro colonne; si perdono motivi e
viste; voci, origini e prezzi restano).
Dopo sql/323 (F16.24 editor dei modelli: anche Acquisti scrive le bozze; il piano riservava js/58-59 e nessun SQL,
numeri dati da Erika, piano F16 del 03/12; ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): preparato e provato il 14/12 su una copia del database locale con
311 e 316-322; in produzione DOPO sql/319 (il file si ferma da solo se manca; con o senza 320-322), dopo il backup
(sql/BACKUP.md), l'ANTEPRIMA e "CONFERMATO DA TOLI: sql/323"; il file NON ha drop né cancellazioni (anche dal server
MCP); CONTROLLO in fondo (atteso policy = anteprima + 4, policy_acquisti 4, attiva true, anon false, trigger_ok true,
modelli = anteprima)); richiede 07, 71 (eseguiti) e 319. Nessuna tabella nuova. FUNZIONE trg_modelli_preventivo
riscritta identica a sql/319 tranne l'elenco dei ruoli che scrivono (titolare, ingegnere, commerciale) e il messaggio;
attivare e ritirare restano SOLO del titolare (42501). QUATTRO POLICY NUOVE (permissive, nessuna tolta):
modelli_preventivo_acquisti_lettura (select, commerciale, tutti i modelli), _acquisti_inserimento (insert, commerciale:
nasce sempre in bozza), _acquisti_modifica (update, commerciale, solo bozze prima e dopo: un modello attivo non lo tocca,
nemmeno la nota, 0 righe), _acquisti_cancellazione (delete, commerciale, solo bozze con creato_da =
utente_effettivo()). Formule controllate dal trigger come per gli altri (22023). RPC modelli_preventivo_acquisti_attiva()
-> true (authenticated, anon no). Registro delle azioni: quello di sql/319 (nessun -REGISTRO-CANCELLAZIONI nuovo).
Matrice: riga commerciale di modelli_preventivo si;si;si;no (la cancellazione vale solo per le bozze sue: nella prova non
ce ne sono), TUTTO OK sulla copia a parte le 18 caselle note di voci_obbligatorie_escluse e preventivi_noli_risposte.
Sito: js/163-editor-modelli.js (dopo js/162), nella finestra di un modello (js/159, titolare e ingegnere con sql/319;
Acquisti con sql/323): «🌳 Albero delle righe» (impianto → componente → sottocomponente con formula e condizione, ⚠️ sugli
errori, un tocco porta alla riga), campi della lavorazione da toccare per scriverli nella formula o nella condizione
su cui si scrive, ⧉ duplica la riga, «📋 Copia le righe» da un altro modello (anche di un'altra lavorazione: gli errori
restano sotto le righe), «🔍 Differenze con un'altra versione» (di partenza l'attiva: righe nuove, tolte, cambiate per
formula, condizione, prodotto, arrotondamento, obbligatoria; anche prima di salvare), «📂 Anteprima su un progetto»
(progetti con schede della famiglia = codice della lavorazione; per ogni posizione non tolta, o la scheda, quantità con
questa versione e con quella attiva, in giallo le diverse; solo lettura), domanda chiudendo con modifiche non salvate
(chiudiModelloPreventivo). Acquisti: bottone btn-modelli-prev-catalogo «🧮 Modelli di preventivo» nella pagina Catalogo
(solo con sql/323), nessun ✅ Attiva/⏹ Ritira, «🗑️ Elimina la bozza» solo sulle sue, modello attivo in sola lettura (nota
e salva bloccati). Senza sql/323: Acquisti al più una richiesta (404 di modelli_preventivo_acquisti_attiva) aprendo il
Catalogo, pagina identica; titolare e ingegnere hanno gli strumenti dell'editor già con sql/319; senza sql/319 nulla
cambia. Guide info-tit-128 (e info-tit-124 aggiornata), info-ing-41, info-com-74. Prove (14/12, copia del database
locale con pg_dump/pg_restore, 311 + 316-322 + 323): 323-...-PROVA.sql OK (Acquisti crea in bozza, non già attivo
22023, aggiunge righe, eval e campo sbagliato 22023, attivare e ritirare no, vede e cambia la bozza dell'ingegnere ma
non la cancella, cancella la sua, modello attivo intoccabile 0 righe, ingegnere non attiva 42501, titolare attiva,
tecnico, segreteria, rappresentante, capo tecnico 42501 e 0 righe, informatico come il titolare, registro); ROLLBACK con
pg_dump -s identico; test/editor-modelli.spec.js TUTTO OK con sql/323 (ingegnere: campo toccato, duplica, albero,
modifiche non salvate, v1 in bozza; titolare attiva la v1, preventivo con modello_versione v1; ingegnere: nuova
versione, differenze 1 nuova e 1 cambiata, anteprima su un progetto con 2 posizioni e 3 quantità diverse, v2 salvata in
bozza; Acquisti: bottone nel Catalogo, modello estintori nuovo con copia e righe tolte, salvato in bozza da lui, attivo
in sola lettura, console 42501; titolare attiva la v2: v1 ritirata, preventivo identico sulla v1) e con
EDITOR_SENZA_SQL=1 (dopo il ROLLBACK di 323: Catalogo di Acquisti identico al sito di prima; editor dell'ingegnere con
gli strumenti; anche a 390 px); modelli-preventivo.spec.js aggiornato (con sql/323 la prova di Acquisti è nel nuovo
test; i 404 delle RPC *_attiva di js/161-162 non sono più errori: senza sql/319-322 TUTTO OK) e genera-voci-modello.spec.js
(con sql/323 Acquisti scrive una bozza da console, cancellata subito) TUTTO OK con e senza 323; lavorazione-senza-modello,
voce-fuori-modello e smoke test 9 ruoli TUTTO OK con sql/323 (smoke anche senza 319-323).
ROLLBACK: 323-editor-modelli-acquisti-ROLLBACK.sql (editor: drop delle 4 policy e dell'RPC, funzione del trigger come
sql/319; le bozze scritte da Acquisti restano).
Dopo sql/324 (F16.25 modelli: altre lavorazioni porte; il piano riservava js/58 e nessun SQL, numero dato da Erika,
piano F16 del 03/12; ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): preparato e provato il 14/12 su una copia del database locale con 311 e 316-323; in
produzione DOPO sql/319 (il file si ferma da solo se manca; con o senza 320-323), dopo il backup (sql/BACKUP.md),
l'ANTEPRIMA e "CONFERMATO DA TOLI: sql/324"; il file NON ha drop né cancellazioni (anche dal server MCP); CONTROLLO in
fondo (atteso bozza 1, righe 23, versione = la più alta di porte_rei, attivi, preventivi e voci = anteprima)). SOLO DATI:
nessuna tabella, colonna, policy, funzione o trigger; MATRICE INVARIATA; registro delle azioni di sql/319 (entra come
«Editor SQL»). Si può rieseguire: con il modello già presente (stesso nome, porte_rei) non fa nulla; non tocca nessun
altro modello (verificato con md5 degli altri modelli prima e dopo). DATI: UNA nuova versione in BOZZA della lavorazione
porte_rei, «Porte, portoni e serrande tagliafuoco: tutti gli interventi» (nota «Modello di partenza (sql/324)…»; la
attiva SOLO il titolare dopo il confronto con un preventivo passato approvato). Un solo modello attivo per lavorazione
(sql/319): tutti i casi delle porte stanno qui, scelti dalle condizioni. 23 righe, nessun prodotto del catalogo
collegato (componente_id vuoto), codici di porte_rei (sql/75-80: quantita, tipo_intervento, tipologia, maniglione,
dispositivo_sgancio, smaltimento, funzionamento, larghezza, altezza, stato_vano, collegato_rilevazione). N =
tipo_intervento fornitura_e_posa o sostituzione, PS = tipologia portone, serranda o scorrevole. Porte (N e non PS),
stessi testi di sql/320 (le voci già generate si riconoscono): porta tagliafuoco quantita; sotto maniglione antipanico
(maniglione = "si", quantita × 2 per battente_doppio), selettore di chiusura delle ante (battente_doppio), elettromagnete
di trattenuta (dispositivo_sgancio = "si", × 2 a due ante); posa in opera; smontaggio (sostituzione) e smaltimento
(sostituzione e smaltimento = "si"). Portoni e serrande (N e PS): portone o serranda; sotto motorizzazione con quadro di
comando (funzionamento = "automatica") e dispositivo di sgancio; posa in opera; installazione elettrica della
motorizzazione (automatica); nolo del sollevatore per la posa (formula 1, condizione larghezza * altezza >= 40000, cioè
4 m²: la scheda NON ha il peso; la regola dei noli di sql/318 «peso da 150 kg» oggi non scatta mai perché nessuna scheda
ha il dato peso; la voce contiene «sollevator» e js/158 la riconosce come nolo già scritto). Adeguamento (tipo_intervento
= "adeguamento", tutte le tipologie): adeguamento della porta esistente quantita; sotto maniglione, selettore,
elettromagnete con le stesse regole; posa dei componenti. Manutenzione: manodopera di manutenzione (controllo,
regolazione e registrazione) quantita. Opere accessorie: adeguamento del vano (N e stato_vano = "da_adeguare"),
collegamento all'impianto di rilevazione incendi ((N o adeguamento) e collegato_rilevazione e dispositivo_sgancio =
"si"). Documenti finali: dichiarazione di corretta posa in opera (N o adeguamento, 1 per posizione), dichiarazione di
conformità dell'impianto elettrico (DiCo, DM 37/08; (N o adeguamento) e funzionamento = "automatica", 1 per posizione).
Categorie dal testo (js/160): nolo, manodopera (posa, installazione, manodopera), servizio (smaltimento), il resto
materiale (DiCo, motorizzazione, collegamento, vano; la corretta posa risulta manodopera per la parola «posa»). NON COPERTE (mancano i campi, domande per Toli): peso del portone, porta multiuso metallica non
REI (rei e tipologia non hanno il valore), vetrate tagliafuoco, serrande tagliafuoco HVAC con sigillatura
dell'attraversamento (compartimentazione non ha il canale di ventilazione), manutenzione_porte_rei (spenta e senza campi).
Nessun codice nuovo: il valutatore di js/159 e sql/319 basta (se, e, o, non, confronti, larghezza * altezza); sito
invariato a parte le guide info-tit-129, info-ing-42, info-com-75. Prove (14/12, copia del database locale con
pg_dump/pg_restore, 311 + 316-323 + 324): 324-...-PROVA.sql OK (bozza unica di 23 righe da «Editor SQL» mai cambiata,
nessun prodotto, ogni formula e condizione passa formula_modello_errore sui campi di porte_rei, righe già pulite,
sollevatore, DiCo e corretta posa presenti, modelli di sql/320 non toccati, ingegnere e Acquisti non attivano 42501,
bozza cambiata dall'ingegnere = il ROLLBACK non la trova, titolare attiva: un solo attivo, quello di sql/320 ritirato,
righe fisse 22023, Acquisti la legge); file rieseguito = «già presente», altri modelli identici (md5); ROLLBACK toglie la
bozza intatta e lascia quella cambiata; test/modelli-porte.spec.js TUTTO OK (ingegnere: bozza senza errori, «🧪 Prova»
portone 300×300 automatico → portone, motorizzazione, posa, installazione elettrica, nolo del sollevatore, corretta posa,
DiCo; 150×200 manuale senza sollevatore né DiCo; senza misure «manca il dato larghezza»; Acquisti la apre dal Catalogo
senza ✅ Attiva; titolare la attiva, v1 ritirata; Acquisti genera su 5 luoghi (portone motorizzato 8 righe, due ante in
sostituzione 9, adeguamento 4, manutenzione 1, serranda 200×150 senza posizioni 3) e salva 25 voci, modello_versione
«porte_rei v2»); modelli-preventivo.spec.js ed editor-modelli.spec.js aggiornati (DI_PROVA e pulizia lasciano anche la bozza di
sql/324, come quelle di sql/320: prima la cancellavano); modelli-preventivo, editor-modelli, genera-voci-modello e smoke
test 9 ruoli TUTTO OK con sql/324 (a volte, anche senza questo lavoro, un 401 «permission denied for table preventivi»
del titolare subito dopo il login sulla copia: rilanciati, TUTTO OK).
ROLLBACK: 324-modelli-porte-altre-lavorazioni-ROLLBACK.sql (editor: delete della sola bozza ancora intatta, cioè in
bozza, da «Editor SQL» e con aggiornato_il = creato_il; se è stata cambiata o attivata resta: «🗑️ Elimina la bozza» o
⏹ Ritira dal sito).
Dopo sql/325 (F16.26 modelli: compartimentazione e sigillature; il piano riservava js/58 e nessun SQL, numero dato da
Erika, piano F16 del 03/12; ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): preparato e provato il 14/12 su una copia del database locale con 311 e
316-324, poi anche con sql/312; in produzione DOPO sql/319 (il file si ferma da solo se manca; con o senza 312 e
320-324), dopo il backup (sql/BACKUP.md), l'ANTEPRIMA e "CONFERMATO DA TOLI: sql/325"; il file NON ha drop né
cancellazioni (anche dal server MCP); CONTROLLO in fondo (atteso bozza 1, righe 5, versione = la più alta di
compartimentazione, attivi, preventivi e voci = anteprima)). SOLO DATI: nessuna tabella, colonna, policy, funzione o
trigger; MATRICE INVARIATA; registro delle azioni di sql/319 (entra come «Editor SQL»). Si può rieseguire: con il
modello già presente (stesso nome, compartimentazione) non fa nulla; non tocca nessun altro modello (md5 degli altri
modelli prima e dopo). DATI: UNA nuova versione in BOZZA della lavorazione compartimentazione, «Compartimentazione:
sigillatura degli attraversamenti» (nota «Modello di partenza (sql/325)…»; la attiva SOLO il titolare). 5 righe,
nessun prodotto del catalogo collegato, codici tipo_intervento, numero_attraversamenti, ripristino (gli unici utili che
restano attivi anche dopo sql/312: minuti, tipo_attraversamento, dimensioni_foro e posizione li spegne sql/312, e
classe cambia valori). S = tipo_intervento "sigillatura_attraversamenti". Sigillatura degli attraversamenti (S):
«Sigillatura certificata degli attraversamenti (sistema classificato EI secondo tipo e diametro: collare, benda,
sacchetto, mastice, schiuma o pannello)» numero_attraversamenti, obbligatoria; sotto «Etichetta di identificazione
dell'attraversamento» numero_attraversamenti, obbligatoria (etichetta per attraversamento del piano); «Posa in opera
della sigillatura degli attraversamenti» numero_attraversamenti; «Ripristino del supporto attorno agli
attraversamenti (parete, solaio o controsoffitto)» (S e ripristino = "si") numero_attraversamenti, facoltativa.
Documenti finali: dichiarazione di corretta posa in opera (S, 1 per scheda o posizione; documento_finale della
lavorazione). Categorie dal testo (js/160): posa e corretta posa manodopera, il resto materiale. Nessun nolo:
trabattello e PLE li chiede la regola dei noli di sql/318 su altezza_lavoro. Senza numero_attraversamenti le tre
righe che lo usano danno «⚠️ formula: il risultato deve essere un numero» (si completa la scheda). NON COPERTE
(domande per Toli, nessun campo inventato): pareti, contropareti, controsoffitti e cavedi in cartongesso (lastre = m²
× strati × sfrido, profili, viti, stucco, nastri): la scheda ha le pareti come ELENCO pareti_cartongesso (unita,
larghezza, altezza in m, angoli) e il valutatore (js/159, formula_modello_errore di sql/319) legge solo campi singoli
(numero, menu, si/no, testo); mancano il numero di strati (o il sistema certificato come menu) e i tipi controparete e
cavedio in tipo_intervento; prodotto per tipo e diametro (collari, bende, sacchetti, mastici, schiume, pannelli): tipo
e diametro sono nelle righe dati.attraversamenti di sql/312 (elenco) o in campi che sql/312 spegne; pavimento e giunto
(nessuna misura). Per il criterio del piano (parete 50 m² a 2 strati → 105 m² di lastre con sfrido 5%; 10 tubi Ø 110
→ 10 collari e 10 etichette) servono funzioni nuove del valutatore sugli elenchi (es. somma delle superfici delle
pareti, somma dei quanti degli attraversamenti per tipo e intervallo di diametro) in js/159 E in
formula_modello_errore (modifica di una funzione del database: conferma di Toli) più il dato degli strati. Sito
invariato a parte le guide info-tit-130, info-ing-43, info-com-76. Prove (14/12, copia del database locale con
pg_dump/pg_restore, 311 + 316-324 + 325): 325-...-PROVA.sql OK (bozza unica di 5 righe da «Editor SQL» mai cambiata,
nessun prodotto, ogni formula e condizione passa formula_modello_errore, righe già pulite, solo i tre codici,
etichetta obbligatoria, ingegnere e Acquisti non attivano 42501, bozza cambiata = il ROLLBACK non la trova, titolare
attiva, righe fisse 22023, Acquisti la legge); file rieseguito = «già presente», altri modelli identici (md5); ROLLBACK
toglie la bozza intatta e lascia quella cambiata; test/modelli-compartimentazione.spec.js TUTTO OK (ingegnere: bozza
senza errori, «🧪 Prova» 10 attraversamenti con ripristino → sigillatura 10, etichetta 10, posa 10, ripristino 10,
corretta posa 1; senza ripristino 4 righe; parete nessuna riga; senza numero ⚠️; Acquisti la apre dal Catalogo senza ✅
Attiva; titolare la attiva; Acquisti genera su 3 schede (10 tubi in plastica Ø 110 con ripristino 5 righe, 4 cavi 4
righe, parete in cartongesso 10 × 5 nessuna) e salva 9 voci, etichette sotto la sigillatura, modello_versione
«compartimentazione v1»; modelli rimessi com'erano con md5); modelli-porte, modelli-preventivo, editor-modelli,
genera-voci-modello e smoke test 9 ruoli TUTTO OK con sql/325; poi sql/312 sulla stessa copia: PROVA OK e
modelli-compartimentazione TUTTO OK con le righe degli attraversamenti (numero contato dal trigger di sql/312).
ROLLBACK: 325-modelli-compartimentazione-sigillature-ROLLBACK.sql (editor: delete della sola bozza ancora intatta).
Dopo sql/326 (F16.27 modelli: protezione delle strutture; il piano riservava js/58 e nessun SQL, numero dato da Erika,
piano F16 del 03/12; ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): preparato e provato il 14/12 su una copia del database locale con 311 e 316-325, poi
anche con sql/312; in produzione DOPO sql/319 (il file si ferma da solo se manca; con o senza 312 e 320-325), dopo il
backup (sql/BACKUP.md), l'ANTEPRIMA e "CONFERMATO DA TOLI: sql/326"; il file NON ha drop né cancellazioni (anche dal
server MCP); CONTROLLO in fondo (atteso bozze 2, righe_vernice 7, righe_coppelle 8, versioni = le più alte delle due
lavorazioni, attivi, preventivi e voci = anteprima, modelli = anteprima + 2)). SOLO DATI: nessuna tabella, colonna,
policy, funzione o trigger; MATRICE INVARIATA; registro delle azioni di sql/319 (entra come «Editor SQL»); js/159
(valutatore) INVARIATO: alle formule di questi modelli bastano + - * / e le condizioni. Si può rieseguire: con il
modello già presente (stesso nome e lavorazione) non fa nulla; non tocca nessun altro modello (md5 degli altri modelli
prima e dopo). DATI: DUE nuove versioni in BOZZA (nota «Modello di partenza (sql/326)…»; le attiva SOLO il titolare),
nessun prodotto del catalogo collegato (senza prodotto la voce nasce in «pz»: l'unità è tra parentesi nel componente).
A. vernice_intumescente, «Vernice intumescente: protezione di acciaio, calcestruzzo e legno», 7 righe, codici
materiale_supporto, preparazione, superficie, colore, ambiente. AC = materiale_supporto "acciaio": «Sabbiatura delle
superfici in acciaio (m²)» (AC e preparazione "sabbiatura") superficie; «Primer compatibile con la pittura intumescente
(m²)» (AC e preparazione primer, sabbiatura o trattamento_ruggine) superficie; «Posa in opera della pittura intumescente
su acciaio, spessore secco dal calcolo dell'ingegnere o del fornitore (m²)» (AC) superficie, obbligatoria; «Finitura
protettiva sopra la pittura intumescente (m²)» (AC e (colore o ambiente esterno o umidita)) superficie. CL =
materiale_supporto "calcestruzzo" o "legno": «Protettivo antincendio per calcestruzzo o legno, pittura o intonaco
certificato per la classe R (kg = m² × 1,2 kg/m² + sfrido 5%)» formula superficie * 1.2 * 1.05 all'intero superiore,
obbligatoria (1,2 kg/m² e 5% = valori di partenza del piano del titolare: solaio 100 m² → 120 kg + sfrido = 126; prima
di attivare si scrivono consumo e sfrido del prodotto scelto); «Posa in opera del protettivo su calcestruzzo o legno
(m²)» superficie, obbligatoria. Documenti finali (AC o CL): dichiarazione di corretta posa in opera (1). Supporto
«altro»: nessuna riga. B. coppelle, «Coppelle: rivestimento antincendio delle tubazioni», 8 righe, codici
tipo_intervento, lunghezza, finitura, numero_attraversamenti_coppelle: «Coppella antincendio certificata per diametro e
classe EI (pezzi da 1 m)» lunghezza / 1 all'intero superiore, obbligatoria (10 m → 10 coppelle); «Posa in opera delle
coppelle (m)» lunghezza, obbligatoria; «Finitura esterna delle coppelle: alluminio, PVC o lamierino (m)» (finitura e
finitura <> "nessuna") lunghezza; Attraversamenti (numero_attraversamenti_coppelle diverso da 0 e scritto): «Sigillatura
dell'attraversamento della tubazione rivestita (parete o solaio)» con sotto «Etichetta di identificazione
dell'attraversamento», obbligatorie, numero_attraversamenti_coppelle; Sostituzione (tipo_intervento "sostituzione"):
«Smontaggio delle coppelle esistenti (m)» e «Ritiro e smaltimento delle coppelle rimosse (m)» lunghezza; Documenti
finali: dichiarazione di corretta posa in opera (1). Categorie dal testo (js/160): pose, smontaggio e corretta posa
manodopera, smaltimento servizio, il resto materiale. Nessun nolo: trabattello, PLE e ponteggio li chiede la regola dei
noli di sql/318 su altezza_lavoro. sql/312 non tocca questi campi (cambia solo la compartimentazione). Senza superficie
o lunghezza le righe che le usano danno «⚠️ formula: …» (si completa la scheda). NON COPERTE (domande per Toli, nessun
campo inventato): quantità della pittura intumescente su acciaio (litri o kg = m² × spessore secco / resa + sfrido):
lo spessore dipende da profilo, esposizione, classe R e temperatura critica ed è il calcolo del Regista (R.68-R.69,
tabelle del produttore verificate dall'ing; AU-65 «nessun default»): non anticipato, il modello ha solo la posa a m²;
m² dal profilo (perimetro esposto × lunghezza): profilo è un testo libero e non c'è la tabella dei profili (R.68a): si
usa la superficie della scheda; pannelli su calcestruzzo o legno: la scheda non dice se si usa pittura, intonaco o
pannelli (ciclo è un testo libero); consumo per prodotto e classe R e lunghezza della coppella per diametro: non sono
dati della scheda (costanti nella formula; il diametro è un testo, una se(diametro <= ...) funziona solo se scritto
come numero); rivestimenti (porta, infisso, pavimento) e supporto «altro». Sito invariato a parte le guide info-tit-131,
info-ing-44, info-com-77. Prove (14/12, copia del database locale con pg_dump/pg_restore, 311 + 316-325 + 326):
326-...-PROVA.sql OK (2 bozze, 7 e 8 righe, da «Editor SQL» mai cambiate, nessun prodotto, ogni formula e condizione
passa formula_modello_errore, righe già pulite, solo i codici detti, tutti attivi, solaio 100 → 126, 10 m → 10
coppelle, etichetta obbligatoria, ingegnere e Acquisti non attivano 42501, bozza cambiata = il ROLLBACK non la trova,
titolare attiva le due, righe fisse 22023, Acquisti le legge); file rieseguito = «già presente», altri modelli
identici (md5); ROLLBACK toglie le bozze intatte e lascia quella cambiata; test/modelli-strutture.spec.js TUTTO OK
(ingegnere: bozze senza errori, «🧪 Prova» solaio in calcestruzzo 100 m² → protettivo 126, posa 100, corretta posa 1;
legno 20,5 m² → 26 e 21; acciaio 50 m² sabbiatura esterno → sabbiatura, primer, posa, finitura 50; acciaio solo pulizia
→ posa; acciaio con primer e RAL → primer, posa, finitura; acciaio senza superficie ⚠️; supporto altro nessuna riga;
coppelle 10 m Ø 20 → 10 coppelle, posa 10, corretta posa; sostituzione 12,5 m alluminio 2 attraversamenti → 13, 13,
13, sigillatura 2 + etichette 2, smontaggio e smaltimento 13; senza lunghezza ⚠️; Acquisti le apre dal Catalogo senza
✅ Attiva; titolare le attiva; Acquisti genera su 3 schede e salva 11 voci, modello_versione «vernice_intumescente v1 ·
coppelle v1»; modelli rimessi com'erano con md5 compresi aggiornato_da e aggiornato_da_nome); modelli-preventivo,
editor-modelli, genera-voci-modello, modelli-porte, modelli-compartimentazione TUTTO OK con sql/326 (le bozze di sql/326
restano intatte: quei test puliscono solo porte_rei o i loro modelli); poi sql/312 sulla stessa copia: PROVA OK,
modelli-strutture e modelli-compartimentazione TUTTO OK.
ROLLBACK: 326-modelli-protezione-strutture-ROLLBACK.sql (editor: delete delle sole bozze ancora intatte).
Dopo sql/327 (F16.28 modelli: rilevazione, evacuatori, luci di emergenza; il piano riservava js/58 e nessun SQL,
numero dato da Erika, piano F16 del 03/12; ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): preparato e provato il 14/12 su una copia del database locale
con 311 e 316-326, poi anche con sql/312; in produzione DOPO sql/319 (il file si ferma da solo se manca; con o senza
312 e 320-326), dopo il backup (sql/BACKUP.md), l'ANTEPRIMA e "CONFERMATO DA TOLI: sql/327"; il file NON ha drop né
cancellazioni (anche dal server MCP); CONTROLLO in fondo (atteso bozze 1, righe 26, versione = la più alta di
rilevazione_incendi, attivi, preventivi e voci = anteprima, modelli = anteprima + 1)). SOLO DATI: nessuna tabella,
colonna, policy, funzione o trigger; MATRICE INVARIATA; registro delle azioni di sql/319 (entra come «Editor SQL»);
js/159 (valutatore) e js/160 INVARIATI: bastano + e se() con le condizioni. Si può rieseguire: con il modello già
presente (stesso nome e lavorazione) non fa nulla; non tocca nessun altro modello. DATI: UNA nuova versione in BOZZA
(nota «Modello di partenza (sql/327)…»; la attiva SOLO il titolare), nessun prodotto collegato (senza prodotto la voce
nasce in «pz»: l'unità è tra parentesi nel componente). rilevazione_incendi, «Rilevazione incendi: componenti dalle
quantità del progetto, collaudo e DiCo», 26 righe, codici tipo_intervento, progetto_esistente, rivelatori_ottici,
rivelatori_termici, rivelatori_speciali, barriere, vesda_unita, vesda_tubazione, cavo_termosensibile,
pulsanti_manuali, sirene, cavo_schermato, cavo_resistente, cartellonistica, sigillature (numeri e menu, nessun
elenco). Tutte le righe con tipo_intervento <> "manutenzione" (manutenzione = nessuna riga); i componenti con il loro
campo nella condizione (vale solo se > 0: scheda incompleta senza «⚠️»). Centrale (tipo_intervento nuovo_impianto o
sostituzione_centrale): «Centrale di rivelazione e segnalazione incendi (EN 54-2 / EN 54-4, tipo dalla scheda)» 1,
sotto «Batterie tampone della centrale (12 V, capacità dal calcolo di autonomia)» 2 (valore di partenza), «Posa in
opera, cablaggio e programmazione della centrale» 1. Rivelatori: ottici EN 54-7, termici EN 54-5, multicriterio/gas/
fiamma, «Posa in opera dei rivelatori puntiformi» = somma con se(campo, campo, 0); barriere EN 54-12 e posa con
allineamento; ASD EN 54-20 (vesda_unita), tubazione di campionamento (m) e installazione con taratura (m); cavo
termosensibile e posa (m). Pulsanti EN 54-11, pannelli ottico-acustici/sirene EN 54-3/23, posa = somma. Cavi:
schermato twistato (m), resistente al fuoco FTG18M / PH30-PH120 (m), «Posa in opera dei cavi (m)» = somma. Targhe
(obbligatoria no), «Sigillatura certificata degli attraversamenti dei cavi tra compartimenti» con sotto l'etichetta
di identificazione (sigillature). Documenti: «Progettazione dell'impianto secondo UNI 9795» se progetto_esistente =
"no"; «Collaudo dell'installazione: programmazione, prove funzionali e prove con fumo (UNI 9795)» 1; «Dichiarazione di
conformità dell'installazione (DiCo, DM 37/08)» 1. Esempio del piano: nuovo impianto con 20 rivelatori ottici e 300 m
di cavo resistente → centrale 1 + 2 batterie + posa, rivelatori 20, posa 20, cavo 300, posa 300, collaudo, DiCo.
Categorie dal testo (js/160): pose, «installazione» (ASD, collaudo, DiCo) manodopera; componenti materiale; la
PROGETTAZIONE esce «materiale» (nessuna parola di js/160 la porta a servizio: caso dubbio, Acquisti cambia la
categoria). Nessun nolo: trabattello e PLE li chiede la regola dei noli di sql/318 su altezza_lavoro. NON COPERTE
(domande per Toli, nessun campo inventato): EVACUATORI DI FUMO E CALORE e LUCI DI EMERGENZA non hanno una lavorazione
né una scheda nel catalogo (sql/75; gli evacuatori sono solo presidi della manutenzione, js/01 evacuatore_fumi): prima
la scheda (import del catalogo del titolare), poi il modello; nella rilevazione moduli di ingresso/uscita (comandi_terzi
e interfacce sono testi), schede di espansione loop (dipende da quanti loop ha la centrale scelta), canaline e tubi (i
metri non sono quelli dei cavi), alimentatori, ripetitori, combinatore, sinottico (accessori_centrale è testo),
capacità delle batterie, ATEX (cambia il prodotto). Sito invariato a parte le guide info-tit-132, info-ing-45,
info-com-78. Prove (14/12, copia del database locale con pg_dump/pg_restore, 311 + 316-326 + 327):
327-...-PROVA.sql OK (1 bozza, 26 righe, da «Editor SQL» mai cambiata, nessun prodotto, ogni formula e condizione passa
formula_modello_errore, righe già pulite, solo i 15 codici, tutti attivi numero o menu, ogni riga fuori dalla
manutenzione, 20 rivelatori → 20 e posa 20, 300 m → 300 e posa 300, somme delle pose, DiCo e collaudo obbligatori,
centrale solo nuovo impianto o sostituzione, etichetta obbligatoria, nessun nolo, ingegnere e Acquisti non attivano
42501, bozza cambiata = il ROLLBACK non la trova, titolare attiva, righe fisse 22023, Acquisti la legge); file
rieseguito = «già presente»; ROLLBACK toglie la bozza intatta e lascia quella cambiata, altri modelli identici (md5);
test/modelli-rilevazione.spec.js TUTTO OK (ingegnere: bozza senza errori, «🧪 Prova» esempio del piano; ampliamento
completo senza progetto 23 righe con somme 20, 7, 570 e ASD 40,5 → 41; sostituzione centrale; manutenzione nessuna
riga; scheda vuota solo collaudo e DiCo; Acquisti la apre dal Catalogo senza ✅ Attiva; titolare la attiva; Acquisti
genera su 2 schede e salva 19 voci con le batterie sotto la centrale, modello_versione «rilevazione_incendi v1»;
modelli rimessi com'erano con md5 compresi aggiornato_da e aggiornato_da_nome); modelli-preventivo, editor-modelli,
genera-voci-modello (al secondo giro: il primo un 401 isolato della sessione a 390 px, non legato a sql/327),
lavorazione-senza-modello, voce-fuori-modello, modelli-porte, modelli-compartimentazione, modelli-strutture TUTTO OK
con sql/327 (la bozza resta intatta); poi sql/312 sulla stessa copia: PROVA OK, modelli-rilevazione TUTTO OK.
ROLLBACK: 327-modelli-rilevazione-incendi-ROLLBACK.sql (editor: delete della sola bozza ancora intatta).
Dopo sql/328 (F16.29 modelli: impianti di spegnimento e idrici; il piano riservava js/58 e nessun SQL, numero dato
da Erika, piano F16 del 03/12; ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): preparato e provato il 14/12 su una copia del database locale con 311 e
316-327, poi anche con sql/312; in produzione DOPO sql/319 (il file si ferma da solo se manca; con o senza 312 e
320-327), dopo il backup (sql/BACKUP.md), l'ANTEPRIMA e "CONFERMATO DA TOLI: sql/328"; il file NON ha drop né
cancellazioni (anche dal server MCP); CONTROLLO in fondo (atteso bozze 1, righe 8, versione = la più alta di
impianti_spegnimento, attivi, preventivi e voci = anteprima, modelli = anteprima + 1)). SOLO DATI: nessuna tabella,
colonna, policy, funzione o trigger; MATRICE INVARIATA; registro delle azioni di sql/319 (entra come «Editor SQL»);
js/159 (valutatore) e js/160 INVARIATI. Si può rieseguire: con il modello già presente (stesso nome e lavorazione)
non fa nulla; non tocca nessun altro modello. DATI: UNA nuova versione in BOZZA (nota «Modello di partenza
(sql/328)…»; la attiva SOLO il titolare), nessun prodotto collegato. impianti_spegnimento, «Impianti di spegnimento:
collaudi, prova di tenuta e DiCo», 8 righe, tutte formula 1 e condizione tipo_intervento <> "manutenzione"
(manutenzione = nessuna riga), codici SOLO tipo_impianto, tipo_intervento, alimentazione (i 3 menu della scheda: gli
altri 15 campi sono testi). Righe: «Collaudo dell'installazione della rete idranti o naspi: prova idraulica della rete
e prova di pressione e portata ai terminali (UNI 10779)» (idranti o naspi); «Collaudo dell'installazione sprinkler: …
(UNI EN 12845)»; «Collaudo dell'installazione water mist: … (UNI EN 14972-1)»; gas: «Prova di tenuta del locale
protetto dopo l'installazione (door fan test, UNI EN 15004-1 / ISO 14520-1)» e «Collaudo dell'installazione a gas:
prove funzionali di rivelazione, comando, ritardo e segnalazione di scarica (UNI EN 15004-1)»; «Collaudo
dell'installazione a schiuma: … (UNI EN 13565-2)»; «Prova di portata e pressione del gruppo di pompaggio a servizio
dell'installazione (UNI EN 12845)» con alimentazione = "gruppo_pompe" e impianto idranti, naspi, sprinkler
o schiuma, NON obbligatoria (si toglie se il gruppo non è toccato; water mist escluso: pompe proprie); «Dichiarazione
di conformità dell'installazione (DiCo, DM 37/08)» per ogni tipo, anche «altro» e scheda vuota. Categorie dal testo
(js/160): tutte manodopera («installazione» nel nome; collaudi e prove sono servizi tecnici: caso dubbio, nessuna
parola di js/160 li porta a «servizio»). Nessun nolo: regola di sql/318 su altezza_lavoro. NON COPERTE (domande per
Toli, nessun campo inventato): RISERVA IDRICA (criterio del piano: pulizia di una riserva da 85.000 l → autospurgo,
smaltimento delle acque, voce spazio confinato, rapporto): tipo_impianto non ha «riserva idrica», tipo_intervento non
ha «pulizia», riserva è un testo, mancano superficie interna e accesso in spazio confinato. Proposta di campi (da
approvare, poi import del catalogo dal titolare, nessuno schema): tipo_impianto + «riserva_idrica» (e
«gruppo_pompaggio»); tipo_intervento + «pulizia»; numero volume_riserva (l); numero superficie_interna (m²); si_no
spazio_confinato; con questi il modello avrebbe «Svuotamento con autospurgo e smaltimento delle acque (m³)» =
volume_riserva / 1000 (85.000 l → 85, categoria servizio per «smaltiment»), pulizia e sanificazione delle superfici
interne (m²), «Lavori in spazio confinato (DPR 177/2011): squadra qualificata, recupero e monitoraggio dell'aria»
(la parola «spazio confinato» accende anche il controllo dei corsi di sql/156) e «Rapporto di pulizia e ispezione con
foto». Componenti: numeri per diametro delle tubazioni (es. tubazione_dn25_m … tubazione_dn100_m) con i raccordi
come percentuale fissa da decidere, idranti_uni45, idranti_uni70, naspi_n, attacchi_vvf, testine_sprinkler,
stazioni_controllo, gruppo_pompaggio (menu nuovo/esistente/nessuno), agente_kg (o volume_locale_m3) da progetto,
bombole_n, ugelli_n, schiumogeno_l, progetto_esistente (menu si/no, per la progettazione). Sito invariato a parte le
guide info-tit-133, info-ing-46, info-com-79. Prove (14/12, copia del database locale con pg_dump/pg_restore, 311 +
316-327 + 328): 328-...-PROVA.sql OK (1 bozza, 8 righe, da «Editor SQL» mai cambiata, nessun prodotto, ogni formula e
condizione passa formula_modello_errore, righe già pulite, solo i 3 menu, valori dei menu esistenti, fuori dalla
manutenzione, DiCo obbligatoria, gas con prova di tenuta, un collaudo per impianto idrico, prova del gruppo non
obbligatoria, nessun nolo, volume_riserva rifiutato dal valutatore, ingegnere e Acquisti non attivano 42501, bozza
cambiata = il ROLLBACK non la trova, titolare attiva, righe fisse 22023, Acquisti la legge); file rieseguito = «già
presente»; ROLLBACK toglie la bozza intatta e lascia quella cambiata, altri modelli identici (md5);
test/modelli-spegnimento.spec.js TUTTO OK (ingegnere: bozza senza errori, «🧪 Prova» idranti nuovi con gruppo pompe →
collaudo UNI 10779, prova del gruppo, DiCo; naspi da acquedotto; gas → prova di tenuta, collaudo, DiCo; sprinkler con
e senza gruppo pompe; water mist senza prova del gruppo; schiuma; altro solo DiCo; manutenzione nessuna riga; scheda
vuota solo DiCo; Acquisti la apre dal Catalogo senza ✅ Attiva; titolare la attiva; Acquisti genera su 2 schede e salva
6 voci tutte manodopera, modello_versione «impianti_spegnimento v1»; modelli rimessi com'erano con md5 compresi
aggiornato_da e aggiornato_da_nome); modelli-preventivo, editor-modelli, genera-voci-modello,
lavorazione-senza-modello, voce-fuori-modello, modelli-porte, modelli-compartimentazione, modelli-strutture,
modelli-rilevazione TUTTO OK con sql/328 (la bozza resta intatta); poi sql/312 sulla stessa copia: PROVA OK,
modelli-spegnimento e modelli-compartimentazione TUTTO OK. NON fatto il criterio del piano sulla riserva idrica da
85.000 l (mancano i campi: BLOCCATO, domande per Toli).
ROLLBACK: 328-modelli-spegnimento-idrici-ROLLBACK.sql (editor: delete della sola bozza ancora intatta).
Dopo sql/329 (F16.30 modelli: presidi, cartelli, formazione, progettazione, DPI; il piano riservava js/58 e nessun
SQL, numero dato da Erika, piano F16 del 03/12, ultimo libero prima di 330 della Cassa; ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): preparato e
provato il 14-15/12 su una copia del database locale con 311 e 316-328, poi anche con sql/312; in produzione DOPO
sql/319 (il file si ferma da solo se manca; con o senza 312 e 320-328), dopo il backup (sql/BACKUP.md), l'ANTEPRIMA e
"CONFERMATO DA TOLI: sql/329"; il file NON ha drop né cancellazioni (anche dal server MCP); CONTROLLO in fondo
(atteso bozze 2, righe «cartellonistica 19, estintori 7», risposte_cartellonistica «si, si_da_sostituire, no,
da_integrare», versioni = le più alte delle due lavorazioni, bozza
«Estintori: fornitura» di sql/320 ancora presente, attivi, preventivi e voci = anteprima, modelli = anteprima + 2)).
SOLO DATI: nessuna tabella, colonna, policy, funzione o trigger; MATRICE INVARIATA;
0) (richiesta di Erika del 15/12: «i cartelli a volte ci sono e vanno sostituiti, a volte non ci sono e vanno
messi») nella scheda estintori il menu «Cartellonistica presente» (lavorazioni_campi.valori_ammessi) ha la risposta
nuova {"valore":"si_da_sostituire","etichetta":"Sì, da sostituire"} subito dopo «Sì», aggiunta solo se manca (le
schede salvate non cambiano); anche nell'elenco fisso della scheda vecchia js/18a (es-cartellonistica, usato solo
senza catalogo); motore delle schede (js/56), menu della scheda vecchia con il catalogo (js/55
adattaMenuSchedaCatalogo), PDF delle schede (js/71), posizioni e controllo dell'invio (sql/82) leggono le risposte
dal database: nessun altro elenco scritto a mano; registro delle azioni di sql/319
(entra come «Editor SQL»); js/159 (valutatore) e js/160 INVARIATI: il valutatore ha già tutto quello che serve
(divisione e arrotondamento «su» per le edizioni: 25 / 12 → 3). Si può rieseguire: un modello già presente (stesso
nome e lavorazione) non si riscrive; non tocca nessun altro modello. DATI: DUE nuove versioni in BOZZA (nota «Modello
di partenza (sql/329)…»; le attiva SOLO il titolare), nessun prodotto collegato; ogni riga vale solo se il suo numero
è scritto e > 0 (condizione con il campo; somme con se(campo, campo, 0)); codici SOLO numero e menu delle schede.
1) estintori «Estintori: fornitura, posa e sostituzione» (7 righe), NUOVA VERSIONE accanto alla bozza «Estintori:
fornitura» di sql/320, che resta com'è (il titolare ne attiva una): quella mette numero_installare portatili PIÙ
numero_carrellati_installare carrellati (ma nella scheda i carrellati sono «di cui»: contati due volte), il cartello
con cartellonistica = "si" (il campo è «Cartellonistica presente»: lo mette quando c'è già), nessuna posa e i
carrellati anche nella manutenzione. Righe dei presidi con gli STESSI TESTI di sql/320 (le voci già generate si
riconoscono): «Estintore portatile» = numero_installare - se(numero_carrellati_installare, …, 0), solo se > 0;
«Estintore carrellato» = numero_carrellati_installare; «Ritiro e smaltimento degli estintori esistenti» =
numero_esistenti con sostituzione e smaltimento = "si"; poi «Posa degli estintori portatili a parete con staffa» e
«Posa in opera degli estintori carrellati» (non obbligatorie); «Cartello di segnalazione dell'estintore UNI EN ISO
7010 F001» = numero_installare (carrellati compresi) con cartellonistica <> "si" (no, da_integrare, si_da_sostituire
o non scritta; non obbligatorio), riga A SÉ (prima era sottoriga di «Estintore portatile» e con soli carrellati
usciva «Estintore portatile – Cartello…»; nota del controllo); «Rimozione e smaltimento dei cartelli esistenti» =
numero_installare con cartellonistica = "si_da_sostituire" (non obbligatoria, servizio per js/160). Tutte con tipo_intervento fornitura, sostituzione o
adeguamento (il ritiro solo sostituzione); manutenzione nessuna riga (controlli e revisioni DM 1/9/2021 e
UNI 9994-1 nel contratto, Fase 10). 2) cartellonistica «Cartellonistica di sicurezza e planimetrie di emergenza»
(19 righe, versione 1): 10 cartelli dai 10 numeri della scheda (segnaletica D.Lgs. 81/08 Titolo V, simboli UNI EN
ISO 7010: uscita di emergenza E001/E002, direzione di esodo con freccia, punto di raccolta E007, chiamata dei
soccorsi 112; estintore e carrellato F001, pericolo tensione W012, sgancio dell'energia elettrica, vietato fumare
P002, vietato usare fiamme libere P003); posa in due righe per gruppo (salvataggio ed emergenza; antincendio,
avvertimento e divieto: la somma di tutti e 10 supera i 500 caratteri della formula) con tipo_intervento <>
"sola_fornitura"; planimetria di emergenza ed evacuazione (ISO 23601), elaborazione grafica dalla pianta del
cliente (non obbligatoria), cornice o pannello in forex/PVC da supporto_planimetria («solo stampa» nessuna riga),
posa delle planimetrie (non sola fornitura); nella sostituzione rimozione e smaltimento dei cartelli esistenti, due
righe per gruppo (non obbligatorie). Materiale e formato: li sceglie Acquisti col prodotto; «Altri cartelli» è un
testo, a mano. Categorie dal testo (js/160): cartelli, planimetrie e supporti materiale, posa manodopera, rimozione
e smaltimento servizio; l'ELABORAZIONE della planimetria è un servizio ma js/160 non lo riconosce (esce materiale,
come corsi, progettazione e documenti: da decidere se aggiungere le parole a js/160, js non cambiato). Avvertenza:
con le schede estintori e cartellonistica nello stesso progetto i cartelli degli estintori possono uscire due volte
(guida). NON COPERTE (BLOCCATO, domande per Toli, nessun campo né lavorazione inventati): FORMAZIONE e PROGETTAZIONE
sono lavorazioni spente e SENZA CAMPI (sql/75 «Oggi solo un'etichetta»); DPI e divise non hanno una lavorazione;
manutenzione_porte_rei spenta e senza campi. Proposta di campi (da approvare; poi il titolare accende la lavorazione
e aggiunge i campi con l'import del catalogo da Impostazioni, nessuno schema): formazione → menu livello_corso
(livello_1, livello_2, livello_3 del DM 2/9/2021, e aggiornamento_1/2/3), menu tipo_corso (corso, aggiornamento),
numero partecipanti, numero max_per_edizione, numero ore_edizione (precompilata dal livello: 4, 8, 16 per i corsi;
2, 5, 8 per gli aggiornamenti), si_no prova_pratica (prova di spegnimento con estintori), numero estintori_prova,
menu sede (cliente, toli); con questi il modello: «Edizione del corso» = partecipanti / max_per_edizione «su»
(25 / 12 → 3), «Ore di docenza» = edizioni × ore_edizione, «Estintori per la prova pratica» = estintori_prova ×
edizioni, «Attestato di partecipazione» = partecipanti; progettazione → menu tipo_progetto, numero superficie_m2,
numero elaborati, menu progetto_rilevazione/spegnimento ecc., con ore = superficie_m2 × ore per m² ed elaborati;
SCIA, CPI e asseverazioni ESCLUSE (riga di testo nelle note, nessuna voce); DPI e divise → lavorazione nuova (es.
dpi_divise) con numero persone, menu articolo (scarpe, giubbotto, divisa…), numero pezzi_per_persona, numero
consegne_anno, con «Fornitura» = persone × pezzi_per_persona × consegne_anno. Sito invariato a parte le guide
info-tit-134, info-ing-47, info-com-80. Prove (14-15/12, copia del database locale con pg_dump/pg_restore, 311 +
316-328 + 329; rifatte il 15/12 dopo la risposta «Sì, da sostituire»): 329-...-PROVA.sql OK (2 bozze, 7 e 19 righe, da «Editor SQL» mai cambiate, nessun prodotto, ogni
formula e condizione passa formula_modello_errore, righe già pulite, solo numero e menu, valori dei menu esistenti,
ogni numero nella formula anche nella condizione, righe dei presidi come sql/320 e nessuna sottoriga, cartello
F001 con cartellonistica <> "si" e rimozione con "si_da_sostituire", risposta «Sì, da sostituire» una volta dopo
«Sì» e accettata dal controllo dell'invio (sql/82), bozza di sql/320
intatta, formule sotto i 500 caratteri, nessun nolo, scrive solo in estintori e cartellonistica,
«partecipanti / max_per_edizione» accettata con quei campi e rifiutata sulla formazione di oggi, ingegnere e
Acquisti non attivano 42501, bozza cambiata = il ROLLBACK trova solo l'altra, titolare attiva le due, la bozza di
sql/320 resta bozza, righe fisse 22023, Acquisti le legge); file rieseguito = «già presente»; ROLLBACK toglie le
bozze intatte e lascia quella cambiata, altri modelli identici (md5), toglie «Sì, da sostituire» solo se nessuna
scheda salvata (progetti, preventivi, posizioni) la usa, altrimenti avvisa e la lascia; test/modelli-presidi.spec.js TUTTO OK
(ingegnere: bozze senza errori, «🧪 Prova» cartelli in fornitura e posa con 2 planimetrie in cornice, sola
fornitura senza posa, sostituzione con rimozione, planimetria su forex, solo stampa, numeri a 0 e scheda vuota
nessuna riga; estintori 10 di cui 2 carrellati con cartellonistica No → 8 + 2 + posa 8 e 2 + 10 cartelli, «Sì» nessun
cartello (sostituzione con ritiro), da integrare con soli carrellati → cartello riga a sé, «Sì, da sostituire» →
cartelli e rimozione dei vecchi, non scritta → cartelli, manutenzione e scheda vuota nessuna riga; valutatore del sito 25 / 12 → 3 e
24 / 12 → 2; Acquisti le apre dal Catalogo senza ✅ Attiva; titolare le attiva; Acquisti genera su 2 schede e salva
15 voci, modello_versione «estintori v2 · cartellonistica v1»; ingegnere: nel motore «Cartellonistica presente» ha
«Sì, da sostituire» dopo «Sì», si salva e riaperta resta scelta, scheda vecchia senza catalogo e testo del PDF
delle schede «Sì, da sostituire»; modelli rimessi com'erano con md5); gli altri test dei modelli TUTTO OK con sql/329 (le bozze restano intatte),
smoke TUTTO OK; NON provati su una copia migrazione-schede, pdf-schede-tecniche, catalogo-lavorazioni e
schede-rischi (scrivono con psql sempre nel database postgres, non leggono SMOKE_DB_NAME: sulla copia falliscono per
questo, non per sql/329); poi sql/312 sulla stessa copia: PROVA OK,
modelli-presidi TUTTO OK. NON fatto il criterio del piano «una formazione per 25 persone con massimo 12 per
edizione genera 3 edizioni» su una scheda vera (mancano i campi: BLOCCATO, domande per Toli).
ROLLBACK: 329-modelli-presidi-cartellonistica-ROLLBACK.sql (editor: delete delle sole bozze ancora intatte; toglie
«Sì, da sostituire» dal menu solo se nessuna scheda salvata la usa).
Dopo sql/340 (F16.31 progettazione: elaborati e consegne; il piano riservava sql/109 e js/59, numeri cambiati da
Erika il 15/12: F16 dal 340, js/59 è già delle notifiche; ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): preparato e provato il 15/12 su una copia del
database locale (PROVA «PROVA sql/340 OK», test/progettazione.spec.js con e senza il file, smoke di titolare,
segreteria e ingegnere, matrice TUTTO OK); in produzione dopo il backup (sql/BACKUP.md), l'ANTEPRIMA e
"CONFERMATO DA TOLI: sql/340"; il file NON ha drop di tabelle né cancellazioni (solo il vincolo
commesse_documenti_cartella_check rifatto con "elaborati"); poi 340-...-REGISTRO-CANCELLAZIONI dall'editor; CONTROLLO
in fondo (atteso colonne 6, tutte_lavori true, rls true, policy 1, funzioni 16, regole_file 3, registro 1,
cancellazioni_registrate 1, interna_negata true, anon false, attivo true, commesse e documenti = anteprima)).
RICHIEDE 07, 26, 29, 67, 71 (tutti eseguiti). ROLLBACK: 340-...-ROLLBACK.sql (editor: drop; cancella le righe di
commesse_documenti della cartella elaborati, i file restano nel bucket).
1) commesse: colonne nuove tipo (text not null default 'lavori', vincolo commesse_tipo_check lavori | progettazione:
tutte le commesse di oggi restano di lavori), incarico_il (date), ingegnere_id (→ utenti, on delete set null),
progettazione_esclusioni (testo; il sito propone SCIA, CPI, asseverazioni e certificazioni CERT.REI/DICH.PROD/
DICH.IMP, diritti dei Vigili del Fuoco), progettazione_impostata_da_nome e _il. Le scrive SOLO
imposta_progettazione_commessa. Altri tipi (F18.1, F18.10, F18.11) si aggiungeranno allo stesso vincolo. La policy
commesse_lettura NON cambia: l'ingegnere continua a non leggere la tabella commesse.
2) commesse_documenti: cartella nuova "elaborati" nel vincolo (percorso <commessa>/elaborati/<file> nel bucket
commesse-documenti). registra_documento_commessa di sql/29 NON cambia (rifiuta "elaborati"): i file degli elaborati
entrano solo da crea_elaborato e allega_file_elaborato, ognuno legato alla sua revisione (documento_id, on delete
restrict); nella cartella documenti della commessa (js/26) il gruppo «📐 Elaborati di progettazione» compare solo se
ha file, senza 🗑️ e non è tra le cartelle del caricamento generico.
3) TABELLA commesse_elaborati: id, commessa_id, codice (maiuscolo, es. TAV-01, REL-01; lettere, numeri, - . / _,
massimo 30), titolo, revisione (0 = R0; > 0 solo con precedente_id), precedente_id, documento_id, stato
da_consegnare | consegnato | osservazioni | approvato, consegnato_il, consegna_modo (pec, email, a_mano, portale,
altro), consegnato_a, consegna_registrata_da_nome, osservazioni_il, osservazioni, osservazioni_registrate_da_nome,
approvato_il, approvato_da (chi approva per il cliente), approvazione_registrata_da_nome, nota, creato_da/_nome/_il,
aggiornato_il; unica (commessa, codice, revisione); vincolo delle date (consegna c'è se e solo se non è
da_consegnare; osservazioni e approvazione non prima della consegna). Giro: R0 da consegnare → consegnato →
osservazioni del cliente → nuova revisione R1 (la R0 resta nello storico) → consegnata → approvata. Solo l'ultima
revisione di un codice va avanti; nuova revisione da consegnato o osservazioni; date non nel futuro (Europe/Rome).
RLS: lettura titolare e segreteria (tutte), ingegnere solo delle commesse di progettazione
(commessa_progettazione); nessun grant di scrittura (solo RPC). Registro delle azioni (trigger trg_registro_azioni,
cancellazioni nel file -REGISTRO-CANCELLAZIONI). Matrice: 10 righe (si in lettura per titolare, informatico,
segreteria; il resto no).
4) RPC (security definer, ruolo con verifica_ruolo, "Entra come" incluso): progettazione_attiva() → true (il sito
capisce che il file c'è); elenco_progettazioni() → jsonb delle commesse di progettazione non annullate con cliente,
incarico, ingegnere, mia, conteggi delle ultime revisioni (titolare, segreteria, ingegnere); dati_progettazione(
commessa) → commessa, elaborati (tutte le revisioni, con nome_file, storage_path, ultima), ingegneri attivi da
scegliere (non all'ingegnere); per l'ingegnere solo commesse di progettazione (altrimenti 42501 «Commessa non
trovata»); imposta_progettazione_commessa(commessa, progettazione, incarico_il, ingegnere_id, esclusioni) SOLO
titolare e segreteria (incarico non nel futuro, ingegnere = utente attivo con ruolo ingegnere; ritorno a lavori solo
senza elaborati; commessa chiusa o annullata solo il titolare); crea_elaborato(commessa, codice, titolo,
precedente_id, storage_path, nome_file, nota) → id (R0 o nuova revisione; file facoltativo: deve esistere nel bucket,
caricato da chi chiama); allega_file_elaborato(elaborato, storage_path, nome_file) → percorso del file vecchio (solo
da consegnare); registra_passo_elaborato(elaborato, passo consegna | osservazioni | approvazione, data, testo, chi,
modo); elimina_elaborato(elaborato) → percorso del file (solo da consegnare, ultima revisione). Titolare, segreteria,
ingegnere; commessa di progettazione, non chiusa né annullata (il titolare sempre). Interne (revocate al sito):
progettazione_controlla_commessa, progettazione_registra_file, progettazione_elaborato_json,
progettazione_stato_testo. Per le policy: commessa_progettazione(text, solo_aperte), elaborato_file_caricabile,
elaborato_file_visibile, elaborato_file_eliminabile.
5) REGOLE DEI FILE nuove su storage.objects (bucket commesse-documenti, solo cartella elaborati; create solo se
storage.objects c'è): commesse_elaborati_caricamento (insert: titolare, segreteria, ingegnere su commesse di
progettazione aperte, il titolare anche chiuse), commesse_elaborati_lettura_ingegnere (select: ingegnere, commesse di
progettazione), commesse_elaborati_eliminazione_ingegnere (delete: ingegnere, suoi file non registrati). Le regole di
sql/29 restano: titolare e segreteria leggono e tolgono come sempre.
SITO: js/164-progettazione.js (nuovo): riquadro #cmd-progettazione nella scheda della commessa (titolare e
segreteria: «📐 Segna come progettazione», «✏️ Dati dell'incarico», elaborati con le revisioni e i bottoni dei passi),
sezione #ing-progettazioni nel cruscotto dell'ingegnere (js/03 la chiama) con la finestra m-progettazione, finestra
m-elaborato per i passi; segno «📐 Progettazione» nell'elenco delle commesse (js/26). Obbligatori solo come avvisi:
file mancante alla consegna = avviso giallo e conferma; incarico senza data = avviso giallo. Senza sql/340: RPC
progettazione_attiva 404, nessun riquadro (provato). Guide: info-ing-48, info-seg-62, info-tit-135. Il giro
controllo → firma → consegna dei documenti finali è F21.5.

Dopo sql/341 (F16.32 casi dei modelli: posa con materiale del cliente, solo fornitura, subappalto, urgenza e
notturno/festivo; il piano riservava sql/110 e js/58, numeri cambiati da Erika: F16 dal 340; ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): preparato
e provato il 15/12 su una copia del database locale con 96, 104, 120, 311 e 316-329 (PROVA «PROVA sql/341 OK»,
test/casi-modelli.spec.js con e senza il file, genera-voci-modello, editor-modelli e i test dei modelli uno alla
volta; rollback con schema identico); in produzione DOPO sql/316 e 319 (il file si ferma da solo se mancano; meglio
dopo 96 e 320), dopo il backup (sql/BACKUP.md), l'ANTEPRIMA e "CONFERMATO DA TOLI: sql/341"; il file NON ha drop né
cancellazioni (anche dal server MCP); CONTROLLO in fondo (atteso colonne 3, voci_fornite 0, casi_scelti 0, trigger
2, attivi true, anon false, tipo_ok «manodopera», revisione_copia true, preventivi, voci e modelli = anteprima).
NESSUNA TABELLA NUOVA: MATRICE INVARIATA; registro delle azioni già su preventivi, preventivi_voci,
modelli_preventivo (nessun -REGISTRO-CANCELLAZIONI). Richiede 07, 67, 71, 146 (ESEGUITO), 316, 319.
1) preventivi_voci.fornito_dal_cliente boolean not null default false (voci di oggi false): materiale fornito dal
cliente. NON duplica commesse_materiale_cliente (sql/146): è il segno sulla voce del preventivo; nella commessa
si riporta con la RPC che c'è già. Trigger trg_preventivi_voci_casi (before insert or update of
fornito_dal_cliente): lo scrivono SOLO commerciale e titolare (ruolo_corrente; altri 42501), dopo l'esito del
cliente solo il titolare; l'editor SQL è libero.
2) preventivi.caso_modello (normale | materiale_cliente | solo_fornitura | subappalto, null = mai scelto) e
preventivi.maggiorazioni_modello text[] (urgenza, notturno, festivo; null = nessuna; ordinate e senza doppioni dal
trigger trg_preventivi_casi, stessi ruoli e regole dopo l'esito). La revisione (sql/131, aggancio sul posto sul
pezzo di sql/316 'tipo_contratto', 'modello_versione') copia le due colonne; le voci le copiava già tutte.
3) modello_preventivo_righe_pulite (sql/319) RISCRITTA identica + chiave facoltativa «tipo» della riga del modello:
materiale | manodopera | capo_tecnico | corretta_posa | dop | servizio (altro 22023 con la riga); salvata solo se
scritta (le righe senza restano identiche). Il ROLLBACK rimette la funzione di sql/319: le righe già salvate con
«tipo» restano (il sito senza il file non lo legge e al primo salvataggio di una bozza lo toglie).
4) RPC casi_modelli_attivi() -> true; materiale_cliente_dal_preventivo(commessa) -> descrizione (senza la nota
«(fornito dal cliente)»), quantità sommata, unità, gia_segnato (stessa descrizione in commesse_materiale_cliente
non tolta): stessi ruoli e controlli di segna_materiale_cliente (controlla_materiale_cliente: titolare, capo
tecnico, rappresentante del cliente; commessa aperta). anon no.
REGOLE: nessuna chiave nuova, si usano quelle di sql/96: maggiorazione_urgenza_perc 50, maggiorazione_notte_perc e
maggiorazione_festivi_perc VUOTE (consulente del lavoro: riga «non calcolata»), coordinamento_subappaltatore 25
(solo informazione). DA CONFERMARE CON TOLI: base delle maggiorazioni = costo e prezzo della manodopera della
soluzione aperta (non i materiali), una voce per maggiorazione nel gruppo «Condizioni dell'offerta»; testo della
clausola del materiale del cliente (DoP prima della posa, garanzia sulla sola posa).
SITO: js/165-casi-modelli.js (nuovo, dopo js/164): in «🧮 Genera voci dal modello» (js/160, agganci typeof) scelta
«Caso dell'offerta» e caselle ⚡ Urgenza, 🌙 Notturno, 📅 Festivo (con la percentuale della regola); la proposta si
ricalcola. Tipo della riga: flag del modello o dalle parole (corretta posa e DiCo = dichiarazione di posa; DoP,
marcatura CE; capo tecnico, direzione; posa, montaggio, installazione, opere murarie, collegamento... = posa; la
categoria del modello). Materiale del cliente: materiali a costo 0 e prezzo 0 «(fornito dal cliente)» con il segno,
voce «Condizioni per il materiale fornito dal cliente…». Solo fornitura: posa e capo tecnico esclusi, voci già
generate proposte ➖ SPUNTATE, dichiarazioni di posa escluse, voce «DoP (dichiarazione di prestazione) e marcatura
CE…». Subappalto: posa a costo e prezzo 0 «(in subappalto: compreso nella voce a corpo)» (quantità intatte: i
giorni di js/137 si calcolano lo stesso), voce «Manodopera di posa in subappalto, a corpo» (manodopera, costo da
scrivere, mai riscritto). Maggiorazioni: «Maggiorazione per lavoro urgente: +50% sulla manodopera» (servizio) con
costo e prezzo = % della manodopera; rigenerando, se cambia, riga «🔁 caso» con costo vecchio → nuovo. Voce già
generata con un altro caso: riga «🔁» (es. da fornito dal cliente a fornito da noi: nota tolta, costo dal catalogo
se c'è il prodotto, prezzo da scrivere). Voci scritte a mano mai toccate. Il caso si salva con 💾 Salva preventivo
(caso_modello, maggiorazioni_modello) e la finestra riparte da lì. Riquadro dell'editor: «Caso dell'offerta» e
avviso giallo «N voci fornite dal cliente: DoP del cliente obbligatoria per la corretta posa» (+ avviso se hanno
costo o prezzo): SOLO avvisi. Editor dei modelli (js/159, js/163): select «Tipo per i casi» su ogni riga (titolare,
ingegnere, Acquisti), nelle modifiche non salvate. Commessa (js/109): nel riquadro «👤 Materiale del cliente» le voci
fornite dal cliente non ancora segnate con «📥 Segna dal preventivo» (segna_materiale_cliente; all'arrivo la DoP come
oggi). Senza sql/341: RPC casi_modelli_attivi 404, nessuna scelta né colonna scritta, finestra identica (provato).
Guide: info-com-81, info-tit-136.

Dopo sql/342 (F16.39 condizioni contrattuali del cliente; il piano riservava sql/117, numero cambiato da Erika: F16
dal 340; decisione E5 di Toli sul reverse charge; ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): preparato e provato il 16/12 su una copia del
database locale con sql/308 (PROVA «PROVA sql/342 OK», test/condizioni-cliente.spec.js con e senza il file,
test fatturazione-segreteria con il file su una copia; ROLLBACK con schema identico; rifatto il 16/12 dopo il
controllo: vendita da DDT esclusa, domanda di conferma solo per le condizioni nuove); in produzione DOPO sql/308,
24, 67, 71, 161 (si ferma da solo se mancano), dopo il backup (sql/BACKUP.md), l'ANTEPRIMA e "CONFERMATO DA TOLI:
sql/342"; il file NON ha drop né cancellazioni; CONTROLLO in fondo (atteso colonne_clienti 16, colonne_preventivi
8, colonne_sedi 2, funzioni 4, trigger 3, per_login 2, interne_negate true, segni/preventivi/sedi usati 0; md5 dei
totali delle fatture uguale prima e dopo). Il ROLLBACK ha drop (lo esegue Erika dall'editor) e si ferma se i campi
nuovi sono già usati (toli.rollback_342 = 'forza' per toglierli lo stesso).
NESSUNA TABELLA NUOVA: MATRICE INVARIATA, nessun -REGISTRO-CANCELLAZIONI. Registro delle azioni: clienti con
trg_registro_clienti_condizioni (update delle colonne nuove); preventivi già con trg_registro_azioni.
1) clienti: tipo_cliente (privato | azienda | impresa_appaltatrice | ente_pubblico), anticipo_default_tipo
(percentuale con anticipo_default_valore 0-100 | nessuno = contratto o SAL), esente_anticipo (+ _da, _da_nome,
_il), affidabile_proposto, affidabile (+ affidabile_approvato_da, _da_nome, _il), codice_ipa, ritenuta_garanzia_pct,
reverse_charge, natura_reverse_charge (N6.1-N6.9). CHECK: reverse charge con la natura, reverse charge e
split_payment mai insieme (clienti_reverse_split_check). Trigger trg_clienti_condizioni (before insert or update,
funzione clienti_condizioni_contrattuali): esente_anticipo e affidabile solo il titolare, affidabile_proposto,
reverse_charge e natura solo segreteria e titolare (ruolo_corrente, «Entra come» compreso; altri 42501; editor
libero); chi e quando li scrive solo il trigger (non falsificabili dal sito). Le altre colonne: chi già modifica
il cliente (RLS di oggi: titolare, segreteria, commerciale, rappresentante sui suoi).
2) Fatture: natura N6.x per riga, dicitura «inversione contabile» con la norma (art. 17 c. 6 lett. a e a-ter fino
al 31/12/2026, poi D.Lgs. 10/2026 art. 64), divieto N6 + split nella bozza e nota di credito ferma per le N6 c'erano
già (sql/308). Nuovo solo il trigger trg_fatture_righe_reverse_charge (before insert su fatture_righe, funzione
fatture_righe_reverse_charge): con l'interruttore toli.fatture_rpc acceso (fattura d'anticipo e finale di sql/46),
fattura in bozza, non nota di credito, senza split, origine diversa da 'vendita' e cliente in reverse charge → riga
senza natura = natura del cliente (IVA 0, totale e rate senza IVA). La vendita semplice da DDT di sql/133 (origine
'vendita', soli beni) resta con IVA: l'inversione dell'art. 17 c. 6 vale per le prestazioni edili (controllo del
16/12). Le righe di salva_bozza_fattura (interruttore
spento) restano come le sceglie chi fattura (il sito propone la natura del cliente nella bozza nuova). Riga N6.x in
una fattura con lo split: 22023 sempre. NESSUNA FUNZIONE DELLE FATTURE RIDEFINITA (salva_bozza_fattura,
emetti_nota_credito, emetti_nota_credito_parziale, emissione_fattura_interna restano di sql/308 e 59).
3) preventivi: cig (10 caratteri), cup (15), determina_estremi, tracciabilita_ok, durc_ok, lavoro_pubblico,
subappalto_autorizzato, ritenuta_garanzia_pct. RPC salva_condizioni_preventivo(preventivo, dati jsonb) (security
definer, search_path public come sql/46 perché i trigger di preventivi chiamano get_user_role senza schema):
titolare, segreteria, commerciale, rappresentante del preventivo o del cliente o seguito dal capo (sql/161); anche
dopo l'esito; CIG e CUP ripuliti (maiuscole, senza spazi). accetta_preventivo NON cambia: «obbligatori» = solo avvisi
nel sito (decisione di Erika del 03/12).
4) sedi_cliente: committente_fatturazione_id (cliente che paga il servizio della sede, diverso dal cliente della
sede, on delete set null) e divieto_contatto_diretto. Scrive chi già modifica le sedi (RLS di oggi).
5) RPC condizioni_contrattuali_attive() -> true. anon no.
SITO: js/166-condizioni-cliente.js (nuovo, dopo js/165). Finestra del cliente (scheda Fatturazione): riquadro
«📑 Condizioni contrattuali» (tipo, anticipo di solito, codice IPA, ritenuta a garanzia; esente e affidabile accesi
solo per il titolare, proposto per segreteria e titolare; reverse charge con la natura solo segreteria e titolare:
spegne la spunta split payment). Scheda del cliente: riquadro delle condizioni, avviso rosso «Niente contatto
commerciale diretto», «🧾 Committente di fatturazione» sotto ogni sede (finestra m-committente-sede). «Accettato
dal cliente» (js/18h): anticipo proposto dal cliente se Acquisti non l'ha indicato (ente pubblico, esente o nessuno
= No; percentuale = Sì con la %), riquadro «📑 Condizioni del cliente» con CIG, CUP, determina/MePA, tracciabilità,
DURC (ente pubblico o dati già scritti) e per l'impresa appaltatrice lavoro pubblico, subappalto autorizzato,
ritenuta a garanzia; avvisi gialli (CIG dell'ente, DURC, tracciabilità, subappalto) con alla conferma «Accettare
lo stesso?» SOLO per ente pubblico e impresa appaltatrice; P.IVA o C.F. e SDI o PEC mancanti = riga gialla «Da
completare» per tutti, senza domanda (cliente senza tipo: accettazione come oggi, controllo del 16/12); i dati con salva_condizioni_preventivo prima di accetta_preventivo. Fatture: bozza
nuova del cliente in reverse charge con la natura già scelta in «IVA delle righe» (js/132), spunta split spenta con
l'inversione; emissione d'anticipo e finale (js/44) con totale e rate senza IVA, avviso e somma delle rate «(senza IVA:
inversione contabile)» al posto di «(IVA compresa)» (aggancio su aggiornaEmissione). PDF: dicitura di js/132
(sql/308), invariata. Senza sql/342: RPC condizioni_contrattuali_attive 404, nessun riquadro (provato).
NON FATTO (da decidere con Toli/Erika): condizioni del cliente stampate da sole in condizioni_pagamento del PDF del
preventivo (resta il testo di Acquisti) e proposta dell'anticipo nell'editor di Acquisti (flusso di Acquisti
invariato); «cliente affidabile» senza effetti sui passaggi; SAL dell'appaltatore; export Aruba (F23.6/CA.10, la
natura N6.x è già per riga). Guide: info-seg-63, info-rap-62, info-tit-137.

Dopo sql/343 (Elimina commessa, solo titolare e informatico; richiesta di Erika del 16/12, lavoro [Interfaccia];
ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): preparato e provato il 16/12 su una copia del database locale (343-...-PROVA.sql come supabase_admin:
«PROVA sql/343 OK», 52 ok; ROLLBACK provato, riesecuzione dopo il rollback provata, regole dei file provate su
uno storage finto; test/elimina-commessa.spec.js con e senza il file; smoke TUTTO OK con e senza); in produzione
DOPO 26, 28, 29, 30, 46, 67, 71 (si ferma da solo se mancano o se già eseguito), dopo il backup (sql/BACKUP.md),
l'ANTEPRIMA in fondo al file e "CONFERMATO DA TOLI: sql/343". Il file crea funzioni e regole dello storage e non
cancella dati da solo, ma serve a cancellarli: lo esegue Erika dall'editor SQL. CONTROLLO in fondo (atteso
funzioni 6, per_login 4, interne_negate true, anon_negato true, regole_file 2, commesse uguale a prima).
Il ROLLBACK ha drop (dall'editor): toglie funzioni e regole; le commesse già eliminate NON tornano (solo dal
backup), le righe del registro restano.
NESSUNA TABELLA NUOVA: MATRICE INVARIATA, nessun -REGISTRO-CANCELLAZIONI.
1) anteprima_elimina_commessa(commessa) jsonb e elimina_commessa(commessa, conferma) jsonb: security definer,
search_path public, verifica_ruolo('titolare') (titolare e informatico, «Entra come» compreso; altri 42501 anche
da console; anon senza grant). La conferma è il codice della commessa (maiuscole e spazi ignorati, altrimenti
22023). Si FERMA (55000, con l'elenco, niente cancellato) se: fatture non in bozza o con numero collegate alla
commessa o ai suoi DDT; bozze toccate (anche di altre commesse) con pagamenti, righe RiBa o solleciti; ordini ai fornitori con fatture passive
abbinate (solo se c'è fatture_ordini_abbinati() della Cassa, sql/334); SAL dei subappaltatori. Altrimenti, in una
sola transazione: riga nel registro_azioni PRIMA di cancellare (tabella commesse, azione cancellazione,
funzione elimina_commessa, prima = commessa + conteggi + numero di file; chi, nome, ruolo reale, «Entra come»),
poi cancella in ordine figli → padri 44 passi (elenco in elimina_commessa_tabelle(): subappalto, link di
caricamento, firme, verbali, POS, posizioni, ispezioni, differenze, lavori extra, fine lavori, richieste di
integrazione, fatture in bozza della commessa e quelle senza commessa con righe SOLO dei suoi DDT (intere), righe
dei suoi DDT dalle ALTRE bozze (di altre commesse o vendite con righe miste: la bozza e le altre righe restano,
totali rifatti da trg_fatture_aggrega_totali; correzione del controllo del 16/12), DDT, resi, voci e ordini ai fornitori,
elaborati, fermi, giornale e ore, lavorazioni, squadra, fasi, faldone, kit, materiale del cliente, sospensioni,
formulari dei rifiuti, decisioni sull'anticipo, storico, documenti) e la commessa; tabelle che mancano saltate.
Avvisi aperti della commessa e delle sue righe = 'annullato', scadenze aperte = 'chiusa' («Commessa X eliminata»);
eventi di sicurezza tenuti con commessa_id vuoto (on delete set null); domande e registri lasciati com'erano. Una
tabella nuova collegata alla commessa e non in elenco = 23503 con il nome, niente cancellato. Il preventivo resta
«accettato» senza commessa. Restituisce righe cancellate e percorsi dei file (bucket commesse-documenti).
2) elimina_commessa_analisi e elimina_commessa_tabelle: interne, negate a authenticated.
3) Storage, bucket commesse-documenti: regole commesse_documenti_lettura_commessa_eliminata (select) e
commesse_documenti_eliminazione_commessa_eliminata (delete) per ruolo_corrente() = 'titolare' sui file
'<id>/...' di una commessa che non c'è più e che ha la riga elimina_commessa nel registro (funzione
file_commessa_eliminata). Le regole di sql/29 non bastano (vogliono la commessa esistente).
4) elimina_commessa_attiva() -> true. anon no.
SITO: js/167-elimina-commessa.js (nuovo, dopo js/166). In fondo alla scheda della commessa (div cmd-elimina,
staccato da una riga tratteggiata) bottone rosso «🗑️ Elimina commessa» solo per ROLE titolare (anche
l'informatico). Finestra m-elimina-commessa: conteggi di cosa verrà cancellato («Fatture in bozza» = cancellate
intere; riga a parte «Righe tolte da bozze di altre commesse: N (bozza del cliente …, commessa …)» da
bozze_altre_commesse dell'anteprima), «N file fuori dalla cartella della commessa restano nello storage»
(file_fuori_cartella: non si toccano, domanda per Toli), preventivo che resta «Accettato»,
avviso «Non si torna indietro», campo del codice: «Elimina definitivamente» acceso solo con il codice giusto. Con
fatture emesse: niente conferma, l'elenco delle fatture e «✕ Annulla commessa» (apre Stato e storico, F18.25).
Dopo l'eliminazione il sito toglie i file della cartella (elenco della funzione + cartelle dello storage); file non
tolti = solo un avviso. Senza sql/343: RPC elimina_commessa_attiva 404, nessun bottone (provato).
NON FATTO (da decidere con Toli/Erika): rifare la commessa dal preventivo rimasto «accettato» (oggi nessun
bottone: la commessa nasce solo al passaggio ad accettato; proposta: RPC con crea_commessa_per_preventivo e un
bottone del titolare); SAL dei subappaltatori trattati come blocco; formulari dei rifiuti cancellati con la
commessa (registro di legge: da confermare); domande sulla commessa lasciate aperte. Guida: info-tit-138.

Dopo sql/344 (F20.15 varianti in cantiere = nuova revisione del preventivo da far firmare; decisioni di Toli E6 e
D14, scelte di Erika del 03/12; il piano riservava sql/228, numero cambiato da Erika; ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): preparato e
provato il 16/12 su una copia del database locale (344-...-PROVA.sql come supabase_admin: «PROVA sql/344 OK», 56
ok; correzione del 16/12 dopo il controllo: annullo dell'accredito sulla R0 superata, sezione 10b; ROLLBACK con
lo schema identico a prima, pg_dump -s confrontato; riesecuzione dopo il rollback
provata; il file si ferma da solo se già eseguito); in produzione dopo il backup (sql/BACKUP.md), l'ANTEPRIMA
(pezzi 1, 1, 1, 1, 1 e pezzi_catena '1, 1, 1, 1, 1') e "CONFERMATO DA TOLI: sql/344"; il file NON ha drop né cancellazioni; CONTROLLO in fondo
(atteso colonne 5, versioni 1, varianti 0, trigger 2, agganci 8, attive true, anon false, fattura_uguale true);
richiede 07, 22, 26, 38, 39, 65, 67, 131 (176 facoltativo). Nessuna tabella nuova: matrice invariata, nessun
-REGISTRO-CANCELLAZIONI. COLONNE NUOVE preventivi.variante_commessa_id (SENZA FK: una seconda relazione commesse-preventivi rende ambigue le
letture del sito commesse?select=...,preventivi(...), PGRST201),
variante_motivo (fino a 1000, facoltativo), variante_differenza_id (differenza di sql/176, senza FK);
commesse.versione (1-999, default 1) e versione_il. Le scrive solo il database: trigger NUOVI
trg_preventivi_variante (BEFORE INSERT OR UPDATE, preventivi_variante: dati della variante 42501 per gli utenti del
sito fuori dalle RPC; alla FIRMA della variante, dopo i controlli dell'esito di trg_preventivi_esito, la commessa
resta la stessa e punta alla revisione, importo_imponibile = totale della revisione, versione + 1; il preventivo di
prima è SUPERATO con sostituito_da come F18.2, nessuno stato nuovo; offerte dei fornitori spostate; l'AFTER
trg_preventivi_crea_commessa trova la commessa già collegata e non ne crea; avvisi variante_firmata al capo tecnico
e ad Acquisti; rifiutata o scaduta: variante_rifiutata al capo tecnico) e trg_commesse_variante (BEFORE INSERT OR
UPDATE OF preventivo_id, versione, versione_il: 42501 fuori dalla variante, editor SQL libero). RPC
nuova_variante_preventivo(commessa, motivo, differenza) (commerciale qualunque e titolare; commessa non chiusa né
annullata, preventivo accettato, una variante in corso alla volta, 22023): chiama nuova_revisione_preventivo con il
segno toli.variante_preventivo, revisione in BOZZA con voci e condizioni copiate, R = più alta della famiglia + 1,
senza anticipo; il preventivo della commessa resta accettato e non superato, offerte ferme; avvisi
variante_in_corso (capo tecnico «NON eseguire», rappresentante del preventivo). chiedi_variante_preventivo(commessa,
motivo, differenza) (capo tecnico, rappresentante delle sue commesse, titolare: avviso variante_chiesta ad Acquisti
del preventivo o al ruolo). varianti_commessa(commessa) (titolare, segreteria, capo tecnico, Acquisti, ingegnere,
rappresentante delle sue commesse; tecnico 42501): versione, varianti con stato, motivo, in_attesa (= NON eseguire),
voci nuove/cambiate e tolte SENZA prezzi (confronto descrizione, unità, quantità con il preventivo della commessa o,
per le firmate, con quello che hanno superato), totale e differenza solo a titolare, Acquisti, rappresentante.
varianti_preventivo_attive(). Interne senza permessi: preventivi_catena_variante, anticipo_catena_variante,
variante_commessa_visibile, avviso_variante, variante_in_corso. AGGANCI SUL POSTO (il ROLLBACK toglie solo i pezzi
«sql/344»): nuova_revisione_preventivo (sql/131; pezzi diversi da quelli di 311/316/341: stato 'accettato' solo
con il segno, Acquisti non autore con il segno, copia delle 3 colonne della variante, così la revisione di una
variante prima della firma resta variante), preventivi_blocca_3k_rappresentante (D14: per una variante i 3.000 €
sulla DIFFERENZA rispetto al preventivo della commessa), calcolo_fattura_finale_commessa (sql/39: importo della
revisione accettata, anticipo = somma delle fatture d'anticipo della catena delle varianti; senza varianti
identico, controllo fattura_uguale); annullo dell'accredito lungo la catena (correzione del 16/12: firmata la
variante, la commessa sta sulla revisione ma l'anticipo resta sulla R0): anteprima_annulla_accredito,
annulla_accredito_anticipo (sql/150), preventivi_annulla_commessa e preventivi_riattiva_commessa (sql/26) cercano la
commessa con preventivi_catena_variante (la commessa il cui preventivo ha nella catena quello dell'anticipo), così
annullare l'accredito della R0 annulla la commessa della variante e un nuovo accredito la riattiva (sulla revisione,
versione invariata); crea_commessa_per_preventivo non crea commesse per un preventivo superato da una variante (già
nella catena di una commessa: nessuna seconda commessa). Senza varianti la catena è il preventivo stesso: identico
a prima. NON cambiano: accetta_preventivo, rifiuta_preventivo,
scheda_cantiere_commessa (legge la commessa: v1 fino alla firma, poi v2), lavori extra di sql/38/56. Margine F16.1
ricontrollato come sempre al PDF e all'invio (controllo_margine della R0). Sito js/168-varianti-preventivo.js (dopo
js/167): azione «🔁 Variante (nuova revisione del preventivo)» nel Cosa puoi fare della commessa (commerciale,
titolare: crea; capo tecnico, rappresentante: chiede), finestra m-variante (motivo facoltativo: conferma se vuoto),
riquadro «🔁 Varianti» in #cmd-varianti (js/32, dopo le differenze) con avviso rosso «Variante n. X: NON eseguire»
in #cmd-varianti-avviso (cima della scheda Cantiere), in breve in #cmd-varianti-compatto («Commessa e documenti»),
bollino v2 sulle lavorazioni (js/32 data-versione-commessa), proposta «Variante = nuova revisione del preventivo» nel
box Lavori extra e nella finestra m-lavoro-extra (js/36, «Registra lavoro extra» invariato: scelta di Erika),
bottone «🔁 Variante» sulle differenze dal cantiere con decisione variante_cliente o extra da decidere (avvolge
htmlDifferenza di js/127), riquadro pvd-variante nella scheda del preventivo (avvolge openPreventivoDetail); sul preventivo superato da una
variante firmata «Superato dalla variante n. N (preventivo n. X): commessa …» al posto di «l'esito si registra sulla
revisione» di js/88 e di «Nessuna commessa collegata» di js/18i (avvolge aggiungiCommessaAiPreventivi e
htmlCommessaPreventivo); js/32 «(con le varianti firmate dal cliente)» solo con sql/344. Test
test/varianti-preventivo.spec.js (storage.objects finta solo se manca, con owner_id e metadata, tolta alla fine:
dopo il test passano differenze-cantiere, fine-lavori, checklist-posa). Tipi di
avviso variante_in_corso, variante_chiesta, variante_firmata, variante_rifiutata. Senza sql/344: RPC
varianti_preventivo_attive 404, nulla di nuovo. NON FATTO: firma su schermo (F16.47 esclusa dal piano: solo PDF
firmato), stato 'superato' (scelta di Erika in F18.2: sostituito_da), F18.6 copia congelata con tabelle e F18.7
lista d'impatto normativa (la versione è commesse.versione e il cantiere legge la commessa), voci della variante
nel SAL; lo sconto del rappresentante sulle voci non passa alla revisione (come F18.2: si rimette). Guide
info-com-82, info-rap-63, info-ct-66, info-tit-139.
ROLLBACK: 344-...-ROLLBACK.sql (editor: drop). Le commesse con variante firmata restano sulla revisione; le varianti
in corso vanno rifiutate o cancellate prima (query nel file).

Dopo sql/345 (F21.1 firmatari abilitati; la scheda della task riservava sql/183, numero cambiato da Erika: la
numerazione F è arrivata a 344; decisioni di Toli D13 ed E1, scelta di Erika: nessun blocco, solo avvisi; DA
ESEGUIRE: preparato e provato il 16/12 su una copia del database locale (345-...-PROVA.sql come supabase_admin:
«PROVA sql/345 OK», 37 ok; ROLLBACK con lo schema identico a prima, pg_dump -s confrontato; matrice dei permessi
TUTTO OK sulla copia); in produzione dopo il backup (sql/BACKUP.md), l'ANTEPRIMA (gia_eseguito false, prerequisiti
true) e "CONFERMATO DA TOLI: sql/345"; il file NON ha drop né cancellazioni; poi 345-...-REGISTRO-CANCELLAZIONI
dall'editor; CONTROLLO in fondo (atteso rls true, policy 1, funzioni 3, registro 1, cancellazioni_registrate 1, anon
false, scrittura_diretta false, attivo true, righe 0); richiede 07, 67 e nome_utente_corrente() (si ferma da solo).
TABELLA NUOVA firmatari_abilitati: id, utente_id (FK utenti, on delete restrict), tipo_documento
(dichiarazione_posa = corretta messa in opera di js/37, dichiarazione_conformita = DM 37/08, pos), abilitazione
(3-300 caratteri, es. «Responsabile tecnico DM 37/08, lettere a, b, g»), scadenza (vuota = senza scadenza),
principale (true = il nome che si propone; false = firmatario ALTERNATIVO, un secondo abilitato per lo stesso
documento, NON un sostituto di ruolo: D13), nota (fino a 500), creato_il, aggiornato_il, aggiornato_da_nome. Una
persona una volta per tipo (unique utente_id, tipo_documento), un solo principale per tipo (indice unico parziale).
RLS: firmatari_abilitati_lettura (select: ruolo_corrente() titolare, segreteria, capo_tecnico; informatico =
titolare; "Entra come" un altro ruolo = quel ruolo); nessun grant di insert, update, delete ad authenticated. RPC
(security definer, verifica_ruolo('titolare'): gli altri ruoli 42501 anche da console):
salva_firmatario_abilitato(id o null, utente, tipo, abilitazione, scadenza, principale, nota) → id (persona attiva,
tipo valido, abilitazione di almeno 3 caratteri: 22023; doppione persona/tipo 23505; un nuovo principale fa
diventare alternativo il precedente dello stesso tipo; la scadenza nel passato si può scrivere: il sito avvisa),
togli_firmatario_abilitato(id) (P0002 se non c'è), firmatari_abilitati_attiva(). Registro delle azioni:
trg_registro_azioni (escluso aggiornato_il), cancellazioni nel -REGISTRO-CANCELLAZIONI. Matrice: 10 righe
(lettura si per titolare, informatico, segreteria, capo_tecnico; scrittura no per tutti: solo RPC). Sito
js/169-firmatari-abilitati.js (dopo js/168): riquadro «✍️ Firmatari abilitati» in Impostazioni > Team
(#si-firmatari-card, solo titolare, loadTeam di js/10 chiama mostraFirmatariAbilitati) con avvisi gialli per le
abilitazioni scadute o in scadenza (30 giorni), finestra m-firmatario-abilitato; firmatarioPerDocumento(tipo) per
chi prepara i documenti (titolare, segreteria, capo tecnico): nome del principale valido, altrimenti del primo
alternativo valido, avvisi gialli (nessuno registrato, scaduto, disattivato, in scadenza). js/37: la dichiarazione
di corretta messa in opera propone il responsabile tecnico (#dmo-responsabile, nota #dmo-responsabile-nota) e
mette gli avvisi «✍️» in #dmo-avvisi; il nome si cambia sempre a mano, nessun blocco. POS (js/116) NON toccato: usa
ancora il datore di lavoro di Impostazioni > Figure della sicurezza (da decidere). Senza sql/345: nessun riquadro,
nome vuoto come prima (solo il 404 di rpc/firmatari_abilitati_attiva per titolare e per chi apre la dichiarazione).
Test test/firmatari-abilitati.spec.js (titolare, informatico, segreteria, tecnico da console; con e senza sql/345).
Guide info-tit-140 e info-seg-13. ROLLBACK: 345-...-ROLLBACK.sql (editor: drop; i firmatari registrati si perdono,
anteprima nel file).

Dopo sql/346 (F21.2 modelli PDF corretta posa e DiCo: lettura per l'ingegnere e testi del modello della DiCo; ESEGUITO in produzione il 18/12/2026 dall'editor
(backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): preparato e provato il 16/12 su una copia del database locale con sql/345 (346-...-PROVA.sql come
supabase_admin: «PROVA sql/346 OK»; ROLLBACK e riesecuzione provati; test/dichiarazioni-pdf.spec.js TUTTO OK con e
senza il file); in produzione dopo il backup (sql/BACKUP.md), l'ANTEPRIMA (gia_eseguito false, prerequisiti true,
modello_dico 0) e "CONFERMATO DA TOLI: sql/346"; il file NON ha drop né cancellazioni (va bene il server MCP); niente
-REGISTRO-CANCELLAZIONI (nessuna tabella nuova); CONTROLLO in fondo (atteso funzioni 3, anon false, attivo true,
modello_dico 1, revisione 1); richiede 07, 28, 29, 33, 34, 145, 171 (si ferma senza); 98, 159, 174, 176, 345 facoltativi
(le parti mancanti si saltano). NESSUNA TABELLA NUOVA, nessuna regola RLS cambiata, matrice dei permessi invariata.
RPC (security definer, verifica_ruolo('titolare', 'segreteria', 'ingegnere'): gli altri ruoli 42501 anche da console;
anon nessun permesso): dichiarazioni_ingegnere_attive() (true = il file c'è), dichiarazioni_commesse_elenco()
(commesse in fine_lavori o chiusa con codice, titolo, cliente, stato, data di fine lavori e documenti finali che
servono dal catalogo, corretta_posa e dico_37_08), dichiarazioni_dati_commessa(commessa) (solo con la commessa in
fine_lavori o chiusa, 22023 altrimenti; SENZA PREZZI: commessa, cliente, sede, progetto, nomi degli allegati del
progetto, schede di rilievo con i dati, voci del preventivo accettato senza prezzo, ordini con le righe (lotto,
posizione_codice, dop_documento_id, senza prezzo), posizioni_cantiere_dati di sql/171, posa_dati di sql/174,
differenze di sql/176, nomi dei documenti della commessa, firmatari abilitati di sql/345 (null senza il file: il
sito non propone nomi), documenti dell'impresa abilitazione_dm37 e visura_camerale di sql/159). L'ingegnere NON legge
le commesse direttamente (RLS invariata) e non apre i file: le foto della checklist nel suo PDF sono elencate per
nome. Modello 'dico_37_08' in modelli_pdf (sql/98), se non c'è: testi impresa_settore, impresa_registro (vuoto: lo
scrive il titolare), impresa_albo, dichiarante_qualita, dichiara, componenti, controllo, declina, nota_scia (la
stessa frase della corretta posa, TESTO_NOTA_SCIA) = TESTI_DICO di js/37, 9 testi, DA VERIFICARE con il
consulente o con Toli; dopo un ROLLBACK la riga resta non attiva e la riesecuzione la rimette attiva. Sito: js/37
(caricaDichiarazioniIngegnere, apriDichiarazioneIngegnere: riquadro #ing-dichiarazioni nella pagina «📜
Certificati», avvolge loadCertificatiIngegnere di js/18d), js/169 (propostaFirmatarioDaRighe). Senza sql/346:
l'ingegnere non vede il riquadro (solo il 404 di rpc/dichiarazioni_ingegnere_attive), la DiCo usa i testi
predefiniti del sito (iscrizione al registro «manca»), segreteria e titolare preparano i due PDF come con il file.
Test test/dichiarazioni-pdf.spec.js. ATTENZIONE: il traguardo «il PDF di 10 porte esce senza scrivere niente a
mano» richiede ANCHE sql/345 (firmatari abilitati): senza 345 il responsabile tecnico non si propone e nel PDF della
corretta posa resta «Nome e cognome» da scrivere a mano (il test lo scrive come NOTA). Guide info-tit-141,
info-seg-64, info-ing-49. ROLLBACK:
346-...-ROLLBACK.sql (editor: drop delle 3 funzioni, modello della DiCo non attivo; nessun dato perso).

Dopo sql/347 (F21.3 dichiarazione del subappaltatore; la scheda della task riservava sql/184, numero cambiato da
Erika: la numerazione F è arrivata a 346; decisione E1 di Toli, regola di Erika: nessun blocco, solo avviso giallo e
conferma; ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): preparato e provato il 16/12 su una copia del database locale (347-...-PROVA.sql come
supabase_admin: «PROVA sql/347 OK», 61 ok, due volte di fila; ROLLBACK con lo schema identico a prima, pg_dump -s
confrontato; riesecuzione provata; matrice dei permessi TUTTO OK sulla copia); in produzione dopo il backup
(sql/BACKUP.md), l'ANTEPRIMA (gia_eseguito false, prerequisiti true) e "CONFERMATO DA TOLI: sql/347"; il file NON ha
drop né cancellazioni (va bene il server MCP); poi 347-...-REGISTRO-CANCELLAZIONI dall'editor; CONTROLLO in fondo
(atteso rls true, policy 1, funzioni 8, registro 1, cancellazioni_registrate 1, anon false, scrittura_diretta false,
interna_chiusa true, storage 1, attivo true, righe 0); richiede 07, 29, 67, 149, nome_utente_corrente() e
utente_effettivo() (si ferma da solo).
TABELLA NUOVA dichiarazioni_subappaltatore: id, commessa_id (FK commesse, on delete cascade), subappaltatore_id (FK
subappaltatori, on delete restrict), subappaltatore_nome (copiato dall'ordine), documento_id (FK commesse_documenti
della cartella chiusura, on delete set null: documento tolto = «mancante»), stato caricata | approvata | da_rifare,
caricata_da/_nome/_il, approvata_da/_nome/_il, nota_approvazione, da_rifare_motivo/_da_nome/_il, creato_il,
aggiornato_il; una per commessa e subappaltatore (unique). RLS: dichiarazioni_subappaltatore_lettura (select:
ruolo_corrente() titolare, segreteria, ingegnere; informatico = titolare); nessun grant di insert, update, delete ad
authenticated. Registro delle azioni: trg_registro_azioni (escluso aggiornato_il), cancellazioni nel
-REGISTRO-CANCELLAZIONI. Matrice: 10 righe. RPC (security definer, search_path vuoto, verifica_ruolo: gli altri ruoli
42501 anche da console; anon nessun permesso): dichiarazioni_subappaltatore_attiva(),
dichiarazioni_subappaltatore_commessa(commessa) (titolare, segreteria, ingegnere e Acquisti = commerciale, che la
legge per l'avviso del saldo, senza il percorso del file: per subappaltatore con ordini non annullati, ordini con %
del SAL, serve = commessa in fine_lavori o chiusa oppure un ordine chiuso, stato mancante | caricata | approvata |
da_rifare con chi e quando), dichiarazioni_subappaltatore_da_fare() (titolare, segreteria, ingegnere: quelle che
servono e non sono approvate, con codice, titolo e cliente della commessa: l'ingegnere non legge le commesse),
registra_dichiarazione_subappaltatore(commessa, subappaltatore, documento) (titolare, segreteria: file della cartella
chiusura della stessa commessa, subappaltatore con un ordine, 22023 altrimenti; un file nuovo sostituisce il
precedente e torna «caricata», approvazione tolta), approva_dichiarazione_subappaltatore(id, nota) (titolare,
ingegnere: solo «caricata» con il file, 22023 altrimenti), dichiarazione_subappaltatore_da_rifare(id, motivo)
(titolare, ingegnere: motivo di almeno 3 caratteri). Interne: dichiarazioni_subappaltatore_righe (nessun permesso al
sito) e file_dichiarazione_subappaltatore(percorso) (vero/falso, per la regola dello Storage). REGOLA NUOVA dello
Storage dichiarazioni_subappaltatore_lettura_ingegnere (select su storage.objects, bucket commesse-documenti, ruolo
ingegnere, solo i file collegati a una dichiarazione: creata solo se storage.objects esiste, il locale non lo ha:
in produzione va provata aprendo un file da ingegnere). NESSUN BLOCCO: registra_sal_subappalto (sql/149) NON cambia;
fatture_fornitori e la Cassa (sql/306, CA.7) NON si toccano. Sito js/170-dichiarazione-subappaltatore.js (dopo
js/169; avvolge caricaOrdiniSubappaltoCommessa, apriSalSubappalto, anteprimaSalSubappalto, salvaSalSubappalto di js/111
(già avvolte da js/129) e loadCertificatiIngegnere; js/00: intestazionePdfToli accetta opz.azienda e il motore usa
dati.intestazione, senza resta TOLI FIRE come prima): riquadro «📝 Dichiarazioni dei subappaltatori» in fondo al
riquadro degli ordini ai subappaltatori della commessa (titolare, segreteria; Acquisti NON lo vede: lavora come oggi)
con «📄 Modello da mandare» (motore dei PDF, modello 'dichiarazione_subappaltatore', intestazione del subappaltatore,
testi TESTI_DICH_SUBAPPALTATORE DA VERIFICARE, nessuna riga in modelli_pdf), «✉️ Scrivi al subappaltatore» (mailto),
«📤 Carica la firmata» (PDF o .p7m in <commessa>/chiusura/, registra_documento_commessa, poi
registra_dichiarazione_subappaltatore), riga gialla «Dichiarazione del subappaltatore mancante»; ingegnere: riquadro
#ing-dich-sub «📝 Dichiarazioni dei subappaltatori da controllare» in «📜 Certificati» con «📄 Apri», «✓ Controllata»,
«↩️ Da rifare»; il titolare controlla dalla commessa. SALDO = SAL del 100% (js/111): senza dichiarazione approvata
avviso giallo #msal-dich-sub e conferma «… Pagare lo stesso?» (no = SAL non registrato). Cosa tocca a me: segreteria
'dichiarazioni-subappaltatore' («Dichiarazione del subappaltatore mancante», mancanti e da rifare, finestra
m-dich-sub con «📁 Apri la commessa»), ingegnere 'dichiarazioni-subappaltatore-controllo'. Il link di caricamento di
F20.14 NON si usa (solo foto per posizione). Approvazione di F19.13 (documenti_firme) NON usata: approva solo il
titolare e il tipo è pos | dichiarazione_posa (cambiarlo = stravolgere sql/164). Senza sql/347: nulla di nuovo (solo il
404 di rpc/dichiarazioni_subappaltatore_attiva). Test test/dichiarazione-subappaltatore.spec.js (Acquisti, segreteria,
ingegnere, tecnico, capo tecnico e rappresentante da console; con e senza sql/347). Guide info-seg-65, info-ing-50,
info-tit-142. ROLLBACK: 347-...-ROLLBACK.sql (editor: drop della tabella, delle funzioni e della regola dello
Storage; si perde chi ha caricato e approvato, i file restano in Chiusura; anteprima nel file).

Dopo sql/349 (caricamenti CSV dei presidi e import per i tecnici, richieste di Erika del 17/12, rivisto lo stesso
giorno dopo il controllo indipendente; la parte del tecnico è TEMPORANEA: più avanti l'import torna solo al capo
tecnico e al suo sostituto. ESEGUITO in produzione il 17/12/2026 (backup pre349, file principale e -REGISTRO-CANCELLAZIONI dall editor, controllo 12 righe true); preparato e provato il 17/12 su una copia del database locale; prerequisiti
07, 67, 71, 255, 257, tutti in produzione (si ferma da solo se mancano; «già eseguito» se import_presidi c'è). Il file
contiene «delete from» (dentro la RPC di sostituzione): lo esegue Erika dall'editor SQL dopo il backup (sql/BACKUP.md)
e "CONFERMATO DA TOLI: sql/349", poi 349-...-REGISTRO-CANCELLAZIONI.sql; Claude lancia il controllo controllo_349 in
fondo al file: 12 righe, tutte true).
TABELLA NUOVA import_presidi (un caricamento = un import CSV di una sede): cliente_id e sede_id (on delete cascade),
tipologia (quella scelta nella finestra, 'manichetta' per le sole manichette), tabella ('schede_presidi' o
'schede_manichette'), anno, ciclo (gennaio_luglio/febbraio_agosto), semestre, nome_file, righe, creato_da/_il,
modificato_da/_il, sostituzioni. RLS: lettura e inserimento a titolare e capo tecnico (creato_da = chi inserisce,
sede del cliente), nessuna modifica né cancellazione dal sito (le fanno solo le RPC). Registro delle azioni:
trg_registro_azioni (inserimento e modifica; con -REGISTRO-CANCELLAZIONI anche cancellazione).
COLONNE NUOVE: schede_presidi/schede_manichette.import_id (FK import_presidi, on delete set null) e import_usata
(boolean, default false); impianti.import_id (il caricamento che ha CREATO il presidio; FK on delete set null); indici
parziali. Non modificabili dal sito (nessun grant di colonna). TRIGGER trg_scheda_import_presidi (prima di inserimento
e modifica, sulle due tabelle delle schede, per TUTTI i ruoli): all'inserimento un import_id deve essere un
caricamento della stessa sede e dello stesso cliente del presidio e della tabella giusta (errore 22023 «Caricamento non
valido per questo presidio»); alla modifica, fuori dalle RPC, import_id resta quello di prima e import_usata diventa
true (la scheda è stata usata dopo l'import). trg_impianto_import_presidi fa lo stesso controllo su impianti.import_id.
Le RPC si riconoscono con la variabile di transazione toli.import_presidi_rpc (set_config locale, non impostabile da
PostgREST): così cambiare il periodo non segna le schede come usate.
«Usata» (scheda_import_usata): import_usata, oppure tecnico_id, oppure (manichette) salvataggio_id, oppure precedente
di un'altra scheda. Le schede di un caricamento sono solo quelle il cui presidio è nella sede e nel cliente del
caricamento (schede_del_caricamento): una scheda di un'altra sede con quell'import_id non viene mai toccata.
RPC (security definer, ruoli in import_presidi_ruolo_ammesso: titolare, capo tecnico; tecnico solo con la parte
temporanea; il tecnico lavora su TUTTI i caricamenti, anche di altri, decisione di Erika del 17/12):
import_presidi_caricamenti_attivo() (il sito la chiama una volta per sapere se il file c'è);
caricamenti_import_presidi(sede) (elenco con schede presenti e quante usate); cambia_periodo_import_presidi(caricamento,
anno, gruppo, semestre): blocca il caricamento e le sue schede (for update), sposta tutte le schede e, decisione di
Erika «Sì, anche i presidi», anno_manutenzione e ciclo_manutenzione dei presidi CREATI da quel caricamento (impianti
con quell'import_id; i presidi che c'erano già non si toccano; ogni campo cambiato nel registro delle azioni); periodo
già occupato (anche per le manichette, controllo per presidio e periodo): 23505, niente cambia. Manichette: cambia
solo il periodo di riferimento (dati e chiave_import), data_intervento resta quella del file perché è la data vera del
controllo fatto dal tecnico. sostituisci_import_presidi(caricamento, righe, nome file, conferma usate): file vuoto
rifiutato (22023, niente cambia); in UNA transazione blocca il caricamento, poi le sue schede (select ... for update),
conta le usate SOLO dopo il blocco (senza conferma risponde «USATE: n ...»: il sito avvisa e chiede di nuovo, nessun
blocco), registra e cancella solo quegli id (delete ... where id = any(...); ognuna nel registro come «cancellazione»
con la riga intera; le schede che la avevano come precedente restano, staccate e registrate; se nel frattempo
un'altra scheda ne riprende una: 23503 «niente è cambiato, riprova»), mette le schede del file nuovo e crea solo i
presidi mancanti (con import_id del caricamento e, per le schede presidi, anno e gruppo del caricamento; mai cancellati;
presidio di un'altra sede o tipo diverso dalla tabella = errore); risponde tolte, messe, saltate, presidi_creati,
usate e presidi_senza_schede (presidi del file vecchio rimasti senza nessuna scheda, il sito li elenca). Prova di
concorrenza sulla copia (due sessioni): sostituzione lenta + cambio di periodo insieme = il secondo aspetta e lavora
sul risultato del primo; modifica di una scheda in corso + sostituzione senza conferma = «USATE: 1», la modifica resta.
PARTE TEMPORANEA (ruolo_corrente() = 'tecnico'): RPC import_presidi_tecnico_attivo(), clienti_import_presidi_tecnico()
(id, ragione sociale, P.IVA; la riga clienti resta chiusa), sedi_import_presidi_tecnico(cliente); policy
impianti_inserimento_ (import_id vuoto o un suo caricamento dello stesso cliente e sede), impianti_lettura_ (serve al
returning id del primo presidio di un cliente senza presidi; non allarga la lettura di sql/257), schede_inserimento_ e
manichette_inserimento_ (import_id OBBLIGATORIO: un caricamento suo, creato_da = utente_effettivo(), della stessa sede
del presidio e della tabella giusta; tecnico_id e precedente_id vuoti; manichette solo chiave_import 'csv:...'),
import_presidi_lettura_ e import_presidi_inserimento_import_tecnico_temporaneo. Il tecnico NON modifica né cancella
presidi o schede dal sito; una scheda finta su un altro cliente o con il caricamento di un'altra sede è rifiutata.
Matrice: import_presidi (titolare, informatico, capo tecnico, tecnico: lettura e inserimento si; gli altri no),
impianti/schede_presidi/schede_manichette del tecnico con inserimento come risulta dallo script (nota «sql/349
temporaneo»). Sito (js/21): RUOLI_IMPORT_PRESIDI e puoImportarePresidi() (UNICO punto dei ruoli),
verificaImportPresidiTecnico e verificaCaricamentiPresidi (una chiamata a import_presidi_caricamenti_attivo, poi
niente altre chiamate se il file manca), clienti e sedi dalle RPC per il tecnico; prima di registrare un caricamento
controlla se le righe sono già tutte presenti (allora nessun caricamento vuoto); ogni import mette import_id nelle
schede e nei presidi nuovi; scelta la sede compare «Caricamenti CSV della sede» con «📅 Cambia anno/periodo» e «🔁
Sostituisci con un nuovo file» (anteprima, conferma con schede tolte e messe, seconda conferma se ci sono schede usate,
riepilogo con i presidi rimasti senza scheda); js/68 mostra «⇧ Importa presidi CSV» al tecnico solo con sql/349, il
resto della pagina resta in sola lettura. Senza sql/349: tutto come prima (404 di rpc/import_presidi_tecnico_attivo per
il tecnico e di rpc/import_presidi_caricamenti_attivo, una volta; l'elenco non compare). IMPORT FATTI PRIMA di sql/349:
nessuna identità (le schede hanno solo creato_da/creato_il, le manichette una chiave_import per riga), non compaiono
nell'elenco e non si sostituiscono; se servisse, si potrebbero raggruppare per sede, autore e minuto di creazione in
righe di import_presidi (da decidere con Erika, non fatto). Guide info-tec-36, info-ct-67, info-tit-144. Prove:
349-...-PROVA.sql («PROVA sql/349 OK»: anche orari diversi = 0 usate dopo il cambio di periodo, scheda di un'altra
sede non toccata, presidi creati spostati e preesistenti no), test/import-presidi-tecnico.spec.js con e senza sql/349
(IMPORT_TECNICO_SENZA_SQL=1), presidi-tecnico.spec.js, presidi-fotografia.spec.js. ROLLBACK: 349-...-ROLLBACK.sql
(editor: toglie tabella, colonne, trigger, funzioni e policy; schema identico a prima; si perdono i caricamenti, le
schede e i presidi restano). FINE DEL TEMPORANEO: 349-...-TOGLI-TEMPORANEO.sql (editor: toglie solo le 6 policy e le 3
RPC del tecnico) e togliere 'tecnico' da RUOLI_IMPORT_PRESIDI in js/21; nella matrice le righe del tecnico tornano
come prima.

Dopo sql/348 (F21.4 fascicolo della sede e registro presidi; la scheda della task riservava sql/185, numero cambiato
da Erika: la numerazione F è arrivata a 347; decisione E1 di Toli, regola di Erika: nessun blocco, solo avviso giallo
e conferma; ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): preparato e provato il 17/12 su una copia del database locale (348-...-PROVA.sql come
supabase_admin: «PROVA sql/348 OK», 56 ok; ROLLBACK con lo schema identico a prima, pg_dump -s confrontato;
riesecuzione provata; matrice dei permessi TUTTO OK sulla copia, matrice invariata); in produzione dopo il backup
(sql/BACKUP.md), l'ANTEPRIMA (gia_eseguito false, prerequisiti true) e "CONFERMATO DA TOLI: sql/348"; il file ha un
trigger «before ... delete» e una regola «for delete» dello Storage (non cancella niente): se il server MCP lo
rifiuta lo esegue Erika dall'editor SQL; CONTROLLO in fondo (atteso colonne 8, indici 3, trigger 1, funzioni 7,
interne_chiuse true, anon false, storage 2, attivo true, pubblicati 0; funzioni 8 dopo le correzioni del controllo); richiede 07, 13, 26, 29, 65, 171, 174,
nome_utente_corrente() e utente_effettivo() (si ferma da solo). NESSUNA TABELLA NUOVA: matrice invariata, nessun
-REGISTRO-CANCELLAZIONI.
COLONNE NUOVE documenti_cliente.sede_id (FK sedi_cliente, on delete set null), commessa_id (FK commesse, on delete
set null), commessa_documento_id (FK commesse_documenti, on delete set null, indice unico: un file della cartella
Chiusura = una sola riga), pubblicato_il, pubblicato_da (SENZA FK: una seconda relazione verso utenti renderebbe
ambigua la lettura «utenti(nome,cognome)» di js/15), pubblicato_da_nome; vincolo documenti_cliente_pubblicato_check.
impianti.commessa_id (FK commesse, on delete set null), impianti.posizione_codice (P-xx o P-xx/N). Tutte facoltative:
portale (sql/13) e sito di oggi invariati.
TRIGGER trg_documenti_cliente_pubblicati (BEFORE INSERT OR UPDATE OR DELETE, funzione SECURITY INVOKER
documenti_cliente_pubblicati_guardia): per gli utenti del sito (current_user authenticated o anon) 42501 se si
cancella o si modifica un documento pubblicato (TUTTI i ruoli, titolare compreso: si toglie solo dall'editor SQL) e
se si scrivono a mano le colonne della pubblicazione; funzioni security definer, cascate ed editor passano. I
documenti NON pubblicati restano come oggi (policy documenti_cliente_eliminazione di titolare e segreteria NON
toccata). REGOLE NUOVE dello Storage (restrittive, su storage.objects, create solo se esiste: il locale non lo ha,
in produzione vanno provate): documenti_clienti_pubblicati_non_eliminabili (delete) e
documenti_clienti_pubblicati_non_modificabili (update): nel bucket documenti-clienti negate sui file dei documenti
pubblicati (documento_cliente_pubblicato(name), grant ad authenticated per le regole).
RPC (security definer, search_path vuoto, verifica_ruolo('titolare', 'segreteria'): gli altri ruoli 42501 anche da
console, «Entra come» compreso; anon nessun permesso): fascicolo_sede_attivo(); fascicolo_sede_commessa(commessa)
(commessa con cliente e sede, si_pubblica = commessa chiusa con cliente, saldo incassato | da_incassare |
senza_fattura_finale (fatture origine 'finale' della commessa: SOLO per l'avviso del sito, decisione E1), file della
cartella chiusura con percorso_fascicolo e «pubblicato» (id, il, da_nome), conteggi delle porte, ultimo avviso del
contratto); pubblica_documento_finale(commessa, documento) (commessa chiusa e file della sua cartella Chiusura,
22023 altrimenti; con storage.objects il file deve essere già copiato in documenti-clienti, P0002 «riprova»;
inserisce documenti_cliente visibile_cliente true, tipo Certificato (Verbale se il nome comincia per «verbale»),
nota «Documento finale · commessa X · sede Y», cliente, sede, commessa, chi e quando; un secondo clic restituisce
gia_pubblicato true); registra_porte_posate_presidi(commessa) (commessa chiusa: porte posate in impianti della sede
come 'porta_rei', modello = classe REI del rilievo, matricola = matricola/lotto della riga d'ordine con la posizione
(un lotto per più porte: LOTTO/1, LOTTO/2), altrimenti «<codice> P-xx» con nota «Matricola da completare», data di
installazione = ultimo punto della checklist (o fine lavori, o oggi), periodicità 6 mesi e prossimo controllo, nota
«Posata da TOLI FIRE con la commessa X, posizione P-xx»; niente doppioni: commessa + posizione già registrata (anche
se poi tolta dal registro) o stessa matricola nella stessa sede; avviso 'contratto_porte_posate' «Proponi il
contratto di manutenzione: N porte tagliafuoco posate …» con crea_avviso, rif_tabella clienti, al rappresentante del
preventivo, poi del cliente, altrimenti al titolare; restituisce aggiunte, gia_nel_registro, doppioni, non_posate).
Interne: fascicolo_percorso_documento (<cliente>/fascicolo/<commessa>/<documento>_<nome senza caratteri speciali>) e
porte_posate_commessa (posizioni porte_rei del rilievo non tolte, una riga per porta fino a 50 per posizione; posata
= checklist di posa completa (posa_dati di sql/174), oppure checklist mai usata nella commessa).
SITO js/171-fascicolo-sede.js (dopo js/170; js/26 lo chiama dopo la dichiarazione, div #cmd-fascicolo): a commessa
chiusa, per titolare e segreteria, riquadro «📤 Fascicolo della sede del cliente» (file della cartella Chiusura con la
spunta; le dichiarazioni dei subappaltatori, F21.3, senza spunta: documento interno; avviso giallo se il saldo non è
incassato; porte posate, nel registro, non posate, doppioni, matricole da completare; avviso del contratto) e
«📤 Pubblica nel fascicolo del cliente»: conferma «Pubblicare lo stesso?» senza saldo (nessun blocco), conferma
«non si potrà più cancellare», poi per ogni file download da commesse-documenti e upload in documenti-clienti
(file già presente = va bene), pubblica_documento_finale, poi registra_porte_posate_presidi. js/15: documenti del
cliente con «🔒 Inviato al cliente il …» e senza 🗑️ se pubblicati; eliminaDocumentoCliente cancella prima la riga e
poi il file (se il database rifiuta il file resta). js/07: scheda del presidio con «Posata con la commessa»
(posizione). Cosa tocca a me del rappresentante: «Proponi il contratto di manutenzione» (fonte
'contratto-porte-posate': avvisi aperti del tipo, apre la finestra 🔔). Senza sql/348: nulla di nuovo (solo il 404
di rpc/fascicolo_sede_attivo). Test test/fascicolo-sede.spec.js (segreteria, portale, rappresentante; tecnico, capo
tecnico, rappresentante e Acquisti da console; con e senza sql/348). Guide info-seg-66, info-rap-64, info-tit-143.
NON FATTO (da decidere con Toli/Erika): giro di controllo e firma (F21.5); copia nel fascicolo di POS, certificati
per posizione e documenti di sicurezza (solo la cartella Chiusura, vincolo della task); caricamento dell'archivio
storico con la sede dalla scheda cliente (le colonne ci sono, il modulo di caricamento non chiede la sede);
«uscita_emergenza» per le porte con maniglione antipanico (oggi tutte porta_rei); avviso in Cosa tocca a me della
segreteria per le commesse chiuse non ancora pubblicate.

Dopo sql/350 (F21.5 documenti finali: controllo, firma e consegna dopo il saldo; la scheda della task riservava
sql/229, numero cambiato da Erika: 348 è della F21.4, 349 di un altro lavoro; decisioni E1 e T1 di Toli, regola di
Erika del 17/12: NESSUN BLOCCO sul saldo, solo avviso giallo e conferma; ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): preparato e provato il 17/12
su una copia del database locale con 311-329 e 340-348 (350-...-PROVA.sql come supabase_admin: «PROVA sql/350 OK»,
90 ok dopo le correzioni del controllo (commessa annullata, eliminata con elimina_commessa e con la sola
cascata, rilettura del file caricato), due volte di fila; ROLLBACK con lo schema identico a prima, pg_dump -s
confrontato; riesecuzione provata; test anche test/elimina-commessa.spec.js e smoke, con e senza sql/350);
in produzione dopo il backup (sql/BACKUP.md), l'ANTEPRIMA (gia_eseguito false, prerequisiti true) e "CONFERMATO DA
TOLI: sql/350"; il file NON ha drop né cancellazioni (va bene il server MCP); poi 350-...-REGISTRO-CANCELLAZIONI
dall'editor; CONTROLLO in fondo (atteso tabelle 2, policy 2, colonne 5, trigger 4, registro 2,
cancellazioni_registrate 2, funzioni 19, interne_chiuse true, anon false, storage 2, attiva true, righe 0; nel
file, sopra il CONTROLLO, come provare in produzione il caricamento del firmato con lo Storage vero);
richiede 07, 26, 28, 29, 46, 64 (regole doc_finali_*), 65, 67, 348, nome_utente_corrente() e utente_effettivo() (si
ferma da solo); 345 facoltativo (firmatario abilitato). Matrice: 20 righe.
TABELLE NUOVE documenti_finali (commessa on delete cascade, tipo, stato, stato_dal, documento_id e
impronta_sha256/dimensione del PDF controllato, controllato_da/_nome/_il, mancanze_al_controllo, respinto_motivo
(documento_incompleto | dati_errati | manca_certificato | foto_insufficienti | non_conforme | altro), _nota, _da_nome,
_il, firmato_documento_id/_formato (pades | cades)/_impronta_sha256/_da/_da_nome/_il, firmatario_abilitazione,
firmato_senza_abilitazione, saldo_da_incassare, inviato_canale (pec | email | portale), _destinatario, _il (data),
_da/_da_nome, inviato_registrato_il, inviato_senza_saldo, inviato_nota, ricevuta_documento_id, documento_cliente_id;
uno per commessa e tipo) e documenti_finali_storico (da_stato, a_stato, passo avanti | indietro | respinto | firma |
attesa_saldo | invio, motivo, nota, chi, ruolo, quando). RLS: lettura titolare, segreteria, capo tecnico, ingegnere
(ruolo_corrente); nessun grant di scrittura; registro delle azioni (trg_registro_azioni, cancellazioni nel
-REGISTRO-CANCELLAZIONI). COLONNE NUOVE commesse.accordo_diverso_consegna (default false), _nota (5-500 caratteri
se vero), _da (SENZA FK: una seconda relazione verso utenti renderebbe ambigue le letture del sito), _da_nome, _il;
trigger trg_commesse_accordo_consegna (BEFORE INSERT OR UPDATE, SECURITY INVOKER): per gli utenti del sito 42501 se
si scrivono le colonne dell'accordo, titolare compreso (solo dalla RPC). Trigger trg_documenti_finali_da_fascicolo
(AFTER INSERT su documenti_cliente con commessa_documento_id e pubblicato_il): il PDF FIRMATO di un documento
firmato o da consegnare pubblicato nel fascicolo della sede (pubblica_documento_finale di sql/348, NON cambiata)
diventa «inviato» con canale portale, chi, data e saldo: il portale passa SOLO dal fascicolo.
RPC (security definer, search_path vuoto; ruolo con verifica_ruolo, «Entra come» compreso, l'informatico vale come
il titolare; gli altri ruoli 42501 anche da console; anon nessun permesso): documenti_finali_attiva();
documenti_finali_commessa(commessa) (titolare, segreteria, capo tecnico: righe con storico ed entro_il, saldo,
accordo); documenti_finali_da_fare() (capo tecnico: da_controllare e respinto; segreteria: firmato e da_consegnare
con il saldo; titolare: tutti i non inviati); documenti_da_firmare() (ingegnere, titolare: da_firmare con percorso del
PDF, impronta, controllato da, mancanze, firmatario abilitato dell'utente (abilitazione, scadenza, valido) se c'è
sql/345; più i firmati degli ultimi 30 giorni); cambia_stato_documento_finale(commessa, tipo, stato, documento,
impronta, dimensione, motivo, nota, mancanze) (modello cambia_stato_commessa: in_raccolta → da_controllare
segreteria, capo tecnico, titolare con un PDF della cartella Chiusura del tipo giusto; da_controllare o respinto →
da_firmare capo tecnico, titolare con impronta e dimensione, mancanze nello storico; → in_raccolta e da_firmare →
da_controllare capo tecnico, titolare con nota; da_firmare → respinto ingegnere, titolare con motivo dalla lista,
nota obbligatoria con «altro», avviso documento_finale_respinto al capo tecnico; firmato → da_consegnare segreteria,
titolare; firmato e inviato rifiutati 23514: solo dalle RPC dedicate); firma_documento_finale(id, percorso, nome,
formato, impronta del firmato, impronta dell'originale, conferma) (ingegnere, titolare; solo da_firmare; impronta
dell'originale = quella del PDF controllato; file in <commessa>/chiusura/<n>_FIRMATO_… già caricato dallo stesso
utente; firmatario abilitato di sql/345: non registrato o scaduto = 22023 senza conferma, con la conferma
firmato_senza_abilitazione; registra il file in commesse_documenti (cartella chiusura) e passa a firmato);
registra_invio_documento_finale(id, canale pec | email, destinatario, data, ricevuta, nota, conferma_saldo)
(segreteria, titolare; firmato o da_consegnare; portale rifiutato 22023: si usa il fascicolo; data non futura né
prima della firma; ricevuta = file della commessa; saldo non pagato e niente accordo: senza conferma resta o passa
a da_consegnare «In attesa del saldo: € X» e restituisce in_attesa_saldo true; con la conferma inviato e
inviato_senza_saldo); imposta_accordo_consegna(commessa, attivo, nota) (SOLO titolare, nota di almeno 5 caratteri).
Interne (nessun permesso ai ruoli del sito): saldo_documenti_finali(commessa) (fatture tipo fattura emesse non
eliminate della commessa, anticipo, finale e integrative; pagato = c'è una finale e sono tutte 'pagata'; residuo
dalle rate fatture_scadenze; stato incassato | da_incassare | senza_fattura_finale; accordo), documento_finale_passa
(stato, storico, poi documenti_finali_scadenze_commessa), documenti_finali_scadenze_commessa(commessa) (scadenze del
motore: apri_scadenza / chiudi_scadenza delle regole doc_finali_controllo, _firma, _invio, _consegna con oggetto
COMMESSA come scritto nelle regole di sql/64, una per passo, aperta finché almeno un documento della commessa è in
quel passo; così gli avvisi del motore aprono la commessa, js/58 non toccato; commessa annullata o eliminata:
tutte chiuse «Commessa annullata» / «Commessa eliminata»), documento_finale_scadenza (entro_il dalle regole
doc_finali_*_gg), documento_finale_file_valido, documento_finale_json, documenti_finali_da_fascicolo (trigger),
documenti_finali_commessa_stato (trigger trg_commesse_documenti_finali_scadenze, after update of stato su commesse
quando entra o esce da annullata) e documenti_finali_scadenze_tolte (trigger trg_documenti_finali_scadenze_tolte,
after delete su documenti_finali: la cascata di elimina_commessa di sql/343 o un delete della commessa). Commessa
annullata: cambio di stato, firma e consegna rifiutati 23514, fuori da documenti_da_firmare e
documenti_finali_da_fare. Lock della commessa nel cambio di stato con FOR NO KEY UPDATE. Per
le regole dello Storage (vero o falso): documento_finale_file_ingegnere(nome), documento_finale_firma_caricabile(nome).
REGOLE NUOVE dello Storage (create solo se c'è storage.objects: il locale non lo ha, in produzione vanno provate):
documenti_finali_lettura_ingegnere (select: l'ingegnere apre il PDF controllato e il firmato dei documenti da firmare
in poi, e il <n>_FIRMATO_… che sta caricando SOLO se è suo, owner_id = auth.uid(): i FIRMATO_ caricati da altri,
per esempio quelli di F19.13, restano invisibili) e documenti_finali_firma_ingegnere (insert: <commessa>/chiusura/<n>_FIRMATO_… solo se la commessa ha un
documento da firmare). LIMITE NOTO: se firma_documento_finale rifiuta dopo il caricamento, il file dell'ingegnere
resta nello Storage senza riga (non ha la regola per cancellarlo).
SITO js/172-documenti-finali-stati.js (dopo js/171): avvolge disegnaDocumentiFinali di js/89 (stato come bollino e
bottoni sotto ogni documento, saldo e accordo in cima, storico), caricaSchedaCommessa, loadCertificatiIngegnere
(riquadro #ing-da-firmare in index.html, pagina Certificati dell'ingegnere), testoSaldoFascicolo,
caricaFascicoloSedeCommessa e pubblicaFascicoloSede di js/171 (saldo di tutte le fatture, niente avviso con
l'accordo, la versione non firmata di un documento firmato parte senza spunta, stati ricaricati dopo la
pubblicazione); finestre m-docfin-consegna, m-docfin-respingi, m-docfin-elenco; fonti di Cosa tocca a me
documenti-finali-controllo (capo tecnico), documenti-da-firmare (ingegnere), documenti-finali-consegna
(segreteria); tipo di avviso documento_finale_respinto. js/37 e js/26 NON toccati (js/89 e js/171 si agganciano da
soli). Senza sql/350: nulla di nuovo (solo il 404 di rpc/documenti_finali_attiva). Test
test/documenti-finali-firma.spec.js (segreteria, capo tecnico a 390 px, ingegnere, titolare; tecnico,
rappresentante, Acquisti, contabile da console; con e senza sql/350). Guide info-ct-68, info-ing-51, info-seg-67,
info-tit-145. NON FATTO (da decidere): firma con un servizio FEA collegato (oggi si carica il file firmato fuori dal
gestionale); invio della PEC dal gestionale (si registra quella mandata); la DiCo senza file generato dal
gestionale entra nel giro solo se il PDF è nella cartella Chiusura con «DiCo» o «37-08» nel nome; una nuova
versione dopo «inviato» (oggi il giro finisce lì; con sql/356, F21.9, c'è la nuova revisione).
CORREZIONI DEL CONTROLLO (17/12): saldo solo dalle fatture finali vere (tipo_documento 'fattura', stato 'emessa',
come js/44: niente bozze, annullate, note di credito); matricola solo dalle righe d'ordine DELLA PORTA (funzione
interna riga_ordine_porta: descrizione con porta/portone/serranda senza maniglione, chiudiporta, serratura, kit e
altri accessori; voce del preventivo di materiale se collegata), così il lotto di un maniglione non diventa la
matricola; avviso 'contratto_porte_posate' UNO per cliente con tutte le commesse (porte create dall'ultimo avviso
chiuso) e il totale delle porte; nel riquadro riga gialla «Commessa senza sede: le porte vanno nel registro del
cliente senza sede»; test/presidi-fotografia.spec.js ignora commessa_id e posizione_codice vuoti (fotografia uguale
con e senza il file). CONTROLLO: funzioni 8.
LIMITE NOTO: se il sito copia il file in documenti-clienti e poi pubblica_documento_finale lo rifiuta (commessa
riaperta, errore), il file copiato resta nello Storage senza riga: orfano, invisibile al cliente; al clic successivo
lo stesso percorso si riusa (file già presente = va bene). Non si toglie da solo.
ROLLBACK: 348-...-ROLLBACK.sql (editor: drop; i documenti pubblicati restano ma tornano cancellabili e perdono sede,
commessa e data di invio; le porte restano nel registro senza commessa; anteprima nel file).

Dopo sql/351 (F21.6 dichiarazione parziale; la scheda della task riservava sql/235, già usato: numero cambiato da
Erika; regola di Erika: NESSUN BLOCCO, solo avviso giallo e conferma; la soglia del titolare è una riga informativa;
ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO come atteso): preparato e provato il 17/12 su una copia del database locale con 311-329 (senza 313) e 340-350 con i
loro -REGISTRO-CANCELLAZIONI (351-...-PROVA.sql come supabase_admin: «PROVA sql/351 OK», 72 ok, due volte di fila;
ROLLBACK con lo schema identico a prima, pg_dump -s confrontato; riesecuzione provata; test/dichiarazione-parziale
.spec.js, dichiarazioni-pdf, documenti-finali-firma, documenti-finali, presidi-fotografia e smoke con e senza
sql/351); in produzione DOPO sql/350, con il backup (sql/BACKUP.md), l'ANTEPRIMA (gia_eseguito false, prerequisiti
true) e "CONFERMATO DA TOLI: sql/351"; il file NON ha drop né cancellazioni (va bene il server MCP); CONTROLLO in
fondo (atteso colonne 10, vincolo 1, funzioni 7, interne_chiuse true, anon false, regola 10000, attiva true,
parziali 0); richiede 07, 29, 62, 350 e nome_utente_corrente() (si ferma da solo).
NESSUNA TABELLA NUOVA (matrice dei permessi invariata, niente -REGISTRO-CANCELLAZIONI: il registro delle azioni di
documenti_finali c'è già da sql/350). COLONNE NUOVE documenti_finali.parziale (default false), esclusioni (jsonb
[{posizione P-xx, motivo, nota, ubicazione, lavorazione}], default []), esclusioni_documento_id (FK commesse_documenti,
on delete set null: il PDF della parziale), esclusioni_dal (uscita della prima parziale), esclusioni_il,
esclusioni_da_nome, esclusioni_chiuse (jsonb [{… chiusa_il, chiusa_da_nome, documento}]), esclusioni_promemoria_il
(date: avviso mensile), esclusioni_vista_titolare_il, _da_nome; vincolo documenti_finali_esclusioni_check (array,
parziale = elenco non vuoto, con la parziale data e promemoria obbligatori); indice documenti_finali_parziale_idx.
Motivi (lista chiusa, controllata nella RPC): manca_certificato, manca_matricola, posa_incompleta, non_posata,
differenza_aperta, coperta_altra_dichiarazione, altro; senza motivo accettato (il sito avvisa e chiede conferma).
Correzioni del controllo (17/12): COMMESSE MISTE: motivo coperta_altra_dichiarazione («Coperta da altra
dichiarazione (es. DiCo dell'impianto)», proposto da js/37 per le posizioni delle lavorazioni con la DiCo:
rilevazione, spegnimento e schede con documento finale dico_37_08): l'esclusa è stampata nel PDF tra le escluse
con il motivo ma NON resta aperta (parziale = almeno un'esclusa non coperta; niente promemoria, non conta per la
soglia, non va mai tra le «escluse poi dichiarate»; una riga con sole coperte ha parziale false ed è nell'elenco
generale delle dichiarazioni_parziali con aperte 0). QUANTITÀ: nel PDF parziale le tabelle «LAVORAZIONI ESEGUITE» e
«PRODOTTI E MATERIALI POSATI» sono ricalcolate senza le escluse (voce d'ordine collegata alla posizione esclusa
tolta; voce del preventivo con la quantità uguale al totale delle posizioni di una lavorazione: meno le escluse di
quella lavorazione; le altre voci invariate); la dichiarazione completa è identica a prima. DA FIRMARE: l'elenco
delle escluse si mostra all'ingegnere solo se esclusioni_documento_id = documento_id del documento in giro di
firma, altrimenti «ℹ️ Parziale: rigenerata»; le coperte a parte («coperte da altra dichiarazione: P-xx»). REGOLA NUOVA
soglia_parziale_titolare (gruppo documenti_finali, euro, sopra, 10.000 valore iniziale DA CONFERMARE con Toli;
confronto con commesse.importo_imponibile: è l'importo della commessa, NON quello delle posizioni escluse, che
nel gestionale non ha un prezzo per posizione). Non è in REGOLE_PREDEFINITE di js/01 (senza sql/351 non deve
comparire nelle Regole; la legge solo il database).
RPC (security definer, search_path vuoto, verifica_ruolo, «Entra come» compreso, l'informatico vale come il titolare;
gli altri ruoli 42501 anche da console; anon nessun permesso): dichiarazione_parziale_attiva();
registra_dichiarazione_parziale(commessa, tipo, documento, esclusioni) (segreteria, titolare: dopo il salvataggio
del PDF nella cartella Chiusura; il PDF deve essere la dichiarazione del tipo nella cartella Chiusura della commessa
(documento_finale_file_valido di sql/350), commessa annullata 23514, codice P-xx, motivo fuori lista, posizione
ripetuta 22023; crea la riga di documenti_finali «in raccolta» solo se c'è almeno un'esclusa; le escluse di prima
non più nell'elenco vanno in esclusioni_chiuse con il PDF nuovo; prima parziale = promemoria tra un mese; una
posizione esclusa (aperta) in più toglie il «Visto» del titolare; NESSUN cambio di stato del giro di sql/350;
restituisce parziale, aperte, escluse, nuove, chiuse_ora, soglia, sopra_soglia); dichiarazioni_parziali(commessa facoltativa) (titolare,
segreteria, capo tecnico, ingegnere: senza commessa le parziali aperte delle commesse non annullate, con la
commessa anche le escluse chiuse; importo e soglia solo a titolare e segreteria; promemoria_scaduto,
sopra_soglia, vista_titolare); rinvia_promemoria_parziale(id) (segreteria, titolare: promemoria = oggi + un mese);
segna_parziale_vista(id) (SOLO titolare). Interne (nessun permesso ai ruoli del sito): soglia_parziale_titolare(),
esclusioni_parziale_pulite(jsonb).
SITO js/173-dichiarazione-parziale.js (dopo js/172): verificaDichiarazioneParzialeDisponibile,
registraEsclusioniDichiarazione (la chiama salvaDichiarazionePosa di js/37 con l'id di registra_documento_commessa;
lista vuota = dichiarazione completa), riquadro «🚫 Dichiarazione PARZIALE» sotto la corretta posa nel riquadro
«📑 Documenti finali» (avvolge disegnaStatiDocumentiFinali e caricaSchedaCommessa), riga nel «✍️ Da firmare»
dell'ingegnere (avvolge caricaDaFirmareIngegnere), finestra m-dich-parziali, fonti di Cosa tocca a me
dichiarazioni-parziali-mese (segreteria, promemoria del mese scaduto) e dichiarazioni-parziali-titolare (titolare,
sopra la soglia e non vista; anche in ⚖️ Decisioni di js/60). js/37: MOTIVI_ESCLUSIONE_POSIZIONE, motivo e nota
sotto la posizione non spuntata (htmlEsclusionePosizione), avvisi gialli, conferma senza motivo, PDF con titolo
«DICHIARAZIONE PARZIALE» e tabella «POSIZIONI ESCLUSE», nome del file …_PARZIALE_…; tutto solo con sql/351 e solo
per la corretta posa. js/46 NON toccato (fonti registrate da js/173). Senza sql/351: nulla di nuovo (solo il 404
di rpc/dichiarazione_parziale_attiva). Guide info-seg-68, info-ing-52, info-tit-146. NON FATTO (da decidere): DiCo
parziale (nella DiCo le posizioni non spuntate sono quelle di altri impianti); soglia sull'importo delle sole
posizioni escluse (serve un prezzo per posizione).
ROLLBACK: 351-...-ROLLBACK.sql (editor: drop delle 7 funzioni e delle colonne, regola tolta; si perdono gli elenchi
delle escluse, i promemoria e i «Visto»; i PDF parziali restano nella cartella Chiusura; anteprima nel file).

Dopo sql/353 (F21.7 fattura finale, saldo e chiusura della commessa; la scheda della task riservava sql/236, già
usato: numero cambiato da Erika; decisione E1 di Toli, regola di Erika del 17/12: NESSUN BLOCCO NUOVO, solo avviso e
conferma; ESEGUITO in produzione il 18/12/2026 da Erika nell'editor (backup pre353-354, ANTEPRIMA e CONTROLLO come attesi, forzate 0); preparato e provato il 17/12 su una copia del database locale con 311-329 (senza 313) e
340-352 con i loro -REGISTRO-CANCELLAZIONI (353-...-PROVA.sql come supabase_admin: «PROVA sql/353 OK», 67 ok, due
volte di fila; ROLLBACK con lo schema identico a prima, pg_dump -s confrontato; riesecuzione provata; provato anche
senza la tabella documenti_finali (fallback); test/fattura-finale-saldo.spec.js con e senza sql/353); in produzione
PRIMA si pubblica il sito (il sito vecchio chiama le vecchie firme: con sql/353 la fattura prima della firma e la
chiusura con documenti non inviati darebbero l'errore «conferma» senza il bottone per confermare), poi il backup
(sql/BACKUP.md), l'ANTEPRIMA (gia_eseguito false, prerequisiti true) e "CONFERMATO DA TOLI: sql/353"; il file NON ha
drop né cancellazioni (va bene il server MCP); CONTROLLO in fondo (atteso funzioni_nuove 7, interne_chiuse true,
anon false, sito true, solo_titolare true, aggancio_73 1, trigger 1, attiva true, forzate = numero di prima);
richiede 07, 28, 39, 46, 71, 73 e nome_utente_corrente() (si ferma da solo); 350 e 351 facoltativi (senza 350 vale
il nome del file). NESSUNA TABELLA NÉ COLONNA NUOVA (matrice dei permessi invariata, niente
-REGISTRO-CANCELLAZIONI). Ordine E1: documenti finali firmati → fattura finale → saldo → invio → chiusura.
RIDEFINITE (le versioni di prima, cioè sql/39 e sql/46 con utente_effettivo di sql/71 e l'aggancio delle deleghe di
sql/73, sono nel ROLLBACK): registra_fattura_finale_commessa(6 argomenti) ed emetti_fattura_finale_commessa(7): con i
documenti finali non almeno «firmato» (firmato, da_consegnare, inviato; una dichiarazione parziale di F21.6 conta
per il suo stato) senza conferma 22023; con la conferma la fattura si fa e fattura_finale_dettaglio ->
'prima_della_firma' tiene testo, stati dei documenti, chi e quando (la correzione di una fattura già registrata non
chiede nulla e tiene la chiave); stato_chiusura_commessa: chiavi nuove documenti (modo documenti | file, righe,
firmati, inviati, inviati_il, non_firmati_testo, non_inviati_testo, parziale_senza_motivo), incasso, fine_lavori_il,
giorni_fine_lavori_invio, da_confermare, fattura.prima_della_firma; problema documenti_non_inviati (blocca false,
conferma true) al posto della dichiarazione quando la commessa ha righe di documenti_finali; chiudi_commessa(2): con
documenti non inviati e senza bloccanti senza conferma 22023, con la conferma chiude e scrive nello storico
«Documenti finali NON ancora consegnati (chiusura confermata da …)»; la chiusura forzata del titolare (o delegato,
sql/73) con il motivo resta per la fattura finale mancante; commesse_controllo_chiusa (trigger
trg_commesse_controllo_chiusa, F26.9 ripartirà da QUESTA versione): documenti non inviati passano solo con la
conferma della transazione (toli.conferma_documenti_finali = id della commessa, messa da chiudi_commessa) o con la
chiusura forzata; cambia_stato_commessa diretto a «chiusa» = 23514 con il rimando al bottone. FALLBACK: senza
documenti_finali o senza righe per la commessa vale la regola di sql/39 sul nome del file («Dichiarazione…messa in
opera» in Chiusura; per la fattura il file vale come firmato, senza file avviso e conferma).
RPC NUOVE (security definer, search_path vuoto, verifica_ruolo, «Entra come» compreso, l'informatico vale come il
titolare; gli altri ruoli 42501 anche da console; anon nessun permesso): fattura_finale_saldo_attiva();
registra_fattura_finale_commessa(…, p_conferma_documenti), emetti_fattura_finale_commessa(…, p_conferma_documenti),
chiudi_commessa(commessa, nota, p_conferma_documenti) (segreteria, titolare: mettono la conferma per la sola
transazione e chiamano le funzioni di sempre, così l'aggancio di sql/73 resta nel testo di chiudi_commessa(uuid,
text)); giorni_fine_lavori_invio(dal, al) (SOLO titolare, metrica del venerdì di F24.2: commesse non annullate con
tutti i documenti finali inviati e l'ultimo invio nel periodo, predefinito gli ultimi 7 giorni; giorni da fine lavori
all'invio e media). Interne (nessun permesso ai ruoli del sito): documenti_finali_per_chiusura(commessa),
incasso_commessa(commessa) («incassata» = tutte le fatture vere della commessa, tipo fattura emesse non eliminate,
pagate e una finale vera; finale_fuori = finale registrata a mano senza la vera; accordo).
SITO (funziona uguale senza sql/353: solo il 404 di rpc/fattura_finale_saldo_attiva): js/38
verificaFatturaFinaleSaldoAttiva, riga dell'ordine E1 e «💰 Incassata / Da incassare» con i giorni nel box
cmd-fattura-finale, avviso giallo e conferma prima della firma (registrazione a mano, e js/44 apriEmissioneFinale con
confermaDocumentiPrimaDellaFattura), «Documenti finali non ancora consegnati» nella checklist della chiusura (Vai al
riquadro cmd-documenti-finali), avviso e conferma in «Chiudi la commessa»; js/36 testo del passo 12 con l'ordine e
«si attiva con la fattura finale» quando i documenti sono nel giro. index.html: solo le guide info-seg-69 e
info-tit-147 (nessuna finestra nuova). NON FATTO (da decidere): la riga della metrica nel resoconto del venerdì (è
F24.2: c'è la RPC); «incassata» nell'elenco delle commesse.
ROLLBACK: 353-...-ROLLBACK.sql (editor: versioni di prima delle 5 funzioni e drop delle 7 nuove; nessun dato cambia,
la chiave prima_della_firma resta nel dettaglio delle fatture già registrate; se c'è già F26.9 va annullato prima).

Dopo sql/354 (sei periodi della manutenzione semestrale dei presidi, decisioni di Erika del 18/12, lavoro
[Interfaccia], numero fuori piano; ESEGUITO in produzione il 18/12/2026 da Erika nell'editor (backup pre353-354, 488 presidi ricalcolati, CONTROLLO 10 righe true); preparato e provato il 18/12 su una copia del database locale con
311-329 (senza 313) e 340-353 con i loro -REGISTRO-CANCELLAZIONI (file come supabase_admin: «464 presidi hanno
cambiato periodo»; 354-...-PROVA.sql «PROVA sql/354 OK»; ROLLBACK rifiutato con una scheda nei periodi nuovi e, senza,
schema identico a prima con pg_dump -s, a parte i proprietari della copia); test/periodo-presidi, anteprima-presidi,
import-presidi-tecnico, presidi-fotografia e smoke con e senza sql/354). In produzione PRIMA si pubblica il sito
(il sito di prima con sql/354 salva lo stesso, le RPC senza p_sposta tengono il periodo, ma chiama «Periodo non
assegnato» i quattro periodi nuovi ed «Esegui nuovo controllo» può dire per errore che il periodo è già occupato),
poi il backup (sql/BACKUP.md), l'ANTEPRIMA in fondo al file (lanciata in sola lettura il 18/12: 488 presidi
cambiano periodo, 354 restano), "CONFERMATO DA TOLI: sql/354"; il file ha «drop constraint» e «drop function»: lo
esegue Erika dall'EDITOR SQL, Claude lancia il CONTROLLO in fondo (9 righe, tutte true). Prerequisiti 67, 71, 255,
349 (si ferma da solo se mancano, se è già stato eseguito o se le 5 RPC non sono quelle del 17/12, md5 nel file).
PERIODI (mappa unica, nel database periodi_presidi() con mesi_periodo_presidi, che usano anche i vincoli, e nel sito PERIODI_PRESIDI di js/01): gennaio_luglio (1 e
7), febbraio_agosto (2 e 8), marzo_settembre (3 e 9), aprile_ottobre (4 e 10), maggio_novembre (5 e 11),
giugno_dicembre (6 e 12), più non_assegnato. Semestre invariato: 1° = gennaio-giugno, 2° = luglio-dicembre. Valgono
per tutti i presidi semestrali, manichette comprese (decisione di Erika: non restano a parte).
VINCOLI allargati (drop e add): schede_presidi_mese_check (mesi 1-12), schede_presidi_ciclo_check (sei periodi),
schede_presidi_check (il mese deve essere di quel periodo), import_presidi_ciclo_check (sei periodi).
COLONNA NUOVA impianti.ciclo_prima_354: il periodo che il presidio aveva prima del primo cambio fatto da sql/354 o
dalle sue RPC ('' = era vuoto); la legge solo il ROLLBACK. Nessuna tabella nuova (matrice dei permessi invariata,
niente -REGISTRO-CANCELLAZIONI); ogni cambio di periodo di un presidio va nel registro delle azioni
(registra_azione_import_presidi, impianti non ha il trigger del registro).
RICALCOLO (una volta, nel file): presidi non eliminati di tipo estintore, porta_rei, uscita_emergenza, idrante,
naspo, evacuatore_fumi, manichetta con periodicità vuota o 6 mesi: periodo = quello del MESE dell'ultima verifica (la
più recente tra impianti.data_ultimo_controllo, la data nei dati delle schede_presidi o, se manca, anno e mese della
scheda, data_intervento o data nei dati delle schede_manichette; date future ignorate); senza nessuna data il
presidio resta com'è. Le SCHEDE dello storico NON si ricalcolano (scelta del 18/12: restano nel periodo in cui sono
state registrate o importate, sono la storia; nella pagina Presidi ogni presidio sta comunque nella sezione del
SUO periodo di adesso, impianti.ciclo_manutenzione, decisione di Erika del 18/12: disegnaCartelleConStorico in js/25,
una cartella per anno; dentro il periodo una sottosezione «Cliente · 📍 Sede (N presidi)» in ordine di cliente e sede, js/09,
richiesta di Erika del 18/12, per vedere il giro; senza sql/354 come prima: sezione del periodo della scheda e
sottosezioni per cliente, la fotografia senza sql/354 resta uguale).
REGOLA DEL CONTROLLO (UNICO punto: periodo_controllo_presidio(periodo, data, sposta), nel sito
periodoControlloPresidio di js/01, provato uguale su 768 casi): periodo del presidio = impianti.ciclo_manutenzione,
se non è un periodo quello dell'ultima scheda (periodo_attuale_presidio). Controllo nel mese del periodo: scheda in
quel mese, nessuna domanda. Fuori periodo il sito chiede (decisione di Erika «lo decide il tecnico», finestra
m-periodo-controllo con due bottoni, chiusa = tenere, mai un blocco): TENERE = la scheda va nel mese del periodo più
vicino alla data (a pari distanza quello prima) e il presidio resta nel suo periodo (luglio su giugno/dicembre =
scheda di giugno, 1° semestre, prossima scadenza dicembre); SPOSTARE = scheda nel mese del controllo con il periodo
di quel mese e il presidio passa a quel periodo (luglio = gennaio/luglio, prossima gennaio). Presidio senza periodo:
periodo del mese del controllo, senza domanda, e il presidio lo prende. Semestre già occupato = qualunque mese del
semestre della scheda; manichette: semestre di riferimento dei dati (semestre_scheda_manichetta).
CORREZIONE (decisione di Erika del 18/12): controllo in un semestre che ha già la scheda del presidio = il sito
chiede «C'è già la scheda del 1° semestre 2026 (controllo del 10/06/2026): sostituirla con questa?» (js/20 riporto,
js/25 «Esegui nuovo controllo»; js/55 «Esegui intervento» una sola domanda «N presidi hanno già la scheda di questo
semestre: sostituirle …?»; schedaGiaNelSemestre e chiediSostituzioneScheda in js/01). OK = p_sostituisci: la scheda
nuova prende il posto della vecchia nella STESSA riga (update: stesso id, mese, periodo, dati e tecnico nuovi;
manichette anche data_intervento) e la vecchia resta nel registro delle azioni (tabella schede_presidi o
schede_manichette, azione 'modifica', campo 'sostituzione_scheda', prima = riga intera di prima, dopo = riga nuova;
funzione interna sostituisci_scheda_presidio_354, chiusa ai ruoli del sito). Annulla = si tiene la scheda di
prima e non si salva niente (toast «Tenuta la scheda di prima, niente salvato.», manichette comprese; in «Esegui
intervento» la RPC tiene la prima come prima). Una scheda di un caricamento CSV corretta così esce dal
caricamento (import_id a null; manichette anche la chiave 'csv:'): «📅 Cambia anno/periodo» e «Sostituisci con un
nuovo file» non la toccano più. Semestre senza
scheda = scheda nuova come sempre. Vale con «tenere» e con «spostare». Senza sql/354 nessuna domanda, come prima.
RPC RIDEFINITE con p_sposta e p_sostituisci boolean default false (drop + create, stessi permessi: revoke public/anon, grant
authenticated): registra_scheda_presidio_intervento («Esegui intervento», js/55: una domanda per periodo alla
chiusura), salva_riporto_presidio (riporto dallo storico js/20 ed «Esegui nuovo controllo» js/25),
nuovo_intervento_manichetta (ora il periodo di riferimento lo calcola il database); tutte e tre con search_path
vuoto. Il sito passa p_sposta e p_sostituisci solo con
sql/354 (senza, la vecchia firma non li conosce). Le 5 versioni di prima sono nel ROLLBACK.
RPC sql/349 aggiornate (create or replace): cambia_periodo_import_presidi (sei periodi, mesi dalla mappa; sui
presidi creati dal caricamento salva anche ciclo_prima_354) e sostituisci_import_presidi (mesi dalla mappa).
FUNZIONI NUOVE: periodi_presidi (unico elenco dei sei periodi), mesi_periodo_presidi, periodo_presidi_da_data, mese_controllo_presidio, periodo_controllo_presidio,
periodo_attuale_presidio, semestre_scheda_manichetta (immutabili, interne), periodi_presidi_attivi() (il sito la
chiama una volta: con sql/354 true, senza 404 e tutto come prima), cambia_periodo_presidio(impianto, periodo)
(security definer, nessun permesso ai ruoli del sito: la chiamano solo le RPC).
IMPORT CSV (decisione di Erika): il periodo lo sceglie chi importa, uguale per tutto il file, nel menu i sei periodi
più «Non assegnato»; semestre chiesto alla conferma e mese = mese del periodo scelto per quel semestre (come prima).
SITO (funziona come prima senza sql/354, solo il 404 di rpc/periodi_presidi_attivi): js/01 PERIODI_PRESIDI,
verificaPeriodiPresidi, seiPeriodiPresidi, periodiPresidiDisponibili, mesiPeriodo, nomePeriodoPresidi,
ordinePeriodoPresidi, periodoDaData, opzioniPeriodiPresidi, riempiSelectPeriodiPresidi, cicloAttualePresidio,
periodoControlloPresidio, controlloFuoriPeriodo, prossimaScadenzaPeriodo, chiediPeriodoControllo; js/20 (nomi,
semestre occupato per mesi 1-6/7-12, riporto con la domanda, manichette con il periodo calcolato mostrato in sola
lettura, registra scheda già caricata con sei periodi), js/24 (prompt e menu delle manichette con i periodi
disponibili; nel riporto con sql/354 niente menu), js/25 («Esegui nuovo controllo»: periodo in sola lettura, la
domanda al salvataggio; vista cartelle con ciclo_presidio), js/55 (domanda alla chiusura dell'intervento, testo sotto
i controlli), js/86 (mesi dalla mappa; prossima verifica calcolata = sei mesi dopo il mese del periodo del
controllo), js/09 (nomi e ordine delle sezioni per mese, «Periodo non assegnato» in fondo), js/21 (menu dell'import
e di «📅 Cambia anno/periodo» con i periodi disponibili), js/07 (rileva sql/354 prima di disegnare). index.html: «?»
del periodo dell'import, guide info-tec-26, la sua copia del capo tecnico e info-ct-18.
ROLLBACK: 354-...-ROLLBACK.sql (editor): rimette ai presidi il periodo di prima (ciclo_prima_354, nel registro) e
toglie la colonna, rimette i vincoli e le 5 RPC di prima, toglie le funzioni nuove. Si RIFIUTA (niente cambia) se ci
sono schede, caricamenti CSV, schede di manichette o presidi nei quattro periodi nuovi: il messaggio dice quanti e la
query ELENCO in fondo al file li mostra; vanno portati a gennaio/luglio o febbraio/agosto e si riprova. Con il sito
nuovo pubblicato il ROLLBACK riporta il sito a due periodi da solo (periodi_presidi_attivi sparisce).

Vista a cartelle della pagina Presidi con sql/354 (Erika, 22/12): sopra le cartelle dei due semestri dell'anno
(«🗓️ Gennaio–Giugno 2026», «🗓️ Luglio–Dicembre 2026», il più recente sopra; data-cartella «semestre|anno|N»), dentro
le cartelle dei periodi senza l'anno («📅 Periodo gennaio/luglio»…, data-cartella «periodo|anno|semestre|ciclo») e
dentro ancora Cliente · Sede e tipologie come prima. Il semestre è quello della scheda dello storico (mese ≤ 6 = 1°):
un presidio con schede nei due semestri compare in tutti e due (js/25 disegnaCartelleConStorico, chiave anno +
semestre + periodo). Presidi senza schede nello storico in fondo, nelle cartelle dei periodi come prima. Senza
sql/354 tutto come prima («Periodo … 2026» al primo livello).

Dopo sql/355 (preventivo fatto FUORI dal gestionale, «📄 Importa preventivo PDF», richiesta di Erika del 18/12,
lavoro [Interfaccia], numero fuori piano; ESEGUITO in produzione il 18/12/2026 dall'editor (backup 2026-12-18-145352-pre316-355, CONTROLLO 2/7/1/4/true/4/10); prima: preparato e provato il 18/12 su una copia del database locale
con 311-329 (senza 313) e 340-353 con i loro -REGISTRO-CANCELLAZIONI: file OK, 355-...-PROVA.sql «PROVA sql/355 OK»
senza Storage e con una storage.objects finta con RLS (regole dei file comprese), ROLLBACK = schema identico a prima
con pg_dump -s; test/preventivo-pdf-esterno e smoke con e senza sql/355). Ordine: il sito prima o dopo (senza
sql/355 il bottone non compare, solo il 404 di rpc/preventivo_pdf_esterno_attiva; con sql/355 e il sito vecchio
nulla cambia), backup (sql/BACKUP.md), ANTEPRIMA in fondo al file (richiesti true, gia_eseguito false,
controlli_trovati 4), "CONFERMATO DA TOLI: sql/355", il file (niente drop: va anche dal server MCP), CONTROLLO in
fondo (colonne 2, funzioni 7, trigger 1, controlli_cambiati 4, anon_chiuso true, regole_file 4, pdf_esterni_oggi
uguale all'anteprima). Aggiornato il 18/12 (stesso giorno, prima dell'esecuzione): RPC imposta_totale_pdf_esterno,
trigger anche all'inserimento; riprovato su una copia (PROVA 68 «ok», ROLLBACK = schema identico, CONTROLLO
2/7/1/4/t/0/10 su quella copia). Prerequisiti 07, 24, 25, 46, 65, 71, 92, 161 (si ferma da solo). Indipendente da 316-354.
COSA FA: Acquisti (commerciale) o il titolare, nell'editor delle voci, accanto a «📥 Importa computo del cliente»
premono «📄 Importa preventivo PDF» e scelgono il file: va in preventivi-documenti/<id>/pdf-esterno/ e diventa il PDF
del preventivo. RIUSA le colonne del «📎 PDF esterno per il rappresentante» del titolare (pdf_esterno_titolare_path,
_nome, _caricato_il, già in produzione): database e sito le trattano già come PDF esterno (niente blocco del margine
sql/92, niente sconto del rappresentante sql/258-310, js/13 apre al rappresentante quel PDF, regola dei file
preventivi_documenti_lettura). Non si scrive niente a mano; cliente, sede, rappresentante e progetto restano.
COLONNE NUOVE (tabella esistente: matrice invariata, niente -REGISTRO-CANCELLAZIONI): pdf_esterno_caricato_da
(uuid, senza FK) e pdf_esterno_caricato_da_nome (≤200). TRIGGER trg_preventivi_pdf_esterno (before insert e before
update delle 5 colonne del PDF esterno): all'inserimento, se chi scrive non è il titolare (ruolo_corrente, anche con
«Entra come»), le 5 colonne si svuotano (niente preventivo nuovo con percorso o «caricato da» falsi); in modifica fuori
dalle RPC le cambia solo il titolare (chi e nome li scrive il trigger), gli altri ruoli 42501 anche da console (oggi
nessuna pagina le scrive per altri ruoli).
RPC (security definer, verifica_ruolo commerciale/titolare, informatico = titolare, anon niente):
preventivo_pdf_esterno_attiva() (rilevamento); imposta_pdf_esterno_preventivo(id, path, nome) (bozza non superata da
revisione, .pdf direttamente in <id>/pdf-esterno/, presente in storage.objects; restituisce vecchio_path che il sito
toglie dallo Storage); togli_pdf_esterno_preventivo(id) (solo bozza); invia_preventivo_pdf_esterno(id) (bozza → inviato_a_rappresentante
con inviato_a_rappresentante_il/_da, inviato_a_titolare_il e letti azzerati come l'invio di oggi; serve il PDF e il
rappresentante del cliente; NESSUN controllo delle voci: margine, voci obbligatorie, km; avviso crea_avviso tipo
preventivo_pdf_esterno al titolare «… Non serve la tua approvazione: aprilo per vederlo.», non urgente, se non è il
titolare a inviare; con sql/352 il rappresentante ha l'avviso preventivo_da_far_approvare come oggi);
imposta_totale_pdf_esterno(id, totale) (aggiunta di Erika del 18/12: stessi ruoli, bozza non superata, serve il PDF
importato; scrive preventivi.totale_imponibile arrotondato al centesimo, vuoto = 0 cioè «totale solo nel PDF»,
negativo o ≥ 1 miliardo rifiutato 22023; nessun'altra colonna di totale: l'IVA si calcola da iva_perc, con sconti
sulle voci trg_preventivi_sconto ricalcola come sempre).
TOTALE DAL PDF: dopo la scelta del file il sito (js/174) legge il testo di tutte le pagine con pdf.js e propone
«Totale imponibile del preventivo (€)» (funzione pura trovaTotaleImponibileNelTesto/leggiTotaleImponibileDaTesto:
righe «Totale imponibile» > «Imponibile» > «Totale IVA esclusa/oltre IVA» > «Totale netto» > «Totale» senza IVA,
documento, a pagare o subtotale; importo 1.234,56 sulla riga o da solo sulla riga sotto; a parità vale l'ultimo;
niente di sicuro = campo vuoto). Chi importa controlla e corregge; facoltativo (nessun blocco nuovo). Scritto: anticipo,
provvigione e commessa come gli altri preventivi. «✏️ Correggi il totale» nel riquadro fino all'invio; il «💾 Salva»
delle voci senza voci con prezzo non lo rimette a 0 (js/174 avvolge datiStrutturaPreventivo).
TOTALE VUOTO (campo lasciato vuoto): totale_solo_nel_pdf_esterno(path, totale) = PDF esterno e totale ≤ 0 (regola unica). Solo in quel caso
si saltano i 4 controlli «supera il totale imponibile» dell'anticipo (patch per testo, una riga per funzione:
accetta_preventivo 6 argomenti, preventivi_controllo_esito, emetti_fattura_anticipo, registra_fattura_anticipo);
per gli altri preventivi identici (provato). Vale anche per i preventivi già inviati con il PDF del titolare e
totale 0 (9 nella copia del 18/12). Con il totale 0: anticipo in percentuale = 0 € (la segreteria scrive l'importo),
commessa creata con importo_imponibile 0 e senza posizioni (provato: nessun errore), fattura finale proposta 0 con
l'avviso «gli anticipi coprono tutto» (si scrive l'importo con la nota, come oggi per un importo diverso), margine,
provvigioni da voci, report e KPI di quel preventivo = 0 (le divisioni nel database usano nullif: nessun errore).
REGOLE DEI FILE (solo con lo Storage): preventivi_documenti_pdf_esterno_lettura (titolare, Acquisti, segreteria; il
rappresentante del cliente/preventivo/progetto, anche il capo di sql/161, dopo l'invio; NB la regola che c'era già,
preventivi_documenti_lettura, fa leggere i file del preventivo al rappresentante del cliente anche in bozza: il PDF
importato lo può aprire già prima dell'invio, ed è giusto così perché è per lui), _caricamento (titolare e
Acquisti, bozza, .pdf diretto nella cartella), _eliminazione (titolare sempre, Acquisti in bozza), _dopo_invio
(RESTRITTIVA per la sola cartella pdf-esterno: fuori dalla bozza la toglie solo il titolare).
SITO (js/174, avvolge openPreventivoDetail, disegnaVociPreventivo, preparaAnticipoEsitoPreventivo,
datiAnticipoEsitoPreventivo, datiAnticipoValidi dell'editor, apriAnticipoSegreteria, apriEmissioneAnticipo,
apriEmissione): bottone e riquadro «📄 Preventivo importato» (solo per i file in */pdf-esterno/*, come js/13 e js/46: il «📎 PDF
esterno» del titolare in titolare/ resta nel suo riquadro, senza nascondere «Genera PDF cliente»; totale con
«✏️ Correggi il totale», Apri, Sostituisci, Togli fino all'invio, «📤 Salva
preventivo e invia a titolare e rappresentante»), con il PDF importato «📄 Genera PDF cliente» e il vecchio «📤
Invia» nascosti; riquadro nel riepilogo; anticipo in euro senza il limite del totale (avviso, mai blocco) per il
rappresentante, la segreteria e la fattura d'anticipo emessa. Box del rappresentante (js/13 «nuovi preventivi da
inviare») conta anche i PDF importati; quelli del titolare (js/13 «Hai N preventivi da controllare», js/46
«Preventivi di Acquisti da controllare») NO (decisione di Erika del 18/12: al titolare solo l'avviso; filtro
pdf_esterno_titolare_path vuoto o not like */pdf-esterno/*) (pdf_esterno_titolare_path like */pdf-esterno/*: i PDF caricati dal titolare
nella sua cartella titolare/ restano fuori come prima; senza sql/355 nessun percorso così, risultati identici).
TIPI_AVVISO preventivo_pdf_esterno (📄). Guide info-com-83, info-tit-148, info-rap-65.
ROLLBACK: 355-...-ROLLBACK.sql (ha drop: editor SQL): rimette le 4 righe dei controlli, toglie regole dei file,
trigger, RPC, funzione e le 2 colonne. I PDF già importati restano nelle colonne pdf_esterno_titolare_* (il
rappresentante li vede ancora) e i file nel bucket.

Dopo sql/356 (F21.9 revisioni del documento finale; la scheda della task riservava sql/237, già usato: numero
cambiato da Erika, 337 e seguenti sono della Cassa; decisione E1 di Toli, regola di Erika: nessun blocco nuovo sul
giro; DA ESEGUIRE: preparato e provato il 18/12 su una copia del database locale con 316-329 e 340-355 con i loro
-REGISTRO-CANCELLAZIONI, come la produzione (356-...-PROVA.sql come supabase_admin: «PROVA sql/356 OK», 61 ok, due
volte di fila; con sql/356 anche le PROVA di 350 (91 ok), 351 (72 ok) e 353 (67 ok) passano; ROLLBACK provato CON
revisioni in archivio: schema identico a prima con pg_dump -s, a parte lo Storage finto della prova; riesecuzione
provata; test/revisioni-documento-finale.spec.js con e senza sql/356). In produzione: backup (sql/BACKUP.md),
ANTEPRIMA in fondo al file (gia_eseguito false, prerequisiti true, funzioni_uguali 7, doppioni 0),
"CONFERMATO DA TOLI: sql/356"; il file ha «drop constraint» (vincolo unico e due check allargati): lo esegue Erika
dall'EDITOR SQL, Claude lancia il CONTROLLO in fondo (atteso colonne 8, vincoli 4, vecchio_unico 0, indice 1,
passo_revisione true, funzioni 3, filtro 7, interne_chiuse true, anon false, attiva true, archivio 0). Il sito si
pubblica prima o dopo (senza il file solo il 404 di rpc/revisioni_documento_finale_attiva). Richiede 07, 65, 350,
351, 353, nome_utente_corrente() e utente_effettivo(); si ferma da solo se le 7 funzioni da ridefinire non sono
quelle di sql/350-353 (md5 nel file).
NESSUNA TABELLA NUOVA (matrice dei permessi invariata, niente -REGISTRO-CANCELLAZIONI: il registro delle azioni di
documenti_finali c'è da sql/350). COLONNE NUOVE documenti_finali.revisione (integer, 0 = la prima), revisione_motivo
(matricola_errata | dati_cliente | posizioni_prodotti | certificati | richiesta_cliente | altro), revisione_nota,
revisione_il, revisione_da (FK utenti), revisione_da_nome (perché ESISTE questa revisione), sostituito_da (FK
documenti_finali on delete cascade: la riga del documento che continua; modello sostituito_da di
documenti_team_subappalti, sql/32), sostituito_il. Stato nuovo «sostituito» (solo archivio), passo nuovo «revisione»
nello storico. Vincoli: documenti_finali_revisione_check, documenti_finali_sostituito_check (stato sostituito ⇔
sostituito_da), documenti_finali_una_per_revisione (commessa, tipo, revisione); il vecchio unique (commessa, tipo)
diventa l'indice unico parziale documenti_finali_uno_attivo_per_tipo (where sostituito_da is null).
COME FUNZIONA: il documento ATTIVO tiene sempre la stessa riga (stesso id: storico, scadenze, fascicolo); la nuova
revisione copia la riga com'era (tutte le colonne, anche quelle di sql/351) in una riga d'archivio «sostituito» con
il suo storico, poi il documento riparte «in_raccolta» con revisione + 1 e i dati del giro azzerati (PDF, impronta,
controllo, firma, consegna) e rifà il giro di sql/350; le escluse di una parziale restano aperte sul documento.
RPC NUOVE (security definer, search_path vuoto, verifica_ruolo, «Entra come» compreso, l'informatico vale come il
titolare; anon nessun permesso): revisioni_documento_finale_attiva(); nuova_revisione_documento_finale(id, motivo,
nota) (segreteria, ingegnere, titolare; capo tecnico, tecnico, rappresentante, commerciale, contabile 42501 anche da
console; solo firmato, da_consegnare, inviato, altrimenti 22023 «si corregge senza revisione»; motivo dalla lista,
nota di almeno 5 caratteri con «altro», 23514; archivio 22023; commessa annullata 23514; chiesta da chi non è la
segreteria = avviso documento_finale_revisione alla segreteria). Interna: documento_finale_revisione_json(id).
RIDEFINITE (solo il filtro sostituito_da is null, versioni di prima nel ROLLBACK): documenti_finali_commessa (righe
attive con la revisione + «revisioni» dell'archivio, la più recente prima), cambia_stato_documento_finale,
documenti_finali_scadenze_commessa (la consegna riparte dalla data della revisione, non dalla fine lavori; una
scadenza già aperta non si sposta) di sql/350; registra_dichiarazione_parziale, dichiarazioni_parziali di sql/351;
documenti_finali_per_chiusura, giorni_fine_lavori_invio di sql/353. NON toccate (l'archivio «sostituito» non è nei
loro stati): documenti_finali_da_fare, documenti_da_firmare, firma_documento_finale, registra_invio_documento_finale
(regola del saldo invariata: con le fatture pagate la consegna della revisione passa senza domande),
documenti_finali_da_fascicolo, documento_finale_json, regole dello Storage.
SITO js/175-revisioni-documento-finale.js (dopo js/174): avvolge disegnaStatiDocumentiFinali (bollino «Rev. N»,
motivo, «🔁 Nuova revisione» per segreteria e titolare sotto un documento firmato, in attesa del saldo o consegnato,
avviso giallo se il PDF della cartella Chiusura è più vecchio della revisione, «🗄 Revisioni sostituite (N)» con i
PDF), mandaAlControlloDocFin (con il PDF di prima conferma, nessun blocco) e caricaDaFirmareIngegnere (riga «🔁
Rev. N: sostituisce…» nei da firmare, «🔁 Nuova revisione» per ingegnere e titolare tra i firmati degli ultimi 30
giorni); finestra m-docfin-revisione; tipo di avviso documento_finale_revisione; stato sostituito in STATI_DOCFIN.
js/37: con una revisione > 0 il numero stampato nella finestra e nel PDF (anche «Documento rev.» della DiCo) è
max(file salvati + 1, numero stampato sul PDF sostituito + 1): la prima versione NON si rinumera e la correzione ha
sempre un numero più alto di quello che il cliente ha in mano (prima stampata «Rev. 2» = correzione «Rev. 3»). Il
numero e la data stampati sul sostituito si ricavano dal suo PDF controllato (documento_id della riga d'archivio):
posizione tra i file salvati con lo stesso prefisso e giorno di caricamento. Il PDF della corretta posa stampa sotto
il titolo «REVISIONE 3: sostituisce la Rev. 2 del …, consegnata il …» con il motivo (senza quel PDF: «la versione
precedente»). La revisione interna del database (bollino «Rev. 1» nel gestionale) conta solo le correzioni dopo la
firma. js/172: solo l'attributo data-docfin-firmato sulle righe dei firmati. Guide info-seg-70, info-ing-54. Test
test/revisioni-documento-finale.spec.js. NON FATTO (da decidere): la Rev. N-1 già pubblicata nel fascicolo del
cliente (portale) resta lì accanto alla nuova (nessun segno «sostituita» nel portale); la DiCo generata dal motore
dei PDF stampa il numero della revisione ma non la riga «sostituisce la Rev. …»; l'ingegnere vede il bottone solo
per i firmati degli ultimi 30 giorni.
ROLLBACK: 356-...-ROLLBACK.sql (editor: le revisioni in archivio si CANCELLANO, il loro storico torna sul documento
attivo, il passo «revisione» diventa «indietro»; i PDF restano nella cartella Chiusura; funzioni, vincoli e colonne
come prima; anteprima nel file).
Dopo sql/357 (F22.1 stato 'da riprogrammare': motivo da lista, contatore, uscita a vuoto; la scheda della task
riservava sql/186, già usato: numero dato da Erika il 21/12; regola di Erika: nessun blocco nuovo; ESEGUITO il 21/12 (CONTROLLO OK):
preparato e provato il 21/12 su una copia del database locale (f2110_base): 357-...-PROVA.sql come supabase_admin
«PROVA sql/357 OK», 29 ok, due volte di fila; ROLLBACK e riesecuzione provati; test/stato-riprogrammare.spec.js
TUTTO OK con sql/357 e, dopo il rollback, con RIPROG_SENZA=1). In produzione: backup (sql/BACKUP.md), ANTEPRIMA in
fondo al file, "CONFERMATO DA TOLI: sql/357", il file (niente drop: va anche dal server MCP), CONTROLLO in fondo
(atteso colonne 7, vincoli 4, trigger 1, funzioni 4, trigger_chiuso true, anon false, attivo true, codici_vecchi 0,
proposte 0). Il sito si pubblica prima o dopo (senza il file: solo il 404 di rpc/riprogrammare_attivo, il motivo
scelto dalla lista va solo nel testo). Richiede 07, 43 e nome_utente_corrente().
NESSUNA TABELLA NUOVA (matrice invariata, niente -REGISTRO-CANCELLAZIONI). COLONNE NUOVE schede_lavoro.motivo_codice
(cliente_assente | sede_chiusa | accesso_negato | meteo | mezzo_guasto | materiale_mancante | tempo_insufficiente |
tecnico_malato | altro; solo sulle schede impossibilitato, sulle altre il trigger lo toglie), uscita_vuoto
(da_decidere | addebitare | non_addebitare), uscita_vuoto_appuntamento (giorno dell'appuntamento), _importo (> 0),
_nota, _deciso_da_nome, _deciso_il. Trigger trg_schede_lavoro_riprogrammare (before insert or update, funzione
schede_lavoro_riprogrammare chiusa agli utenti): all'insert la proposta la calcola il DATABASE (cliente_assente +
ordine con appuntamento_richiesto, appuntamento_fissato_il e appuntamento_giorno = data_intervento: il giorno resta
sull'ordine anche quando torna da pianificare), i valori mandati dal sito non contano; all'update le colonne
uscita_vuoto_* cambiano solo da decidi_uscita_a_vuoto (setting toli.uscita_vuoto), altrimenti 42501. RPC
decidi_uscita_a_vuoto(p_scheda_id, p_decisione, p_importo, p_nota) (solo titolare; addebitare richiede l'importo;
solo schede con una proposta), riprogrammati_conteggio(p_dal, p_al) (titolare, capo_tecnico: per motivo, interventi,
uscite proposte, addebitate, importo; per il report del venerdì F24.2, che non c'è ancora), riprogrammare_attivo().
Sito: js/11 (select tc-imp-codice in Esegui intervento passo 2 con 9 motivi, dettagli tc-imp-motivo facoltativi,
obbligatori con «Altro»; motivo_impossibilitato = «Cliente assente — dettagli» anche senza sql/357; motivo_codice
solo con sql/357; finestra m-uscite-vuoto, id usv-, con contatore degli ultimi 7 giorni, «💶 Addebita al cliente»
/ «Non addebitare» e le decise degli ultimi 60 giorni), js/46 (Cosa tocca a me: uscite-vuoto-interventi del
titolare; nella riga da-pianificare del capo tecnico «ultimi 7 giorni: N (Cliente assente 2, …)»). Guide
info-tec-8, info-ct-2, info-tit-150. NON FATTO: l'importo addebitato non entra da solo nella fattura (lo mette la
segreteria; come i fermi di sql/178); riga nel report del venerdì con F24.2.
ROLLBACK: 357-stato-riprogrammare-ROLLBACK.sql (editor, contiene drop: si perdono codici e decisioni, il testo del
motivo resta in motivo_impossibilitato).

Dopo sql/359 (F22.3 reclami e garanzie dopo la chiusura; la scheda della task riservava sql/188, già usato: numero
dato da Erika il 21/12; regola di Erika: nessun blocco nuovo sui flussi di prima; ESEGUITO il 21/12 (CONTROLLO OK), DOPO sql/358: preparato
e provato il 21/12 su una copia del database locale (f2110_base + 357 + 358): 359-...-PROVA.sql come supabase_admin
«PROVA sql/359 OK»; ROLLBACK e riesecuzione provati; test/garanzie.spec.js TUTTO OK con sql/359 e, dopo il rollback,
con GARANZIE_SENZA=1). In produzione: backup (sql/BACKUP.md), sql/358, ANTEPRIMA in fondo al file, "CONFERMATO DA
TOLI: sql/359", il file (niente drop di dati: alter table e create; va anche dal server MCP), CONTROLLO in fondo
(atteso colonne 4, vincoli 3, trigger 3, funzioni 6, trigger_chiusi true, anon false, attivo true, garanzie 0). Il
sito si pubblica prima o dopo (senza il file: solo il 404 di rpc/garanzie_attivo, nessun riquadro). Richiede 07, 45,
358. NESSUNA TABELLA NUOVA (matrice invariata, niente -REGISTRO-CANCELLAZIONI). ordini_lavoro: tipo 'garanzia' (la
colonna non ha vincolo sui tipi); COLONNE NUOVE commessa_id (commesse, on delete set null), reclamo_id
(ticket_clienti, on delete set null), garanzia_causale (difetto_materiale | difetto_installazione |
lavoro_incompleto | cortesia | altro; obbligatoria per il tipo garanzia, vincolo ordini_lavoro_garanzia_check),
garanzia_nota (<= 1000, obbligatoria con «altro»). Trigger trg_ordini_lavoro_garanzia (before insert or update,
funzione ordini_lavoro_garanzia chiusa agli utenti): tipo garanzia (messo o tolto), causale, nota, commessa_id e
reclamo_id solo titolare, segreteria, capo_tecnico (42501; il tecnico aggiorna i suoi interventi come prima);
commessa e reclamo dello stesso cliente, reclamo di tipo reclamo (22023); tolto il tipo garanzia causale e nota si
svuotano; un intervento già in una fattura attiva non diventa garanzia (23514). SENZA FATTURA: trigger
trg_fatture_no_garanzia (fatture tipo_documento fattura sulla scheda di un intervento in garanzia, 23514; le note di
credito restano libere) e trg_fatture_righe_no_garanzia (righe di una fattura con ordini_lavoro_id, scheda_lavoro_id
o ddt_id di un intervento in garanzia, 23514); funzione interna odl_in_garanzia(odl, scheda, ddt). RPC
crea_intervento_garanzia(p_reclamo_id, p_data, p_tecnico_id, p_causale, p_nota) (titolare, segreteria,
capo_tecnico): reclamo non chiuso, tecnico attivo (tecnico o capo_tecnico); crea l'intervento 'garanzia'
pianificato con cliente, sede e commessa del reclamo e reclamo_id, collega ticket_clienti.odl_id e mette il reclamo
in_lavorazione; un solo intervento in garanzia aperto (non completato/annullato) per reclamo (22023, anche col doppio
tocco). garanzie_attivo(). L'appuntamento con il cliente segue sql/43/50 come per tutti gli interventi.
COSTO CON CAUSALE: nessuna colonna; il costo per l'azienda (ore della scheda × tariffa_oraria_standard + totale
dei DDT dell'intervento) lo calcola il buono di lavoro (js/42), solo per chi vede i prezzi.
Sito: js/42 (riquadro «🛡️ Intervento in garanzia (senza fattura)» in «Gestione richiesta» del reclamo, con avviso se
la commessa non è chiusa o manca; buono di lavoro: fuori dalle regole a, b, c, g del "fuori contratto", riquadro con
causale, commessa, reclamo e costo, «🛡️ In garanzia: non si fattura»; scheda della commessa: elenco cmd-garanzie),
js/43 (Schede da fatturare senza le schede in garanzia, con il loro numero; apriBozzaDaScheda si ferma; nel workflow
«🛡️ In garanzia: non si fattura» al posto di «Crea bozza fattura»), js/05 (aggancio in apriTicket), js/01/03/04
(etichetta del tipo), js/55 (Apri schede manutenzione ordinaria non cambia il tipo garanzia), index.html (opzione
nascosta 'garanzia' nei tipi di m-odl e del tecnico, così aprire un intervento in garanzia non ne cambia il tipo).
Guide info-ct-70, info-seg-72. NON FATTO: togliere o cambiare la garanzia dal sito (si fa solo da database, titolare).
ROLLBACK: 359-reclami-garanzie-dopo-chiusura-ROLLBACK.sql (editor, contiene drop: gli interventi in garanzia tornano
«su chiamata» con causale, commessa e reclamo nelle note del capo tecnico, e tornano fatturabili: controllarli).
Dopo sql/360 (F22.4 non conformità grave nel Service; la scheda della task riservava sql/189, già usato: numero
dato da Erika il 21/12; regola di Erika: nessun blocco nuovo; ESEGUITO il 21/12 (CONTROLLO OK), NON richiede 357-359: preparato e provato
il 21/12 su una copia del database locale (f2110_base): 360-...-PROVA.sql «PROVA sql/360 OK» due volte di fila;
ROLLBACK con lo schema identico (pg_dump -s) e riesecuzione; test/non-conformita-grave.spec.js TUTTO OK con sql/360
(anche con 357-359 eseguiti) e, sulla copia dopo il rollback, con NC_GRAVE_SENZA=1). In produzione: backup
(sql/BACKUP.md), ANTEPRIMA in fondo al file (richiesti true, gia_eseguito false, pg_cron true), "CONFERMATO DA TOLI:
sql/360", il file (niente drop: va anche dal server MCP), CONTROLLO in fondo (atteso colonne 12, vincoli 6, trigger 2,
funzioni 6, interne_chiuse true, anon false, attivo true, nc_vecchie 0, lavoro_cron 1). Richiede 07, 65, 352 e
nome_utente_corrente, utente_effettivo, cliente_visibile (si ferma da solo). NESSUNA TABELLA NUOVA (matrice invariata,
niente -REGISTRO-CANCELLAZIONI); policy di schede_lavoro invariate. COLONNE NUOVE di schede_lavoro (elenco in cima).
Trigger trg_schede_lavoro_nc_grave (before insert or update): nc_grave vuole il testo (>= 5 caratteri, vincolo);
all'insert la presa visione vale solo come 'firma' con l'immagine (data e "registrata da" dal database), il resto si
toglie; all'update le colonne della presa visione, dell'email mandata e dell'avviso del giorno dopo cambiano solo dalle
funzioni (setting toli.nc_grave), altrimenti 42501; dopo la presa visione testo, proposta e responsabile non si
cambiano; togliere nc_grave solo titolare e capo tecnico e solo senza presa visione. Trigger
trg_schede_lavoro_nc_grave_avvisi (after insert or update of nc_grave, nc_grave_presa_visione, MAI bloccante):
avviso URGENTE 'nc_grave' (crea_avviso_urgente_evento di sql/352, una volta per scheda e destinatario, rif
schede_lavoro) al ruolo capo_tecnico e al rappresentante_id del cliente, con testo e proposta di intervento; alla
presa visione chiude l'avviso 'nc_grave_presa_visione' della segreteria (quelli di capo tecnico e rappresentante
restano: la proposta va gestita). nc_grave_avvisi_giorno_dopo() (interna): avviso URGENTE
'nc_grave_presa_visione' al ruolo segreteria per ogni non conformità salvata nei giorni prima (ora italiana) senza
presa visione, una volta (nc_grave_avviso_segreteria_il); pg_cron toli_nc_grave_giorno_dopo alle 7:15 UTC (se
pg_cron c'è) e il sito quando la segreteria apre Cosa tocca a me. RPC registra_presa_visione_nc(p_scheda_id, p_modo
'firma' | 'email' | 'email_inviata', p_nome, p_firma, p_email) (titolare, capo_tecnico, segreteria, tecnico solo le
sue schede, rappresentante solo i clienti visibili; Acquisti, ingegnere, contabile 42501),
avvisa_nc_grave_senza_presa_visione() (titolare, capo_tecnico, segreteria), nc_grave_attiva().
Sito: js/11 (spunta «🚨 Non conformità grave» nel passo Anomalie con esempi, testo e proposta; passo Chiusura
«Presa visione del responsabile»: nome, email, «✍️ Firma sul telefono» = finestra m-nc-firma con la tela, «📄 Vedi il
modulo (PDF)»; senza firma una conferma; dopo il salvataggio finestra m-nc-grave con PDF, «✉️ Manda per email»
(mailto come js/50, apriMailNcGrave), «✔️ Presa visione ricevuta per email», «Togli la non conformità»; elenco
m-nc-grave-elenco), js/04 (stampaModuloNcGrave: modulo di comunicazione con firma, nome, data e ora;
sezioneNcGravePDF anche nel rapporto di intervento), js/06 (bollino «🚨 NC grave» nel workflow, riquadro ms-nc-grave
nella scheda, conferma approvando senza presa visione), js/46 (nc-grave-senza-presa-visione per capo tecnico,
rappresentante, tecnico, titolare; nc-grave-giorno-dopo per la segreteria), js/58 (tipi nc_grave e
nc_grave_presa_visione con «🚨 Apri la non conformità»). Guide info-tec-37, info-ct-71, info-rap-66, info-seg-73.
NON FATTO: la firma su schermo generica F16.47 (esclusa dal piano): qui una tela semplice solo per questo modulo; il
PDF non si allega da solo alla mail (si scarica a parte).
ROLLBACK: 360-non-conformita-grave-service-ROLLBACK.sql (editor, contiene drop: si perdono flag, testi, firme e prese
visione; gli avvisi già nati restano nella campanella).

Dopo sql/361 (F22.5 contratto di manutenzione; la scheda della task riservava sql/190, già usato: numero dato da
Erika il 21/12; decisioni di Toli D1 (tutto su clienti_periodicita), D16 (piano fermo alla fine del contratto), E9
(contratto scaduto bloccato dopo 30 giorni, salvo sblocco del titolare); regola di Erika: l'unico blocco è E9, il
resto avvisi o conferme). ESEGUITO il 21/12 dall editor con il -REGISTRO-CANCELLAZIONI (backup pre361, ANTEPRIMA e CONTROLLO OK). NON richiede 96, 114, 118, 124, 357-360 (la regola tolleranza_contratto_gg la
mette se manca, calcola_uscita la usa il sito solo se c'è). Preparato e provato il 21/12 su copie del database
locale (f2110_base, anche con 96, 114, 124): 361-...-PROVA.sql «PROVA sql/361 OK»; ROLLBACK con lo schema identico
(pg_dump -s) e riesecuzione; test/contratto-canone.spec.js TUTTO OK con sql/361 e, sulla copia dopo il rollback, senza.
In produzione: backup (sql/BACKUP.md), ANTEPRIMA in fondo al file, "CONFERMATO DA TOLI: sql/361", il file DALL'EDITOR
SQL (contiene drop constraint: il server MCP lo rifiuta), poi 361-...-REGISTRO-CANCELLAZIONI.sql, CONTROLLO in fondo
(atteso colonne 10, vincoli 6, tutti_intervento true, rate 0, policy 1, trigger 3, funzioni 11, interne_chiuse true,
anon false, origine_canone true, annullato true, regole 2, tolleranza 30). Richiede 07, 40, 46, 58, 62, 65 (si ferma
da solo). Riga di rate_canone in sql/matrice_permessi.csv.
COLONNE NUOVE di clienti_periodicita (elenco in cima): trigger trg_clienti_periodicita_canone, le colonne del canone
le scrivono solo titolare e segreteria (gli altri 42501), quelle dello sblocco solo la RPC. Regole nuove (se mancano):
tolleranza_contratto_gg 30 (gruppo contratti_prezzi, come sql/96) e giro_fisso_oltre_km 60.
TABELLA rate_canone: periodicita_id (cascade), cliente_id, numero, periodo_da, periodo_a, importo, stato
('da_fatturare' | 'fatturata' | 'annullata'), fattura_id, annullata_motivo, _il, creato_da, _nome, creato_il,
aggiornato_il; una rata viva per periodo. RLS: lettura titolare, segreteria, contabile e rappresentante dei clienti
visibili; nessuna scrittura diretta (grant solo select). Registro delle azioni.
Funzioni: contratto_bloccato_calcolo (interna) e RPC contratto_bloccato(p_cliente_id, p_giorno) (titolare,
segreteria, capo_tecnico, commerciale, contabile, rappresentante dei suoi clienti): bloccato se 'non_rinnovato' e il
giorno è dopo la fine, o scaduto da oltre tolleranza_contratto_gg, salvo sblocco_scaduto_fino_al >= oggi. Trigger
trg_ordini_lavoro_contratto_scaduto (before insert or update su ordini_lavoro, solo 'ordinario_programmato' con un
utente, nascita e pianificazione: data, stato, tecnico, appuntamento): 23514 hint 'contratto_bloccato'; copre anche
fissa_appuntamento_intervento e il piano mensile; l'editor SQL passa. sblocca_contratto_scaduto(p_cliente_id,
p_fino_al, p_motivo) solo titolare (fino a un anno; null toglie lo sblocco; chiude le decisioni aperte).
richiedi_sblocco_contratto(p_cliente_id, p_motivo): avviso 'decisione_sblocco_contratto' al titolare (pagina
Decisioni). genera_rate_canone(p_cliente_id) (titolare, segreteria): rate dal canone annuo e dalla periodicità tra
inizio e fine del contratto, annulla le rate da fatturare vecchie (e quelle con la bozza cancellata o la fattura
annullata); le rate già in fattura o in bozza del contratto restano, le nuove partono dopo l'ultimo periodo fatturato
e valgono il canone del contratto (canone annuo x mesi / 12) meno il fatturato, mai sotto zero (arrotondamento che
torna al centesimo; risponde anche gia_fatturato e totale_contratto), avviso 'contratto_canone' al capo tecnico; con modalità 'intervento' annulla le rate da
fatturare. crea_bozza_rata_canone(p_rata_id, p_aliquota) (titolare, segreteria): bozza in fatture con origine
'canone' e competenza del periodo (di nuovo se la bozza è stata cancellata o la fattura annullata).
registra_rinnovo_contratto ridefinita (stessa firma, D16): con 'non_rinnovato' annulla i cicli 'pianificato' dopo
la fine e le rate da fatturare dopo la fine, accorcia alla fine la rata da fatturare a cavallo (importo in proporzione
ai giorni) e conta in rate_fatturate_oltre_fine quelle già in fattura o in bozza oltre la fine (il sito mostra solo un
avviso giallo: nota di credito da valutare); il recupero di sql/58 resta. registra_disdetta_contratto(p_cliente_id,
p_fine, p_motivo, p_note): sposta la fine (tra inizio e fine attuale) e chiama la precedente. emetti_fattura
ridefinita: anche l'origine 'canone'.
Sito: js/177 (riquadri perio-canone-box e perio-blocco-box nella scheda Periodicità: modalità, calcolo del canone =
presidi × cicli × prezzo + uscite × D o quota di giro, D dal calcolo di F16.36 se c'è, giro fisso oltre 60 km con
calendario, clausole con avviso, sede oltre 300 km = conferma al salvataggio; rate, «🧾 Prepara la bozza»; blocco,
«🙋 Chiedi lo sblocco al titolare», «🔓 Sblocca»; fzRateCanone per il gruppo «📋 Da fare» di js/176; tipi di avviso e
decisione), js/08 (rate dopo «Salva periodicità», cicli annullati), js/39 (data di fine della disdetta nell'esito,
«⛔ manutenzioni bloccate» nei Contratti in scadenza), js/43 (avviso nella bozza da buono di un contratto a canone),
js/176. Guide info-seg-75, info-ct-72, info-rap-67, info-tit-152. Senza sql/361 nulla cambia (canoneContrattoPronto
legge la regola giro_fisso_oltre_km).
Prezzi del canone: il capo tecnico nel sito vede solo la modalità, ma da console legge canone_importo,
canone_dettaglio e clausole come le altre colonne di clienti_periodicita (stesse policy di lettura di prima: lasciato
così di proposito, controllo del 21/12).
Piano interventi (js/08): dopo il recupero del contratto i cicli 'annullato' dal giorno di inizio del contratto nuovo
non si mostrano (restano nel database).
NON FATTO (da rimettere in fila): modifica in blocco delle periodicità con registro, differenze sui buoni del capo
tecnico in visione al titolare, ultima fattura e presidi archiviati alla disdetta, prezzi_contratto (sql/118, D1).
ROLLBACK: 361-contratto-manutenzione-ROLLBACK.sql (editor, contiene drop: si perdono rate, canoni e sblocchi; i cicli
'annullato' tornano 'saltato'; l'origine 'canone' resta ammessa se ci sono già fatture canone).

Dopo sql/363 (F22.8 reperibilità; la scheda della task riservava sql/193, già usato: numero dato dal coordinatore il
21/12; regola di Erika: nessun blocco nuovo; DA ESEGUIRE: preparato e provato il 21/12 su una copia del database locale
(f2110_base + 357-361 + 96, 114, 115, 124): 363-reperibilita-PROVA.sql come supabase_admin «PROVA sql/363 OK», 53 ok, due
volte di fila; ROLLBACK e riesecuzione provati; test/reperibilita.spec.js TUTTO OK con sql/363 (capo tecnico a 390 e 1280
px, segreteria a 1280 e 390, tecnico a 390) e, su una copia dopo il ROLLBACK, con REP_SENZA=1; smoke di segreteria, capo
tecnico e tecnico TUTTO OK; matrice dei permessi: righe di turni_reperibilita senza differenze). In produzione: backup
(sql/BACKUP.md), ANTEPRIMA in fondo al file, "CONFERMATO DA TOLI: sql/363", il file (niente drop né delete: va anche dal
server MCP), poi 363-reperibilita-REGISTRO-CANCELLAZIONI.sql DALL'EDITOR, CONTROLLO in fondo (atteso tabella 1, rls true,
policy 4, colonne 2, vincolo 1, trigger 4, cancellazioni_registrate 1, funzioni 6, interne_chiuse true, anon false, attivo
true, turni 0, regola_sabato 1 (0 senza sql/96), fascia_domenica festivo). Il sito si pubblica prima o dopo (senza il file:
solo il 404 di rpc/reperibilita_attiva). Richiede 07, 63, 65, 352 e nome_utente_corrente(); 67 e 96 facoltativi; non
richiede 362.
TABELLA NUOVA turni_reperibilita (id, utente_id -> utenti on delete cascade, dal, al (timestamptz, al > dal, massimo 31
giorni), nota (<= 300), creato_da, creato_da_nome, creato_il, aggiornato_il): RLS lettura titolare, capo_tecnico,
segreteria, tecnico; inserimento, modifica e cancellazione titolare e capo_tecnico (ruolo_corrente); trigger
trg_turni_reperibilita_controllo (il reperibile è un tecnico o capo_tecnico attivo, 22023; chi l'ha creato non si cambia);
trg_registro_azioni (sql/67, la versione con delete nel -REGISTRO-CANCELLAZIONI); righe in sql/matrice_permessi.csv.
ticket_clienti: COLONNE NUOVE fuori_orario ('notte' = prima delle 8 o dalle 17 di un giorno lavorativo, 'sabato',
'festivo' = domenica o festività di sql/63; ora di Roma) e reperibile_id, scritte dal trigger trg_ticket_clienti_reperibile
(before insert or update) SOLO all'arrivo delle segnalazioni e richieste di intervento (dall'ora creato_il); valori scritti a
mano ignorati, nelle modifiche restano quelli di prima. Trigger trg_ticket_clienti_reperibile_avviso (after insert or update
of stato, odl_id, eliminato_il; MAI bloccante): all'arrivo crea l'avviso urgente 'chiamata_reperibile'
(crea_avviso_urgente_evento di sql/352, notifica ed email di F14.6) al reperibile, con cliente, telefono del referente, sede
e titolo (il tecnico non legge le richieste); senza turno al ruolo capo_tecnico («Nessun reperibile nel turno»); si chiude
da solo con «Intervento pianificato», «Richiesta chiusa» o «Richiesta eliminata». Le chiamate arrivate prima del file non
hanno fascia né avviso. Funzioni: fascia_fuori_orario(timestamptz) (autenticati; gemella fasciaFuoriOrario di js/42),
reperibile_del_turno(timestamptz) (interna: il turno iniziato per ultimo se due si sovrappongono), reperibilita_attiva().
REGOLA NUOVA maggiorazione_sabato_perc (gruppo prezzi, vuota, solo se sql/96 c'è).
Sito: js/05 (Calendario team: «📟 Turno di reperibilità» per titolare e capo tecnico, finestra m-turno-reperibilita creata
dal codice con «🌙 Stasera → domattina», «📅 Fine settimana», «🗓️ Settimana intera», conferma se due turni si
sovrappongono, «🗑️ Togli il turno», doppio tocco ignorato; riquadro «📟 Reperibile» nella riga del tecnico e riepilogo dei
turni sopra la griglia; «📟 I tuoi turni di reperibilità del mese» nel calendario del tecnico; riquadro CHIAMATA: «🌙
Chiamata fuori orario», reperibile del turno e, per chi vede i prezzi, uscita fuori orario proposta), js/42 (fascia, D della
sede con calcolaUscita di js/139 dai km e minuti della sede (sql/124; senza km il diritto di uscita minimo con avviso),
maggiorazione = costo operaio all'ora (costoOrarioRegole) × ore della scheda × maggiorazione della fascia (Regole notte,
sabato, festivi) ÷ (1 − margine minimo, 0,71), uscita fuori orario = max(D + maggiorazione calcolata, D × 1,5), riga della
maggiorazione = uscita − D; riquadro «🌙 Intervento fuori orario» nel buono (euro solo a chi vede i prezzi) e riga nei
lavori fuori contratto; fascia dall'ora di inizio della scheda o dalla chiamata collegata), js/43 (riga «Maggiorazione
intervento fuori orario» nella bozza della fattura, origine 'manuale': spuntata solo per gli interventi su chiamata
(richiesta collegata fuori orario, tipo ordinario_chiamata o straordinario); per gli altri, es. manutenzione programmata con
l'ora di inizio della scheda fuori orario (si riempie da sola all'apertura), solo avviso nel buono e riga NON spuntata), js/58 (tipo chiamata_reperibile, «🎫 Apri
la richiesta» tranne al tecnico). Guide info-ct-75, info-seg-78, info-tec-38. Senza sql/363: niente turni, avviso e
reperibile; riga fuori orario, proposta e maggiorazione calcolate dall'ora, nessun errore.
ROLLBACK: 363-reperibilita-ROLLBACK.sql (editor, contiene drop: si perdono i turni; fascia e reperibile delle chiamate
copiati nelle note interne, avvisi aperti chiusi «Annullato: sql/363 tolto», regola del sabato tolta se vuota).

Dopo sql/369 (F22.14 revisione o sostituzione sul prezzo al cliente; numero dato dal coordinatore il 22/12; regola di
Erika: nessun blocco nuovo, nessun importo cambia da solo; DA ESEGUIRE: preparato e provato il 22/12 su copie del database
locale (f2110_base + 94, 95, 96, 114, 115, 120, 124, 357-368): 369-revisione-sostituzione-PROVA.sql come supabase_admin
«PROVA sql/369 OK» (anche con sql/118: fascia_cliente_calcolo) (estintore di un altro cliente, doppio, scelta o proposta
fuori lista rifiutati 23514; il database scrive presidio e chi, butta il resto; update diretto rifiutato 42501 anche al
titolare; scelta dopo di rappresentante del cliente, capo tecnico, segreteria; tecnico, Acquisti, ingegnere e
rappresentante di un altro cliente rifiutati; fascia del cliente e del non cliente; anon senza execute); ROLLBACK con
schema identico (pg_dump -s); test/revisione-sostituzione.spec.js TUTTO OK con sql/369 e, su una copia senza, con
F2214_SENZA=1; regressioni casi-uscita, buono-fattura-ripartenza, tempi-reali con sql/369). NESSUNA TABELLA NUOVA (matrice
dei permessi invariata, niente -REGISTRO-CANCELLAZIONI). In produzione: backup (sql/BACKUP.md), ANTEPRIMA in fondo al file
(atteso gia_eseguito false, regola_soglia true, fasce true, fascia_cliente true), "CONFERMATO DA TOLI: sql/369", il file
(niente drop né delete: va anche dal server MCP), CONTROLLO in fondo (atteso colonna 1, vincolo 1, trigger_buono 1,
funzioni 6, interna_chiusa true, anon false, attivo true, buoni_con_revisioni 0). RICHIEDE 07 e nome_utente_corrente()
(si ferma da solo se mancano; NON richiede 357-368); facoltativi 94, 96, 118. ROLLBACK dall'editor (drop): si perdono le
scelte scritte nei buoni.
COLONNA NUOVA schede_lavoro.revisioni_presidi jsonb [{presidio_id, presidio, proposta sostituzione | revisione |
senza_confronto, scelta sostituzione | revisione | da_decidere, scelta_il, scelta_da_nome, scelta_ruolo, scelta_dove
sul_posto | dopo, scelta_prima, segnalato_da_nome}], vincolo schede_lavoro_revisioni_presidi_check con
revisioni_presidi_valide(jsonb) (al massimo 300 voci), indice parziale schede_lavoro_revisioni_idx. NIENTE PREZZI nel
buono: il confronto si rifà dal catalogo (nessun prezzo da falsificare). TRIGGER trg_schede_lavoro_revisioni (before
insert or update of revisioni_presidi, schede_lavoro_revisioni): all'insert ogni estintore deve essere del cliente del
buono e non doppio (23514), il database scrive «presidio» (tipo, matricola, ubicazione, piano dal registro) e chi ha
scritto la scelta (scelta_dove 'sul_posto'), il resto si butta; lista vuota = colonna vuota. All'update da un utente la
colonna cambia solo con il flag toli.revisione_scelta = 'si' (scegli_revisione_presidio), altrimenti 42501; editor
libero. RPC (security definer, search_path vuoto, anon nessun execute): scegli_revisione_presidio(p_scheda_id,
p_presidio_id, p_scelta) → jsonb (titolare, capo_tecnico, segreteria, rappresentante solo con cliente_visibile; scelta
sostituzione | revisione | da_decidere, 22023 altrimenti; P0002 se il buono o l'estintore non c'è; scelta_dove 'dopo',
scelta_prima); fascia_revisione_cliente(p_cliente_id, p_data) → 'cliente' | 'non_cliente' (clienti visibili, anche il
tecnico per i clienti dei suoi interventi; con sql/118 fascia_cliente_calcolo, senza il primo contratto del cliente in
vigore alla data); revisione_sostituzione_attivo() → true. Regola usata: soglia_revisione_perc (sql/96, 80; «uso da
confermare» in sql/96: è questo). Sito: js/42 (vedi docs/service-manutenzioni.md «Revisione o sostituzione sul prezzo al
cliente (F22.14)»).
Dopo sql/370 (F22.15 abbonamento annuo della sede; la scheda della task riservava sql/199, già usato: numero dato dal
coordinatore; decisione D1: tutto su clienti_periodicita, la tabella contratti non si usa; ESEGUITO in produzione il
22/12/2026 dall'editor (backup pre371, CONTROLLO t|5|95, 105, 125, 135|10|1|t|f|t|0|95|115|t): preparato e
provato il 22/12 su copie del database locale (f2110_base + 357-367 e 369, come la produzione: SENZA 94, 96, 114, 118, 124,
368): 370-abbonamento-annuo-sede-PROVA.sql come supabase_admin «PROVA sql/370 OK» (proposta 8 km = 95 €, 25 km = 105, 50
km = 135, oltre 60 km rifiutata, agente al 10% = 115 €; tecnico, capo tecnico, Acquisti e rappresentante di un altro
cliente rifiutati 42501; firma del rappresentante del cliente: contratto di un anno, 2 controlli degli estintori, bozza
della fattura annuale da 95 € origine 'canone', visita 1 nel giro della zona già pianificato con quota 47,50 €, visita 2
nel giro a 7 mesi e non in quello a 3 mesi; update del canone dal rappresentante da console = 0 righe (RLS), dalla
segreteria sì; preavviso 60 giorni prima una volta sola al rappresentante con il prezzo ricalcolato; rinnovo tacito con
il prezzo nuovo e la nuova bozza; disdetta = nessun rinnovo; anon senza execute, funzioni interne chiuse); ROLLBACK con
schema identico (pg_dump -s) e 370 rieseguibile dopo; test/abbonamento-sede.spec.js TUTTO OK con sql/370 e, su una copia
senza, con F2215_SENZA=1). Correzione del controllo del 22/12 (KO: due chiamate insieme rinnovavano due volte):
lucchetto pg_advisory_xact_lock(hashtext('abbonamenti_rinnovo')) in abbonamenti_rinnovo, attiva_abbonamento_sede e
abbonamenti_nei_giri_interno (rinnovo, firma e trigger dei giri in fila: niente rinnovo, preavviso o visita doppi) e
date rilette con for update; il trigger dei giri non ferma mai il salvataggio del giro (solo warning). Prova a due
sessioni: zsh sql/370-abbonamento-annuo-sede-PROVA-DUE-SESSIONI.sh <copia con sql/370> (fa una copia, segreteria e
titolare chiamano il rinnovo insieme, controlla rinnovi 1, date, controlli 2, fattura 1, tappa 1, preavviso 1, cancella
la copia): «PROVA DUE SESSIONI sql/370 OK»; con la versione di prima rinnovi 2 e controlli 4 (KO riprodotto). NESSUNA
TABELLA NUOVA (matrice dei permessi invariata, niente -REGISTRO-CANCELLAZIONI). In
produzione: backup (sql/BACKUP.md), ANTEPRIMA in fondo al file (atteso richiesti true, gia_eseguito false, modalita 3
valori, regole_gia 0, giri true), "CONFERMATO DA TOLI: sql/370", il file DALL'EDITOR (contiene drop constraint: il server
MCP lo rifiuta), CONTROLLO in fondo (atteso vincolo true, regole 5, prezzi '95, 105, 125, 135', funzioni 10,
trigger_giri 1, interne_chiuse true, anon false, attivo true, abbonamenti 0, prova_prezzo 95, prova_agente 115,
prova_oltre true). RICHIEDE 07, 40, 62, 65, 361 (si ferma da solo se mancano); facoltativo 366 (senza i giri il trigger
non si crea e le visite restano da pianificare come gli altri controlli). ROLLBACK dall'editor (drop): gli abbonamenti
tornano contratti a 'canone' annuale (rate e fatture restano), regole tolte, clienti_periodicita_canone di sql/361.
VINCOLO clienti_periodicita_modalita_fatturazione_check con 'intervento' | 'canone' | 'misto' | 'abbonamento'. REGOLE
(gruppo contratti_prezzi): abbonamento_sede_10km 95, _30km 105, _45km 125, _60km 135 (euro, fino a quei km dalla base,
solo andata) e abbonamento_sede_estintori 3 (estintori per visita); il preavviso usa giorni_preavviso_rinnovo (60) e
l'agente margine_minimo_totale (29): prezzo = per eccesso a 5 € di base × (1 − m) / (1 − m − provvigione). Il contratto:
presidi_contratto.estintore = estintori della sede, periodicità estintore semestrale (2 visite), canone_periodicita
'annuale', canone_dettaglio {tipo 'abbonamento', sede_id, sede, estintori, uscite 2, totale, km, provvigione_perc,
firmato_il, firmato_da_nome, firmato_da_ruolo, nota, poi prezzo_precedente, rinnovato_il, preavviso_per, _prezzo, _il}.
RPC (security definer, search_path vuoto, anon nessun execute; titolare, segreteria, rappresentante solo con
cliente_visibile): abbonamento_sede_proposta(p_cliente_id, p_sede_id, p_km, p_provvigione_perc) → jsonb (prezzo, fascia,
estintori e altri presidi del registro, contratto in vigore, proponibile, motivi; sola lettura);
attiva_abbonamento_sede(p_cliente_id, p_sede_id, p_data_firma, p_km, p_estintori, p_provvigione_perc, p_nota) → jsonb
(firma entro 90 giorni da oggi, estintori 1..3, km fino a 60; contratto di un altro tipo in vigore = 23514, abbonamento
già attivo = 23505; scrive il contratto, un rinnovo in clienti_periodicita_rinnovi se c'era un contratto, i 2 controlli
(annullati quelli pianificati senza intervento), la rata annuale in rate_canone con la bozza della fattura origine
'canone' riga «Abbonamento annuo della sede …», le visite nei giri, avviso 'abbonamento_sede' a segreteria e capo
tecnico); abbonamenti_rinnovo() → jsonb {rinnovati, fatture, preavvisi, nei_giri} (rinnovo tacito dei contratti scaduti
e non disdetti, al massimo 5 anni per volta, prezzo ricalcolato, nuove visite e nuova fattura; preavviso
'abbonamento_rinnovo' al rappresentante del cliente o alla segreteria entro 60 giorni dalla fine, una volta per scadenza;
il rappresentante lavora solo i suoi clienti; lo chiama il sito al caricamento della dashboard della segreteria e dei
Contratti in scadenza, una volta per sessione, niente pg_cron); abbonamento_sede_attivo() → true. INTERNE (nessun
execute agli utenti): abbonamento_regola, abbonamento_prezzo_calcolo, abbonamento_piano_anno, abbonamento_fattura_anno,
abbonamenti_nei_giri_interno (visite nei giri 'pianificato' della stessa zona o comune tra la data del controllo e 6
mesi dopo: intervento ordinario_programmato, tappa con fatturato = canone / 2, porta interventi e ricontrolla del giro).
TRIGGER trg_giri_abbonamenti (after insert or update of data, zona, comune, stato on giri, solo se c'è sql/366): un
giro nuovo o spostato prende le visite degli abbonamenti della sua zona; un errore = solo warning, il giro si salva.
clienti_periodicita_canone ridefinita: uguale a sql/361 ma le colonne del canone le scrive anche la RPC
dell'abbonamento (flag toli.abbonamento = 'si'). Sito: js/39 (proposta e riquadro nella scheda Periodicità, PDF,
righeAbbonamentoBuono), js/177, js/179, js/43, js/03, js/54; guide info-rap-70, info-seg-83.

Dopo sql/371 (correzione di sql/366, giri per zona; ESEGUITO in produzione il 22/12/2026 via MCP, backup pre371, CONTROLLO plpgsql|30|7|f|f): giro_regola
leggeva le regole con leggi_regola, che per una chiave assente si ferma («Regola sconosciuta»), quindi il valore di base
non arrivava mai; in produzione mancano 9 delle 11 regole dei giri (nascono con sql/94 e 114) e salvare un giro si
fermava con «Regola sconosciuta: costo_mezzo_giorno». Ora giro_regola è plpgsql e, se la lettura si ferma, usa il
valore di base. Stessa firma e stessi permessi (chiusa a authenticated e anon); niente tabelle né drop. Rollback:
371-giri-regole-mancanti-ROLLBACK.sql.

Dopo sql/372 (F23.1 incassi: elenco dei solleciti dovuti e cliente bloccato; la scheda della task riservava sql/200,
già usato: numero dato dal coordinatore il 22/12; decisioni D10 di Toli (il gestionale prepara l'elenco, la segreteria
conferma l'invio, NIENTE invio automatico) e D11 (esito SDI con l'export Aruba, altra task); regola di Erika: nessun
blocco nuovo, solo avvisi e conferme; ESEGUITO in produzione il 22/12/2026 via MCP (backup pre304,
ANTEPRIMA f/t/t/4, CONTROLLO 4|t|f|t|3|4); preparato e provato il 22/12 su copie del database locale
(f2110_base): 372-...-PROVA.sql «PROVA sql/372 OK» (sollecito 1 a 8 giorni, 5 giorni fuori, pagata, in RIBA e
contestata fuori, pagata in parte sul residuo, sollecito 2 a 31 giorni con un sollecito, diffida a 65 con due, recupero
20 giorni dopo la diffida e non 5, promessa «📅 Paga il…» in corso fuori e passata dentro; l'elenco non scrive niente,
registra_sollecito della segreteria segna la rata sollecitata e la toglie; rappresentante, commerciale, tecnico e capo
tecnico rifiutati 42501 anche su registra_sollecito; cliente_bloccato vero oltre 30 giorni, non a 30, non per la
contestata, senza importi, rifiutato per il cliente di un altro venditore, per tecnico e capo tecnico; regola cambiata o
tolta = valore predefinito); ROLLBACK con lo schema identico (pg_dump -s) e riesecuzione; test/solleciti-dovuti.spec.js
TUTTO OK con sql/372 e, su una copia senza, TUTTO OK; smoke di titolare, segreteria, contabile, rappresentante TUTTO OK.
NESSUNA TABELLA E NESSUNA COLONNA NUOVA (matrice invariata, niente -REGISTRO-CANCELLAZIONI); nessuna funzione
esistente cambiata (registra_sollecito, stato_aperto_scadenza_fattura e accetta_preventivo restano come sono: la
contestata non cambia lo stato della rata, esce solo dall'elenco). RICHIEDE 07, 46, 47, 62, 272, 308 (si ferma da
solo). FUNZIONI NUOVE: solleciti_dovuti() → righe (scadenza, fattura, cliente, rata, residuo, giorni di ritardo,
solleciti già fatti e ultimo, livello_dovuto, tipo sollecito_1 | sollecito_2 | diffida | recupero, soglia, decide_titolare
(diffida e recupero), contratto_manutenzione (clienti_periodicita in corso: dopo il sollecito 2 lo stop del servizio lo
decide il titolare, solo avviso), promessa passata, email, PEC, referente, telefono): rate di fatture emesse non
contestate, aperte/insolute/sollecitate, con residuo, senza promessa in corso; livello dal numero di solleciti non tolti
(0 → sollecito 1 dopo sollecito_1_gg 7, 1 → sollecito 2 dopo sollecito_2_gg 30, 2 → diffida dopo sollecito_3_gg 60, 3 →
recupero 15 giorni dopo la diffida (fisso, domanda per Toli), da 4 fuori); titolare, segreteria, contabile.
cliente_bloccato(p_cliente_id) → {bloccato, soglia_gg, giorni_max, rate, fatture[]}: rata non contestata con residuo
scaduta da PIÙ di cliente_bloccato_scaduto_gg (30; la regola di sql/62 prima non usata); le promesse non sbloccano;
nessun importo; titolare, segreteria, contabile, commerciale, rappresentante solo dei clienti visibili. solleciti_dovuti_
attivo() (tutti gli autenticati). Interna: solleciti_regola(chiave, predefinito) (leggi_regola in begin/exception;
nessun permesso al sito). Niente anon. SITO: js/184-solleciti-dovuti.js (riquadro «📨 Solleciti da inviare» nella
pagina Fatture sopra «📞 Insoluti e solleciti», con «✉️ Mail» preparata nel programma di posta come js/50, spunte,
«Come l'hai inviato», data e «✅ Conferma invio» = registra_sollecito per riga; «Cosa tocca a me» segreteria «📨
Solleciti da inviare» e titolare «⚖️ Diffide e recuperi del credito da decidere»; avviso giallo della fattura contestata
nella finestra del sollecito; finestra «Accettato dal cliente»: «🔒 Cliente bloccato», anticipo proposto 100%, meno o
senza anticipo = conferma della deroga del titolare). Senza il file (solleciti_dovuti_attivo assente, 404) tutto come
prima. In più, senza SQL: js/46 sulla riga «💶 Anticipi da fatturare» della segreteria conta le fatture d'anticipo
ancora da emettere e quelle oltre fattura_anticipo_entro_gg (1 giorno lavorativo dall'accettazione, «in ritardo»).
In produzione: backup (sql/BACKUP.md), ANTEPRIMA in fondo al file (gia_eseguito false, contestata true, promesse true,
regole 4), "CONFERMATO DA TOLI: sql/372", il file (niente drop né delete: va anche dal server MCP), CONTROLLO in fondo
(funzioni 4, interna_chiusa true, anon false, attivo true, definer 3, search_path 4). ROLLBACK:
372-solleciti-dovuti-cliente-bloccato-ROLLBACK.sql (dall'EDITOR: contiene drop; nessun dato si perde).

Dopo sql/373 (F23.2 fatture dei fornitori: «pagabile / non pagabile» con il motivo e acconto al fornitore con l'OK del
titolare; ESEGUITO il 23/12/2026 via MCP dopo il backup pre373 e "CONFERMATO DA TOLI: sql/373", con il
-REGISTRO-CANCELLAZIONI; ANTEPRIMA f/t/t/t/t/0, CONTROLLO 2/2/0/0/5/4/t/0/5/2/2/0/t come atteso; la scheda della task riservava sql/201, già usato: numero dato dal coordinatore il 22/12; AGGIORNAMENTO
VINCOLANTE del 02/12: fatture_fornitori, scadenze e righe le crea sql/306 (CA.7) e le scrive SOLO l'import di CA.7
(Z-02); questo file NON le crea, NON le scrive e NON aggiunge loro colonne; scadenziario (CA.17,
scadenziario_fornitori_seg), pagamento (CA.12, segna_pagata) e abbinamento fattura ↔ ordine (CA.26, Z-24) NON sono
qui; regola di Erika: nessun blocco nuovo; DA ESEGUIRE, preparato e provato il 22/12 su copie del database locale
(f2110_base + 357-367, 369-371, 304-306 con i -REGISTRO, come la produzione): 373-...-PROVA.sql «PROVA sql/373 OK»
(63 ok, tre volte; correzioni del controllo indipendente del 22/12: acconto residuo, importi tolti ad Acquisti, totale_righe), ROLLBACK con le impronte identiche e riesecuzione (anche due volte di fila), matrice: le 20 righe
nuove giuste e nessuna differenza in più rispetto alla copia senza 373; PROVA di 145, 149, 305, 306, 347 OK con 373;
quella di 304 si ferma nel database locale allo stesso punto con e senza 373 (contratti in «Entra come», non legato
a questo file); test/fatture-fornitori.spec.js TUTTO OK con sql/373 e, su una copia senza, TUTTO OK).
RICHIEDE 07, 67, 71, 145, 149, 304, 306, 347 (si ferma da solo). TABELLE NUOVE: fatture_fornitori_ordini (id,
fattura_id → fatture_fornitori, ordine_id → ordini_fornitori oppure ordine_subappalto_id → ordini_subappalto con sal_id
→ ordini_subappalto_sal facoltativo, metodo automatico | scelto, collegato_da/_nome/_il; uno solo tra i due ordini,
unico per fattura e ordine): il collegamento AL LIVELLO DELL'ORDINE (Z-24) che SCRIVERÀ SOLO la funzione unica di
CA.26; RLS attiva, nessun permesso ad anon, authenticated e service_role, policy di lettura «false» come seconda
serratura (non cassa_accesso_ok: la PROVA di sql/304 conta chi chiede la MFA). ordini_fornitori_acconti (id, ordine_id
→ ordini_fornitori, percentuale 0-100, importo = % dell'importo dell'ordine IVA esclusa, nota, stato da_approvare |
approvato | non_approvato, richiesto_da/_nome/_il, deciso_da/_nome/_il, motivo_decisione obbligatorio per il «no»,
aggiornato_il; un solo acconto aperto o approvato per ordine): RLS, lettura titolare (informatico), segreteria,
commerciale con ruolo_corrente(); capo tecnico, tecnico, rappresentante, ingegnere, contabile no (prezzi d'acquisto);
nessuna scrittura diretta. Registro delle azioni su tutte e due (cancellazioni nel -REGISTRO-CANCELLAZIONI), righe
nella matrice dei permessi (20). FUNZIONI (security definer, search_path vuoto): fattura_fornitore_pagabilita(fattura)
INTERNA (solo service_role, per CA.17, CA.12 e il Regista) → stato, motivi, collegamenti, ritenuta_sal: senza_ordine
(nessun collegamento) | non_pagabile (ordine annullato; merce non arrivata, salvo acconto approvato che copre
l'imponibile della fattura con tolleranza 1% o 5 €: l'acconto è RESIDUO, tolte le fatture dello stesso ordine venute
prima per data, note di credito e fatture stornate da una nota di credito collegata escluse; altrimenti «acconto già
coperto da fattura N»; righe arrivate senza DoP, stessa regola di js/110; omologazione
diversa non vista; ordine al subappaltatore annullato; nessun SAL o SAL di un altro ordine; dichiarazione del
subappaltatore mancante o da rifare QUANDO SERVE: commessa in fine lavori o chiusa, ordine chiuso o SAL al 100%, come
sql/347) | pagabile. fatture_fornitori_pagabili() (titolare, segreteria, commerciale; gli altri 42501 anche da
console): una riga per fattura da pagare (fuori note di credito, integrazioni e autofatture, fatture con tutte le rate
pagate; al massimo 500) con fornitore, numero, data, stato, motivi, collegamenti (codice, stato, commessa, acconto
approvato, SAL con %, lordo, ritenuta, netto) e ordini/DDT scritti nell'XML; netto, prima scadenza aperta e proposta
(netto meno la ritenuta di garanzia dei SAL collegati) SOLO a titolare e segreteria; ad Acquisti i collegamenti senza
acconto, lordo, ritenuta e netto del SAL (resta la %); mai IBAN, righe o dati della Cassa; al massimo 500 righe con
totale_righe (tutte quelle da pagare: il sito mostra l'avviso giallo «Mostrate le prime 500 fatture su N»). richiedi_acconto_ordine(ordine, %, nota) (titolare, commerciale; non su ordini annullati o da approvare; 23505 se
c'è già un acconto aperto; chiesto dal titolare = già approvato). decidi_acconto_ordine(acconto, approvato, motivo)
(SOLO titolare, «Entra come» compreso; «no» con il motivo di almeno 3 caratteri; una volta sola).
fatture_fornitori_pagabili_attivo(). SAL al 50%: la proposta «metà importo meno la ritenuta» è già di sql/149
(registra_sal_subappalto), qui non cambia. SITO: js/185-fatture-fornitori.js (riquadro «🧾 Fatture dei fornitori:
si possono pagare?» nella pagina Fatture sotto «Insoluti e solleciti», acconto sulla riga dell'ordine con un posto
in js/27, avanzamento dalle posizioni posate nella finestra «+ SAL» con avanzamento_posa_fasi di sql/180, «Cosa tocca
a me» di segreteria, Acquisti e titolare). Guide info-seg-85, info-com-84, info-tit-157 (il contabile non si usa).
RESTA a CA.26: scrivere fatture_fornitori_ordini (la funzione unica dell'abbinamento): fino ad allora ogni fattura è
«Senza ordine collegato». RESTA a CA.17: lo scadenziario con IBAN e importi per la segreteria
(scadenziario_fornitori_seg), che può leggere fattura_fornitore_pagabilita. RESTA a CA.12: registrare il pagamento
(segna_pagata), anche dell'acconto (con la fattura d'acconto del fornitore). In produzione: backup (sql/BACKUP.md),
ANTEPRIMA in fondo al file (gia_eseguito false, fatture_306 true, dichiarazioni_347 true, documenti_145 true, sal_149
true, fatture 0), "CONFERMATO DA TOLI: sql/373", il file (niente drop né delete: va anche dal server MCP),
-REGISTRO-CANCELLAZIONI dall'editor, CONTROLLO in fondo (tabelle 2, policy 2, permessi_collegamenti 0,
scrittura_acconti 0, funzioni 5, sito 4, interna_chiusa true, anon 0, search_path 5, registro 2, cancellazioni 2, righe
0, attivo true). ROLLBACK: 373-fatture-fornitori-pagabili-acconti-ROLLBACK.sql (dall'EDITOR: contiene drop; si ferma se
ci sono collegamenti o acconti).

Dopo sql/374 (F23.5 consuntivo e margine reale della commessa; ESEGUITO il 23/12/2026 via MCP dopo il backup pre373 e "CONFERMATO DA TOLI: sql/374"; ANTEPRIMA f/t/t/1/t/t (dopo 373), CONTROLLO 2/1/2/f/t come atteso; la scheda della task riservava sql/202, già usato:
numero dato dal coordinatore il 22/12; AGGIORNAMENTO VINCOLANTE del 02/12: fatture_fornitori (sql/306) si legge SOLO
dentro la funzione, sommata, attraverso il collegamento fattura ↔ ordine di sql/373; regola di Erika: nessun blocco
nuovo; DA ESEGUIRE, preparato e provato il 22-23/12 su copie del database locale (f2110_base + 357-367, 369-372,
304-306 con i -REGISTRO, come la produzione; e la stessa + sql/373): 374-...-PROVA.sql «PROVA sql/374 OK» (37 ok, due
volte di fila, con e senza sql/373), ROLLBACK con le impronte delle funzioni identiche alla copia senza 374 e
riesecuzione; test/consuntivo-commessa.spec.js TUTTO OK con sql/374 e, su una copia senza, TUTTO OK).
RICHIEDE 07, 30, 31, 37, 38, 62, 149 (si ferma da solo); FACOLTATIVI 306 + 373 (fatture dei fornitori collegate).
NESSUNA TABELLA NUOVA, NESSUNA COLONNA: matrice dei permessi invariata, niente -REGISTRO-CANCELLAZIONI. Nessuna funzione
esistente cambiata. FUNZIONI (security definer, search_path vuoto): consuntivo_commessa(commessa) → jsonb, SOLO
titolare (informatico = titolare; con «Entra come» un altro ruolo e tutti gli altri ruoli 42501 anche da console;
22023 senza commessa, P0002 se non c'è): PREVISTO ricavo = commesse.importo_imponibile + imponibile dei preventivi dei
lavori extra accettati (come importi_extra_commesse di sql/56), costo = Σ quantità × costo_unitario delle voci del
preventivo e degli extra (come il margine dell'editor, js/75), ore stimate delle lavorazioni; REALE costo = ordini ai
fornitori non annullati (anche da approvare, contati a parte) + consumabili e noli non annullati (costo vuoto = 0,
contati a parte) + ore dei dipendenti nel giornale senza quelle da confermare × costo_operaio_giorno /
giornata_prezzo_ore (Regole; 150 € e 8 ore se mancano) + importo_lordo dei SAL dei subappaltatori (ordini non
annullati; ordinato e ore dei subappaltatori a parte); stesso ricavo; margine € e % previsto e reale; aree materiali
(categorie materiale, trasporto, servizio, altro ↔ ordini), consumabili_noli (nolo ↔ richieste di integrazione),
manodopera (manodopera ↔ ore + SAL) con lo scostamento; fatturato_cliente (fatture emesse della commessa e d'anticipo
del preventivo meno le note di credito collegate, solo informazione); fatture_fornitori (solo con 306 + 373: numero e
imponibile sommato, note di credito TD04/TD08 in meno, sugli ordini e sugli ordini ai subappaltatori; SOLO controllo,
NON sommato al costo). Solo lettura. consuntivo_commessa_attivo() (tutti gli autenticati). SITO: js/186 (riquadro
«📊 Consuntivo e margine reale», #cmd-consuntivo nella scheda «Commessa e documenti» dopo la fattura finale, solo
titolare; causali dalle aree sopra 50 € e il 5% del previsto, ore oltre la stima, lavori extra; avvisi gialli: ore
da confermare, noli senza costo, subappalti non ancora a SAL, fatture dei fornitori sopra l'ordinato, margine reale
sotto margine_minimo_totale). Guida info-tit-158. js/49 (Ore cantiere) NON cambia: la vede anche il capo tecnico,
niente costi lì. In produzione: backup (sql/BACKUP.md), ANTEPRIMA in fondo al file (gia_eseguito false,
subappalti_149 true, regole_62 true, costo_giorno 1, fatture_306 true, collegamenti_373 false o true dopo sql/373),
"CONFERMATO DA TOLI: sql/374", il file (niente drop né delete: va anche dal server MCP), CONTROLLO in fondo
(funzioni 2, definer 1, search_path 2, anon false, attivo true). ROLLBACK: 374-consuntivo-margine-reale-ROLLBACK.sql
(dall'EDITOR: contiene drop; nessun dato si perde).

Dopo sql/375 (F23.3 prezzi bloccati e aumenti «materie prime» dopo l'ordine; ESEGUITO il 23/12/2026 via MCP dopo il backup pre373 e "CONFERMATO DA TOLI: sql/375", con il -REGISTRO-CANCELLAZIONI; ANTEPRIMA f/t/0/t/f (dopo 373, senza 241), CONTROLLO 1/1/0/2/6/5/t/0/6/1/1/0/materie_prime/t come atteso; numero dato dal coordinatore il 23/12;
la scheda diceva «nessun SQL nuovo», ma le righe delle fatture (sql/306) non le legge nessun ruolo, la tolleranza va
nelle Regole e la decisione del titolare va salvata: serve un file; regola di Erika: nessun blocco nuovo; DA
ESEGUIRE, preparato e provato il 23/12 su copie del database locale (f2110_base + 357-367, 369-372, 304-306 con i
-REGISTRO, come la produzione; con e senza 241 + 373): 375-...-PROVA.sql «PROVA sql/375 OK» in tutte le combinazioni
(375 da solo 51 controlli, con 241 51, con 373 73, con 241 + 373 75; correzioni del controllo indipendente del 23/12: parole strette e righe uguali alle voci dell'ordine), ROLLBACK con lo schema identico (pg_dump) e riesecuzione, matrice: le 10 righe
nuove giuste e nessuna differenza in più rispetto alla copia senza; test/prezzi-bloccati-aumenti.spec.js TUTTO OK
con 375 + 241 + 373, con 375 da solo (F233_SOLO375=1) e, su una copia senza 375 (F233_SENZA=1), TUTTO OK; fatture-fornitori, ordini-sopra-offerta, ordini-liberi
TUTTO OK con 375). RICHIEDE 07, 62, 67, 71, 306 (tutti in produzione; si ferma da solo); FACOLTATIVI 241 (offerta
per posizione) e 373 (collegamento fattura ↔ ordine), letti solo se ci sono; NON richiede 313. REGOLE (gruppo
offerte, le stesse chiavi e righe di sql/313 con «where not exists»: chi arriva prima le inserisce; se 375 va prima
di 313, l'ANTEPRIMA di 313 trova regole_gia_presenti 2 e il CONTROLLO resta 7): offerte_tolleranza_aumenti_perc 1 e
offerte_tolleranza_aumenti_euro 20 (O5, vale il minore; 0 € = solo la percentuale). TABELLA NUOVA
fatture_fornitori_aumenti_decisioni (id, fattura_id unico → fatture_fornitori, accettato, totale_aumenti, motivo
obbligatorio (3 caratteri) per il «non dovuto», deciso_da/_nome/_il): RLS, lettura titolare (informatico) e segreteria
con ruolo_corrente(), nessuna scrittura diretta; registro delle azioni (cancellazioni nel -REGISTRO-CANCELLAZIONI);
matrice 10 righe. FUNZIONI (security definer salvo la prima, search_path vuoto): categoria_aumento_fattura(testo)
(immutable, parole strette: materie_prime = «materie prime», «incremento», aumento/supplemento/maggiorazione/
sovrapprezzo/rincaro/adeguamento seguiti entro 2 parole da prezzi/listino/materie/costi/tariffe o con una %;
trasporto = spese/costo/contributo/servizio di trasporto/spedizione/consegna/sponda/corriere, riga che inizia con
trasporto/spedizione/corriere, porto franco/assegnato, franco destino/partenza/cantiere; imballo = imballo/
imballaggio, bancale o pallet da solo o con reso/cauzione/a perdere; NON: Contributo RAEE/CONAI, lavori di
adeguamento, Supplemento per colore RAL, Aumento di potenza, Sponda idraulica, Kit porto d'armi, Pallet di cartelli);
fattura_fornitore_aumenti(fattura) INTERNA (solo service_role, per CA.17, CA.12 e il Regista) → jsonb esito
senza_ordine (senza 373 o senza ordine al fornitore collegato) | nessuno | tolleranza (totale delle righe fuori
ordine <= minore tra % della merce = imponibile meno gli aumenti, e soglia in euro) | da_decidere | accettato |
non_dovuto, righe (posizione, descrizione, importo, categoria), totale, base, tetto, perc, euro, ordini, decisione;
una riga è «nell'ordine» se è uguale (o contenuta, almeno 8 lettere) a una voce di un ordine collegato, se un ordine collegato non annullato ha una voce della stessa categoria o se l'offerta (241,
revisione in vigore quando l'ordine è nato) la prevede: aumento fisso o percentuale (la clausola aperta no), trasporto
a parte/franco o con importo o sponda, imballo con importo. fatture_fornitori_aumenti() (titolare, segreteria,
commerciale; gli altri 42501): fatture da pagare (stessi filtri di sql/373) con esito tolleranza, da_decidere,
accettato, non_dovuto; importi solo a titolare e segreteria; al massimo 500. decidi_aumento_fattura_fornitore(fattura,
accettato, motivo) SOLO titolare («Entra come» con un altro ruolo 42501), una volta sola (23505), solo da_decidere
(23514). riferimento_offerta_ordine_fornitore(ordine) (titolare, segreteria, commerciale; il rappresentante no) →
numero_offerta, data_offerta, revisione, aumento_tipo; null senza 241, ordini liberi o senza offerta per posizione.
aumenti_fatture_fornitori_attivo(). NON tocca le funzioni di sql/373: fattura_fornitore_pagabilita resta com'è, il
sito unisce i due esiti; CA.17/CA.12 dovranno leggere anche fattura_fornitore_aumenti. SITO: js/27 (PDF dell'ordine:
sotto il totale «Prezzi come da offerta; nessun incremento (materie prime, trasporti, imballi) non indicato
nell'offerta», ordini liberi «…nell'ordine», SEMPRE, anche senza 375; con 375 + 241 nei Riferimenti «Come da
Vs. offerta n. X del gg/mm/aaaa» (nella stessa riga, senza ripeterla) e con la clausola aperta «aumenti solo se comunicati e accettati per iscritto
prima della spedizione»; verificaAumentiFattureFornitoriDisponibili, leggiRiferimentoOffertaOrdine), js/185
(leggiFattureFornitoriPagabili unisce fatture_fornitori_aumenti: da_decidere = «⛔ Non pagabile»; riquadro
dell'aumento sotto la fattura con «✅ Accetta l'aumento» / «✖ Non dovuto» per il titolare; Cosa tocca a me del
titolare «Aumenti in fattura da decidere»; la segreteria li conta nelle non pagabili). Guide info-com-85,
info-seg-86, info-tit-159. In produzione: backup (sql/BACKUP.md), ANTEPRIMA in fondo al file (gia_eseguito false,
prerequisiti true, regole_gia_presenti 0 (2 se 313 è già eseguito), collegamenti_373 e offerte_241 false finché non
sono eseguiti), "CONFERMATO DA TOLI: sql/375", il file (niente drop né delete: va anche dal server MCP),
-REGISTRO-CANCELLAZIONI dall'editor, CONTROLLO in fondo (tabella 1, policy 1, scrittura 0, regole 2, funzioni 6,
sito 5, interna_chiusa true, anon 0, search_path 6, registro 1, cancellazioni 1, decisioni 0, categoria
materie_prime, attivo true). ROLLBACK: 375-prezzi-bloccati-aumenti-fattura-ROLLBACK.sql (dall'EDITOR: drop e
delete; si ferma se ci sono decisioni; le regole restano se sql/313 è eseguito).

F23.6 export delle fatture verso Aruba ed esito SDI (decisione D11 di Toli: le fatture restano emesse dal gestionale;
E5: natura N6.x nell'XML). NESSUN SQL NUOVO (numero 376 non usato): la scheda chiedeva un generatore JS e le colonne
esito_sdi/_il/_nota/_file con la RPC registra_esito_sdi; correzioni del coordinatore del 23/12: lo stato SDI c'è già
(fatture.stato_sdi e stato_sdi_il di sql/308, li scrive SOLO il collegamento Aruba di CA.11; dal sito 42501, provato
anche dalla console della segreteria) e il generatore dell'XML c'è già nel database: fattura_xml_fatturapa di sql/330
(CA.10, preparato e controllato l'11/12, DA ESEGUIRE, nel ramo cassa con js/132a). Per non avere due generatori
che si separano, js/187 NON rifà l'XML: chiama fattura_xml_fatturapa (aggiunta a RPC_SOLA_LETTURA_DB di js/01) e
aggiunge lo scarico singolo («🧾 XML per Aruba» nella fattura emessa o annullata, solo se js/132a non c'è) e a blocchi
(riquadro «🧾 Export per Aruba» nella pagina Fatture: fatture e note di credito emesse nel periodo in un .zip fatto
con XLSX.CFB come js/155, al massimo 500, quelle con errori fuori dallo zip con il motivo, stato SDI accanto se c'è).
Solo titolare e segreteria (il contabile non si usa: niente riquadro; la funzione del database lo ammette come
sql/330). Senza sql/330 (fatturapa_xml_attivo 404) nulla di nuovo. Provato il 23/12 su una copia del database
locale (f2110_base + 357-367, 369-372, 304-306 con i -REGISTRO, con 308; poi + sql/330 come postgres, controllo
16 7 2 t t 0) con test/export-aruba.spec.js e i dati FINTI di test/export-aruba-dati.sql: senza 330 TUTTO OK
(F236_SENZA=1); con 330 TUTTO OK: con i dati dell'azienda finti, fuori dallo zip con il motivo la fattura senza
codice né PEC, quella del condominio (tipo e causale della ritenuta non caricati) e quella d'anticipo (TD01 o TD02
non deciso); caricate per prova RT02/A e TD02, 7 XML VALIDI per lo schema ufficiale 1.2.2 (xmllint con
strumenti/fatturapa del ramo cassa): ordinaria 22%, riga N1 + split payment (EsigibilitaIVA S, si paga 1050),
inversione contabile N6.7, condominio con DatiRitenuta, nota di credito TD04 con la fattura collegata, fattura
annullata, anticipo TD02; XML singolo valido; tecnico, rappresentante, commerciale, capo tecnico rifiutati dal
database (42501). PRIMA DELL'USO: sql/330 in produzione, dati dell'azienda e del trasmittente caricati con la fonte,
le decisioni del commercialista (anticipo TD01/TD02, ritenuta del condominio, rimessa diretta e RID) e la domanda
9.a a Toli (numerazione di Aruba). Esiti dello SDI dal file di Aruba o da n8n: restano a CA.11.

F23.7 avviso di incoerenza tra il regime IVA della fattura e il cliente (aggiornamento vincolante del 03/12: la natura
N6.1-N6.9 c'è già con sql/308, vincoli e salva_bozza_fattura NON toccati; NESSUN SQL, il numero 204 non è usato).
Sito: js/188-avviso-regime-iva.js, riquadro giallo «⚠️ Regime IVA da controllare» (id mfat-regime, sotto il
promemoria della finestra m-fattura) nella bozza e nella fattura emessa SOLO per titolare e segreteria, mai un blocco.
Casi: split payment in fattura e non nel cliente o il contrario; righe N6.x per un cliente privato (tipo_cliente) o
senza partita IVA, per un cliente senza reverse_charge (ordinario), con natura diversa da natura_reverse_charge;
cliente in reverse charge con la fattura con IVA (nella bozza lo dice già js/166, non ripetuto); ritenuta del
condominio a chi non è condominio_ritenuta (nella bozza: l'emissione verrà rifiutata) o condominio senza ritenuta;
cliente in_procedura. Nella fattura emessa i dati vengono da fattura_importi_fiscali (riepilogo per natura,
split_payment, ritenuta_aliquota, segnalazioni condominio_senza_ritenuta e cliente_in_procedura), nella bozza dalle
scelte della maschera (js/43, js/132); nessun conto rifatto, nessuna scrittura. Nota di credito esclusa (segue la sua
fattura). Riga gialla nella finestra di emissione dalla bozza con il numero degli avvisi. Senza
campi_fiscali_fatture_attivi nulla di nuovo; senza condizioni_contrattuali_attive (sql/342) solo i controlli del
reverse charge e del tipo di cliente mancano. Provato il 23/12 su una copia del database locale (f2110_base +
357-367, 369-372, 304-306 con i -REGISTRO) con test/avviso-regime-iva.spec.js e i dati FINTI di
test/avviso-regime-iva-dati.sql: TUTTO OK (10 fatture emesse con il testo atteso per segreteria e titolare, due in
regola senza avviso, bozza con spunta split e N6.7 che fanno comparire e sparire l'avviso, salvataggio non bloccato,
riga nella finestra di emissione, tecnico, rappresentante, commerciale, capo tecnico e contabile senza riquadro,
importi fiscali negati dal database a tecnico, rappresentante e capo tecnico, senza la funzione dei campi fiscali come
prima, fatture emesse identiche prima e dopo); test/fatture-segreteria.spec.js TUTTO OK sulla stessa copia. Guide:
info-seg-89, info-tit-162. RIMANDATO a dopo CA.10/CA.11 (Cassa): lettura dall'XML delle fatture importate (lo stesso
controllo varrà per quelle).

Dopo sql/376 (F24.1 email degli avvisi: riepilogo delle 8:00 e sintesi delle 17:00 mandati da n8n; la scheda della
task riservava sql/205, già usato: numero dato dal coordinatore il 23/12; DA ESEGUIRE, preparato e provato il 23/12 su
una copia del database locale (f2110_base + 357-367, 369-372, 304-306 con i -REGISTRO); richiede 07, 30, 31, 63, 65,
67, 70, 128, 268 e pgcrypto (si ferma da solo); NON richiede la parte esterna di F14.6 (Edge Function, VAPID, Brevo):
legge solo la tabella avvisi di F14.5 e, se c'è, avvisi_invio_impostazioni di sql/66; il file NON ha drop né
cancellazioni (server MCP); CONTROLLO in fondo (atteso tabelle 3, policy 2, scrittura 0, funzioni 14, sito 4, anon 1,
interne_chiuse true, search_path 14, registro 3, cancellazioni 3, preferenze 0, invii 0, chiave false, maschera true,
attivo true); ANTEPRIMA: gia_eseguito false, prerequisiti true, persone_con_email, riepilogo_66 false; matrice: 30
righe in sql/matrice_permessi.csv). COSA FA: avvisi_da_notificare(p_chiave, p_momento 'mattina' | 'sera',
p_sito_url, p_prova, p_ripeti) → jsonb {momento, giorno, prova, esito, gia_preparato, persone, email: [{utente_id,
nome, ruolo, email, oggetto, testo, html, voci}]}: la chiama il workflow n8n con la chiave pubblica del sito (anon) e
la chiave dedicata nell'intestazione x-toli-chiave (o p_chiave); il database tiene solo l'impronta sha256
(avvisi_email_chiave, come controllo_orario_n8n di sql/63); senza chiave o con la chiave sbagliata 42501 (HTTP 401).
MATTINA: a ogni persona attiva con l'email valida in anagrafica e la mattina accesa i SUOI avvisi aperti con la
scadenza passata o di oggi (ora italiana), con le regole di miei_avvisi senza «tutti» (suoi, del suo ruolo, risaliti
a lui come responsabile o titolare; informatico = titolare); sezioni «⏰ Scaduti» e «📅 Da fare oggi», massimo 40 voci
per sezione («… e altre N»), link SITO#/avviso/<id>; chi non ne ha non è nell'elenco. SERA: solo capo tecnico e
titolare con la sera accesa: «📁 Commesse da prendere in carico» (stato materiali_ordinati), «❓ Domande» (aperte a
lui o al suo ruolo; al capo tecnico le risposte arrivate oggi alle sue; al titolare anche quelle di tutti oltre la
scadenza), «🚚 Materiali in ritardo» (ordini ai fornitori ordinati/confermati e consumabili/noli evasi con l'arrivo
previsto passato, commesse aperte, come js/29), «🧾 Spese con esito oggi» (ordini liberi approvati o non approvati
oggi, sql/128; richieste di acquisto prese in carico, inviate, arrivate o annullate oggi, sql/268); sezioni vuote
tolte, tutte vuote = niente email. PREZZI: per capo tecnico, tecnico, rappresentante e ingegnere ogni importo in euro
dei testi diventa «(importo nel gestionale)» (email_avvisi_testo_ruolo); l'importo degli ordini liberi solo al
titolare. HTML con i testi protetti (email_avvisi_html). Solo nei giorni lavorativi (giorno_lavorativo; p_prova
anche negli altri), una volta al giorno per momento (indice unico su giorno e momento; la seconda chiamata dà
gia_preparato e nessuna email, p_ripeti = di nuovo; p_prova = senza limiti, segnata prova). Se il riepilogo della
Edge Function di sql/66 è acceso (riepilogo_attivo) la mattina non prepara niente (niente doppioni). Le email NON le
manda il database: le manda n8n. RPC del sito (js/189-email-avvisi.js, riquadro «✉️ Email degli avvisi» in cima alla
finestra 🔔 Avvisi, avvolge apriAvvisi come js/59): mia_email_avvisi (mattina, sera, sera_prevista, ha_email, come;
al titolare anche spente, senza_email, chiave_impostata, ultime 6 preparazioni), imposta_mia_email_avvisi(mattina,
sera) (solo per sé, NON con «Entra come»: 42501), anteprima_email_avvisi(momento, indirizzo) (la propria email di
oggi senza mandarla, anche se spenta o senza email), email_avvisi_attiva. Guide: info-tit-163, seg-90, con-16, ct-81,
tec-43, com-87, rap-72, ing-55. Senza sql/376: nessun riquadro (email_avvisi_attiva 404), nessun errore. REGISTRO:
trg_registro_azioni sulle tre tabelle (destinatari e impronta non registrati), cancellazioni nel
376-...-REGISTRO-CANCELLAZIONI (editor; rieseguendo il file principale va rieseguito anche questo). ROLLBACK:
376-...-ROLLBACK.sql (editor: drop delle 14 funzioni e delle 3 tabelle; spegnere prima il workflow). PROVE (23/12):
376-...-PROVA.sql «PROVA sql/376 OK (72 controlli)» due volte di fila (con i casi della maschera degli importi: 1,234.50 €, 1.234,50 €, €1,234,567.89, EUR, euro, numeri senza simbolo che restano; corretta il 23/12 dopo il controllo, rifatta su una copia nuova); ROLLBACK con lo schema identico (pg_dump -s)
e riesecuzione; matrice dei permessi: le tre tabelle come nel CSV (le altre differenze della copia c'erano già senza
376); chiamate di n8n simulate con curl/fetch sul PostgREST locale (senza chiave e con la chiave sbagliata 401, avviso
scaduto di prova del tecnico nell'email con oggetto «TOLI Fire: 1 avviso da fare (1 scaduto)» e link, seconda
chiamata del giorno vuota, sera solo capo tecnico e titolare, anon non legge le tabelle);
test/email-avvisi.spec.js TUTTO OK (riquadro per i 7 ruoli usati, sintesi solo capo tecnico e titolare, anteprima del
tecnico a 390 px con l'avviso scaduto, email spenta → fuori dall'elenco di n8n, titolare vede chi l'ha spenta,
console del tecnico senza le scelte degli altri, senza sql/376 finestra Avvisi come prima).
ACCENDERE L'INVIO (Erika, DOPO sql/376 in produzione; nessuna email parte prima):
  1. Chiave dedicata, dall'editor SQL: select encode(extensions.gen_random_bytes(32), 'hex') as chiave; poi
     select public.imposta_chiave_email_avvisi('<la chiave>'); copiarla SUBITO nella credenziale di n8n (punto 3),
     MAI in un file del repository, in un messaggio o in un log. Per cambiarla: rifare il punto 1 e aggiornare la
     credenziale.
  2. n8n (istanza esistente): Workflows → Import from File → n8n/email-avvisi.json del repository. Arriva SPENTO
     (active false), fuso orario Europe/Rome, trigger alle 8:00 e alle 17:00 dal lunedì al venerdì (le festività le
     salta il database).
  3. Nodo «Prepara le email (database)»: Credential → Create new → «Custom Auth» con
     {"headers": {"apikey": "<chiave pubblica anon del sito, quella di js/01>", "x-toli-chiave": "<chiave del punto 1>"}}.
  4. Nodo «Configurazione (DA COMPILARE)»: indirizzo_supabase = https://<ref del progetto>.supabase.co (senza / in
     fondo), indirizzo_sito = l'indirizzo del sito dei dipendenti con / in fondo (per i link #/avviso/...).
  5. Nodo «Manda l'email (DA CONFIGURARE)»: credenziale SMTP della posta aziendale (es. Microsoft 365:
     smtp.office365.com, porta 587, STARTTLS, una casella con SMTP AUTH attivo) e mittente (fromEmail) un indirizzo
     aziendale di quella casella. In alternativa il nodo «Microsoft Outlook» (Send a message) con gli stessi campi:
     a = {{ $json.email }}, oggetto = {{ $json.oggetto }}, corpo HTML = {{ $json.html }}.
  6. PROVA senza mandare a tutti: nel nodo HTTP aggiungere per una volta "p_prova": true al corpo e lanciare «Execute
     workflow» partendo da «Momento: mattina»: guardare l'uscita del nodo HTTP (elenco email) e, se va, scollegare il
     nodo email o mandare solo il primo elemento. In alternativa ognuno vede la sua con «👁️ La mia email delle 8:00».
     Poi togliere p_prova.
  7. Attivare il workflow (Active). Controllo: il titolare in 🔔 Avvisi → ✉️ Email degli avvisi → 👥 Chi le ha spente
     e invii vede «Ultime preparazioni» (giorno, persone, voci). Se in ⚙️ Impostazioni degli invii è acceso «Riepilogo
     per email alle» (Edge Function di F14.6), la mattina di n8n non prepara niente: tenerne accesa una sola (oggi è
     spento).
  Spegnere: disattivare il workflow in n8n (il sito resta uguale). Errori: un indirizzo sbagliato non ferma gli altri
  (onError continua); esecuzioni con errore salvate in n8n. ATTENZIONE: la preparazione è segnata in
  avvisi_email_invii PRIMA che n8n mandi le email (il database non sa se l'invio è riuscito): se l'SMTP fallisce non
  c'è un secondo tentativo automatico (n8n che riparte riceve «già preparato oggi» e nessuna email). Si rilancia a
  mano: «Execute workflow» con "p_ripeti": true nel corpo del nodo HTTP (poi toglierlo), dopo aver guardato in n8n
  quali email non sono partite (con p_ripeti ripartono tutte quelle del momento, anche a chi l'aveva già ricevuta).

F24.2 Report del venerdì (minimo), NESSUN SQL NUOVO (23/12): js/190-report-venerdi.js, pagina pg-report-venerdi
(voce «📊 Report del venerdì» del menu, PAGINE_RUOLO e NAV del solo titolare; l'informatico ha ROLE titolare). Solo
letture con le RLS del titolare: commesse (non chiuse né annullate) e commesse_storico (ultimo ingresso nello stato),
progetti_tecnici in in_verifica_tecnica, pronto_per_preventivo, inviato_a_commerciale, in_preventivazione e
progetti_tecnici_storico (stato_successivo; altrimenti aggiornato_il); «ferma» = nello stesso stato da almeno 5 giorni
lavorativi (REPORT_VENERDI_FERMA_GG, scelta dichiarata da confermare con Toli); avvisi aperti con la scadenza passata
(sql/65, tutte le righe: policy del titolare) per destinatario (persona, o «Tutto il ruolo …» se senza
destinatario_id), con risaliti, urgenti e prove; progetti_tecnici 'da_integrare' per rappresentante_id, con
integrazione letta o no e «oltre il tempo» dalle scadenze del motore (integrazioniOltreTAM('scade_il') di js/46);
decisioni aperte (leggiDecisioniAperte di js/60) e fonti del titolare di «Cosa tocca a me»
(leggiFontiToccaAMePerPagina di js/46, senza avvisi-aperti e decisioni-titolare). «📋 Copia il testo» = il report in
testo semplice (anche per l'app esterna «Organo di controllo»). In js/46 la fonte 'report-venerdi' (tipo info, solo il
venerdì). Senza sql/65: avvisi e decisioni «non ancora attivi», il resto c'è. Guida info-tit-164. NON ancora nel
report: azioni «come» del registro, resi, lavorazioni senza modello, deleghe usate, giorni fine lavori → invio
(giorni_fine_lavori_invio), proposte di rinnovo (queste ci sono già come riga di Cosa tocca a me). PROVA (23/12):
test/report-venerdi.spec.js su una copia di f2110_base (PostgREST a parte): 3 avvisi scaduti di prova (2 a un
tecnico, uno risalito al capo tecnico, 1 alla segreteria) mostrati per persona come nel database; integrazioni per
venditore e commesse per stato come nel database; gli altri 6 ruoli senza voce né pagina; senza sql/65 nessun errore.

Dopo sql/377 (F24.3 guida in app e modulo di emergenza; numero dato dal coordinatore il 23/12). DA ESEGUIRE
(backup, ANTEPRIMA, file dal server MCP o dall'editor, -REGISTRO-CANCELLAZIONI dall'editor, CONTROLLO in fondo al
file). SITO (js/191-novita-emergenza.js, caricato dopo js/190; js/02 loadInfo lo chiama): 1) NOVITÀ: dopo il login
si confronta il numero di versione ?v= di js/19-init.js con quello salvato in localStorage («toli_novita_<id
utente>», con try/catch); se è diverso si apre in basso la finestrella «🆕 Novità nel gestionale» (non blocca la
pagina; non con Entra come; non nelle prove automatiche salvo window.NOVITA_ANCHE_IN_PROVA) con le righe di
NOVITA_RILASCI del ruolo non ancora viste (al primo accesso solo quelle degli ultimi 30 giorni) e la data da cui il
gestionale le applica, «📖 Leggi nella guida», «Ho letto». Le stesse righe nella guida di ogni ruolo (sezione «🆕
Novità: cosa cambia e da quando», riquadro .guida-novita). REGOLA PER I TASK SUCCESSIVI: ogni rilascio aggiunge la
sua riga a NOVITA_RILASCI (ruoli, titolo, testo, sezione della guida per ruolo). Novità SENZA SQL: dal: 'rilascio';
pubblica.sh cambia il segnaposto nella data della pubblicazione (solo nelle righe «  { id: '...»), committa anche
js/191 e si ferma se js/191 ha modifiche non salvate. Novità che dipende da un SQL: serve: '<funzione *_attivo del
suo file>' e dal: 'dopo-sql' (pubblica.sh non lo tocca): finché la funzione non risponde true la novità non compare
né nella finestrella né nella guida e non conta come vista (sul dispositivo resta «in attesa» e si ricontrolla a
ogni accesso, anche senza un rilascio nuovo); attiva e senza data si legge «Attiva da poco»; chi segna il SQL
ESEGUITO in questo file scrive in js/191 la data dell'esecuzione al posto di 'dopo-sql'. Oggi: F24.1 (serve
email_avvisi_attiva, sql/376) e F24.3b «✍️ Moduli di emergenza reinseriti» (serve moduli_emergenza_attivo, sql/377)
in attesa; F24.2 e F24.3 (procedura e PDF) con 'rilascio'. La finestrella ha z-index 150, sotto le finestre (.mbg 200). 2) GESTIONALE FERMO: in cima a Info
il riquadro «🆘 Gestionale fermo: procedura e moduli di emergenza» per tutti: chi lo dichiara (titolare o capo
tecnico con il pulsante di n8n, email a tutti con testo fisso), chi chiama la programmatrice (il titolare) ed entro
quanto (regola risposta_gestionale_fermo_ore di sql/62, 4 ore lav. se non cambiata; nessuna regola nuova), i 3
moduli PDF (jsPDF, nessun dato del database): scheda di rilievo per lavorazione (campi del blocco comune e della
lavorazione dal catalogo di sql/75 con le opzioni dei menu, * = serve al prezzo, tabella delle posizioni con i campi
per posizione; senza catalogo campi generici), buono di lavoro (campi della scheda di lavoro, presidi controllati,
firme), giornale di cantiere (presenti e ore, lavori fatti, problemi). Guide: info-tit-165/166, seg-91/92,
con-17/18, ct-82/83, tec-44/45, com-88/89, rap-73/74, ing-56/57. 3) CON sql/377: «✍️ Segna un modulo reinserito»
(finestra m-modulo-emergenza: tipo, giorno del guasto, pratica tra le MIE dal guasto a oggi, nota) e «I tuoi ultimi
moduli reinseriti»; segno «📄 Da modulo di emergenza · guasto del …» nel buono di lavoro (js/42), nel giorno del
giornale di cantiere (js/35) e sotto le tab della scheda di rilievo (js/18a); sezione «📄 Moduli di emergenza
reinseriti» (ultimi 7 giorni, per persona) nel report del venerdì (js/190) e nel testo per la riunione. Senza
sql/377 (moduli_emergenza_attivo 404) niente bottone né segni, i PDF si scaricano lo stesso.
DATABASE: tabella moduli_emergenza_reinseriti (unica per tipo + riga, nota <= 500), RLS con una policy di lettura
(titolare/informatico, segreteria, capo_tecnico, commerciale, ingegnere tutte; gli altri reinserito_da = auth.uid()),
nessun permesso di scrittura ai ruoli. pratiche_per_modulo_emergenza(tipo, guasto) → le mie pratiche (schede di
rilievo compilate da me, non il blocco comune; buoni non eliminati del tecnico; giorni del giornale scritti da me)
dal guasto a oggi, max 30, con segnata sì/no, niente importi. segna_da_modulo_emergenza(tipo, riga, guasto, nota):
solo chi ha compilato la pratica (anche il titolare solo le sue), non con Entra come (42501), guasto da oggi a 60
giorni fa e non dopo la pratica (22023), pratica inesistente P0002, una volta (23505). REGISTRO: trg_registro_azioni,
cancellazioni nel 377-...-REGISTRO-CANCELLAZIONI. ROLLBACK: 377-...-ROLLBACK.sql (editor, si ferma se ci sono
pratiche segnate). Matrice: 10 righe in matrice_permessi.csv. PROVE (23/12, copia f243 del template f2110_base):
377-...-PROVA.sql «PROVA sql/377 OK (36 controlli)»; CONTROLLO come atteso; ROLLBACK, ANTEPRIMA (gia_eseguito false,
regola_fermo 4) e riesecuzione due volte; matrice: la tabella come nel CSV (le altre differenze della copia c'erano
già); test/novita-emergenza.spec.js TUTTO OK (8 ruoli: finestra delle novità al primo accesso e non al secondo, guida
con le due sezioni, riquadro con 4 ore lavorative; i 3 PDF scaricati, la scheda delle porte REI con i campi del
catalogo; tecnico a 390 px segna un buono con il guasto di ieri, la segreteria lo vede nel buono, giorno del giornale
del capo tecnico, report del venerdì; senza sql/377 niente bottone e PDF scaricabili).
N8N (pulsante del gestionale fermo): n8n/gestionale-fermo.json, da importare SPENTO: modulo (Form Trigger) con
«Cosa comunichi» (Gestionale fermo / di nuovo funzionante), «Chi dichiara» (Titolare / Capo tecnico), nota; testo
fisso dell'email per i due casi; un'email con tutti in copia nascosta. Da configurare in n8n: credenziale Basic Auth
del modulo (solo titolare e capo tecnico), destinatari nei due nodi «Testo fisso» (MAI nel repository), credenziale
SMTP e mittente nel nodo dell'email; il link del modulo si salva nei preferiti del telefono di titolare e capo
tecnico. Non legge il database (quando il gestionale è fermo potrebbe non rispondere).

Dopo sql/378 (F24.4 ricerca globale; il piano diceva sql/206, numero dato dal coordinatore il 28/12). DA ESEGUIRE
(backup, ANTEPRIMA, file anche dal server MCP: niente drop, CONTROLLO in fondo al file). NESSUNA TABELLA NUOVA (niente
righe nella matrice, niente registro). DATABASE: cerca(p_testo) → righe (tipo, id, titolo, dettaglio, apri_id), fino a
8 per tipo, almeno 2 caratteri (testo tagliato a 60, % e _ come lettere): clienti (ragione sociale, P.IVA, codice
fiscale), sedi_cliente (nome, via, città; apri_id = cliente), progetti_tecnici (titolo), preventivi (numero
dall'inizio o oggetto), commesse (codice o titolo), impianti (matricola, non eliminati), utenti attivi (nome e
cognome), fornitori (ragione sociale), fatture (numero, non eliminate), ddt (numero dall'inizio, non eliminati). MAI
importi né prezzi (solo nomi, numeri, date, stato, città, P.IVA). SECURITY INVOKER con search_path '' (scelta del
28/12): valgono le RLS di chi cerca (ruolo_corrente, anche con «Entra come»), quindi nessuno trova righe che non può
leggere; in più ogni tipo solo per i ruoli che hanno la pagina dove si apre (PAGINE_RUOLO): clienti e sedi
titolare, segreteria, commerciale, capo tecnico, rappresentante (rappresentante_gestito, anche il capo per i
seguiti, sql/161), ingegnere; progetti titolare, commerciale, rappresentante, ingegnere; preventivi titolare,
commerciale, rappresentante; commesse titolare, segreteria, commerciale, capo tecnico, rappresentante; presidi
titolare, segreteria, capo tecnico, rappresentante, tecnico (il TECNICO solo dei clienti dei suoi interventi,
cliente_visibile: più stretto della RLS di sql/257 e 349 che gli fa consultare tutti i presidi nella pagina
Presidi); persone titolare, segreteria, capo tecnico; fornitori titolare, segreteria, commerciale; fatture titolare,
segreteria, contabile, commerciale; DDT titolare, segreteria, contabile, capo tecnico, tecnico (i suoi per RLS).
Perché non SECURITY DEFINER: si dovrebbero ricopiare a mano le regole di lettura di 10 tabelle; con invoker il file
aggiunge solo restrizioni. ricerca_globale_attiva() → true. Anon: nessun permesso. VELOCITÀ (correzione del
controllo del 28/12): ilike non è leakproof, quindi la RLS si valuta su ogni riga prima del testo; per rappresentante
e tecnico (cliente_visibile riga per riga) su una copia con 60.000 clienti e 300.000 presidi una ricerca vuota
costava 24 s al tecnico, 52 s al rappresentante, 70 s al capo. Per loro: ricerca_clienti_visibili() e
ricerca_rappresentanti_gestiti() (SECURITY DEFINER, solo id: le stesse regole di cliente_visibile e
rappresentante_gestito; definer perché la policy restrittiva dell'appuntamento da fissare nasconde al tecnico
interventi che cliente_visibile conta), ricerca_candidati(testo) (SECURITY DEFINER, solo id, al massimo 50 per tipo
con lo stesso ordine, solo tra quei clienti, con gli indici), poi cerca rilegge SOLO quelle righe da SECURITY
INVOKER con la RLS e tutti i filtri. Indici nuovi con 378 nel nome: impianti(cliente_id), sedi_cliente(cliente_id),
preventivi(rappresentante_id), preventivi(cliente_id), ordini_lavoro(creato_da) (l'ANTEPRIMA mostra gli indici
simili già presenti; il ROLLBACK toglie solo quelli con 378). Dopo: 13 ms tecnico, 110 ms rappresentante, 210 ms capo
sulla stessa copia; risultati identici alla versione di prima confrontati riga per riga (11 utenti × 44 testi sulla
copia del template, 3 testi × 3 utenti sulla copia gonfiata, con l'intervento nascosto dalla policy
dell'appuntamento). Gli altri ruoli restano senza filtro (sulla copia gonfiata circa 500 ms titolare, segreteria e
capo tecnico, 150 ms ingegnere: ilike su 300.000 presidi); se servisse, indici pg_trgm in un SQL a parte. SITO (js/192-ricerca-globale.js dopo js/191; avviata da
boot in js/01 dopo la campanella; index.html m-ricerca; style.css .nav-cerca, .ricerca-*): bottone «🔍 Cerca» nella
barra in alto accanto alla campanella (sul telefono solo 🔍), finestra con il campo (risultati mentre si scrive, 300
ms dall'ultimo tasto; Invio apre il primo), gruppi Clienti, Sedi, Presidi, Preventivi, Progetti, Commesse, Fatture,
DDT, Fornitori, Persone; il sito scarta anche i tipi di pagine non permesse (canAccessPage). Aperture: cliente, sede
(il suo cliente), progetto, preventivo (rappresentante: «I miei preventivi» cercato sul numero), commessa, fornitore,
persona (scheda documenti), fattura con apriRottaScheda di js/47 (indirizzi di F14.1, stessi controlli dei link);
presidio = pagina Presidi, vista tabella, cercata sulla matricola; DDT = Documenti › DDT con la riga evidenziata.
Senza sql/378 (ricerca_globale_attiva 404) il bottone non compare: restano le ricerche delle pagine. Novità F24.4 in
js/191 con serve ricerca_globale_attiva e dal 'dopo-sql'. Guide info-tit-167, seg-93, con-19, ct-84, tec-46, com-90,
rap-75, ing-58. NON fatto: ordini ai fornitori, interventi, targhe dei mezzi (si aggiungono nei loro task).
PROVE (28/12, copia f244 del template f2110_base; rifatte dopo la correzione della velocità sulle copie f244_*:
PROVA a 47 controlli con i candidati, i clienti visibili, il capo e l'intervento nascosto dalla policy
dell'appuntamento; ROLLBACK con schema identico a prima (pg_dump); spec e smoke TUTTO OK):
378-...-PROVA.sql «PROVA sql/378 OK (40 controlli)» (tecnico solo
il presidio del cliente del suo intervento e i suoi DDT, titolare cliente da 3 cifre della P.IVA, tipi per ruolo,
rappresentante e capo dei rappresentanti con e senza seguito, nessun importo, % come lettera, anon 42501); CONTROLLO
come atteso; ROLLBACK e riesecuzione; test/ricerca-globale.spec.js TUTTO OK (22 controlli: 8 ruoli + capo dei
rappresentanti a 390 px, aperture di cliente, sede con Invio, presidio, DDT, preventivo del rappresentante,
fornitore; 1280 px; senza sql/378 nessun bottone e nessun errore).

Dopo sql/385 (F25.2 cruscotto capacità e punto di pareggio delle figure; la scheda della task riservava sql/209, già
usato: numero dato dal coordinatore il 31/12). DA ESEGUIRE (richiede 07, 62, 67 e si ferma senza; facoltativi 37
giornale, 43 appuntamenti, 306 fatture dei fornitori, 368 tempi reali dei buoni: senza, quella parte vale 0 o usa
ora di inizio e fine del buono): pubblicare il sito, backup, 385-capacita-figure-ANTEPRIMA.sql (atteso false, true,
true, 0, poi persone e conteggi), il file anche dal server MCP (niente drop né delete) con "CONFERMATO DA TOLI:
sql/385", poi 385-...-REGISTRO-CANCELLAZIONI.sql dall'editor SQL, poi 385-capacita-figure-CONTROLLO.sql (atteso
2|2|2|6|4|0|6|f|2|14|6|6|0|t|t). NULLA DI GIÀ FATTO SI TOCCA: nessuna colonna su tabelle esistenti, nessun blocco,
nessun avviso scritto; solo 14 righe nuove in regole (gruppo «capacita», se non ci sono già) e le 6 righe di
capacita_figure. REGOLE NUOVE (Impostazioni › Regole, gruppo «📊 Carico e capacità delle figure», GRUPPI_REGOLE di
js/01; lette da tutti come le altre: sono tempi, non costi): capacita_ore_mese 145, saturazione_soglia_perc 85,
saturazione_mesi 2, carico_preventivo_commerciale_min 210, carico_preventivo_acquisti_min 180,
carico_commessa_acquisti_min 180, carico_preventivo_ingegnere_perc 40, carico_preventivo_ingegnere_min 120,
carico_commessa_ingegnere_min 120, carico_fattura_segreteria_min 15, carico_appuntamento_segreteria_min 10,
carico_commessa_segreteria_min 300, carico_fattura_passiva_segreteria_min 3, carico_buono_service_min 60; il margine
del pareggio è margine_minimo_totale (29). TABELLE NUOVE (RLS, policy capacita_figure_lettura e
capacita_persone_lettura solo ruolo_corrente() = 'titolare', nessun grant di insert/update/delete ad authenticated,
10 righe ciascuna in sql/matrice_permessi.csv, registro delle azioni; cancellazioni nel -REGISTRO-CANCELLAZIONI):
capacita_figure (figura segreteria | acquisti | commerciale | ingegnere | service | posa, nome, ordine, ufficio,
figura_in_piu, alternativa, costo_annuo solo per le figure d'ufficio, costo_da_confermare, aggiornato_da/_nome/_il;
partenza: Segreteria 16.000 €/anno, stima del piano dei prezzi «da 4 a 6 ore», Acquisti vuoto: DA CONFERMARE CON
TOLI), capacita_persone (utente_id unico → utenti, figura vuota = quella del ruolo o 'nessuna', percentuale 1-100,
nota). CONTI (carico_ruoli_calcolo, interna, nessun permesso): 6 mesi chiusi che finiscono con p_mese (vuoto o mese
in corso = il mese scorso) più il mese in corso fino a oggi (in_corso: capacità in proporzione ai giorni passati,
solo da vedere); preventivi creati nel mese senza le revisioni (preventivo_padre_id), commesse create non annullate,
documenti emessi non eliminati (fatture e note di credito), appuntamenti fissato/data_cambiata/rimandato di
ordini_lavoro_appuntamenti, fatture_fornitori entrate nel mese; Service = ore dei buoni non eliminati (tempi reali
Parto → Rientrato, se no Arrivato → Finito, se no ora fine − inizio, se no ore_lavorate, se no 60 minuti; al massimo
14 ore); posa = ore × persone del giornale di cantiere delle persone dell'azienda (non i subappaltatori) e giorni-
squadra. Carico: Commerciale preventivi × 210 min; Acquisti preventivi × 180 + commesse × 180; Ingegnere 40% dei
preventivi × 120 + commesse × 120; Segreteria fatture × 15 + appuntamenti × 10 + commesse × 300 + fatture passive × 3.
Capacità del mese = 145 × percentuale delle persone attive oggi della figura create prima della fine del mese (ruolo:
segreteria → Segreteria, commerciale → Acquisti, rappresentante → Commerciale, ingegnere → Ingegnere, tecnico → Posa
se nei 6 mesi ha più ore nel giornale che nei buoni, se no Service; capo tecnico, titolare, informatico e contabile
no, salvo scelta del titolare). Saturazione = carico / capacità (vuota senza persone); media e punta (80° percentile)
dei 6 mesi; avviso = ultimi 2 mesi oltre l'85%. Pareggio (solo figure d'ufficio con il costo) = costo ÷ 29% all'anno
e /12 al mese, coperto se la crescita del fatturato (media degli ultimi 3 mesi meno media dei 3 prima; fatture meno
note di credito, imponibile) è almeno quella. RPC: carico_ruoli(p_mese) (titolare e informatico; gli altri, anon,
senza utente e il titolare con «Entra come» 42501), salva_costo_figura(p_figura, p_costo, p_alternativa) (costo solo
per Segreteria e Acquisti, 22023 per le altre; toglie «da confermare»), salva_capacita_persona(p_utente, p_figura,
p_percentuale, p_nota) (una riga per persona, si aggiorna). carico_ruoli_attivo (nome *_attivo) e carico_ruoli in
RPC_SOLA_LETTURA_DB (js/01). SCELTE DICHIARATE DA CONFERMARE DA TOLI: costi di partenza; crescita del fatturato
sui 3 mesi prima (non sull'anno prima: il gestionale non ha ancora un anno di fatture); revisioni non contate; buono
senza orari 60 minuti; persone attive oggi; tecnico in Posa o Service dalle ore dei 6 mesi; capo tecnico fuori;
avviso come riga di Cosa tocca a me e riquadro (nessun avviso scritto nel database).
Nel sito (js/197-capacita-figure.js, index.html #tit-capacita sotto #tit-cruscotto, finestra m-capacita-figure): riquadro
«📊 Carico e capacità delle figure» del solo titolare (non con «Entra come»): tabella figure × mesi con la saturazione
(verde, arancione, rosso oltre la soglia) e carico/capacità in ore, colonna del mese in corso «fin qui», Media e Punta,
«Come si calcola» per figura (conteggi × minuti di ogni mese, persone); avvisi rossi in cima (figura oltre la soglia da
N mesi, alternativa, figura in più; Segreteria e Acquisti: punto di pareggio contro la crescita del fatturato, «la
crescita la paga» o «non ancora», costo da confermare; tecnici e squadre: nessuna condizione di fatturato); «👥 Persone
e costi» (costo all'anno delle figure d'ufficio con «DA CONFERMARE CON TOLI», figura e percentuale di ogni persona,
💾 Salva per riga). Cosa tocca a me del titolare: figure-oltre-soglia «📊 Figure oltre la soglia di carico». Hook in js/03
loadDashTitolare. Card #tit-capacita in test/dashboard-card-elenco.json e docs/dashboard-elenco-card.md. Novità F25.2
in js/191 (serve carico_ruoli_attivo, dal 'dopo-sql'); guida info-tit-175. Senza il file: niente riquadro, righe o
richieste in più (carico_ruoli_attivo 404).
ROLLBACK: 385-capacita-figure-ROLLBACK.sql dall'editor (drop delle tabelle e delle funzioni, delete delle 14 regole e
del loro storico). Provato il 31/12 su copie del database di prova (f2502_, dal modello f2110_base): ANTEPRIMA (false,
true, true, 0, 9 persone, 88 preventivi, 4 commesse, 1 fattura, tempi reali false, appuntamenti true, fatture dei
fornitori false, giornale true), file, REGISTRO, CONTROLLO come atteso, 385-capacita-figure-PROVA.sql OK due volte
(149 controlli: permessi di 7 ruoli, anon, senza utente, «Entra come», calcolo interno chiuso, niente scritture
dirette; formule di ogni figura dai conteggi di ogni mese; pareggio 16.000 → 55.172,41 e 200.000 → 689.655,17;
part-time al 10% e «non conta»; Segreteria oltre un mese solo senza avviso e 2 mesi con avviso; bozza ed eliminata
non contano; media e punta; crescita +100.000 con una fattura da 300.000 e −10.000 con la nota di credito; Service
oltre per 2 mesi senza condizioni di fatturato; buono senza orari 60 minuti, 20 ore contate 14, eliminato no; posa 40 h
e 5 giorni-squadra, tecnico in Posa dalle ore del giornale; mese in corso escluso dai chiusi; tempi reali di sql/368
simulati: 9,5 h Parto → Rientrato + 2 h Arrivato → Finito), ROLLBACK con schema identico (pg_dump) e riesecuzione;
matrice dei permessi senza DIVERSO né MANCA su capacita_figure e capacita_persone (le 79 caselle di altre 8 tabelle
sono le stesse della copia di base); test/capacita-figure.spec.js TUTTO OK; smoke dei 9 ruoli TUTTO OK con e senza
sql/385 (card della dashboard comprese).

Dopo sql/384 (F25.1 aggiornamento delle rese dai giornali; numero dato dal coordinatore il 30/12). DA ESEGUIRE
(richiede sql/104 eseguito, oggi ancora DA ESEGUIRE, e 07, 37, 67, 75, 175; facoltativo 96 per le ore della giornata,
se no 8; si ferma senza): pubblicare il sito, backup, 384-rese-dai-giornali-ANTEPRIMA.sql, il file anche dal server
MCP (niente drop né delete) con "CONFERMATO DA TOLI: sql/384", poi 384-...-REGISTRO-CANCELLAZIONI.sql dall'editor
SQL, poi 384-rese-dai-giornali-CONTROLLO.sql. NULLA DI GIÀ FATTO SI TOCCA: nessuna colonna su tabelle esistenti,
nessuna riga scritta dal file; le rese cambiano solo con la conferma del titolare; i preventivi già fatti tengono i
giorni uomo di preventivi_giorni_uomo calcolati con la resa e la versione di allora (sql/104 non ricalcola da solo).
TABELLA NUOVA rese_proposte (RLS, policy rese_proposte_lettura per titolare/informatico e ingegnere, nessuna policy di
scrittura e nessun grant di insert/update/delete ad authenticated, 10 righe in sql/matrice_permessi.csv, registro delle
azioni senza la colonna dettaglio; cancellazioni nel -REGISTRO-CANCELLAZIONI): resa_id → rese, versione_base,
quantita_prima, persone, quantita_proposta, mediana, giornali, commesse (dei campioni tenuti), campioni_tenuti,
campioni_scartati, rara, a_corpo, ore_giornata, dettaglio jsonb (campioni: commessa, quantità, ore, giorni, resa,
scartato), nota, stato bozza | confermata | scartata (una sola bozza per resa, indice unico parziale), proposta_da/
_nome/_il, deciso_da/_nome/_il, motivo_scarto (obbligatorio se scartata), versione_nuova (obbligatoria se confermata).
CONTI (rese_dai_giornali_calcolo, interna, nessun permesso): per ogni resa attiva i CAMPIONI = lavorazioni delle
commesse in fine_lavori o chiusa con lo stesso nome della resa («lavorazione - dettaglio» come le proposte dalle rese
di js/35, maiuscole e spazi a parte) e la stessa unità (o senza unità); ore = somma ore × persone delle righe del
giornale confermate (giornale stato confermato e riga non da_confermare: gli stessi totali di Ore cantiere, js/49),
giornali = giorni con ore; resa del campione = quantità × persone della resa × ore della giornata / ore; lavori a corpo
(unità con «corpo» o «forfait») = 1 lavoro per commessa. Scarto dei campioni fuori ±50% della mediana. Resa reale =
quantità tenute × persone × ore della giornata / ore tenute, a 0,1 (0,01 sotto 1). Pronta = primo giornale confermato
di almeno 2 mesi fa, giornali tenuti ≥ 10 (≥ 3 se la lavorazione è RARA: non più di 2 commesse finite) e resa reale
diversa da quella di oggi. RPC: rese_dai_giornali() (titolare, informatico, ingegnere; gli altri e anon 42501);
proponi_resa_dai_giornali(p_resa, p_nota) (titolare e ingegnere: rifà i conti, 23514 se non pronta, 22023 se la resa è
spenta; bozza nuova o aggiornata, restituisce l'id); conferma_resa_dai_giornali(p_proposta) (solo titolare: 23514 se la
resa è spenta o cambiata dopo la proposta; aggiorna la resa: quantita_giorno, fonte giornali, provvisoria false,
fonte_nota con giornali, commesse, prima → dopo, chi ha proposto e chi conferma; versione +1 e prima/dopo nel registro
dal trigger di sql/104; restituisce la versione nuova); scarta_resa_dai_giornali(p_proposta, p_motivo) (solo titolare,
motivo 3-500 caratteri). rese_dai_giornali_attivo (nome *_attivo) e rese_dai_giornali in RPC_SOLA_LETTURA_DB (js/01).
SCELTE DICHIARATE DA CONFERMARE DA TOLI: campione = lavorazione di una commessa finita; rara = non più di 2 commesse;
«2 mesi» = primo giornale confermato del gestionale; persone della resa invariate; proposta anche dal titolare;
nessuna resa nuova per lavorazioni senza resa.
Nel sito (js/49-ore-cantiere.js, in fondo): finestra m-rese-giornali «📏 Rese dai giornali» (bottone orec-btn-rese in
Ore cantiere per il titolare, vt-rese-giornali-btn in Verifiche tecniche per l'ingegnere; il capo tecnico non lo
vede): per resa oggi e dai giornali, giornali su minimo, rara, a corpo, scartati e mediana, «Commesse usate», stato
(proposta da confermare, pronta da proporre, uguale a oggi, mancano N giornali, servono 2 mesi), «📝 Proponi 3 → 3,4»
(nota facoltativa), «✅ Conferma 3 → 3,4» e «✖ Scarta» (motivo) per il titolare. Cosa tocca a me: rese-da-proporre
(ingegnere) e rese-da-confermare (titolare). Novità F25.1 in js/191 (serve rese_dai_giornali_attivo). Guide
info-tit-174 e info-ing-62. Senza il file: niente bottoni, righe o richieste in più (rese_dai_giornali_attivo 404).
ROLLBACK: 384-rese-dai-giornali-ROLLBACK.sql dall'editor (drop della tabella e delle funzioni; le rese già confermate
restano con il numero nuovo). Provato il 30/12 su una copia del database di prova (f2501_, dal modello f2110_base, con
sql/104 e il suo REGISTRO): ANTEPRIMA (false, true, true), file, REGISTRO, CONTROLLO (tabella 1, rls true, policy 1,
funzioni 6, sito 5, anon 0, search_path 6, scritture_dirette false, registro true, attivo true, proposte 0,
senza_utente true), 384-rese-dai-giornali-PROVA.sql OK due volte (57 controlli: 8 giornali non pronta, 10 giornali
3 → 3,4 con la mediana 3,33 e la commessa fuori ±50% scartata, ore da confermare escluse, rara con 3 giornali, a corpo
1 lavoro, permessi di 7 ruoli e anon, proposta e bozza unica, tabella senza scritture dirette, conferma solo del
titolare con versione 2 e registro 3 → 3,4, resa cambiata dopo la proposta, scarto con motivo, resa spenta, meno di
2 mesi, preventivi_giorni_uomo identica), ROLLBACK con schema identico (pg_dump) e riesecuzione; matrice dei permessi
senza DIVERSO su rese_proposte, rese, fattori_resa, preventivi_giorni_uomo (le 79 caselle di altre 8 tabelle sono
uguali sulla copia di base senza i due file); test/rese-dai-giornali.spec.js TUTTO OK; smoke dei 9 ruoli TUTTO OK con
e senza sql/104 e 384.

Dopo sql/383 (F24.10 calendario unico a livelli; numero dato dal coordinatore il 29/12). DA ESEGUIRE (pubblicare il
sito, backup, 383-calendario-livelli-ANTEPRIMA.sql, il file anche dal server MCP: niente drop né delete, poi
383-calendario-livelli-CONTROLLO.sql; richiede 07 e 71, già in produzione, e si ferma senza). NESSUNA TABELLA NUOVA,
nessuna colonna, nessuna policy cambiata (matrice dei permessi invariata, niente -REGISTRO-CANCELLAZIONI).
- sopralluoghi_ingegnere_periodo(p_dal date, p_al date): SECURITY DEFINER, search_path vuoto, owner postgres, solo
  authenticated; sola lettura. Righe di calendario_personale degli utenti con ruolo ingegnere con tipo 'sopralluogo' o
  'verifica_tecnica' nel periodo (max 93 giorni, 23514 se rovesciato o più lungo): id, utente_id, nome, data,
  ora_inizio, ora_fine, tipo, titolo. MAI descrizione, scadenze, attività, riunioni. Solo titolare (anche
  l'informatico), segreteria, capo tecnico (ruolo_corrente), gli altri e anon 42501. La tabella resta privata
  (calendario_personale_select_proprio: ognuno legge solo le sue righe).
- calendario_livelli_attivo(): true; il sito (js/12) mostra il livello «📐 Sopralluoghi ingegnere» a titolare,
  segreteria e capo tecnico. In elenco RPC_SOLA_LETTURA_DB (js/01) per la fila delle richieste.
Senza il file: il calendario a livelli c'è per tutti (Service = ordini_lavoro, Cantieri = commesse_squadra_giorni di
sql/35, Appuntamenti venditori = appuntamenti_commerciali, Assenze = assenze_personale di sql/69, Corsi = interventi
di tipo corso, Scadenze = calendario_personale tipo scadenza dell'utente), ma i sopralluoghi li vede solo l'ingegnere.
ROLLBACK: 383-calendario-livelli-ROLLBACK.sql dall'editor (drop delle due funzioni, nessun dato). Provato il 29/12 su
una copia del database di prova (f2410_, dal modello f2110_base): ANTEPRIMA, file, CONTROLLO (funzioni 2, sito 2, anon 0,
search_path 2, definer 1, attivo true, senza_utente true), 383-calendario-livelli-PROVA.sql OK (18 controlli: tre ruoli
vedono solo sopralluoghi e verifiche dell'ingegnere nel periodo, informatico come titolare, tecnico, rappresentante,
commerciale, ingegnere e anon 42501, periodo, tabella ancora privata), ROLLBACK e riesecuzione; test/calendario-livelli.spec.js
TUTTO OK (capo tecnico: la stessa assenza in Calendario e Calendari team, livelli, filtri Persona e Ruolo, clic sul
cantiere → #/cantiere/<id>; titolare, segreteria, tecnico, rappresentante, ingegnere, commerciale, contabile; senza
sql/383).

Dopo sql/382 (F24.8 scheda cliente e scheda sede complete; numero dato dal coordinatore il 29/12). DA ESEGUIRE
(pubblicare il sito, backup, ANTEPRIMA in fondo al file, il file anche dal server MCP: niente drop né delete, poi
382-...-REGISTRO-CANCELLAZIONI dall'editor SQL, poi il CONTROLLO in fondo al file; richiede 07, 08, 11, 34, 65, 67, 71,
già in produzione, e si ferma senza o se è già eseguito; NON richiede 114, 124, 348, 358; facoltativo 124). NESSUNA
TABELLA NUOVA (matrice dei permessi invariata). COLONNE NUOVE su sedi_cliente (vuote, nessuna riga cambia):
referente_nome, referente_ruolo (max 120), referente_telefono (stesso formato del referente del cantiere di sql/34),
referente_email (max 200, formato email); vincoli sedi_cliente_referente_testi_check, _telefono_check, _email_check;
policy di sedi_cliente NON cambiate (le colonne si leggono come le altre; l'update diretto resta di titolare,
segreteria e rappresentante dei suoi clienti come per via e città). RPC (SECURITY DEFINER, search_path '', anon
senza execute): scheda_sede_attiva() → true; cambia_referente_sede(p_sede_id, p_nome, p_ruolo, p_telefono, p_email,
p_aggiorna_pratiche) → jsonb {cambiato, commesse_aperte, commesse_aggiornate, avvisi}: verifica_ruolo titolare,
segreteria, rappresentante (solo cliente_visibile), testi ripuliti (email minuscola), telefono senza nome rifiutato,
stesso referente = niente; con p_aggiorna_pratiche copia nome, ruolo e telefono nel referente del cantiere delle
commesse della sede non chiuse né annullate (cantiere_aggiornato_da/_nome/_il); avviso referente_sede_cambiato
(rif sedi_cliente, regola propria senza risalita) a capo_tecnico e segreteria con prima, dopo e «Aggiornato in N
commesse aperte» o «N commesse aperte da controllare» (un avviso aperto per ruolo: riusato col testo nuovo);
avvisa_cambio_cliente(p_cliente_id, p_referente_prima, p_referente, p_fatturazione, p_aggiorna_pratiche) → jsonb
{commesse_aperte, commesse_aggiornate, fatture_bozza, avvisi}: stessi ruoli; con il referente e p_aggiorna_pratiche il
referente nuovo del cliente (letto dal database, telefono solo se nel formato) nelle commesse aperte del cliente con
il referente di prima o nessuno e la cui sede non ha un suo referente; fatture in bozza solo contate (mai toccate);
avviso dati_cliente_cambiati (rif clienti) a capo_tecnico e segreteria; registro_sede(p_sede_id) → righe del registro
delle azioni (sql/67) di quella sede (quando, azione, campo, prima, dopo, chi, ruolo, come; max 300): titolare,
segreteria, commerciale, capo_tecnico, rappresentante (solo i suoi). REGISTRO DELLE AZIONI su sedi_cliente: se manca
trg_registro_azioni after insert or update con le stesse colonne escluse di sql/124 (dati_sede_aggiornati_il,
dati_sede_aggiornati_da_nome, km_calcolato_il); 382-...-REGISTRO-CANCELLAZIONI = lo stesso trigger anche or delete
(identico a quello di 124). ROLLBACK: 382-...-ROLLBACK.sql (drop: dall'editor; il trigger si toglie solo se sql/124
non c'è; si perdono i referenti scritti, commesse e avvisi restano). CONTROLLO atteso: colonne 4, vincoli 3, funzioni
4, attiva true, trigger_registro 1, cancellazioni_registrate 1 (0 prima del -REGISTRO-CANCELLAZIONI), referenti_scritti
0, policy come prima (5), sito_referente true, sito_registro true, anon_referente false, anon_attiva false. ANTEPRIMA
attesa: true per 07, 08, 34, 65, 67, gia_382 false, sql124 come in produzione, trigger_registro 0 (1 con sql/124).
NEL SITO: js/195-scheda-sede.js (dopo js/194, prima di js/19) e js/09. Pagina sede-detail (pg-sede-detail) con
indirizzo #/sede/<id> (SCHEDE_CON_INDIRIZZO.sede, tabella sedi_cliente) per i ruoli che aprono cliente-detail
(PAGINE_RUOLO); si apre da «🏢 Apri la scheda della sede» nella scheda del cliente, dal Fascicolo del cliente, dai
Collegati di cliente e commessa (fonti di js/63 rese apribili), dagli avvisi (OGGETTO_DA_TABELLA_AVVISO.sedi_cliente);
scheda comune di js/63 con Collegati (cliente, commesse, interventi da fare) e Storico (= registro della sede); tab
«📍 Sede e accessi» (indirizzo, referente della sede con «✏️ Cambia referente» e la conferma «aggiorna nelle pratiche
aperte», dati della sede e scheda accesso di sql/124 con «📍 Dati della sede» di js/147 senza duplicarli, DUVRI di
js/121, reclamo sulla sede di js/05, registro delle modifiche a righe), «🧯 Presidi» (impianti.sede_id), «🔧 Interventi»
(ordini_lavoro.sede_id), «📁 Commesse» (commesse.sede_id col referente del cantiere), «📚 Fascicolo»
(documenti_cliente.sede_id); «🚐 Uscita» col diritto di uscita sulla sede (chi lo usa, sql/114). Scheda del cliente
(js/09): tab caricate al tocco 🧾 Preventivi (titolare, segreteria, Acquisti, contabile, rappresentante), 💶 Fatture e
incassi (stessi ruoli: fatturato dell'anno, da incassare, scaduto, rate e fatture), 📨 Richieste e reclami (titolare,
capo tecnico, segreteria, Acquisti), 📚 Fascicolo (tutti: documenti per sede); «Apri ›» con gli indirizzi di F14.1;
nella riga di ogni sede il referente e «🏢 Apri la scheda della sede»; saveCli: con sql/382, se cambiano referente o
dati di fatturazione, conferma «aggiorna nelle pratiche aperte» (solo con commesse aperte) e avvisa_cambio_cliente.
Senza sql/382 (scheda_sede_attiva 404): scheda della sede e tab ci sono, niente referente della sede, niente avvisi,
registro solo al titolare (registro_azioni diretto), saveCli come prima. Novità F24.8 e F24.8b (serve
scheda_sede_attiva) in js/191; guide info-tit-171, info-seg-96, info-rap-78, info-ct-87. PROVE (29/12, copie f248 del
template f2110_base): 382-...-PROVA.sql «PROVA sql/382 OK (41 controlli)» da sola e con 96, 114, 124; ROLLBACK con
schema identico (pg_dump) e riesecuzione; CONTROLLO come atteso; test/scheda-sede.spec.js TUTTO OK (copia con 96,
114, 124 e 382: titolare tab e preventivo e commessa in un tocco, scheda della sede, ZTL 20 → 35 € dalla scheda e
diritto di uscita del preventivo successivo da 20 a 35 € di spese di accesso, registro; segreteria cambio del
referente con le pratiche aperte; capo tecnico avviso, scheda della sede e scheda Cantiere col nuovo referente,
console 42501; rappresentante a 390 px; cambio del cliente con l'avviso; senza sql/382).
Dopo sql/381 (F24.7 casistica e pulsante «🙋 Ho un problema»; la scheda della task riservava sql/208, già usato:
numero dato dal coordinatore il 28/12). DA ESEGUIRE. ORDINE: backup (sql/BACKUP.md) → 381-...-ANTEPRIMA.sql (atteso
f|t|t|2|2|4 ore_lav|1 giorni_lav|0: tabelle che non ci sono ancora, domande e motore sì, le 2 righe del motore
caso_non_previsto*, nessuna con la risalita) → il file DALL'EDITOR SQL (contiene «drop constraint» del vincolo delle
domande: il server MCP lo rifiuta) → 381-...-REGISTRO-CANCELLAZIONI.sql dall'editor → 381-...-CONTROLLO.sql (atteso
2|2|0|5|4|0|5|2|2|233|8|2|t|t|0|t: 2 tabelle, 2 policy, nessun permesso di scrittura, 5 funzioni, 4 per il sito, niente
ad anon, search_path su 5, 2 trigger del registro e 2 con le cancellazioni, 233 casi, 8 ruoli con casi, 2 risalite al
titolare, vincolo con casi_non_previsti, trg_domande_prima nuova, nessun caso non previsto, casistica_attiva true).
Richiede 07, 64, 65, 67, 70, 71 (si ferma senza) e si ferma se trg_domande_prima in produzione non è il testo atteso
(impronta md5). Annullare: 381-...-ROLLBACK.sql dall'editor (si ferma se ci sono casi non previsti, domande collegate o
casi modificati dal titolare; rimette trg_domande_prima, vincolo e regole com'erano).
TABELLE NUOVE (RLS attiva, policy per ruolo, 20 righe in matrice_permessi.csv, trigger trg_registro_azioni nato dopo le
233 righe di partenza): casistica (id, codice unico tipo V1/CO3/X3/N1, ordine, area, ruolo_piano, ruoli text[] dei 8
ruoli del gestionale, schede text[] dei contesti (dashboard, progetto, preventivo, commessa, cantiere, buono, cliente,
calendario, avviso..., ovunque), dove, caso, passi, azione, avvisati, entro, disponibile_da (rilascio, vuoto = già oggi),
disponibile_il (data prevista, vuota: la scrive il titolare), provvisorio («Fino ad allora:» del file dell'area),
versione, attivo, caso_non_previsto_id; lettura: titolare tutte, gli altri ruoli le righe attive del proprio ruolo:
è un catalogo di testi, niente prezzi); casi_non_previsti (segnalato_da/nome/ruolo, a_ruolo capo_tecnico o titolare,
pagina, riferimento, descrizione, cantiere_fermo, domanda_id, casistica_id, trasformato_il; lettura titolare, chi l'ha
scritto, il ruolo responsabile). Mapping del piano: Commerciale = rappresentante, Acquisti = commerciale, Capo Operativo
e Resp. Service = capo_tecnico, Caposquadra e Tecnico di manutenzione = tecnico, «Tutti» = tutti i ruoli.
FUNZIONI (SECURITY DEFINER, search_path '', owner postgres, chiuse ad anon): casistica_attiva() → true;
segnala_caso_non_previsto(p_descrizione, p_cantiere_fermo, p_pagina, p_riferimento) → jsonb (id, domanda_id, a_ruolo,
scadenza, regola, urgente): il titolare no (22023); tecnico → domanda al capo tecnico, gli altri ruoli → al titolare;
la domanda (rif_tabella 'casi_non_previsti') nasce con trg_domande_prima: regola caso_non_previsto_cantiere (4 ore
lavorative, avviso URGENTE con la notifica sul telefono di sql/66) se il cantiere è fermo, altrimenti caso_non_previsto
(1 giorno lavorativo); senza risposta il controllo orario la fa salire al titolare (risalita aggiunta alle 2 righe del
motore, con la riga in regole_scadenze_storico); con «Entra come» vale l'utente effettivo.
casistica_da_caso_non_previsto(id) → id della riga nuova (solo titolare; la domanda non deve essere più aperta; codice
N1, N2..., ruolo di chi l'ha scritto, cosa fare = la risposta); salva_caso_casistica(id, jsonb) (solo titolare; id vuoto
= riga nuova, altrimenti modifica con versione + 1). Vincolo domande_rif_tabella_check con 'casi_non_previsti'.
SITO (js/194, index.html, style.css .hup-*): bottone «🙋 Ho un problema» sopra «📌 Cosa tocca a me» della dashboard di
ogni ruolo (le schede dei task successivi lo montano con htmlBottoneHoUnProblema(contesto)): casi della pagina aperta
(paginaApertaId di js/47 → contesti), «▾ Tutti i tuoi casi», ricerca, per ogni caso cosa fare, chi viene avvisato,
entro quando, «Vai a…» e, se non ancora disponibile, «⏳ Dal … rilascio. Fino ad allora:» con il provvisorio; ultima
voce sempre «❓ Caso non previsto» (descrizione, foto = allegati della domanda di js/62, cantiere fermo sì/no) con
«🗂 I tuoi casi non previsti»; il titolare in più «✏️ Scrivi un caso nuovo», «✏️ Modifica» su ogni caso, «🙋 Casi non
previsti dei dipendenti» con «📚 Nuova riga della casistica»; «🙋 Apri il caso» negli avvisi e nella domanda;
nel cruscotto di F24.6 il caso non previsto apre l'elenco; sezione «🙋 Casi non previsti» (ultimi 7 giorni, per
persona) nel report del venerdì; casistica per ruolo con ricerca nella guida Info (info-tit-170, info-seg-95,
info-ct-86, info-tec-48, info-com-92, info-rap-77, info-ing-60). Senza sql/381 (casistica_attiva 404) nessun bottone e
nessun errore. Novità F24.7 (serve casistica_attiva, dal 'dopo-sql') in js/191.
SCELTE DICHIARATE da confermare da Toli: responsabile tecnico → capo tecnico, tutti gli altri → titolare (se il
responsabile è il titolare, alla scadenza riceve anche il richiamo «Risalita»); «disponibile da» = rilascio del file
dell'area, data prevista vuota; casi con solo «Ho un problema» o «qualunque scheda» = ovunque.
PROVE (28/12, copia f247 del template f2110_base): 381-...-PROVA.sql «PROVA sql/381 OK (67 controlli)»; ANTEPRIMA e
CONTROLLO come attesi; ROLLBACK (schema identico a prima) e riesecuzione; matrice dei permessi senza differenze sulle 2
tabelle nuove; test/casistica.spec.js TUTTO OK (capo tecnico: bottone sopra Cosa tocca a me, tutti i suoi casi come nel
database, casi della dashboard, provvisorio, ricerca; tecnico: caso non previsto con cantiere fermo al capo tecnico, 4
ore lavorative, urgente, foto, dopo la scadenza risalita urgente al titolare, risposta; report del venerdì; titolare:
caso trasformato in N1 e modificato (versione 2), Info con Modifica; Info del capo tecnico con ricerca; casi di
segreteria, Acquisti, rappresentante, ingegnere; senza sql/381 nessun bottone); smoke test 9 ruoli TUTTO OK con e
senza sql/381.

Dopo sql/380 (F24.6 cruscotto del titolare; la scheda della task riservava sql/207, già usato: numero dato dal
coordinatore il 28/12). DA ESEGUIRE (backup, 380-...-ANTEPRIMA.sql, il file anche dal server MCP: niente parole di
cancellazione, poi 380-...-CONTROLLO.sql; richiede 07, 21, 24, 28, 46, 65, 71 e si ferma senza). NESSUNA TABELLA NUOVA
(niente righe nella matrice, niente registro), nessun indice. DATABASE (sola lettura, SECURITY DEFINER con search_path
'', owner postgres; cruscotto_solo_titolare() dà 42501 se ruolo_corrente() non è 'titolare' (l'informatico vale
titolare) o manca l'utente, anche al titolare che lavora «Entra come» un altro; anon nessun permesso):
pipeline_euro() → 8 righe (fase, ordine, titolo, n, importo, senza_importo, nota), importi arrotondati a 2 decimali,
lo stesso euro in una sola fase: progetti (progetti tecnici aperti senza un preventivo già inviato: restano con il
preventivo in bozza, in_attesa_approvazione o approvato; importo_stimato, senza_importo = quanti non ce l'hanno),
preventivi_inviati (inviato/inviato_a_rappresentante non sostituiti, totale_imponibile), accettati (senza commessa non
annullata) e attesa_anticipo meno l'anticipo già fatturato (fattura origine 'anticipo' emessa o numero registrato a
mano di sql/25: il più alto dei due), commesse (approvata … in corso) e fine_lavori = importo_imponibile meno anticipo e
altre fatture emesse sulla commessa; a fine_lavori solo senza fattura finale (origine 'finale' emessa o
fattura_finale_numero registrato a mano), fatturato (fatture tipo 'fattura' emesse non eliminate: residuo delle rate
non pagate, importo − importo_pagato, come incasso_commessa di sql/353, così le note di credito parziali di sql/54
che riducono le rate contano; senza rate il totale se non pagata; IVA compresa), incassato (pagamenti degli ultimi 30
giorni, IVA compresa). Correzioni del controllo del 28/12. SCELTA DICHIARATA da confermare da Toli: fasi 1-6 in imponibile, 7-8 IVA compresa,
incassato su 30 giorni. casi_gravi_aperti() → (tipo, rif_id, titolo, dettaglio, quando, giorni, commessa_id,
commessa_codice, stato), max 100 per tipo: eventi_sicurezza non chiusi (infortunio, quasi_incidente, danno: mai
eventi_sicurezza_sanitari), ispezioni_cantiere non annullate con prescrizioni da fare o commessa ancora sospesa
(commesse_sospensioni senza ripresa), differenze_cantiere da_decidere e scadenze aperte non di prova delle regole
caso_non_previsto* (tipo caso_non_previsto, rif_id 's<id>'); ogni parte si salta se la tabella manca.
cruscotto_persone() → (ruolo, utente_id, nome, attivo, da_fare, in_ritardo, giorni_ritardo, risaliti, prove): avvisi
aperti per persona (utenti attivi o con avvisi; informatico = titolare) e per ruolo (avvisi a tutto il ruolo, utente_id
vuoto). SITO (js/193, js/46, js/03, index.html #tit-cruscotto, style.css .cru-*): riquadro «🧭 Cruscotto» nella
dashboard del titolare subito sotto «📌 Cosa tocca a me» (tessere e riquadri di sempre invariati): «🚨 Casi gravi aperti»
(tocco = apriDettaglioEventoSicurezza, apriDifferenzeDaDecidere, scheda della commessa o apriPrescrizioniAperte);
«👥 Ogni ruolo: da fare e in ritardo» (segreteria, capo tecnico, tecnico, Acquisti, rappresentante, ingegnere; niente
contabile): da fare/in ritardo = avvisi della persona e del ruolo + fonti di «Cosa tocca a me» di quel ruolo che contano
per il ruolo intero (FONTI_CRUSCOTTO_RUOLO e leggiFontiToccaAMePerRuolo in js/46, lettura condivisa con
nuovoGiroToccaAMe) + per i tecnici gli interventi dei giorni scorsi ancora pianificati; un tocco apre la riga (<details>,
resta aperta ai nuovi disegni) con «🔴 In ritardo» (avvisi scaduti uno per uno: tocco = finestra 🔔 Avvisi con «Tutti
gli avvisi aperti» su quell'avviso, da lì Apri o ✓ Fatto), «📌 Da fare» e «👤 Persone» con «👁️ Entra come»
(entraCome di F14.17); «💶 Pipeline in €» (tocco = pagina della fase). Dopo ✓ Fatto/Annulla di un avviso si rilegge
(ricaricaDopoAzioneAvviso avvolta: solo cruscotto_persone e avvisi in ritardo, 1,5 s dopo l'ultima azione, non le fonti). Lavorando «Entra come» il riquadro non c'è. Senza sql/380
(cruscotto_titolare_attivo 404) nessun riquadro e nessun errore. Novità F24.6 (serve cruscotto_titolare_attivo, dal
'dopo-sql') in js/191; guida info-tit-169.
PROVE (28/12, copia f246 del template f2110_base): 380-...-PROVA.sql «PROVA sql/380 OK (62 controlli)» (dopo le correzioni anche: progetto con preventivo in approvazione e approvato resta nei progetti, anticipo fatturato tolto da fine lavori, commesse e attesa anticipo senza contarlo due volte con quello registrato a mano, fattura finale emessa o registrata a mano fuori dalla fine lavori, nota di credito parziale che riduce la rata, importi a 2 decimali) (titolare e
informatico sì; segreteria, capo tecnico, tecnico, Acquisti, rappresentante, ingegnere 42501 su tutte e tre; anon e
senza utente 42501; «Entra come» tecnico 42501; ogni fase della pipeline si muove con i dati di prova, progetto con
preventivo inviato esce dai progetti, accettato con commessa esce dagli accettati, pagamento di 40 giorni fa fuori
dall'incassato, fattura pagata esce dal fatturato; infortunio e danno sì e quasi incidente chiuso no; ispezione con
prescrizione sì e fatta no; caso non previsto sì e di prova no; persona tecnico +2/+1/3 giorni; ruolo segreteria;
informatico nella riga del titolare); ANTEPRIMA e CONTROLLO come attesi (5|5|0|5|3|t|t); ROLLBACK e riesecuzione;
test/cruscotto-titolare.spec.js TUTTO OK (riquadro sotto Cosa tocca a me, tessere ancora visibili, 8 fasi, caso grave
con la sua finestra, 2 tocchi fino all'avviso in ritardo del capo tecnico e ✓ Fatto che lo sblocca, «👁️ Entra come»
dalla riga ed Esci, 7 ruoli rifiutati dalla console con 42501, 390 px, senza sql/380); smoke test 9 ruoli TUTTO OK.

Dopo sql/379 (F24.5 dashboard a 4 sezioni, «In attesa di altri»; numero dato dal coordinatore il 28/12). DA ESEGUIRE
(backup, ANTEPRIMA, file anche dal server MCP: niente drop, CONTROLLO in fondo al file; richiede 65 e 71, si ferma
senza). NESSUNA TABELLA NUOVA (niente righe nella matrice, niente registro); un indice parziale nuovo
avvisi_creato_da_aperti_379_idx su avvisi (creato_da) where stato = 'aperto'. DATABASE: in_attesa_di_altri() →
righe (id, tipo, testo, con_chi, con_ruolo, risalito, rif_tabella, rif_id, scadenza, creato_il, giorni, scaduto): gli
avvisi APERTI con creato_da = chi chiama (utente_effettivo, anche con «Entra come») che vanno a un altro (persona
diversa o ruolo diverso dal suo), esclusi quelli del motore delle scadenze (scadenza_id: li crea il controllo orario,
anche lanciato dal titolare); con chi = destinatario_nome o il ruolo; risalito = 'titolare' o il responsabile se è già
risalito; giorni da quando è nato (ora italiana); max 100, i più vecchi prima. SECURITY DEFINER con search_path ''
(scelta del 28/12): la policy avvisi_lettura di sql/65 non fa leggere l'avviso a chi l'ha messo in moto; allargarla gli
darebbe tutte le colonne con select; la funzione dà solo queste colonne e solo le sue righe. Importi in euro del testo
nascosti («€ …») per capo tecnico, tecnico, rappresentante e ingegnere (prezzi d'acquisto chiusi a quei ruoli).
in_attesa_di_altri_attivo() → true. Anon: nessun permesso. SITO (js/46, style.css .tam-sez*): il riquadro «📌 Cosa
tocca a me» di ogni dashboard (anche capo tecnico, tecnico, rappresentante) diviso in «📌 Da fare ora» (righe delle
fonti non in ritardo + avvisi di miei_avvisi senza scadenza o che scadono oggi), «🔴 In ritardo» (righe delle fonti
con livello 'urgente', tranne quelle di SEZIONE_FONTE_TAM che non sono un ritardo, + avvisi scaduti con i giorni),
«⏳ In attesa di altri» (questa RPC: con chi, da quanti giorni, rossa se scaduta; il tocco apre la scheda del record
con apriRottaScheda se il ruolo la può aprire) e «📅 Scadenze 7 gg» (avvisi dei prossimi 7 giorni); un avviso si apre
con un tocco nella finestra 🔔 Avvisi (apriAvvisi(id)). Nessuna riga tolta: la riga «🔔 Avvisi aperti» resta e conta
anche gli avvisi oltre 7 giorni; liste con listaCorta(…, 5) per sezione (mostraTutteToccaAMe(true) /
toccaAMeTutteAperte le apre tutte, come prima); sezioni vuote non disegnate. Una fonte può dire la sua sezione con
sezione: 'ora' | 'ritardo' | 'settimana' (anche nel risultato di conta). Correzioni del controllo (28/12): i «▾ Mostra tutti» aperti
restano aperti a ogni nuovo disegno (↻, ✓ Fatto, aggiornamento da solo, Indietro) finché l'utente non li richiude
(sezioniAperteTAM, aggiornato dal toggle dei <details> e letto prima di ogni disegno; ogni sezione ha un id per
js/47); «N cose» conta ogni cosa una volta: righe delle fonti tranne «🔔 Avvisi aperti» + avvisi aperti. Senza sql/379 (in_attesa_di_altri_attivo
404) la sezione «In attesa di altri» non compare, le altre tre sì. Novità F24.5 (dal 'rilascio') e F24.5b (serve
in_attesa_di_altri_attivo, dal 'dopo-sql') in js/191. Guide info-tit-168, seg-94, con-20, ct-85, tec-47, com-91,
rap-76, ing-59.
PROVE (28/12, copia f245 del template f2110_base): 379-...-PROVA.sql «PROVA sql/379 OK (15 controlli)» (7 avvisi di
prova del titolare in attesa, non quello a sé stesso, ogni destinatario li vede in miei_avvisi e non in attesa, il
giorno dopo scaduto con 2 giorni, chiuso = sparito, importi nascosti al tecnico e visibili ad Acquisti, motore
escluso, «Entra come» tecnico, anon senza permesso, senza utente nessuna riga); ANTEPRIMA e CONTROLLO come attesi;
ROLLBACK e riesecuzione; test/dashboard-sezioni.spec.js TUTTO OK (8 ruoli: avviso di prova in «Da fare ora», il
giorno dopo in «In ritardo» con «In ritardo di 1 giorno», al mittente in «In attesa di altri» e poi rosso con «⏰
scaduto»; Scadenze 7 gg; tocco sull'avviso e sull'attesa della commessa; tecnico a 390 px; senza sql/379); smoke
test 9 ruoli TUTTO OK. Le prove che leggevano il riquadro dopo «Mostra altre» (margine-categorie, fatture-fornitori,
solleciti-dovuti) aprono anche i «▾ Mostra tutti».

Dopo sql/368 (F22.13 tempi reali dei buoni e ritaratura; la scheda della task riservava sql/198, già usato: numero
dato dal coordinatore il 22/12; regola di Erika: nessun blocco nuovo, solo avvisi e conferme; DA ESEGUIRE: preparato e
provato il 22/12 su copie del database locale (f2110_base + 94, 96, 114, 124, 357-367; per le prove del sito anche 95 e
120): 368-tempi-reali-ritaratura-PROVA.sql «PROVA sql/368 OK» (buono senza rientro salvato e poi «Sono rientrato»,
rientro nel futuro o di 5 ore fa rifiutato, update degli orari da console rifiutato a tecnico e segreteria, tocchi fuori
ordine e partenza senza «da dove» rifiutati (23514), due uscite +20% = durata 30 → 36 da sola con registro e avviso ad
Acquisti, partenza dal cliente di prima non misurata, due uscite più veloci = una sola proposta 36 → 24, decisione solo
del titolare con il motivo, proposta superata se l'ufficio cambia la durata, viaggio oltre 3 volte + 30 minuti non
contato, interventi creati dal tecnico stesso e secondo buono dello stesso intervento non misurati, buono da console su un
intervento di un altro tecnico non misurato (misurato se l'ufficio lo mette nel calendario dell'intervento), due uscite
oltre il tetto (+50%: 90 e 95 minuti su 26) = nessun aumento da solo ma proposta 26 → 93 al titolare, correzione solo di
capo tecnico e titolare con il motivo e l'ora del telefono conservata, riepilogo con resa 66,7% e minuti per presidio
11,3/10, proposta del trimestre e avviso della resa sotto l'80%, approvazione = regola resa_lavoro_perc 66,7 con lo
storico, letture per ruolo, funzioni interne chiuse); ROLLBACK con schema identico (pg_dump -s); test/tempi-reali.spec.js
TUTTO OK con sql/368 (tecnico a 390, capo tecnico, segreteria, commerciale, titolare, console) e, su una copia senza, con
F2213_SENZA=1; regressioni casi-uscita, giri-zona, buono-fattura-ripartenza con e senza sql/368; matrice dei permessi:
righe di ritarature_tempi senza differenze). In produzione: backup (sql/BACKUP.md), ANTEPRIMA in fondo al file
(atteso gia_eseguito false, sql124 true, sql114 true, avvisi true, registro true), "CONFERMATO DA TOLI: sql/368", il file
(niente drop né delete: va anche dal server MCP), poi 368-tempi-reali-ritaratura-REGISTRO-CANCELLAZIONI.sql DALL'EDITOR,
CONTROLLO in fondo (atteso colonne 13, vincoli 5, trigger_buono 2, tabella 1, rls true, policy 1, registro 1,
cancellazioni_registrate 1 (0 prima del -REGISTRO-CANCELLAZIONI), regole 4, funzioni 15, interne_chiuse true,
scrittura_diretta false, anon false, attivo true, righe 0). RICHIEDE 07, 62, 65, 114, 124 (si ferma da solo se mancano;
NON richiede 357-367); facoltativo 67. ROLLBACK dall'editor (drop): si perdono i tocchi e il registro, restano le durate
già cambiate e la resa già approvata.
COLONNE NUOVE su schede_lavoro: partenza_il, arrivo_il, fine_il, rientro_il (timestamptz, vincolo
schede_lavoro_tempi_ordine_check con tempi_buono_in_ordine: in ordine e al massimo 36 ore tra il primo e l'ultimo),
partenza_da (base | cliente | altro, obbligatoria con la partenza), presidi_per_tipo (jsonb {tipo: numero}, vincolo con
presidi_per_tipo_validi), viaggio_min (1-1440) e viaggio_sede_id (-> sedi_cliente, set null), tempi_telefono (i tocchi del
telefono al primo salvataggio; '{}' = buono nato con sql/368: le liste guardano solo questi), tempi_corretti_da (->
utenti), _da_nome, _il, _motivo. TRIGGER trg_schede_lavoro_tempi_reali (before insert or update, schede_lavoro_tempi_
reali): all'insert scrive tempi_telefono e vuota le correzioni; all'update da un utente gli orari e le colonne del database
cambiano solo con il flag di transazione toli.tempi_buono = 'correzione' (correggi_tempi_buono) o 'rientro'
(segna_rientro_buoni: solo il rientro che manca), altrimenti 42501; editor libero. Viaggio misurato (viaggio_min) solo con
partenza dalla base, arrivo, buono non eliminato, intervento assegnato al tecnico del buono (ordini_lavoro.tecnico_id o
una riga di calendario_slot dell'intervento, che scrive solo l'ufficio), NON creato dallo stesso tecnico né da un altro
tecnico (ordini_lavoro.creato_da) e uno per intervento; sede = quella dell'intervento o la principale del cliente. TRIGGER trg_schede_lavoro_tempi_ritaratura
(after insert or update): chiama ritaratura_durata_valuta (interna) e non ferma MAI il buono (errori = warning).
RITARATURA (ritaratura_durata_valuta): ultime N uscite (regola ritaratura_durata_uscite, 2) della sede non ancora usate e
nate dopo l'ultima riga della sede; viaggio oltre 3 × durata + 30 = nessun calcolo; tutte oltre durata × (1 +
ritaratura_durata_perc/100, 15%) = sedi_cliente.durata_base_min alla media per eccesso (flag toli.salva_dati_sede di
sql/124, dati_sede_aggiornati_da_nome «Tempi reali dei buoni», registro delle azioni di sql/124 con prima e dopo), riga
'durata_sede_alzata' 'applicata' e avviso 'durata_sede_alzata' a commerciale (Acquisti); le proposte al ribasso aperte
della sede diventano 'superata'; se però la media supera la durata di oltre ritaratura_durata_tetto_perc (50%) niente
aumento da solo: riga 'durata_sede_rialzo' 'da_decidere' e decisione 'decisione_durata_sede' al titolare (es. «Arrivato»
toccato a fine lavoro); tutte sotto durata × (1 − 15%) = riga 'durata_sede_ribasso' 'da_decidere' e decisione
'decisione_durata_sede' al titolare (una sola aperta per sede). TABELLA NUOVA ritarature_tempi (id, tipo
durata_sede_alzata | durata_sede_rialzo | durata_sede_ribasso | trimestre | resa_bassa, sede_id, cliente_id, periodo_dal/_al, valore_prima,
valore_dopo, schede uuid[], dati jsonb, stato applicata | da_decidere | accettata | rifiutata | superata | in_linea |
senza_dati | avviso, deciso_da/_da_nome/_il, motivo, creato_il, aggiornato_il; unico per tipo e periodo_dal per trimestre
e resa_bassa): RLS, policy ritarature_tempi_lettura (titolare, anche l'informatico, capo_tecnico, commerciale), grant
solo select, 10 righe in sql/matrice_permessi.csv, trg_registro_azioni (aggiornato_il fuori; "or delete" nel
-REGISTRO-CANCELLAZIONI). REGOLE NUOVE: ritaratura_durata_perc 15 (prezzi), ritaratura_durata_uscite 2 (prezzi), ritaratura_durata_tetto_perc 50 (prezzi),
resa_minima_avviso_perc 80 (margini). RPC (security definer, search_path vuoto, anon nessun execute):
segna_rientro_buoni(p_ora) → numero di buoni (tecnico, capo_tecnico, titolare: solo i propri buoni di oggi e ieri senza
rientro e con la fine; ora non oltre 15 minuti avanti né 3 ore indietro rispetto al database, altrimenti 22023);
correggi_tempi_buono(p_scheda_id, p_partenza, p_arrivo, p_fine, p_rientro, p_partenza_da, p_motivo) → jsonb (capo_tecnico,
titolare; motivo almeno 5 lettere; orari in ordine); decidi_ritaratura_tempi(p_id, p_scelta accetta | rifiuta, p_motivo)
→ jsonb (titolare; durata, al ribasso o oltre il tetto: la sede prende la proposta, o 'superata' se la durata è cambiata nel frattempo; trimestre:
salva_regola('resa_lavoro_perc', resa misurata) con lo storico delle regole; chiude la decisione con l'esito);
tempi_reali_aggiorna() → jsonb (titolare; trimestre di calendario chiuso: proposta 'trimestre' da_decidere con la
decisione 'decisione_tempi_trimestre' se la resa misurata differisce di almeno 1 punto dalla regola, altrimenti in_linea
o senza_dati; ultimi 2 mesi chiusi sotto resa_minima_avviso_perc = riga 'resa_bassa' e avviso 'tempi_resa_bassa'; una
volta per periodo; il sito la chiama al caricamento di «Cosa tocca a me» del titolare, niente pg_cron);
tempi_reali_riepilogo(p_dal, p_al) → jsonb (titolare, capo_tecnico; al massimo 13 mesi). Interne: tempi_reali_calcolo
(giorni di un tecnico con tutti i buoni completi: ore pagate = primo Parto → ultimo Rientrato, almeno giornata_prezzo_ore;
fatturabili = Σ (fine − partenza) + ultimo ritorno; minuti per presidio = (fine − arrivo) / presidi del buono, pesati per
tipo), tempi_regola, tempi_sede_scheda, ritaratura_durata_valuta, tempi_reali_mesi_cliente(uuid) (mesi tra il primo e
l'ultimo buono con arrivo e fine del cliente: la usa sql/122, F16.44, per «in attesa dei tempi reali»). tempi_reali_attivo()
→ true. Sito: js/183 (vedi docs/service-manutenzioni.md «Tempi reali dei buoni (F22.13)»).
Dopo sql/367 (F22.12 casi dell'uscita; la scheda della task riservava sql/197, già usato: numero dato dal coordinatore
il 22/12; regola di Erika: nessun blocco nuovo sui flussi di prima, nessun importo cambia da solo; DA ESEGUIRE: preparato
e provato il 22/12 su copie del database locale (f2110_base + 94, 95, 96, 114, 115, 120, 124, 357-366):
367-casi-uscita-PROVA.sql «PROVA sql/367 OK» (attesa 40 minuti, secondo tecnico prima volta e seconda volta, spesa ZTL e
scheda accesso, mezzo del ritorno, ricambio senza voce rifiutato, correzioni solo del titolare, contatore dei ritorni,
annullamento 20 ore prima da decidere e 3 giorni prima gratis, addebito solo del titolare, uscita a vuoto con la sede
chiusa, ruoli non ammessi rifiutati; dopo il controllo KO del 22/12 anche: voci dei ricambi vuote [{}], [""] o di un
carattere rifiutate, due annullamenti lo stesso giorno a ore diverse, appuntamento fra 20 ore spostato a fra 3 giorni e
poi annullato, avanti e indietro, più spostamenti, data cambiata nel calendario dal capo tecnico, spostamento fatto
prima del file trovato nello storico, «non addebitare» riaperto, decisione su una visita già in fattura emessa con la
conferma; dopo il secondo controllo KO: «Non serve l'appuntamento» 20 ore prima e poi data spostata, cancellazione
vera dell'intervento da titolare e capo tecnico con le righe decise che restano; dopo il terzo: completato senza buono e
poi pianificato +5 giorni, in corso e poi da pianificare senza data, rientro dopo lo stato messo dal tecnico, buono
salvato = nessuna riga; dopo il quarto: capo tecnico che chiude normalmente prima dell'appuntamento, buono non salvato e
stato rimesso, «Non ho potuto completare» non salvato e rimesso, buono impossibilitato del capo tecnico (e poi eliminato
= di nuovo da decidere), buono finto eliminato e intervento riaperto, in corso del tecnico con data spostata e riaperto);
ROLLBACK con schema identico (pg_dump -s) e riesecuzione; test/casi-uscita.spec.js
TUTTO OK con sql/367 (tecnico a 390, segreteria, capo tecnico, titolare, console) e, su una copia senza, con
F2212_SENZA=1; matrice dei permessi: righe di annullamenti_visita senza differenze). In produzione: backup
(sql/BACKUP.md), ANTEPRIMA in fondo al file, "CONFERMATO DA TOLI: sql/367", il file (niente drop né delete: va anche dal
server MCP), poi 367-casi-uscita-REGISTRO-CANCELLAZIONI.sql DALL'EDITOR, CONTROLLO in fondo (atteso colonne 12, vincoli 5,
trigger_buono 1, tabella 1, rls true, policy 1, registro 1, cancellazioni_registrate 1, funzioni 11, interne_chiuse true,
scrittura_diretta false, anon false, attivo true, trigger_357_nuovo true, trigger_spostamento 1,
trigger_cancellazione 1, odl_set_null true, unico_con_ora true, stato_chiuso 2, buono_collegato 2, annullamenti 0;
stato_chiuso e buono_collegato dal quarto controllo). Richiede 07, 35, 43, 62, 357 e
nome_utente_corrente() (si ferma da solo se mancano); facoltativi 67 (registro), 96 (regola annullamento_penale_ore:
senza, 24 ore), 124 (scheda accesso della sede: senza, la sede non si aggiorna), 141 (mezzo assegnato: senza, mezzo
vuoto). Il sito si pubblica prima o dopo (senza il file: solo il 404 di rpc/casi_uscita_attivo).
COLONNE NUOVE di schede_lavoro (vedi sopra): vincoli attesa con inizio e fine insieme, motivo <= 500, spesa con tipo ztl |
parcheggio | badge | accompagnatore | altro ed euro 0,01-10000 insieme, ritorno_causa cliente_non_pronto |
cliente_nuova_richiesta | cliente_accesso | nostra_lavoro_non_finito | nostra_materiale_dimenticato | nostra_errore,
ricambi = array json controllato da ricambi_validi(ricambi, ricambio_sostituito) (immutable: ogni voce un oggetto con
la descrizione di almeno 2 caratteri; con ricambio_sostituito almeno una voce: la scheda NON si salva senza, anche da
console; senza l'esito e senza ricambi si salva come prima). Trigger
trg_schede_lavoro_casi_uscita (security definer): all'inserimento mette secondo_tecnico_prima_volta (vera se la sede non
chiedeva già 2 tecnici e nessun buono prima della stessa sede, o senza sede dello stesso cliente, aveva il secondo
tecnico), la prima volta porta sedi_cliente.accesso_tecnici_minimi a 2 con una riga in accesso_note; con la spesa di
accesso segna ZTL o accompagnatore e scrive una riga in accesso_note (gli euro della scheda accesso NON cambiano) e mette
spesa_accesso_scheda_sede; con il ritorno mette ritorno_mezzo_id (mezzi_attrezzature tipo mezzo, attivo, assegnata_a =
tecnico). Dopo l'inserimento: colonne del database mai (42501), colonne del tecnico solo il titolare (42501); editor SQL
libero. schede_lavoro_riprogrammare (di sql/357) rifatta: proposta di uscita a vuoto anche con sede_chiusa e
accesso_negato (il rollback rimette quella di sql/357).
TABELLA NUOVA annullamenti_visita (id, odl_id -> ordini_lavoro on delete set null (le righe, anche decise, restano se
l'intervento viene cancellato davvero; il sito usa eliminato_il), cliente_id -> clienti on delete cascade,
sede_id -> sedi_cliente on delete set null, appuntamento_giorno, appuntamento_ora (not null, 08:00 se mancava),
appuntamento_il, tipo annullamento | spostamento, avvisato_il (now() del database o ora del cambio), ore_preavviso,
soglia_ore, motivo 3-1000, registrato_da/_da_nome, addebito, importo (> 0 solo con addebitare), decisione_nota <= 500,
deciso_da_nome, deciso_il, creato_il, aggiornato_il; unico per intervento, giorno e ora dell'appuntamento: un secondo
annullamento o spostamento dello stesso appuntamento usa la stessa riga, niente errore 23505).
Trigger trg_ordini_lavoro_spostamento_appuntamento (after update on ordini_lavoro, security definer,
ordini_lavoro_spostamento_appuntamento): appuntamento fissato e valido prima (giorno = data_pianificata, intervento
aperto), cambiato dopo (giorno o ora diversi, data dell'intervento diversa, rimandato alla segreteria, richiesta del
tecnico approvata, intervento annullato o eliminato, «Non serve l'appuntamento» cioè appuntamento_richiesto da vero a
falso, appuntamento_fissato_il tolto) con meno ore della soglia fra l'ora del cambio e l'appuntamento di
prima = riga 'da_decidere' tipo spostamento (annullamento_visita_segna, interna). Mai un blocco. Esclusi: ruolo
tecnico (cliente assente = uscita a vuoto di sql/357), cambi senza utente, appuntamento già passato, intervento
iniziato o chiuso; spostamenti con abbastanza preavviso non si scrivono. Riga già 'gratis' o 'non_addebitare' dello
stesso appuntamento rifissato e cambiato di nuovo all'ultimo = torna 'da_decidere'. Stessa funzione nel trigger
trg_ordini_lavoro_cancellato_appuntamento (before delete on ordini_lavoro): la cancellazione vera da console scrive la
riga «tolto (intervento cancellato)» prima che odl_id diventi vuoto. Lo storico di registra_annullamento_cliente conta
anche un «fissato» seguito da «non_richiesto». Stato dell'intervento (dopo il quarto controllo): l'uscita da
da_pianificare/pianificato verso uno stato chiuso (completato, in corso…) NON scrive niente (è il flusso di «Esegui
intervento»: js/11 mette lo stato prima di salvare il buono); conta il RIENTRO in da_pianificare/pianificato, o
l'annullamento, l'eliminazione o la cancellazione dell'intervento chiuso, senza un buono valido (schede_lavoro non
eliminata, non impossibilitata, scritta dopo che l'appuntamento è stato fissato): appuntamento ancora scritto sulla riga
(anche se la data è cambiata mentre era chiuso) o ultimo «fissato» dello storico; ore dall'ora in cui l'intervento si era
chiuso (COLONNA NUOVA ordini_lavoro.stato_chiuso_il, la mette solo il trigger before trg_ordini_lavoro_stato_chiuso,
vuota al rientro; se manca, ora del rientro); rimesso com'era e ancora da venire = nessuna riga; motivo «…: stato
«X» senza buono». Buono salvato dallo stesso utente entro 30 minuti dopo che il cambio ha scritto la riga (es. «Non ho
potuto completare» del capo tecnico: prima l'intervento torna da pianificare, poi il buono) = riga 'gratis' con
annullamenti_visita.buono_id (COLONNA NUOVA); se quel buono viene eliminato o cancellato la riga torna 'da_decidere'
(trigger after trg_schede_lavoro_buono_annullamenti). Data rimessa sul giorno dell'appuntamento non rifissato dallo
stesso utente entro 30 minuti (buono non salvato, il sito rimette com'era) = riga 'gratis'. RLS: lettura titolare (informatico), capo_tecnico, segreteria; nessun insert, update, delete
(grant solo select). Registro delle azioni: insert e update nel file, delete nel -REGISTRO-CANCELLAZIONI.
RPC: registra_annullamento_cliente(p_odl_id, p_motivo) → {id, ore_preavviso, soglia_ore, addebito, nuova,
dallo_storico, altri_da_decidere} (titolare, capo_tecnico, segreteria; appuntamento fissato e non passato, ore =
appuntamento in ora di Roma − now(); meno della regola annullamento_penale_ore = da_decidere, altrimenti gratis; guarda
anche lo storico ordini_lavoro_appuntamenti degli ultimi 90 giorni (rimandato, data_cambiata, richiesta_approvata,
fissato seguito da un altro fissato diverso) e segna da_decidere gli appuntamenti cambiati con poco preavviso che
mancano, senza doppioni; poi rimanda_appuntamento_segreteria con il motivo);
decidi_addebito_annullamento(p_id, p_decisione addebitare | non_addebitare, p_importo, p_nota, p_forza default false)
solo titolare, mai su 'gratis'; cambiare una riga 'addebitare' già in una fattura emessa (riga «Visita addebitata:
appuntamento del GG/MM/AAAA alle HH:MM…» dello stesso cliente, fattura non bozza né annullata) = errore 22023 con hint
'fattura_emessa' e il numero della fattura finché p_forza non è true (il sito chiede conferma; la fattura non cambia); ritorni_conteggio(p_dal, p_al) → tecnico, mezzo, ritorni_nostri, ritorni_cliente (titolare, capo_tecnico);
casi_uscita_attivo() → true (il sito sa che il file c'è). Sito: js/182 (vedi docs/service-manutenzioni.md «Casi
dell'uscita (F22.12)»).

Dopo sql/366 (F22.11 giri per zona con riconferma; la scheda della task riservava sql/196, già usato: numero dato dal
coordinatore il 21/12; regola di Erika: nessun blocco nuovo; D12: la riconferma la fa la segreteria al telefono o per mail,
il cliente non sceglie dal portale; DA ESEGUIRE: preparato e provato il 21/12 su copie del database locale (f2110_base +
94, 95, 96, 114, 115, 120, 124, 357-365): 366-giri-zona-riconferma-PROVA.sql «PROVA sql/366 OK» (58 ok, con i casi A, B, C del secondo controllo); ROLLBACK con lo
schema identico (pg_dump -s) e riesecuzione; test/giri-zona.spec.js TUTTO OK con sql/366 (capo tecnico a 1280, segreteria
a 390, titolare, console) e, su una copia senza, con F2211_SENZA=1; matrice dei permessi: righe di giri e giri_tappe senza
differenze). In produzione: backup (sql/BACKUP.md), ANTEPRIMA in fondo al file, "CONFERMATO DA TOLI: sql/366", il file
(niente drop né delete: va anche dal server MCP), poi 366-giri-zona-riconferma-REGISTRO-CANCELLAZIONI.sql DALL'EDITOR,
CONTROLLO in fondo (atteso tabelle 2, rls 2, policy 2, trigger 4, cancellazioni_registrate 2, funzioni 20, interne_chiuse
true, scrittura_diretta false, anon false, attivo true, giri 0, colonne_titolare 2). Richiede 07, 43, 62, 65, 352, utente_effettivo() e
nome_utente_corrente() (si ferma da solo se mancano); facoltativi 67 (registro), 96 e 114 (regole costo_pasto,
pratica_ufficio_euro, costo_km_euro: senza, i valori di partenza), 124 (zona_giro della sede: senza, la zona scritta nella
sede), 361 (canone per la proposta del fatturato), 114 (D della sede per la quota di giro). Il sito si pubblica prima o dopo
(senza il file: solo il 404 di rpc/giri_attivi).
TABELLE NUOVE giri (id, data, mezza_giornata, zona (<= 40), comune (<= 80; almeno uno dei due), tecnico_id -> utenti,
km_percorso (0-5000, tutto il percorso reale), pedaggi_euro, fisso, note, stato, riconfermato_il/_da/_da_nome,
riconferma_esito verde | giallo, riconferma_margine, riconferma_nota, decisione confermato | spostato, decisione_motivo,
decisione_da/_da_nome/_il, annullato_motivo, creato_da/_da_nome/_il, aggiornato_il) e giri_tappe (id, giro_id -> giri on
delete cascade, odl_id -> ordini_lavoro on delete cascade, ordine, fatturato_previsto, provvigione_perc 0-50,
quota_giro_non_cliente, scelta_non_cliente d_intero | nuova_data, dalla_lista_attesa, riconferma_cliente confermata |
rinuncia, riconferma_contatto, riconferma_il, riconferma_da_nome, tolta_il/_da_nome/_motivo, creato_*, aggiornato_il; un
intervento in UNA sola tappa non tolta: indice unico parziale). Colonne del giro richiede_titolare (boolean, il giro è
passato dal titolare: resta dopo ❌ Rifiuta, lo toglie solo ✅ Approva) e giorni_rifiutati (date[], i giorni rifiutati). RLS: lettura titolare (anche l'informatico), capo_tecnico,
segreteria (ruolo_corrente); NESSUN grant di scrittura agli utenti (da console 42501). Trigger trg_giri_controllo e
trg_giri_tappe_controllo (nomi e date di chi crea, giro e intervento di una tappa non si cambiano), trg_registro_azioni
(sql/67, la versione con delete nel -REGISTRO-CANCELLAZIONI). Righe in sql/matrice_permessi.csv.
CONTO (giro_conto_interno, interna; gemella contoGiro di js/181): costo = costo_operaio_giorno + costo_mezzo_giorno (metà
con la mezza giornata) + km_percorso × costo_km_euro + pedaggi + costo_pasto (se le ore della giornata, giornata_prezzo_ore o
la metà, superano pasto_oltre_ore) + pratica_ufficio_euro × clienti; fatturato dopo le provvigioni = Σ fatturato × (1 −
provvigione %) delle tappe non tolte e senza rinuncia; VERDE se clienti ≥ giro_minimo_clienti e fatturato ≥ costo ÷ (1 −
margine_minimo_totale), altrimenti GIALLO. Esempio del criterio: 10 km, 6 clienti per 240 € = costo 242,54, soglia 341,61,
giallo; 10 clienti per 400 € = costo 266,54, soglia 375,41, verde.
Funzioni (security definer, search_path vuoto, verifica_ruolo titolare, capo_tecnico, segreteria salvo dove scritto):
salva_giro(p_id, p_dati jsonb) (crea o cambia; giorno o tecnico cambiati = gli interventi del giro passano al giorno e al
tecnico, solo da_pianificare e pianificati; giorno cambiato = riconferma da rifare, rinunce e conferme dei clienti azzerate;
giro senza richiede_titolare: decisione aperta chiusa; con richiede_titolare: segno tenuto, decisione aperta lasciata aperta
(stato attesa_titolare) con «Giorno cambiato dal … al … (riconferma da rifare).» davanti al testo, giorno in giorni_rifiutati
= da_spostare), annulla_giro(p_id, p_motivo) (tappe tolte, interventi con la loro data), aggiungi_tappa_giro(
p_giro_id, p_odl_id, p_dati) (intervento tolto da un giro con richiede_titolare, anche annullato = il giro nuovo prende
richiede_titolare e i giorni_rifiutati; sul giorno rifiutato diventa da_spostare, se era confermato dalla riconferma torna
pianificato; solo interventi da_pianificare o pianificati; già in questo giro = niente di nuovo, in un
altro = 23505; l'intervento prende giorno e tecnico del giro: con sql/43 l'appuntamento torna da fissare come sempre),
salva_tappa_giro(p_tappa_id, p_dati) (fatturato, provvigione, riconferma del cliente con chi e quando, scelta del non
cliente), togli_tappa_giro(p_tappa_id, p_motivo), riconferma_giro(p_giro_id, p_nota) (verde = confermato e decisione
chiusa; giallo = attesa_titolare e crea_avviso 'decisione_giro' al titolare, esito obbligatorio, scadenza il giorno del
giro, una sola aperta, richiede_titolare = true; giro senza clienti = 23514; giro da_spostare o giorno in giorni_rifiutati =
23514 «Il titolare ha detto di spostarlo: scegli prima il giorno nuovo»; giro con richiede_titolare o in attesa_titolare =
attesa_titolare anche se verde, aggiorna il testo della decisione aperta con i numeri nuovi («ora VERDE») o la ricrea se
chiusa), decidi_giro_titolare(p_giro_id, 'conferma' | 'sposta', p_motivo,
p_nuova_data) SOLO titolare (motivo di almeno 3 caratteri; conferma = confermato e richiede_titolare = false, l'unico modo
di toglierlo; sposta = il giorno va in giorni_rifiutati, richiede_titolare resta; con il giorno (non già rifiutato) = giro
e interventi al giorno nuovo, riconferma da rifare; senza giorno = da_spostare), calcola_giro, giro_dettaglio (giro, tappe con
cliente, sede, comune, zona (zona_giro o zona della sede), telefono, email, appuntamento, contratto, scadenza = prima data
del registro dei presidi o fine del contratto, calendario del giro fisso, D e quota di giro, visita del contratto),
giri_del_periodo(p_dal, p_al) (al massimo 400 giorni, senza gli annullati), giro_lista_attesa(p_giro_id) (interventi
da_pianificare o pianificati non in un giro, della stessa zona o dello stesso comune, la zona per prima, al massimo 100),
giri_attivi(). Interne: giri_controllo, giri_tappe_controllo, giro_regola, giro_conto_interno, giro_ricontrolla (un giro
confermato dalla riconferma, non dal titolare, che diventa giallo torna pianificato), giro_porta_interventi,
giro_tappa_info, giro_dettaglio_interno.
Sito: js/181 (riquadro «🚐 Giri per zona» nel Piano mensile, agganciato in js/08; finestra m-giro creata dal codice; «🔁 Giri
da riconfermare» in dashboard sopra gli appuntamenti, agganciato in js/41; tipo di decisione 'decisione_giro' in js/60).
Guide info-ct-78, info-seg-81, info-tit-153. ROLLBACK: 366-giri-zona-riconferma-ROLLBACK.sql (editor, drop: si perdono i
giri, gli interventi restano con giorno e tecnico; decisioni aperte chiuse «Annullato: sql/366 tolto»).

Dopo sql/365 (F22.10 fuori contratto → richiesta al venditore; la scheda della task riservava sql/195, già usato: numero
dato dal coordinatore il 21/12; regola di Erika: nessun blocco nuovo; DA ESEGUIRE: preparato e provato il 21/12 su copie del
database locale (f2110_base + 357-364): 365-fuori-contratto-richiesta-venditore-PROVA.sql come supabase_admin «PROVA sql/365
OK», 34 ok, due volte di fila; ROLLBACK e riesecuzione provati; test/fuori-contratto-venditore.spec.js TUTTO OK con sql/365
(capo tecnico a 390, segreteria e titolare a 1280, rappresentante a 390, console) e, su una copia senza, con F2210_SENZA=1;
smoke di segreteria, capo tecnico e rappresentante TUTTO OK). NESSUNA TABELLA NUOVA (matrice invariata, niente
-REGISTRO-CANCELLAZIONI: progetti_tecnici ha già trg_registro_azioni). In produzione: backup (sql/BACKUP.md), ANTEPRIMA in
fondo al file, "CONFERMATO DA TOLI: sql/365", il file (niente drop né delete: va anche dal server MCP), CONTROLLO in fondo
(atteso colonna 1, indice 1, trigger 1, funzioni 4, trigger_chiuso true, anon false, attivo true, progetti_collegati 0).
Richiede 07, 65. Il sito si pubblica prima o dopo (senza il file: solo il 404 di rpc/fuori_contratto_venditore_attivo
aprendo un buono con lavori fuori contratto).
Dati: progetti_tecnici.scheda_lavoro_id (uuid → schede_lavoro, on delete set null, indice parziale); trigger
trg_progetti_tecnici_scheda_origine (BEFORE INSERT OR UPDATE OF scheda_lavoro_id: collegarla a mano = 42501, toglierla sì).
Funzioni: crea_progetto_da_buono(p_scheda_id, p_lavori, p_note) (titolare, capo_tecnico, segreteria; security definer):
progetto in BOZZA per clienti.rappresentante_id (cliente senza venditore o venditore non attivo = 23514 con il messaggio),
tipologia 'Altro', titolo «Fuori contratto – buono n. X del …: <prima riga>», descrizione con i lavori scelti, anomalie,
intervento necessario e urgenza del tecnico, note dell'ufficio, numero di foto (schede_foto del buono o del suo intervento)
e chi l'ha mandata; una richiesta aperta per buono (stato diverso da archiviato: la restituisce con gia_creato = true);
avvisi crea_avviso 'fuori_contratto' al venditore e 'fuori_contratto_prezzo' al ruolo commerciale (Acquisti), rif
progetti_tecnici, mai bloccanti. richiesta_venditore_buono(p_scheda_id) (stessi ruoli): venditore del cliente, foto,
richieste fatte dal buono (anche per il capo tecnico, che non legge progetti_tecnici). fuori_contratto_venditore_attivo().
Le policy di progetti_tecnici non cambiano: il venditore legge il progetto e le foto con le regole di sempre
(rappresentante_gestito; schede_lavoro, schede_foto e foto-interventi per cliente_visibile).
Sito: js/180 (riquadro «📨 Richiesta al venditore» nel buono, finestra m-fuori-venditore, «🧾 Dal buono di lavoro» con le foto
nella scheda del progetto, bollino «🧾 Dal buono» nell'elenco), agganci in js/42 e js/17. Guide info-ct-77, info-seg-80,
info-rap-68. ROLLBACK: 365-fuori-contratto-richiesta-venditore-ROLLBACK.sql (editor, drop: i progetti restano, perdono solo il
collegamento al buono, scritto anche nella descrizione).

Dopo sql/364 (F22.9 buono, fattura e ripartenza del ciclo: REGISTRO DEI CONTROLLI nel portale; la scheda della task riservava
sql/194, già usato: numero dato dal coordinatore il 21/12; DA ESEGUIRE: preparato e provato il 21/12 su copie del database
locale (f2110_base + 94, 96, 114, 115, 124, 357-362): 364-registro-controlli-portale-PROVA.sql come supabase_admin «PROVA
sql/364 OK»; ROLLBACK con lo schema identico (pg_dump -s) e riesecuzione due volte; test/buono-fattura-ripartenza.spec.js
TUTTO OK con sql/364 (segreteria a 1280 e 390, capo tecnico a 390 e 1280, tecnico a 390, portale) e, su una copia senza,
con F229_SENZA=1). NESSUNA TABELLA NUOVA, nessuna colonna, nessun dato cambiato (matrice invariata, niente
-REGISTRO-CANCELLAZIONI). In produzione: backup (sql/BACKUP.md), ANTEPRIMA in fondo al file, "CONFERMATO DA TOLI: sql/364",
il file (niente drop né delete: va anche dal server MCP), CONTROLLO in fondo (atteso funzioni 2, anon true, attivo true,
definer true; NOTICE «codice_sbagliato 28000»). Richiede 13 e 53. Il sito si pubblica prima o dopo (senza il file: solo il
404 di rpc/portale_registro_controlli_attivo nel portale).
Funzioni: portale_registro_controlli(p_token) (anon e authenticated, security definer, codice del portale di sql/13, 28000
se non valido o disattivato): ragione sociale, sedi, presidi non eliminati (tipo, matricola, ubicazione, piano, sede, ultimo
controllo, prossima scadenza, esito di oggi; NIENTE note), controlli dello storico (schede_presidi e schede_manichette degli
ultimi 5 anni: data ed esito), interventi con il buono firmato (stato firmata, approvata, inviata_cliente, da_fatturare,
fatturata; niente bozze né interventi non completati; numero, data, tipo, esito). Si legge al momento: il buono firmato
aggiorna il registro. portale_registro_controlli_attivo() → true.
Sito: js/02 (portale, scheda Documenti: riquadro «📒 Registro dei controlli» con «⬇️ Scarica il registro (PDF)», PDF con
jsPDF: presidi, interventi eseguiti, storico dei controlli; doppio tocco ignorato).
Il resto di F22.9 è senza SQL: esiti 'non_trovato' e 'inaccessibile' di impianti.stato (colonna senza vincolo; js/01 si2 e
ESITI_PRESIDIO_NON_CONTROLLATO, js/11 tendina «Stato dopo verifica» del passo Presidi fuori dall'audit: il presidio NON
risulta controllato, date di prima, niente scheda nello storico (js/55), testo delle note nel buono e nel suo PDF (js/42
«Presidi non controllati»)); riga da fatturare dal buono, visita minima e avviso del buono non chiuso alle 20 (js/179, vedi
docs/service-manutenzioni.md «Buono, fattura e ripartenza del ciclo (F22.9)»).
ROLLBACK: 364-registro-controlli-portale-ROLLBACK.sql (editor, drop function; nessun dato perso).

Dopo sql/362 (F22.7 guasti e chiamate; la scheda della task riservava sql/192, già usato: numero dato dal
coordinatore il 21/12; regola di Erika: nessun blocco nuovo; ESEGUITO il 21/12 via MCP (backup pre362, ANTEPRIMA e CONTROLLO OK): preparato e provato il 21/12 su una copia
del database locale (f2110_base + 357-361): 362-guasti-chiamate-PROVA.sql come supabase_admin «PROVA sql/362 OK»,
43 ok, due volte di fila; ROLLBACK (accettazioni copiate nelle note interne, avvisi aperti chiusi) e riesecuzione
provati; test/guasti-chiamate.spec.js TUTTO OK con sql/362 (capo tecnico a 390 e 1280 px, segreteria a 1280 e 390)
e, su una copia senza il file, con GUASTI_SENZA=1; smoke di segreteria, capo tecnico e tecnico TUTTO OK). In
produzione: backup (sql/BACKUP.md), ANTEPRIMA in fondo al file, "CONFERMATO DA TOLI: sql/362", il file (niente drop
né delete: va anche dal server MCP), CONTROLLO in fondo (atteso colonne 4, vincoli 2, trigger 2, funzioni 5,
trigger_chiusi true, anon false, attivo true, accettazioni 0). Il sito si pubblica prima o dopo (senza il file: solo
il 404 di rpc/guasti_chiamate_attivo). Richiede 07, 65, 352 e nome_utente_corrente(); non richiede 358-361.
NESSUNA TABELLA NUOVA (matrice invariata, niente -REGISTRO-CANCELLAZIONI). ticket_clienti: COLONNE NUOVE
accettazione_listino_il, _da_nome, _modo, _nota (<= 500): accettazione scritta dei prezzi del listino da parte del
cliente senza contratto di manutenzione; le scrive solo registra_accettazione_listino(p_ticket_id, p_modo, p_nota)
(titolare, segreteria, capo_tecnico; una volta, poi 22023) e le toglie solo togli_accettazione_listino(p_ticket_id)
(titolare, segreteria), setting toli.accettazione_listino; cambiate a mano = 42501 (trigger
trg_ticket_clienti_accettazione_listino, before insert or update; nell'insert vengono svuotate). Trigger
trg_ticket_clienti_chiamata_urgente_avviso (after insert or update of priorita, stato, odl_id, eliminato_il, tipo; MAI
bloccante): una segnalazione o richiesta di intervento che DIVENTA urgente senza intervento collegato crea l'avviso
urgente 'chiamata_urgente' al ruolo capo_tecnico (crea_avviso_urgente_evento di sql/352, rif ticket_clienti); si
chiude da solo (chiudi_avvisi_evento) con «Intervento pianificato», «Richiesta chiusa», «Richiesta eliminata» o «Non
più urgente». Le chiamate già urgenti prima del file non ricevono l'avviso. RPC guasti_chiamate_attivo().
NESSUNA SCADENZA NEL DATABASE: i tempi li calcola il sito (js/05 scadenzaChiamata, dal giorno di arrivo: urgente =
in giornata, alta = 1 giorno lavorativo, normale = 3, bassa = nessuna; aggiungiGgLav con le festività).
Sito: js/05 (riquadro CHIAMATA in «Gestione richiesta»: tempi, prezzi del contratto o del listino con
statoContrattoAlGiorno di js/42, accettazione scritta con il documento facoltativo in ticket-allegati
<cliente>/tickets/<id>/, intervento collegato con «📞 Fissa appuntamento» di js/41; riga della scadenza nelle liste;
conferme in pianificaDaTicket, bottone con doppio tocco ignorato pianificaDaTicketBottone; elenco m-chiamate creato
dal codice), js/46 (fonte chiamate-urgenti del capo tecnico, senza SQL), js/58 (tipo chiamata_urgente e «🎫 Apri la
richiesta»). Guide info-seg-77, info-ct-74. Senza sql/362: tempi, prezzi, intervento collegato, conferma della data
e riga in Cosa tocca a me ci sono; accettazione, conferma del listino e avviso no.
ROLLBACK: 362-guasti-chiamate-ROLLBACK.sql (editor, contiene drop; accettazioni copiate nelle note interne
«Accettazione scritta del listino: …», avvisi aperti chiusi «Annullato: sql/362 tolto»; CONTROLLO in fondo).

Dopo sql/358 (F22.2 reclami: apertura e prima risposta; la scheda della task riservava sql/187, già usato: numero
dato da Erika il 21/12; regola di Erika: nessun blocco nuovo; ESEGUITO il 21/12 (CONTROLLO OK): preparato e provato il 21/12 su una copia
del database locale (f2110_base): 358-...-PROVA.sql come supabase_admin «PROVA sql/358 OK», 34 ok, due volte di fila
(con la portale_ticket di prima la PROVA fallisce sul controllo del portale, come deve);
ROLLBACK (reclami tornati segnalazioni con la risposta nelle note) e riesecuzione provati; test/reclami.spec.js
TUTTO OK con sql/358 e, dopo il rollback, con RECLAMI_SENZA=1). In produzione: backup (sql/BACKUP.md), ANTEPRIMA in
fondo al file, "CONFERMATO DA TOLI: sql/358", il file (niente drop di dati: alter table, drop/add del vincolo del
tipo; va anche dal server MCP), CONTROLLO in fondo (atteso colonne 8, vincoli 3, reclamo_nel_vincolo true, trigger 1,
funzioni 3, trigger_chiuso true, anon false, attivo true, reclami 0, portale_senza_reclami true, portale_anon true).
Il sito si pubblica prima o dopo (senza il
file: solo il 404 di rpc/reclami_attivo, nessun bottone). Richiede 07, 63 e nome_utente_corrente().
NESSUNA TABELLA NUOVA (matrice invariata, niente -REGISTRO-CANCELLAZIONI). ticket_clienti: vincolo del tipo con
'reclamo' (il portale continua a mandare solo segnalazione/intervento/preventivo); COLONNE NUOVE commessa_id
(commesse, on delete set null), contratto_id (clienti_periodicita = contratto di manutenzione, uno per cliente),
aperto_da_nome, prima_risposta_entro (date), prima_risposta_il, prima_risposta_da_nome, prima_risposta_canale
(telefono | email | pec | di_persona | whatsapp | altro), prima_risposta_testo (<= 2000). Trigger
trg_ticket_clienti_reclamo (before insert or update, funzione ticket_clienti_reclamo chiusa agli utenti): cliente
preso da commessa/contratto/sede se manca, e devono essere dello stesso cliente (22023); aprire un reclamo o
cambiare il tipo da/a reclamo solo titolare, segreteria, capo_tecnico (ruolo_corrente, 42501: la policy tc_update
lascia scrivere anche il commerciale); sui reclami assegnato_a = 'capo_tecnico' se vuoto, aperto_da_nome e
prima_risposta_entro = aggiungi_gg_lav(giorno di apertura a Roma, 2) li scrive il database (non si cambiano a mano);
le prima_risposta_* cambiano solo dalla RPC (setting toli.prima_risposta), altrimenti 42501. RPC
registra_prima_risposta_reclamo(p_ticket_id, p_canale, p_testo) (titolare, segreteria, capo_tecnico; solo reclami
senza risposta; stato aperto -> in_lavorazione), reclami_attivo(). Nessuna funzione per il ritardo: il sito conta
tipo = reclamo, prima_risposta_il nulla, stato non chiuso, prima_risposta_entro < oggi.
PORTALE (controllo del 21/12, decisione: i reclami NON si vedono nel portale): create or replace di portale_ticket
(versione di sql/51, uguale alla produzione e alla copia f2110_base) con in più "and t.tipo <> 'reclamo'"; owner,
grant (anon, authenticated), security definer e search_path invariati. js/02 ha comunque l'etichetta «⚠️ Reclamo».
Sito: js/05 (finestre m-reclamo id rcl- e m-reclami-elenco id rce- in index.html; riquadro RECLAMO in «Gestione
richiesta» con sede, commessa, assegnatario, scadenza e «📞 Registra prima risposta»; Pianifica intervento anche per
i reclami; chiudere un reclamo senza risposta = conferma; foto in ticket-allegati <cliente>/tickets/<id>/ come il
portale), js/09 (scheda cliente: «⚠️ Reclamo», «⚠️ Reclamo su questa sede», reclami aperti), js/26 (riquadro
cmd-reclami nella commessa), js/39 (contratto: «⚠️ Reclamo sul contratto»), js/46 (Cosa tocca a me:
reclami-senza-risposta del capo tecnico, reclami-in-ritardo del titolare). Guide info-seg-71, info-ct-69,
info-tit-151. Garanzia dal reclamo: F22.3, sql/359. Il reclamo non compare nel portale
del cliente (decisione del 21/12).
ROLLBACK: 358-reclami-prima-risposta-ROLLBACK.sql (editor, contiene drop: i reclami tornano «segnalazione» con
«Reclamo: » nel titolo, scadenza, commessa e prima risposta copiate nelle note interne, e vanno nel cestino
(eliminato_il) perché la portale_ticket di sql/51, rimessa uguale, le mostrerebbe al cliente; colonne e vincolo come
prima; CONTROLLO con portale_come_prima true).

Dopo sql/119 (F16.41 prezzi bloccati, adeguamento e appalto pubblico; piano del titolare, decisione di Toli
D1, vincoli di Erika del 03-07/12/2026; DA ESEGUIRE: preparato e provato il 07/12 su una copia del database
locale con 94, 95, 96 e 118; in produzione DOPO sql/118 (quindi 94 e 96), la pubblicazione del sito, il backup
(sql/BACKUP.md), l'ANTEPRIMA e "CONFERMATO DA TOLI: sql/119"; il file NON ha drop né delete (editor o server
MCP), poi 119-...-REGISTRO-CANCELLAZIONI dall'editor; CONTROLLO in fondo (atteso tabella 1, rls true, policy 1,
regola 1, funzioni 16, trigger 3, cancellazioni_registrate 1, righe = voci_da_copiare dell'anteprima, decise 0,
stessi_prezzi true, anon false, sito true, interne_chiuse true, scrittura_sito false; modello 1 con sql/98);
richiede 07, 40, 62, 67, 92, 96, 118, 309 (si ferma da solo se manca qualcosa); 95 e 98 facoltativi). D1: il
contratto resta la riga di clienti_periodicita, la tabella contratti NON si usa. TABELLA NUOVA prezzi_contratto
(id, periodicita_id -> clienti_periodicita on delete cascade, cliente_id, preventivo_id -> preventivi, voce_id ->
preventivi_voci on delete set null, prodotto_id, categoria, descrizione, unita_misura, quantita, ordinamento,
prezzo, prezzo_prima, costo_riferimento, valido_dal, valido_fino, clausola_adeguamento (predefinito false),
soglia_perc 5, preavviso_gg 30, origine preventivo | adeguamento | revisione_bando, sostituisce_id, decisione
adeguamento | assorbi | non_rinnovare | revisione_bando, decisione_motivo, deciso_da/_nome/_il, assorbi_fino,
margine_al_controllo, costo_al_controllo, lettera_il, lettera_da_nome, creato_il, aggiornato_il; vincolo
prezzi_contratto_check; indice unico per contratto, preventivo, voce e valido_dal): RLS, policy
prezzi_contratto_lettura (SOLO titolare, anche l'informatico, perché ci sono i costi), grant solo select (nessuna
scrittura dal sito), 10 righe nella matrice, registro delle azioni (insert/update nel file, delete nel
-REGISTRO-CANCELLAZIONI). Trigger trg_prezzi_contratto_prima (cliente dal contratto, campi fissi, blocco al
massimo prezzi_bloccati_mesi mesi da valido_dal, appalto pubblico fino alla fine dell'appalto: 22023) e
trg_clienti_periodicita_prezzi_contratto (AFTER INSERT OR UPDATE OF preventivo_id: collegando un preventivo le
sue voci diventano righe; quelle vecchie restano). Si RIEMPIE da preventivi_voci (prezzo = quello di
prezzi_contratto_cliente, costo_riferimento = costo della voce o costo_ultimo del prodotto, prodotto = voce.
prodotto_id di sql/95 o l'unico prodotto con la stessa descrizione o con il codice nella descrizione, blocco
da data_inizio_contratto per 12 mesi entro la fine del contratto) al collegamento, nel file per i contratti
che hanno già il preventivo, e da prezzi_bloccati_cliente (titolare e segreteria), imposta_prezzi_bloccati e
controllo_prezzi_contratto per le voci aggiunte dopo: nessuna riga esistente cambia. prezzi_contratto_cliente
(sql/44, 258, 309) RIDEFINITA: stessi ruoli e controlli, il calcolo passa in prezzi_contratto_cliente_calcolo
(cliente, data) interna, identico a sql/309 tranne il prezzo della voce quando l'ultima riga di prezzi_contratto
con valido_dal <= oggi è un adeguamento o una revisione del bando (prezzo_unitario e prezzo_listino = prezzo
deciso, sconto_voce_perc 0); NESSUNA CHIAVE NUOVA nel risultato. PROVATO: stesso risultato prima e dopo il file
per ogni contratto della copia (8 contratti di prova con sconto sul totale, per voce, di Acquisti, senza voci,
preventivo di un altro cliente, appalto: diff del testo restituito vuoto, anche dopo il rollback) e controllo
stessi_prezzi (confronto con la versione di sql/309) per ogni cliente. REGOLA NUOVA prezzi_bloccati_mesi
(contratti_prezzi, 12 mesi; il sito sa che sql/119 c'è da questa regola); riusate clausola_adeguamento_perc 5,
clausola_adeguamento_preavviso_gg 30, tetto_aumento_annuo_perc 25 (sql/96), margine_minimo_totale 29 (sql/62) e
aliquota_provvigione_preventivo (sql/92: 10% contratto di manutenzione con venditore, 0 senza). MODELLO PDF NUOVO
lettera_adeguamento in modelli_pdf (se c'è sql/98; testi premessa e chiusura). CONTROLLO (solo segnalazioni,
nessun prezzo cambia da solo): prezzi_contratto_conti(data, contratto, riga) interna sulle righe in vigore
collegate a un prodotto con costo_ultimo: margine = (prezzo − costo_ultimo − prezzo × provvigione) / prezzo,
segnalata se sotto il 29% o se il costo è salito oltre soglia_perc dal costo_riferimento (anche sopra il 29%),
non se c'è già un prezzo futuro, assorbita fino a una data >= oggi, "non rinnovare" deciso nel periodo del
contratto o contratto non rinnovato; prezzo proposto = il maggiore tra il pavimento costo / (1 − (29 +
provvigione)/100) e il prezzo aumentato come il costo (oltre il tetto solo avviso); decorrenza minima
dell'adeguamento oggi + preavviso con la clausola, senza dopo la fine del blocco (e con il preavviso); revisione
del bando da domani. RPC del sito (security definer, search_path vuoto; anon nessun execute):
prezzi_bloccati_cliente(cliente) (titolare, segreteria, rappresentante con cliente_visibile; righe con stato
in_vigore | futuro | passato, impostazioni, lettere; costi e conti solo al titolare, motivo a titolare e
segreteria, lettere a titolare e segreteria), controllo_prezzi_contratto() (titolare), decidi_prezzo_contratto
(id, scelta, motivo, prezzo, decorrenza, assorbi_fino) (titolare: motivo obbligatorio; adeguamento e revisione
del bando = riga nuova dalla decorrenza con prezzo_prima, la vecchia finisce il giorno prima; assorbi = assorbi_fino;
non_rinnovare = solo nota, contratto_stato NON cambia; appalto pubblico solo assorbi o revisione_bando, gli altri
non la revisione), imposta_prezzi_bloccati(cliente, clausola, soglia, preavviso, valido_fino) (titolare e
segreteria), lettere_adeguamento(cliente default null) (titolare e segreteria: gruppi per contratto e decorrenza
con indirizzo e PEC del cliente; senza cliente quelle da fare e degli ultimi 60 giorni),
segna_lettera_adeguamento(cliente, decorrenza) (titolare e segreteria). Interne: prezzi_contratto_testo,
prodotto_voce_contratto, prezzo_voce_contratto, prezzi_contratto_fine, prezzi_contratto_allinea,
prezzi_contratto_cliente_calcolo, prezzi_contratto_conti e i due trigger. SITO: js/142-prezzi-bloccati.js (dopo
js/141, prima di js/19; finestre create da sé m-pb-imp, m-pb-controllo, m-pb-decidi, m-pb-lettere): riquadro
«🔒 Prezzi bloccati del contratto» nella scheda del cliente (tab Periodicità, sotto il preventivo del contratto:
due righe in caricaContrattoManutenzione di js/39) per titolare, segreteria e rappresentante (sola lettura),
«✏️ Clausola e durata» per titolare e segreteria, «📄 Lettera di adeguamento dal …»; fonte del titolare
'prezzi-bloccati-controllo' (pagina ⚖️ Decisioni e Cosa tocca a me, urgente se c'è un margine sotto il minimo)
con le scelte 📈 Adeguamento con lettera / 🤝 Assorbi fino al… / ✋ Non rinnovare (appalto: 🤝 Assorbi / 📑
Revisione prezzi del bando) e «📄 Scarica la lettera»; fonte della segreteria 'lettere-adeguamento' con «📄
Genera la lettera» (generaPdfDaModello('lettera_adeguamento') di js/00, poi segna_lettera_adeguamento); js/42
riga «🔒 Prezzi del contratto bloccati fino al … · prezzi nuovi dal …» nel riquadro del contratto del DDT (i
prezzi li dà sempre prezzi_contratto_cliente). Guide info-seg-59, info-tit-109, info-rap-54. Senza sql/119
(regola assente): nessun riquadro, nessuna fonte, nessuna richiesta in più. SCELTE DICHIARATE / DOMANDE PER
TOLI: clausola predefinita NO per i contratti di oggi; blocco dei 12 mesi dall'inizio del contratto; al rinnovo
nessun ricalcolo dalle fasce (restano i prezzi in vigore); controllo solo sulle voci con un prodotto del
catalogo, costo senza la riserva imprevisti del 3%; prezzo proposto come sopra; il prezzo deciso resta anche
dopo la fine del blocco; "non rinnovare" è solo una nota; costo di riferimento dei contratti di oggi = costo
della voce del preventivo (può segnalare subito i contratti vecchi: l'anteprima lo dice prima); voce del
preventivo cancellata e rifatta = il prezzo deciso non si aggancia più (torna il prezzo della voce). PROVE:
119-...-PROVA.sql (supabase_admin sulla copia: PROVA sql/119 OK, 83 controlli: collegamento, prodotti, stessi
prezzi, costo +10% segnalato con margine 28,89 e proposta 198, costo +20% con margine 30 solo avviso, assorbi
fino al 31/12 e ritorno dal 1° gennaio, registro delle azioni, adeguamento senza clausola rifiutato prima della
fine del blocco, clausola della segreteria, preavviso, prezzo 180 fino al giorno prima e 198 dalla decorrenza,
lettera e segna, non rinnovare, appalto pubblico con blocco fino alla fine dell'appalto, solo assorbi/revisione,
permessi di informatico, segreteria, rappresentante, Acquisti, capo tecnico, tecnico, contabile, ingegnere, anon,
tabella, insert e update diretti e funzione interna rifiutati, durata del blocco, preventivo nuovo collegato,
voce aggiunta dopo, impronte md5 di preventivi, voci, contratti, catalogo e DDT identiche); ROLLBACK con schema
identico (pg_dump uguale a una copia nuova con 94, 95, 96, 118); test/prezzi-bloccati.spec.js (titolare:
Decisioni, controllo, clausola, adeguamento, lettera, appalto assorbito, DDT; segreteria: lettere, PDF, scheda,
console 42501; rappresentante a 390 px e console; capo tecnico e tecnico 42501; copia con SMOKE_REST_URL e
SMOKE_DB_NAME) TUTTO OK con sql/119 e con PREZZI_SENZA_SQL=1 dopo il rollback; matrice dei permessi TUTTO OK con
sql/119. ROLLBACK: 119-...-ROLLBACK.sql (editor: drop della tabella e delle funzioni, prezzi_contratto_cliente
come in sql/309, delete della regola e del modello; le decisioni si perdono, query per salvarle prima).
Dopo sql/303 (R.57a del Regista, controllo di testi e nomi file; DA ESEGUIRE:
backup, "CONFERMATO DA TOLI: sql/303", file (senza drop né delete: la policy si crea solo se manca),
-REGISTRO-CANCELLAZIONI dall'editor, controllo in fondo: tutto true; provato in
locale con 303-...-PROVA.sql come supabase_admin: 158 ok tre volte di fila, rollback
provato; test gestione-task/regista/test/r57a-dizionario-controllo.sh; matrice TUTTO
OK con e senza; richiede 67, non richiede 300): tabella NUOVA blindatura_parole
(tipo, parola, fonte, attivo, approvata_da, approvata_il: regole di confronto scritte, ognuna con la fonte;
lettura titolare, informatico e commerciale, nessuna scrittura dal sito, registro
azioni). Funzioni NUOVE, security definer con search_path vuoto, NON eseguibili da
anon e authenticated: blindatura_termini() (ricavata ogni volta da
fornitori.ragione_sociale ed email, senza copia né trigger sull'anagrafica),
blindatura_ruolo_fornitore(id) (oggi sempre 'distributore'; R.59 ne sostituisce il
corpo con la lettura del campo), blindatura_controlla(documento jsonb, verso) →
{esito: pulito | bloccato, trovati, problemi, motivi, avvisi, non_coperti}; interne
blindatura_normalizza, _parole_di, _solo_comuni, _codificato, _regex,
_regex_attaccato. Il controllo restituisce
l'esito e non ferma né scrive niente: nessuna RPC, nessun trigger e nessun file js
lo chiama (aggancio in R.57d). Documento: {"tipo", "parti": [{"posizione",
"testo"}], "file": [nomi]}; formato sconosciuto, vuoto, verso diverso da 'cliente' o
errore = bloccato (chi la chiama tratta come bloccato anche NULL).
ROLLBACK: 303-...-ROLLBACK.sql (editor, contiene drop).
Dopo sql/182 (F20.14 link di caricamento per il subappaltatore, scelte di Erika del
02/12: il link lo crea il capo tecnico e vale fino a fine lavori, revocabile a mano
da capo tecnico o titolare, mai riaperto; chi lo apre vede solo codice commessa e
posizioni non tolte; le foto arrivano «da assegnare» e non contano finché il capo
tecnico non le assegna; ESEGUITO il 02/12/2026 dopo il backup pre182 e "CONFERMATO
DA TOLI: sql/182": file e -REGISTRO-CANCELLAZIONI lanciati da Erika nell'editor,
controllo in regola (2, 2, 16, 1, 1, 2, 2, 4, 6, true, false, false); provato in
locale con 182-link-caricamento-subappaltatore-PROVA.sql come supabase_admin: 234 ok
due volte di fila, rollback e riesecuzione provati (funzioni e trigger con la stessa
impronta di prima), matrice TUTTO OK con e senza; richiede 29, 32, 65, 67, 71, 76,
174, 179): tabelle NUOVE link_caricamento (commessa, subappaltatore con il nome copiato,
token_hash = impronta SHA-256 del codice, creato_*, chiuso_il/_motivo revocato |
sostituito | fine_lavori | chiusa | annullata; uno attivo per commessa e
subappaltatore) e foto_link_caricamento (link, commessa, posizione_indicata_id,
storage_path <commessa>/cantiere/sub_..., tipo, peso, stato attesa | da_assegnare |
assegnata | scartata, posizione_id, punto_id, documento_id, motivo_scarto, deciso_*):
lettura titolare e capo tecnico (del link tutte le colonne TRANNE token_hash, che
non legge nessuno e non va nel registro), scrittura solo RPC; registro azioni
(cancellazioni con il -REGISTRO). SENZA LOGIN (solo anon, negate a chi ha il login),
con il codice di 64 caratteri: link_caricamento_apri(token) → codice e posizioni
(id, codice, ubicazione); prenota_foto_link(token, posizione o null, tipo, peso) →
percorso deciso dal database; conferma_foto_link(token, foto) controlla tipo e peso
VERI del file in storage.objects; foto_link_caricabile(percorso, metadati) per la
regola NUOVA foto_link_caricamento su storage.objects (solo INSERT di anon in
commesse-documenti, percorso prenotato da meno di 30 minuti dal link del codice in
x-carica-token; nessuna lettura, sovrascrittura o cancellazione). Codice
inesistente, revocato, chiuso o commessa in fine_lavori/chiusa/annullata: sempre
28000 «Link non valido o non più attivo». Limiti in limiti_foto_link(): JPEG, PNG,
WEBP; 10 MB; 100 foto al giorno e 200 per link. GESTIONALE: crea_link_caricamento(
commessa, subappaltatore) (solo capo tecnico; subappaltatore della squadra o con un
ordine, subappalto_contestabili; restituisce il codice UNA volta e chiude il link
attivo di prima), revoca_link_caricamento(link) (capo tecnico, titolare),
link_caricamento_commessa(commessa) (capo tecnico, titolare), assegna_foto_link(
foto, posizione, punto o null) (solo capo tecnico, commessa non chiusa; crea il
documento della cartella cantiere; con il punto, solo punti con la foto, vale come
foto di posa con posa_punto_valido di sql/174), scarta_foto_link(foto, motivo) (solo
capo tecnico), link_caricamento_attivo. Interne senza permessi: limiti_foto_link,
nome_link_caricamento, link_caricamento_da_token, link_caricamento_obbligatorio,
avvisa_foto_subappaltatori e il TRIGGER trg_commesse_chiudi_link (fine lavori, chiusa, annullata: chiude i link; se
fallisce ferma il cambio di stato). AVVISO foto_subappaltatori al ruolo capo
tecnico (rif commesse, uno aperto per commessa, non urgente, senza scadenza): «Commessa
X: N foto dei subappaltatori da assegnare», creato o aggiornato da conferma_foto_link
(contesto anon: creato_da vuoto), aggiornato o chiuso da assegna_foto_link e
scarta_foto_link (chiuso a mano non rinasce finché non arriva un'altra foto; se
fallisce solo warning, la foto passa). Finché non è assegnata la foto NON ha la riga in
commesse_documenti (js/89 conta le immagini della cartella cantiere). Matrice: 20
righe. Sito: pagina ?carica=<codice> in js/02 (checkLinkCaricamento, chiamata da
checkPortaleCliente: niente login, niente avvio del gestionale, niente service
worker; foto rimpicciolite con ridimensionaFotoGiornale) e js/131 (avvolge
caricaGiornaleCantiere: riquadro «📥 Foto dei subappaltatori» sotto il giornale,
#cmd-foto-subappaltatori); link_caricamento_commessa in RPC_SOLA_LETTURA_DB di
js/01. Guide info-ct-63, info-tit-96. Prova test/link-caricamento.spec.js. LIMITI:
il bucket accetta file fino a 50 MB, quindi un file oltre i 10 MB o di un altro tipo
può arrivare nel bucket (se lo storage non passa i metadati alla regola) ma la
conferma lo rifiuta e nessuno lo vede; le foto scartate restano nel bucket senza
documento. NON fatto: annullare un'assegnazione (si corregge con «↩️ Da fare» e togliendo il documento). Il database
di prova locale è SENZA sql/182 (con 174-180).
ROLLBACK: 182-link-caricamento-subappaltatore-ROLLBACK.sql (editor, contiene drop;
si ferma se ci sono foto da assegnare; chiude gli avvisi aperti del tipo).

Dopo sql/180 (F20.12 avanzamento calcolato e SAL proposto, scelte di Erika del
02/12: la % di una fase collegata a una lavorazione è posate/previste e non si
scrive a mano; il collegamento lo sceglie chi modifica le fasi, mai automatico;
SAL proposto = totale della commessa × %, solo titolare, solo un numero;
ESEGUITO il 02/12/2026 dopo il backup pre180 e "CONFERMATO DA TOLI: sql/180",
dal server MCP, controllo in regola (1, 9, 1, 0, true, false), funzioni con la
stessa impronta del file; niente -REGISTRO (nessuna tabella nuova); provato in locale con
180-avanzamento-calcolato-cronoprogramma-PROVA.sql come supabase_admin: 57 ok due
volte di fila, rollback e riesecuzione provati (funzioni con la stessa impronta di
prima), matrice TUTTO OK con e senza, invariata; richiede 36, 39, 42, 75, 76,
174): colonna NUOVA commesse_fasi.lavorazione_id → lavorazioni (vuota = % a mano;
la scrive solo collega_fase_lavorazione). commesse_fasi.percentuale e le date
effettive NON cambiano: restano quelle scritte a mano, il calcolo è in lettura
(scollegando torna la % a mano). Calcolo da posa_dati di sql/174 (nessun doppione):
per lavorazione, posizioni non tolte con la checklist (previste), posate, %
(arrotondata, 100 solo se tutte posate; vuota se previste = 0: la fase torna a
mano), prima e ultima data di posa. RPC avanzamento_posa_fasi(commessa, vuoto =
tutte) (chi legge la commessa, stessa regola di commesse_lettura),
lavorazioni_posa_commessa(commessa) (titolare, capo tecnico: lavorazioni con
posizioni, previste e posate), collega_fase_lavorazione(fase, lavorazione, vuoto =
scollega) (titolare, capo tecnico; commessa chiusa o annullata solo il titolare;
23514 se la lavorazione non ha posizioni o punti di checklist attivi),
sal_base_commessa(commessa) (SOLO titolare, 42501 agli altri: totale = preventivo
accettato + lavori extra accettati di calcolo_fattura_finale_commessa di sql/39, e
gli anticipi già fatturati), avanzamento_calcolato_attivo. Interne senza permessi:
posa_lavorazioni_dati, posa_fasi_dati, commessa_leggibile_avanzamento e il TRIGGER
trg_commesse_fasi_percentuale_calcolata (la % di una fase collegata con posizioni
da contare non si scrive: 23514). La % della commessa resta calcolaAvanzamentoFasi
di js/34 (ore previste): il SAL proposto lo moltiplica il sito. fatture.origine
invariata, nessun trigger sugli stati. Sito js/130 (hook in js/34:
applicaAvanzamentoPosa mette la % calcolata nelle fasi lette, quella a mano resta in
f.mano, quindi scheda, pagina Commesse, ore di js/35 e chiusura di js/36 usano lo
stesso numero; «🔗 Posizioni della fase» con la proposta per nome in
m-fase-cronoprogramma; «💶 SAL proposto» nel cronoprogramma; con solo posizioni da
posare il bottone «Segna Fine lavori» resta premibile e il motivo lo chiede F20.9;
la % si aggiorna segnando la checklist in ufficio). Date effettive di una fase
collegata: inizio = la prima tra quella a mano e la prima posa, fine = ultima posa
quando tutte sono posate. Guide info-ct-62, info-tit-95. Prova
test/avanzamento-calcolato.spec.js (capo tecnico a 390 px, titolare, segreteria,
rappresentante e tecnico da console, senza sql/180). Il database di prova locale è
SENZA sql/180 (con 174-179 come la produzione).
ROLLBACK: 180-avanzamento-calcolato-cronoprogramma-ROLLBACK.sql (editor; si perde
quale fase era collegata, torna la % a mano).

Dopo sql/179 (F20.11 subappaltatori in cantiere, scelte di Erika del 02/12:
assente segnato solo dal capo tecnico nella squadra del giorno (titolare come già
la modifica), fermo FACOLTATIVO; penale e trattenuta le decide SOLO il titolare,
nessun importo automatico; contestazione del capo tecnico con foto; il capo
tecnico non vede importi nemmeno da console; DDT di conto lavorazione con i DDT
di sempre; ESEGUITO il 02/12/2026 dopo il backup pre179 e "CONFERMATO DA TOLI:
sql/179": file (cambia 4 vincoli) e -REGISTRO-CANCELLAZIONI lanciati da Erika
nell'editor, controllo in regola (3, 3, 13, 3, 3, 5, 6, true, false, false); provato in locale con
179-subappaltatori-cantiere-PROVA.sql come supabase_admin: 92 ok due volte di
fila, rollback e riesecuzione provati (funzioni e vincoli con la stessa impronta
di prima), matrice TUTTO OK con e senza; richiede 13, 32, 35, 65, 67, 71, 133,
149, 174, 176, 177, 178): tabelle NUOVE subappalto_assenze (commessa, giorno,
giorno_id, subappaltatore con il nome copiato, nota, segnata_*, annullata_*; una
per commessa, giorno e subappaltatore; lettura titolare, segreteria, capo
tecnico, Acquisti), subappalto_trattenute (tipo penale → assenza_id | lavoro →
differenza_id, esito applicata con importo | non_applicata, motivo, decisa_*) e
subappalto_trattenute_sal (quanto di ogni trattenuta è scalato in ogni SAL):
lettura SOLO titolare, segreteria, Acquisti; scrittura solo RPC; registro delle
azioni (cancellazioni con il -REGISTRO). Colonne NUOVE
differenze_cantiere.subappaltatore_id/_nome (tipo 'contestazione', causale
'lavoro_subappaltatore', chi_paga 'subappaltatore', stato decisa → eseguita;
nessun importo), ddt.commessa_id, conto_lavorazione (consegna | rientro),
subappaltatore_id; causa 'subappaltatore' di fermi_cantiere (solo capo tecnico e
titolare, nessun addebito al cliente). RPC segna_subappaltatore_assente(giorno,
subappaltatore, nota) (titolare, capo tecnico; giorni passati solo il titolare;
deve essere nella squadra), annulla_assenza_subappaltatore(id, motivo),
contesta_lavoro_subappaltatore(commessa, subappaltatore, posizione, motivo, foto,
nome) (solo capo tecnico; subappaltatore della squadra o con un ordine),
decidi_trattenuta_subappalto(assenza, differenza, applica, importo, motivo) (solo
titolare; si cambia finché niente è scalato), subappalto_cantiere_commessa
(titolare, segreteria, capo tecnico SENZA trattenute, Acquisti),
decisioni_subappalto(commessa o null) (titolare), subappalto_cantiere_attivo.
Interne senza permessi: subappalto_contestabili, subappalto_avvisi e i 4 trigger.
TRIGGER: SAL nuovo (trg_subappalto_scala_trattenute) scala le trattenute applicate
di quel subappaltatore nella commessa fino al netto del SAL, il resto al SAL
dopo; lordo, ritenuta e netto dei SAL NON cambiano; contestazione (la squadra
non la chiude, con la trattenuta applicata non si annulla); DDT (conto lavorazione
solo titolare, segreteria, capo tecnico; niente intervento o scheda; righe a
prezzo 0). Ritoccate con una sostituzione di testo (rollback al contrario):
registra_fermo_cantiere, portale_documenti e portale_ddt (il cliente non vede il
conto lavorazione), crea_bozza_vendita_da_ddt (non si fattura),
fine_lavori_commessa (le contestazioni non vanno nel verbale del cliente),
decidi_differenza_cantiere. AVVISI al titolare penale_subappalto e
trattenuta_subappalto (rif commesse, uno per commessa, si chiudono da soli), tipi
di decisione della pagina Decisioni (senza deleghe: decide solo il titolare).
Matrice: 30 righe. Sito js/129 (avvolge htmlGiornoSquadra/caricaSquadraCantiere,
apriFermoCantiere/salvaFermoCantiere, htmlDifferenza/htmlElencoDifferenze,
caricaOrdiniSubappaltoCommessa/htmlOrdineSubappalto/anteprimaSalSubappalto,
apriDecisione, initDDTModal/modificaDDT/stampaDDT, caricaSchedaCommessa: riquadri
#cmd-subappalto-cantiere e #cmd-conto-lavorazione; una riga in saveDdt e una in
stampaDDT di js/14, data-ddt-conto in js/10, filtro in js/106). Guide info-ct-61,
info-seg-55, info-tit-94. Prova test/subappaltatori-cantiere.spec.js (capo tecnico a
390 px, titolare, Acquisti, segreteria, tecnico e rappresentante da console, senza
sql/179; alla fine tutte le tabelle con le righe di prima). NON fatto: la
contestazione non riapre la checklist di posa; il PDF dell'ordine di subappalto
non riporta le trattenute; il capo tecnico segna l'assenza da oggi in poi. Il
database di prova locale è SENZA sql/179 (con 174-178 come la produzione).
ROLLBACK: 179-subappaltatori-cantiere-ROLLBACK.sql (editor; si ferma se ci sono
DDT di conto lavorazione non eliminati; i fermi diventano 'altro').

Dopo sql/177 (F20.9 fine lavori, scelte di Erika del 01/12: posizioni non
posate SENZA BLOCCO, solo motivo obbligatorio e avviso al titolare; causa del
ritardo da lista solo se in ritardo; verbale di consegna SOLO PDF via email,
niente firma su schermo; silenzio-assenso SPENTO dietro una regola; ESEGUITO
dopo il backup pre177 (01/12/2026) e "CONFERMATO DA TOLI: sql/177": file e
-REGISTRO-CANCELLAZIONI lanciati da Erika nell'editor; controllo del 02/12 in
regola (2, 2, 13, 2, 2, 1, true, true, false); provato in locale con
177-fine-lavori-PROVA.sql come supabase_admin: 69 ok due volte di fila,
rollback e riesecuzione provati, matrice TUTTO OK con e senza; richiede 28, 29,
62, 64, 65, 67, 71, 174, 176). La tabella 'verbali' esistente NON si riusa
(legata alla scheda di lavoro del Service: scheda_lavoro_id, tecnico_id
obbligatorio, firme come URL): resta non usata. Tabelle NUOVE:
commesse_fine_lavori (commessa, non_posate text[] dei codici P-xx, motivo
(almeno 5 caratteri se ci sono non posate), data_inizio, data_fine_prevista,
data_fine, giorni_stimati, giorni_effettivi (giorni lavorativi con le
festività: giorni_lavorativi_tra di sql/64; inizio = data_inizio o primo «In
corso» dello storico), causa_ritardo meteo | cliente | materiale | rilievo |
nostro | altro (+ causa_testo per altro), nota, titolare_avvisato,
segnata_da/_nome/_ruolo/_il; una riga per ogni fine lavori segnata) e
verbali_consegna (commessa, numero, stato da_firmare | firmato | con_riserve |
accettato_silenzio | annullato (uno solo da firmare per commessa), documento_id
e pdf_path del PDF nella cartella chiusura, inviato_a (email), nota,
silenzio_assenso (regola accesa all'invio), silenzio_gg, scadenza_silenzio
(calcola_scadenza 'giorni_lav' con la regola esistente
verbale_consegna_silenzio_gg = 5), solleciti, sollecitato_il/_da_nome,
risposta_il/_da/_da_nome, firmato_documento_id/_path, riserve, riserve_foto
text[] (file della cartella chiusura), annullato_motivo, inviato_da/_nome/
_ruolo/_il). Lettura: titolare, segreteria, capo tecnico; rappresentante solo
delle commesse che vede; scrittura solo RPC; registro delle azioni
(cancellazioni con il -REGISTRO). Regola NUOVA 'verbale_consegna_silenzio_assenso'
(0 = spento, 1 = acceso, unità numero, gruppo documenti_finali, Impostazioni >
Regole): a 0; la accende il titolare solo dopo la verifica del legale della
clausola nel PDF del preventivo; vale solo per i verbali mandati con la regola
accesa E se è ancora accesa (controllo a ogni lettura, nessun job). RPC:
fine_lavori_commessa(commessa) (titolare, segreteria, capo tecnico,
rappresentante delle sue commesse: non posate e posate da posa_dati di sql/174,
giorni, differenze di sql/176 non annullate, lavori extra non annullati, ultima
fine lavori, verbali con da_sollecitare, silenzio_attivo, puo_segnare,
puo_verbale, puo_risposta), verbali_da_sollecitare() (titolare, segreteria:
da firmare oltre la scadenza e senza sollecito negli ultimi giorni della
regola), segna_fine_lavori(commessa, motivo, causa, testo, nota) (titolare,
capo tecnico; solo da in_corso; non posate senza motivo e ritardo senza causa
rifiutati 23514; scrive commesse_fine_lavori e chiama cambia_stato_commessa con
la nota per lo storico; avviso fine_lavori_non_posate al titolare),
registra_verbale_consegna(commessa, percorso, email, nota) (titolare,
segreteria, capo tecnico; fine_lavori o chiusa; il PDF deve essere già un
documento della cartella chiusura (registra_documento_commessa di sql/29); il
verbale da firmare di prima diventa annullato «Sostituito dal verbale n. N»),
sollecita_verbale_consegna(verbale, nota), registra_risposta_verbale(verbale,
firmato | con_riserve, percorso, riserve, foto[]) (da firmare o accettato per
silenzio; firmato solo con il file; riserve almeno 5 caratteri; avviso
verbale_riserve al capo tecnico e al rappresentante del cliente),
annulla_verbale_consegna(verbale, motivo) (titolare, segreteria; solo da
firmare), fine_lavori_attiva. Interne senza permessi: fine_lavori_visibile,
fine_lavori_giorni, verbali_silenzio_assenso, verbale_documento,
fine_lavori_avviso. NESSUN TRIGGER sul cambio di stato: cambia_stato_commessa
resta com'era (il controllo del motivo è nella RPC che usa il sito). Il
passaggio dei documenti finali a «da controllare» non esiste (F18.16 è
calcolato): niente da cambiare. Matrice: 20 righe. Sito js/128 (avvolge
apriStatoCommessa, aggiornaCambioStatoCommessa, salvaStatoCommessa di js/18i:
riquadro msc-fine-lavori con le non posate, il motivo, i giorni e la causa,
«Conferma» spento finché manca qualcosa; salvaStatoCommessa chiama
rpcCambioStatoFineLavori (unica riga in js/18i) che usa segna_fine_lavori;
avvolge caricaRiepilogoChiusuraCommessa di js/36 e caricaSchedaCommessa:
riquadro «📝 Verbale di consegna» in #cmd-verbale-consegna sotto
#cmd-chiusura; finestre m-verbale-consegna (PDF jsPDF come js/37, cartella
chiusura, mailto al referente), m-risposta-verbale, m-verbali-sollecito; fonte
verbali_da_sollecitare del Cosa tocca a me di segreteria e titolare; tipi di
avviso fine_lavori_non_posate e verbale_riserve). Guide info-ct-60,
info-seg-54, info-rap-48, info-tit-93. Prova test/fine-lavori.spec.js (capo
tecnico a 390 px, segreteria, rappresentante e tecnico da console, senza
sql/177; alla fine tutte le tabelle con le righe di prima). Il database di
prova locale è SENZA sql/177 (con sql/176 come la produzione): per la prova
rieseguire il file e il -REGISTRO.
ROLLBACK: 177-fine-lavori-ROLLBACK.sql (editor; le commesse restano nello
stato in cui sono, i PDF restano nella cartella Chiusura).

Dopo sql/176 (F20.8 segnalazione differenze dal cantiere, scelte di Erika del
01/12: segnalano la squadra del giorno (oggi o ieri, dal telefono) e il capo
tecnico (anche dall'ufficio), foto e motivo obbligatori; misura fuori tolleranza
o supporto non adatto SOLO AVVISO, nessun blocco; ESEGUITO il 01/12/2026 dopo
il backup pre176 e "CONFERMATO DA TOLI: sql/176": file e -REGISTRO-CANCELLAZIONI
lanciati da Erika nell'editor; controllo in regola (1, 1, 20, 2, 1, 1, 1, true,
false); provato in locale con
176-...-PROVA.sql come supabase_admin: 91 ok due volte di fila, rollback e
riesecuzione provati, matrice TUTTO OK con e senza; richiede 29, 38, 62, 64, 65,
67, 71, 171, 173, 174): tabella NUOVA differenze_cantiere (commessa, numero,
posizione → progetti_tecnici_posizioni + posizione_codice, tipo misura |
quantita | errore_rilievo | supporto | errore_posa | extra, causale
rilievo_toli | misura_cliente | richiesta_cliente | condizioni_cantiere |
errore_posa, motivo (5-1000 caratteri), chi_paga toli | cliente | da_decidere |
nessuno (dalla causale), misura prevista e reale con scarto in cm, quantità
prevista e reale con scarto %, cambia_classe, fuori_tolleranza,
descrizione_extra, lavoro_extra_id → commesse_lavori_extra, foto (documento
della commessa, cartella cantiere, nome differenza_...) e foto dopo, stato
registrata | da_decidere | in_variante | decisa | eseguita | annullata,
scadenza_decisione (4 ore lavorative con calcola_scadenza 'ore_lav' di sql/64),
titolare_avvisato_il, decisione si_procede | a_misura | a_corpo |
variante_cliente | costo_interno | non_si_posa con nota e chi, eseguita_*,
annullata_motivo, segnalata_*); lettura titolare, segreteria, capo tecnico,
Acquisti, ingegnere, rappresentante solo delle commesse che vede; scrittura solo
RPC; registro delle azioni (cancellazioni con il -REGISTRO). Regola NUOVA
'tolleranza_misura_cm' (2, unità numero, gruppo margini: Impostazioni > Regole);
quantità con la regola esistente 'tolleranza_quantita' (5 %). Entro tolleranza =
registrata (nessun avviso). RPC: differenze_cantiere_commessa(commessa)
(titolare, segreteria, capo tecnico, commerciale, ingegnere, rappresentante
delle sue commesse), differenze_cantiere_giorno(giorno) (ufficio o squadra di
quel giorno), differenze_da_decidere() (titolare, capo tecnico, commerciale,
ingegnere, rappresentante: quelle del suo ruolo; prima ricalcola gli avvisi di
tutte le commesse con differenze aperte), segnala_differenza_cantiere(commessa,
posizione, tipo, causale, motivo, percorso foto, nome, dati jsonb) (chi può
segnare la posa: puo_segnare_posa di sql/174; non su commesse chiuse o
annullate; extra con causale TOLI rifiutato; extra del capo tecnico/titolare
subito con registra_lavoro_extra di sql/38, del tecnico «da registrare»; errore
di posa = decisa a costo interno e punti di posizioni_posa della posizione
rimessi da_fare), manda_differenza_in_variante(id, descrizione) (titolare, capo
tecnico: registra_lavoro_extra), decidi_differenza_cantiere(id, decisione, nota,
chi paga) (misura, quantità, rilievo: commerciale, ingegnere, titolare;
supporto: ingegnere, titolare; variante al cliente rifiutata con causale TOLI),
segna_differenza_eseguita(id, nota) (extra solo con il lavoro extra
'accettato', nessuna eccezione; errore di posa solo con la foto dopo),
registra_foto_dopo_differenza(id, percorso, nome), annulla_differenza_cantiere
(id, motivo) (titolare, capo tecnico; in variante solo se il lavoro extra è
annullato o rifiutato), differenze_cantiere_attive. Interne senza permessi:
differenza_num, differenza_testo, differenza_commessa_visibile, differenze_avviso,
avvisa_differenze_cantiere, differenza_registra_foto, differenza_numero,
differenze_dati. AVVISI (rif commesse, uno per tipo, commessa e destinatario,
testo aggiornato, si chiudono da soli, controllo a ogni lettura e scrittura,
nessun job a orario): differenza_cantiere (Acquisti; ingegnere se cambia classe
o sistema), differenza_supporto (ingegnere, URGENTE), differenza_scaduta
(titolare, URGENTE, dopo 4 ore lavorative senza decisione), differenza_extra
(Acquisti e rappresentante del cliente), differenza_da_registrare (capo
tecnico), differenza_decisa (capo tecnico). File: foto_differenza_caricabile,
foto_differenza_visibile e 2 regole NUOVE su storage.objects
(differenze_foto_caricamento: il tecnico della squadra di oggi/ieri carica
<commessa>/cantiere/differenza_...; differenze_foto_lettura: squadra della
commessa da ieri in poi e ingegnere aprono le foto delle differenze). Matrice:
10 righe. Sito js/127 (riquadro «📐 Differenze dal cantiere» in
#cmd-differenze-cantiere di js/32 dopo le posizioni; avvolge
caricaPosizioniCantiere e apriPosizioniGiornoCantiere di js/122 (dopo js/125):
«⚠️ differenza da decidere» e «📐 Differenza» sotto ogni posizione; avvolge
htmlGiornoCantiereTecnico di js/33: «📐 Differenza dal cantiere» oggi e ieri;
finestre m-differenza-cantiere, m-decidi-differenza, m-annulla-differenza,
m-differenze-da-decidere; impedimento → apriFermoCantiere di js/100; origine
nella riga del lavoro extra di js/36 (htmlOrigineLavoroExtra); fonte
differenze_cantiere del Cosa tocca a me; tipi di avviso con l'azione rapida
«📐 Differenze dal cantiere»). Senza rete niente coda (serve la foto). NON fatto:
quantità reale portata da sola nel SAL e in fattura, variante F18.2 creata dalla
decisione (la prepara Acquisti), posizione bloccata (scelta di Erika: solo
avviso). Guide info-ct-59, info-com-52, info-ing-34, info-rap-47, info-tit-92,
info-tec-35. Prova test/differenze-cantiere.spec.js (tecnico a 390 px, capo
tecnico, Acquisti, ingegnere, rappresentante e segreteria da console, senza
sql/176; alla fine tutte le tabelle con le righe di prima). Il database di prova
locale è tornato SENZA sql/176 (allineato alla produzione; sql/175 rimesso
come in produzione): per la prova rieseguire il file. Dal 01/12 (F20.9) il locale ha di nuovo
sql/176 e il suo -REGISTRO, come la produzione.
ROLLBACK: 176-...-ROLLBACK.sql (editor; i lavori extra mandati in variante
restano lavori extra, i punti di posa riaperti restano «da fare»).

Dopo sql/175 (F20.7 giornale di cantiere semplice, decisione D15 e scelte di
Erika del 01/12; ESEGUITO il 01/12/2026 dopo il backup pre175 e "CONFERMATO DA
TOLI: sql/175": il server MCP l'ha rifiutato (parola delete), Erika l'ha
lanciato dall'editor; controllo in regola (6, 2, 1, 9, true, true, 0, true, false); niente -REGISTRO (nessuna tabella nuova);
provato in locale con 175-...-PROVA.sql come supabase_admin: 56 ok due volte di
fila, rollback e riesecuzione provati, matrice TUTTO OK con e senza; richiede 07,
35, 37, 71, 171):
COLONNE NUOVE commesse_squadra_persone.caposquadra (al massimo una per giorno,
indice unico parziale; solo su un dipendente), commesse_giornale.stato
(confermato | da_confermare, default confermato: i giornali esistenti restano
confermati), confermato_da/_nome/_il, commesse_giornale_ore.da_confermare.
Policy commesse_giornale_ore_lettura cambiata con alter policy: stessi ruoli
(titolare, capo tecnico) + "da_confermare is not true", così le ore da
confermare non entrano in Ore cantiere (js/49), nei confronti di js/35 e nel
Cosa tocca a me del titolare senza toccare quelle letture. Trigger NUOVO
trg_giornale_stato (giornale_stato_conferma, interna): scritto dal tecnico =
da_confermare; scritto da capo tecnico/titolare = confermato; aggiornare un
giornale da confermare (correzione con salva_giornale_cantiere di sql/37, o
conferma) = confermato con chi e quando. RPC imposta_caposquadra_giorno(giorno,
utente o null) (titolare; capo tecnico da ieri in poi su commessa non chiusa;
solo un tecnico della squadra di quel giorno), miei_giornali_caposquadra()
(tecnico: oggi e ieri dove è caposquadra, con squadra, lavorazioni senza ore
stimate e il suo giornale; le ore solo se ancora da confermare),
salva_giornale_caposquadra(giorno, lavori, note, ore jsonb) (solo il
caposquadra di quel giorno, solo oggi e ieri, solo persone della squadra del
giorno, non su commessa chiusa/annullata né su un giornale già confermato; ore
come sql/37 con il limite delle 24 h), giornali_da_confermare(commessa o null)
e conferma_giornale_cantiere(giornale) (titolare, capo tecnico), mie_ore_cantiere
RIDEFINITA (stessa firma: solo ore confermate), posizioni_cantiere_dati di
sql/171 RIDEFINITA (interna: «👷 Giorni uomo fatti» di js/122 conta solo le ore
confermate), giornale_caposquadra_attivo. NON cambia presenti_giornale_commessa
(presenti senza ore, per la segreteria). Sito
js/126 (avvolge caricaSquadraCantiere/htmlGiornoSquadra di js/33: spunta
«caposquadra» sui tecnici del giorno; caricaMieiCantieriDashboard: riquadro
«📓 Giornale di cantiere» del tecnico con finestra m-giornale-caposquadra,
giornale di ieri mancante in rosso, coda di invio di js/57 tipo
giornale_caposquadra; caricaGiornaleCantiere, htmlGiornoGiornale,
disegnaGiornaleCantiere, disegnaOreCantiere, caricaGiornoNelModulo di js/35:
«⏳ N giornali da confermare», ✅ Conferma, ✏️ Correggi nella finestra di
sempre, riepilogo «Porte: previste 12 h, effettive 15 h»; loadOreCantiere di
js/49; fonte giornale_da_confermare del Cosa tocca a me di capo tecnico e
titolare; miei_giornali_caposquadra in RPC_LETTURE_TELEFONO di js/57 e con
giornali_da_confermare in RPC_SOLA_LETTURA_DB di js/01). Guide info-ct-58,
info-tit-91, info-tec-34. Prova test/giornale-caposquadra.spec.js (capo
tecnico, caposquadra a 390 px in modalità aereo, tecnico non caposquadra e
rappresentante da console, senza sql/175). Il database di prova locale è
tornato SENZA sql/175 prima dell'esecuzione; dal 01/12 (F20.8) il locale ha
sql/175 come la produzione. Posizioni chiuse con quantità e ripartizione automatica delle ore NON
fatte (i fermi con causa sono già in js/100).
ROLLBACK: 175-...-ROLLBACK.sql (editor; i giornali ancora da confermare
restano come giornali normali; rimette posizioni_cantiere_dati di sql/171).

Dopo sql/174 (F20.6 checklist di posa e foto obbligatorie, scelte di Erika del
01/12: spuntano e fotografano la squadra del giorno della commessa (oggi o ieri,
dal telefono) e il capo tecnico (anche dall'ufficio, corregge); titolare e
segreteria vedono; «non fotografabile» con il solo motivo scritto, NESSUNA
approvazione; checklist incompleta = posizione non posata e avviso al capo
tecnico, NESSUN altro blocco; ESEGUITO il 01/12/2026 dopo il backup pre174
e "CONFERMATO DA TOLI: sql/174": file e -REGISTRO-CANCELLAZIONI dal server
MCP, controllo in regola (1, 1, 15, 1, 2, 1, 1, punti porte 4, true, false); provato in locale con 174-...-PROVA.sql come
supabase_admin: 60 ok, rollback e riesecuzione provati; richiede 29, 35, 65, 67,
71, 75, 76, 171, 173): tabella NUOVA posizioni_posa (commessa, posizione →
progetti_tecnici_posizioni, punto → lavorazioni_checklist, esito fatto |
non_fotografabile | da_fare, documento_id → commesse_documenti, foto_path nel
bucket commesse-documenti <commessa>/cantiere/posa_<P-xx>_..., motivo (almeno 5
caratteri se non fotografabile), nota, segnato_da/_nome/_ruolo/_il; una riga per
commessa, posizione e punto); lettura titolare, segreteria, capo tecnico;
scrittura solo RPC; registro delle azioni (le cancellazioni con il -REGISTRO).
PUNTI DI PARTENZA nel catalogo (lavorazioni_checklist era vuota): solo per la
lavorazione porte_rei (famiglia porte, documento corretta_posa; non
manutenzione_porte_rei del Service), inseriti solo se non ce n'erano: «Foto
della targhetta / etichetta CE della porta» e «Foto della porta posata, chiusa»
(foto obbligatoria), «Sigillatura del telaio fatta», «Chiudiporta e maniglione
provati». Le altre lavorazioni le scrive chi gestisce il catalogo (js/55).
POSATA (calcolata nel database, punto_posa_completo): la lavorazione della
scheda ha punti attivi e sono tutti fatti (con la foto se il punto la vuole) o
non fotografabili con il motivo. RPC: checklist_posa_commessa(commessa)
(titolare, segreteria, capo tecnico), checklist_posa_giorno(giorno) (ufficio o
chi è nella squadra di quel giorno), posa_riepilogo_commessa(commessa) (+
commerciale, per la barra dei documenti finali: per famiglia con_checklist,
posate, da_completare), segna_punto_posa(commessa, posizione, punto, esito,
motivo, nota) e registra_foto_posa(commessa, posizione, punto, percorso, nome)
(capo tecnico su commessa non chiusa/annullata o tecnico nella squadra di oggi
o ieri; la foto diventa un documento della cartella cantiere e il punto è
fatto), checklist_posa_attiva. Interne senza permessi: posa_dati,
puo_segnare_posa, posa_punto_valido, posa_stato_posizione,
avvisa_posa_incompleta. AVVISO posa_incompleta al ruolo capo tecnico (rif
commesse, uno per commessa, testo aggiornato, si chiude da solo quando tutto è
posato): posizioni iniziate in un giorno passato e non posate, o commessa in
fine_lavori/chiusa con posizioni non posate; si controlla con il trigger NUOVO
trg_commesse_posa_incompleta (passaggio a fine_lavori o chiusa, non ferma mai il
cambio di stato) e a ogni lettura della checklist (nessun job a orario). File:
foto_posa_caricabile, foto_posa_visibile e 2 regole NUOVE su storage.objects
(posa_foto_caricamento: il tecnico della squadra di oggi/ieri carica solo
<commessa>/cantiere/posa_...; posa_foto_lettura: la squadra della commessa da ieri
in poi apre le foto di posa registrate). Matrice: 10 righe. Sito js/125 (avvolge
caricaPosizioniCantiere e apriPosizioniGiornoCantiere di js/122: «📋 Checklist di
posa» sotto ogni posizione con ✔️ Fatto, 📷 Foto (rimpicciolita con
ridimensionaFotoGiornale di js/35), 🚫 Non fotografabile, ↩️ Da fare, «Posate N
su M» in testa; avvolge caricaDocumentiFinaliCommessa e vociDocumentoFinale di
js/89: voce «Checklist di posa delle posizioni» con le P-xx da completare;
tipo di avviso posa_incompleta in TIPI_AVVISO). Il documento finale (PDF della
dichiarazione, js/37) NON riporta ancora i «non fotografabile». Guide
info-ct-57, info-tec-33. Prova test/checklist-posa.spec.js (tecnico a 390 px,
capo tecnico, rappresentante da console, senza sql/174).
ROLLBACK: 174-...-ROLLBACK.sql (editor).

Dopo sql/173 (F20.5 ispezioni, sospensione del CSE e faldone di cantiere,
scelte di Erika del 27/11: ispezioni registrate dall'ufficio (titolare, capo
tecnico, segreteria) con avviso sulle scadenze; sospensione del CSE SOLO AVVISO
(la squadra si organizza lo stesso); faldone sul telefono SOLO col bottone; ESEGUITO il 01/12
(backup 2026-11-30-171524-pre173-300-301, -REGISTRO-CANCELLAZIONI dall'editor,
controllo in regola: 2, 2, 3, 13, 2, 2, 2, false). Era: backup, "CONFERMATO DA TOLI: sql/173", file (senza parole di
cancellazione), -REGISTRO-CANCELLAZIONI dall'editor, controllo in fondo;
provato in locale con 173-...-PROVA.sql come supabase_admin: 35 ok, rollback
provato; richiede 35, 65, 67, 71, 151, 164-166, 169): tabelle NUOVE
ispezioni_cantiere (commessa, ente asl | ispettorato | cse | vigili_fuoco |
committente | altro, ente_nome, ispezione_il, esito regolare | prescrizioni |
sospensione, nota, verbale_documento_id → commesse_documenti, registrata_*,
annullata_il/da_nome/nota; niente cancellazioni dal sito) e
ispezioni_prescrizioni (ispezione, testo, scadenza, fatta_il/da/da_nome, nota);
lettura titolare, segreteria, capo tecnico; registro delle azioni (le
cancellazioni con il -REGISTRO). Colonne NUOVE su commesse_sospensioni: cse,
verbale_documento_id, ripresa_verbale_documento_id; trigger
trg_sospensione_cse_ripresa (alla ripresa chiude gli avvisi sospensione_cse).
RPC registra_ispezione_cantiere(commessa, ente, ente_nome, data, esito, nota,
verbale, prescrizioni jsonb [{testo, scadenza}]) titolare/segreteria/capo
tecnico: avviso ispezione_cantiere a titolare, segreteria, capo tecnico
(urgente se l'esito non è regolare) e un avviso prescrizione_ispezione al capo
tecnico per prescrizione con la scadenza (ore 18); allega_verbale_ispezione;
segna_prescrizione_ispezione(id, fatta, nota) (fatta chiude l'avviso, riaperta
lo ricrea); annulla_ispezione_cantiere (solo titolare, chiude gli avvisi);
sospendi_commessa_cse(commessa, motivo, ripresa, verbale) titolare/capo
tecnico = sospendi_commessa di sql/151 + cse e avviso URGENTE sospensione_cse
a titolare, capo tecnico e alle persone delle squadre da oggi;
allega_verbale_sospensione(sospensione, ripresa, documento);
faldone_cantiere_giorno(giorno) (ufficio, o il tecnico della squadra di quel
giorno da ieri in poi): POS (ultima revisione non in bozza), attestati in
vigore di persone e subappaltatori della squadra (i riservati senza file),
DUVRI della sede della commessa, ispezioni con verbale e prescrizioni aperte,
sospensione aperta; mie_sospensioni_cantiere() (sospensioni aperte delle
commesse dove sono in squadra da ieri, con il codice); ispezioni_cantiere_attive.
Interne senza permessi: documento_della_commessa, in_squadra_commessa,
sospensione_cse_ripresa. File: file_faldone_cantiere_visibile(bucket, percorso)
e 2 regole NUOVE su storage.objects (faldone_cantiere_lettura_commesse su
commesse-documenti: POS, verbali di ispezioni e sospensioni;
faldone_cantiere_lettura_duvri su documenti-clienti: DUVRI della sede) per chi
è nella squadra della commessa da ieri in poi. Matrice: 20 righe. Sito js/124
(+ js/33 bottone «🗂️ Faldone di cantiere» e avviso sul giorno del tecnico, js/57
RPC_LETTURE_TELEFONO con faldone_cantiere_giorno e mie_sospensioni_cantiere).
ROLLBACK: 173-...-ROLLBACK.sql (editor).

Dopo sql/172 (F20.4 squadra del giorno e assenze, scelte di Erika del 27/11:
corsi di legge e idoneità nella squadra restano SOLO AVVISO; colleghi liberi
per chi è assente (solo sito); rinvio del giorno con la causa e avviso ad
Acquisti sui noli; mezzo con conducente; ESEGUITO il 27/11, backup pre172
(2026-11-27-122618), controllo in regola, niente REGISTRO; provato in locale con
172-...-PROVA.sql: 18 ok, rollback provato): colonne NUOVE su
commesse_squadra_giorni rinviato_da, rinvio_causa (assenza | meteo | cliente |
materiale | altro), rinvio_nota, rinviato_da_nome, rinviato_il; colonna NUOVA
commesse_squadra_mezzi.conducente_id (azzerata dal trigger
trg_squadra_azzera_conducente se la persona esce dalla squadra del giorno).
RPC (titolare, capo tecnico; giorni passati solo il titolare)
rinvia_giorno_squadra (non su un giorno già organizzato; avviso
'nolo_da_prorogare' ad Acquisti per i noli non restituiti che scadono prima
della nuova data), imposta_conducente_mezzo (persona della squadra di quel
giorno), squadra_assenze_attivo. Sito: js/123 (avvolge htmlGiornoSquadra e
caricaSquadraCantiere di js/33: colleghi liberi con «↔ Metti …», «↪️ Rinvia»,
«Rinviato dal …», conducente con l'avviso del patentino dal nome del mezzo).
Guide info-ct-55, info-tit-89, info-com-51. Prova squadra-assenze.
Dopo sql/171 (F20.1 scheda cantiere con le posizioni, scelte di Erika del
27/11: le vedono ufficio e squadra del giorno senza prezzi; misure, verso,
classe e campi del rilievo, foto, prodotto ordinato e arrivo; giorni uomo
previsti e fatti; bollino cambiata dopo il preventivo; il prodotto si collega
alla posizione con un campo FACOLTATIVO sulla riga d'ordine; ESEGUITO il
27/11, backup pre171 (2026-11-27-090242), controllo in regola, niente REGISTRO;
provato in locale con 171-...-PROVA.sql come supabase_admin: 23 ok, rollback
provato): colonna NUOVA ordini_fornitori_voci.posizione_codice (P-xx) con
imposta_posizione_voci_ordine (titolare, commerciale; solo posizioni del
rilievo della commessa, non tolte); posizioni_cantiere_dati (interna),
posizioni_cantiere_commessa (titolare, segreteria, capo tecnico),
posizioni_cantiere_giorno (chi è nella squadra del giorno), regola NUOVA dei
file progetti_tecnici_lettura_cantiere con file_progetto_cantiere_visibile
(segreteria e capo tecnico aprono i file del progetto della commessa, oggi
non potevano; la squadra della commessa da ieri in poi),
posizioni_cantiere_attivo. Sito: js/122 (riquadro «📍 Posizioni» in js/32,
«📍 Posizioni da posare» nel giorno del tecnico in js/33, colonna «Pos.» e
«📍 Posizioni P-xx» negli ordini di js/27). Guide info-tit-88, info-seg-52,
info-ct-54, info-tec-31, info-com-50. Prova posizioni-cantiere.
Dopo sql/169 (F19.12, solo la parte del Service, scelte di Erika del 26/11:
corsi della squadra d'urgenza e POS d'urgenza aspettano la corsia urgenza
F18.11; DUVRI o informativa rischi per sede, scadenza facoltativa, SOLO
AVVISO, il tecnico apre solo quello della sede dei suoi interventi, caricano
segreteria, titolare e capo tecnico; ESEGUITO il 26/11 DALL'EDITOR (il server
MCP ha rifiutato due volte) con -REGISTRO-CANCELLAZIONI, backup pre169
(2026-11-26-174349), controllo in regola; provato in
locale con 169-...-PROVA.sql: 23 ok, rollback provato): tabella NUOVA
duvri_sedi (cliente, sede, tipo duvri | informativa_rischi, file nel bucket
documenti-clienti <cliente>/duvri/..., data, scadenza, nota, chi e quando; vale
il più recente della sede); lettura titolare, segreteria, capo tecnico,
commerciale, contabile, ingegnere. RPC registra_duvri_sede (titolare,
segreteria, capo tecnico), togli_duvri_sede (titolare, segreteria),
duvri_sede_corrente(cliente, sede) (senza sede l'unica o la principale; il
tecnico solo con un suo intervento in quella sede), duvri_sedi_attivo. Matrice:
10 righe. Sito: js/121 (riga «🛡️ DUVRI» sotto ogni sede nella scheda del
cliente, js/09; riquadro sopra i presidi nell'ordine di lavoro e
nell'intervento del tecnico avvolgendo calcolaPresidiSede di js/12). Guide
info-tit-87, info-seg-51, info-ct-53, info-tec-30. Prova duvri-sedi.
Dopo sql/168 («Entra come» del titolare anche sui file, richiesta di Erika del
26/11: il titolare con «Entra come» fa tutto quello che fa la persona; il
programmatore resta com'è; ESEGUITO il 26/11 con il backup pre167 (produzione
cambiata dopo solo da sql/167), controllo in regola: originali 8, cambiate 8,
restano 5 regole con auth.uid() per owner_id e cartelle; provato in locale con 168-...-PROVA.sql come supabase_admin
su uno storage.objects finto con le 8 regole copiate dalla produzione: prima
rifiuta, dopo passa, gli altri restano esclusi, rollback identico): 8 regole di
storage.objects (certificati_storage_delete/select,
documenti_team_subappalti_lettura, preventivi_documenti_accettazione_caricamento
/lettura, preventivi_documenti_cliente_rappresentante,
preventivi_documenti_eliminazione/lettura) confrontavano commerciale,
rappresentante o dipendente con auth.uid(): ora utente_effettivo() e, per i
rappresentanti, rappresentante_gestito() (anche il capo di sql/161). Restano
owner_id e le cartelle <uid> di progetti-tecnici. Originali in
sql168_originali. Sito (stesso giorno, senza SQL): file caricati a nome della
persona impersonata in verifica tecnica, posizioni, fonti, foto e video (js/17,
js/56, js/66), certificati e invio all'ingegnere (js/18d), PDF dei fornitori
(js/18b); avvisi della persona anche con «Entra come» (js/58, con sql/71).
Dopo sql/167 (F19.16 date di inizio e faldone, scelte di Erika del 26/11: POS
resta solo avviso; corsi richiesti dalla commessa = avviso nel faldone (solo
sito, js/119); chi è in squadra ma non nel faldone = avviso; D9 di Toli
applicata; ESEGUITO il 26/11, backup pre167 (2026-11-26-153651), controllo in
regola, niente -REGISTRO-CANCELLAZIONI; provato in locale con
167-...-PROVA.sql: 17 ok, rollback provato con impronte uguali): RISCRITTE
stato_faldone_commessa (campo "legge" sui documenti mancanti o scaduti dei
dipendenti per i corsi di legge del catalogo di sql/152 più formazione
lavoratori e idoneità sanitaria; problema nuovo idoneita_non_idoneo che blocca
con visita "non idoneo" di sql/153; avviso squadra_fuori_faldone; campo
non_forzabili), consegna_faldone_commessa (con non_forzabili > 0 rifiuta anche
la forzatura del titolare o della delega), testo_problema_faldone (testi
nuovi). Originali in sql167_originali (nessun permesso) per il rollback; il
file si ferma se le impronte md5 delle funzioni non sono quelle del 26/11.
stato_faldone_commessa non più chiamabile da anon. faldone_d9_attivo().
Sito: js/31 (testi, «di legge: non si consegna nemmeno forzando», la consegna
non si apre, badge «non idoneo», #fald-corsi-avviso), js/119 (avviso 🎓 corsi
richiesti alla data di inizio). Prova faldone-d9.
Dopo sql/166 (F19.15 revisione del POS, scelte di Erika del 26/11: SOLO
AVVISI; «⚠️ POS da aggiornare» con l'elenco delle differenze e rigenerazione a
mano; persona in squadra non nel POS = squadra salvata come oggi con l'avviso;
contano persone e subappaltatori del faldone, persone in squadra, mezzi e
lavorazioni; avviso nel riquadro del POS e in «Cosa tocca a me» di segreteria e
titolare; ESEGUITO il 26/11, backup pre166 (2026-11-26-144831), controllo in
regola, niente -REGISTRO-CANCELLAZIONI; provato in locale con
166-...-PROVA.sql: 18 ok, rollback provato): colonna NUOVA
pos_commessa.contenuto (persone e subappaltatori del faldone, subappaltatori
con ordine non annullato, mezzi dei giorni di squadra, lavorazioni delle schede
di rilievo quando è nata la revisione), scritta dal trigger
trg_pos_commessa_contenuto (before insert). Funzioni interne senza permessi
pos_contenuto_commessa, pos_differenze_commessa; RPC pos_da_aggiornare
(titolare, segreteria, capo tecnico: differenze rispetto all'ultima revisione,
solo se una è stata inviata), pos_da_aggiornare_elenco (titolare, segreteria),
pos_revisione_attiva. Le revisioni nate prima di sql/166 non si confrontano.
Sito: js/118 (avviso in #cmd-pos-aggiorna di js/116, «Prossimo passo» di
js/107 tramite statoPosPerPassiCommessa, avviso dopo salvaSquadra di js/33,
fonte «pos-da-aggiornare» di «Cosa tocca a me»). Prova pos-revisione.
Dopo sql/165 (F19.14 invio del POS, scelte di Erika del 25/11: Pronta solo con
avviso; invio a mano con l'esito del coordinatore; portale più avanti; POS dei
subappaltatori controllato per commessa; ESEGUITO il 26/11 con
-REGISTRO-CANCELLAZIONI, backup pre165 (2026-11-25-171446), controllo in regola;
provato in locale con 165-...-PROVA.sql: 20 ok, rollback provato): colonne
NUOVE su pos_commessa invio_destinatario (cliente | cse), invio_mezzo (pec |
email | a_mano), inviato_il, invio_nota, inviato_da/_nome, esito (accettato |
respinto, solo se inviato al CSE, respinto con motivo), esito_nota,
esito_da_nome, esito_il. Tabella NUOVA commesse_pos_subappaltatori (commessa,
subappaltatore del faldone, chi, quando, nota). RPC (segreteria, titolare)
segna_pos_inviato (solo revisione firmata in documenti_firme),
registra_esito_pos, segna_pos_subappaltatore_controllato, pos_invio_attivo.
Sito: js/116 (avviso nel riquadro del POS e nel «Prossimo passo» di js/107,
invio ed esito sotto le revisioni, «✓ POS controllato» nel faldone di js/31).
Dopo sql/164 (F19.13 approvazione tracciata e firma digitale, scelte di Erika
del 25/11: POS e dichiarazione di posa; approva solo il titolare; il firmato lo
caricano segreteria e titolare; POS in bozza approvabile solo con il motivo;
ESEGUITO il 25/11 con -REGISTRO-CANCELLAZIONI, backup pre164, controllo in
regola; provato in locale con 164-...-PROVA.sql come
supabase_admin: 25 ok, rollback provato): tabella NUOVA documenti_firme (una
riga per commesse_documenti approvato: tipo pos | dichiarazione_posa,
impronta_sha256 e dimensione dell'approvato, chi e quando, nota; poi
firmato_documento_id nella stessa cartella, formato pades | cades, impronta
del firmato, chi e quando; stato approvato → firmato). RPC approva_documento
(POS: deve essere una revisione di pos_commessa con la stessa impronta) e
registra_firmato (l'impronta dell'originale ritrovato dentro il firmato,
calcolata dal sito: PAdES = i primi "dimensione" byte, CAdES = il PDF dentro
il .p7m, deve essere quella approvata). NB: il .p7m con il contenuto spezzato
in pezzi (BER) non si riconosce: va provato con i file veri firmati. Sito:
js/117 (POS di js/116 e dichiarazioni di js/37, file firmati con il nome
FIRMATO_…).
Dopo sql/162 (F19.11 POS di commessa, scelte di Erika del 24/11: si genera
sempre, con BOZZA NON VALIDATA e l'elenco delle mancanze; figure della
sicurezza in Impostazioni; segreteria, capo tecnico, titolare; ESEGUITO il
24/11 con -REGISTRO-CANCELLAZIONI, backup pre162, controllo in regola; provato in locale con 162-...-PROVA.sql come
supabase_admin: 14 ok, rollback provato): colonne NUOVE impostazioni.
sicurezza_datore_lavoro, sicurezza_rspp_nome/_telefono,
sicurezza_medico_nome/_telefono, sicurezza_rls_nome (le scrive il titolare,
policy impo_update). Tabella NUOVA pos_commessa (commessa, revisione da 0,
documento_id → commesse_documenti della cartella faldone, nome_file,
impronta_sha256, bozza = ci sono mancanze, mancanze jsonb, chi e quando).
Lettura titolare, segreteria, capo tecnico; scrittura solo
registra_pos_commessa (stessi ruoli). pos_commessa_attivo. Stati di firma,
invio e accettazione: F19.13-F19.14. Sito: js/116.
Dopo sql/161 (capo dei rappresentanti, richiesta di Erika del 24/11; ESEGUITO
il 24/11, backup 2026-11-24-…-pre161, controllo in regola: 13 funzioni, 18
policy, 31 definizioni salvate; provato in
locale con 161-...-PROVA.sql: 17 ok, rollback provato con le impronte md5 di
funzioni e policy uguali a prima): colonne NUOVE utenti.capo_rappresentanti
(true solo per Giulio Pistolesi 4950b283-…) e utenti.seguito_dal_capo (true di
partenza, anche per i rappresentanti nuovi; il titolare la toglie con
imposta_seguito_dal_capo quando sono autonomi). rappresentante_gestito(p) =
l'utente di adesso, o il capo attivo per un rappresentante seguito.
Sostituito "rappresentante_id = utente di adesso" con rappresentante_gestito
in 13 funzioni (cliente_visibile, elenco_clienti_base,
preventivo_del_mio_cliente, accetta/rifiuta/applica_sconto, PDF del
preventivo, invii al rappresentante e al commerciale, preventivi_controllo_esito,
smistamento_progetto, smista_progetto) e 18 policy di clienti, preventivi,
progetti tecnici (schede, posizioni, allegati, storico). Le definizioni di
prima sono in sql161_originali (nessun permesso) per il rollback. NON
cambiano: appuntamenti, pipeline e lead, sopralluoghi, "letto dal
rappresentante", avvisi dei presidi, funzioni delle commesse. Con
cliente_visibile il capo LEGGE anche commesse e fatture dei clienti dei
seguiti. Sito: js/115 (dashboard solo sue con filtroMieCapo, liste "Tutti /
Solo i miei" con il nome del rappresentante, Impostazioni del titolare).
Nel locale dopo un sql nuovo: notify pgrst, 'reload schema'.
Dopo sql/160 (storico delle modifiche per chi vede il record, richiesta di
Erika del 24/11; ESEGUITO il 24/11, backup pre157-160, controllo in regola;
provato in locale con 160-...-PROVA.sql: 12 ok, rollback provato):
la policy di registro_azioni NON cambia (solo titolare). RPC
storico_modifiche_record(p_tabella 'progetti_tecnici' | 'preventivi',
p_record_id) SECURITY INVOKER: controlla con le RLS di chi chiede che il record
sia visibile, poi chiama registro_modifiche_record (definer, risponde solo con
toli.storico_record impostato dalla prima). Ai ruoli diversi dal titolare:
niente campi costo/margine/ricarico/provvigione e niente righe intere (prima e
dopo senza campo). Sito: js/63 (🕘 Storico delle schede).
Dopo sql/157 (F19.6 schede rischi per lavorazione, scelte di Erika del 24/11:
foglio Excel, bozza di partenza da validare, validazione dell'RSPP con nome e
data, SDS più avanti; ESEGUITO il 24/11 con -REGISTRO-CANCELLAZIONI, backup
2026-11-24-111220-pre157-160, controllo in regola, bozze con la stessa impronta
md5 del locale; provato in locale con
157-...-PROVA.sql: 23 ok, rollback provato): tabella NUOVA
sicurezza_lavorazioni (lavorazione_codice → lavorazioni.codice, versione,
contenuto jsonb {fasi[], rischi[{rischio, misure}], dpi[], attrezzature[],
sostanze[], note}, origine bozza_iniziale | foglio, stato bozza | validata con
rspp_nome, validata_il, chi). Lettura titolare, capo tecnico, segreteria,
informatico; scrittura solo RPC del titolare: importa_schede_rischi(jsonb)
(versione nuova solo se il testo cambia), valida_scheda_rischi (solo l'ultima
versione), schede_rischi_attive; pulisci_scheda_rischi interna. Bozza di
partenza (v1) per 9 lavorazioni di cantiere: testi GENERICI, da validare.
Sito: js/114 (Impostazioni e Team e subappalti).
Dopo sql/154 (F19.3 corsi richiesti, scelte di Erika del 23/11: scelta per
corso, niente noli, niente mansione, faldone con suggerimento; ESEGUITO il
23/11 (backup 2026-11-23-170234, cartella chiamata pre150), controllo in regola; provato in locale
con 154-...-PROVA.sql: 9 ok, rollback provato): colonna NUOVA
corsi_catalogo.serve_a 'ogni_persona' | 'almeno_uno' (di partenza almeno_uno:
preposto, primo_soccorso, formazione_antincendio), la scrive il titolare con i
permessi di oggi (in produzione grant di tabella insert/update, verificato il
23/11). Il calcolo dei corsi richiesti resta nel sito (js/95); nel faldone
(js/31) suggerimento con "+ Aggiungi quelli suggeriti". Sito: js/91, 95, 31.
Dopo sql/150 (F18.24 azioni inverse del titolare: annullo dell'accredito
dell'anticipo, scelte di Erika del 23/11; ESEGUITO il 23/11, backup pre150,
controllo in regola; provato in locale con
150-...-PROVA.sql (supabase_admin): 21 ok, rollback provato con la stessa
impronta md5 di preventivi_controllo_esito, uguale a quella di produzione del
23/11): RPC anteprima_annulla_accredito(preventivo) -> jsonb e
annulla_accredito_anticipo(preventivo, motivo), solo titolare: commessa
'annullata' con il motivo (rifiuto se 'chiusa'), preventivo in_attesa_anticipo
senza accredito (fattura d'anticipo e allegato restano), pagamenti della
fattura d'anticipo annullati, avvisi 'accredito_annullato' al rappresentante e
alla segreteria; al nuovo accredito la stessa commessa si riattiva (trigger di
sql/26). preventivi_controllo_esito: UNA riga in testa che lascia passare
solo con toli.annulla_accredito = 'on' (impostato solo dalla RPC, come
toli.fatture_rpc). search_path della RPC 'public, pg_temp' perché
preventivi_blocca_3k_rappresentante (sql/258) chiama get_user_role() senza
schema. Revoca dello sblocco del margine: non fatta (F16.1 ferma). Sito: js/113.
Dopo sql/149 (F18.23 ordini ai subappaltatori, scelte di Erika del 20/11:
ordine + SAL a percentuale scritta, ritenuta 5%; ESEGUITO il 23/11 con
-REGISTRO-CANCELLAZIONI, backup pre149, controllo in regola; provato in locale con 149-...-PROVA.sql: 35 ok, rollback provato):
tabelle NUOVE ordini_subappalto (commessa, subappaltatore con i dati copiati,
codice <commessa>/S<n>, righe jsonb [{lavorazione_id, descrizione, importo}],
importo_totale, ritenuta_perc 0-30, materiali_toli, note, stato emesso |
chiuso | annullato) e ordini_subappalto_sal (numero, percentuale cumulativa,
importo_lordo = totale x % − SAL precedenti, ritenuta, netto, data_sal).
Lettura: titolare, commerciale, segreteria (con la commessa); capo tecnico
solo con ordini_subappalto_cantiere(commessa), senza importi. RPC
elenco_subappaltatori_ordine (Acquisti non legge subappaltatori),
crea_ordine_subappalto, registra_sal_subappalto (al 100% chiude),
annulla_ordine_subappalto (solo senza SAL), ordini_subappalto_attivi. Il
contabile NON è tra i ruoli (non usato). Svincolo della ritenuta a fine
lavori: non ancora (solo il totale trattenuto nel riquadro). Sito: js/111.
Dopo sql/145 (F18.18 arrivo merce e documenti, scelte di Erika del 20/11;
ESEGUITO il 23/11 con -REGISTRO-CANCELLAZIONI, backup pre145, controllo in
regola; provato in locale con 145-...-PROVA.sql: 16
ok, rollback provato): colonne NUOVE su ordini_fornitori_voci lotto,
dop_documento_id (→ commesse_documenti certificati), omologazione_diversa +
nota_omologazione, omologazione_vista_da/_nome/_il, documenti_da/_nome/_il;
registro delle azioni sulle righe degli ordini. RPC
registra_documenti_voce_ordine (titolare, capo tecnico, commerciale,
segreteria; solo ordini arrivati; ripetibile), vista_omologazione_voce
(titolare, commerciale, ingegnere), documenti_arrivo_attivi. NB: nel database
locale ordini_fornitori_voci ha tutti i grant (in produzione solo SELECT).
Sito: js/110 (riquadro Ordini ai fornitori, Cosa tocca a me).
Dopo sql/146 (F18.20 materiale fornito dal cliente, scelte di Erika del 20/11;
ESEGUITO il 20/11 (backup 2026-11-20-143226-pre146, controllo in regola:
tabella, policy 1, funzioni 6, registro 1, cancellazioni 1, anon false;
funzioni e vincoli identici al locale) con "CONFERMATO DA TOLI: sql/146",
file dal connettore, -REGISTRO-CANCELLAZIONI dall'editor; provato in locale con 146-...-PROVA.sql: 26
ok; matrice: 10 righe, nessuno scarto): tabella NUOVA
commesse_materiale_cliente (descrizione 3-500, quantita > 0, unita_misura,
arrivo_previsto, stato atteso | arrivato | non_conforme | tolto, data_arrivo,
nota_controllo, dop_documento_id → commesse_documenti cartella certificati,
motivo_tolto, segnato_/controllato_ da/_nome/_il). Lettura = chi legge la
commessa. RPC segna_materiale_cliente, cambia_arrivo_materiale_cliente,
togli_materiale_cliente (titolare, capo tecnico, rappresentante del cliente;
commessa aperta; solo "atteso"), registra_arrivo_materiale_cliente (titolare,
capo tecnico; conforme = DoP obbligatoria, non conforme = nota; non nel
futuro), controlla_materiale_cliente, materiale_cliente_attivo. Registro
delle azioni. Sito: js/109 (vedi docs/commessa.md).
Dopo sql/133 (F18.5 vendita semplice, D8 di Toli; scelte di Erika del 19/11:
fattura di segreteria e titolare, sopra 1.000 € e righe fuori catalogo solo
avviso; ESEGUITO il 20/11 (backup 2026-11-20-100516-pre132, controllo in
regola: funzioni 2, attiva true, emette_vendita true, anon false) con
"CONFERMATO DA TOLI: sql/133", file dal connettore, poi
133-vendita-semplice-VINCOLO.sql dall'EDITOR (drop/add del vincolo
fatture_origine_check con 'vendita'); provato in locale
con 133-...-PROVA.sql: PROVA sql/133 OK, rollback e riesecuzione provati):
nessuna tabella. RPC NUOVE crea_bozza_vendita_da_ddt(p_ddt_id, p_iva_perc)
(DDT senza scheda di lavoro, non eliminato, non già in fattura; bozza con
origine 'vendita', righe origine 'ddt' e fonte 'ddt' copiate dal DDT; usa
toli.fatture_rpc per il trigger trg_fatture_blocco_emesse; restituisce
{id, avvisi[]}) e vendite_semplici_attive() (true se il vincolo ammette
'vendita'); emetti_fattura riscritta uguale a sql/46 con origine in
('scheda','vendita'). Rollback: si ferma se ci sono fatture di vendita.
Dopo sql/132 (F18.3, versione scelta da Erika il 19/11: richiami del
preventivo e accettazione con condizioni diverse; ESEGUITO il 20/11 (backup
2026-11-20-100516-pre132, controllo in regola: tabelle 2, policy 2, funzioni
6, registro 2, cancellazioni 2) con "CONFERMATO DA TOLI: sql/132", file dal
connettore, -REGISTRO-CANCELLAZIONI dall'editor; provato sul database locale con
132-...-PROVA.sql: PROVA sql/132 OK; matrice: 20 righe, nessuno scarto):
tabelle NUOVE preventivi_richiami (preventivo_id, esito ci_pensa |
non_risponde | vuole_modifiche | richiamare (con richiamare_il) | altro,
nota, registrato_da/_nome/_il) e preventivi_condizioni_diverse (una riga
per preventivo: testo, segnalato_da/_nome/_il, visto_da/_nome/_il,
nota_titolare). Lettura titolare, segreteria, commerciale e rappresentante
dei preventivi dei suoi clienti (preventivo_del_mio_cliente); scrittura solo
con le RPC registra_richiamo_preventivo (preventivo inviato_a_rappresentante
non sostituito; rappresentante del cliente o titolare),
segna_condizioni_diverse_preventivo (in_attesa_anticipo o accettato; la
correzione azzera l'OK), vista_condizioni_diverse_preventivo (titolare),
richiami_preventivo_attivi. Registro delle azioni sulle due tabelle. Lo
stato del preventivo non cambia mai. Sito: js/105 (vedi docs/commessa.md).
Dopo sql/273 (il capo tecnico segna "il cliente non paga", richiesta di Erika
del 17/11: presidio scaduto in "Controlli scaduti: da ripianificare" fermo
perché il cliente non paga; ESEGUITO il 17/11 (backup pre273, dal server MCP, controllo OK):
backup, file (senza parole di cancellazione), controllo in fondo; richiede 270,
65, 71; nessuna tabella nuova, matrice invariata). DECISIONI DI ERIKA: segna
anche il capo tecnico; riga grigia a parte; solo avviso. SQL: rifà
imposta_stato_pagamenti_cliente (v_versione sql/273): capo_tecnico ammesso solo
per ritardo/bloccato (42501 su "regolare": il segno lo tolgono segreteria e
titolare), se lo segna il capo tecnico crea_avviso tipo stato_pagamenti_cliente
a segreteria e titolare (rif clienti); capo_tecnico_segna_pagamenti_attivo().
ROLLBACK dall'editor (rimette il corpo di sql/270, identico a produzione: md5
controllato il 17/11). Sito js/102-capo-tecnico-non-paga.js (dopo js/101):
controlliDaRipianificare avvolta (i clienti 🔴 escono da lista, Piano mensile e
conteggio di Cosa tocca a me, tenuti in ris.fermiNonPaga), dashboard del capo
tecnico con "⛔ Non paga" (data-non-paga) accanto ad "Apri cliente" e sezione
chiusa <details data-fermi-non-paga> "⛔ Fermi: il cliente non paga (N)" con
motivo, chi, quando; RUOLI_SEGNANO_PAGAMENTI + capo_tecnico (scheda cliente);
finestra m-stato-pagamenti senza "Regolare" per il capo tecnico (+ nota
spg-nota-ct); dopo il salvataggio la lista si ridisegna. Prove:
sql/273-...-PROVA.sql (OK; prima del file fallisce), rollback e riesecuzione,
test/capo-tecnico-non-paga.spec.js (capo tecnico 390 px, segreteria toglie il
segno, cliente torna): TUTTO OK; stato-pagamenti.spec.js e smoke con e senza
TUTTO OK.
Periodo dei controlli e interventi in ritardo (richiesta di Erika del 16/11,
js/86-periodo-presidi-interventi.js dopo js/85 + index.html m-interventi-ritardo
id mir-, NESSUN SQL, nessun dato cambia). Trovato in produzione: 798 presidi senza
impianti.data_prossimo_controllo (591 calcolabili, 215 già scaduti) e registri
fermi (data_ultimo_controllo 04/03/2025 con lo storico a febbraio 2026). Scheda
del presidio (apriSchedaPresidio legge prima l'ultima scheda dello storico:
schede_presidi anno/mese, schede_manichette data_intervento;
campiSchedaPresidio avvolta): riquadro "📆 Controlli" (periodicita_mesi e mesi
di ciclo_manutenzione, es. "ogni 6 mesi (semestrale) · febbraio e agosto"),
"Ultima verifica" dallo storico se più recente ("· dallo storico"; conta la DATA VERA dati.data_ultimo_controllo della scheda, la casella anno/mese solo se manca: le schede importate il 20/10 sono nel "mese 2" anche con la verifica di settembre, es. ALESSANDRO CERAMICHE 08/09/2026 → prossima febbraio 2027), "Prossima
verifica" se vuota calcolata a video (gruppo di due mesi e 6 mesi = mese del
gruppo del semestre dopo; altrimenti ultimo + periodicità; "— ⚠️ SCADUTO" rosso a
mese finito; "(calcolata)"), estintori senza revisione "non registrata". DECISIONE
DI ERIKA: solo a video, il registro NON si aggiorna (salvarlo = file SQL su 591
presidi). Interventi in ritardo (in_ritardo_il di marca_ritardi_pendenti =
data pianificata passata e non chiuso): "⏰ In ritardo da N giorni: era previsto
il GG/MM/AAAA (manutenzione del N° semestre AAAA)" in cima alla finestra
dell'intervento (openEditOdl avvolta, mo-ritardo), sotto la data nella pagina
Interventi (renderO avvolta) e nel riquadro "⏰ In ritardo" della dashboard del
capo tecnico, ora cliccabile (apriInterventiInRitardo: elenco con tecnico e
"Apri"). Cosa si controlla (richiesta di Erika del 16/11, stesso file): presidiPerInterventi(odls) conta i presidi di impianti del cliente nella sede dell'intervento (presidi senza sede valgono per tutte), "🚪 Porte REI: 2 · ..." sotto il tipo nella pagina Interventi (in sottofondo, con controllo del ridisegno), "Da controllare in questa sede" in cima alla finestra dell'intervento e nell'elenco degli interventi in ritardo. Anteprima dei presidi (pagina Presidi, vista cartelle, renderPC di js/09; richiesta di Erika del 16/11): porte REI, uscite, idranti, naspi, manichette e altri con i riquadri colorati della scheda grande (campiSchedaPresidio + riquadroEvidenzaPresidio di js/07, periodo di js/86) ma SOLO Controlli, Ultima verifica e Prossima verifica (richiesta di Erika: niente classe REI né altre scadenze nell'anteprima, restano nella scheda completa); estintori invariati; storico di tutti i presidi della lista letto in blocchi da 100 (leggiStoricoPeriodoMolti) e ridisegno; titoli dei gruppi "Gruppo gennaio/luglio" / "Gruppo febbraio/agosto" (prima "Gennaio – Giugno" / "Luglio – Dicembre", sbagliato per febbraio/agosto); etichette dei riquadri su una riga. Prova test/anteprima-presidi.spec.js. Bottone "🧯 Apri schede manutenzione ordinaria" di Esegui intervento: apriManutenzioneOrdinaria (js/55, prima mai scritta, D7) porta al passo 4 "Aggiorna presidi" con la manutenzione ordinaria programmata (prova test/apri-manutenzione.spec.js); la finestra m-manutenzione-ordinaria e salvaManutenzioneOrdinaria restano non usate. NON FATTI (Erika ha scelto solo il periodo): elenco di cosa è scaduto e
cosa fare nell'intervento, avviso dei doppioni (in produzione #31, #32, #33 dello
stesso cliente e giorno). Guide info-ct-33, info-tec-26. Prova
test/periodo-presidi.spec.js (capo tecnico a 390 px): TUTTO OK; smoke TUTTO OK.
Ordine sopra l'offerta del fornitore (F18.22, js/87-ordini-sopra-offerta.js dopo
js/86, NESSUN SQL; decisione di Erika del 16/11: SOLO AVVISO, soglia 5% fissa
SOGLIA_ORDINE_SOPRA_OFFERTA, nelle Regole servirebbe un file SQL): ordine nato da
un'offerta scelta (non gli ordini liberi) con totale delle voci oltre il 5% sopra
preventivi_fornitori.prezzo_offerto: avviso giallo mof-sopra-offerta nella finestra
m-ordine-fornitore (renderVociNuovoOrdine e aggiornaVoceNuovoOrdine avvolte), confirm
alla creazione (salvaNuovoOrdineFornitore avvolta: Annulla = nessun ordine), badge
"⚠️ +N% sull'offerta" sulla riga dell'ordine per chi vede i prezzi d'acquisto
(caricaOrdiniCommessa avvolta), Cosa tocca a me del titolare "Ordini ai fornitori
sopra l'offerta (oltre il 5%)" (ordinati e confermati). Guide info-com-41,
info-tit-57. Prova test/ordini-sopra-offerta.spec.js (Acquisti a 390 px, titolare):
TUTTO OK; smoke TUTTO OK.
Dopo sql/131 (F18.2 revisioni del preventivo PRIMA dell'esito, decisioni di
Erika del 16/11; ESEGUITO il 17/11 (backup 2026-11-17-pre-blocco, controllo in regola) con "CONFERMATO DA TOLI: sql/131": backup, file
(senza parole di cancellazione), controllo in fondo; richiede 07, 22, 67, 71;
nessuna tabella nuova, matrice invariata; le varianti dopo l'accettazione sono
F20.15). preventivi colonne NUOVE revisione (0-99), preventivo_padre_id,
sostituito_da, sostituito_il, sostituito_da_nome (scritte solo dalla RPC:
trigger trg_preventivi_revisione, segno toli.revisione_preventivo, 42501 per gli
utenti del sito). RPC nuova_revisione_preventivo(p_preventivo) (Acquisti AUTORE
e titolare, anche "come"; preventivo inviato_a_rappresentante o inviato, non già
sostituito): revisione R+1 in BOZZA con numero nuovo (sequenza), copia cliente,
progetto, venditore, Acquisti, tipo, origine, IVA, note, condizioni di pagamento,
anticipo, oggetto e nota (le colonne che esistono, insert costruito dalle chiavi)
e tutte le voci (colonne lette da information_schema), totale = somma delle voci;
NON sconto, PDF, certificati, computo; le OFFERTE DEI FORNITORI passano alla
revisione (preventivi_fornitori.preventivo_id: servono a offerte_ordinabili e agli
ordini dopo l'accettazione); R0 RESTA COM'È (scelta di Erika: nessuno stato
'superato') con sostituito_da. revisioni_preventivo_attive(). Sito
(js/88-revisioni-preventivo.js dopo js/87): azione "🔁 Nuova revisione" della
scheda comune (registraAzioneScheda di js/63: commerciale autore e titolare,
stati inviato_a_rappresentante e inviato), riquadro pvd-revisione ("Sostituito
dalla revisione R1 (n. ...)" con "Apri la revisione" / "Revisione R1 del
preventivo n. ..." con "Apri R0"), conferma prima dell'esito su un preventivo
sostituito (apriEsitoPreventivo avvolta, solo avviso), etichette "🔁 Sostituito da
R1 (n. ...)" e "R1" negli elenchi dei preventivi (id negli attributi). Guide
info-com-42, info-tit-58, info-rap-39. Prove: sql/131-...-PROVA.sql e
test/revisioni-preventivo.spec.js (Acquisti autore a 390 px, rappresentante):
TUTTO OK; smoke TUTTO OK con e senza; rollback e riesecuzione provati.
Documenti finali della commessa (F18.16, decisioni di Erika del 16/11: versione
calcolata, NESSUN SQL, solo avviso; js/89-documenti-finali.js dopo js/88).
Riquadro cmd-documenti-finali (index.html, sopra cmd-dichiarazione) da
in_corso a chiusa per titolare, segreteria, capo_tecnico e commerciale
(l'ingegnere non apre commessa-detail). Quali documenti: famiglie delle schede di
rilievo da scheda_cantiere_commessa (sql/34, la leggono i 4 ruoli; le tabelle
delle schede e preventivi_certificati no) incrociate con
lavorazioni.documento_finale (sql/75): solo corretta_posa e dico_37_08. Per
ognuno barra "N su 3" e voci con a chi tocca la mancanza: certificati (scheda
.certificati del preventivo o cartella certificati → Acquisti), foto (cartella
cantiere, immagini, anche giornale_ → capo tecnico), dichiarazione salvata in
chiusura (prefisso di js/37 → segreteria) o DiCo (file in chiusura con
/dico|37[\s._-]?08/i nel nome, il gestionale non la genera → segreteria). Si
ricalcola a ogni caricaDocumentiCommessa (avvolta; RPC letta una volta per
commessa, DOC_FINALI); caricaSchedaCommessa avvolta svuota il riquadro. Senza
sql/34 o cartella documenti: niente riquadro. Barra per posizione NON fatta (le
posizioni non esistono, F16.10 saltata). Guide info-com-43, info-ct-34,
info-seg-30, info-tit-59. Prova test/documenti-finali.spec.js (capo tecnico a
390 px, segreteria, Acquisti, rappresentante, commessa approvata): TUTTO OK.
F18.15 (note spese e straordinari) NON FATTA: decisione di Erika del 16/11
(superflua per ora).
Dopo sql/151 (F18.25 sospensione, ordini aperti e anticipo, decisioni di Erika
del 16/11; ESEGUITO il 17/11 (backup 2026-11-17-pre-blocco, controllo in regola) con "CONFERMATO DA TOLI: sql/151": backup, file (senza
parole di cancellazione), -REGISTRO-CANCELLAZIONI dall'editor, controllo in
fondo; richiede 07, 22, 26, 28, 67, 71). SOSPENSIONE = SEGNO sopra lo stato
(commesse.stato NON cambia, nessuno stato nuovo: le 25 funzioni che leggono lo
stato restano come sono): tabella commesse_sospensioni (motivo 3-500,
ripresa_prevista, sospesa_il/da/da_nome/da_ruolo, ripresa_il/da/da_nome/nota;
indice unico parziale: una aperta per commessa; lettura = chi legge la commessa).
RPC sospendi_commessa(p_commessa_id, p_motivo, p_ripresa_prevista) titolare e
capo_tecnico (scelta di Erika), non chiusa/annullata, ripresa da oggi;
riprendi_commessa(p_commessa_id, p_nota) titolare o il capo tecnico che ha
sospeso. Tabella commesse_anticipo_decisioni (una riga per commessa:
trattenuto/rimborsato, nota; lettura titolare, segreteria, contabile): RPC
decidi_anticipo_commessa titolare e segreteria, solo commessa annullata con
preventivi.anticipo_accredito_data (il rimborso con la nota di credito di
sql/46, 54). sospensione_commessa_attiva(). Matrice: 20 righe. Sito
(js/90-sospensione-commessa.js dopo js/89): azioni "⏸ Sospendi" / "▶️
Riprendi" della scheda comune (registraAzioneScheda di js/63; la sospensione si
legge PRIMA di caricaSchedaCommessa, avvolta), finestra m-sospendi-commessa (id
sco-), etichetta "⏸ Sospesa" in cmd-stato e negli elenchi (onclick
openCommessaDetail, MutationObserver), riquadro cmd-sospensione sotto
cmd-scheda-oggetto (motivo, chi, ripresa prevista; ordini ordinato/confermato
di commessa sospesa o annullata ad Acquisti e titolare, data-ordini-aperti;
anticipo della commessa annullata a titolare e segreteria con Trattenuto /
Rimborsato), conferma prima di cambiare lo stato di una commessa sospesa
(salvaStatoCommessa avvolta, solo avviso). Cosa tocca a me:
ordini-commesse-ferme (commerciale), commesse-sospese-ripresa (titolare,
capo_tecnico: ripresa prevista <= oggi), anticipo-commesse-annullate (titolare,
segreteria). Nessun annullamento automatico degli ordini. Guide info-com-44,
info-ct-35, info-seg-31, info-tit-60. Prove: sql/151-...-PROVA.sql (29 ok) e
test/sospensione-commessa.spec.js (capo tecnico a 390 px, Acquisti, titolare,
segreteria, console): TUTTO OK; smoke TUTTO OK con e senza; rollback e
riesecuzione provati.
Dopo sql/152 (F19.1 catalogo dei corsi, decisione di Erika del 16/11: tabella
gestita dal titolare; ESEGUITO il 17/11 (backup 2026-11-17-pre-blocco, controllo in regola) con "CONFERMATO DA TOLI: sql/152": backup,
file (senza parole di cancellazione), controllo in fondo; richiede 07, 32, 67,
71). Tabella corsi_catalogo (id, codice unico = documenti_team_subappalti.tipo,
nome, per impresa/persona/tutti, validita_mesi o validita_giorni, obbligo_legge,
ore_aggiornamento, ente, riservato, attivo, ordine, aggiornato_da/_nome/_il):
lettura chiunque abbia un ruolo, insert e update SOLO titolare (policy), nessuna
cancellazione (attivo = false); trigger trg_corsi_catalogo: codice fisso (42501),
riservato deciso dal database (solo idoneita_sanitaria), chi e quando; registro
delle azioni (sql/67, esclusi aggiornato_da*). 23 righe di partenza: i 15+2 tipi
di js/30 + dirigente, gru_autocarro, ponteggi_pimus, spazi_confinati, pes_pav,
lavori_caldo, fgas, abilitazione_produttore (validità e ore da verificare da
Toli). Matrice: 10 righe. Sito (js/91-catalogo-corsi.js dopo js/90):
caricaCatalogoCorsi riempie IN PLACE TIPI_DOCUMENTO_TEAM_SUBAPPALTI (id, per,
nome, mesi, giorni, riservato, attivo, obbligo_legge, ore, ente; js/30 e js/31
non cambiano), al login e in verificaTeamSubappaltiDisponibili (avvolta, cache 5
min); opzioniTipoDocumentoTS sostituita (stessa resa + senza i corsi spenti
tranne quello scelto, ⚖️ per legge). Impostazioni: riquadro si-corsi-card
(titolare; loadImp avvolta) → finestra m-catalogo-corsi (id ccr-): elenco,
"+ Nuovo corso" (codice dal nome), ✏️ modifica, registro delle modifiche
(registro_azioni tabella corsi_catalogo). Guida info-tit-61. Prove:
sql/152-...-PROVA.sql (15 ok) e test/catalogo-corsi.spec.js (titolare a 390 px,
segreteria, console): TUTTO OK.
Dopo sql/153 (F19.2 esito della visita di idoneità, decisione di Erika del
16/11: SOLO l'esito, niente anagrafica degli operai dei subappaltatori né import;
ESEGUITO il 17/11 (backup 2026-11-17-pre-blocco, controllo in regola) con "CONFERMATO DA TOLI: sql/153": backup, file (senza parole di
cancellazione), -REGISTRO-CANCELLAZIONI dall'editor, controllo in fondo;
richiede 07, 32, 67, 71). Tabella documenti_idoneita (documento_id unico →
documenti_team_subappalti on delete cascade, esito idoneo/con_limitazioni/
non_idoneo, limitazioni obbligatorie con "con limitazioni", aggiornato_da*):
tabella A PARTE perché il capo tecnico legge le righe dei documenti; lettura
titolare, segreteria e la persona (utente_id del documento). RPC
imposta_idoneita_documento (titolare, segreteria; solo tipo idoneita_sanitaria),
idoneita_persone() (titolare, segreteria, capo_tecnico: visite in vigore con SOLO
idoneo sì/no, con limitazioni = sì, e scadenza; D9), idoneita_esito_attivo().
Matrice: 10 righe. Sito (js/92-idoneita.js dopo js/91): htmlDocumentoTS avvolta
(segnaposto data-idoneita-doc nella riga della visita), caricaSchedaDocumenti
avvolta (riempie: titolare/segreteria esito + "🩺 Esito", capo tecnico "Idoneo:
sì/no"), finestra m-idoneita (id ido-), caricaMieiDocumentiTecnico avvolta
(data-mia-idoneita: la persona vede il suo esito). Guide info-tit-62,
info-seg-32, info-ct-36, info-tec-27. Prove: sql/153-...-PROVA.sql (18 ok) e
test/idoneita.spec.js (segreteria, capo tecnico a 390 px, tecnico a 390 px,
console): TUTTO OK; rollback e riesecuzione di 152 e 153 provati.
Dopo sql/155 (F19.4 piano formazione, decisione di Erika del 16/11: preavviso
separato + piano; SENZA l'incrocio con le commesse dei 90 giorni, che serve
F19.3, e senza report del venerdì; ESEGUITO il 17/11 (backup 2026-11-17-pre-blocco,
controllo in regola) con "CONFERMATO DA TOLI: sql/155": backup, file (senza parole di cancellazione), -REGISTRO-CANCELLAZIONI
dall'editor, controllo in fondo; richiede 07, 32, 67, 71). Preavviso dei corsi =
regola GIÀ esistente preavviso_corsi_visite_gg di sql/62 (60, Regole; nessuna
colonna nuova): statoDocumentoTeamSubappalti SOSTITUITA in js/93 (per = 'persona'
nel catalogo → regola dei corsi, impresa → giorni_preavviso_documenti; vale
anche senza sql/155). Tabella iscrizioni_corsi (documento_id unico →
documenti_team_subappalti on delete cascade, data_corso, ente, nota, stato
iscritto/annullato): lettura titolare, segreteria, capo_tecnico e la persona;
RPC iscrivi_corso (upsert; documento in vigore, di persona) e
annulla_iscrizione_corso (titolare, segreteria), piano_formazione_attivo().
Matrice: 10 righe. Sito (js/93-piano-formazione.js dopo js/92): tab "🎓 Piano
formazione" (ts-tab-piano, ts-piano-lista, ts-piano-conta) in Team e subappalti
= documentiDaSegnalareTS filtrati per persona, con l'iscrizione e "📅 Iscrivi /
Cambia" (titolare, segreteria; finestra m-iscrizione-corso, id isc-),
loadTeamSubappalti avvolta (prima caricaRegole); nota della tab Scadenze con i
due preavvisi (renderScadenzeTeamSubappalti avvolta). Cosa tocca a me:
miei-corsi-scadenza (tutti i ruoli: i propri documenti di persona) e
corsi-senza-iscrizione (titolare, segreteria). Guide info-seg-33, info-tit-63,
info-ct-37, info-tec-28. Prove: sql/155-...-PROVA.sql (17 ok) e
test/piano-formazione.spec.js (segreteria, capo tecnico a 390 px, tecnico a 390
px, console): TUTTO OK.
Dopo sql/156 (F19.5 corsi mancanti nel preventivo, decisione di Erika del 16/11:
avviso CON SCELTA OBBLIGATORIA; ESEGUITO il 17/11 (backup 2026-11-17-pre-blocco, controllo in regola) con "CONFERMATO DA TOLI: sql/156"
DOPO sql/152 e DOPO aver pubblicato il sito: backup, file (senza parole di
cancellazione), -REGISTRO-CANCELLAZIONI dall'editor, controllo in fondo; richiede
32, 67, 71, 152). corsi_catalogo colonne NUOVE parole_preventivo e
lavorazioni_preventivo (text[], max 20; righe di partenza: ple ← PLE,
piattaforma, piattaforme; ponteggi_pimus ← ponteggio, ponteggi;
carrelli_elevatori ← muletto, carrello elevatore; gru_autocarro ← gru;
spazi_confinati ← spazio confinato, spazi confinati). corsi_preventivo_calcolo
(interna, non concessa): parole intere (\m \M, ~*) nelle descrizioni delle voci
e famiglie delle schede (progetti_tecnici_schede del progetto e
preventivi_schede_tecniche) contro i corsi attivi; persone_valide = dipendenti
attivi e persone (riferito_a) dei subappaltatori attivi con documento del corso in
vigore e non scaduto (solo il NUMERO). RPC corsi_preventivo(p_preventivo)
(titolare, commerciale AUTORE) e scegli_corso_preventivo (faremo_corso /
subappaltatore + nota; solo in bozza; solo corsi richiesti) → tabella
preventivi_corsi_scelte (unico preventivo+corso; lettura come i preventivi).
BLOCCO: trigger trg_preventivi_corsi_mancanti BEFORE UPDATE OF stato quando
bozza → inviato_a_rappresentante / inviato / in_attesa_approvazione (l'invio
reale oggi è bozza → inviato_a_rappresentante: "approvazione" non si usa) se un
corso senza persone abilitate non ha la scelta (23514); solo utenti del sito.
Matrice: 10 righe. Sito (js/94-corsi-preventivo.js dopo js/93): riquadro
pvd-corsi sopra pvd-scheda-oggetto (openPreventivoDetail avvolta; Acquisti e
titolare) con i corsi richiesti, persone abilitate o "nessuno" + le due scelte
(prompt per la nota); inviaPdfClienteATitolareERappresentante e
caricaEInviaPdfEsternoTitolare avvolte (in bozza, senza scelta: toast e scroll al
riquadro). js/91: campi ccr-parole / ccr-lavorazioni (ccr-preventivo-box,
visibili solo con le colonne) e riga "Serve nel preventivo con". Guide
info-com-45, info-tit-64. Prove: sql/156-...-PROVA.sql (parola intera: "Gruppo"
non fa scattare la gru; invio bloccato e poi passato) e
test/corsi-preventivo.spec.js (Acquisti a 390 px, titolare, rappresentante,
console): TUTTO OK. Smoke TUTTO OK con 151-156 e senza; rollback e riesecuzione
di tutti provati.
Corsi e ruoli minimi nella squadra del giorno (F19.9, decisioni di Erika del
16/11: SOLO AVVISO, anche per i corsi di legge della D9 — niente blocco né
sblocchi del titolare; ruoli minimi come avviso; NESSUN SQL;
js/95-squadra-corsi.js dopo js/94). Corsi richiesti dalla commessa calcolati nel
sito: corsi attivi del catalogo (CATALOGO_CORSI di js/91, servono sql/152 e le
colonne di sql/156) con parole (parola intera, regex Unicode) nelle voci o
lavorazioni tra le schede di scheda_cantiere_commessa (sql/34); calcolati in
caricaSquadraCantiere (avvolta, SQUADRA_CORSI). avvisiDocumentiSquadra avvolta:
"manca <corso> richiesto dalla commessa" (grave = obbligo_legge) se la persona
(o, per un subappaltatore, una sua persona) non ha il documento valido fino
all'ultimo giorno scelto; vale nella finestra e nei giorni già organizzati.
aggiornaRiepilogoAvvisiSquadra avvolta: riquadro data-corsi-richiesti e
data-ruoli-minimi (preposto, primo_soccorso, formazione_antincendio tra i
dipendenti scelti). Si salva sempre. Guide info-ct-38, info-tit-65, info-seg-34.
Prova test/squadra-corsi.spec.js (capo tecnico a 390 px): TUTTO OK.
Dopo sql/159 (F19.8 documenti di TOLI Fire, decisione di Erika del 16/11: SOLO
i documenti dell'impresa, niente fascicolo PDF né "chi rilascia la
dichiarazione"; ESEGUITO il 17/11 (backup 2026-11-17-pre-blocco, controllo in regola) con "CONFERMATO DA TOLI: sql/159": backup, file
(senza parole di cancellazione), -VINCOLO dall'EDITOR subito dopo (drop e add
dei vincoli intestatario e percorso), controllo in fondo; richiede 07, 32).
documenti_team_subappalti colonna NUOVA impresa (terzo intestatario: utente_id
e subappaltatore_id vuoti; vincolo intestatario = uno solo tra i tre; percorso
impresa/toli/<file>). Policy storage documenti_impresa_caricamento (titolare,
segreteria; creata solo se storage.objects esiste: il locale non lo ha). RPC
registra_documento_impresa (titolare, segreteria; nuovo o rinnovo, stessi
controlli di sql/32, niente visita di idoneità); correzione ed eliminazione con
le RPC di sql/32. documenti_impresa_attivi(). Tipi nuovi nel catalogo (se c'è
sql/152): nomina_rspp, nomina_rls, nomina_medico, abilitazione_dm37, white_list
(12 mesi). Matrice invariata. Sito (js/96-documenti-impresa.js dopo js/95):
bottone ts-btn-impresa "🏢 Documenti di TOLI Fire" in Team e subappalti
(titolare, segreteria, capo tecnico; loadTeamSubappalti avvolta) → scheda
documenti tipo 'impresa' id 'toli' (caricaSchedaDocumenti, apriDocumentoTS con
i soli tipi impresa/tutti, salvaDocumentoTS con upload in impresa/toli/ e la RPC
nuova: avvolte); documentiDaSegnalareTS avvolta (documenti senza dipendente né
subappaltatore = impresa, riga "🏢 TOLI Fire" in Scadenze e dashboard);
assicuraTipiImpresa aggiunge i 5 tipi anche senza sql/152 (e dopo
caricaCatalogoCorsi, avvolta). Guide info-tit-66, info-seg-35, info-ct-39. Prove:
sql/159-...-PROVA.sql (14 ok) e test/documenti-impresa.spec.js (segreteria,
capo tecnico a 390 px, console; senza file perché il locale non ha lo Storage):
TUTTO OK; smoke con e senza; rollback e riesecuzione provati.
Dopo sql/158 (F19.7 kit standard, decisione di Erika del 16/11: il kit sta nel
catalogo lavorazioni; ESEGUITO il 17/11 (backup 2026-11-17-pre-blocco, controllo in regola) con "CONFERMATO DA TOLI: sql/158": backup,
file (senza parole di cancellazione), -REGISTRO-CANCELLAZIONI dall'editor,
controllo in fondo; richiede 26, 31, 67, 71, 75). Tabella lavorazioni_kit
(lavorazione_id bigint → lavorazioni, voce, categoria dpi/attrezzatura/
consumabile, nota, ordine, attivo, aggiornato_da*; lettura tutti, insert e update
titolare e ingegnere, niente cancellazioni; trigger trg_lavorazioni_kit chi e
quando, lavorazione fissa; registro delle azioni sql/67, NON lavorazioni_registro
per non toccare il suo vincolo); 34 righe di partenza per porte_rei,
compartimentazione, vernice_intumescente, coppelle, rilevazione_incendi,
impianti_spegnimento (da controllare dall'ingegnere). Tabella
commesse_kit_spunte (commessa+kit unici, presente, richiesto_il; lettura come le
commesse) con RPC spunta_kit_commessa(p_commessa_id, p_kit_id, p_presente,
p_richiesto) (titolare, capo_tecnico; non chiusa/annullata). kit_standard_attivo().
Matrice: 20 righe. Sito (js/97-kit-standard.js dopo js/96): riquadro cl-kit-card
nella finestra del catalogo (disegnaCatalogoLavorazioni avvolta; titolare e
ingegnere aggiungono, correggono, tolgono); riquadro cmd-kit (index.html, sotto
cmd-cantiere; caricaSchedaCantiere avvolta) con le voci attive delle lavorazioni
delle schede (scheda_cantiere_commessa), spunte per capo tecnico e titolare,
segreteria in lettura, "📦 Chiedi i mancanti" = apri_richiesta_integrazione tipo
consumabile "Kit: <voce>" per ogni voce non presente e non chiesta, poi
spunta con p_richiesto. Guide info-ct-40, info-tit-67, info-ing-33. Prove:
sql/158-...-PROVA.sql (15 ok) e test/kit-standard.spec.js (capo tecnico a 390 px,
segreteria, titolare, console): TUTTO OK; smoke con e senza; rollback e
riesecuzione provati.
sql/271 (richiesta di Erika del 17/11): profili di prova "rappr io"
(rappresentante, f257310c-...) e "comm prova" (commerciale, e52777a5-...)
DISATTIVATI (attivo = false: ruolo_reale() di sql/71 non dà ruolo agli utenti
non attivi, quindi niente accesso; spariscono da tutte le tendine, che filtrano
attivo) e le loro 2 bozze (preventivi n. 13 e 16) passate a Laura Panseri.
ESEGUITO il 17/11 (backup 2026-11-17-pre271, controllo in regola: disattivati 2,
bozze_laura 2, restano_a_comm 0). Rollback: 271-...-ROLLBACK.sql.
Dopo sql/272 (promessa di pagamento sulle rate, richiesta di Erika del 17/11:
la fattura emessa resta bloccata ma "entro quando pagano" e una nota di incasso
si cambiano sempre; ESEGUITO il 17/11 (backup 2026-11-17-pre272, controllo in
regola; -REGISTRO-CANCELLAZIONI eseguito da Erika dall'editor il 17/11) con "CONFERMATO DA TOLI: sql/272": backup,
file (senza parole di cancellazione), -REGISTRO-CANCELLAZIONI dall'editor,
controllo in fondo; richiede 46, 67, 71). Tabella fatture_promesse_pagamento
(scadenza_id unica → fatture_scadenze on delete cascade, data_promessa, nota,
aggiornato_da*; lettura titolare, segreteria, contabile) con RPC
imposta_promessa_pagamento(p_scadenza_id, p_data_promessa, p_nota) (titolare,
segreteria; solo fatture emesse; vuote = tolta, la riga resta);
promesse_pagamento_attive(). Matrice: 10 righe. Sito: js/44 data-scadenza-id
sulle righe delle rate (finestra della fattura e "Scadenze e incassi");
js/98-promesse-pagamento.js (dopo js/97): htmlRataDaSollecitare avvolta (stesso
attributo), caricaScadenzeNellaFattura / caricaScadenzeFatture /
caricaSollecitiFatture avvolte (riga data-promessa-rata "🤝 Promesso entro il …
· nota (chi, quando)", rossa se passata; "🤝 Promessa"/"✏️" per segreteria e
titolare), finestra m-promessa-pagamento (id ppg-, Salva/Togli). Guide
info-seg-36, info-tit-68. Prove: sql/272-...-PROVA.sql (13 ok) e
test/promesse-pagamento.spec.js (segreteria a 390 px, contabile, console):
TUTTO OK; smoke con e senza; rollback e riesecuzione provati.
Card "Anticipi da fatturare" semplificata (richiesta di Erika del 17/11, solo
sito): js/18 riepilogo in una riga data-anticipo-riepilogo ("💶 Anticipo X + IVA
(con IVA) · preventivo"), data-anticipo-f43-testo/-bottoni sulle righe F4.3; con
fattura d'anticipo emessa dal gestionale js/44 decoraFattureAnticipo nasconde le
righe F4.3 e fa UNA riga data-anticipo-bottoni: "📅 Paga il…" (promessa sulla
prima rata aperta, apriPromessaPagamento, solo segreteria/titolare e in attesa)
PRIMA di "❌ Rifiuta: anticipo non versato" (stesso bottone spostato), poi
Registra pagamento e Apri fattura; riga "📅 Paga il gg/mm/aaaa · nota (chi)",
rossa se passata. js/98 dopo il salvataggio ridisegna la card. Prova:
test/anticipo-paga-il.spec.js (segreteria 390 px) TUTTO OK; smoke TUTTO OK.
Poi (richiesta di Erika del 17/11) anche sulle rate (finestra della fattura,
Scadenze e incassi, solleciti) js/98 usa lo stesso "📅 Paga il…": bottone
data-paga-il prima di "💶 Pagamento"/"Registra pagamento" (se manca, sotto la
rata, non sulle pagate), riga "📅 Paga il gg/mm/aaaa · nota (chi, quando)";
finestra m-promessa-pagamento con titolo "📅 Paga il…" e campo "Il cliente paga
il". test/promesse-pagamento.spec.js aggiornato: TUTTO OK.
Dopo sql/170 (F20.2 infortuni e quasi-incidenti + F20.3 danni, decisioni di
Erika del 17/11: registrano SOLO capo tecnico, segreteria, titolare; nessuna
scadenza INAIL calcolata; danni con regola fissa; F20.3 dentro sql/170, niente
sql/171; ESEGUITO il 17/11 (backup 2026-11-17-pre-blocco, controllo in regola) con "CONFERMATO DA TOLI: sql/170": backup, file (senza
parole di cancellazione), -REGISTRO-CANCELLAZIONI dall'editor, controllo in
fondo; richiede 26, 62, 65, 67, 71). Regola nuova sinistro_denuncia_gg (3,
preavvisi). Tabella eventi_sicurezza (tipo infortunio/quasi_incidente/danno,
commessa_id, odl_id, accaduto_il, luogo, descrizione, persona_utente_id o
persona_esterna, testimoni, danneggiato, stato aperto/in_gestione/chiuso; danno:
decisione da_decidere/paghiamo_noi/assicurazione/non_dovuto, costo,
denuncia_entro = data evento + regola, denuncia_fatta_il, deciso_da_nome;
lettura titolare, segreteria, capo_tecnico). Tabella eventi_sicurezza_sanitari
(prognosi_giorni, lesioni, denuncia_inail_il, nota; lettura titolare, segreteria
e la persona via evento_sicurezza_mio(), security definer sì/no). RPC
registra_evento_sicurezza (3 ruoli; avviso URGENTE crea_avviso tipo
evento_sicurezza a titolare, segreteria, capo_tecnico), aggiorna_sanitari_
infortunio (titolare, segreteria), decidi_danno (solo titolare),
cambia_stato_evento_sicurezza (titolare, segreteria; chiuso = avvisi chiusi),
eventi_sicurezza_attivi(). Matrice: 20 righe. Niente foto. Sito
(js/99-eventi-sicurezza.js dopo js/98): azione "🚨 Infortunio o danno" della
commessa (js/63), finestra m-evento-sicurezza (id evs-), elenco e dettaglio
m-eventi-sicurezza (id evl-, evd-: sanitari, decisione del danno, stato),
riquadro cmd-eventi (index.html, sotto cmd-documenti-finali; caricaSchedaCommessa
avvolta) con il costo dei danni "paghiamo noi" (consuntivo), azione rapida
dell'avviso "🚨 Apri l'evento" (registraAzioneRapidaAvviso), Cosa tocca a me
eventi-sicurezza-aperti (3 ruoli), danni-da-decidere (titolare), denunce-sinistro
(titolare, segreteria: entro domani). Guide info-ct-41, info-seg-37, info-tit-69.
Prove: sql/170-...-PROVA.sql (25 ok) e test/eventi-sicurezza.spec.js (capo
tecnico a 390 px, segreteria, titolare, console): TUTTO OK; smoke con e senza;
rollback e riesecuzione provati. Nota test: per cancellare avvisi di prova prima
avvisi_invii (chiave esterna).
Dopo sql/178 (F20.10 fermi del cantiere, decisione di Erika del 17/11: versione
completa; ESEGUITO il 17/11 (backup 2026-11-17-pre-blocco, controllo in regola) con "CONFERMATO DA TOLI: sql/178": backup, file (senza
parole di cancellazione), -REGISTRO-CANCELLAZIONI dall'editor, controllo in
fondo; richiede 26, 35, 65, 67, 71). Tabella fermi_cantiere (commessa_id,
giorno, giorno_id → commesse_squadra_giorni, causa cliente_assente/
accesso_negato/area_non_pronta/materiale_mancante/meteo/altro, nota, attesa
dalle/alle, stato da_riprogrammare/riprogrammato/non_serve, nuova_data; addebito
da_decidere/addebitare/non_addebitare solo per le cause del cliente,
importo_addebito; lettura titolare, segreteria, capo_tecnico, commerciale e chi
l'ha registrato). RPC registra_fermo_cantiere(p_causa, p_nota, p_attesa_dalle,
p_attesa_alle, p_giorno_id, p_commessa_id, p_data) (titolare, capo_tecnico; il
TECNICO solo con p_giorno_id di un giorno in cui è nella squadra; avvisi
fermo_cantiere al capo tecnico se tecnico e alla segreteria, fermo_addebito al
titolare per le cause del cliente; rif commesse), riprogramma_fermo (titolare,
segreteria, capo_tecnico; data vuota = non serve), decidi_addebito_fermo (solo
titolare; addebitare richiede l'importo), fermi_cantiere_attivi(). Matrice: 10
righe. Sito (js/100-fermi-cantiere.js dopo js/99): htmlGiornoCantiereTecnico
avvolta (bottone data-fermo-giorno "🛑 Fermo: non si può lavorare" nei giorni
fino a oggi; caricaMieiCantieriDashboard e caricaCantieriCalendarioTecnico
avvolte per la verifica), azione "🛑 Fermo del cantiere" della commessa (titolare,
capo tecnico), finestra m-fermo-cantiere (id frm-), riquadro cmd-fermi (sotto
cmd-eventi; caricaSchedaCommessa avvolta) con totale da addebitare, finestra
m-gestisci-fermo (id gfr-: riprogramma, addebito). Cosa tocca a me
fermi-da-riprogrammare (segreteria, titolare), addebiti-fermi (titolare),
fermi-noli (commerciale: fermi degli ultimi 30 giorni su commesse con noli evasi o
arrivati non restituiti). Niente riga nel giornale. Guide info-ct-42, info-seg-38,
info-tit-70, info-tec-29, info-com-46. Prove: sql/178-...-PROVA.sql (20 ok) e
test/fermi-cantiere.spec.js (tecnico a 390 px, segreteria, titolare, Acquisti,
console): TUTTO OK; smoke con e senza; rollback e riesecuzione provati.
Dopo sql/181 (F20.13 formulari dei rifiuti, decisione di Erika del 17/11 come
MD7: responsabile Acquisti; ESEGUITO il 17/11 (backup 2026-11-17-pre-blocco, controllo in regola) con "CONFERMATO DA TOLI: sql/181":
backup, file (senza parole di cancellazione), -REGISTRO-CANCELLAZIONI
dall'editor, controllo in fondo; richiede 26, 67, 71). Tabella formulari_rifiuti
(commessa_id, numero unico per commessa, data_fir, trasportatore, destinatario,
codice_cer, quantita, nota, quarta_copia_il, nota_quarta_copia; lettura titolare,
segreteria, capo_tecnico, commerciale) con RPC registra_formulario_rifiuti e
segna_quarta_copia_fir (titolare, commerciale), formulari_rifiuti_attivi().
Niente RENTRI, niente file. Matrice: 10 righe. Sito
(js/101-formulari-rifiuti.js dopo js/100): riquadro cmd-rifiuti (sotto cmd-fermi;
caricaSchedaCommessa avvolta) con i FIR e lo stato della quarta copia (90 giorni,
gialla da 80, rossa scaduta), "+ FIR" (m-fir, id fir-) e "📄 Quarta copia
arrivata" (m-quarta-copia, id qfc-) per Acquisti e titolare; Cosa tocca a me
fir-quarta-copia (commerciale: senza quarta copia da 80 giorni). Guide
info-com-47, info-seg-39, info-ct-43. Prove: sql/181-...-PROVA.sql (14 ok) e
test/formulari-rifiuti.spec.js (Acquisti a 390 px, segreteria, console): TUTTO
OK; smoke con e senza; rollback e riesecuzione provati. F19.10 e F19.17 NON
FATTE (decisione di Erika del 17/11: per ora no).
Import del catalogo lavorazioni da foglio (F15.10, js/55 in fondo, NESSUN SQL:
insert diretti sotto le RLS di sql/75, titolare e ingegnere). Nella finestra
m-catalogo-lavorazioni "📥 Importa da foglio" (input cl-import-file: xlsx, xls,
csv, max 5 MB; libreria di js/00 caricaLibreriaExcel) e "⬇️ Scarica il modello"
(scaricaModelloImportLav: fogli "Campi" e "Istruzioni"). Foglio con UNA RIGA
PER CAMPO: codice e/o nome della lavorazione (vuoti = riga sopra), famiglia,
documento finale (valore o etichetta), codice campo (vuoto = dall'etichetta),
etichetta, tipo (numero, menu, sì/no, testo, foto; NON elenco), unità, valori
del menu separati da ";" (valore = codiceDaTestoLav dell'etichetta), minimo e
massimo con la virgola, chi lo compila (base/ingegnere), normativo, serve al
prezzo (= obbligatorio, D2), per posizione, uso a valle (obbligatorio), ordine
(vuoto = di 10 in 10 dopo l'ultimo). importaFoglioLavorazioni →
pianoImportLav (stesse regole dei vincoli e del trigger di sql/75, 78, 81;
codici riservati CODICI_RISERVATI_LAV: nome_scheda, fonti_normative,
foto_video, chiavi proprie del motore, pareti_cartongesso; per posizione anche
larghezza, altezza, note) → ANTEPRIMA m-import-lavorazioni (id ilv-): con un
solo errore (riga e motivo) non si importa nulla. confermaImportLavorazioni:
lavorazione NUOVA = insert con attiva false (la attiva il titolare);
lavorazione esistente = nome/famiglia/documento invariati, solo i campi nuovi;
campo con codice già presente = non toccato; in una lavorazione ATTIVA i campi
nuovi arrivano attivo = false salvo la spunta ilv-visibili. Un insert per
lavorazione (tutto o niente per lavorazione; se si ferma a metà le create
restano spente e reimportando i campi già entrati non si ripetono). SCELTE DA
CONFERMARE DA TOLI: campi nuovi "tolti" nelle lavorazioni attive; foglio solo
per lavorazioni e campi (foto/documenti e checklist restano a mano nel
catalogo). Guide info-tit-29, info-ing-26. Prova
test/import-catalogo-lavorazioni.spec.js (database locale: ingegnere a 390 px
scarica il modello, foglio con 7 errori fermato, foglio di prova 2 lavorazioni
e 30 campi importato spento con 32 righe di registro, reimport senza doppioni,
schede aperte nel motore; titolare attiva, aggiunta "tolta" a una lavorazione
attiva; Acquisti rifiutato dal database); smoke TUTTO OK.
App installabile offline con coda di invio (F15.11, sw.js + js/57-coda-offline.js
+ js/19 + js/01 registraServiceWorker, NESSUN SQL; caricato dopo js/56 e prima
di js/19, stesso numero 57 di js/57-motore-scadenze.js, nome dato dalla task).
SERVICE WORKER (stesso file di F14.6, push e notificationclick invariati):
registrato da js/19 all'avvio per tutti (registraServiceWorkerApp; non nel
portale; su localhost/127.0.0.1 solo con localStorage toli_sw_locale = '1',
così gli smoke test non mandano Supabase alla rete) e da js/59, sempre come
sw.js?v=<versione> (indirizzoServiceWorker: il ?v= di pubblica.sh letto dallo
script js/19-init.js di index.html; pubblica.sh NON cambia). Cache
toli-app-<versione> (index.html, style.css e tutti gli script di index.html
con quella versione, manifest, logo; le toli-app-* vecchie si cancellano
all'attivazione; un file che all'installazione non arriva NON ferma l'installazione: segno "cache-incompleta" con l'elenco, ripreso alla riapertura con la rete o al primo uso, sempre della stessa versione), toli-librerie-1 (supabase-js@2, jsPDF, autotable, pdf-lib,
xlsx: dalla cache, aggiornate in sottofondo), toli-dati (GET di /rest/v1 e RPC
di sola lettura *_attivo/_attivi/_attive e schede_migrate_motore: prima la
rete, la cache solo senza rete; mai auth, storage, scritture, richieste con
x-agito-come o x-portale-token; max 600 righe; DA F15.12 NON PIÙ: il service
worker non tiene i dati e cancella toli-dati all'attivazione, i dati già visti
sono in IndexedDB cifrati, vedi F15.12 qui sotto). index.html sempre prima dalla
rete; gli script con ?v= della versione dalla cache, di un'altra versione
dalla rete: niente file vecchi dopo una pubblicazione. SENZA RETE: boot salva
la riga dell'utente in localStorage toli_offline_utente (svuota toli-dati se
entra un'altra persona); js/19 con la sessione salvata e la rete che non
risponde chiama avvioSenzaRete (boot con l'utente salvato, solo se è lo stesso
della sessione di Supabase Auth); in modalità aereo db.auth.getSession
restituisce la sessione salvata senza rinnovarla, db.auth.getUser l'utente
della sessione, db.rest.retry = false (niente 3 tentativi da 7 s); "Esci"
avvisa se c'è qualcosa da inviare, senza rete esce solo dal telefono
(signOut local), toglie toli_offline_utente e toli-dati. CODA in IndexedDB
(toli-coda-offline, archivio invii; righe dell'utente che le ha salvate, mai
con "Entra come"): file della scheda di rilievo del motore (caricaFileNelProgetto
avvolta, SOLO cartelle foto_video e fonti: id di progetti_tecnici_allegati e
percorso <utente>/<progetto>/<cartella>/<id>_<nome> generati sul telefono,
file rimpicciolito come prima, impronta SHA-256, contenuto ArrayBuffer; la
stessa foto già in coda = doppione come online) e schede di rilievo
(salvaRigaSchedaRilievo avvolta: senza rete o con errore di rete, id della
scheda = quello salvato o crypto.randomUUID per le nuove, chiave "scheda:<id>",
risalvare sostituisce la riga; elenco in memoria aggiornato; leggiSchedaRilievo
avvolta sovrappone le schede in coda e senza rete riparte dalla memoria;
senza sql/48 solo se schedeMultipleDisponibili === false). Invio
(inviaCodaOffline: evento online, ogni 45 s, rientro nell'app, dopo boot,
"📤 Invia ora"; navigator.locks; in ordine, prima i file): file = upload con
upsert false (409 = già caricato) + insert con l'id (23505 con la riga
presente = già arrivato; rifiutato = file tolto dallo storage); scheda = upsert
onConflict id (23505 sul numero = primo numero libero, con avviso). Errore di
rete o di accesso = si riprova dopo; errore del database = riga "⚠️ Non
inviato" con il motivo, ↻ Riprova, 🗑️ Togli. registraTipoCodaOffline(tipo,
{ invia, icona, titolo }) per buono e giornale. INTERFACCIA: 📴/📤 N nel menu
(nav-coda, rosso con errori), barra coda-rete "📴 Senza rete" (e "✅ La rete è
tornata ↻ Aggiorna i dati" dopo un avvio senza rete), finestra m-coda-offline
(cof-: elenco "⏳ Non ancora inviato"), 📤 sui tab rsm-tab-N e riga
coda-scheda-avviso nella scheda di rilievo, file in coda apribili (👁 Apri
dal telefono), avviso "📲 Installa l'app sull'iPhone" ogni 7 giorni (Safari
cancella i dati delle pagine non installate), navigator.storage.persist().
NON in coda (senza rete messaggio "senza rete qui non si carica"): posizioni
P-xx e loro foto (js/66), file della finestra del progetto e della verifica
(js/17), invio del progetto, ogni altra scrittura. SCELTE DA CONFERMARE DA
TOLI: solo scheda di rilievo e sue foto/fonti in questa task; dati già visti
leggibili senza rete sul telefono fino a "Esci"; avviso iPhone ogni 7 giorni.
Guide info-tit-30, seg-24, con-15, ct-26, tec-22, com-21, rap-31, ing-27.
Prove: test/coda-offline.spec.js (Chrome headless, produzione mandata su una
porta chiusa; A0: uno script che risponde 500 all'installazione = service worker attivo con pushManager, cache completata alla riapertura; A: cache della versione con tutti gli script, sito spento = si
apre, jsPDF dalla cache, modalità aereo con l'utente salvato fino alla
dashboard in 0,2 s, nuova versione = cache nuova e vecchia cancellata, pagina
senza rete della versione nuova; B database locale, rappresentante a 390 px:
modalità aereo, 3 foto + scheda porte REI salvate sul telefono e niente nel
database, riaperta con i dati, tornata la rete 1 scheda e 3 file con gli id
del telefono e l'impronta, le stesse 4 righe rimandate = nessun doppione,
stessa foto con un altro id = "⚠️ Non inviato"); foto-video, motore-schede,
posizioni, motore-schede-fonti, smoke (9 utenti) ed entra-come TUTTO OK.
Dati in lettura sul telefono (F15.12, js/57 sezione "F15.12" + js/01
fetchDatabase + js/66 scriviPosizione/posizioneDaCodaOffline + sw.js +
index.html cof-telefono, NESSUN SQL). LETTURE: fetchConAgitoCome (js/01) senza
"Entra come" passa da fetchDatabase, che js/57 avvolge: ogni lettura fatta con
la rete (GET e HEAD di /rest/v1, RPC di sola lettura RPC_LETTURE_TELEFONO:
*_attivo/_attivi/_attive, schede_migrate_motore, scheda_cantiere_commessa,
miei_giorni_cantiere, mie_ore_cantiere, controllo_faldone_commessa,
preventivo_firmato_commessa, voci_lavori_extra_commessa,
presenti_giornale_commessa, impegni_squadra_periodo, importi_extra_commesse,
impegni_tecnici_dashboard, ambito_audit_intervento, prezzi_contratto_cliente)
si tiene in IndexedDB toli-letture-offline (archivi letture, attestati,
aperture, chiavi), CIFRATA AES-GCM (iv casuale, additionalData = chiave della
riga), chiave della riga = SHA-256 di utente + metodo, indirizzo, accept,
prefer, range, corpo (niente indirizzi in chiaro); max 1.500 righe, 3 MB per
lettura. Prima la rete; senza rete (navigator.onLine false) o se la rete non
risponde (fetch che fallisce: toast "La rete non risponde... non sono
aggiornati", una volta al minuto) la risposta dal telefono se letta con la
rete negli ultimi 7 GIORNI (LETTURE_VALIDE_MS); più vecchia = cancellata,
come una pagina mai aperta; pulizia all'avvio. CHIAVE legata alla sessione:
AES-GCM 256 NON esportabile (generateKey extractable false) in IndexedDB, una
per persona e per session_id del token di Supabase Auth (senza session_id
l'utente); nuovo accesso o altra persona = chiave nuova e tutto il vecchio
cancellato; "Esci" e l'altra persona sul telefono (svuotaCacheDatiOffline)
cancellano letture, attestati, registro e chiave; "🗑️ Togli i dati letti dal
telefono" nella finestra. Catalogo lavorazioni (js/55): senza rete e senza
copia non resta "non attivo". ATTESTATI (documenti di team e subappalti, js/30
apriFileDocumentoTS avvolta): aperto con la rete il file si tiene cifrato per
7 giorni (in sottofondo dopo l'apertura); "📥 Tieni sul telefono (7 giorni)"
in fondo a "🪪 I miei documenti" (tec-miei-documenti) e alla scheda documenti
(sdoc-documenti) li prende tutti, 📱 sui pulsanti Apri; senza rete Apri = file
dal telefono (blob) e APERTURA REGISTRATA nel registro sul telefono (cifrato:
chi, ruolo, quale attestato, senza rete; ultime 300; si vede nel riquadro
"📱 Dati sul telefono" della finestra 📤/📴 m-coda-offline, cof-telefono);
dopo 7 giorni "non si apre più: aprilo con la rete". Gli attestati che il
ruolo non apre (idoneità per il capo tecnico) non vanno sul telefono.
POSIZIONI P-xx in coda (tipo 'posizione' di registraTipoCodaOffline): senza
rete (o errore di rete) "💾 Salva" della posizione (js/66 scriviPosizione
avvolta) la tiene sul telefono con l'id generato dal telefono (nuova: insert
con l'id, numero 1 segnaposto, codice P-xx dal database all'arrivo, 23505 con
la riga presente = già arrivata; esistente: update per id, "non trovata o non
più modificabile" se nessuna riga); nell'elenco "📤 Nuova (da inviare)" o il
codice con 📤 (htmlElencoPosizioni avvolta, CODA.posizioni in memoria;
disegnaPosizioniScheda senza rete usa le ultime righe lette); riaperta dalla
coda (apriPosizione legge posizioneDaCodaOffline), ⧉ Duplica, 🗑️ Togli e
foto solo dopo l'arrivo; messaggio "posizione arrivata come P-07". sw.js: tolta
la cache dei dati (niente dati in chiaro), toli-dati cancellata
all'attivazione; push, notificationclick, cache dell'app per versione e
librerie invariati. SCELTE DA CONFERMARE DA TOLI: cache per TUTTI i ruoli e
tutte le letture (non solo i 4 elenchi della task), valida 7 giorni
dall'ultima lettura con la rete; "attestati" = documenti di team e
subappalti con file; registro delle aperture SOLO sul telefono (cancellato
con "Esci"): registrarlo nel database richiede una tabella nuova (sql/NN,
task a parte); la chiave non esportabile protegge da copia dei dati, non da
chi usa il telefono sbloccato con la sessione aperta. Guide info-tec-23,
info-rap-32, info-ct-27 (e righe delle posizioni in info-rap-31, info-tit-30,
info-ing-27). Prove: test/letture-offline.spec.js (Chrome headless, database
locale, richieste abortite in modalità aereo: C rappresentante a 390 px, 71
letture cifrate senza testo in chiaro, chiave non esportabile, modalità aereo
con la memoria del sito svuotata = progetto riaperto dal telefono, "+ Aggiungi
posizione" con il menu del catalogo, salvata in coda, riaperta e risalvata
(una riga), tornata la rete arriva P-01 con l'id del telefono, rimandata =
nessun doppione; D letture di 8 giorni fa = "Errore apertura progetto" e
cancellate; E tecnico: 📥 Tieni sul telefono, senza rete Apri = blob con il
contenuto e apertura registrata, miei_giorni_cantiere uguale, 8 giorni = non
si apre, Esci = 0,0,0,0; F capo tecnico: scheda_cantiere_commessa e
controllo_faldone_commessa senza rete uguali, nuova session_id = letture di
prima cancellate); coda-offline (A0-A5, B1-B5), posizioni, smoke (9 utenti),
entra-come, motore-schede TUTTO OK.
Foto scelte nella finestra del progetto tenute sul telefono (richiesta di
Erika dell'11/11, js/70-foto-bozza-progetto.js caricato dopo js/69 e prima
di js/19 + js/17, NESSUN SQL). Causa trovata: sul telefono le foto scelte in
mp-file / mp-file-extra vivevano solo negli input; si perdevano se la
pagina si ricaricava aprendo la fotocamera (la bozza di testo tornava, le
foto no), con un tocco fuori dalla finestra, e SCEGLIENDO DI NUOVO dallo
stesso campo (l'input sostituiva le foto di prima: una foto alla volta con la
fotocamera = restava solo l'ultima); apriProgettoDaElenco lasciava le
anteprime della finestra di prima; un errore a metà del caricamento faceva
return senza dire cosa era salvato e un progetto NUOVO, ripremendo Salva, si
ricreava. Ora (stesso flusso, stessi campi e bottoni, allegati obbligatori
come prima): i file scelti si SOMMANO (input svuotato dopo la scelta, stessa
foto non ripetuta), ognuno con la ✖ (togliFileSceltoProgetto); restano sul
telefono in IndexedDB toli-foto-bozze CIFRATI AES-GCM (cifraLettura e
decifraLettura di js/57, chiave non esportabile PER PERSONA, non per
sessione: un nuovo accesso dopo la sessione scaduta non le perde; creata una
volta sola anche con più foto scelte insieme, FOTO_BOZZA.inCreazione) sotto
l'impronta SHA-256 della chiave della bozza (chiaveBozzaProgetto: progetto o
"nuovo" del cliente); nome, tipo e campo del file dentro la parte cifrata;
una foto che non si decifra si toglie con un toast;
riaprendo la finestra (apriNuovoProgetto, modificaProgetto,
apriProgettoDaElenco → apriFileSceltiFinestraProgetto) ricompaiono con
l'anteprima e la nota "Ho ripreso N file", e salvaProgetto le conta
(fileSceltiFinestraProgetto). Ogni file arrivato (o già nel progetto) esce
dal telefono; caricamento fermato a metà (caricamentoProgettoFermato):
alert con "Salvati (N)" e "Non salvati (N)" con i nomi (anche se
caricaFileNelProgetto si ferma con un'eccezione), i rimasti restano scelti e
sul telefono, il progetto nuovo resta aperto come "Modifica"; le foto passano
sotto il progetto SUBITO dopo l'insert (se la pagina muore durante il
caricamento tornano riaprendo quel progetto, niente secondo progetto).
Corretto nello stesso giro: con "Entra come" rappresentante il titolare non
creava il progetto (rappresentante_id e caricato_da ora = la persona
impersonata, opz.caricatoDa di caricaFileNelProgetto in js/56; il percorso
nello Storage resta dell'utente vero). "Esci" (con avviso se
ci sono foto) e un'altra persona sul telefono (svuotaCacheDatiOffline
avvolta) cancellano foto e chiave; righe con utente_id; con "Entra come"
solo in memoria; dopo 7 giorni si tolgono. LIMITE: la foto che si sta
scattando quando il telefono ricarica la pagina non arriva mai al sito (va
rifatta); salvate restano tutte quelle scelte prima. Non toccata la finestra
della verifica tecnica (mvt-file). Guida info-rap-30. Prova
test/foto-bozza-progetto.spec.js (database locale, rappresentante a 390 px:
3 foto una alla volta, cifrate; page.reload, riaperto "Nuovo progetto" dello
stesso cliente con le 3 anteprime, Salva = 3 righe, telefono vuoto; ✖; Storage
che rifiuta la 2a foto = messaggio, 1 riga, 2 sul telefono, ricarica, Salva =
3 righe e un solo progetto; Esci = 0 foto e 0 chiavi; browser nuovo con 3
foto scelte in un colpo solo = 3 dopo il ricaricamento; "Entra come"); progetto-doppio,
progetto-rappresentante, smoke TUTTO OK.
Scheda oggetto comune (F14.16, js/63-scheda-oggetto.js, NESSUN SQL: legge
solo tabelle che il ruolo già legge). In cima a preventivo-detail
(pvd-scheda-oggetto, js/18), commessa-detail (cmd-scheda-oggetto, js/26),
progetto-detail (pd-scheda-oggetto, js/17) e cliente-detail
(cd-scheda-oggetto, js/09) la funzione unica
caricaSchedaOggetto(oggetto, record, contenitore) disegna: intestazione
(stato se il titolo non lo mostra già; scadenza: preventivo "Valido fino
al", commessa "Fine lavori prevista", in rosso se passata), "Cosa puoi
fare" = azioniScheda(oggetto, record, ruolo) (funzione di oggetto, ruolo e
stato, MAI della pagina di provenienza; oggetti del motore = azioniDisponibili
di js/61; oggetti di prima = righe AZIONI_SCHEDA con registraAzioneScheda,
che richiamano le finestre già esistenti: esito del cliente, rimanda
indietro, rimanda al commerciale, voci e PDF, anticipo, stato della
commessa, sede, cantiere, ❓ domanda; pulsanti con data-azione-scheda),
riquadro "🔗 Collegati" (registro delle fonti registraFonteCollegati:
cliente, sede/sedi, progetto, preventivi e revisioni = gli altri dello
stesso progetto e gli integrativi, commessa, cantiere, ordini ai
fornitori, POS = voce "POS..." del faldone, documenti finali = cartella
chiusura, fatture, richieste dal portale; ogni riga apre con
apriRottaScheda di js/47 se il ruolo ha la pagina, altrimenti è solo
testo; letture che falliscono per RLS o SQL mancante = riga assente) e
"🕘 Storico" a richiesta (titolare: registro_azioni di preventivi e
progetti_tecnici raggruppato per modifica; tutti: commesse_storico e
motore_azioni_storico). Domande: restano i riquadri di js/62 (il cliente
non ha domande: sql/70 accetta solo progetti, preventivi, commesse). Nella
commessa i vecchi bottoni "Scheda cliente / Preventivo / Progetto
tecnico" del riepilogo sono sostituiti dai Collegati (tornano se js/63
manca). Test test/scheda-oggetto.spec.js (database locale): lo stesso
preventivo aperto da dashboard, Collegati del cliente, "🔍 Cerca" della
pagina Preventivi e avviso (apriRecordAvviso) deve avere gli stessi
data-azione-scheda e gli stessi bottoni visibili (titolare e commerciale,
fino a 3 stati), più commessa, progetto e cliente senza errori per 5
ruoli. Guide: info-tit-20, seg-22, con-13, ct-24, tec-20, com-18, rap-23,
ing-16. NON FATTO, in attesa di conferma di Toli (cambia il lavoro di 3
ruoli): una sola lista dei preventivi con filtri per ruolo al posto di
pg-preventivi, pg-preventivi-titolare, pg-preventivi-rapp, e
preventivo-detail al rappresentante (oggi non in PAGINE_RUOLO: le sue
schede hanno tab con costi e fornitori da nascondere prima).
REGOLA (piano del titolare): ogni oggetto nuovo usa questa scheda comune
(contenitore + caricaSchedaOggetto, le sue azioni dal motore o da
registraAzioneScheda, le sue fonti con registraFonteCollegati, il suo
Storico) e ha la sua rotta (una riga in SCHEDE_CON_INDIRIZZO di js/47).
"Entra come", parte 1 (F14.17, js/01 + js/10 + js/58, index.html, style.css,
NESSUN SQL; decisione D13): boot(ud, utenteForzato) salva ME_REALE e
ROLE_REALE (chi ha fatto il login) e, se il ruolo reale è titolare (anche
l'informatico), mette in ME e ROLE la persona scelta (ENTRA_COME; utente
attivo, non sé stessi, non titolare/informatico: RUOLI_ENTRA_COME). Scelta in
Impostazioni > Team, riquadro "👁️ Entra come" (si-entra-come-card, ec-ruolo
propone per primo l'utente di prova del ruolo = nome, cognome o email con
prova/test/smoke, ec-utente) e bottone "👁️ Entra come" su ogni riga del Team
(loadTeam chiama mostraSelettoreEntraCome). entraCome(id) salva l'id in
sessionStorage (toli_entra_come: solo quella scheda del browser, resta
ricaricando) e ricarica la pagina dalla dashboard: js/19 → boot → di nuovo
"come"; banner fisso in fondo "👁️ Stai lavorando come …" (entra-come-banner,
anche a 390 px) con "↩️ Esci" (esciDaEntraCome: toglie la chiave e rifà boot
con il titolare); doLogout toglie la chiave. Ricaricare invece di rifare
boot in memoria: nessun dato letto come titolare resta nelle cache dei
moduli. Mentre si è "come" campanella, avvisi in "Cosa tocca a me"
(leggiMieiAvvisi restituisce null) e notifiche sono spenti. LIMITE fino a
F14.18 (intestazione x-agito-come con global.fetch, ruolo_corrente
ridefinita): il database risponde ancora al titolare. Test
test/entra-come.spec.js (database locale): login diretto contro "Entra
come" per 7 ruoli, menu e pagine permesse uguali; testo delle pagine del
menu uguale per commerciale, capo tecnico, ingegnere, contabile; differenze
solo dove filtra il database (rappresentante: trattative, progetti, impegni
del team; segreteria: conteggi dei presidi; tecnico: un nome nel
calendario). Guida titolare info-tit-21.
"Entra come", parte 2 (F14.18, js/01 + style.css + index.html;
sql/71-entra-come ESEGUITO il 06/11 (backup pre71, controllo in regola), richiede
07, 47, 67; 68 facoltativo; provato sul backup pre70 + sql/70 e il suo
-REGISTRO-CANCELLAZIONI il 06/11). Sito: il client db di js/01 ha
global.fetch = fetchConAgitoCome: mentre si è "come" OGNI richiesta
(PostgREST, RPC, storage, funzioni) porta x-agito-come = id della persona
(solo l'id, non "ruolo|id": sql/67 in produzione accetta id o ruolo, così
prima di sql/71 nulla si ferma); dbPublic mai. Banner: "il database applica
i limiti del ruolo" o "solo il sito: il database risponde ancora a te"
(verificaEntraComeDatabase: rpc ruolo_corrente con l'intestazione = ruolo
della persona). Campanella e notifiche
restano spente mentre si è "come". Database (sql/71): ruolo_corrente() (UN
punto per tutte le policy, get_user_role, is_titolare, verifica_ruolo)
restituisce il ruolo impersonato; ruolo_reale() legge ora utenti (regola di
sql/07); agito_come_risolto() interna (formati "<id>", "<ruolo>|<id>",
"<ruolo>"; solo se il ruolo VERO è titolare, utente attivo, ruolo
coerente; altrimenti 42501 "Solo il titolare può agire come un altro
ruolo", anche per anon); ruolo_effettivo e agito_come_utente di sql/67 la
usano; agito_come_intestazione con lettura veloce (niente JSON senza
intestazione); funzione NUOVA utente_effettivo() (persona impersonata,
altrimenti auth.uid()) messa al posto di auth.uid() in TUTTE le policy di
public (69 nel backup pre70) e in tutte le funzioni di public che leggono
auth.uid() (121: RPC, trigger, cliente_visibile...; riscritte da
pg_get_functiondef, stessa firma, permessi e commenti), TRANNE: registra_azione
(autore vero: utente_reale, nome e ruolo_reale = titolare; agito_come_ruolo
e agito_come_utente = la persona; registra_azione legge ora ruolo_reale),
utenti_blocca_escalation, nome_utente_corrente, appuntamento_nome_utente,
utente_corrente_nome_ruolo (i NOMI negli storici restano di chi agisce:
"Brixhildo Toli" con il ruolo commerciale), registra_/togli_/
stato_dispositivo_push, motore_applica (solo ruolo_reale nello storico del
motore). get_mio_utente_id() = persona impersonata. Campi proprietà: quelli scritti dal sito (ME.id) e dal database
(creato_da, chiuso_da, da_id...) sono della persona. LIMITE: le policy di
storage.objects non si toccano (ruolo della persona se lo storage passa le
intestazioni, persona = titolare). REGOLA: policy e funzioni NUOVE usano
public.utente_effettivo() al posto di auth.uid(); una funzione ridefinita
copiando un file vecchio torna ad auth.uid() (vale il titolare: più
stretto, mai più largo). Report del venerdì (F24.2): le azioni "come" sono
le righe di registro_azioni con agito_come_ruolo non vuoto. Prove:
sql/71-entra-come-PROVA.sql (solo database di prova, rollback: senza
intestazione tutto uguale, 700 letture tabella x ruolo uguali tra persona e
titolare "come", come commerciale salva_regola del margine minimo rifiutata
42501, invio di un preventivo "come" con registro "Brixhildo Toli come
commerciale", tecnico, segreteria e anon con l'intestazione rifiutati,
formati); matrice dei permessi TUTTO OK senza intestazione e con
MATRICE_AGITO_COME=1 (sql/matrice-permessi.sh: ogni ruolo provato come
titolare + x-agito-come; senza sql/71 la stessa prova dà 1.112 caselle
DIVERSO); PostgREST con curl (tecnico 403 42501, salva_regola 403);
test/entra-come.spec.js per 7 ruoli con sql/71: x-agito-come su ogni
richiesta, pagine UGUALI a quelle della persona (prima di sql/71 restano le
differenze di F14.17); smoke test TUTTO OK con e senza sql/71. Rollback
(drop function: editor SQL) riporta policy e funzioni al testo di prima
(confrontato: identico) e si può rieseguire il 71 dopo. Guida titolare
info-tit-21.
Dopo sql/61 (telefoni italiani per Google Ads, ESEGUITO il 03/11, backup pre61, nessun
prerequisito oltre le funzioni Ads): nessuna RPC del sito. Funzione nuova
ads_crm_normalizza_telefono (immutable: +39 ai numeri italiani senza
prefisso, cellulare ^3[0-9]{8,9}$ o fisso ^0[0-9]{5,10}$; gli altri senza
"+" scartati), usata da ads_crm_hash_telefono e dal trigger
ads_crm_registra_nuovo_contatto (tolta la loro copia della regola). Non
toccati: ads_crm_hash_email, ads_crm_export_v2, trigger, procedura_consenso,
sito. Provato sul backup pre59: telefoni dei clienti riconosciuti da 10 a
288 su 309, lead da 1 a 15 su 15, export "nuovi" con telefono da 1 a 16.
Dopo sql/60 (spese insoluti RIBA e solleciti del contabile, ESEGUITO il 04/11, backup pre60,
richiede 47): registra_spese_insoluto_riba; registra_sollecito,
esito_sollecito ed elimina_sollecito ridefinite (anche contabile);
colonne nuove riba_righe.spese_insoluto*.
Dopo sql/257 (storico presidi per tutti i tecnici, richiesta di Erika del
10/11, ESEGUITO l'11/11 dal server MCP (backup pre257, controllo in regola): backup, anteprima in fondo al file,
257-storico-presidi-tutti-tecnici.sql (senza parole di cancellazione, server
MCP), controllo in fondo; richiede 07, 71, 255, tutti in produzione, si ferma
senza; il sito si pubblica prima o dopo): nessuna tabella nuova, nessuna
scrittura nuova, cliente_visibile NON cambia. Policy NUOVE di sola lettura per
ruolo_corrente() = 'tecnico' (anche titolare "come" tecnico):
impianti_lettura_tecnico_tutti (presidi non eliminati dei clienti non
eliminati), sedi_cliente_lettura_tecnico_presidi (sedi dei clienti con
presidi), schede_lettura_tecnico_tutti e manichette_lettura_tecnico_tutti
(storico di quei presidi); funzioni interne cliente_presidi_consultabile e
impianto_presidio_consultabile (security definer, per le policy). clienti:
NESSUNA policy nuova (la riga ha P.IVA, IBAN, banca, PEC, contatti, note
commerciali; i permessi per colonna varrebbero per tutti i ruoli): RPC NUOVA
elenco_clienti_presidi_tecnico() (id, ragione sociale, indirizzo, città,
provincia dei clienti non eliminati con presidi; titolare, capo tecnico,
segreteria, tecnico; 42501 per gli altri). Il riporto (salva_riporto_presidio,
nuovo_intervento_manichetta, registra_scheda_presidio_intervento) e la modifica
dei presidi restano sui clienti visibili (suoi interventi). Nel sito (js/68-
presidi-tecnico.js, caricato prima di js/19): voce 🧯 Presidi nel menu del
tecnico e 'presidi' in PAGINE_RUOLO.tecnico; pagina IN SOLA LETTURA (niente +
Nuovo presidio, Importa, Modifica, Elimina, Sostituito; nota
presidi-tec-nota), nomi dei clienti dalla RPC (hook completaClientiPresidi in
loadPresidi e nomeClientePresidioTecnico in apriSchedaPresidio di js/07),
storico con "👁 Apri" in sola lettura e "Riporta"/"Esegui nuovo controllo"
solo sui clienti visibili (riportaStoricoPresidi, renderPS ed
eseguiNuovoControllo avvolte); RPC tra le letture tenute sul telefono (js/57).
Guida info-tec-24. Prove: sql/257-...-PROVA.sql (solo database di prova,
rollback: tecnico legge presidi, sedi e storico di un cliente senza suoi
interventi, non la riga del cliente né documenti, preventivi, fatture,
contratti, interventi; non scrive presidi né storico; riporto rifiutato;
presidio eliminato escluso; anon niente; titolare "come" tecnico uguale;
rappresentante senza RPC); test/presidi-tecnico.spec.js (Chrome headless,
tecnico a 390 px; PRESIDI_TECNICO_SENZA_SQL=1 dopo il rollback); matrice:
schede_manichette tecnico lettura si; smoke TUTTO OK con e senza sql/257;
rollback provato (schema identico). Senza sql/257: la pagina mostra i clienti
dei suoi interventi con la nota "serve l'aggiornamento", nessun errore (una
chiamata RPC 404).
Dopo sql/255 (storico presidi da Esegui intervento, ESEGUITO il 04/11, backup pre255; policy con alter policy, nessun
prerequisito oltre lo schema del 04/11): registra_scheda_presidio_intervento
(nuova, js/55); salva_riporto_presidio e nuovo_intervento_manichetta
ridefinite (anche il tecnico sui clienti visibili; periodo dalla data della
verifica); funzione semestre_scheda_presidio; policy schede_lettura e
manichette_lettura: il tecnico legge lo storico dei clienti visibili.
Dopo sql/240 (F13.6, ESEGUITO il 04/11, backup pre240, richiede 07 e 30):
nessuna RPC nuova. Policy preventivi_fornitori_allegati_gestione al posto
di "commerciale gestisce allegati fornitore" (titolare/informatico +
commerciale autore con get_mio_utente_id). Colonna
ordini_fornitori.arrivo_previsto_iniziale (la scrive il trigger
trg_ordini_fornitori_arrivo_iniziale alla nascita,
trg_ordini_fornitori_arrivo_iniziale_fisso la rende immutabile; riempita
solo per gli ordini 'ordinato'; vuota = dato non disponibile), js/27.
Dopo sql/59 (IVA N1 e split payment, ESEGUITO il 03/11, richiede 45, 46, 54):
salva_bozza_fattura ridefinita (+ p_split_payment), emetti_nota_credito,
emetti_nota_credito_parziale ed emissione_fattura_interna ridefinite;
colonne nuove fatture_righe.natura_iva, fatture.totale_esente,
fatture.split_payment, clienti.split_payment (scritta dal sito).
Dopo sql/58 (decisioni di Toli del 03/11, ESEGUITO il 03/11, richiede 40, 46, 47):
riporta_presentazione_riba_preparata, imposta_presidi_contratto,
chiudi_recupero_contratto, assegna_rappresentante_cliente (js/45, js/54);
colonne nuove riba_presentazioni.riportata_preparata_* e
clienti_periodicita.recupero_* (le scrivono solo RPC e trigger).
Client pubblico `dbPublic` (portale clienti, js/02-portale-navigazione.js).
Sono gli accessi che le policy RLS per il portale dovranno permettere
(F1.1), sempre filtrati sul cliente del portale (`cliente_id`):
- LETTURE (select): clienti, sedi_cliente, documenti_cliente
  (solo `visibile_cliente=true`), ddt, schede_lavoro, ticket_clienti
  (con join in lettura su ordini_lavoro: data_pianificata, stato,
  fascia_oraria).
- SCRITTURE (insert): documenti_cliente, ticket_clienti, ticket_allegati.
- STORAGE: bucket documenti-clienti (upload e createSignedUrl),
  bucket ticket-allegati (upload).

## Richieste al database: fila e memorie brevi (12/11, nessun SQL)
Produzione sul piano Nano di Supabase (0,5 GB, CPU condivisa): molte
richieste insieme da un browser fermano il gestionale per tutti. Nel sito
(js/01, client `db`, global.fetch = fetchSupabaseInFila → fetchConAgitoCome
→ fetchDatabase di js/57): FILA_DB, al massimo 6 richieste in corso per
scheda del browser verso /rest, /storage, /functions (non /auth; senza rete
niente fila); il posto si libera sempre (risposta, errore, interruzione,
o dopo 30 s); letture identiche in corso nello stesso momento (GET/HEAD e
RPC di sola lettura RPC_SOLA_LETTURA_DB con lo stesso corpo) = una sola
richiesta, ognuno la sua copia (Response.clone); memoria di 60 s delle
tabelle quasi fisse (LETTURE_QUASI_FISSE: subappaltatori, utenti, regole,
festività, catalogo lavorazioni, motore, fornitore_tipologie, mezzi...),
annullata da ogni scrittura della stessa scheda (FILA_DB.scritture: ogni
richiesta non GET tranne firme dei file e RPC di sola lettura). dbPublic
(portale) non passa dalla fila. js/63 commesseDelRecord tiene la promessa
(le fonti dei Collegati la chiedevano 5 volte insieme); js/67
leggiSmistamentoProgetto memoria di 30 s per progetto, annullata dalle
scritture. Regola: una lettura nuova di dati che cambiano poco può entrare
in LETTURE_QUASI_FISSE; una RPC nuova di sola lettura va in
RPC_SOLA_LETTURA_DB (se no conta come scrittura: prudente). Prove:
test/fila-richieste.spec.js (fetch finto lento, in errore, appeso,
interrotto); smoke con SMOKE_CONTA_RICHIESTE=1 (richieste per pagina e
quante insieme, in risultato.json) e SMOKE_RITARDO_MS=150 (database lento).
