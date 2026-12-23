-- ADDITIVE : présence en ligne du M6c (Task 26, O8, V9) — last_seen_at posé au plus une fois toutes les 5 min par wm.access_seen (contrôle
-- des lectures connectées de route(), lib/access.ts) ; montrée (wm.presence : last_seen_at et online, en ligne = vu depuis moins de
-- 10 min) aux amis (friendship_json, amitié acceptée), aux membres de sa guilde quand son profil est public (guild_members, online_count de
-- guild_get) et sur le profil d'un ami ou d'un membre public de sa guilde (profile_get) : wm.presence_seen_by ; jamais à un inconnu, sur
-- un profil privé hors amis, ni à soi sur son profil ; « Masquer ma présence » (wm.user_prefs.hide_presence, lue par get_prefs, écrite par
-- set_pref) ; effacement G1 (trigger, et pierres tombales d'avant 2500) ; check_invariants : présence gardée par une pierre tombale.
-- Effet sur les règles du jeu : aucun (une date de passage, des lectures, une préférence). Idempotente.
-- Compatible pg-safeupdate (préchargé par le PostgREST hébergé, même dans les fonctions) : tout DELETE/UPDATE garde un WHERE.

-- « Masquer ma présence » (/settings) : défaut faux (V9), la présence est montrée aux amis et à la guilde.
alter table wm.user_prefs add column if not exists hide_presence boolean not null default false;

-- Passage du joueur puis contrôle des lectures connectées (access_check, rendu tel quel : 401, 403) : last_seen_at relevé au plus une fois
-- toutes les 5 min (une écriture par joueur actif, idempotente par nature : sans idem_claim ni actor). SKIP LOCKED : un profil tenu par une
-- écriture en cours n'attend pas, le passage suivant le relèvera. access_check reste stable (37_moderation) : la lecture qui écrit est ici.
-- Écrire d'abord : un refus annule l'écriture, et une suppression du compte validée entre les deux serait lue par access_check (instantané
-- de sa commande) au lieu de laisser une date à la pierre tombale ; une suppression qui commence après attend le verrou de la ligne.
create or replace function wm.access_seen(p_uid uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set last_seen_at = now()
  where id = (select id from public.profiles where id = p_uid and (last_seen_at is null or last_seen_at <= now() - interval '5 minutes')
    for no key update skip locked);
  perform wm.access_check(p_uid);
  return '{"ok": true}'::jsonb;
end $$;

-- Présence d'un joueur (O8, V9) montrée à qui p_shown (l'appelant décide : ami, membre de sa guilde) : last_seen_at (nul s'il n'est jamais
-- passé) et online (vu depuis moins de 10 min : deux fois la borne d'écriture, un joueur actif ne passe jamais hors ligne) ; aucune clé
-- sinon, ni s'il la masque (le même silence qu'un joueur qu'on ne peut pas voir).
create or replace function wm.presence(p public.profiles, p_shown boolean)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when p_shown and not coalesce((select u.hide_presence from wm.user_prefs u where u.user_id = p.id), false)
    then jsonb_build_object('last_seen_at', p.last_seen_at, 'online', coalesce(p.last_seen_at > now() - interval '10 minutes', false))
    else '{}' end
$$;

-- Qui voit la présence de p (V9) : soi, un ami, ou un membre de sa guilde quand le profil de p est public ; jamais un inconnu, ni un non-ami
-- sur un profil privé. Écrite une fois : membres et online_count de la guilde, profil.
create or replace function wm.presence_seen_by(p_uid uuid, p public.profiles)
returns boolean language sql stable security definer set search_path = '' as $$
  select p.id = p_uid or (p.is_public and wm.guild_of(p_uid) = wm.guild_of(p.id)) or wm.are_friends(p_uid, p.id)
$$;

-- G1 (M6a) : la pierre tombale garde sa ligne profiles ; la date du dernier passage du joueur et ses deux dates de visite de la Collection
-- (2410) sont effacées avec ses autres données
-- (account_delete écrit la pierre tombale en dernier ; ensuite access_check refuse le joueur et access_seen n'écrit plus rien). Trigger,
-- comme pack_log (2420).
create or replace function wm.presence_forget()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set last_seen_at = null, collection_seen_at = null, collection_seen_prev_at = null where id = new.user_id;
  return null;
end $$;

create or replace trigger deleted_accounts_presence after insert on wm.deleted_accounts
  for each row execute function wm.presence_forget();

-- Pierres tombales d'avant 2500 (last_seen_at du miroir ou de l'import) : date effacée une fois, comme le trigger le fait depuis.
update public.profiles p set last_seen_at = null from wm.deleted_accounts d where d.user_id = p.id and p.last_seen_at is not null;

-- Redéfinie de 2480 : même signature, même corps et même réponse qu'en 2480 (non encore déployée, livrée avec elle), plus la présence
-- de chaque joueur d'une amitié acceptée (wm.presence ; aucune clé pour une demande en attente).
-- Pro et guild de chaque joueur (wm.player_tags : amitié acceptée, ou profil public ; une demande en attente d'un profil privé n'en dit rien).
create or replace function wm.friendship_json(f public.friendships)
returns jsonb language sql stable security definer set search_path = '' as $$
  select to_jsonb(f) || jsonb_build_object(
    'requester', (select jsonb_build_object('id', p.id, 'username', p.username, 'avatar_url', p.avatar_url) || wm.player_tags(p, f.status = 'accepted')
        || wm.presence(p, f.status = 'accepted')
      from public.profiles p where p.id = f.requester_id),
    'addressee', (select jsonb_build_object('id', p.id, 'username', p.username, 'avatar_url', p.avatar_url) || wm.player_tags(p, f.status = 'accepted')
        || wm.presence(p, f.status = 'accepted')
      from public.profiles p where p.id = f.addressee_id))
$$;

-- Redéfinie de 2480 : même signature, même corps et même réponse qu'en 2480 (non encore déployée, livrée avec elle), plus online_count :
-- les membres de sa guilde en ligne dont il voit la présence (wm.presence_seen_by : soi, un ami, un profil public) et qui ne la masquent pas
-- (« 7 en ligne » du chat de /guild ; 0 sans guilde).
-- À chaque invitation, l'avatar de l'invitant, les membres de la guilde et son rang de la semaine (nul si elle n'a pas marqué) ; et week_members :
-- les cinq membres de sa guilde qui ont le plus de points cette semaine (points > 0), et sa propre ligne (M guilde, « Cette semaine »).
create or replace function wm.guild_get(p_uid uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  -- Classement de la semaine lu une fois pour toutes les invitations (MATERIALIZED : cité une fois, il serait fondu dans la sous-requête).
  with v as materialized (select guild_id, rnk from wm.guild_week_values())
  select jsonb_build_object(
    'guild', (select jsonb_build_object('id', g.id, 'name', g.name, 'description', g.description, 'leader_id', g.leader_id,
        'created_at', g.created_at)
      from public.guild_members m join public.guilds g on g.id = m.guild_id where m.user_id = p_uid),
    'membership', (select jsonb_build_object('guild_id', m.guild_id, 'user_id', m.user_id, 'role', m.role, 'joined_at', m.joined_at)
      from public.guild_members m where m.user_id = p_uid),
    'member_count', (select count(*) from public.guild_members o join public.guild_members m on m.guild_id = o.guild_id
      where m.user_id = p_uid),
    'invites', coalesce((select jsonb_agg(jsonb_build_object('guild_id', i.guild_id, 'guild_name', g.name,
        'inviter_username', p.username, 'created_at', i.created_at, 'inviter_avatar_url', p.avatar_url,
        'member_count', (select count(*) from public.guild_members o where o.guild_id = i.guild_id),
        'rank', (select v.rnk from v where v.guild_id = i.guild_id)) order by i.created_at desc, i.guild_id)
      from wm.guild_invites i join public.guilds g on g.id = i.guild_id join public.profiles p on p.id = i.inviter_id
      where i.user_id = p_uid), '[]'),
    'week_members', coalesce((select jsonb_agg(jsonb_build_object('user_id', x.user_id, 'username', x.username, 'avatar_url', x.avatar_url,
        'role', x.role, 'rank', x.rnk, 'wins', x.wins, 'wb', x.wb, 'points', x.points) || x.tags order by x.n)
      from (select w.*, p.username, p.avatar_url, m.role, wm.player_tags(p, true) tags,
          row_number() over (order by w.points desc, p.username, w.user_id) n
        from public.guild_members me cross join wm.guild_week_members(me.guild_id) w
        join public.guild_members m on m.user_id = w.user_id join public.profiles p on p.id = w.user_id
        where me.user_id = p_uid) x
      where (x.points > 0 and x.n <= 5) or x.user_id = p_uid), '[]'),
    'online_count', (select count(*) from public.guild_members me join public.guild_members o on o.guild_id = me.guild_id
      join public.profiles p on p.id = o.user_id where me.user_id = p_uid and (wm.presence(p, wm.presence_seen_by(p_uid, p)) ->> 'online')::boolean))
$$;

-- Redéfinie de 2480 : même signature, même corps et même réponse qu'en 2480 (non encore déployée, livrée avec elle), plus la présence
-- de chaque membre qu'il voit (wm.presence_seen_by : soi, un ami, un profil public ; jamais un membre privé non ami).
-- Par membre, son avatar, pro et guild (wm.player_tags), son rang et ses victoires, W des ventes et points de la semaine (wm.guild_week_members),
-- et son karma (dons faits, la métrique guild_donations des succès). Ordre inchangé : le chef d'abord (le héros de /guild le lit en tête).
create or replace function wm.guild_members(p_uid uuid, p_limit int default null, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  g uuid;
  v_cap int := (select (value ->> 'guild_members')::int from wm.config where key = 'list_caps');
  v_lim int;
  v_off int := greatest(0, coalesce(p_offset, 0));
  v_members jsonb;
  v_more boolean;
begin
  select guild_id into g from public.guild_members where user_id = p_uid;
  if g is null then
    perform wm.raise_err(404, null, 'Tu n''es dans aucune guilde');
  end if;
  v_lim := greatest(1, least(coalesce(p_limit, v_cap), v_cap));
  select coalesce(jsonb_agg(jsonb_build_object('user_id', r.user_id, 'id', r.user_id, 'username', r.username,
      'profile', jsonb_build_object('username', r.username), 'user', jsonb_build_object('username', r.username),
      'role', r.role, 'joined_at', r.joined_at, 'avatar_url', r.avatar_url, 'rank', r.rnk, 'wins', r.wins, 'wb', r.wb, 'points', r.points,
      'karma', wm.achievement_value(r.user_id, 'guild_donations')) || r.tags || r.seen order by r.n) filter (where r.n <= v_lim), '[]'),
    coalesce(max(r.n), 0) > v_lim
  into v_members, v_more
  from (select s.*, row_number() over (order by (s.role = 'leader') desc, s.joined_at, s.user_id) n
    from (select m.user_id, m.role, m.joined_at, p.username, p.avatar_url, wm.player_tags(p, true) tags, wm.presence(p, wm.presence_seen_by(p_uid, p)) seen, w.rnk,
        w.wins, w.wb, w.points
      from public.guild_members m join public.profiles p on p.id = m.user_id join wm.guild_week_members(g) w on w.user_id = m.user_id
      where m.guild_id = g order by (m.role = 'leader') desc, m.joined_at, m.user_id limit v_lim + 1 offset v_off) s) r;
  return jsonb_build_object('members', v_members, 'hasMore', v_more);
end $$;

-- Redéfinie de 2490 : même signature, même corps et même réponse qu'en 2490 (non encore déployée, livrée avec elle), plus la présence
-- dans profile (wm.presence) pour le profil d'un ami ou d'un membre public de sa guilde (wm.presence_seen_by), jamais pour soi (V9).
-- Pour une vue entière (soi, un ami, un profil public ; rien d'autre qu'une clé nulle sinon) : stats (cartes et cartes différentes, paquets ouverts,
-- batailles gagnées et jouées, ventes, échanges, enchères remportées : les métriques des succès, wm.achievement_value, et
-- user_stats.packs_opened), rank (rang au classement des victoires de la semaine, celui de leaderboard_me : nul hors classement) et
-- recent_achievements (les quatre derniers succès atteints, du plus récent, avec la catégorie qui choisit leur médaille).
-- Profil par pseudo (M4b-5) : entier pour soi, un ami ou un profil public. friendship : la ligne de la paire, quel qu'en soit le statut.
create or replace function wm.profile_get(p_uid uuid, p_username text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  p public.profiles;
  v_friend boolean;
  v_full boolean;
begin
  select * into p from public.profiles where lower(username) = lower(p_username);
  if not found then
    perform wm.raise_err(404, null, 'Joueur introuvable');
  end if;
  v_friend := wm.are_friends(p_uid, p.id);
  v_full := p.id = p_uid or v_friend or p.is_public;
  return jsonb_build_object('profile', wm.profile_json(p, v_full) || wm.presence(p, p.id <> p_uid and wm.presence_seen_by(p_uid, p)), 'isOwn', p.id = p_uid, 'isFriend', v_friend,
    'friendship', (select jsonb_build_object('id', f.id, 'status', f.status, 'requester_id', f.requester_id, 'created_at', f.created_at)
      from public.friendships f
      where least(f.requester_id, f.addressee_id) = least(p_uid, p.id) and greatest(f.requester_id, f.addressee_id) = greatest(p_uid, p.id)),
    'stats', case when v_full then jsonb_build_object(
      'cards', wm.achievement_value(p.id, 'cards_total'), 'distinct', wm.achievement_value(p.id, 'distinct_cards'),
      'packs_opened', coalesce((select s.packs_opened from wm.user_stats s where s.user_id = p.id), 0),
      'battles_won', wm.achievement_value(p.id, 'battles_won'), 'battles_played', wm.achievement_value(p.id, 'battles_played'),
      'sales', wm.achievement_value(p.id, 'auctions_sold'), 'trades', wm.achievement_value(p.id, 'trades_done'),
      'auctions_won', wm.achievement_value(p.id, 'auctions_won')) end,
    'rank', case when v_full then wm.leaderboard_me(p.id, 'battles', 'week') -> 'rank' end,
    'recent_achievements', case when v_full then coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'title', x.title,
        'description', x.description, 'category', x.category, 'unlocked_at', x.unlocked_at) order by x.unlocked_at desc, x.id)
      from (select a.id, a.title, a.description, a.category, u.unlocked_at from public.user_achievements u
        join public.achievements a on a.id = u.achievement_id
        where u.user_id = p.id order by u.unlocked_at desc, a.id limit 4) x), '[]') end);
end $$;

-- Redéfinie de 2490 : même signature, même corps et même réponse qu'en 2490 (non encore déployée, livrée avec elle), plus hide_presence.
-- Lecture sans verrou : un profil migré sans ligne user_prefs lit les défauts de la table.
create or replace function wm.get_prefs(p_uid uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb;
begin
  select jsonb_build_object('sounds', coalesce(u.sounds, true), 'hide_sensitive', coalesce(u.hide_sensitive, true), 'is_public', p.is_public,
    'reduce_motion', coalesce(u.reduce_motion, false), 'hide_presence', coalesce(u.hide_presence, false))
  into r from public.profiles p left join wm.user_prefs u on u.user_id = p.id where p.id = p_uid;
  if not found then
    perform wm.raise_err(401, 'unauthorized', 'Session expirée, reconnecte-toi.');
  end if;
  return r;
end $$;

-- Redéfinie de 2490 : même signature, même corps et même réponse qu'en 2490 (non encore déployée, livrée avec elle), plus hide_presence
-- dans la liste blanche.
-- Une préférence booléenne de wm.user_prefs hors de set_prefs, dont la signature ne change pas (O10) : liste blanche des colonnes ; même
-- chemin que set_prefs, même réponse (get_prefs).
create or replace function wm.set_pref(p_uid uuid, p_key text, p_value boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform wm.actor(p_uid);
  if p_key is null or p_key not in ('reduce_motion', 'hide_presence') or p_value is null then
    perform wm.raise_err(400, 'invalid_request', 'Préférence inconnue');
  end if;
  perform set_config('lock_timeout', '2s', true);
  perform wm.lock_user(p_uid);
  execute format('update wm.user_prefs set %I = $1 where user_id = $2', p_key) using p_value, p_uid;
  return wm.get_prefs(p_uid);
end $$;

-- Redéfinie de 2490 : même signature, même corps et même réponse qu'en 2490 (non encore déployée, livrée avec elle), plus last_seen :
-- présence gardée par une pierre tombale (deleted_account). En-tête : 2320.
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
    -- Ligne quest hors d'un objectif du jour réclamé de son auteur (quest:<jour>:<id>, 2440) ; jointure sur le texte : une ref mal formée est
    -- une violation, pas une erreur de cast. Les objectifs restent à la suppression du compte (comme les succès), avec leurs lignes.
    select jsonb_build_object('check', 'quest_money', 'ref', l.ref, 'user_id', l.user_id)
    from wm.wb_ledger l
    where l.reason = 'quest'
      and not exists (select from wm.quest_progress q where q.user_id = l.user_id and l.ref = wm.quest_key(q.day) || ':' || q.quest_id
        and q.claimed_at is not null)
    union all
    -- Objectif réclamé sans sa ligne quest:<jour>:<id> (unique (reason, ref, user_id) : au plus une).
    select jsonb_build_object('check', 'quest_money', 'day', q.day, 'quest_id', q.quest_id, 'user_id', q.user_id)
    from wm.quest_progress q
    where q.claimed_at is not null
      and not exists (select from wm.wb_ledger l where l.reason = 'quest' and l.ref = wm.quest_key(q.day) || ':' || q.quest_id
        and l.user_id = q.user_id)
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
