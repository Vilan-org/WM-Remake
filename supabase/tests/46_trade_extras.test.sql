-- Échanges enrichis (2450_wm_trade_extras.sql, M6c Task 21, O5) : carte complète de chaque élément (catégorie, ATK, DEF, drapeaux de
-- l'image) et avatars des deux joueurs dans l'objet Trade (trade_json) ; mes exemplaires de chacune de mes cartes dans le détail
-- (trade_detail : my_count, my_on_sale). Une seule transaction pour tout le fichier (now() figé) ; chaque bloc crée ses joueurs et ses
-- cartes et ne filtre que sur eux ; check_invariants est global.

create function pg_temp.inv(p_label text) returns void language plpgsql as $$ begin
  assert wm.check_invariants() = '[]'::jsonb, p_label || ' : ' || wm.check_invariants()::text;
end $$;

create function pg_temp.player(p_name text) returns uuid language plpgsql as $$
declare u uuid := tests.make_user(p_name); begin
  perform wm.set_human_verified(u);
  return u;
end $$;

-- Carte du catalogue au titre unique : image, catégorie, ATK 1200, DEF 800, image sensible.
create function pg_temp.card(p_title text, p_rarity public.rarity default 'R') returns uuid language sql as $$
  insert into public.cards (wikipedia_title, wikipedia_url, rarity, atk, def, category, image_url, nsfw_image)
  values (p_title, 'https://fr.wikipedia.org/wiki/' || replace(p_title, ' ', '_'), p_rarity, 1200, 800, 'Catégorie O5',
    'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', true)
  returning id
$$;

create function pg_temp.copy(p_uid uuid, p_card uuid, p_count int default 1, p_shiny boolean default false) returns uuid language sql as $$
  insert into public.user_cards (user_id, card_id, count, is_shiny, snapshot_title, snapshot_rarity, snapshot_category, snapshot_atk, snapshot_def)
  select p_uid, id, p_count, p_shiny, wikipedia_title, rarity, category, atk, def from public.cards where id = p_card
  returning id
$$;

-- Échange en attente posé à la main (comme 28) : un élément par copie, offert par son propriétaire.
create function pg_temp.trade(p_from uuid, p_to uuid, p_copies uuid[]) returns uuid language plpgsql as $$
declare t uuid; begin
  insert into public.trades (initiator_id, recipient_id, expires_at) values (p_from, p_to, clock_timestamp() + interval '1 day')
  returning id into t;
  insert into public.trade_items (trade_id, offered_by, user_card_id, card_id, snapshot_rarity, is_shiny)
  select t, uc.user_id, uc.id, uc.card_id, uc.snapshot_rarity, uc.is_shiny
  from unnest(p_copies) with ordinality x (id, o) join public.user_cards uc on uc.id = x.id order by x.o;
  return t;
end $$;

select pg_temp.inv('début de 46');

-- Rejeu de 1700 et 1740, qui définissent trade_json et trade_detail, puis de 2450 deux fois (M5b-18, R-num) : la suite exerce les corps
-- qu'on obtient dans l'ordre lexical. 1700 redéfinit aussi check_invariants, dont la dernière définition est en 2440 : rejouée ensuite.
\ir ../migrations/1700_wm_trade_core.sql
\ir ../migrations/1740_wm_trade_read.sql
\ir ../migrations/2450_wm_trade_extras.sql
\ir ../migrations/2450_wm_trade_extras.sql
\ir ../migrations/2440_wm_daily_quests.sql
-- Puis 2480 (Task 24, O9), qui redéfinit account_export (statistiques par membre) et guild_score_add (M5b-18).
\ir ../migrations/2480_wm_social_extras.sql
\ir ../migrations/2490_wm_profile_extras.sql
\ir ../migrations/2500_wm_presence.sql
\ir ../migrations/2530_wm_recent_day.sql
\ir ../migrations/2540_wm_m7_fixes.sql
do $$ begin
  assert (select array_agg(format('%s:%s:%s:%s', proname, prosecdef, provolatile, proconfig) order by proname)
    from pg_proc where pronamespace = 'wm'::regnamespace and proname in ('trade_json', 'trade_detail'))
    = array['trade_detail:t:s:{"search_path=\"\""}', 'trade_json:t:s:{"search_path=\"\""}'], 'réglages des fonctions redéfinies';
  assert not exists (select from pg_proc p where p.pronamespace = 'wm'::regnamespace and p.proname in ('trade_json', 'trade_detail')
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')
        or not has_function_privilege('service_role', p.oid, 'execute'))), 'droits';
end $$;

-- trade_json : carte complète (catégorie, ATK, DEF, drapeaux de l'image) et avatar de chaque joueur ; éléments sans compte d'exemplaires,
-- l'objet n'a pas de lecteur.
do $$ declare a uuid := pg_temp.player('ExtraEch1'); b uuid := pg_temp.player('ExtraEch2');
  x uuid := pg_temp.card('Extra X'); y uuid := pg_temp.card('Extra Y', 'C'); t uuid; j jsonb; begin
  update public.profiles set avatar_url = 'https://upload.wikimedia.org/a.png' where id = a;
  update public.cards set hide_image = true, nsfw_image = false where id = y;
  t := pg_temp.trade(a, b, array[pg_temp.copy(a, x), pg_temp.copy(b, y)]);
  j := (select wm.trade_json(r) from public.trades r where id = t);
  assert j -> 'initiator' = jsonb_build_object('id', a, 'username', 'ExtraEch1', 'avatar_url', 'https://upload.wikimedia.org/a.png')
    and j -> 'recipient' = jsonb_build_object('id', b, 'username', 'ExtraEch2', 'avatar_url', null), 'avatars : ' || j::text;
  assert (select bool_and((select array_agg(k order by k collate "C") from jsonb_object_keys(i) k)
      = '{card,card_id,is_shiny,offered_by,snapshot_rarity,user_card_id}') from jsonb_array_elements(j -> 'items') i), j ->> 'items';
  assert jsonb_path_query_array(j -> 'items', '$[*].card') = (select jsonb_agg(jsonb_build_object('id', id, 'wikipedia_title', wikipedia_title,
      'image_url', image_url, 'rarity', rarity, 'category', 'Catégorie O5', 'atk', 1200, 'def', 800, 'hide_image', hide_image,
      'nsfw_image', nsfw_image) order by rarity desc) from public.cards where id in (x, y)), j ->> 'items';
  assert jsonb_path_query_array(j -> 'items', '$[*].card.hide_image') = '[false, true]'
    and jsonb_path_query_array(j -> 'items', '$[*].card.nsfw_image') = '[true, false]', 'drapeaux de l''image';
end $$;

-- trade_detail : sur chaque élément offert par le lecteur, ses exemplaires de la carte (ceux de sa collection, toutes piles et brillances,
-- et ceux de ses ventes en cours) et ceux en vente ; rien sur les éléments de l'autre ; le reste de l'objet = trade_json. Lu maintenant.
do $$ declare a uuid := pg_temp.player('MesEx1'); b uuid := pg_temp.player('MesEx2'); c uuid := pg_temp.player('MesEx3');
  x uuid := pg_temp.card('Mes ex X'); y uuid := pg_temp.card('Mes ex Y', 'C'); z uuid := pg_temp.card('Mes ex Z', 'PC');
  kx uuid := pg_temp.copy(a, x, 2); t uuid; e uuid; v uuid; da jsonb; db jsonb; j jsonb; begin
  perform pg_temp.copy(a, x, 1, true);
  -- Une copie de X au marché avant l'offre (le verrou d'échange refuserait la vente après) ; celle d'un autre joueur ne compte pas.
  perform wm.create_auction(a, pg_temp.copy(a, x), 10, 60);
  perform wm.create_auction(c, pg_temp.copy(c, x), 10, 60);
  t := pg_temp.trade(a, b, array[kx, pg_temp.copy(a, z), pg_temp.copy(b, y)]);
  j := (select wm.trade_json(r) from public.trades r where id = t);
  da := wm.trade_detail(a, t) -> 'trade';
  db := wm.trade_detail(b, t) -> 'trade';
  assert da - 'items' = j - 'items' and db - 'items' = j - 'items', 'objet hors éléments';
  assert (select bool_and(d.i - 'my_count' - 'my_on_sale' = s.i) from jsonb_array_elements(da -> 'items') with ordinality d (i, o)
      join jsonb_array_elements(j -> 'items') with ordinality s (i, o) using (o)), 'éléments de A : ' || da::text;
  assert jsonb_path_query_array(da -> 'items', '$[*].card.wikipedia_title') = '["Mes ex X", "Mes ex Z", "Mes ex Y"]'
    and jsonb_path_query_array(da -> 'items', '$[*].my_count') = '[4, 1]'
    and jsonb_path_query_array(da -> 'items', '$[*].my_on_sale') = '[1, 0]', 'mes cartes lues par A : ' || (da -> 'items')::text;
  assert jsonb_path_query_array(db -> 'items', '$[*].my_count') = '[1]'
    and jsonb_path_query_array(db -> 'items', '$[*].my_on_sale') = '[0]' and (db -> 'items' -> 2) ? 'my_count', 'mes cartes lues par B';
  assert (db -> 'items' -> 2) - 'my_count' - 'my_on_sale' = j -> 'items' -> 2, 'élément de B';
  -- Lu maintenant, pas figé à l'offre : une copie de plus.
  perform pg_temp.copy(a, x);
  assert wm.trade_detail(a, t) #> '{trade,items,0,my_count}' = '5', 'copie de plus';
  -- Une vente retirée : l'exemplaire est revenu, il n'est plus en vente.
  select id into strict v from public.auctions where seller_id = a;
  perform wm.cancel_auction(a, v);
  j := wm.trade_detail(a, t) #> '{trade,items,0}';
  assert j -> 'my_count' = '5' and j -> 'my_on_sale' = '0', 'vente close : ' || j::text;
  -- Sans élément : la liste vide, l'objet = trade_json.
  insert into public.trades (initiator_id, recipient_id, expires_at) values (a, b, clock_timestamp() + interval '1 day') returning id into e;
  assert wm.trade_detail(b, e) = jsonb_build_object('trade', (select wm.trade_json(r) from public.trades r where id = e)), 'sans élément';
  perform pg_temp.inv('exemplaires du détail');
end $$;

select pg_temp.inv('fin de 46');
