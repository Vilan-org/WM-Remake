-- Lectures à grande échelle (2550_wm_m8_reads.sql) : les définitions d'avant 2550 et celles de 2550 répondent pareil sur le même jeu
-- (catalogue, collection, profil, classement, file du quiz) ; le rang lu dans steps est celui de leaderboard_me ; index, plan de « sans
-- étiquette » et de la liste de souhaits, et du tableau de bord du staff (2580). Une seule transaction pour tout le fichier (now() figé), sur une base sans joueur ni carte (scripts/db-test.sh).

create function pg_temp.inv(p_label text) returns void language plpgsql as $$ begin
  assert wm.check_invariants() = '[]'::jsonb, p_label || ' : ' || wm.check_invariants()::text;
end $$;

-- Rang d'une valeur dans steps, comme lib/leaderboard-cache.ts : celui du plus grand palier qu'elle atteint.
create function pg_temp.rang(p_steps jsonb, p_value bigint) returns bigint language sql as $$
  select (s ->> 1)::bigint from jsonb_array_elements(p_steps) s where (s ->> 0)::bigint <= p_value order by (s ->> 0)::bigint desc limit 1
$$;

do $$ begin
  assert (select count(*) from public.profiles) = 0 and (select count(*) from public.cards) = 0, 'base sans joueur ni carte';
  assert (select count(*) from pg_indexes where indexname in ('draw_pool_order_idx', 'user_cards_user_card_idx')) = 2, 'index absents';
  assert wm.leaderboard_top('battles', 'all') -> 'steps' = '[[0, 1]]', 'personne au classement : la première valeur est au rang 1';
end $$;

-- 21 600 cartes : « Commune » en a 2 700 (plus que la sonde de la page 0, 2 000), « Château » 216, « Zébu » 3 ; « tardive » n'est portée que par
-- des cartes C, donc après le trentième du pool que la recherche parcourt. 60 sortent du pool, la dernière de leur
-- rareté prenant leur place : l'ordre du catalogue n'est donc pas celui des id.
insert into public.cards (wikipedia_title, wikipedia_url, rarity, atk, def, category, pageviews)
select case when i % 8 = 0 then 'Commune ' when i % 100 = 1 then 'Château ' when i % 7200 = 3 then 'Zébu ' else 'Carte ' end || i,
  'https://fr.wikipedia.org/wiki/Lect_' || i, (case when i % 180 = 7 then 'L' when i % 60 = 1 then 'UR' when i % 18 = 2 then 'SR' when i % 7 = 0 then 'R'
    when i % 4 = 0 then 'PC' else 'C' end)::public.rarity, 1000 + i * 37 % 9000, 1000 + i * 91 % 9000, case when i % 5 > 0 then 'Catégorie ' || i % 9 end,
  i * 7919 % 5000
from generate_series(1, 21600) i;
update public.cards set category = 'Espèce tardive' where rarity = 'C' and pageviews % 3 = 0;
select wm.rebuild_draw_pool();
select wm.pool_remove(id) from public.cards where split_part(wikipedia_title, ' ', 2)::int % 360 in (7, 8) and split_part(wikipedia_title, ' ', 2)::int <= 10800;

-- LectTout a tout le catalogue (et en double une carte sur 50), LectMoyen une carte sur 7, LectVide rien ; 40 joueurs de quelques copies et
-- victoires, égalités comprises, de cette semaine ou d'avant.
do $$ declare vide uuid := tests.make_user('LectVide'); moyen uuid := tests.make_user('LectMoyen'); tout uuid := tests.make_user('LectTout');
  ws timestamptz := wm.week_start(now()); t uuid; u uuid; begin
  insert into public.user_cards (user_id, card_id, count, starred, snapshot_title, snapshot_rarity, snapshot_category, snapshot_atk, snapshot_def, obtained_at)
  select x.o, c.id, x.n, c.i % 11 = 0, c.wikipedia_title, c.rarity, c.category, c.atk, c.def, now() - make_interval(hours => c.i % 997)
  from (select *, split_part(wikipedia_title, ' ', 2)::int i from public.cards) c
  join (values (tout, 1, 1), (tout, 50, 2), (moyen, 7, 1)) x (o, k, n) on c.i % x.k = 0;
  insert into public.friendships (requester_id, addressee_id, status) values (moyen, tout, 'accepted');
  insert into public.wishlist_items (user_id, card_id) select moyen, id from public.cards where split_part(wikipedia_title, ' ', 2)::int % 90 = 0;
  -- Souhaits de LectVide : les 2 000 dernières cartes du catalogue, toutes de rareté C.
  insert into public.wishlist_items (user_id, card_id) select vide, card_id from wm.draw_pool where rarity = 'C' order by seq desc limit 2000;
  insert into public.tags (user_id, name) values (moyen, 'à moi'), (tout, 'à lui');
  -- Deux copies sur trois étiquetées par leur joueur ; une copie de LectMoyen ne porte que l'étiquette d'un autre.
  insert into public.user_card_tags (user_card_id, tag_id)
  select k.id, g.id from public.user_cards k join public.tags g on g.user_id = k.user_id where split_part(k.snapshot_title, ' ', 2)::int % 3 > 0
  union all
  select (select id from public.user_cards where user_id = moyen and split_part(snapshot_title, ' ', 2)::int % 3 = 0 order by id limit 1), id
  from public.tags where user_id = tout;
  -- Copies engagées : l'échange en attente compte ; l'échu, l'accepté et les copies de l'autre, non.
  for i in 1 .. 3 loop
    insert into public.trades (initiator_id, recipient_id, status, expires_at) values (moyen, tout, (case when i = 3 then 'accepted' else 'pending' end)::public.trade_status,
      now() + case when i = 2 then interval '-1 hour' else interval '1 hour' end) returning id into t;
    insert into public.trade_items (trade_id, offered_by, user_card_id, card_id, snapshot_rarity)
    select t, user_id, id, card_id, snapshot_rarity from (select *, row_number() over (partition by user_id order by id) r from public.user_cards) k
    where r between 3 * i and 3 * i + 4;
  end loop;
  for i in 1 .. 40 loop
    u := tests.make_user('Lect' || i);
    -- Par la vraie fin de partie (grand livre, battles_won), une sur deux datée de la semaine d'avant.
    for n in 1 .. i % 7 loop
      insert into public.battles (challenger_id, opponent_id, status, game_state) values (u, vide, 'active', '{"players": {}, "turnHistory": []}') returning id into t;
      perform wm.lock_users(array[u, vide]);
      perform wm.battle_finish(t, case when n % 3 = 0 then vide else u end);
      if n % 2 = 0 then update public.battles set updated_at = ws - interval '1 day' where id = t; end if;
    end loop;
    insert into public.user_cards (user_id, card_id, count, snapshot_title, snapshot_rarity, snapshot_category, snapshot_atk, snapshot_def, obtained_at)
    select u, c.id, 1 + n % 2, c.wikipedia_title, c.rarity, c.category, c.atk, c.def, ws + case when n % 3 = 0 then interval '-1 second' else interval '0' end
    from generate_series(1, i % 9) n join lateral (select * from public.cards where rarity = (case when n % 2 = 0 then 'L' else 'C' end)::public.rarity
      order by id offset n limit 1) c on true;
  end loop;
end $$;
-- Top coupé au milieu d'égalités : le pseudo départage.
update wm.config set value = jsonb_set(value, '{leaderboard}', '10') where key = 'list_caps';
analyze public.cards;
analyze public.user_cards;
analyze wm.draw_pool;
analyze public.user_card_tags;
analyze public.tags;
analyze public.wishlist_items;

-- Toutes les lectures comparées ; pages 0, 1 et dernière.
create function pg_temp.lectures() returns table (nom text, r jsonb) language sql as $$
  with j as (select id, username nom from public.profiles where username in ('LectVide', 'LectMoyen', 'LectTout'))
  select format('catalogue %s « %s » %s, souhaits %s, manquantes %s, page %s', j.nom, m.q, x.rar, m.w, m.m, p), wm.cards_page(j.id, p, m.q, x.rar, m.w, m.m)
  from j join (values ('{LectVide}'::text[], 'commune', false, false), ('{LectVide}', 'chateau', false, false), ('{LectVide}', 'tardive', false, false), ('{LectVide}', 'Zébu', false, false),
      ('{LectVide}', 'co', false, false), ('{LectVide}', 'Zé', false, false), ('{LectVide}', 'introuvable', false, false), ('{LectVide}', '!!', false, false),
      ('{LectVide,LectMoyen,LectTout}', null, false, true), ('{LectMoyen,LectTout}', 'commune', false, true), ('{LectMoyen}', 'château', false, true),
      ('{LectVide,LectMoyen}', null, true, false), ('{LectMoyen}', 'commune', true, false)) m (noms, q, w, m) on j.nom = any (m.noms)
  cross join (values (null::public.rarity[]), ('{L}'), ('{UR}'), ('{SR}'), ('{R}'), ('{PC}'), ('{C}'), ('{L,C}')) x (rar)
  cross join lateral (select count(*) / 50 n from public.cards c join wm.draw_pool d on d.card_id = c.id
    where (m.q is null or case when length(m.q) = 2 then c.wikipedia_title ilike m.q || '%' else wm_index.search_text(c.wikipedia_title, c.category) like '%' || wm_index.search_text(m.q, '') || '%' end)
      and (x.rar is null or c.rarity = any (x.rar)) and (not m.w or exists (select from public.wishlist_items w where w.user_id = j.id and w.card_id = c.id))
      and (not m.m or not exists (select from public.user_cards k where k.user_id = j.id and k.card_id = c.id))) f
  cross join lateral (select distinct p from unnest(array[0, 1, f.n::int]) p) pages
  union all
  select format('collection %s %s, page %s', j.nom, f, p), jsonb_build_object('page', wm.my_collection(j.id, p, 50, f.sort, f.q, f.rar, g.id, f.libre, a.voeux, a.chez), 'stats', s.s)
  from j cross join (values ('rarity', null, null::public.rarity[], false, false, false, false), ('obtained_at', null, null, false, false, false, false),
      ('name', null, null, false, false, false, false), ('atk', null, null, false, false, false, false), ('def', null, null, false, false, false, false),
      ('starred', null, null, false, false, false, false), ('rarity', null, '{L,C}', false, false, false, false), ('name', 'commune', null, false, false, false, false),
      ('rarity', 'chateau', '{UR,L}', false, false, false, false), ('rarity', 'introuvable', null, false, false, false, false),
      ('rarity', null, null, false, true, false, false), ('atk', 'commune', null, false, true, false, false), ('rarity', null, null, true, false, false, false),
      ('rarity', 'commune', '{C}', true, false, false, false), ('rarity', null, null, false, false, true, false), ('rarity', null, null, false, true, false, true))
    f (sort, q, rar, etiquette, libre, voeux, chez)
  -- Souhaits de LectMoyen, collection de LectTout : lisibles par ces deux joueurs, des amis ; refusés à LectVide.
  cross join lateral (select case when f.voeux and j.nom <> 'LectVide' then (select id from j where nom = 'LectMoyen') end voeux,
    case when f.chez and j.nom <> 'LectVide' then (select id from j where nom = 'LectTout') end chez) a
  left join public.tags g on f.etiquette and g.user_id = j.id
  cross join lateral (select wm.my_collection_stats(j.id, f.q, f.rar, g.id, f.libre, a.voeux, a.chez) s) s
  cross join lateral (select distinct p from unnest(array[0, 1, (s.s ->> 'total')::int / 50]) p) pages
  union all
  select format('profil %s « %s »', j.nom, q), wm.profile_collection((select id from j where nom = 'LectMoyen'), j.nom, 0, q, true) from j, unnest(array[null, 'commune']) q
  union all
  select format('classement %s %s', b, p), wm.leaderboard_top(b, p) - '{steps,week_end}'::text[]
    || jsonb_build_object('me', (select jsonb_object_agg(id, wm.leaderboard_me(id, b, p)) from public.profiles))
  from unnest(array['battles', 'collection', 'legendary']) b, unnest(array['week', 'all']) p
  union all
  select 'quiz', wm.quiz_next(1500)
$$;

-- Les définitions d'avant, dans l'ordre de leur livraison, puis 2550 : le rejeu que fait aussi la bascule (migration/cutover.sh).
\ir ../migrations/1300_wm_collection.sql
\ir ../migrations/1700_wm_trade_core.sql
\ir ../migrations/1710_wm_friends.sql
\ir ../migrations/1810_wm_profile.sql
\ir ../migrations/1950_wm_quiz_bank.sql
\ir ../migrations/2060_wm_leaderboards.sql
\ir ../migrations/2460_wm_market_extras.sql
\ir ../migrations/2470_wm_progress_extras.sql
\ir ../migrations/2480_wm_social_extras.sql
create temp table avant as select * from pg_temp.lectures();
create temp table file_avant as select f.card_id, row_number() over (order by f.priority desc, c.pageviews desc, f.card_id) r
  from wm.quiz_queue f join public.cards c on c.id = f.card_id;
delete from wm.quiz_queue where true;
\ir ../migrations/2550_wm_m8_reads.sql
\ir ../migrations/2550_wm_m8_reads.sql
create temp table apres as select * from pg_temp.lectures();

do $$ declare n bigint; d text; begin
  select count(*), string_agg(nom, E'\n') into n, d from avant full join apres using (nom) where avant.r is distinct from apres.r;
  assert n = 0, format('%s lectures différentes : %s', n, left(d, 2000));
  -- Les lectures disent quelque chose : pages pleines, dernières pages entamées, page vide, copies engagées, étiquette d'un autre ignorée.
  assert (select count(*) from avant where nom like 'catalogue%') > 250 and (select count(*) from avant where nom like 'collection%') > 90, 'lectures jouées';
  assert (select array_agg(distinct coalesce((r ->> 'searchHasMore')::boolean, false) order by coalesce((r ->> 'searchHasMore')::boolean, false)) from avant
    where nom like 'catalogue LectVide « commune »%') = '{f,t}', 'suite de la recherche';
  assert (select r #>> '{page,total}' from avant where nom like 'collection LectMoyen (rarity,,,f,t,f,f), page 0')
    = (select count(*)::text from public.user_cards where user_id = (select id from public.profiles where username = 'LectMoyen')
       and split_part(snapshot_title, ' ', 2)::int % 3 = 0), 'sans étiquette';
  assert (select jsonb_array_length(r #> '{page,pendingTradeCardIds}') from avant where nom like 'collection LectMoyen (rarity,,,f,f,f,f), page 0') = 10, 'copies engagées';
end $$;

-- File du quiz : 21 600 candidates, 20 000 gardées, les mieux placées ; la réponse est déjà comparée ci-dessus.
do $$ begin
  assert (select count(*) from file_avant) > 21000, 'candidates';
  assert (select count(*) from wm.quiz_queue) = 20000, 'file : ' || (select count(*) from wm.quiz_queue);
  assert (select max(r) from file_avant join wm.quiz_queue using (card_id)) = 20000, 'une carte mal placée est entrée en file';
end $$;

-- Rang du lecteur : pour chaque joueur et chaque tableau, steps et leaderboard_value donnent leaderboard_me ; pour une valeur que personne n'a
-- (entre deux paliers, au-dessus du premier, sous le dernier), 1 + le nombre de joueurs devant.
do $$ declare b text; p text; top jsonb; bad text; n int; begin
  foreach b in array array['battles', 'collection', 'legendary'] loop
    foreach p in array array['week', 'all'] loop
      top := wm.leaderboard_top(b, p);
      select string_agg(username, ', ') filter (where m is distinct from jsonb_build_object('rank', pg_temp.rang(top -> 'steps', (v ->> 'value')::bigint)) || v), count(m)
      into bad, n from public.profiles u, lateral (select wm.leaderboard_me(u.id, b, p) m, wm.leaderboard_value(u.id, b, p) v) x;
      assert bad is null and n > 10, format('%s %s : %s classés, écarts : %s', b, p, n, bad);
      select string_agg(v::text, ', ') into bad from generate_series(1, (top #>> '{steps,0,0}')::int + 1) v
      where v < 100 and pg_temp.rang(top -> 'steps', v) <> 1 + (select count(*) from wm.leaderboard_values(b, p) l where l.value > v);
      assert bad is null, format('%s %s, valeurs mal classées : %s', b, p, bad);
      assert pg_temp.rang(top -> 'steps', (top #>> '{steps,0,0}')::bigint + 1) = 1 and top #> '{steps,-1}' = jsonb_build_array(0, n + 1), b || ' ' || p || ' : bouts';
      assert top ? 'week_end' and (top ->> 'week_end')::timestamptz is not distinct from
        case when p = 'week' then (wm.guild_leaderboard() ->> 'week_end')::timestamptz end, b || ' ' || p || ' : week_end';
    end loop;
  end loop;
end $$;

-- « Sans étiquette » : les étiquettes hachées une fois, quelle que soit leur estimation ; une anti-jointure peut les relire pour chaque copie.
do $$ declare u uuid := (select id from public.profiles where username = 'LectTout'); l text; plan text := ''; begin
  for l in execute 'explain select count(*) from public.user_cards uc where ' || wm.collection_filter(u, null, null, null, true, null, null) loop
    plan := plan || l || E'\n';
  end loop;
  assert plan like '%hashed SubPlan%' and plan not like '%Anti Join%', plan;
end $$;

-- Souhaits au bout du catalogue : la page part de la liste, elle ne cherche pas ses cartes en descendant tout le pool.
do $$ declare u uuid := (select id from public.profiles where username = 'LectVide'); n bigint := pg_stat_get_xact_tuples_returned('wm.draw_pool_order_idx'::regclass); begin
  assert jsonb_array_length(wm.cards_page(u, 0, null, null, true, false) -> 'cards') = 50, 'page de souhaits';
  n := pg_stat_get_xact_tuples_returned('wm.draw_pool_order_idx'::regclass) - n;
  assert n = 0, n || ' cartes du pool parcourues pour une page de souhaits';
end $$;

-- Tableau de bord du staff : compter les images masquées d'office part de l'index des images masquées (2580), sans relire le catalogue.
do $$ declare u uuid := (select id from public.profiles where username = 'LectTout'); n bigint; begin
  insert into wm.staff (user_id, role) values (u, 'moderator');
  n := pg_stat_get_xact_tuples_returned('public.cards'::regclass);
  perform wm.staff_dashboard(u);
  n := pg_stat_get_xact_tuples_returned('public.cards'::regclass) - n;
  assert n = 0, n || ' cartes relues pour compter les images masquées';
end $$;

select pg_temp.inv('fin de 55');

-- Catalogue chargé, pool pas encore construit : une recherche plus large que la sonde rend une page vide, pas une erreur SQL.
delete from wm.draw_pool where true;
delete from wm.catalog_stats where true;
do $$ begin
  assert wm.cards_page_shared(0, 'rarity', 'commune') = '{"cards": [], "total": null, "searchHasMore": false}', 'recherche sans pool';
end $$;
