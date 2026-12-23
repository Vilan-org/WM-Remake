-- Progression enrichie (2470_wm_progress_extras.sql, M6c Task 23, O7) : progression vers chaque seuil (achievements_progress) ; notification
-- achievement_unlocked de chaque succès débloqué (achievements_check), jamais poussée ; ta guilde de la semaine hors cache (guild_board_me :
-- rang réel au-delà du top, « ta part », guilde de devant) sur l'agrégat partagé avec guild_leaderboard (guild_week_values) ; défaites au
-- classement des victoires (leaderboard_me). Une seule transaction pour tout le fichier (now() figé) sur une base sans joueur ni guilde
-- (scripts/db-test.sh) : les rangs y sont exacts.

create function pg_temp.err(p_sql text) returns jsonb language plpgsql as $$
declare d text; begin
  execute p_sql;
  return null;
exception when sqlstate 'P0001' then
  get stacked diagnostics d = pg_exception_detail;
  return d::jsonb;
end $$;

create function pg_temp.inv(p_label text) returns void language plpgsql as $$ begin
  assert wm.check_invariants() = '[]'::jsonb, p_label || ' : ' || wm.check_invariants()::text;
end $$;

create function pg_temp.player(p_name text, p_balance int default 0) returns uuid language plpgsql as $$
declare u uuid := tests.make_user(p_name, p_balance); begin
  perform wm.set_human_verified(u);
  return u;
end $$;

create function pg_temp.card(p_title text, p_rarity public.rarity default 'C') returns uuid language sql as $$
  insert into public.cards (wikipedia_title, wikipedia_url, rarity, atk, def, category)
  values (p_title, 'https://fr.wikipedia.org/wiki/' || replace(p_title, ' ', '_'), p_rarity, 100, 100, 'Catégorie O7')
  returning id
$$;

-- p_n copies de cartes distinctes de rareté p_rarity (par wm.grant_copy : les compteurs des succès suivent).
create function pg_temp.copies(p_uid uuid, p_rarity public.rarity, p_n int, p_shiny boolean default false) returns void language plpgsql as $$
begin
  perform wm.grant_copy(p_uid, pg_temp.card('O7 ' || p_rarity || ' ' || gen_random_uuid(), p_rarity), p_shiny) from generate_series(1, p_n);
end $$;

-- Victoire de p_winner sur p_loser par la vraie fin de partie (battle_finish, profils tenus) : grand livre, battles_won, points de guilde.
create function pg_temp.win(p_winner uuid, p_loser uuid) returns uuid language plpgsql as $$
declare x uuid; begin
  insert into public.battles (challenger_id, opponent_id, status, game_state) values (p_winner, p_loser, 'active', '{"players": {}, "turnHistory": []}')
  returning id into x;
  perform wm.lock_users(array[p_winner, p_loser]);
  perform wm.battle_finish(x, p_winner);
  return x;
end $$;

-- Vente réglée de p_seller à p_buyer pour p_price (create_auction, place_bid, puis settle_auction à l'échéance) : prix final au vendeur et
-- à sa guilde.
create function pg_temp.sale(p_seller uuid, p_buyer uuid, p_price int) returns uuid language plpgsql as $$
declare a uuid; begin
  a := (wm.create_auction(p_seller, (wm.grant_copy(p_seller, pg_temp.card('O7 vente ' || gen_random_uuid()), false)).id, p_price, 60) ->> 'id')::uuid;
  update wm.user_state set list_window_count = 0 where user_id = p_seller;
  perform wm.place_bid(p_buyer, a, p_price);
  update wm.user_state set bid_window_count = 0 where user_id = p_buyer;
  update public.auctions set end_at = now() - interval '1 second' where id = a;
  assert (wm.settle_auction(a) ->> 'status') = 'settled_sold', 'vente réglée';
  return a;
end $$;

do $$ begin
  assert (select count(*) from public.profiles) = 0 and (select count(*) from public.guilds) = 0, 'base sans joueur ni guilde';
end $$;
select pg_temp.inv('début de 48');

-- Rejeu de 2470 deux fois (M5b-18, R-num) : 2050 (achievements_check) est rejouée par 35_achievements, suivie de 2470 ; 2060
-- (guild_leaderboard, leaderboard_me) n'est rejouée par aucun test. Réglages des fonctions neuves et redéfinies, aucun droit hors service_role.
\ir ../migrations/2470_wm_progress_extras.sql
\ir ../migrations/2470_wm_progress_extras.sql
-- Puis 2480 (Task 24, O9), qui redéfinit guild_board_me : « ta part » lue des statistiques par membre (wm.guild_member_scores).
\ir ../migrations/2480_wm_social_extras.sql
\ir ../migrations/2490_wm_profile_extras.sql
\ir ../migrations/2500_wm_presence.sql
\ir ../migrations/2530_wm_recent_day.sql
\ir ../migrations/2540_wm_m7_fixes.sql
do $$ declare fs text[] := array['achievements_check', 'achievements_progress', 'guild_board_me', 'guild_leaderboard', 'guild_week_values',
  'leaderboard_me']; begin
  assert (select array_agg(format('%s:%s:%s:%s', proname, prosecdef, provolatile, proconfig) order by proname)
    from pg_proc where pronamespace = 'wm'::regnamespace and proname = any (fs))
    = array['achievements_check:t:v:{"search_path=\"\""}', 'achievements_progress:t:s:{"search_path=\"\""}',
      'guild_board_me:t:s:{"search_path=\"\""}', 'guild_leaderboard:t:s:{"search_path=\"\""}', 'guild_week_values:t:s:{"search_path=\"\""}',
      'leaderboard_me:t:s:{"search_path=\"\""}'], 'réglages des fonctions';
  assert not exists (select from pg_proc p where p.pronamespace = 'wm'::regnamespace and p.proname = any (fs)
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')
        or not has_function_privilege('service_role', p.oid, 'execute'))), 'droits';
end $$;

-- Progression : une entrée par succès (51), seuil de la règle ; valeur de la métrique bornée au seuil ; d'accord avec collection_progress.
do $$ declare u uuid := pg_temp.player('ProgA'); p jsonb; c jsonb; e jsonb; begin
  p := wm.achievements_progress(u) -> 'progress';
  assert (select count(*) from jsonb_object_keys(p)) = 51, 'une entrée par succès';
  assert not exists (select from wm.achievement_rules r where p -> r.achievement_id::text
    is distinct from jsonb_build_object('value', 0, 'threshold', r.threshold)), 'joueur neuf : tout à 0 : ' || p::text;
  -- 3 C (une brillante) et 2 R différentes : copies 5, différentes 5, première commune et première rare atteintes, une brillante.
  perform pg_temp.copies(u, 'C', 2);
  perform pg_temp.copies(u, 'C', 1, true);
  perform pg_temp.copies(u, 'R', 2);
  p := wm.achievements_progress(u) -> 'progress';
  assert p -> md5('wm-ach:cards_50')::uuid::text = '{"value": 5, "threshold": 50}', 'cartes : ' || (p -> md5('wm-ach:cards_50')::uuid::text)::text;
  assert p -> md5('wm-ach:distinct_25')::uuid::text = '{"value": 5, "threshold": 25}', 'différentes';
  assert p -> md5('wm-ach:first_c')::uuid::text = '{"value": 1, "threshold": 1}', 'première commune bornée au seuil (3 C)';
  assert p -> md5('wm-ach:first_r')::uuid::text = '{"value": 1, "threshold": 1}', 'première rare bornée';
  assert p -> md5('wm-ach:first_pc')::uuid::text = '{"value": 0, "threshold": 1}', 'aucune PC';
  assert p -> md5('wm-ach:shiny_5')::uuid::text = '{"value": 1, "threshold": 5}', 'brillantes';
  assert p -> md5('wm-ach:wins_10')::uuid::text = '{"value": 0, "threshold": 10}', 'victoires';
  -- Mêmes valeurs que les anneaux de la Collection (collection_progress, 2410) pour les succès qu'elle montre.
  c := wm.collection_progress(u);
  assert jsonb_array_length(c -> 'next') = 6, c::text;
  for e in select x from jsonb_array_elements(c -> 'next') x loop
    assert p -> (e ->> 'achievement_id') = jsonb_build_object('value', e -> 'value', 'threshold', e -> 'threshold'), e::text;
  end loop;
  -- Au-delà du seuil : bornée (60 copies pour Débutant, 50).
  perform pg_temp.copies(u, 'C', 55);
  assert wm.achievements_progress(u) -> 'progress' -> md5('wm-ach:cards_50')::uuid::text = '{"value": 50, "threshold": 50}', 'borne au seuil';
  assert wm.achievements_progress(u) -> 'progress' -> md5('wm-ach:cards_100')::uuid::text = '{"value": 60, "threshold": 100}', 'palier suivant';
  -- La lecture n'écrit rien (aucun succès débloqué par elle).
  assert not exists (select from public.user_achievements where user_id = u), 'lecture sans écriture';
  perform pg_temp.inv('progression');
end $$;

-- Notification de déblocage : une achievement_unlocked par succès débloqué, { achievement_id, title } ; unlocked = leur nombre ; un check
-- suivant sans déblocage n'en ajoute aucune, un nouveau déblocage une seule ; un 429 n'écrit rien. Jamais poussée : le type n'est pas dans
-- push_types (notification_prefs_set le refuse).
do $$ declare u uuid := pg_temp.player('NotifA'); r jsonb; n int; d jsonb; begin
  perform pg_temp.copies(u, 'C', 3);
  r := wm.achievements_check(u);
  n := (r ->> 'unlocked')::int;
  assert n = 1 and r = '{"ok": true, "unlocked": 1}', 'un déblocage (Première commune) : ' || r::text;
  assert (select count(*) from public.notifications where user_id = u) = 1, 'une notification';
  select data into d from public.notifications where user_id = u and type = 'achievement_unlocked';
  assert d = jsonb_build_object('achievement_id', md5('wm-ach:first_c')::uuid, 'title', 'Première commune'), d::text;
  assert (select not read from public.notifications where user_id = u), 'non lue';
  -- Rien de neuf : aucune notification de plus.
  update wm.user_state set achievements_checked_at = null where user_id = u;
  assert wm.achievements_check(u) = '{"ok": true, "unlocked": 0}', 'rien de neuf';
  assert (select count(*) from public.notifications where user_id = u) = 1, 'aucune de plus';
  -- Deux déblocages d'un coup (première rare, première peu commune) : deux notifications, titres du catalogue (« Légendaire ! » mis en
  -- forme à l'affichage seulement : le JSON garde le titre stocké).
  perform pg_temp.copies(u, 'R', 1);
  perform pg_temp.copies(u, 'PC', 1);
  update wm.user_state set achievements_checked_at = null where user_id = u;
  assert wm.achievements_check(u) = '{"ok": true, "unlocked": 2}', 'deux déblocages';
  assert (select array_agg(data ->> 'title' order by data ->> 'title') from public.notifications where user_id = u and type = 'achievement_unlocked')
    = array['Première commune', 'Première peu commune', 'Première rare'], 'titres';
  assert (select count(*) from public.notifications n where n.user_id = u and type = 'achievement_unlocked'
      and not exists (select from public.user_achievements ua where ua.user_id = u and ua.achievement_id = (n.data ->> 'achievement_id')::uuid))
    = 0, 'chaque notification a sa ligne user_achievements';
  -- 429 : ni ligne ni notification.
  perform pg_temp.copies(u, 'C', 47);
  assert (pg_temp.err(format('select wm.achievements_check(%L)', u)) ->> 'status')::int = 429, '429';
  assert (select count(*) from public.notifications where user_id = u) = 3
    and not exists (select from public.user_achievements where user_id = u and achievement_id = md5('wm-ach:cards_50')::uuid), '429 sans écriture';
  -- Poussée seulement sur demande : dans push_types depuis 2490 (O10, famille « Succès »), le joueur ne l'a pas choisie, aucune ligne d'outbox.
  assert (select value from wm.config where key = 'push_types') ? 'achievement_unlocked', 'dans push_types (2490)';
  assert not exists (select from wm.push_outbox o join public.notifications n on n.id = o.notification_id where n.user_id = u), 'aucun push';
  perform pg_temp.inv('notifications');
end $$;

-- Ta guilde : sans guilde, sans point, classée (rang, ahead, ta part), en tête, au-delà du top ; d'accord avec guild_leaderboard ; ta part
-- (my_wins, my_wb, my_score) depuis l'entrée dans la guilde et dans la semaine, points crédités à la fin de chaque victoire (un barème changé
-- depuis n'y change rien), bornée au total.
do $$ declare ws timestamptz := wm.week_start(now()); g1 uuid; ga uuid; gb uuid; g uuid; lone uuid := pg_temp.player('GbmSeul');
  l uuid := pg_temp.player('GbmChef', 1000); u uuid := pg_temp.player('GbmMembre', 1000); o uuid := pg_temp.player('GbmAutre', 1000);
  buyer uuid := pg_temp.player('GbmAcheteur', 5000); m jsonb; r jsonb; e jsonb; begin
  assert wm.guild_board_me(lone) = '{"user_guild_id": null, "mine": null}', 'sans guilde : ' || wm.guild_board_me(lone)::text;
  insert into public.guilds (name, leader_id) values ('Gbm Nous', l) returning id into g;
  insert into public.guild_members (guild_id, user_id, role) values (g, l, 'leader');
  assert wm.guild_board_me(l) = jsonb_build_object('user_guild_id', g, 'mine', null), 'sans point : non classée';
  -- Une victoire de u avant son entrée dans la guilde : aucun point à g, rien dans sa part.
  perform pg_temp.win(u, o);
  insert into public.guild_members (guild_id, user_id, joined_at) values (g, u, clock_timestamp());
  -- Puis, membre : une victoire (500 au barème), une vente de 70 ; le chef : une victoire.
  perform pg_temp.win(u, o);
  perform pg_temp.sale(u, buyer, 70);
  perform pg_temp.win(l, o);
  assert (select score_battles || '+' || score_wb from public.guild_weekly_scores where guild_id = g and week_start = ws) = '1000+70',
    'points de la guilde';
  -- Trois autres guildes cette semaine (et une ligne de la semaine passée, ignorée) : « Gbm A » et « Gbm B » à 2000, « Gbm 1 » à 900.
  insert into public.guilds (name) values ('Gbm 1') returning id into g1;
  insert into public.guilds (name) values ('Gbm B') returning id into gb;
  insert into public.guilds (name) values ('Gbm A') returning id into ga;
  insert into public.guild_weekly_scores (week_start, guild_id, score_battles, score_wb) values
    (ws, g1, 900, 0), (ws, gb, 2000, 0), (ws, ga, 2000, 0), (ws - interval '7 days', g1, 9999, 0);
  -- Table : B et A à 2000 (rang 1, A puis B), nous 1070 (rang 3), 1 à 900 (rang 4) ; devant nous : B (dernière de la table à 2000).
  m := wm.guild_board_me(u);
  assert m ->> 'user_guild_id' = g::text, m::text;
  e := (select k from jsonb_array_elements(wm.guild_leaderboard() -> 'entries') k where k ->> 'guild_id' = g::text);
  assert (m -> 'mine') - array['my_score', 'my_wins', 'my_wb', 'ahead'] = e, 'mêmes clés et valeurs qu''une entrée : ' || m::text || ' / ' || e::text;
  assert m -> 'mine' ->> 'rank' = '3' and m -> 'mine' ->> 'total_score' = '1070' and m -> 'mine' ->> 'member_count' = '2', m::text;
  assert m -> 'mine' -> 'ahead' = '{"guild_name": "Gbm B", "total_score": 2000}', 'devant : ' || (m -> 'mine' -> 'ahead')::text;
  assert jsonb_build_array(m -> 'mine' -> 'my_wins', m -> 'mine' -> 'my_wb', m -> 'mine' -> 'my_score') = '[1, 70, 570]',
    'part du membre (victoire d''avant exclue) : ' || m::text;
  m := wm.guild_board_me(l);
  assert jsonb_build_array(m -> 'mine' -> 'my_wins', m -> 'mine' -> 'my_wb', m -> 'mine' -> 'my_score') = '[1, 0, 500]', 'part du chef : ' || m::text;
  assert wm.guild_board_me(lone) = '{"user_guild_id": null, "mine": null}', 'sans guilde, toujours';
  -- En tête : aucune guilde devant.
  update public.guild_weekly_scores set score_battles = 5000 where guild_id = g and week_start = ws;
  m := wm.guild_board_me(u);
  assert m -> 'mine' ->> 'rank' = '1' and m -> 'mine' -> 'ahead' = 'null', 'en tête : ' || m::text;
  update public.guild_weekly_scores set score_battles = 1000 where guild_id = g and week_start = ws;
  -- Au-delà du top (plafond à 2) : absente de guild_leaderboard, rang réel dans mine.
  update wm.config set value = jsonb_set(value, '{leaderboard}', '2') where key = 'list_caps';
  r := wm.guild_leaderboard();
  assert jsonb_array_length(r -> 'entries') = 2 and not exists (select from jsonb_array_elements(r -> 'entries') k where k ->> 'guild_id' = g::text),
    r::text;
  assert wm.guild_board_me(u) -> 'mine' ->> 'rank' = '3', 'hors du top';
  update wm.config set value = jsonb_set(value, '{leaderboard}', '100') where key = 'list_caps';
  -- Une victoire de la semaine passée ne compte pas dans la part (ni dans le total de la semaine, rangé le lundi) : depuis 2480, ses points
  -- sont écrits à la semaine de leur instant (guild_score_add).
  perform wm.guild_score_add(u, 'battles', 500, ws - interval '1 second');
  m := wm.guild_board_me(u);
  assert m -> 'mine' ->> 'my_wins' = '1' and m -> 'mine' ->> 'my_score' = '570', 'semaine passée exclue : ' || m::text;
  -- Points crédités à la fin de la victoire (game_state.guildPoints) : un barème changé depuis ne change pas la part.
  update wm.config set value = jsonb_set(value, '{guild_points_win}', '100000') where key = 'battle';
  assert wm.guild_board_me(u) -> 'mine' ->> 'my_score' = '570', 'barème changé après coup';
  update wm.config set value = jsonb_set(value, '{guild_points_win}', '500') where key = 'battle';
  -- Bornée au total de la guilde.
  update public.guild_weekly_scores set score_battles = 0 where guild_id = g and week_start = ws;
  m := wm.guild_board_me(u);
  assert m -> 'mine' ->> 'total_score' = '70' and m -> 'mine' ->> 'my_score' = '70', 'borné au total : ' || m::text;
  update public.guild_weekly_scores set score_battles = 1500 where guild_id = g and week_start = ws;
  perform pg_temp.inv('guildes');
end $$;

-- Défaites (classement des victoires) : perdues sur la même période que les victoires ; aucune clé losses aux autres classements ; nul à 0.
do $$ declare a uuid := pg_temp.player('LossA'); b uuid := pg_temp.player('LossB'); x uuid; z uuid; me jsonb; begin
  perform pg_temp.win(a, b);
  x := pg_temp.win(a, b);
  perform pg_temp.win(b, a);
  update public.battles set updated_at = wm.week_start(now()) - interval '1 second' where id = x;
  me := wm.leaderboard_me(b, 'battles', 'week');
  assert me - 'rank' = '{"value": 1, "losses": 1}', 'B, semaine : ' || me::text;
  assert wm.leaderboard_me(b, 'battles', 'all') - 'rank' = '{"value": 1, "losses": 2}', 'B, toujours';
  assert wm.leaderboard_me(a, 'battles', 'week') - 'rank' = '{"value": 1, "losses": 1}', 'A, semaine';
  assert wm.leaderboard_me(a, 'battles', 'all') - 'rank' = '{"value": 2, "losses": 1}', 'A, toujours';
  -- Le rang reste celui de l'agrégat partagé.
  assert (me ->> 'rank')::bigint = (select rnk from wm.leaderboard_values('battles', 'week') where user_id = b), 'rang';
  -- Collection : la valeur seule.
  perform pg_temp.copies(a, 'C', 1);
  assert not (wm.leaderboard_me(a, 'collection', 'all') ? 'losses'), 'pas de défaites hors des victoires';
  -- Aucune victoire : nul, même avec des défaites (D-C14).
  z := pg_temp.player('LossZ');
  perform pg_temp.win(b, z);
  assert wm.leaderboard_me(z, 'battles', 'all') is null and wm.leaderboard_me(z, 'battles', 'week') is null, 'nul à 0';
  perform pg_temp.inv('défaites');
end $$;

select pg_temp.inv('fin de 48');
