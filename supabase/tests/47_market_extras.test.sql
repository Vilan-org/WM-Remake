-- Marché et catalogue enrichis (2460_wm_market_extras.sql, M6c Task 22, O6) : avatars du vendeur, du meneur et des miseurs (auction_json,
-- auction_detail) ; total réservé des onglets du joueur (market_mine_lists) ; fenêtre des ventes du résumé (card_sales_summary) ; décompte
-- par rareté et total de la liste de souhaits et de « Pas encore à moi » (cards_list, par cards_page). Une seule transaction pour tout le
-- fichier (now() figé) ; chaque bloc crée ses joueurs et ses cartes ; le pool et check_invariants sont globaux : comparés à catalog_stats.

create function pg_temp.inv(p_label text) returns void language plpgsql as $$ begin
  assert wm.check_invariants() = '[]'::jsonb, p_label || ' : ' || wm.check_invariants()::text;
end $$;

create function pg_temp.player(p_name text, p_balance int default 0) returns uuid language plpgsql as $$
declare u uuid := tests.make_user(p_name, p_balance); begin
  perform wm.set_human_verified(u);
  return u;
end $$;

-- Carte du catalogue au titre unique ; p_pool : ajoutée au pool de tirage (catalog_stats suit).
create function pg_temp.card(p_title text, p_rarity public.rarity default 'R', p_pool boolean default false) returns uuid language plpgsql as $$
declare c uuid; begin
  insert into public.cards (wikipedia_title, wikipedia_url, rarity, atk, def, category)
  values (p_title, 'https://fr.wikipedia.org/wiki/' || replace(p_title, ' ', '_'), p_rarity, 100, 100, 'Catégorie O6') returning id into c;
  if p_pool then
    perform wm.pool_add(c, p_rarity);
  end if;
  return c;
end $$;

create function pg_temp.copy(p_uid uuid, p_card uuid, p_shiny boolean default false) returns uuid language sql as $$
  select (wm.grant_copy(p_uid, p_card, p_shiny)).id
$$;

-- Mise en vente d'une copie neuve ; compteur de rafale remis à zéro (sinon la 5e de la fenêtre retirerait la vérification, P3).
create function pg_temp.listing(p_seller uuid, p_card uuid, p_base int default 100) returns uuid language plpgsql as $$
declare a uuid := (wm.create_auction(p_seller, pg_temp.copy(p_seller, p_card), p_base, 60) ->> 'id')::uuid; begin
  update wm.user_state set list_window_count = 0 where user_id = p_seller;
  return a;
end $$;

create function pg_temp.bid(p_uid uuid, p_auction uuid, p_amount int) returns void language plpgsql as $$ begin
  perform wm.place_bid(p_uid, p_auction, p_amount);
  update wm.user_state set bid_window_count = 0 where user_id = p_uid;
end $$;

select pg_temp.inv('début de 47');

-- Rejeu de 1520 (cards_list, cards_overlay redéfinie en 1850), 1640 (lectures du marché, aucune redéfinie ailleurs) et 1850, puis de 2460
-- deux fois (M5b-18, R-num) : la suite exerce les corps de l'ordre lexical. 1600 (auction_json) n'est pas rejouée : elle définit aussi
-- check_invariants, place_bid et d'autres que des migrations suivantes redéfinissent ; 2460 en reprend auction_json, sa seule définition.
\ir ../migrations/1520_wm_catalog_pages.sql
\ir ../migrations/1640_wm_market_read.sql
\ir ../migrations/1850_wm_catalog_friends.sql
\ir ../migrations/2460_wm_market_extras.sql
\ir ../migrations/2460_wm_market_extras.sql
do $$ begin
  assert (select array_agg(format('%s:%s:%s:%s', proname, prosecdef, provolatile, proconfig) order by proname)
    from pg_proc where pronamespace = 'wm'::regnamespace
      and proname in ('auction_json', 'market_mine_lists', 'auction_detail', 'card_sales_summary', 'cards_list'))
    = array['auction_detail:t:v:{"search_path=\"\""}', 'auction_json:t:s:{"search_path=\"\""}', 'card_sales_summary:t:v:{"search_path=\"\""}',
      'cards_list:t:v:{"search_path=\"\""}', 'market_mine_lists:t:s:{"search_path=\"\""}'], 'réglages des fonctions redéfinies';
  assert not exists (select from pg_proc p where p.pronamespace = 'wm'::regnamespace
      and p.proname in ('auction_json', 'market_mine_lists', 'auction_detail', 'card_sales_summary', 'cards_list')
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')
        or not has_function_privilege('service_role', p.oid, 'execute'))), 'droits';
end $$;

-- Avatars : vendeur et meneur dans l'objet Auction (liste, onglets, détail) ; chaque miseur dans l'historique du détail ; sans image, null.
do $$ declare s uuid := pg_temp.player('AvaVendeur'); a uuid := pg_temp.player('AvaMiseA', 1000); b uuid := pg_temp.player('AvaMiseB', 1000);
  x uuid; j jsonb; d jsonb; begin
  update public.profiles set avatar_url = case id when s then 'https://upload.wikimedia.org/s.png' when b then 'https://upload.wikimedia.org/b.png' end
  where id in (s, b);
  x := pg_temp.listing(s, pg_temp.card('Avatars O6'));
  j := (select wm.auction_json(r) from public.auctions r where id = x);
  assert j -> 'seller' = jsonb_build_object('id', s, 'username', 'AvaVendeur', 'avatar_url', 'https://upload.wikimedia.org/s.png')
    and j -> 'current_bidder' = 'null', 'sans mise : ' || j::text;
  perform pg_temp.bid(a, x, 100);
  perform pg_temp.bid(b, x, 110);
  j := (select wm.auction_json(r) from public.auctions r where id = x);
  assert j -> 'current_bidder' = jsonb_build_object('username', 'AvaMiseB', 'avatar_url', 'https://upload.wikimedia.org/b.png'), j::text;
  d := wm.auction_detail(x);
  assert d -> 'auction' = j, 'objet du détail';
  assert jsonb_path_query_array(d -> 'bids', '$[*].bidder') = jsonb_build_array(
      jsonb_build_object('username', 'AvaMiseB', 'avatar_url', 'https://upload.wikimedia.org/b.png'),
      jsonb_build_object('username', 'AvaMiseA', 'avatar_url', null)), 'miseurs : ' || (d -> 'bids')::text;
  assert (select bool_and((select array_agg(k order by k collate "C") from jsonb_object_keys(e) k) = '{amount,bidder,created_at,placed_at}')
    from jsonb_array_elements(d -> 'bids') e), 'clés d''une mise';
  -- Liste partagée et onglets : le même objet.
  assert (select bool_and(e -> 'seller' ? 'avatar_url') from jsonb_array_elements(wm.market_list(1, 50, 'recent', 'Avatars O6') -> 'auctions') e)
    and wm.market_mine_lists(b) #> '{bidding,0,current_bidder,avatar_url}' = '"https://upload.wikimedia.org/b.png"', 'liste et onglets';
  perform pg_temp.inv('avatars');
end $$;

-- Réservé : mes mises en tête des enchères actives (débitées), toutes pages ; ni la mise surenchérie (rendue) ni la vente gagnée (réglée).
do $$ declare s uuid := pg_temp.player('ResVendeur'); me uuid := pg_temp.player('ResMoi', 1000); r uuid := pg_temp.player('ResRival', 1000);
  c uuid := pg_temp.card('Réservé O6'); x uuid; y uuid; z uuid; w uuid; begin
  assert wm.market_mine_lists(me) -> 'reserved' = '0', 'aucune mise';
  x := pg_temp.listing(s, c); y := pg_temp.listing(s, c); z := pg_temp.listing(s, c); w := pg_temp.listing(s, c);
  perform pg_temp.bid(me, x, 100);
  perform pg_temp.bid(me, y, 130);
  perform pg_temp.bid(me, z, 100);
  perform pg_temp.bid(r, z, 110);
  perform pg_temp.bid(me, w, 100);
  update public.auctions set end_at = now() - interval '1 second' where id = w;
  perform wm.settle_auction(w);
  -- 1000 − 100 − 130 − 100 = 670 : les deux mises en tête, la surenchérie rendue, la gagnée versée au vendeur.
  assert (select wikibidous_balance from public.profiles where id = me) = 670, 'solde';
  assert wm.market_mine_lists(me) -> 'reserved' = '230' and wm.market_mine_lists(me, 2) -> 'reserved' = '230', 'réservé, page 1 et 2';
  assert wm.market_mine_lists(me) - 'reserved' = (select jsonb_object_agg(k, v) from jsonb_each(wm.market_mine_lists(me)) e (k, v)
    where k <> 'reserved'), 'reste de la réponse';
  assert wm.market_mine_lists(r) -> 'reserved' = '110', 'réservé du rival';
  perform pg_temp.inv('réservé');
end $$;

-- Résumé : window = sales_summary_window, et count ne la dépasse jamais.
do $$ declare s uuid := pg_temp.player('FenVendeur'); w uuid := pg_temp.player('FenGagnant'); c uuid := pg_temp.card('Fenêtre O6'); begin
  insert into public.auctions (seller_id, card_id, user_card_id, snapshot_rarity, base_amount, listing_base_amount, current_bid,
    current_bidder_id, bids_count, final_price, status, end_at, created_at, settled_at, winner_id)
  select s, c, gen_random_uuid(), 'R', 10, 10, p, w, 1, p, 'settled_sold', now() - interval '1 hour', now() - interval '2 hours',
    now() - make_interval(mins => p), w
  from unnest(array[10, 20, 30]) p;
  assert wm.card_sales_summary(c) = '{"window": 200, "summary": {"R": {"average": 20, "count": 3}}}', wm.card_sales_summary(c)::text;
  update wm.config set value = '2' where key = 'sales_summary_window';
  -- Les deux plus récentes (10 et 20 : settled_at le plus proche).
  assert wm.card_sales_summary(c) = '{"window": 2, "summary": {"R": {"average": 15, "count": 2}}}', wm.card_sales_summary(c)::text;
  update wm.config set value = '200' where key = 'sales_summary_window';
  assert wm.card_sales_summary(pg_temp.card('Fenêtre vide O6')) = '{"window": 200, "summary": {}}', 'sans vente';
end $$;

-- Liste de souhaits : rarityCounts de la liste, toutes raretés (filtre de rareté ou non), total des raretés demandées ; hors pool exclue.
do $$ declare me uuid := pg_temp.player('SouhaitMoi'); l uuid := pg_temp.card('Souhait L O6', 'L', true); r1 uuid := pg_temp.card('Souhait R1 O6', 'R', true);
  r2 uuid := pg_temp.card('Souhait R2 O6', 'R', true); h uuid := pg_temp.card('Souhait hors pool O6', 'C'); p jsonb; f jsonb; begin
  insert into public.wishlist_items (user_id, card_id) values (me, l), (me, r1), (me, r2), (me, h);
  p := wm.cards_page(me, 0, null, null, true, false);
  assert p -> 'total' = '3' and p -> 'rarityCounts' = '{"C": 0, "PC": 0, "R": 2, "SR": 0, "UR": 0, "L": 1}' and not p ? 'searchHasMore', p - 'cards';
  assert jsonb_path_query_array(p -> 'cards', '$[*].id') = jsonb_build_array(l, r1, r2), 'cartes';
  f := wm.cards_page(me, 0, null, '{L}', true, false);
  assert f -> 'total' = '1' and f -> 'rarityCounts' = p -> 'rarityCounts' and jsonb_path_query_array(f -> 'cards', '$[*].id') = jsonb_build_array(l),
    'filtre L : ' || (f - 'cards')::text;
  -- Recherche dans la liste : inchangée (total null, searchHasMore, sans rarityCounts).
  f := wm.cards_page(me, 0, 'Souhait', null, true, false);
  assert f -> 'total' = 'null' and f -> 'searchHasMore' = 'false' and not f ? 'rarityCounts', 'recherche : ' || (f - 'cards')::text;
  -- Liste vide : zéros partout.
  p := wm.cards_page(pg_temp.player('SouhaitVide'), 0, null, null, true, false);
  assert p -> 'total' = '0' and p -> 'rarityCounts' = '{"C": 0, "PC": 0, "R": 0, "SR": 0, "UR": 0, "L": 0}', 'liste vide';
end $$;

-- « Pas encore à moi » : par rareté, le pool moins mes cartes différentes du pool (deux piles d'une carte comptent une fois, une carte hors
-- pool ne compte pas) ; total des raretés demandées ; searchHasMore gardé ; liste et décompte d'accord ; avec la liste de souhaits.
do $$ declare me uuid := pg_temp.player('ManqueMoi'); l uuid := pg_temp.card('Manque L O6', 'L', true); r uuid := pg_temp.card('Manque R O6', 'R', true);
  o uuid := pg_temp.card('Manque autre O6', 'R', true); h uuid := pg_temp.card('Manque hors pool O6', 'C'); p jsonb; e jsonb; f jsonb; begin
  perform pg_temp.copy(me, l);
  perform pg_temp.copy(me, l, true);
  perform pg_temp.copy(me, r);
  perform pg_temp.copy(me, h);
  e := (select jsonb_object_agg(x, coalesce(s.n, 0) - case x when 'L' then 1 when 'R' then 1 else 0 end)
    from unnest(enum_range(null::public.rarity)) x left join wm.catalog_stats s on s.rarity = x);
  p := wm.cards_page(me, 0, null, null, false, true);
  assert p -> 'rarityCounts' = e and p -> 'total' = (select to_jsonb(sum(v::int)) from jsonb_each_text(e) t (k, v))
    and p -> 'searchHasMore' = to_jsonb(p -> 'total' > '50'), (p - 'cards')::text || ' attendu ' || e::text;
  f := wm.cards_page(me, 0, null, '{R,L}', false, true);
  assert f -> 'rarityCounts' = e and f -> 'total' = to_jsonb((e ->> 'R')::int + (e ->> 'L')::int), 'filtre R, L : ' || (f - 'cards')::text;
  -- Liste et décompte d'accord : les cartes R qui me manquent, toutes lues, autant que le décompte, sans la mienne ; l'autre y est.
  f := (select jsonb_agg(c) from generate_series(0, ((e ->> 'R')::int - 1) / 50) g, jsonb_array_elements(wm.cards_page(me, g, null, '{R}', false, true) -> 'cards') c);
  assert jsonb_array_length(coalesce(f, '[]')) = (e ->> 'R')::int and not f @> jsonb_build_array(jsonb_build_object('id', r))
    and f @> jsonb_build_array(jsonb_build_object('id', o)), 'liste R : ' || jsonb_array_length(coalesce(f, '[]'));
  -- Avec la liste de souhaits : comptée sur le filtre (la carte possédée sort).
  insert into public.wishlist_items (user_id, card_id) values (me, l), (me, o);
  f := wm.cards_page(me, 0, null, null, true, true);
  assert f -> 'total' = '1' and f -> 'rarityCounts' = '{"C": 0, "PC": 0, "R": 1, "SR": 0, "UR": 0, "L": 0}' and f -> 'searchHasMore' = 'false',
    'souhaits manquants : ' || (f - 'cards')::text;
  -- Recherche : inchangée.
  f := wm.cards_page(me, 0, 'Manque', null, false, true);
  assert f -> 'total' = 'null' and not f ? 'rarityCounts' and jsonb_path_query_array(f -> 'cards', '$[*].id') = jsonb_build_array(o),
    'recherche : ' || (f - 'cards')::text;
  -- Page du catalogue sans filtre : inchangée (rarityCounts = catalog_stats, total du pool).
  p := wm.cards_page(me, 0, null, null, false, false);
  assert p -> 'rarityCounts' = (select jsonb_object_agg(x, coalesce(s.n, 0)) from unnest(enum_range(null::public.rarity)) x
      left join wm.catalog_stats s on s.rarity = x) and not p ? 'searchHasMore', 'catalogue';
end $$;

select pg_temp.inv('fin de 47');
