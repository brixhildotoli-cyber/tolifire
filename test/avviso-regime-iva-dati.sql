-- F23.7 dati di prova (tutti FINTI) per test/avviso-regime-iva.spec.js: SOLO in una copia f237_... del database
-- locale, come supabase_admin. Clienti «F237 ...», schede approvate, fatture salvate ed emesse dalle funzioni del
-- sito come segreteria (fatture e importi non toccati a mano). Casi: inversione contabile per un cliente ordinario
-- (rc_ordinario) e per un privato senza partita IVA (rc_privato), cliente in reverse charge con la fattura con IVA
-- (rc_con_iva) e coerente (rc_giusto), split payment del cliente non in fattura (split_no) e in fattura non nel
-- cliente (split_si), condominio senza ritenuta (condo_senza), ritenuta per un cliente poi tolto da condominio
-- (condo_rit), cliente in procedura (procedura), fattura in regola (regolare), bozza da provare nella maschera (bozza).
begin;
insert into public.clienti (ragione_sociale, piva, codice_fiscale, codice_sdi, indirizzo_fattura, cap_fattura, citta_fattura, provincia_fattura,
                            modalita_pagamento, tipo_cliente, split_payment, reverse_charge, natura_reverse_charge, condominio_ritenuta, in_procedura) values
  ('F237 Ordinario Srl',   '00000002014', null, 'ABC1234', 'Via Uno 1', '56100', 'Pisa', 'PI', 'bonifico_30', 'azienda', false, false, null, false, false),
  ('F237 Rossi Mario',     null, 'RSSMRA80A01G702X', '0000000', 'Via Due 2', '56100', 'Pisa', 'PI', 'bonifico_30', 'privato', false, false, null, false, false),
  ('F237 Edile Srl',       '00000002022', null, 'ABC1234', 'Via Tre 3', '56100', 'Pisa', 'PI', 'bonifico_60', 'impresa_appaltatrice', false, true, 'N6.7', false, false),
  ('F237 Comune di Prova', '00000002030', null, 'UFAB12', 'Piazza Quattro 4', '56100', 'Pisa', 'PI', 'bonifico_30', 'ente_pubblico', true, false, null, false, false),
  ('F237 Ditta Srl',       '00000002048', null, 'ABC1234', 'Via Cinque 5', '56100', 'Pisa', 'PI', 'bonifico_30', 'azienda', false, false, null, false, false),
  ('F237 Condominio Uno',  null, '90000002011', '0000000', 'Via Sei 6', '56100', 'Pisa', 'PI', 'bonifico_30', null, false, false, null, true, false),
  ('F237 Condominio Due',  null, '90000002029', '0000000', 'Via Sette 7', '56100', 'Pisa', 'PI', 'bonifico_30', null, false, false, null, true, false),
  ('F237 Procedura Srl',   '00000002055', null, 'ABC1234', 'Via Otto 8', '56100', 'Pisa', 'PI', 'bonifico_30', 'azienda', false, false, null, false, true),
  ('F237 Regolare Srl',    '00000002063', null, 'ABC1234', 'Via Nove 9', '56100', 'Pisa', 'PI', 'bonifico_30', 'azienda', false, false, null, false, false);
create table public.f237_schede (nome text, cliente text, scheda uuid default gen_random_uuid(), righe jsonb, split boolean, fiscali jsonb, emetti boolean default true);
insert into public.f237_schede (nome, cliente, righe, split, fiscali, emetti) values
  ('rc_ordinario', 'F237 Ordinario Srl',   '[{"descrizione":"Installazione impianto rilevazione incendi","quantita":1,"prezzo_unitario":5000,"natura_iva":"N6.7"}]', false, null, true),
  ('rc_privato',   'F237 Rossi Mario',     '[{"descrizione":"Posa porta REI in abitazione","quantita":1,"prezzo_unitario":900,"natura_iva":"N6.3"}]', false, null, true),
  ('rc_con_iva',   'F237 Edile Srl',       '[{"descrizione":"Compartimentazione REI in subappalto","quantita":1,"prezzo_unitario":3000}]', false, null, true),
  ('rc_giusto',    'F237 Edile Srl',       '[{"descrizione":"Impianto idranti in subappalto","quantita":1,"prezzo_unitario":4000,"natura_iva":"N6.7"}]', false, null, true),
  ('split_no',     'F237 Comune di Prova', '[{"descrizione":"Manutenzione ordinaria estintori scuola","quantita":10,"prezzo_unitario":15}]', false, null, true),
  ('split_si',     'F237 Ditta Srl',       '[{"descrizione":"Manutenzione ordinaria estintori","quantita":8,"prezzo_unitario":15}]', true, null, true),
  ('condo_senza',  'F237 Condominio Uno',  '[{"descrizione":"Manutenzione impianto antincendio condominiale","quantita":1,"prezzo_unitario":1200}]', false, '{"ritenuta_condominio":false}', true),
  ('condo_rit',    'F237 Condominio Due',  '[{"descrizione":"Manutenzione naspi condominiali","quantita":1,"prezzo_unitario":800}]', false, '{"ritenuta_condominio":true}', true),
  ('procedura',    'F237 Procedura Srl',   '[{"descrizione":"Ricarica estintori","quantita":5,"prezzo_unitario":20}]', false, null, true),
  ('regolare',     'F237 Regolare Srl',    '[{"descrizione":"Manutenzione ordinaria estintori — semestrale","quantita":12,"prezzo_unitario":15}]', false, null, true),
  ('bozza',        'F237 Ordinario Srl',   '[{"descrizione":"Sostituzione maniglione antipanico","quantita":1,"prezzo_unitario":180}]', false, null, false);
insert into public.schede_lavoro (id, tecnico_id, cliente_id, data_intervento, stato)
  select s.scheda, (select id from public.utenti where ruolo = 'tecnico' and attivo order by nome limit 1), c.id, current_date - 3, 'approvata'
    from public.f237_schede s join public.clienti c on c.ragione_sociale = s.cliente;
commit;
begin;
create or replace function pg_temp.entra(p_ruolo text) returns void language plpgsql as $f$
declare v uuid := (select id from public.utenti where ruolo = p_ruolo and attivo order by nome, id limit 1); begin
  perform set_config('request.jwt.claims', json_build_object('sub', v, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v::text, true); perform set_config('request.headers', '', true); set local role authenticated; end $f$;
grant select on public.f237_schede to authenticated;
select pg_temp.entra('segreteria');
select public.salva_bozza_fattura(null, s.scheda, 22, null, s.righe, s.split, s.fiscali) from public.f237_schede s order by s.nome;
select public.emetti_fattura(f.id, null, null, null) from public.fatture f join public.f237_schede s on s.scheda = f.scheda_lavoro_id
 where s.emetti order by s.nome;
reset role;
revoke select on public.f237_schede from authenticated;
commit;
-- dopo l'emissione il Condominio Due non è più segnato condominio (scheda cambiata dopo): ritenuta su chi non è condominio
update public.clienti set condominio_ritenuta = false where ragione_sociale = 'F237 Condominio Due';
-- controllo
select s.nome, f.numero, f.stato, f.split_payment, f.totale, f.ritenuta_importo,
       (select string_agg(distinct r.natura_iva, ',') from public.fatture_righe r where r.fattura_id = f.id) as nature
  from public.f237_schede s join public.fatture f on f.scheda_lavoro_id = s.scheda order by 1;
