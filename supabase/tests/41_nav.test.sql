-- Compteurs de la coquille (2400_wm_nav.sql, M6c Task 5) : packs_now (stock sans écriture), nav_state (comptes bornés à 10), clé nav de
-- shop_state ; coût de nav_state sur un jeu réaliste (temps, un index par compteur). counts.collection : 2410 (Task 5b, 42_collection).
-- Une seule transaction pour tout le fichier (now() figé) : chaque bloc crée ses joueurs et ne filtre que sur eux.
-- check_invariants est global : une violation voulue se fait dans une sous-transaction annulée (WMT00, 27_market.test.sql:278-285).

create function pg_temp.inv(p_label text) returns void language plpgsql as $$ begin
  assert wm.check_invariants() = '[]'::jsonb, p_label || ' : ' || wm.check_invariants()::text;
end $$;

-- Joueur vérifié (wm.actor des réclamations de succès).
create function pg_temp.player(p_name text) returns uuid language plpgsql as $$
declare u uuid := tests.make_user(p_name); begin
  perform wm.set_human_verified(u);
  return u;
end $$;

create function pg_temp.counts(p_uid uuid) returns jsonb language sql as $$ select wm.nav_state(p_uid) -> 'counts' $$;
create function pg_temp.battle_h(p_key text) returns interval language sql as $$
  select make_interval(hours => (value ->> p_key)::int) from wm.config where key = 'battle'
$$;

select pg_temp.inv('début de 41');

-- Rejeu de 2400, deux fois : create or replace seulement ; réglages des trois fonctions.
\ir ../migrations/2400_wm_nav.sql
\ir ../migrations/2400_wm_nav.sql
-- Rejeu de 2410 après celui de 2400 (M5b-18) : nav_state retrouve counts.collection ; puis 2420 : shop_state retrouve rules.antisnipe.
\ir ../migrations/2410_wm_collection.sql
\ir ../migrations/2420_wm_pack_extras.sql
-- Puis 2440 (Task 20, O2), qui redéfinit draw_cards, battle_finish, grace_status, check_invariants et account_export (M5b-18).
\ir ../migrations/2440_wm_daily_quests.sql
-- Puis 2480 (Task 24, O9), qui redéfinit account_export (statistiques par membre) et guild_score_add (M5b-18).
\ir ../migrations/2480_wm_social_extras.sql
\ir ../migrations/2490_wm_profile_extras.sql
\ir ../migrations/2500_wm_presence.sql
\ir ../migrations/2530_wm_recent_day.sql
\ir ../migrations/2540_wm_m7_fixes.sql
do $$ begin
  assert (select array_agg(format('%s:%s:%s:%s', proname, prosecdef, provolatile, proconfig) order by proname)
    from pg_proc where pronamespace = 'wm'::regnamespace and proname in ('packs_now', 'nav_state', 'shop_state'))
    = array['nav_state:t:s:{"search_path=\"\""}', 'packs_now:t:s:{"search_path=\"\""}', 'shop_state:t:s:{"search_path=\"\""}'],
    'réglages des fonctions de 2400';
end $$;

-- packs_now : stock plein et horloge nulle inchangés ; régénération gratuite (600 s) et Pro (180 s), VIP comme Pro ; jamais au-delà de
-- pack_cap ; horloge en avance (écriture concurrente) sans retrait ; aucune écriture ; égal au stock qu'écrit sync_profile_packs (appel
-- dans une sous-transaction annulée, WMT00).
do $$ declare u uuid := tests.make_user('NavPacks'); p public.profiles; c tid; n int;
  cases jsonb := '[
    {"left": 10, "ago": "1 day", "pro": false, "vip": false, "want": 10, "label": "stock plein"},
    {"left": 2, "ago": null, "pro": false, "vip": false, "want": 2, "label": "horloge nulle"},
    {"left": 2, "ago": "25 minutes", "pro": false, "vip": false, "want": 4, "label": "gratuit"},
    {"left": 2, "ago": "10 minutes", "pro": true, "vip": false, "want": 5, "label": "Pro"},
    {"left": 2, "ago": "10 minutes", "pro": false, "vip": true, "want": 5, "label": "VIP"},
    {"left": 2, "ago": "1 day", "pro": false, "vip": false, "want": 10, "label": "plafond"},
    {"left": 2, "ago": "-5 minutes", "pro": false, "vip": false, "want": 2, "label": "horloge en avance"}]';
  k jsonb; begin
  for k in select jsonb_array_elements(cases) loop
    update public.profiles set pack_cap = 10, packs_remaining = (k ->> 'left')::int, is_pro = (k ->> 'pro')::boolean,
      is_vip = (k ->> 'vip')::boolean, packs_last_regen_at = now() - (k ->> 'ago')::interval
    where id = u returning * into p;
    c := (select ctid from public.profiles where id = u);
    assert wm.packs_now(p) = (k ->> 'want')::int, k ->> 'label' || ' : ' || wm.packs_now(p);
    assert (wm.nav_state(u) -> 'packs') = jsonb_build_object('available', (k ->> 'want')::int, 'cap', 10), k ->> 'label' || ' : nav_state';
    assert (select ctid from public.profiles where id = u) = c, k ->> 'label' || ' : profil écrit';
    begin
      perform tests.login(u);
      n := (select packs_remaining from public.sync_profile_packs(u));
      raise exception using errcode = 'WMT00';
    exception when sqlstate 'WMT00' then null;
    end;
    assert wm.packs_now(p) = n, k ->> 'label' || ' : sync_profile_packs écrirait ' || n;
  end loop;
end $$;

-- nav_state : clés exactes, tout à 0 pour un joueur neuf ; chaque compte pour le destinataire seul ; borne à 10 ; offre et défi échus,
-- bataille inactive au-delà de idle_loss_h : 0.
do $$ declare a uuid := pg_temp.player('NavA'); b uuid := pg_temp.player('NavB'); r jsonb; x uuid; ach uuid;
  zero jsonb := '{"battle": 0, "trades": 0, "achievements": 0, "friends": 0, "dms": 0, "collection": 0}'; begin
  r := wm.nav_state(a);
  assert (select array_agg(k order by k) from jsonb_object_keys(r) k) = array['avatar_url', 'counts', 'packs', 'username'], 'clés';
  assert r = jsonb_build_object('username', 'NavA', 'avatar_url', null, 'counts', zero,
    'packs', (select jsonb_build_object('available', packs_remaining, 'cap', pack_cap) from public.profiles where id = a)), r::text;
  assert pg_temp.counts(b) = zero, 'b neuf';
  update public.profiles set avatar_url = 'https://upload.wikimedia.org/x.png' where id = a;
  assert wm.nav_state(a) ->> 'avatar_url' = 'https://upload.wikimedia.org/x.png', 'avatar_url';

  -- Échanges : reçue 1, envoyée 0 ; échue encore pending (le cron ne l'a pas passée) 0 ; 12 reçues → 10.
  insert into public.trades (initiator_id, recipient_id, expires_at) values (a, b, now() + interval '1 hour') returning id into x;
  assert pg_temp.counts(b) ->> 'trades' = '1' and pg_temp.counts(a) ->> 'trades' = '0', 'offre reçue';
  update public.trades set expires_at = now() - interval '1 second' where id = x;
  assert pg_temp.counts(b) ->> 'trades' = '0', 'offre échue';
  update public.trades set status = 'declined', closed_at = now() where id = x;
  insert into public.trades (initiator_id, recipient_id, expires_at) select a, b, now() + interval '1 hour' from generate_series(1, 12);
  assert pg_temp.counts(b) ->> 'trades' = '10', 'borne à 10';
  update public.trades set status = 'cancelled', closed_at = now() where recipient_id = b and status = 'pending';
  assert pg_temp.counts(b) ->> 'trades' = '0', 'offres closes';

  -- Amis : demande reçue 1, envoyée 0 ; acceptée 0.
  insert into public.friendships (requester_id, addressee_id) values (a, b) returning id into x;
  assert pg_temp.counts(b) ->> 'friends' = '1' and pg_temp.counts(a) ->> 'friends' = '0', 'demande reçue';
  update public.friendships set status = 'accepted' where id = x;
  assert pg_temp.counts(b) ->> 'friends' = '0', 'demande acceptée';

  -- Messages : non lu reçu 1, envoyé 0 ; lu 0.
  insert into public.chat_messages (sender_id, recipient_id, content) values (a, b, 'Salut') returning id into x;
  assert pg_temp.counts(b) ->> 'dms' = '1' and pg_temp.counts(a) ->> 'dms' = '0', 'message non lu';
  update public.chat_messages set read = true where id = x;
  assert pg_temp.counts(b) ->> 'dms' = '0', 'message lu';

  -- Succès : débloqué non réclamé 1 ; réclamé (crédit compris) 0.
  ach := (select id from public.achievements order by sort_order limit 1);
  insert into public.user_achievements (user_id, achievement_id) values (b, ach);
  assert pg_temp.counts(b) ->> 'achievements' = '1' and pg_temp.counts(a) ->> 'achievements' = '0', 'succès à réclamer';
  perform wm.achievements_claim(b, ach);
  assert pg_temp.counts(b) ->> 'achievements' = '0', 'succès réclamé';

  -- Bataille (C9) : défi reçu 1 pour l'adversaire, 0 pour le défieur ; défi échu 0.
  insert into public.battles (challenger_id, opponent_id) values (a, b) returning id into x;
  assert pg_temp.counts(b) ->> 'battle' = '1' and pg_temp.counts(a) ->> 'battle' = '0', 'défi reçu';
  update public.battles set created_at = now() - pg_temp.battle_h('invite_ttl_h') where id = x;
  assert pg_temp.counts(b) ->> 'battle' = '0', 'défi échu';
  -- Choix des cartes : 1 pour chacun, puis 0 pour celui qui a posé son deck.
  update public.battles set status = 'deck_selection', created_at = now(), updated_at = now() where id = x;
  assert pg_temp.counts(a) ->> 'battle' = '1' and pg_temp.counts(b) ->> 'battle' = '1', 'choix des cartes';
  insert into public.battle_decks (battle_id, user_id, card_ids) values (x, a, array[gen_random_uuid(), gen_random_uuid(), gen_random_uuid()]);
  assert pg_temp.counts(a) ->> 'battle' = '0' and pg_temp.counts(b) ->> 'battle' = '1', 'deck posé';
  -- Attaque : au joueur de currentTurnUserId seulement.
  update public.battles set status = 'active', game_state = jsonb_build_object('phase', 'attack', 'currentTurnUserId', a) where id = x;
  assert pg_temp.counts(a) ->> 'battle' = '1' and pg_temp.counts(b) ->> 'battle' = '0', 'attaque de a';
  update public.battles set game_state = jsonb_build_object('phase', 'attack', 'currentTurnUserId', b) where id = x;
  assert pg_temp.counts(a) ->> 'battle' = '0' and pg_temp.counts(b) ->> 'battle' = '1', 'attaque de b';
  -- Quiz : au défenseur de pendingAttack, jamais à l'attaquant (dont currentTurnUserId reste l'id).
  update public.battles set game_state = jsonb_build_object('phase', 'quiz', 'currentTurnUserId', a,
    'pendingAttack', jsonb_build_object('attackerUserId', a, 'defenderId', b)) where id = x;
  assert pg_temp.counts(a) ->> 'battle' = '0' and pg_temp.counts(b) ->> 'battle' = '1', 'quiz de b';
  -- À mon tour mais inactive depuis idle_loss_h : perdue au prochain passage du cron, plus jouable.
  update public.battles set game_state = jsonb_build_object('phase', 'attack', 'currentTurnUserId', a),
    updated_at = now() - pg_temp.battle_h('idle_loss_h') where id = x;
  assert pg_temp.counts(a) ->> 'battle' = '0', 'bataille inactive';
  update public.battles set status = 'cancelled' where id = x;
  assert pg_temp.counts(a) = zero and pg_temp.counts(b) = zero, 'tout retombé : ' || pg_temp.counts(a) || pg_temp.counts(b);
  perform pg_temp.inv('nav_state');
end $$;

-- shop_state : clé nav = nav_state.
do $$ declare u uuid := tests.make_user('NavShop'); r jsonb; begin
  r := wm.shop_state(u);
  assert (select array_agg(k order by k) from jsonb_object_keys(r) k) = array['maintenance', 'me', 'nav', 'purchase', 'rules'], 'clés';
  assert r -> 'nav' = wm.nav_state(u), r::text;
end $$;

-- Coût (relu à chaque navigation par ShopProvider) : un joueur avec 2 000 copies, 300 offres reçues dont 200 closes, 200 batailles,
-- 500 messages, 100 amitiés et 51 succès, face à 100 autres joueurs, leurs 1 000 batailles, 9 900 offres en cours et 20 000 copies récentes ;
-- dernière visite de sa collection il y a 90 s (200 copies obtenues depuis) ; analyze. (a) moins de 20 ms ; (b) chaque sous-requête de
-- nav_state (même texte que le corps, vérifié dans prosrc ; uid et date de visite en littéraux, puis en paramètres :
-- plan générique) passe par son index.
do $$ declare u uuid := pg_temp.player('NavCout'); peers uuid[]; j json; q record; s text; begin
  peers := array(select tests.make_user('NavCoutP' || i) from generate_series(1, 100) i);
  insert into public.cards (wikipedia_title, wikipedia_url, rarity, atk, def, category)
  select 'Nav coût ' || i, 'https://fr.wikipedia.org/wiki/Nav_cout_' || i, (array['C', 'PC', 'R', 'SR', 'UR', 'L'])[1 + i % 6]::public.rarity,
    100, 100, 'Catégorie nav' from generate_series(1, 200) i;
  insert into public.user_cards (user_id, card_id, snapshot_title, snapshot_rarity, snapshot_category, snapshot_atk, snapshot_def, obtained_at)
  select u, c.id, c.wikipedia_title, c.rarity, c.category, c.atk, c.def, now() - make_interval(mins => n)
  from public.cards c, generate_series(1, 10) n where c.wikipedia_title like 'Nav coût %';
  -- 20 000 copies des autres joueurs, obtenues dans les mêmes 10 minutes : à l'échelle, l'index global des dates d'obtention
  -- (user_cards_obtained_idx) couvre les copies récentes de tous les joueurs, le lecteur n'en est qu'une petite part. Une visite ancienne
  -- (presque toutes ses copies nouvelles) passe par user_cards_user_id_idx : 10 lignes trouvées aussitôt, borné de même.
  insert into public.user_cards (user_id, card_id, snapshot_title, snapshot_rarity, snapshot_category, snapshot_atk, snapshot_def, obtained_at)
  select p, c.id, c.wikipedia_title, c.rarity, c.category, c.atk, c.def, now() - make_interval(mins => (1 + i % 10)::int)
  from public.cards c, unnest(peers) with ordinality x (p, i) where c.wikipedia_title like 'Nav coût %';
  -- 100 amitiés, dont 10 demandes reçues.
  insert into public.friendships (requester_id, addressee_id, status)
  select p, u, (case when i <= 10 then 'pending' else 'accepted' end)::public.friendship_status from unnest(peers) with ordinality x (p, i);
  -- 300 offres reçues : 200 closes, 100 en attente dont 20 échues.
  insert into public.trades (status, initiator_id, recipient_id, expires_at, closed_at)
  select (case when n < 3 then 'declined' else 'pending' end)::public.trade_status, p, u,
    now() + case when n = 3 and i <= 20 then interval '-1 hour' else interval '7 days' end, case when n < 3 then now() end
  from unnest(peers) with ordinality x (p, i), generate_series(1, 3) n;
  -- 200 batailles : 180 annulées, 20 ouvertes (une par paire : défis, choix des cartes, attaques), dans les deux sens.
  insert into public.battles (challenger_id, opponent_id, status, game_state)
  select case when (i + n) % 2 = 0 then p else u end, case when (i + n) % 2 = 0 then u else p end,
    (case when n = 2 or i > 20 then 'cancelled' when i <= 5 then 'pending' when i <= 10 then 'deck_selection' else 'active' end)::public.battle_status,
    case when n = 1 and i between 11 and 20 then jsonb_build_object('phase', 'attack', 'currentTurnUserId', case when i % 2 = 0 then u else p end) end
  from unnest(peers) with ordinality x (p, i), generate_series(1, 2) n;
  -- 1 000 batailles ouvertes et 9 900 offres en attente entre les autres joueurs : à l'échelle, les index partiels d'état
  -- (battles_pending_idx, battles_live_idx, trades_pending_expiry_idx) couvrent tous les joueurs, le lecteur n'en est qu'une petite part.
  insert into public.battles (challenger_id, opponent_id, status)
  select peers[i], peers[k], (case when (i + k) % 2 = 0 then 'pending' else 'active' end)::public.battle_status
  from generate_series(1, 100) i, generate_series(1, 100) k where i < k limit 1000;
  insert into public.trades (initiator_id, recipient_id, expires_at)
  select peers[i], peers[k], now() + interval '7 days' from generate_series(1, 100) i, generate_series(1, 100) k where i <> k;
  -- 500 messages, cinq par pair dans les deux sens, 10 non lus reçus.
  insert into public.chat_messages (sender_id, recipient_id, content, read, created_at)
  select case when n % 2 = 0 then u else p end, case when n % 2 = 0 then p else u end, 'Message ' || n, not (n = 5 and i <= 10),
    now() - make_interval(mins => n)
  from unnest(peers) with ordinality x (p, i), generate_series(1, 5) n;
  -- 51 succès débloqués, 41 réclamés (crédit compris).
  insert into public.user_achievements (user_id, achievement_id) select u, id from public.achievements;
  perform wm.achievements_claim(u, id) from public.achievements order by sort_order limit 41;
  update public.profiles set collection_seen_at = now() - interval '90 seconds' where id = u;
  analyze public.profiles, public.user_cards, public.friendships, public.trades, public.battles, public.battle_decks, public.chat_messages,
    public.user_achievements;
  assert (select count(*) from public.user_cards where user_id = u) = 2000 and (select count(*) from public.user_achievements where user_id = u) = 51,
    'jeu de données';
  assert pg_temp.counts(u) = '{"battle": 10, "trades": 10, "achievements": 10, "friends": 10, "dms": 10, "collection": 10}', pg_temp.counts(u)::text;

  -- (a) Temps. Le plan ne montre pas le corps de nav_state (plpgsql, security definer : jamais inlinée) : (b) en lit les sous-requêtes.
  execute format('explain (analyze, format json) select wm.nav_state(%L)', u) into j;
  assert (j -> 0 ->> 'Execution Time')::numeric < 20, j::text;

  -- (b) Index, un par compteur (patron de 28_trades.test.sql:398-401).
  for q in select * from (values
    ('select * from public.profiles where id = %1$L', array['profiles_pkey']),
    ($s$select 1 from public.battles b
        where %1$L in (b.challenger_id, b.opponent_id)
          and ((b.status = 'pending' and b.opponent_id = %1$L and wm.battle_read_status(b) = 'pending')
            or (b.updated_at + make_interval(hours => (select (value ->> 'idle_loss_h')::int from wm.config where key = 'battle')) > clock_timestamp()
              and ((b.status = 'deck_selection' and not exists (select from public.battle_decks d where d.battle_id = b.id and d.user_id = %1$L))
                or (b.status = 'active' and b.game_state ->> 'phase' = 'attack' and b.game_state ->> 'currentTurnUserId' = %1$L::text)
                or (b.status = 'active' and b.game_state ->> 'phase' = 'quiz' and b.game_state #>> '{pendingAttack,defenderId}' = %1$L::text))))
        limit 10$s$, array['battles_opponent_idx', 'battles_challenger_idx']),
    ($s$select 1 from public.trades where recipient_id = %1$L and status = 'pending' and expires_at > clock_timestamp() limit 10$s$,
      array['trades_recipient_idx']),
    ('select 1 from public.user_achievements where user_id = %1$L and claimed_at is null limit 10', array['user_achievements_pkey']),
    ($s$select 1 from public.friendships where addressee_id = %1$L and status = 'pending' limit 10$s$, array['friendships_addressee_idx']),
    ('select 1 from public.chat_messages where recipient_id = %1$L and not read limit 10', array['chat_messages_unread_idx']),
    ($s$select 1 from public.user_cards where user_id = %1$L and obtained_at > coalesce(%2$s, '-infinity') limit 10$s$,
      array['user_cards_user_obtained_idx'])) v (src, idx)
  loop
    -- Copie fidèle du corps de nav_state (lecture du profil exceptée : select * into p).
    assert q.idx = array['profiles_pkey'] or strpos((select prosrc from pg_proc where oid = 'wm.nav_state'::regproc),
      replace(replace(q.src, '%1$L', 'p_uid'), '%2$s', 'p.collection_seen_at')) > 0, 'copie différente du corps : ' || q.src;
    -- Valeurs en littéraux, puis plan générique (uid et date en paramètres : plpgsql peut le figer après cinq appels).
    foreach s in array array[format(q.src, u, format('%L::timestamptz', (select collection_seen_at from public.profiles where id = u))),
      replace(replace(q.src, '%1$L', '$1::uuid'), '%2$s', '$2::timestamptz')] loop
      set local enable_seqscan = off;
      execute 'explain (generic_plan, format json) ' || s into j;
      reset enable_seqscan;
      assert (select bool_and(strpos(j::text, '"' || i || '"') > 0) from unnest(q.idx) i), q.idx::text || ' : ' || j::text;
    end loop;
  end loop;
  perform pg_temp.inv('coût');
end $$;

select pg_temp.inv('fin de 41');
