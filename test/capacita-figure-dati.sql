-- F25.2 — dati di prova per test/capacita-figure.spec.js (SOLO su una copia f2502_... del database locale con
-- sql/385 e il suo -REGISTRO-CANCELLAZIONI; come supabase_admin). Nei 2 mesi chiusi più recenti:
--   - Segreteria al 10% (14,5 h): 70 fatture «PROVA F25.2» al mese (17,5 h) → oltre l'85% per 2 mesi;
--   - Service: un tecnico al 10% (14,5 h), gli altri tecnici «non conta»; 2 buoni da 8 ore al mese → oltre;
--   - una fattura da 300.000 € il mese scorso: la crescita del fatturato paga la Segreteria (16.000 €).
-- La copia si butta dopo la prova.
set session_replication_role = replica;
do $dati$
declare
  m1 date := (date_trunc('month', (now() at time zone 'Europe/Rome')::date) - interval '1 month')::date;
  m2 date := (date_trunc('month', (now() at time zone 'Europe/Rome')::date) - interval '2 months')::date;
  cli uuid := (select id from public.clienti order by id limit 1);
  tec uuid := (select id from public.utenti where ruolo = 'tecnico' and attivo order by id limit 1);
begin
  if to_regclass('public.capacita_persone') is null then raise exception 'Nella copia manca sql/385'; end if;
  if cli is null or tec is null then raise exception 'Servono un cliente e un tecnico attivo'; end if;
  insert into public.capacita_persone (utente_id, figura, percentuale, nota)
  select id, null, 10, 'PROVA F25.2' from public.utenti where ruolo = 'segreteria' and attivo;
  insert into public.capacita_persone (utente_id, figura, percentuale, nota)
  select id, case when id = tec then 'service' else 'nessuna' end, 10, 'PROVA F25.2' from public.utenti where ruolo = 'tecnico' and attivo;
  insert into public.fatture (numero, anno, progressivo, cliente_id, tipo_documento, stato, data_emissione, totale_imponibile, split_payment, note)
  select 'PROVA-F252-' || k, 2099, 950000 + k, cli, 'fattura', 'emessa', case when k <= 70 then m1 else m2 end + 3, 0, false, 'PROVA F25.2'
    from generate_series(1, 140) k;
  insert into public.fatture (numero, anno, progressivo, cliente_id, tipo_documento, stato, data_emissione, totale_imponibile, split_payment, note)
  values ('PROVA-F252-GRANDE', 2099, 950999, cli, 'fattura', 'emessa', m1 + 5, 300000, false, 'PROVA F25.2');
  insert into public.schede_lavoro (tecnico_id, cliente_id, data_intervento, ora_inizio, ora_fine, stato, note_interne)
  values (tec, cli, m1 + 2, '08:00', '16:00', 'firmata', 'PROVA F25.2'), (tec, cli, m1 + 3, '08:00', '16:00', 'firmata', 'PROVA F25.2'),
         (tec, cli, m2 + 2, '08:00', '16:00', 'firmata', 'PROVA F25.2'), (tec, cli, m2 + 3, '08:00', '16:00', 'firmata', 'PROVA F25.2');
end
$dati$;
