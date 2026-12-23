-- Profil, paramètres et notifications enrichis (2490_wm_profile_extras.sql, M6c Task 25, O10) : statistiques, rang et succès récents
-- d'un profil (profile_get) ; sujets push en plus ; « Pro depuis » (subscriptions.started_at, shop_state) ; contact (contact_send, file du
-- staff, admin_contact_done) et débit partagé (rate_take, email_change_take) ; rareté et image des notifications d'enchère
-- (notification_data, notifications_list) ; vitrine en une écriture (showcase_set_all) ; « Réduire les animations » (get_prefs,
-- set_pref) ; effacement G1, export et garde-fou de check_invariants. Une seule transaction pour tout le fichier (now() figé).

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
  insert into public.cards (wikipedia_title, wikipedia_url, rarity, atk, def, category, image_url)
  values (p_title, 'https://fr.wikipedia.org/wiki/' || replace(p_title, ' ', '_'), p_rarity, 100, 100, 'Catégorie O10',
    'https://upload.wikimedia.org/o10/' || replace(p_title, ' ', '_') || '.jpg')
  returning id
$$;

-- Victoire de p_winner sur p_loser par la vraie fin de partie (battle_finish, profils tenus), comme 49.
create function pg_temp.win(p_winner uuid, p_loser uuid) returns uuid language plpgsql as $$
declare x uuid; begin
  insert into public.battles (challenger_id, opponent_id, status, game_state) values (p_winner, p_loser, 'active', '{"players": {}, "turnHistory": []}')
  returning id into x;
  perform wm.lock_users(array[p_winner, p_loser]);
  perform wm.battle_finish(x, p_winner);
  return x;
end $$;

-- Mise en vente par p_seller d'une copie R à image, puis mise de p_bidder : l'enchère active, son séquestre en place.
create function pg_temp.auction(p_seller uuid, p_bidder uuid, p_price int) returns uuid language plpgsql as $$
declare a uuid; begin
  a := (wm.create_auction(p_seller, (wm.grant_copy(p_seller, pg_temp.card('O10 vente ' || gen_random_uuid(), 'R'), false)).id, p_price, 60) ->> 'id')::uuid;
  update wm.user_state set list_window_count = 0 where user_id = p_seller;
  perform wm.place_bid(p_bidder, a, p_price);
  update wm.user_state set bid_window_count = 0 where user_id = p_bidder;
  return a;
end $$;

do $$ begin
  assert (select count(*) from public.profiles) = 0, 'base sans joueur';
end $$;
select pg_temp.inv('début de 50');

-- Rejeu de 2490 deux fois, puis de 2530 et 2540 (M5b-18, R-num : chaque test qui rejoue 2480 rejoue 2490, 2500, 2530 et 2540 après elle). Réglages des fonctions neuves et
-- redéfinies, aucun droit hors service_role, tables fermées, trigger G1, colonnes.
\ir ../migrations/2490_wm_profile_extras.sql
\ir ../migrations/2490_wm_profile_extras.sql
\ir ../migrations/2500_wm_presence.sql
\ir ../migrations/2530_wm_recent_day.sql
\ir ../migrations/2530_wm_recent_day.sql
\ir ../migrations/2540_wm_m7_fixes.sql
do $$ declare fs text[] := array['account_export', 'admin_contact_done', 'check_invariants', 'contact_forget', 'contact_send', 'email_change_take',
  'get_prefs', 'notification_data', 'notifications_list', 'profile_get', 'rate_take', 'set_pref', 'shop_state', 'showcase_set_all',
  'staff_dashboard']; begin
  assert (select array_agg(format('%s:%s:%s', proname, prosecdef, provolatile) order by proname)
    from pg_proc where pronamespace = 'wm'::regnamespace and proname = any (fs) and proconfig = array['search_path=""'])
    = array['account_export:t:v', 'admin_contact_done:t:v', 'check_invariants:t:v', 'contact_forget:t:v', 'contact_send:t:v',
      'email_change_take:t:v', 'get_prefs:t:v', 'notification_data:t:s', 'notifications_list:t:s', 'profile_get:t:s', 'rate_take:t:v',
      'set_pref:t:v', 'shop_state:t:s', 'showcase_set_all:t:v', 'staff_dashboard:t:s'], 'réglages des fonctions';
  assert not exists (select from pg_proc p where p.pronamespace = 'wm'::regnamespace and p.proname = any (fs)
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')
        or not has_function_privilege('service_role', p.oid, 'execute'))), 'droits';
  assert not exists (select from unnest(array['wm.contact_messages', 'wm.rate_events']) t
    where has_table_privilege('authenticated', t, 'select') or has_table_privilege('anon', t, 'select')), 'tables fermées';
  assert (select pg_get_triggerdef(oid) from pg_trigger where tgrelid = 'wm.deleted_accounts'::regclass and tgname = 'deleted_accounts_contact')
    = 'CREATE TRIGGER deleted_accounts_contact AFTER INSERT ON wm.deleted_accounts FOR EACH ROW EXECUTE FUNCTION wm.contact_forget()', 'trigger G1';
  -- Chemin d'écriture (P5) : lock_timeout à 2 s avant le verrou du joueur.
  assert tests.lock_timeout_violations(array['contact_send', 'email_change_take', 'set_pref', 'showcase_set_all']) is null,
    'lock_timeout : ' || tests.lock_timeout_violations(array['contact_send', 'email_change_take', 'set_pref', 'showcase_set_all']);
  -- set_prefs garde sa signature (Global Constraints) : la préférence neuve passe par set_pref.
  assert (select array_agg(pg_get_function_identity_arguments(oid)) from pg_proc where pronamespace = 'wm'::regnamespace and proname = 'set_prefs')
    = array['p_uid uuid, p_sounds boolean, p_hide_sensitive boolean, p_is_public boolean'], 'set_prefs inchangée';
end $$;

-- Sujets push (O10) : les 13 de 1800 et les 11 des batailles, des succès et de la guilde, triés ; un joueur peut les activer.
do $$ declare u uuid := pg_temp.player('PshO10'); t jsonb := (select value from wm.config where key = 'push_types'); begin
  assert jsonb_array_length(t) = 24 and t = (select jsonb_agg(x order by x) from jsonb_array_elements_text(t) x), 'triés : ' || t::text;
  assert t @> '["auction_outbid", "chat_message", "battle_invite", "battle_attacked", "achievement_unlocked", "guild_invite", "guild_donation"]',
    'familles : ' || t::text;
  assert wm.notification_prefs_set(u, array['battle_invite', 'achievement_unlocked', 'guild_kicked']) -> 'push_types'
    = '["achievement_unlocked", "battle_invite", "guild_kicked"]', 'sujets neufs acceptés';
  assert pg_temp.err(format('select wm.notification_prefs_set(%L, array[''pro_started''])', u)) ->> 'status' = '400', 'paiement : cloche seulement';
end $$;

-- « Réduire les animations » : défaut faux ; set_pref l'écrit et rend get_prefs ; liste blanche ; set_prefs ne le touche pas.
do $$ declare u uuid := pg_temp.player('PrfO10'); begin
  assert wm.get_prefs(u) = '{"sounds": true, "hide_sensitive": true, "is_public": true, "reduce_motion": false, "hide_presence": false}', wm.get_prefs(u)::text;
  assert wm.set_pref(u, 'reduce_motion', true) = '{"sounds": true, "hide_sensitive": true, "is_public": true, "reduce_motion": true, "hide_presence": false}', 'écrite';
  assert wm.set_prefs(u, false, null, null) ->> 'reduce_motion' = 'true', 'set_prefs la garde';
  assert pg_temp.err(format('select wm.set_pref(%L, ''sounds'', true)', u)) = '{"status": 400, "code": "invalid_request", "error": "Préférence inconnue",
    "message": "Préférence inconnue"}', 'liste blanche';
  assert pg_temp.err(format('select wm.set_pref(%L, ''reduce_motion'', null)', u)) ->> 'status' = '400', 'valeur nulle';
  assert pg_temp.err(format('select wm.set_pref(%L, ''x; drop table wm.config'', true)', u)) ->> 'status' = '400', 'nom refusé avant format';
  assert wm.set_pref(u, 'reduce_motion', false) ->> 'reduce_motion' = 'false', 'remise à faux';
end $$;

-- Notifications d'enchère : notification_data ajoute la rareté de la copie aux clés de 1600 (rien de la carte n'est figé) ; la cloche
-- (notifications_list) y joint l'image et les drapeaux actuels de la carte : une décision du staff après la notification s'y voit.
do $$ declare s uuid := pg_temp.player('VdrO10'); b uuid := pg_temp.player('AchO10', 500); c uuid := pg_temp.player('SurO10', 500); a uuid;
  k uuid; d jsonb; begin
  a := pg_temp.auction(s, b, 20);
  k := (select card_id from public.auctions where id = a);
  d := wm.notification_data('auction_won', a, 20);
  assert d = (select jsonb_build_object('auction_id', a, 'card_id', k, 'card_title', x.wikipedia_title, 'wikipedia_title', x.wikipedia_title,
      'amount', 20, 'rarity', 'R') from public.cards x where x.id = k), 'données : ' || d::text;
  assert wm.notification_data('wishlist_listed', a) ? 'end_at' and wm.notification_data('wishlist_listed', a) ->> 'rarity' = 'R', 'souhait';
  perform wm.place_bid(c, a, 30);
  assert (select data from public.notifications where user_id = b and type = 'auction_outbid') ->> 'rarity' = 'R', 'surenchère';
  d := wm.notifications_list(b) -> 'notifications' -> 0;
  assert d -> 'data' = (select n.data || jsonb_build_object('image_url', x.image_url, 'hide_image', false, 'nsfw_image', false)
    from public.notifications n, public.cards x where n.user_id = b and n.type = 'auction_outbid' and x.id = k), 'cloche : ' || d::text;
  -- Décision du staff après la notification (admin_card_flags : masquée et sensible) : la cloche suit.
  update public.cards set hide_image = true, nsfw_image = true where id = k;
  d := wm.notifications_list(b) -> 'notifications' -> 0 -> 'data';
  assert d ->> 'hide_image' = 'true' and d ->> 'nsfw_image' = 'true', 'drapeaux relus : ' || d::text;
  -- Une notification sans rareté (d'avant 2490) ou d'un autre type ne reçoit rien ; une carte absente du catalogue : sans image.
  insert into public.notifications (user_id, type, data) values
    (b, 'auction_sold', jsonb_build_object('auction_id', a, 'card_id', k, 'card_title', 'Ancienne')),
    (b, 'trade_received', jsonb_build_object('trade_id', gen_random_uuid(), 'card_id', 'pas un uuid')),
    (b, 'wishlist_listed', jsonb_build_object('auction_id', gen_random_uuid(), 'card_id', gen_random_uuid(), 'card_title', 'Partie',
      'rarity', 'C'));
  assert (select jsonb_object_agg(e -> 'data' ->> 'card_title', e -> 'data' ?| array['image_url', 'hide_image', 'nsfw_image'])
    from jsonb_array_elements(wm.notifications_list(b) -> 'notifications') e where e ->> 'type' <> 'trade_received')
    = jsonb_build_object('Ancienne', false, 'Partie', true, (select wikipedia_title from public.cards where id = k), true), 'types et rareté';
  assert (select e -> 'data' from jsonb_array_elements(wm.notifications_list(b) -> 'notifications') e where e -> 'data' ->> 'card_title' = 'Partie')
    @> '{"image_url": null, "hide_image": false, "nsfw_image": false}', 'carte absente';
  delete from public.notifications where user_id = b and type in ('auction_sold', 'trade_received', 'wishlist_listed');
  perform pg_temp.inv('notifications');
end $$;

-- Statistiques, rang et succès récents (profile_get) : soi, un ami d'un profil privé, un profil public ; rien (clés nulles) pour un profil
-- privé lu par un tiers.
do $$ declare me uuid := pg_temp.player('StsO10', 500); f uuid := pg_temp.player('StfO10', 500); x uuid := pg_temp.player('StxO10'); a uuid;
  r jsonb; begin
  perform pg_temp.win(me, f);
  perform pg_temp.win(me, f);
  perform pg_temp.win(f, me);
  a := pg_temp.auction(f, me, 15);
  update public.auctions set end_at = now() - interval '1 second' where id = a;
  assert (wm.settle_auction(a) ->> 'status') = 'settled_sold', 'vente réglée';
  insert into public.trades (initiator_id, recipient_id, status, expires_at) values (me, f, 'accepted', now() + interval '1 day');
  update wm.user_stats set packs_opened = 7 where user_id = me;
  perform wm.grant_copy(me, pg_temp.card('O10 copie ' || n), false) from generate_series(1, 2) n;
  insert into public.user_achievements (user_id, achievement_id, unlocked_at)
  select me, id, now() - row_number() over (order by sort_order, id) * interval '1 hour' from public.achievements order by sort_order, id limit 5;
  r := wm.profile_get(me, 'StsO10');
  assert r -> 'stats' = '{"cards": 3, "distinct": 3, "packs_opened": 7, "battles_won": 2, "battles_played": 3, "sales": 0, "trades": 1,
    "auctions_won": 1}', 'soi : ' || (r -> 'stats')::text;
  assert r -> 'rank' = '1', 'rang : ' || coalesce(r ->> 'rank', 'null');
  assert jsonb_array_length(r -> 'recent_achievements') = 4 and r #> '{recent_achievements,0}' = (select jsonb_build_object('id', a.id,
      'title', a.title, 'description', a.description, 'category', a.category, 'unlocked_at', u.unlocked_at) from public.user_achievements u
      join public.achievements a on a.id = u.achievement_id where u.user_id = me order by u.unlocked_at desc limit 1),
    'succès : ' || (r -> 'recent_achievements')::text;
  assert (select bool_and((e ->> 'unlocked_at')::timestamptz >= (n ->> 'unlocked_at')::timestamptz) from jsonb_array_elements(r -> 'recent_achievements')
    with ordinality e(e, i) join jsonb_array_elements(r -> 'recent_achievements') with ordinality n(n, j) on j = i + 1), 'du plus récent';
  r := wm.profile_get(me, 'StfO10');
  assert r #>> '{stats,sales}' = '1' and r #>> '{stats,battles_won}' = '1' and r -> 'rank' = '2' and r -> 'recent_achievements' = '[]', 'public : ' || r::text;
  update public.profiles set is_public = false where id = me;
  r := wm.profile_get(x, 'StsO10');
  assert r ? 'stats' and r -> 'stats' = 'null' and r -> 'rank' = 'null' and r -> 'recent_achievements' = 'null', 'privé lu par un tiers : ' || r::text;
  insert into public.friendships (requester_id, addressee_id, status) values (me, x, 'accepted');
  -- Succès récents d'un autre : le jour (de Paris) seul, jamais l'heure ; les siens à la seconde (ci-dessus).
  update public.user_achievements set unlocked_at = '2026-01-10 23:30+00' where user_id = me
    and achievement_id = (select id from public.achievements order by sort_order, id limit 1);
  update public.user_achievements set unlocked_at = '2026-01-09 12:00+00' where user_id = me and unlocked_at <> '2026-01-10 23:30+00';
  r := wm.profile_get(x, 'StsO10');
  assert r #>> '{stats,battles_played}' = '3', 'ami';
  assert (select jsonb_agg(e -> 'unlocked_at') from jsonb_array_elements(r -> 'recent_achievements') e)
    = '["2026-01-11", "2026-01-09", "2026-01-09", "2026-01-09"]', 'au jour : ' || (r -> 'recent_achievements')::text;
  assert (wm.profile_get(me, 'StsO10') #>> '{recent_achievements,0,unlocked_at}')::timestamptz = '2026-01-10 23:30+00', 'soi, à la seconde';
  assert wm.profile_get(x, 'StxO10') -> 'rank' = 'null', 'hors classement';
  perform pg_temp.inv('statistiques');
end $$;

-- « Pro depuis » : posé à l'insertion d'un abonnement (défaut, stripe_apply ne le nomme pas), gardé par la mise à jour, servi par shop_state ;
-- au rejeu, une ligne sans date reprend celle du premier pro_started de l'abonnement, ou reste nulle.
do $$ declare u uuid := pg_temp.player('ProO10'); v uuid := pg_temp.player('PrvO10'); begin
  insert into wm.subscriptions (id, user_id, customer_id, status, event_created) values ('sub_o10_a', u, 'cus_o10', 'active', now());
  update public.profiles set is_pro = true where id = u;
  update wm.subscriptions set status = 'past_due', event_created = now() where id = 'sub_o10_a';
  assert (select started_at from wm.subscriptions where id = 'sub_o10_a') = now(), 'défaut';
  assert wm.shop_state(u) #> '{me,subscription}' @> jsonb_build_object('status', 'past_due', 'started_at', now()), wm.shop_state(u)::text;
  insert into wm.subscriptions (id, user_id, customer_id, status, event_created, started_at)
  values ('sub_o10_b', v, 'cus_o10b', 'canceled', now(), null), ('sub_o10_c', v, 'cus_o10b', 'canceled', now(), null);
  insert into public.notifications (user_id, type, data, created_at) values
    (v, 'pro_started', '{"subscription_id": "sub_o10_b"}', '2026-03-02'), (v, 'pro_started', '{"subscription_id": "sub_o10_b"}', '2026-05-02');
end $$;
\ir ../migrations/2490_wm_profile_extras.sql
\ir ../migrations/2500_wm_presence.sql
\ir ../migrations/2530_wm_recent_day.sql
\ir ../migrations/2540_wm_m7_fixes.sql
do $$ begin
  assert (select started_at from wm.subscriptions where id = 'sub_o10_b') = '2026-03-02', 'premier pro_started';
  assert (select started_at from wm.subscriptions where id = 'sub_o10_c') is null, 'sans pro_started : nulle';
  assert (select started_at from wm.subscriptions where id = 'sub_o10_a') = now(), 'date posée gardée';
end $$;

-- Contact : un message (blancs de bord retirés), refus, débit (3 par heure : le 4e en 429, retry_after jusqu'à la sortie du premier) ; file
-- du staff (compte et messages ouverts du plus ancien, pseudo et adresse) ; « Marquer comme traité » (modérateur, rejouable, 404).
do $$ declare u uuid := pg_temp.player('CtcO10'); s uuid := pg_temp.player('StfCtcO10'); m uuid; d jsonb; begin
  insert into wm.staff (user_id, role) values (s, 'moderator');
  m := (wm.contact_send(u, 'bug', '  Une carte ne s''ouvre pas.  ') ->> 'id')::uuid;
  assert (select body from wm.contact_messages where id = m) = 'Une carte ne s''ouvre pas.', 'texte';
  update wm.contact_messages set created_at = now() - interval '50 minutes' where id = m;
  assert pg_temp.err(format('select wm.contact_send(%L, ''autre'', ''x'')', u)) = '{"status": 400, "code": "invalid_request",
    "error": "Message invalide", "message": "Message invalide"}', 'sujet inconnu';
  assert pg_temp.err(format('select wm.contact_send(%L, ''game'', ''   '')', u)) ->> 'status' = '400', 'vide';
  assert pg_temp.err(format('select wm.contact_send(%L, ''game'', %L)', u, E'\n\n\t\n ')) ->> 'status' = '400', 'fait de blancs';
  assert pg_temp.err(format('select wm.contact_send(%L, ''game'', repeat(''a'', 2001))', u)) ->> 'status' = '400', 'trop long';
  update wm.rate_events set at = now() - interval '50 minutes' where user_id = u;
  perform wm.contact_send(u, 'game', 'Deux');
  perform wm.contact_send(u, 'data', 'Trois');
  d := pg_temp.err(format('select wm.contact_send(%L, ''game'', ''Quatre'')', u));
  assert d = '{"status": 429, "error": "Le site demande de ralentir", "message": "Le site demande de ralentir", "retry_after": 600}', 'débit : ' || d::text;
  assert (select count(*) from wm.contact_messages where user_id = u) = 3, 'le refus n''écrit rien';
  update wm.rate_events set at = now() - interval '61 minutes' where user_id = u and at < now();
  perform wm.contact_send(u, 'billing', 'Quatre');
  assert (select count(*) from wm.rate_events where user_id = u and kind = 'contact') = 3, 'hors fenêtre purgée';
  d := wm.staff_dashboard(s);
  assert d -> 'contact_open' = '4' and d #> '{contact_messages,0}' = jsonb_build_object('id', m, 'subject', 'bug', 'body', 'Une carte ne s''ouvre pas.',
    'created_at', now() - interval '50 minutes', 'user_id', u, 'username', 'CtcO10', 'email', u || '@test.local'), 'file : ' || d::text;
  -- Au-delà de 20 messages ouverts, les plus anciens d'abord : aucun n'attend sans fin derrière les nouveaux.
  insert into wm.contact_messages (user_id, subject, body) select u, 'game', 'File longue' from generate_series(1, 20);
  d := wm.staff_dashboard(s);
  assert d -> 'contact_open' = '24' and jsonb_array_length(d -> 'contact_messages') = 20 and d #> '{contact_messages,0,id}' = to_jsonb(m),
    'file longue : ' || (d -> 'contact_messages')::text;
  delete from wm.contact_messages where body = 'File longue';
  assert pg_temp.err(format('select wm.admin_contact_done(%L, %L, ''Réponse envoyée'')', u, m)) ->> 'status' = '403', 'joueur refusé';
  assert pg_temp.err(format('select wm.admin_contact_done(%L, %L, ''x'')', s, m)) ->> 'status' = '400', 'motif trop court';
  assert wm.admin_contact_done(s, m, 'Réponse envoyée') = '{"ok": true}' and wm.admin_contact_done(s, m, 'Réponse envoyée') = '{"ok": true}',
    'traité, rejouable';
  assert (select done_by from wm.contact_messages where id = m) = s and wm.staff_dashboard(s) -> 'contact_open' = '3', 'hors file';
  assert (select jsonb_agg(jsonb_build_array(staff_id, action, target_type, target_id, reason, payload)) from wm.staff_actions where action = 'contact_done')
    = jsonb_build_array(jsonb_build_array(s, 'contact_done', 'user', u, 'Réponse envoyée', jsonb_build_object('message_id', m))), 'audit, une fois';
  assert pg_temp.err(format('select wm.admin_contact_done(%L, gen_random_uuid(), ''Réponse envoyée'')', s)) ->> 'status' = '404', 'introuvable';
end $$;

-- Changement d'adresse : l'adresse actuelle refusée sans être comptée ; 3 demandes par heure (rate_limits.email_change), comptées à part
-- du contact ; genre inconnu : erreur interne.
do $$ declare u uuid := pg_temp.player('MelO10'); begin
  assert pg_temp.err(format('select wm.email_change_take(%L, %L)', u, upper(u::text) || '@TEST.local')) = '{"status": 400,
    "code": "invalid_request", "error": "C''est déjà ton adresse courriel.", "message": "C''est déjà ton adresse courriel."}', 'la même';
  assert not exists (select from wm.rate_events where user_id = u), 'non comptée';
  perform wm.email_change_take(u, 'autre@test.local') from generate_series(1, 3);
  assert pg_temp.err(format('select wm.email_change_take(%L, ''autre@test.local'')', u)) ->> 'status' = '429', '4e demande';
  perform wm.contact_send(u, 'game', 'Toujours possible');
  begin
    perform wm.rate_take(u, 'inconnu');
    assert false, 'genre inconnu accepté';
  exception when sqlstate 'XX000' then null;
  end;
end $$;

-- Vitrine en une écriture : posée, remplacée (emplacements absents vidés), vidée ; refus (emplacement, doublons, copie d'un autre, plus
-- de 4) sans rien écrire.
do $$ declare u uuid := pg_temp.player('VitO10'); o uuid := pg_temp.player('VioO10'); c uuid[]; x uuid; r jsonb; begin
  select array_agg((wm.grant_copy(u, pg_temp.card('O10 vitrine ' || n), false)).id order by n) into c from generate_series(1, 5) n;
  x := (wm.grant_copy(o, pg_temp.card('O10 autre'), false)).id;
  r := wm.showcase_set_all(u, jsonb_build_array(jsonb_build_object('position', 3, 'user_card_id', c[1]), jsonb_build_object('position', 0, 'user_card_id', c[2])));
  assert r = wm.my_showcase(u) and (select array_agg(user_card_id order by position) from public.showcase where user_id = u) = array[c[2], c[1]], r::text;
  perform wm.showcase_set_all(u, jsonb_build_array(jsonb_build_object('position', 1, 'user_card_id', c[3])));
  assert (select array_agg(format('%s:%s', position, user_card_id)) from public.showcase where user_id = u) = array[format('1:%s', c[3])], 'remplacée';
  assert pg_temp.err(format('select wm.showcase_set_all(%L, %L)', u, jsonb_build_array(jsonb_build_object('position', 4, 'user_card_id', c[1]))))
    ->> 'error' = 'Emplacement de vitrine inconnu (0 à 3)', 'emplacement';
  assert pg_temp.err(format('select wm.showcase_set_all(%L, %L)', u, jsonb_build_array(jsonb_build_object('position', 0, 'user_card_id', c[1]),
    jsonb_build_object('position', 0, 'user_card_id', c[2])))) ->> 'error' = 'Emplacement de vitrine inconnu (0 à 3)', 'emplacement en double';
  assert pg_temp.err(format('select wm.showcase_set_all(%L, %L)', u, jsonb_build_array(jsonb_build_object('position', 0, 'user_card_id', c[1]),
    jsonb_build_object('position', 1, 'user_card_id', c[1])))) ->> 'error' = 'Cette carte est déjà dans ta vitrine', 'copie en double';
  assert pg_temp.err(format('select wm.showcase_set_all(%L, %L)', u, jsonb_build_array(jsonb_build_object('position', 0, 'user_card_id', x))))
    ->> 'status' = '403', 'copie d''un autre';
  -- Id en majuscules (z.uuid() l'accepte, showcase_put le reconnaît) : la même copie ; un id mal formé : 403, jamais une erreur interne.
  perform wm.showcase_set_all(u, jsonb_build_array(jsonb_build_object('position', 1, 'user_card_id', upper(c[3]::text))));
  assert pg_temp.err(format('select wm.showcase_set_all(%L, %L)', u, jsonb_build_array(jsonb_build_object('position', 0, 'user_card_id', c[3]),
    jsonb_build_object('position', 1, 'user_card_id', upper(c[3]::text))))) ->> 'error' = 'Cette carte est déjà dans ta vitrine', 'casse';
  assert pg_temp.err(format('select wm.showcase_set_all(%L, %L)', u, '[{"position": 0, "user_card_id": "x"}]')) ->> 'status' = '403', 'id';
  assert pg_temp.err(format('select wm.showcase_set_all(%L, %L)', u, (select jsonb_agg(jsonb_build_object('position', 0, 'user_card_id', y))
    from unnest(c) y))) ->> 'status' = '400', 'plus de 4';
  assert pg_temp.err(format('select wm.showcase_set_all(%L, %L)', u, '{"position": 0}')) ->> 'status' = '400', 'pas un tableau';
  assert (select count(*) from public.showcase where user_id = u) = 1, 'refus sans écriture';
  assert wm.showcase_set_all(u, '[]') -> 'showcase' = '[]', 'vidée';
end $$;

-- Export (droit d'accès) et suppression du compte (G1) : messages, demandes et « Pro depuis » exportés ; messages et demandes effacés par le
-- trigger ; garde-fou de check_invariants pour une ligne écrite après la pierre tombale.
do $$ declare u uuid := (select id from public.profiles where username = 'MelO10'); x jsonb; begin
  insert into wm.subscriptions (id, user_id, customer_id, status, event_created) values ('sub_o10_d', u, 'cus_o10d', 'canceled', now());
  x := wm.account_export(u);
  assert x -> 'contact_messages' = jsonb_build_array(jsonb_build_object('subject', 'game', 'body', 'Toujours possible', 'created_at', now(),
    'done_at', null)), 'export des messages : ' || (x -> 'contact_messages')::text;
  assert jsonb_array_length(x -> 'rate_events') = 4 and x #> '{rate_events,0}' = jsonb_build_object('kind', 'contact', 'at', now()),
    'export des demandes : ' || (x -> 'rate_events')::text;
  assert x #> '{subscriptions,0,started_at}' = to_jsonb(now()), 'export de « Pro depuis »';
  perform wm.account_delete(u, 'MelO10');
  assert not exists (select from wm.contact_messages where user_id = u) and not exists (select from wm.rate_events where user_id = u), 'effacés';
  perform pg_temp.inv('après la suppression');
  insert into wm.contact_messages (user_id, subject, body) values (u, 'game', 'Après'), (u, 'bug', 'Encore');
  insert into wm.rate_events (user_id, kind) values (u, 'contact');
  assert wm.check_invariants() @> jsonb_build_array(jsonb_build_object('check', 'deleted_account', 'user_id', u, 'problem', 'contact_messages'),
      jsonb_build_object('check', 'deleted_account', 'user_id', u, 'problem', 'rate_events'))
    and jsonb_array_length(wm.check_invariants()) = 2, wm.check_invariants()::text;
  delete from wm.contact_messages where user_id = u;
  delete from wm.rate_events where user_id = u;
end $$;

select pg_temp.inv('fin de 50');
