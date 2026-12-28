-- Lectures sous la charge (2570_wm_load_reads.sql) : total de la liste du marché égal au nombre d'enchères actives à chaque étape de leur vie,
-- avec et sans filtre ; sans filtre, une page ne lit que ses enchères ; liste des batailles qui lit chaque bataille une fois ; liste des amis
-- écrite sans friendship_json, et égale à elle. Une seule transaction pour tout le fichier (now() figé), sur une base sans enchère.

-- Joueur vérifié, rafale de mises en vente à zéro.
create function pg_temp.player(p_name text, p_balance int default 0) returns uuid language plpgsql as $$
declare u uuid := tests.make_user(p_name, p_balance); begin
  perform wm.set_human_verified(u);
  return u;
end $$;
create function pg_temp.listing(p_seller uuid, p_card uuid) returns uuid language sql as $$
  select (wm.create_auction(p_seller, (wm.grant_copy(p_seller, p_card, false)).id, 10, 60) ->> 'id')::uuid
$$;

-- Le total et hasMore de chaque façon de ne rien filtrer, puis de chaque filtre, contre le décompte des enchères actives.
create function pg_temp.total(p_label text, p_expected int) returns void language plpgsql as $$
declare c record; n int; r jsonb; begin
  assert (select count(*) from public.auctions where status = 'active') = p_expected, p_label || ' : enchères actives';
  for c in select v.*, case when v.sans then null::uuid else k.id end card_id from public.cards k, (values
      (true, null, null::public.rarity[]), (true, '  ', '{}'), (false, null, null), (false, 'total', null), (false, 'total', '{UR}')) v (sans, q, rarity)
    where k.wikipedia_title in ('Total un', 'Total deux') loop
    n := (select count(*) from public.auctions where status = 'active' and (c.card_id is null or card_id = c.card_id)
      and (c.rarity = '{}' or c.rarity is null or snapshot_rarity = any (c.rarity)));
    r := wm.market_list(p_limit => 2, p_q => c.q, p_rarity => c.rarity, p_card_id => c.card_id);
    assert (r ->> 'total')::int = n and (r ->> 'hasMore')::boolean = (n > 2) and jsonb_array_length(r -> 'auctions') = least(n, 2),
      format('%s, %s : %s au lieu de %s', p_label, c, r - 'auctions', n);
  end loop;
  assert wm.check_invariants() = '[]', p_label || ' : ' || wm.check_invariants();
end $$;

do $$ declare s uuid := pg_temp.player('TotalVendeur'); p uuid := pg_temp.player('TotalPart'); b uuid := pg_temp.player('TotalMiseur', 1000);
  ad uuid := tests.make_user('TotalStaff'); c uuid := tests.image_card('Total un'); d uuid := tests.image_card('Total deux'); x uuid[]; begin
  insert into wm.staff (user_id, role) values (ad, 'admin');
  perform pg_temp.total('aucune enchère', 0);
  x := array[pg_temp.listing(s, c), pg_temp.listing(s, c), pg_temp.listing(s, d), pg_temp.listing(s, c), pg_temp.listing(p, c)];
  perform pg_temp.total('mises en vente', 5);
  perform wm.place_bid(b, x[1], 10);
  update public.auctions set end_at = now() - interval '1 minute' where id = any (x[1:2]);
  perform pg_temp.total('mise, puis deux échues non réglées', 5);
  perform wm.settle_auction(x[1]);
  perform pg_temp.total('vendue', 4);
  perform wm.settle_due_auctions(500);
  perform pg_temp.total('invendue', 3);
  perform wm.cancel_auction(s, x[4]);
  perform pg_temp.total('retirée', 2);
  perform wm.admin_card_remove(ad, d, 'Motif de test');
  perform pg_temp.total('carte retirée du jeu', 1);
  perform wm.account_delete(p, 'TotalPart');
  perform pg_temp.total('vendeur supprimé', 0);
end $$;

-- 1 000 enchères actives et leur séquestre. Lignes de public.auctions lues par une page sans filtre : celles de la page, pas les 1 000 (2570) ;
-- avec un filtre, elles y passent toutes, ce qui prouve le compteur. Lignes vivantes seulement : les index gardent celles des fichiers déjà
-- joués, annulés. Index du tri imposé : sur si peu de lignes, tout relire coûterait moins au plan.
do $$ declare s uuid := pg_temp.player('TotalMille'); c uuid := tests.image_card('Total mille'); begin
  with a as (insert into public.auctions (seller_id, card_id, snapshot_rarity, base_amount, listing_base_amount, end_at, created_at)
    select s, c, 'R', 10, 10, now() + interval '1 hour', now() - make_interval(secs => i) from generate_series(1, 1000) i returning id)
  insert into wm.auction_escrow (auction_id, user_card, duration_minutes) select id, jsonb_build_object('id', gen_random_uuid()), 60 from a;
end $$;
analyze public.auctions;
set local enable_seqscan = off;
set local enable_bitmapscan = off;
create function pg_temp.lues() returns bigint language sql volatile as $$
  select pg_stat_get_xact_tuples_returned('public.auctions'::regclass) + pg_stat_get_xact_tuples_fetched('public.auctions'::regclass)
    + (select sum(pg_stat_get_xact_tuples_fetched(indexrelid)) from pg_index where indrelid = 'public.auctions'::regclass)
$$;
do $$ declare n0 bigint; n1 bigint; n2 bigint; r jsonb; begin
  n0 := pg_temp.lues();
  r := wm.market_list();
  n1 := pg_temp.lues();
  assert r - 'auctions' = '{"hasMore": true, "total": 1000}' and jsonb_array_length(r -> 'auctions') = 50, (r - 'auctions')::text;
  assert wm.market_list(p_rarity => '{R}') = r, 'filtre qui garde tout';
  n2 := pg_temp.lues();
  assert n2 - n1 >= 1000, 'compteur de lectures : ' || (n2 - n1);
  assert n1 - n0 < 300, format('%s lectures de public.auctions pour une page de 50 : le total recompte les enchères actives', n1 - n0);
end $$;

-- Le vacuum du séquestre suit les règlements : sans lui, son décompte ralentirait comme celui des enchères.
do $$ begin
  assert (select reloptions from pg_class where oid = 'wm.auction_escrow'::regclass) = '{autovacuum_vacuum_scale_factor=0.01}', 'réglage du vacuum';
end $$;

-- Chaque bataille close passe une fois par battle_json, et non une fois par usage de son résultat.
set local track_functions = 'all';
do $$ declare a uuid := tests.make_user('Bataille1'); b uuid := tests.make_user('Bataille2'); f constant oid := 'wm.battle_json'::regproc; n0 bigint; d jsonb; begin
  insert into public.battles (challenger_id, opponent_id, winner_id, status, game_state) select a, b, a, 'completed',
    jsonb_build_object('players', jsonb_build_object(a::text, '{"currentHp": 5, "maxHp": 10}'::jsonb, b::text, '{"currentHp": 0, "maxHp": 10}'::jsonb))
    from generate_series(1, 4);
  n0 := coalesce(pg_stat_get_xact_function_calls(f), 0);
  d := wm.battles_list(a, null);
  assert pg_stat_get_xact_function_calls(f) - n0 = 4, format('%s appels de battle_json pour 4 batailles', pg_stat_get_xact_function_calls(f) - n0);
  assert (select count(*) = 4 and bool_and(x -> 'summary' = '{"my_hp": 5, "my_max": 10, "their_hp": 0, "their_max": 10}')
    from jsonb_array_elements(d -> 'battles') x), d::text;
end $$;

-- friends_list a son propre corps : chaque ligne reste celle de friendship_json, que la liste n'appelle plus. 16 amitiés : dans les deux sens,
-- acceptée ou en attente, profil public ou privé, présence montrée ou masquée ; guilde et PRO mêlés, dates à égalité deux par deux.
do $$ declare moi uuid := tests.make_user('AmiMoi'); f constant oid := 'wm.friendship_json'::regproc; g uuid; n0 bigint; d jsonb; begin
  create temp table ami on commit drop as select i, tests.make_user('Ami' || i) u from generate_series(0, 15) i;
  update public.profiles p set is_public = i & 4 = 0, is_pro = i % 5 = 0, last_seen_at = now() - make_interval(mins => i) from ami where p.id = u;
  insert into wm.user_prefs (user_id, hide_presence) select u, i & 8 > 0 from ami
    on conflict (user_id) do update set hide_presence = excluded.hide_presence;
  insert into public.guilds (name, leader_id) values ('Guilde des amis', moi) returning id into g;
  insert into public.guild_members (guild_id, user_id, role) select g, u, 'member' from ami where i % 3 = 0;
  insert into public.friendships (requester_id, addressee_id, status, created_at) select case when i & 1 = 0 then moi else u end,
    case when i & 1 = 0 then u else moi end, (case when i & 2 = 0 then 'accepted' else 'pending' end)::public.friendship_status,
    now() - make_interval(hours => i / 2) from ami;
  n0 := coalesce(pg_stat_get_xact_function_calls(f), 0);
  d := wm.friends_list(moi) -> 'friendships';
  assert coalesce(pg_stat_get_xact_function_calls(f), 0) = n0, format('%s appels de friendship_json par la liste des amis',
    pg_stat_get_xact_function_calls(f) - n0);
  assert d = (select jsonb_agg(wm.friendship_json(x) order by x.created_at desc, x.id) from public.friendships x), 'lignes : ' || d::text;
  assert pg_stat_get_xact_function_calls(f) - n0 = 16, 'compteur d''appels';
end $$;
