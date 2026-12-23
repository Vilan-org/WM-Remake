-- Guilde et profils des autres (2480_wm_social_extras.sql, M6c Task 24, O9) : PRO et guilde des autres (player_tags) dans profile_json,
-- friendship_json, leaderboard_top et les membres de guilde ; date de la demande d'ami du profil ; statistiques de la semaine par membre
-- (wm.guild_member_scores, écrite par guild_score_add), rang, karma et avatar des membres (guild_members) ; invitations et meilleurs membres
-- de la semaine (guild_get) ; « ta part » lue de la table (guild_board_me) ; auteur du dernier message (chat_conversations) ; semaine en
-- cours rattrapée au déploiement ; effacement G1 et export. Une seule transaction pour tout le fichier (now() figé).

create function pg_temp.inv(p_label text) returns void language plpgsql as $$ begin
  assert wm.check_invariants() = '[]'::jsonb, p_label || ' : ' || wm.check_invariants()::text;
end $$;

create function pg_temp.player(p_name text, p_balance int default 0) returns uuid language plpgsql as $$
declare u uuid := tests.make_user(p_name, p_balance); begin
  perform wm.set_human_verified(u);
  return u;
end $$;

create function pg_temp.card(p_title text) returns uuid language sql as $$
  insert into public.cards (wikipedia_title, wikipedia_url, rarity, atk, def, category)
  values (p_title, 'https://fr.wikipedia.org/wiki/' || replace(p_title, ' ', '_'), 'C', 100, 100, 'Catégorie O9')
  returning id
$$;

create function pg_temp.friends(p_a uuid, p_b uuid) returns void language sql as $$
  insert into public.friendships (requester_id, addressee_id, status) values (p_a, p_b, 'accepted')
$$;

-- Guilde de p_leader par guild_create ; chaque membre devient ami du chef, est invité par lui et rejoint.
create function pg_temp.guild(p_leader uuid, p_members uuid[] default '{}') returns uuid language plpgsql as $$
declare g uuid; m uuid; begin
  g := (wm.guild_create(p_leader, left('Guilde ' || (select username from public.profiles where id = p_leader), 40)) -> 'guild' ->> 'id')::uuid;
  foreach m in array p_members loop
    perform pg_temp.friends(p_leader, m);
    perform wm.guild_invite(p_leader, m);
    perform wm.guild_join(m, g);
  end loop;
  return g;
end $$;

-- Victoire de p_winner sur p_loser par la vraie fin de partie (battle_finish, profils tenus) : points de guilde et ligne du membre.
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
  a := (wm.create_auction(p_seller, (wm.grant_copy(p_seller, pg_temp.card('O9 vente ' || gen_random_uuid()), false)).id, p_price, 60) ->> 'id')::uuid;
  update wm.user_state set list_window_count = 0 where user_id = p_seller;
  perform wm.place_bid(p_buyer, a, p_price);
  update wm.user_state set bid_window_count = 0 where user_id = p_buyer;
  update public.auctions set end_at = now() - interval '1 second' where id = a;
  assert (wm.settle_auction(a) ->> 'status') = 'settled_sold', 'vente réglée';
  return a;
end $$;

-- Ligne d'un membre dans la semaine en cours de sa guilde : [victoires, points de bataille, W des ventes] ; null sans ligne.
create function pg_temp.score(p_guild uuid, p_uid uuid) returns jsonb language sql as $$
  select jsonb_build_array(wins, score_battles, score_wb) from wm.guild_member_scores
  where guild_id = p_guild and user_id = p_uid and week_start = wm.week_start(now())
$$;

do $$ begin
  assert (select count(*) from public.profiles) = 0 and (select count(*) from public.guilds) = 0, 'base sans joueur ni guilde';
end $$;
select pg_temp.inv('début de 49');

-- Rejeu de 2480 deux fois (M5b-18, R-num ; 2000, 2440 et 2470 sont rejouées par 31, 34, 35 et 48, chacune suivie de 2480). Réglages des
-- fonctions neuves et redéfinies, aucun droit hors service_role, table fermée, trigger G1.
\ir ../migrations/2480_wm_social_extras.sql
\ir ../migrations/2490_wm_profile_extras.sql
\ir ../migrations/2480_wm_social_extras.sql
\ir ../migrations/2490_wm_profile_extras.sql
\ir ../migrations/2500_wm_presence.sql
\ir ../migrations/2530_wm_recent_day.sql
\ir ../migrations/2540_wm_m7_fixes.sql
do $$ declare fs text[] := array['account_export', 'chat_conversations', 'check_invariants', 'friendship_json', 'guild_board_me', 'guild_get', 'guild_member_scores_forget',
  'guild_members', 'guild_score_add', 'guild_week_members', 'leaderboard_top', 'player_tags', 'profile_get', 'profile_json']; begin
  assert (select array_agg(format('%s:%s:%s', proname, prosecdef, provolatile) order by proname)
    from pg_proc where pronamespace = 'wm'::regnamespace and proname = any (fs) and proconfig = array['search_path=""'])
    = array['account_export:t:v', 'chat_conversations:t:s', 'check_invariants:t:v', 'friendship_json:t:s', 'guild_board_me:t:s', 'guild_get:t:s',
      'guild_member_scores_forget:t:v', 'guild_members:t:s', 'guild_score_add:t:v', 'guild_week_members:t:s', 'leaderboard_top:t:s',
      'player_tags:t:s', 'profile_get:t:s', 'profile_json:t:s'], 'réglages des fonctions';
  assert not exists (select from pg_proc p where p.pronamespace = 'wm'::regnamespace and p.proname = any (fs)
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')
        or not has_function_privilege('service_role', p.oid, 'execute'))), 'droits';
  assert not has_table_privilege('authenticated', 'wm.guild_member_scores', 'select') and not has_table_privilege('anon', 'wm.guild_member_scores', 'select'),
    'table fermée';
  assert (select pg_get_triggerdef(oid) from pg_trigger where tgrelid = 'wm.deleted_accounts'::regclass and tgname = 'deleted_accounts_guild_member_scores')
    = 'CREATE TRIGGER deleted_accounts_guild_member_scores AFTER INSERT ON wm.deleted_accounts FOR EACH ROW EXECUTE FUNCTION wm.guild_member_scores_forget()',
    'trigger G1';
end $$;

-- PRO et guilde d'un profil (profile_get) : profil public, privé lu par un tiers (aucune clé), privé lu par un ami ou par soi ; VIP vaut PRO ;
-- date de la demande d'ami.
do $$ declare v uuid := pg_temp.player('SoxVue'); a uuid := pg_temp.player('SoxPub'); b uuid := pg_temp.player('SoxPriv'); g uuid; r jsonb; begin
  update public.profiles set is_pro = true where id = a;
  update public.profiles set is_public = false where id = b;
  g := pg_temp.guild(a);
  r := wm.profile_get(v, 'SoxPub') -> 'profile';
  assert r -> 'pro' = 'true' and r -> 'guild' = jsonb_build_object('id', g, 'name', 'Guilde SoxPub'), 'public : ' || r::text;
  r := wm.profile_get(v, 'SoxPriv') -> 'profile';
  assert not (r ? 'pro' or r ? 'guild' or r ? 'bio'), 'privé lu par un tiers : ' || r::text;
  assert wm.profile_get(b, 'SoxPriv') -> 'profile' @> '{"pro": false, "guild": null}', 'soi';
  insert into public.friendships (requester_id, addressee_id) values (b, v);
  assert wm.profile_get(v, 'SoxPriv') #> '{friendship,created_at}' = (select to_jsonb(created_at) from public.friendships where requester_id = b),
    'date de la demande : ' || wm.profile_get(v, 'SoxPriv')::text;
  assert not (wm.profile_get(v, 'SoxPriv') -> 'profile' ? 'pro'), 'demande en attente : toujours privé';
  update public.friendships set status = 'accepted' where requester_id = b;
  update public.profiles set is_vip = true where id = b;
  r := wm.profile_get(v, 'SoxPriv') -> 'profile';
  assert r -> 'pro' = 'true' and r -> 'guild' = 'null', 'ami, VIP, sans guilde : ' || r::text;
  perform pg_temp.inv('profils');
end $$;

-- Amitiés (friendship_json, friends_list) : une demande en attente d'un profil privé ne dit rien de lui, celle d'un profil public dit tout ;
-- acceptée, les deux joueurs ont pro et guild.
do $$ declare v uuid := pg_temp.player('FsxVue'); p uuid := pg_temp.player('FsxPriv'); q uuid := pg_temp.player('FsxPub'); g uuid; f jsonb; x uuid;
  begin
  update public.profiles set is_public = false where id = p;
  g := pg_temp.guild(q);
  f := wm.friend_request(p, v) -> 'friendship';
  x := (f ->> 'id')::uuid;
  assert not (f -> 'requester' ? 'pro') and f -> 'addressee' @> '{"pro": false, "guild": null}', 'en attente, demandeur privé : ' || f::text;
  f := wm.friend_request(q, v) -> 'friendship';
  assert f -> 'requester' @> jsonb_build_object('pro', false, 'guild', jsonb_build_object('id', g, 'name', 'Guilde FsxPub')), 'public : ' || f::text;
  f := wm.friend_action(v, x, 'accept') -> 'friendship';
  assert f -> 'requester' @> '{"pro": false, "guild": null}', 'acceptée : ' || f::text;
  assert (select jsonb_agg(k -> 'requester' -> 'pro' order by k ->> 'created_at') from jsonb_array_elements(wm.friends_list(v) -> 'friendships') k)
    = '[false, false]', 'liste : ' || wm.friends_list(v)::text;
  perform pg_temp.inv('amitiés');
end $$;

-- Classement des joueurs (leaderboard_top, partagé) : pro et guild d'un profil public, rien d'un profil privé.
do $$ declare a uuid := pg_temp.player('LbxPub'); b uuid := pg_temp.player('LbxPriv'); o uuid := pg_temp.player('LbxAutre'); g uuid; e jsonb; begin
  update public.profiles set is_pro = true where id = a;
  update public.profiles set is_public = false where id = b;
  g := pg_temp.guild(a);
  perform pg_temp.win(a, o);
  perform pg_temp.win(b, o);
  e := (select jsonb_object_agg(k ->> 'username', k - array['rank', 'user_id', 'avatar_url'])
    from jsonb_array_elements(wm.leaderboard_top('battles', 'week') -> 'entries') k where k ->> 'user_id' in (a::text, b::text));
  assert e = jsonb_build_object('LbxPub', jsonb_build_object('username', 'LbxPub', 'value', 1, 'pro', true,
      'guild', jsonb_build_object('id', g, 'name', 'Guilde LbxPub')),
    'LbxPriv', '{"username": "LbxPriv", "value": 1}'::jsonb), 'entrées : ' || e::text;
  perform pg_temp.inv('classement');
end $$;

-- Statistiques par membre : guild_score_add écrit la ligne du membre avec le score de la guilde (victoire : une de plus et ses points ;
-- vente : ses W) ; rien sans guilde ni pour 0 ; la semaine passée à part. guild_members : ordre inchangé (le chef d'abord), avatar, pro,
-- guild, rang, victoires, W, points et karma ; « ta part » de guild_board_me = les points de la table ; départ puis retour : la ligne reste.
do $$ declare ws timestamptz := wm.week_start(now()); l uuid := pg_temp.player('MsxChef'); a uuid := pg_temp.player('MsxA', 1000);
  b uuid := pg_temp.player('MsxB'); o uuid := pg_temp.player('MsxAutre'); buyer uuid := pg_temp.player('MsxAcheteur', 5000); g uuid; h uuid;
  r jsonb; m jsonb; begin
  g := pg_temp.guild(l, array[a, b]);
  perform pg_temp.win(a, o);
  perform pg_temp.sale(a, buyer, 70);
  perform pg_temp.win(l, o);
  perform pg_temp.win(l, o);
  assert pg_temp.score(g, a) = '[1, 500, 70]' and pg_temp.score(g, l) = '[2, 1000, 0]', 'lignes : ' || pg_temp.score(g, a)::text;
  assert (select score_battles + score_wb from public.guild_weekly_scores where guild_id = g and week_start = ws)
    = (select sum(score_battles + score_wb) from wm.guild_member_scores where guild_id = g and week_start = ws), 'somme des membres = guilde';
  assert wm.guild_score_add(b, 'battles', 0, now()) = 0 and wm.guild_score_add(o, 'battles', 500, now()) = 0, 'rien à écrire';
  assert pg_temp.score(g, b) is null and not exists (select from wm.guild_member_scores where user_id = o), 'aucune ligne';
  assert wm.guild_score_add(b, 'wb', 30, ws - interval '1 second') = 30, 'semaine passée';
  assert pg_temp.score(g, b) is null and (select jsonb_build_array(wins, score_wb) from wm.guild_member_scores
    where guild_id = g and user_id = b and week_start = ws - interval '7 days') = '[0, 30]', 'ligne de la semaine passée';
  -- Karma : un don fait par B (la métrique guild_donations des succès) ; avatar et PRO de A.
  with w as (insert into public.guild_wishlists (guild_id, user_id, card_id, fulfilled_at) values (g, a, pg_temp.card('O9 don'), now()) returning id)
  insert into public.guild_donations (guild_id, wishlist_id, donor_id, recipient_id, user_card_id) select g, id, b, a, gen_random_uuid() from w;
  update public.profiles set avatar_url = 'https://upload.wikimedia.org/o9.jpg', is_pro = true where id = a;
  r := wm.guild_members(b);
  assert r -> 'members' -> 0 ->> 'user_id' = l::text, 'le chef d''abord : ' || r::text;
  -- Présence (2500, O8) : vérifiée par 51_presence.
  assert (select jsonb_object_agg(k ->> 'username', k - array['profile', 'user', 'id', 'user_id', 'username', 'joined_at', 'role', 'guild',
      'online', 'last_seen_at']) from jsonb_array_elements(r -> 'members') k) = jsonb_build_object(
    'MsxChef', '{"avatar_url": null, "pro": false, "rank": 1, "wins": 2, "wb": 0, "points": 1000, "karma": 0}'::jsonb,
    'MsxA', '{"avatar_url": "https://upload.wikimedia.org/o9.jpg", "pro": true, "rank": 2, "wins": 1, "wb": 70, "points": 570, "karma": 0}'::jsonb,
    'MsxB', '{"avatar_url": null, "pro": false, "rank": 3, "wins": 0, "wb": 0, "points": 0, "karma": 1}'::jsonb), 'membres : ' || r::text;
  assert r -> 'members' -> 0 -> 'guild' = jsonb_build_object('id', g, 'name', 'Guilde MsxChef'), 'guilde des membres';
  -- Égalité de points : même rang (A rejoint le chef à 1000 par une vente de 430).
  perform pg_temp.sale(a, buyer, 430);
  assert (select jsonb_object_agg(k ->> 'username', k -> 'rank') from jsonb_array_elements(wm.guild_members(l) -> 'members') k)
    = '{"MsxChef": 1, "MsxA": 1, "MsxB": 3}', 'égaux : ' || wm.guild_members(l)::text;
  -- Ta part : la ligne de la table, comme le tableau des membres.
  m := wm.guild_board_me(a) -> 'mine';
  assert jsonb_build_array(m -> 'my_wins', m -> 'my_wb', m -> 'my_score') = '[1, 500, 1000]', 'ta part : ' || m::text;
  -- Départ puis retour dans la même guilde la même semaine : la ligne reste (2470 la perdait).
  perform wm.guild_leave(a);
  perform wm.guild_invite(l, a);
  perform wm.guild_join(a, g);
  m := wm.guild_board_me(a) -> 'mine';
  assert jsonb_build_array(m -> 'my_wins', m -> 'my_score') = '[1, 1000]', 'retour : ' || m::text;
  -- Partie dans une autre guilde : sa ligne reste à G (et compte dans son total), H commence à zéro.
  perform wm.guild_leave(a);
  h := pg_temp.guild(o, array[a]);
  assert pg_temp.score(g, a) = '[1, 500, 500]', 'ligne gardée à G';
  assert (select jsonb_build_array(rnk, points) from wm.guild_week_members(h) where user_id = a) = '[1, 0]', 'zéro dans H';
  perform pg_temp.win(a, buyer);
  assert pg_temp.score(h, a) = '[1, 500, 0]' and pg_temp.score(g, a) = '[1, 500, 500]', 'victoire suivante à H';
  perform pg_temp.inv('statistiques');
end $$;

-- guild_get : invitations (avatar de l'invitant, membres, rang de la semaine ou null) ; week_members : les cinq meilleurs de la semaine
-- (points > 0) et sa propre ligne, même à 0 ; sans guilde, [].
do $$ declare k uuid[] := array(select pg_temp.player('WmxK' || i) from generate_series(0, 6) i); z uuid := pg_temp.player('WmxInvite');
  n uuid := pg_temp.player('WmxNeuve'); q uuid[] := array(select pg_temp.player('WmxQ' || i) from generate_series(0, 2) i);
  g uuid; h uuid; r jsonb; i int; begin
  g := pg_temp.guild(k[1], k[2:7]);
  for i in 2 .. 7 loop
    perform wm.guild_score_add(k[i], 'wb', 10 * (i - 1), now());
  end loop;
  -- k[7] 60, k[6] 50, … k[2] 10, k[1] (le chef) 0.
  assert (select jsonb_agg(e ->> 'username') from jsonb_array_elements(wm.guild_get(k[1]) -> 'week_members') e)
    = '["WmxK6", "WmxK5", "WmxK4", "WmxK3", "WmxK2", "WmxK0"]', 'chef à 0 : ' || (wm.guild_get(k[1]) -> 'week_members')::text;
  assert (select jsonb_agg(e ->> 'username') from jsonb_array_elements(wm.guild_get(k[2]) -> 'week_members') e)
    = '["WmxK6", "WmxK5", "WmxK4", "WmxK3", "WmxK2", "WmxK1"]', 'sixième';
  r := wm.guild_get(k[7]) -> 'week_members';
  assert jsonb_array_length(r) = 5 and r -> 0 = jsonb_build_object('user_id', k[7], 'username', 'WmxK6', 'avatar_url', null, 'role', 'member',
    'rank', 1, 'wins', 0, 'wb', 60, 'points', 60, 'pro', false, 'guild', jsonb_build_object('id', g, 'name', 'Guilde WmxK0')), 'en tête : ' || r::text;
  assert r -> 4 ->> 'rank' = '5' and wm.guild_get(k[1]) -> 'week_members' -> 5 ->> 'rank' = '7', 'rangs';
  assert wm.guild_get(z) -> 'week_members' = '[]', 'sans guilde';
  -- Un autre membre à 0 n'y est pas, même quand les cinq places ne sont pas prises.
  perform pg_temp.guild(q[1], q[2:3]);
  perform wm.guild_score_add(q[2], 'wb', 10, now());
  r := wm.guild_get(q[1]) -> 'week_members';
  assert (select jsonb_agg(e ->> 'username') from jsonb_array_elements(r) e) = '["WmxQ1", "WmxQ0"]', 'autre membre à 0 : ' || r::text;
  -- Invitations : la guilde de K (210 points cette semaine) et une neuve sans point.
  update public.profiles set avatar_url = 'https://upload.wikimedia.org/k0.jpg' where id = k[1];
  perform pg_temp.friends(k[1], z);
  perform wm.guild_invite(k[1], z);
  h := pg_temp.guild(n);
  perform pg_temp.friends(n, z);
  perform wm.guild_invite(n, z);
  r := (select jsonb_object_agg(e ->> 'guild_name', e - array['guild_id', 'guild_name', 'created_at']) from jsonb_array_elements(wm.guild_get(z) -> 'invites') e);
  assert r = jsonb_build_object(
    'Guilde WmxK0', jsonb_build_object('inviter_username', 'WmxK0', 'inviter_avatar_url', 'https://upload.wikimedia.org/k0.jpg', 'member_count', 7,
      'rank', (select rnk from wm.guild_week_values() where guild_id = g)),
    'Guilde WmxNeuve', '{"inviter_username": "WmxNeuve", "inviter_avatar_url": null, "member_count": 1, "rank": null}'::jsonb), 'invitations : ' || r::text;
  perform pg_temp.inv('guild_get');
end $$;

-- Conversations : last_sender_id, l'auteur du dernier message de chaque fil.
do $$ declare a uuid := pg_temp.player('ChxA'); b uuid := pg_temp.player('ChxB'); c uuid := pg_temp.player('ChxC'); r jsonb; begin
  perform pg_temp.friends(a, b);
  perform pg_temp.friends(a, c);
  perform wm.chat_send(a, b, 'Salut');
  perform wm.chat_send(c, a, 'Coucou');
  r := (select jsonb_object_agg(e ->> 'peer_username', e -> 'last_sender_id') from jsonb_array_elements(wm.chat_conversations(a) -> 'conversations') e);
  assert r = jsonb_build_object('ChxB', a, 'ChxC', c), 'auteurs : ' || r::text;
  -- now() est figé pour la transaction : les deux premiers messages reculent d'une minute.
  update public.chat_messages set created_at = now() - interval '1 minute' where sender_id in (a, c);
  perform wm.chat_send(b, a, 'Re');
  assert wm.chat_conversations(a) #> '{conversations,0}' @> jsonb_build_object('peer_id', b, 'last_sender_id', b, 'last_message', 'Re'),
    wm.chat_conversations(a)::text;
  perform pg_temp.inv('conversations');
end $$;

-- Semaine en cours au déploiement (rejeu de 2480) : une ligne manquante est relue des sources (victoires finies depuis l'entrée dans la
-- guilde ou le lundi, ventes réglées ; une victoire créditée de 0 point, barème à 0, ne compte pas, comme dans guild_score_add) ; une ligne
-- déjà là reste telle quelle.
create temp table backfill as select g.id g, (select id from public.profiles where username = 'MsxChef') l,
  (select id from public.profiles where username = 'WmxK6') k from public.guilds g where g.name = 'Guilde MsxChef';
update wm.config set value = jsonb_set(value, '{guild_points_win}', '0') where key = 'battle';
select pg_temp.win(l, k) from backfill;
update wm.config set value = jsonb_set(value, '{guild_points_win}', '500') where key = 'battle';
delete from wm.guild_member_scores where user_id = (select l from backfill) and week_start = wm.week_start(now());
update wm.guild_member_scores set wins = 9 where user_id = (select k from backfill) and week_start = wm.week_start(now());
\ir ../migrations/2480_wm_social_extras.sql
\ir ../migrations/2490_wm_profile_extras.sql
\ir ../migrations/2500_wm_presence.sql
\ir ../migrations/2530_wm_recent_day.sql
\ir ../migrations/2540_wm_m7_fixes.sql
do $$ declare b backfill; begin
  select * into b from backfill;
  assert pg_temp.score(b.g, b.l) = '[2, 1000, 0]', 'ligne du chef relue des sources : ' || coalesce(pg_temp.score(b.g, b.l)::text, 'null');
  assert (select wins from wm.guild_member_scores where user_id = b.k and week_start = wm.week_start(now())) = 9, 'ligne gardée';
  update wm.guild_member_scores set wins = 0 where user_id = b.k and week_start = wm.week_start(now());
  perform pg_temp.inv('rattrapage');
end $$;

-- Export (droit d'accès) : ses lignes, toutes semaines ; suppression du compte (G1) : effacées par le trigger, avec l'adhésion.
do $$ declare b uuid := (select id from public.profiles where username = 'MsxB'); x jsonb; begin
  x := wm.account_export(b) #> '{guild,scores}';
  assert x = (select jsonb_agg(to_jsonb(s) order by s.week_start, s.guild_id) from wm.guild_member_scores s where s.user_id = b)
    and jsonb_array_length(x) = 1, 'export : ' || x::text;
  perform wm.account_delete(b, 'MsxB');
  assert not exists (select from wm.guild_member_scores where user_id = b), 'statistiques gardées par la pierre tombale';
  perform pg_temp.inv('après la suppression');
  -- Garde-fou de check_invariants : une ligne écrite après la pierre tombale (le trigger ne joue plus) est signalée, une fois par joueur.
  insert into wm.guild_member_scores (guild_id, week_start, user_id, wins, score_battles, score_wb)
  select id, wm.week_start(now()) - w * interval '1 week', b, 1, 500, 0 from public.guilds, generate_series(0, 1) w where name = 'Guilde MsxChef';
  assert wm.check_invariants() = jsonb_build_array(jsonb_build_object('check', 'deleted_account', 'user_id', b, 'problem', 'guild_member_scores')),
    wm.check_invariants()::text;
  delete from wm.guild_member_scores where user_id = b;
end $$;

select pg_temp.inv('fin de 49');
