-- F25.1 (sql/384) — dati di prova delle rese dai giornali. SOLO su una copia del database (f2501_...),
-- come supabase_admin, DOPO sql/104 e sql/384. Lo usa test/rese-dai-giornali.spec.js (e lo stesso blocco è in
-- sql/384-rese-dai-giornali-PROVA.sql). Trigger spenti solo per commesse, giornali e ore (session_replication_role).
--  - resa «Porte e portoni REI» 3 pz al giorno con 2 persone (fonte titolare, versione 1);
--  - commesse 2026-001..005 con la lavorazione «Porte e portoni REI» (pz), ore confermate a 8 ore la giornata:
--      001  8 pz, 40 h, 3 giornali (resa 3,2)   002 10 pz, 48 h, 3 giornali (3,33)
--      003  8 pz, 32 h, 2 giornali (4,0)        004  8 pz, 40 h, 2 giornali (3,2)  ← in corso finché la prova non la finisce
--      005 10 pz, 16 h, 1 giornale (10: fuori ±50% della mediana, scartata)
--    più un giornale DA CONFERMARE sulla 001 (60 h) che non conta;
--    con la 004 finita: 10 giornali, resa reale 34 pz × 2 × 8 / 160 h = 3,4;
--  - resa «Cartellonistica» 20 pz al giorno con 1 persona: 2 commesse (rara), 3 giornali, 60 pz in 16 h → 30;
--  - resa «Progettazione» a corpo 0,5 al giorno con 1 persona: 1 commessa, 16 h → 0,5 (uguale: niente proposta).
-- Il primo giornale è di 90 giorni fa (più di 2 mesi).
set session_replication_role = replica;
do $dati$
declare
  t1 uuid := (select id from public.utenti where ruolo = 'tecnico' and attivo order by id limit 1);
  t2 uuid := (select id from public.utenti where ruolo = 'tecnico' and attivo order by id offset 1 limit 1);
  d0 date := (now() at time zone 'Europe/Rome')::date - 90;
  c record;
  l uuid;
  g uuid;
  -- commessa, quantità, ore per giornale (2 tecnici, metà ciascuno)
  porte jsonb := '[["2026-001", 8, [16,16,8]], ["2026-002", 10, [16,16,16]], ["2026-003", 8, [16,16]],
                   ["2026-004", 8, [24,16]], ["2026-005", 10, [16]]]';
  x jsonb;
  h jsonb;
  n integer;
begin
  if t1 is null or t2 is null then raise exception 'Servono 2 tecnici attivi'; end if;
  insert into public.rese (lavorazione_codice, descrizione, unita_misura, quantita_giorno, persone, fonte)
  values ('porte_rei', null, 'pz', 3, 2, 'titolare'),
         ('cartellonistica', null, 'pz', 20, 1, 'capo_tecnico'),
         ('progettazione', null, 'a corpo', 0.5, 1, 'titolare');

  for x in select * from jsonb_array_elements(porte) loop
    select id into c from public.commesse where codice = x ->> 0;
    if not found then raise exception 'Manca la commessa %', x ->> 0; end if;
    insert into public.commesse_lavorazioni (commessa_id, ordine, nome, unita_misura, quantita, ore_stimate)
    values (c.id, 1, 'Porte e portoni REI', 'pz', (x ->> 1)::numeric, null) returning id into l;
    n := 0;
    for h in select * from jsonb_array_elements(x -> 2) loop
      insert into public.commesse_giornale (commessa_id, giorno, lavori_fatti, stato)
      values (c.id, d0 + n * 3 + (substr(x ->> 0, 8, 1))::integer, 'PROVA F25.1 posa porte', 'confermato') returning id into g;
      insert into public.commesse_giornale_ore (giornale_id, commessa_id, giorno, utente_id, persone, lavorazione_id, ore)
      select g, c.id, d0 + n * 3 + (substr(x ->> 0, 8, 1))::integer, u, 1, l, (h #>> '{}')::numeric / 2
        from unnest(array[t1, t2]) u;
      n := n + 1;
    end loop;
    update public.commesse set stato = case when x ->> 0 = '2026-004' then 'in_corso'
                                            when x ->> 0 = '2026-005' then 'chiusa' else 'fine_lavori' end
     where id = c.id;
    if x ->> 0 = '2026-001' then
      insert into public.commesse_giornale (commessa_id, giorno, lavori_fatti, stato)
      values (c.id, d0 + 30, 'PROVA F25.1 da confermare', 'da_confermare') returning id into g;
      insert into public.commesse_giornale_ore (giornale_id, commessa_id, giorno, utente_id, persone, lavorazione_id, ore, da_confermare)
      select g, c.id, d0 + 30, u, 1, l, 24, true from unnest(array[t1, t2]) u;
    end if;
  end loop;

  -- Cartellonistica: 2026-006 (2 giornali, 40 pz, 10 h) e 2026-007 (1 giornale, 20 pz, 6 h)
  for x in select * from jsonb_array_elements('[["2026-006", 40, [6,4]], ["2026-007", 20, [6]]]'::jsonb) loop
    select id into c from public.commesse where codice = x ->> 0;
    insert into public.commesse_lavorazioni (commessa_id, ordine, nome, unita_misura, quantita)
    values (c.id, 1, 'Cartellonistica', 'pz', (x ->> 1)::numeric) returning id into l;
    n := 0;
    for h in select * from jsonb_array_elements(x -> 2) loop
      select id into g from public.commesse_giornale where commessa_id = c.id and giorno = d0 + 40 + n;
      if g is null then
        insert into public.commesse_giornale (commessa_id, giorno, lavori_fatti, stato)
        values (c.id, d0 + 40 + n, 'PROVA F25.1 cartelli', 'confermato') returning id into g;
      end if;
      insert into public.commesse_giornale_ore (giornale_id, commessa_id, giorno, utente_id, persone, lavorazione_id, ore)
      values (g, c.id, d0 + 40 + n, t1, 1, l, (h #>> '{}')::numeric);
      n := n + 1;
    end loop;
    update public.commesse set stato = 'chiusa' where id = c.id;
  end loop;

  -- Progettazione a corpo sulla 2026-007: quantità 3 (conta 1 lavoro), 16 h in 2 giornali
  select id into c from public.commesse where codice = '2026-007';
  insert into public.commesse_lavorazioni (commessa_id, ordine, nome, unita_misura, quantita)
  values (c.id, 2, 'Progettazione', 'a corpo', 3) returning id into l;
  for n in 0..1 loop
    select id into g from public.commesse_giornale where commessa_id = c.id and giorno = d0 + 50 + n;
    if g is null then
      insert into public.commesse_giornale (commessa_id, giorno, lavori_fatti, stato)
      values (c.id, d0 + 50 + n, 'PROVA F25.1 progetto', 'confermato') returning id into g;
    end if;
    insert into public.commesse_giornale_ore (giornale_id, commessa_id, giorno, utente_id, persone, lavorazione_id, ore)
    values (g, c.id, d0 + 50 + n, t1, 1, l, 8);
  end loop;
end
$dati$;
set session_replication_role = origin;
