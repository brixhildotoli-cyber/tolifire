-- F23.6 dati di prova (tutti FINTI) per test/export-aruba.spec.js: SOLO in una copia f236_... del database locale,
-- come supabase_admin. Clienti «F236 ...», schede approvate, fatture emesse dalle funzioni del sito come segreteria:
-- ordinaria 22% (normale), split payment con una riga N1 (n1split), inversione contabile N6.7 (reverse), condominio con
-- ritenuta (condo), cliente senza codice destinatario né PEC (senza), fattura stornata con la nota di credito (nc).
begin;
update public.impostazioni set iban_azienda = 'IT60X0542811101000000123456', banca_azienda = 'Banca di Prova F236';
insert into public.clienti (ragione_sociale, piva, codice_fiscale, codice_sdi, pec, indirizzo_fattura, cap_fattura, citta_fattura, provincia_fattura, modalita_pagamento, split_payment, condominio_ritenuta) values
  ('F236 Normale Srl',     '00000001016', null, 'ABC1234', null, 'Via Uno 1', '56100', 'Pisa', 'PI', 'bonifico_30', false, false),
  ('F236 Comune di Prova', '00000001024', null, 'UFAB12',  null, 'Piazza Due 2', '56100', 'Pisa', 'PI', 'bonifico_30', true, false),
  ('F236 Edile Srl',       '00000001032', null, null, 'prova-f236@pec.esempio.it', 'Via Tre 3', '56100', 'Pisa', 'PI', 'bonifico_60', false, false),
  ('F236 Condominio',      null, '90000001066', '0000000', null, 'Via Sette 7', '56100', 'Pisa', 'PI', 'bonifico_30', false, true),
  ('F236 Senza Codice Srl','00000001057', null, null, null, 'Via Cinque 5', '56100', 'Pisa', 'PI', 'bonifico_30', false, false);
create table public.f236_schede (nome text, cliente text, scheda uuid default gen_random_uuid(), iva numeric, righe jsonb, fiscali jsonb);
insert into public.f236_schede (nome, cliente, iva, righe, fiscali) values
  ('normale', 'F236 Normale Srl', 22, '[{"descrizione":"Manutenzione ordinaria estintori — semestrale","quantita":12,"unita_misura":"pz","prezzo_unitario":15.5,"sconto_perc":10}]', null),
  ('nc',      'F236 Normale Srl', 22, '[{"descrizione":"Sostituzione maniglione antipanico porta REI","quantita":1,"prezzo_unitario":180}]', null),
  ('n1split', 'F236 Comune di Prova', 22, '[{"descrizione":"Manutenzione impianto idranti scuola","quantita":1,"prezzo_unitario":1000},{"descrizione":"Diritti di segreteria anticipati per conto del cliente","quantita":1,"prezzo_unitario":50,"natura_iva":"N1"}]', null),
  ('reverse', 'F236 Edile Srl', 22, '[{"descrizione":"Installazione impianto rilevazione incendi in subappalto","quantita":1,"prezzo_unitario":10000,"natura_iva":"N6.7"}]', null),
  ('condo',   'F236 Condominio', 22, '[{"descrizione":"Manutenzione impianto antincendio condominiale","quantita":1,"prezzo_unitario":2000}]', '{"ritenuta_condominio":true}'),
  ('senza',   'F236 Senza Codice Srl', 22, '[{"descrizione":"Ricarica estintori","quantita":5,"prezzo_unitario":20}]', null);
insert into public.schede_lavoro (id, tecnico_id, cliente_id, data_intervento, stato)
  select s.scheda, (select id from public.utenti where ruolo = 'tecnico' and attivo order by nome limit 1), c.id, current_date - 3, 'approvata'
    from public.f236_schede s join public.clienti c on c.ragione_sociale = s.cliente;
commit;
begin;
create or replace function pg_temp.entra(p_ruolo text) returns void language plpgsql as $f$
declare v uuid := (select id from public.utenti where ruolo = p_ruolo and attivo order by nome, id limit 1); begin
  perform set_config('request.jwt.claims', json_build_object('sub', v, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v::text, true); perform set_config('request.headers', '', true); set local role authenticated; end $f$;
grant select on public.f236_schede to authenticated;
select pg_temp.entra('segreteria');
select public.salva_bozza_fattura(null, s.scheda, s.iva, null, s.righe, null, s.fiscali) from public.f236_schede s order by s.nome;
select public.emetti_fattura(f.id, null, null, null) from public.fatture f join public.f236_schede s on s.scheda = f.scheda_lavoro_id where f.tipo_documento = 'fattura' order by s.nome;
select public.emetti_nota_credito(f.id, null, 'F236 storno di prova: maniglione non installato') from public.fatture f join public.f236_schede s on s.scheda = f.scheda_lavoro_id where s.nome = 'nc' and f.tipo_documento = 'fattura';
reset role;
revoke select on public.f236_schede from authenticated;
commit;
-- fattura d'anticipo già presente nella copia (cliente senza dati di fatturazione): dati del cliente FINTI nella
-- fotografia, trigger spenti, così l'XML d'anticipo si può provare
set session_replication_role = replica;
update public.fatture set snap_indirizzo = 'Via Nove 9', snap_cap = '56100', snap_citta = 'Pisa', snap_codice_sdi = 'ANT1234',
       snap_piva = coalesce(nullif(snap_piva, ''), '00000001081')
 where origine = 'anticipo' and stato = 'emessa' and coalesce(snap_indirizzo, '') = '';
set session_replication_role = origin;
-- controllo
select s.nome, f.numero, f.tipo_documento, f.stato, f.split_payment, f.totale, f.ritenuta_importo, f.totale_esente from public.f236_schede s join public.fatture f on f.scheda_lavoro_id = s.scheda order by 1;
