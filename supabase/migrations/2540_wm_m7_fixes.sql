-- ADDITIVE : restes du M6 et du M6c (M7, Task 2) — pastille « Mes enchères » limitée aux enchères en cours (market_mine_lists) ; demandes
-- de Checkout et du Portail comptées par joueur (wm.rate_take : 10 et 30 par heure, wm.config.rate_limits), la limite de requêtes de
-- Stripe étant partagée par tout le compte ; invitation de guilde répétée dans l'heure sans nouvelle notification (guild_invite) ;
-- check_invariants : ligne trade: d'un échange non accepté, et objectifs rapprochés du grand livre en une passe.
-- Effet sur les règles du jeu : aucun. Idempotente.
-- Compatible pg-safeupdate (préchargé par le PostgREST hébergé, même dans les fonctions) : tout DELETE/UPDATE garde un WHERE.

-- Clés ajoutées à la ligne de 2490, dont le « on conflict do nothing » ne les poserait pas ; une valeur déjà réglée l'emporte.
update wm.config set value = '{"stripe_checkout": {"count": 10, "window_s": 3600}, "stripe_portal": {"count": 30, "window_s": 3600}}'::jsonb || value,
  note = 'Demandes par fenêtre glissante et par joueur (wm.rate_take) : formulaire de contact, changement d''adresse courriel (O10), Checkout et Portail Stripe (M7)'
where key = 'rate_limits';

-- Redéfinie de 2460 : même signature, même corps et même réponse qu'en 2460 (déployée, non retouchée), sauf counts.bidding : mes enchères
-- en cours seulement. La liste bidding garde les terminées ; une page pleine (50) dit donc seule qu'il peut en rester une autre.
-- ?mine=1, non caché : selling entier (au plus le plafond) ; bidding, won et history par pages de 50 à partir de 1. owned posé ici (P11).
-- reserved : la somme de mes mises en tête des enchères actives, toutes pages. stable : tout est lu sur un seul instantané.
create or replace function wm.market_mine_lists(p_uid uuid, p_page int default 1)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_page bigint := coalesce(p_page, 1);  -- bigint : page × 50 sans dépassement
  v_off bigint := (v_page - 1) * 50;
  v_mine jsonb := wm.market_mine(p_uid) - 'auctions';
  v_counts jsonb;
begin
  if v_page < 1 then
    perform wm.raise_err(400, 'invalid_request', 'La page commence à 1');
  end if;
  v_counts := jsonb_build_object('selling', v_mine -> 'sellingCount',
    'bidding', (select count(distinct b.auction_id) from public.auction_bids b join public.auctions a on a.id = b.auction_id
      where b.bidder_id = p_uid and a.status = 'active'),
    'won', (select count(*) from public.auctions where winner_id = p_uid and status = 'settled_sold'),
    'history', (select count(*) from public.auctions where seller_id = p_uid and status <> 'active'));
  return v_mine || jsonb_build_object('mine', true, 'counts', v_counts,
    'reserved', (select coalesce(sum(current_bid), 0) from public.auctions where status = 'active' and current_bidder_id = p_uid),
    'wonHasMore', v_page * 50 < (v_counts ->> 'won')::bigint, 'historyHasMore', v_page * 50 < (v_counts ->> 'history')::bigint,
    'selling', (select coalesce(jsonb_agg(wm.auction_json(a) || jsonb_build_object('owned',
        exists (select from public.user_cards uc where uc.user_id = p_uid and uc.card_id = a.card_id)) order by a.created_at desc, a.id), '[]')
      from public.auctions a where a.seller_id = p_uid and a.status = 'active'),
    -- Par dernière mise du joueur ; ses mises sur une enchère ne font que monter, donc my_last_bid = max(amount).
    'bidding', (select coalesce(jsonb_agg(wm.auction_json(a) || jsonb_build_object('owned',
        exists (select from public.user_cards uc where uc.user_id = p_uid and uc.card_id = a.card_id), 'my_last_bid', g.amount,
        'my_state', case when a.status = 'active' then case when a.current_bidder_id = p_uid then 'leading' else 'outbid' end
                         when a.winner_id = p_uid then 'won' else 'lost' end) order by g.last_at desc, g.auction_id), '[]')
      from (select auction_id, max(placed_at) last_at, max(amount) amount from public.auction_bids
            where bidder_id = p_uid group by auction_id order by last_at desc, auction_id limit 50 offset v_off) g
      join public.auctions a on a.id = g.auction_id),
    'won', (select coalesce(jsonb_agg(wm.auction_json(a) || jsonb_build_object('owned',
        exists (select from public.user_cards uc where uc.user_id = p_uid and uc.card_id = a.card_id)) order by a.settled_at desc, a.id), '[]')
      from public.auctions a where a.id in (select id from public.auctions where winner_id = p_uid and status = 'settled_sold'
        order by settled_at desc, id limit 50 offset v_off)),
    -- Retirée sans settled_at : rangée à sa création (P26).
    'history', (select coalesce(jsonb_agg(wm.auction_json(a) || jsonb_build_object('owned',
        exists (select from public.user_cards uc where uc.user_id = p_uid and uc.card_id = a.card_id))
        order by coalesce(a.settled_at, a.created_at) desc, a.id), '[]')
      from public.auctions a where a.id in (select id from public.auctions where seller_id = p_uid and status <> 'active'
        order by coalesce(settled_at, created_at) desc, id limit 50 offset v_off)));
end $$;

-- Redéfinie de 2300 : même signature, même corps et même réponse qu'en 2300 (déployée, non retouchée), plus le débit par joueur
-- (rate_limits.stripe_checkout), compté sous son verrou après les refus, qui n'en prennent aucun.
-- shortcut: demande comptée avant l'appel à Stripe, qu'elle aboutisse ou non ; la rendre après un échec si les joueurs s'en plaignent.
-- Avant la création d'une session Checkout (G9, G17, G41) : rend le Customer à réutiliser et l'e-mail.
-- shortcut: garde de G9 sans verrou ; deux onglets peuvent créer deux abonnements, le second se résilie au Portail. Garde relue sous
-- wm.lock_user si observé.
create or replace function wm.stripe_checkout_prepare(p_uid uuid, p_item text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform wm.actor(p_uid);
  if p_item is null or p_item not in ('pro_monthly', 'wb_2500') then
    perform wm.raise_err(400, 'invalid_request', 'Article inconnu');
  end if;
  if p_item = 'pro_monthly' and exists (select from wm.subscriptions where user_id = p_uid
      and status in ('active', 'trialing', 'past_due', 'incomplete', 'unpaid', 'paused')) then
    perform wm.raise_err(409, 'already_subscribed', 'Tu as déjà un abonnement Pro : gère-le depuis les paramètres.');
  end if;
  perform set_config('lock_timeout', '2s', true);
  perform wm.lock_user(p_uid);
  perform wm.rate_take(p_uid, 'stripe_checkout');
  return jsonb_build_object('customer_id', (select customer_id from wm.stripe_customers where user_id = p_uid),
    'email', (select email from auth.users where id = p_uid));
end $$;

-- Redéfinie de 2300 : même signature, même corps et même réponse qu'en 2300 (déployée, non retouchée), plus le débit par joueur
-- (rate_limits.stripe_portal), large : un joueur doit pouvoir résilier.
-- Portail client (G39) : sans wm.actor, un joueur restreint ou suspendu garde le droit de résilier ; maintenance et compte supprimé
-- refusés.
create or replace function wm.stripe_portal_prepare(p_uid uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_customer text;
begin
  if (select value from wm.config where key = 'maintenance') = 'true'::jsonb then
    perform wm.raise_err(503, 'maintenance', 'Maintenance en cours, reviens dans quelques minutes.');
  end if;
  if not exists (select from public.profiles where id = p_uid) or exists (select from wm.deleted_accounts where user_id = p_uid) then
    perform wm.raise_err(401, 'unauthorized', 'Session expirée, reconnecte-toi.');
  end if;
  select customer_id into v_customer from wm.stripe_customers where user_id = p_uid;
  if not found then
    perform wm.raise_err(404, 'no_customer', 'Aucun abonnement à gérer');
  end if;
  perform set_config('lock_timeout', '2s', true);
  -- Sans wm.actor, l'acteur est posé ici : wm.lock_user refuse alors un compte supprimé pendant l'attente du verrou.
  perform set_config('wm.actor_uid', p_uid::text, true);
  perform wm.lock_user(p_uid);
  perform wm.rate_take(p_uid, 'stripe_portal');
  return jsonb_build_object('customer_id', v_customer);
end $$;

-- Redéfinie de 2010 : même signature, même corps et même réponse qu'en 2010 (déployée, non retouchée), sauf la répétition : l'invitation
-- que son inviteur renvoie dans l'heure garde son instant et ne notifie pas.
-- shortcut: une seule ligne par guilde et joueur, donc l'heure ne compte que pour le dernier inviteur ; un instant par inviteur si besoin.
-- Invitation d'un ami (M5b-8) : réécrit une invitation existante (inviteur, instant) et notifie (M5b-11).
-- Instant clock_timestamp() à l'insertion comme à la réécriture : deux invitations d'une même transaction restent ordonnées (C1).
create or replace function wm.guild_invite(p_uid uuid, p_user_id uuid, p_idem text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_resp jsonb;
  g uuid;
begin
  v_resp := wm.idem_claim(p_uid, p_idem);
  if v_resp is not null then
    return v_resp;
  end if;
  perform wm.actor(p_uid);
  if p_user_id = p_uid then
    perform wm.raise_err(400, 'invalid_request', 'Tu ne peux pas t''inviter toi-même');
  end if;
  if not exists (select from public.profiles where id = p_user_id) then
    perform wm.raise_err(404, null, 'Joueur introuvable');
  end if;
  perform set_config('lock_timeout', '2s', true);
  perform wm.lock_users(array[p_uid, p_user_id]);
  select guild_id into g from public.guild_members where user_id = p_uid;
  perform from public.guilds where id = g for no key update;
  -- Appartenance relue sous le verrou de la guilde : guild_leave ne prend aucun profil, un départ a pu valider entre-temps.
  if not found or not exists (select from public.guild_members where user_id = p_uid and guild_id = g) then
    perform wm.raise_err(404, null, 'Tu n''es dans aucune guilde');
  end if;
  if not wm.are_friends(p_uid, p_user_id) then
    perform wm.raise_err(403, 'FORBIDDEN', 'Vous devez être amis pour inviter ce joueur');
  end if;
  if exists (select from public.guild_members where user_id = p_user_id) then
    perform wm.raise_err(409, null, 'Ce joueur fait déjà partie d''une guilde');
  end if;
  insert into wm.guild_invites as i (guild_id, user_id, inviter_id, created_at) values (g, p_user_id, p_uid, clock_timestamp())
  on conflict (guild_id, user_id) do update set inviter_id = excluded.inviter_id, created_at = excluded.created_at
    where i.inviter_id <> excluded.inviter_id or i.created_at <= excluded.created_at - interval '1 hour';
  if found then
    perform wm.notify_guild(array[p_user_id], 'guild_invite', g, p_uid);
  end if;
  return wm.idem_store(p_uid, p_idem, '{"ok": true}');
end $$;

-- Redéfinie de 2500 : même signature, même corps et même réponse qu'en 2500 (déployée, non retouchée), plus trade_money pour une ligne
-- d'un échange non accepté ; quest_money en une jointure, mêmes violations. En-tête : 2320.
create or replace function wm.check_invariants()
returns jsonb language sql security definer set search_path = '' as $$
  select coalesce(jsonb_agg(v), '[]') from (
    select jsonb_build_object('check', 'ledger_balance', 'user_id', p.id, 'balance', p.wikibidous_balance, 'ledger_sum', l.s,
      'discard_wb', coalesce(s.discard_wb, 0)) v
    from public.profiles p
    join (select user_id, sum(delta) s from wm.wb_ledger group by user_id) l on l.user_id = p.id
    left join wm.user_stats s on s.user_id = p.id
    where l.s + coalesce(s.discard_wb, 0) <> p.wikibidous_balance
    union all
    select jsonb_build_object('check', 'negative_balance', 'user_id', p.id)
    from public.profiles p where p.wikibidous_balance < 0
    union all
    select jsonb_build_object('check', 'rarity_counts', 'user_id', user_id, 'snapshot_rarity', snapshot_rarity, 'is_shiny', is_shiny,
      'rows', k.rows, 'copies', k.copies, 'actual_rows', a.n, 'actual_copies', a.c)
    from (select user_id, snapshot_rarity, is_shiny, count(*) n, sum(count) c from public.user_cards group by 1, 2, 3) a
    full join wm.user_rarity_counts k using (user_id, snapshot_rarity, is_shiny)
    where coalesce(a.n, 0) <> coalesce(k.rows, 0) or coalesce(a.c, 0) <> coalesce(k.copies, 0)
    union all
    -- shortcut: somme globale ; le grand livre cascade par joueur (1000_wm_core.sql:39), donc supprimer un seul côté d'une vente réglée
    -- la rend non nulle. La suppression de compte du M6a garde la ligne profiles (G1) : la limite ne vaut plus que pour un delete manuel
    -- de auth.users.
    select jsonb_build_object('check', 'market_money', 'ledger', l.s, 'held', h.s)
    from (select coalesce(sum(delta), 0) s from wm.wb_ledger where reason in ('bid', 'refund', 'settle')) l,
      (select coalesce(sum(current_bid), 0) s from public.auctions where status = 'active' and current_bidder_id is not null) h
    where l.s + h.s <> 0
    union all
    -- Réservations d'après le grand livre : débit bid:<id> du miseur sans refund:<id>, montant = −delta. Une seule, du meneur, = current_bid.
    select jsonb_build_object('check', 'reservation', 'auction_id', a.id, 'current_bid', a.current_bid, 'unrefunded', r.amounts)
    from public.auctions a
    cross join lateral (select coalesce(jsonb_agg(-l.delta order by -l.delta), '[]') amounts, count(*) n, min(-l.delta) amount,
        bool_and(b.bidder_id = a.current_bidder_id) leader
      from public.auction_bids b
      join wm.wb_ledger l on l.reason = 'bid' and l.ref = 'bid:' || b.id and l.user_id = b.bidder_id
      where b.auction_id = a.id
        and not exists (select from wm.wb_ledger f where f.reason = 'refund' and f.ref = 'refund:' || b.id and f.user_id = b.bidder_id)) r
    where a.status = 'active' and a.current_bidder_id is not null
      and not coalesce(r.n = 1 and r.amount = a.current_bid and r.leader, false)
    union all
    select jsonb_build_object('check', 'escrow', 'auction_id', a.id, 'problem', 'missing')
    from public.auctions a where a.status = 'active' and not exists (select from wm.auction_escrow e where e.auction_id = a.id)
    union all
    select jsonb_build_object('check', 'escrow', 'auction_id', a.id, 'problem', 'orphan')
    from wm.auction_escrow e join public.auctions a on a.id = e.auction_id where a.status <> 'active'
    union all
    select jsonb_build_object('check', 'escrow', 'auction_id', e.auction_id, 'problem', 'owned')
    from wm.auction_escrow e where exists (select from public.user_cards uc where uc.id = (e.user_card ->> 'id')::uuid)
    union all
    -- shortcut: même limite que market_money : le grand livre cascade par joueur, supprimer un seul des deux joueurs déséquilibre la
    -- référence. La suppression de compte du M6a garde la ligne profiles (G1) : la limite ne vaut plus que pour un delete manuel de
    -- auth.users.
    select jsonb_build_object('check', 'trade_money', 'ref', ref, 'sum', sum(delta))
    from wm.wb_ledger where reason = 'trade' group by ref having sum(delta) <> 0
    union all
    -- Ligne trade hors d'un échange accepté ; jointure sur le texte : une ref mal formée est une violation, pas un 22P02.
    -- shortcut: même limite que la somme ci-dessus : un delete manuel de auth.users emporte l'échange et laisse la ligne de l'autre joueur.
    select jsonb_build_object('check', 'trade_money', 'ref', l.ref, 'user_id', l.user_id)
    from wm.wb_ledger l
    where l.reason = 'trade'
      and not exists (select from public.trades t where l.ref = 'trade:' || t.id::text and t.status = 'accepted')
    union all
    -- shortcut: même limite que market_money : la suppression d'un seul joueur déséquilibre la référence. La suppression de compte du
    -- M6a garde la ligne profiles (G1) : la limite ne vaut plus que pour un delete manuel de auth.users.
    -- Ligne battle hors d'une bataille completed de son auteur ; jointure sur le texte : une ref mal formée est une violation, pas un 22P02.
    select jsonb_build_object('check', 'battle_money', 'ref', l.ref, 'user_id', l.user_id)
    from wm.wb_ledger l
    where l.reason = 'battle'
      and not exists (select from public.battles b where l.ref = 'battle:' || b.id::text and b.status = 'completed'
        and l.user_id in (b.challenger_id, b.opponent_id))
    union all
    -- Joueur d'une bataille completed sans sa ligne battle:<id> (unique (reason, ref, user_id) : au plus une).
    select jsonb_build_object('check', 'battle_money', 'battle_id', b.id, 'user_id', u.id)
    from public.battles b
    cross join lateral (values (b.challenger_id), (b.opponent_id)) u (id)
    where b.status = 'completed'
      and not exists (select from wm.wb_ledger l where l.reason = 'battle' and l.ref = 'battle:' || b.id::text and l.user_id = u.id)
    union all
    -- shortcut: même limite que market_money : la suppression d'un seul joueur déséquilibre la référence. La suppression de compte du
    -- M6a garde la ligne profiles (G1) : la limite ne vaut plus que pour un delete manuel de auth.users.
    -- Ligne achievement hors d'un succès réclamé de son auteur ; jointure sur le texte : une ref mal formée est une violation, pas un 22P02.
    select jsonb_build_object('check', 'ach_money', 'ref', l.ref, 'user_id', l.user_id)
    from wm.wb_ledger l
    where l.reason = 'achievement'
      and not exists (select from public.user_achievements ua where l.ref = 'ach:' || ua.achievement_id::text and ua.user_id = l.user_id
        and ua.claimed_at is not null)
    union all
    -- Succès réclamé sans sa ligne ach:<id> (unique (reason, ref, user_id) : au plus une).
    -- shortcut: réclamations migrées sans ligne ach:<id> (D:612, R:515) : le rapprochement du M7 les exclut (ligne d'ouverture ach ou filtre sur claimed_at avant la migration).
    select jsonb_build_object('check', 'ach_money', 'achievement_id', ua.achievement_id, 'user_id', ua.user_id)
    from public.user_achievements ua
    where ua.claimed_at is not null
      and not exists (select from wm.wb_ledger l where l.reason = 'achievement' and l.ref = 'ach:' || ua.achievement_id::text
        and l.user_id = ua.user_id)
    union all
    -- Ligne quest hors d'un objectif du jour réclamé de son auteur (quest:<jour>:<id>, 2440), ou objectif réclamé sans sa ligne (unique
    -- (reason, ref, user_id) : au plus une) ; jointure sur le texte : une ref mal formée est une violation, pas une erreur de cast. Les
    -- objectifs restent à la suppression du compte (comme les succès), avec leurs lignes. Un seul rapprochement : wm.quest_key (security
    -- definer, jamais intégrée au plan) est appelée une fois par objectif réclamé (540 000 : 1,5 s pour tout check_invariants, au lieu de 4).
    select jsonb_build_object('check', 'quest_money', 'user_id', user_id)
      || case when q.day is null then jsonb_build_object('ref', ref) else jsonb_build_object('day', q.day, 'quest_id', q.quest_id) end
    from (select user_id, ref from wm.wb_ledger where reason = 'quest') l
    full join (select user_id, wm.quest_key(day) || ':' || quest_id ref, day, quest_id from wm.quest_progress
      where claimed_at is not null) q using (user_id, ref)
    where l.ref is null or q.day is null
    union all
    -- Carte retirée par le staff (wm.card_removals) encore tirable.
    select jsonb_build_object('check', 'pool_removed', 'card_id', p.card_id)
    from wm.draw_pool p join wm.card_removals r using (card_id)
    union all
    -- Pierre tombale (G1) qui garde une donnée propre ou un engagement ouvert.
    select jsonb_build_object('check', 'deleted_account', 'user_id', d.user_id, 'problem', k.problem)
    from wm.deleted_accounts d
    cross join lateral (
      select 'cards' problem where exists (select from public.user_cards uc where uc.user_id = d.user_id)
      union all
      select 'auction' where exists (select from public.auctions a where a.status = 'active'
        and d.user_id in (a.seller_id, a.current_bidder_id))
      union all
      select 'trade' where exists (select from public.trades t where t.status = 'pending' and d.user_id in (t.initiator_id, t.recipient_id))
      union all
      select 'battle' where exists (select from public.battles b
        where b.status in ('pending', 'deck_selection', 'generating_quizzes', 'active') and d.user_id in (b.challenger_id, b.opponent_id))
      union all
      select 'guild' where exists (select from public.guild_members gm where gm.user_id = d.user_id)
      union all
      select 'push' where exists (select from public.push_subscriptions ps where ps.user_id = d.user_id)
      union all
      select 'friend' where exists (select from public.friendships f where d.user_id in (f.requester_id, f.addressee_id))
      union all
      select 'pack_log' where exists (select from wm.pack_log l where l.user_id = d.user_id)
    ) k
    union all
    -- Fuseau des objectifs gardé par une pierre tombale. Jointure à part, pas une branche de plus du lateral : son coût estimé ferait passer
    -- la requête au-dessus de jit_above_cost (compilation JIT à chaque appel, 130 ms mesurés sur le banc).
    select jsonb_build_object('check', 'deleted_account', 'user_id', d.user_id, 'problem', 'quest_tz')
    from wm.deleted_accounts d join wm.user_state s using (user_id) where s.quest_tz is not null
    union all
    -- Statistiques de guilde gardées par une pierre tombale (2480). Requête à part, comme quest_tz (seuil JIT) ; une ligne par joueur.
    select jsonb_build_object('check', 'deleted_account', 'user_id', d.user_id, 'problem', 'guild_member_scores')
    from wm.deleted_accounts d where exists (select from wm.guild_member_scores s where s.user_id = d.user_id)
    union all
    -- Messages de contact et demandes comptées gardés par une pierre tombale (2490). Requête à part, comme quest_tz (seuil JIT).
    select jsonb_build_object('check', 'deleted_account', 'user_id', d.user_id, 'problem', k.problem)
    from wm.deleted_accounts d
    join (select user_id, 'contact_messages' problem from wm.contact_messages union select user_id, 'rate_events' from wm.rate_events) k
      using (user_id)
    union all
    -- Présence gardée par une pierre tombale (2500). Requête à part, comme quest_tz (seuil JIT).
    select jsonb_build_object('check', 'deleted_account', 'user_id', d.user_id, 'problem', 'last_seen')
    from wm.deleted_accounts d join public.profiles p on p.id = d.user_id
    where coalesce(p.last_seen_at, p.collection_seen_at, p.collection_seen_prev_at) is not null
    union all
    -- Ligne stripe sans achat wb_2500 de même session et même joueur, ou d'un autre montant ; jointure sur le texte (pas de cast).
    select jsonb_build_object('check', 'stripe_purchase', 'ref', l.ref, 'user_id', l.user_id,
      'problem', case when u.session_id is null then 'no_purchase' else 'amount' end)
    from wm.wb_ledger l
    left join wm.purchases u on l.ref = 'stripe:' || u.session_id and u.user_id = l.user_id and u.item = 'wb_2500'
    where l.reason = 'stripe' and (u.session_id is null or l.delta <> u.wb)
    union all
    -- Achat wb_2500 sans sa ligne stripe:<session_id> (unique (reason, ref, user_id) : au plus une).
    select jsonb_build_object('check', 'stripe_purchase', 'session_id', u.session_id, 'user_id', u.user_id, 'problem', 'no_ledger')
    from wm.purchases u
    where u.item = 'wb_2500'
      and not exists (select from wm.wb_ledger l where l.reason = 'stripe' and l.ref = 'stripe:' || u.session_id and l.user_id = u.user_id)
    union all
    -- Abonnement active ou trialing dont le profil n'est pas Pro (G4) ; l'inverse (Pro sans abonnement) est permis : is_pro posé à la
    -- main (fixtures, G23) ou d'avant le M6b.
    select jsonb_build_object('check', 'stripe_pro', 'subscription_id', s.id, 'user_id', s.user_id)
    from wm.subscriptions s join public.profiles p on p.id = s.user_id
    where s.status in ('active', 'trialing') and not p.is_pro
  ) x
$$;

revoke all on schema wm from public, anon, authenticated;
grant usage on schema wm to service_role;
revoke all on all tables in schema wm from public, anon, authenticated;
revoke execute on all functions in schema wm from public, anon, authenticated;
grant execute on all functions in schema wm to service_role;
