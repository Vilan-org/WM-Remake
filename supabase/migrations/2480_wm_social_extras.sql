-- ADDITIVE : guilde et profils des autres du M6c (Task 24, O9) — PRO et guilde d'un joueur montrés à ses pairs (wm.player_tags : profil
-- entier, amitié acceptée, membres de sa guilde, classement des joueurs pour un profil public) ; statistiques de la semaine par membre
-- (wm.guild_member_scores, écrite par guild_score_add redéfinie : victoires, W des ventes, points), rang, karma et avatar de chaque membre ;
-- invitations avec l'avatar de l'invitant, les membres et le rang de la semaine de la guilde, et meilleurs membres de la semaine (guild_get) ;
-- « ta part » relue de la table (guild_board_me) ; auteur du dernier message de chaque conversation ; date de la demande d'ami du profil ;
-- check_invariants : statistiques gardées par une pierre tombale.
-- Effet sur les règles du jeu : aucun (lectures, et une table de statistiques écrite avec le score de la guilde). Idempotente.
-- Compatible pg-safeupdate (préchargé par le PostgREST hébergé, même dans les fonctions) : tout DELETE/UPDATE garde un WHERE.

-- PRO (is_pro ou is_vip, comme isPro de lib/shop.ts) et guilde ({ id, name }, nulle sans guilde) d'un joueur, montrés à qui voit son profil
-- entier (p_full : soi, un ami, un membre de sa guilde) ou à tous si son profil est public ; sinon aucune clé (profil réservé à ses amis :
-- l'avatar et le pseudo, rien d'autre, M profil--prive).
create or replace function wm.player_tags(p public.profiles, p_full boolean)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when p_full or p.is_public then jsonb_build_object('pro', p.is_pro or p.is_vip,
    'guild', (select jsonb_build_object('id', g.id, 'name', g.name) from public.guild_members m join public.guilds g on g.id = m.guild_id
      where m.user_id = p.id)) else '{}' end
$$;

-- Redéfinie de 1810 : même signature, même corps et même réponse qu'en 1810 (déployée, non retouchée), plus pro et guild du profil entier.
-- Profil entier (B2), ou réduit sans bio (M4b-5).
create or replace function wm.profile_json(p public.profiles, p_full boolean)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'username', p.username, 'avatar_url', p.avatar_url, 'is_public', p.is_public, 'created_at', p.created_at)
    || case when p_full then jsonb_build_object('bio', p.bio) || wm.player_tags(p, true) else '{}' end
$$;

-- Redéfinie de 1810 : même signature, même corps et même réponse qu'en 1810 (déployée, non retouchée), plus created_at de la ligne d'amitié
-- (date de la demande : « t'a demandé en ami hier », M profil).
-- Profil par pseudo (M4b-5) : entier pour soi, un ami ou un profil public. friendship : la ligne de la paire, quel qu'en soit le statut.
create or replace function wm.profile_get(p_uid uuid, p_username text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  p public.profiles;
  v_friend boolean;
begin
  select * into p from public.profiles where lower(username) = lower(p_username);
  if not found then
    perform wm.raise_err(404, null, 'Joueur introuvable');
  end if;
  v_friend := wm.are_friends(p_uid, p.id);
  return jsonb_build_object('profile', wm.profile_json(p, p.id = p_uid or v_friend or p.is_public), 'isOwn', p.id = p_uid, 'isFriend', v_friend,
    'friendship', (select jsonb_build_object('id', f.id, 'status', f.status, 'requester_id', f.requester_id, 'created_at', f.created_at)
      from public.friendships f
      where least(f.requester_id, f.addressee_id) = least(p_uid, p.id) and greatest(f.requester_id, f.addressee_id) = greatest(p_uid, p.id)));
end $$;

-- Redéfinie de 1710 : même signature, même corps et même réponse qu'en 1710 (déployée, non retouchée), plus pro et guild de chaque joueur
-- (wm.player_tags : amitié acceptée, ou profil public ; une demande en attente d'un profil privé n'en dit rien).
create or replace function wm.friendship_json(f public.friendships)
returns jsonb language sql stable security definer set search_path = '' as $$
  select to_jsonb(f) || jsonb_build_object(
    'requester', (select jsonb_build_object('id', p.id, 'username', p.username, 'avatar_url', p.avatar_url) || wm.player_tags(p, f.status = 'accepted')
      from public.profiles p where p.id = f.requester_id),
    'addressee', (select jsonb_build_object('id', p.id, 'username', p.username, 'avatar_url', p.avatar_url) || wm.player_tags(p, f.status = 'accepted')
      from public.profiles p where p.id = f.addressee_id))
$$;

-- Redéfinie de 2060 (non redéfinie en 2470) : même signature, même corps et même réponse qu'en 2060 (déployée, non retouchée), plus pro et
-- guild des profils publics (le top est partagé par tous les lecteurs, en cache : aucune amitié n'y est lue), lus pour les seules lignes
-- du top (la ligne du profil passe la limite, wm.player_tags est appelée après).
create or replace function wm.leaderboard_top(p_board text, p_period text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_entries jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object('rank', t.rnk, 'user_id', t.user_id, 'username', t.username, 'avatar_url', t.avatar_url,
      'value', t.value) || wm.player_tags(t.p, false) order by t.value desc, t.username, t.user_id), '[]')
  into v_entries
  from (
    select l.user_id, l.value, l.rnk, p.username, p.avatar_url, p
    from wm.leaderboard_values(p_board, p_period) l join public.profiles p on p.id = l.user_id
    order by l.value desc, p.username, l.user_id
    limit (select (value ->> 'leaderboard')::int from wm.config where key = 'list_caps')
  ) t;
  return jsonb_build_object('board', p_board, 'period', p_period, 'entries', v_entries,
    'week_start', case when p_period = 'week' then wm.week_start(now()) end);
end $$;

-- Statistiques de la semaine par membre et par guilde (O9) : victoires, points de bataille crédités à leur fin, W des ventes réglées,
-- écrits par guild_score_add avec le score de la guilde (une ligne par guilde, semaine et joueur : un départ puis un retour dans la même
-- guilde la même semaine retrouve sa ligne). Partie avec la guilde ou le profil ; effacée à la suppression du compte (G1, trigger ci-dessous)
-- et exportée par account_export. shortcut: jamais purgée (une ligne par membre qui marque, par semaine) ; purger les semaines passées si la
-- table grossit.
create table if not exists wm.guild_member_scores (
  guild_id uuid not null references public.guilds (id) on delete cascade,
  week_start timestamptz not null,
  user_id uuid not null references public.profiles (id) on delete cascade,
  wins int not null default 0,
  score_battles bigint not null default 0,
  score_wb bigint not null default 0,
  primary key (guild_id, week_start, user_id)
);
-- Clé étrangère du profil (la clé primaire sert celle de la guilde) : cascade et effacement G1 sans balayage.
create index if not exists guild_member_scores_user_idx on wm.guild_member_scores (user_id);

-- G1 (M6a) : la pierre tombale garde sa ligne profiles, la cascade ne joue pas ; les statistiques du joueur sont des données propres,
-- effacées avec les autres (account_delete retire l'adhésion, puis écrit la pierre tombale en dernier ; ensuite wm.actor refuse le joueur et
-- aucune victoire ni vente ne s'écrit plus pour lui). Trigger, comme pack_log (2420).
create or replace function wm.guild_member_scores_forget()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from wm.guild_member_scores where user_id = new.user_id;
  return null;
end $$;

create or replace trigger deleted_accounts_guild_member_scores after insert on wm.deleted_accounts
  for each row execute function wm.guild_member_scores_forget();

-- Redéfinie de 2440 : même signature, même corps et même réponse qu'en 2440 (non encore déployée, livrée avec elle), plus
-- guild_member_scores : statistiques de guilde gardées par une pierre tombale (deleted_account). En-tête des contrôles : 2320.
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

-- Redéfinie de 2000 : même signature, même corps et même réponse qu'en 2000 (déployée, non retouchée), plus la ligne du joueur dans
-- wm.guild_member_scores (même guilde, même semaine ; une victoire de plus pour une bataille), écrite après celle de la guilde (même ordre
-- de verrous à chaque appel).
create or replace function wm.guild_score_add(p_user_id uuid, p_kind text, p_amount int, p_at timestamptz)
returns int language plpgsql security definer set search_path = '' as $$
declare g uuid;
begin
  if p_kind is null or p_kind not in ('battles', 'wb') then
    raise exception 'wm.guild_score_add : type de score inconnu (%)', p_kind using errcode = 'XX000';
  end if;
  if coalesce(p_amount, 0) <= 0 then
    return 0;
  end if;
  -- Lecture sans verrou : un battle_finish concomitant d'un leave ou d'un kick non validé peut créditer la guilde que le joueur vient de
  -- quitter (aucun argent, accepté par C4 ; scénario à regarder à la Task 10).
  select guild_id into g from public.guild_members where user_id = p_user_id;
  if g is null then
    return 0;
  end if;
  -- Une dissolution concurrente est attendue, puis la guilde n'est plus là : 0 (sans ce verrou, l'insertion lèverait 23503).
  -- shortcut: lots non triés par guilde (G4) ; trier les lignes de score avant la boucle si les avertissements apparaissent.
  perform from public.guilds where id = g for key share;
  if not found then
    return 0;
  end if;
  insert into public.guild_weekly_scores (week_start, guild_id, score_battles, score_wb)
  values (wm.week_start(p_at), g, case when p_kind = 'battles' then p_amount else 0 end, case when p_kind = 'wb' then p_amount else 0 end)
  on conflict (week_start, guild_id) do update
    set score_battles = public.guild_weekly_scores.score_battles + excluded.score_battles,
      score_wb = public.guild_weekly_scores.score_wb + excluded.score_wb;
  insert into wm.guild_member_scores (guild_id, week_start, user_id, wins, score_battles, score_wb)
  values (g, wm.week_start(p_at), p_user_id, case when p_kind = 'battles' then 1 else 0 end, case when p_kind = 'battles' then p_amount else 0 end,
    case when p_kind = 'wb' then p_amount else 0 end)
  on conflict (guild_id, week_start, user_id) do update
    set wins = wm.guild_member_scores.wins + excluded.wins, score_battles = wm.guild_member_scores.score_battles + excluded.score_battles,
      score_wb = wm.guild_member_scores.score_wb + excluded.score_wb;
  return p_amount;
end $$;

-- Semaine en cours au déploiement : les points marqués avant la table, relus de leurs sources par la règle de « ta part » de 2470
-- (victoires finies et les points crédités à leur fin, prix final des ventes réglées, depuis l'entrée dans la guilde ou le lundi) ; une
-- victoire créditée de 0 point n'est pas comptée, comme dans guild_score_add (barème à 0 dans wm.config). Rejouée :
-- une ligne déjà là reste telle quelle (ON CONFLICT DO NOTHING) ; un membre sans ligne n'a rien marqué depuis le premier passage.
insert into wm.guild_member_scores (guild_id, week_start, user_id, wins, score_battles, score_wb)
select m.guild_id, wm.week_start(now()), m.user_id, w.n, w.pts, s.wb
from public.guild_members m
cross join lateral (select (count(*) filter (where (b.game_state ->> 'guildPoints')::int > 0))::int n,
    coalesce(sum((b.game_state ->> 'guildPoints')::int), 0) pts from public.battles b
  where b.status = 'completed' and b.winner_id = m.user_id and b.updated_at >= greatest(wm.week_start(now()), m.joined_at)) w
cross join lateral (select coalesce(sum(a.final_price), 0) wb from public.auctions a
  where a.status = 'settled_sold' and a.seller_id = m.user_id and a.settled_at >= greatest(wm.week_start(now()), m.joined_at)) s
where w.n > 0 or s.wb > 0
on conflict do nothing;

-- Membres actuels d'une guilde et leur semaine en cours (wm.guild_member_scores, zéro sans ligne), rangés par points (rank() : égaux au même
-- rang). Seule lecture des points d'un membre : tableau des membres, meilleurs de la semaine (guild_get) et « ta part » (guild_board_me).
create or replace function wm.guild_week_members(p_guild_id uuid)
returns table (user_id uuid, rnk bigint, wins int, wb bigint, points bigint)
language sql stable security definer set search_path = '' as $$
  select m.user_id, rank() over (order by coalesce(s.score_battles + s.score_wb, 0) desc), coalesce(s.wins, 0), coalesce(s.score_wb, 0),
    coalesce(s.score_battles + s.score_wb, 0)
  from public.guild_members m
  left join wm.guild_member_scores s on s.guild_id = m.guild_id and s.week_start = wm.week_start(now()) and s.user_id = m.user_id
  where m.guild_id = p_guild_id
$$;

-- Redéfinie de 2010 (non redéfinie en 2470) : même signature, même corps et même réponse qu'en 2010 (déployée, non retouchée), plus, à chaque
-- invitation, l'avatar de l'invitant, les membres de la guilde et son rang de la semaine (nul si elle n'a pas marqué) ; et week_members :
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
      where (x.points > 0 and x.n <= 5) or x.user_id = p_uid), '[]'))
$$;

-- Redéfinie de 2010 (non redéfinie en 2470) : même signature, même corps et même réponse qu'en 2010 (déployée, non retouchée), plus, par
-- membre, son avatar, pro et guild (wm.player_tags), son rang et ses victoires, W des ventes et points de la semaine (wm.guild_week_members),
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
      'karma', wm.achievement_value(r.user_id, 'guild_donations')) || r.tags order by r.n) filter (where r.n <= v_lim), '[]'),
    coalesce(max(r.n), 0) > v_lim
  into v_members, v_more
  from (select s.*, row_number() over (order by (s.role = 'leader') desc, s.joined_at, s.user_id) n
    from (select m.user_id, m.role, m.joined_at, p.username, p.avatar_url, wm.player_tags(p, true) tags, w.rnk, w.wins, w.wb, w.points
      from public.guild_members m join public.profiles p on p.id = m.user_id join wm.guild_week_members(g) w on w.user_id = m.user_id
      where m.guild_id = g order by (m.role = 'leader') desc, m.joined_at, m.user_id limit v_lim + 1 offset v_off) s) r;
  return jsonb_build_object('members', v_members, 'hasMore', v_more);
end $$;

-- Redéfinie de 2470 : même signature, même corps et même réponse qu'en 2470 (non encore déployée, livrée avec elle), sauf « ta part »
-- (my_wins, my_wb, my_score) lue de wm.guild_member_scores par wm.guild_week_members au lieu des batailles et des ventes depuis l'entrée
-- dans la guilde : mêmes nombres, plus le départ puis le retour dans la même guilde la même semaine (le shortcut de 2470 tombe).
-- GET /api/guilds/leaderboard, hors cache : user_guild_id et mine, la ligne de sa guilde de la semaine (rang réel, même au-delà du top),
-- « ta part » bornée au total, et la guilde de devant (plus petit total au-dessus du sien, la dernière de l'ordre de la table à ce total).
create or replace function wm.guild_board_me(p_uid uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  with v as (select * from wm.guild_week_values()),
  gm as (select m.guild_id from public.guild_members m where m.user_id = p_uid),
  w as (select k.wins, k.wb, k.points from gm cross join wm.guild_week_members(gm.guild_id) k where k.user_id = p_uid)
  select jsonb_build_object('user_guild_id', (select guild_id from gm), 'mine', (
    select jsonb_build_object('rank', x.rnk, 'guild_id', x.guild_id, 'guild_name', x.name,
      'member_count', (select count(*) from public.guild_members m where m.guild_id = x.guild_id),
      'score_battles', x.score_battles, 'score_wb', x.score_wb, 'total_score', x.total_score,
      'my_wins', w.wins, 'my_wb', w.wb, 'my_score', least(x.total_score, w.points),
      'ahead', (select jsonb_build_object('guild_name', o.name, 'total_score', o.total_score) from v o
        where o.total_score > x.total_score order by o.total_score, o.name desc, o.guild_id desc limit 1))
    from v x join gm on gm.guild_id = x.guild_id cross join w))
$$;

-- Redéfinie de 1820 : même signature, même corps et même réponse qu'en 1820 (déployée, non retouchée), plus last_sender_id, l'auteur du
-- dernier message (« Toi : » dans l'aperçu de la liste).
-- Une entrée par pair (B2), la plus récente d'abord. shortcut: lit tous les messages du joueur ; une table de conversations au M8 si besoin.
create or replace function wm.chat_conversations(p_uid uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('conversations', coalesce(jsonb_agg(jsonb_build_object('peer_id', c.peer_id, 'peer_username', p.username,
      'peer_avatar_url', p.avatar_url, 'last_message', c.content, 'last_message_at', c.created_at, 'unread_count', c.unread_count,
      'last_sender_id', c.sender_id)
      order by c.created_at desc, c.peer_id), '[]'))
  from (select * from (select distinct on (m.peer_id) m.peer_id, m.content, m.created_at, m.sender_id,
          count(*) filter (where m.recipient_id = p_uid and not m.read) over (partition by m.peer_id) unread_count
        from (select case sender_id when p_uid then recipient_id else sender_id end peer_id, * from public.chat_messages
          where p_uid in (sender_id, recipient_id)) m
        order by m.peer_id, m.created_at desc, m.id desc) d
    order by d.created_at desc, d.peer_id limit (select (value ->> 'conversations')::int from wm.config where key = 'list_caps')) c
  join public.profiles p on p.id = c.peer_id
$$;

-- Redéfinie de 2440 : même signature, même corps et même réponse qu'en 2440 (non encore déployée, livrée avec elle), plus guild.scores :
-- les statistiques de la semaine du joueur dans chaque guilde (wm.guild_member_scores, droit d'accès).
create or replace function wm.account_export(p_uid uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_int int := (select (value ->> 'interval_s')::int from wm.config where key = 'account_export');
  v_at timestamptz;
  v_email text;
begin
  perform wm.access_check(p_uid);  -- avant le verrou : une suppression concurrente ne fait que rendre au propriétaire ses propres données (sans risque)
  perform set_config('lock_timeout', '2s', true);
  perform wm.lock_user(p_uid);
  select export_at into v_at from wm.user_state where user_id = p_uid;
  if v_at > now() - make_interval(secs => v_int) then
    perform wm.raise_err(429, null, 'Le site demande de ralentir',
      jsonb_build_object('retry_after', least(v_int, greatest(1, ceil(extract(epoch from v_at + make_interval(secs => v_int) - now()))::int))));
  end if;
  update wm.user_state set export_at = now() where user_id = p_uid;
  select email into v_email from auth.users where id = p_uid;
  return jsonb_build_object(
    'format', 'export-compte', 'version', 1, 'generated_at', now(),
    'account', (select jsonb_build_object('id', p.id, 'email', v_email, 'username', p.username, 'bio', p.bio, 'avatar_url', p.avatar_url,
        'is_public', p.is_public, 'created_at', p.created_at, 'last_seen_at', p.last_seen_at, 'is_pro', p.is_pro, 'is_vip', p.is_vip,
        'pack_cap', p.pack_cap, 'packs_remaining', p.packs_remaining, 'packs_last_regen_at', p.packs_last_regen_at,
        'wikibidous_balance', p.wikibidous_balance) from public.profiles p where p.id = p_uid),
    'state', (select to_jsonb(s) from wm.user_state s where s.user_id = p_uid),
    'stats', (select to_jsonb(s) from wm.user_stats s where s.user_id = p_uid),
    'preferences', (select to_jsonb(s) from wm.user_prefs s where s.user_id = p_uid),
    'notification_prefs', (select to_jsonb(s) from wm.notification_prefs s where s.user_id = p_uid),
    'push_subscriptions', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'endpoint', s.endpoint, 'created_at', s.created_at)
      order by s.created_at, s.id) from public.push_subscriptions s where s.user_id = p_uid), '[]'),
    'notifications', coalesce((select jsonb_agg(to_jsonb(n) order by n.created_at, n.id)
      from public.notifications n where n.user_id = p_uid), '[]'),
    'cards', coalesce((select jsonb_agg(to_jsonb(c) || jsonb_build_object('tags', coalesce((select jsonb_agg(t.name order by t.name, t.id)
        from public.user_card_tags x join public.tags t on t.id = x.tag_id where x.user_card_id = c.id), '[]')) order by c.obtained_at, c.id)
      from public.user_cards c where c.user_id = p_uid), '[]'),
    'tags', coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at, t.id) from public.tags t where t.user_id = p_uid), '[]'),
    'wishlist', coalesce((select jsonb_agg(to_jsonb(w) order by w.created_at, w.card_id)
      from public.wishlist_items w where w.user_id = p_uid), '[]'),
    'showcase', coalesce((select jsonb_agg(to_jsonb(s) order by s.position, s.user_card_id) from public.showcase s where s.user_id = p_uid), '[]'),
    'ledger', coalesce((select jsonb_agg(to_jsonb(l) order by l.created_at, l.id) from wm.wb_ledger l where l.user_id = p_uid), '[]'),
    'auctions_sold', coalesce((select jsonb_agg(to_jsonb(a) - 'snapshot_search_document' order by a.created_at, a.id)
      from public.auctions a where a.seller_id = p_uid), '[]'),
    'bids', coalesce((select jsonb_agg(to_jsonb(b) order by b.placed_at, b.id) from public.auction_bids b where b.bidder_id = p_uid), '[]'),
    'trades', coalesce((select jsonb_agg(to_jsonb(t) || jsonb_build_object('items', coalesce((select jsonb_agg(to_jsonb(i) order by i.id)
        from public.trade_items i where i.trade_id = t.id), '[]')) order by t.created_at, t.id)
      from public.trades t where p_uid in (t.initiator_id, t.recipient_id)), '[]'),
    'friends', coalesce((select jsonb_agg(jsonb_build_object('friendship_id', f.id, 'status', f.status, 'other_username', o.username,
        'created_at', f.created_at) order by f.created_at, f.id)
      from public.friendships f join public.profiles o on o.id = case when f.requester_id = p_uid then f.addressee_id else f.requester_id end
      where p_uid in (f.requester_id, f.addressee_id)), '[]'),
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'direction', case when m.sender_id = p_uid then 'sent' else 'received' end,
        'other_username', o.username, 'content', m.content, 'read', m.read, 'created_at', m.created_at) order by m.created_at, m.id)
      from public.chat_messages m join public.profiles o on o.id = case when m.sender_id = p_uid then m.recipient_id else m.sender_id end
      where p_uid in (m.sender_id, m.recipient_id)), '[]'),
    'reports_filed', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'reported_username', o.username, 'reason', r.reason,
        'details', r.details, 'created_at', r.created_at) order by r.created_at, r.id)
      from public.reports r join public.profiles o on o.id = r.reported_user_id where r.reporter_id = p_uid), '[]'),
    'battles', coalesce((select jsonb_agg(wm.battle_json(b, p_uid) || jsonb_build_object('my_deck',
        (select d.card_ids from public.battle_decks d where d.battle_id = b.id and d.user_id = p_uid)) order by b.created_at, b.id)
      from public.battles b where p_uid in (b.challenger_id, b.opponent_id)), '[]'),
    'guild', jsonb_build_object(
      'membership', (select to_jsonb(m) || jsonb_build_object('guild_name', g.name) from public.guild_members m
        join public.guilds g on g.id = m.guild_id where m.user_id = p_uid),
      'wishes', coalesce((select jsonb_agg(to_jsonb(w) order by w.created_at, w.id) from public.guild_wishlists w where w.user_id = p_uid), '[]'),
      'donations_given', coalesce((select jsonb_agg(to_jsonb(d) order by d.created_at, d.id)
        from public.guild_donations d where d.donor_id = p_uid), '[]'),
      'donations_received', coalesce((select jsonb_agg(to_jsonb(d) order by d.created_at, d.id)
        from public.guild_donations d where d.recipient_id = p_uid), '[]'),
      'messages', coalesce((select jsonb_agg(to_jsonb(m) order by m.created_at, m.id)
        from public.guild_chat_messages m where m.user_id = p_uid), '[]'),
      'invites_received', coalesce((select jsonb_agg(jsonb_build_object('guild_id', i.guild_id, 'guild_name', g.name, 'inviter_username', o.username,
          'created_at', i.created_at) order by i.created_at, i.guild_id)
        from wm.guild_invites i join public.guilds g on g.id = i.guild_id left join public.profiles o on o.id = i.inviter_id
        where i.user_id = p_uid), '[]'),
      'scores', coalesce((select jsonb_agg(to_jsonb(s) order by s.week_start, s.guild_id) from wm.guild_member_scores s
        where s.user_id = p_uid), '[]')),
    'achievements', coalesce((select jsonb_agg(to_jsonb(a) order by a.unlocked_at, a.achievement_id)
      from public.user_achievements a where a.user_id = p_uid), '[]'),
    'pro_daily_claims', coalesce((select jsonb_agg(to_jsonb(c) order by c.claimed_at, c.day)
      from wm.pro_daily_claims c where c.user_id = p_uid), '[]'),
    'special_pack_claims', coalesce((select jsonb_agg(to_jsonb(c) order by c.claimed_at, c.pack_id)
      from wm.special_pack_claims c where c.user_id = p_uid), '[]'),
    'grace_grants', coalesce((select jsonb_agg(to_jsonb(g) - 'created_by' order by g.created_at, g.id)
      from wm.grace_grants g where g.user_id = p_uid), '[]'),
    'sanctions', coalesce((select jsonb_agg(jsonb_build_object('kind', s.kind, 'reason', s.reason, 'starts_at', s.starts_at,
        'ends_at', s.ends_at, 'revoked_at', s.revoked_at) order by s.created_at, s.id) from wm.sanctions s where s.user_id = p_uid), '[]'),
    'image_reports', coalesce((select jsonb_agg(jsonb_build_object('card_id', r.card_id, 'created_at', r.created_at)
      order by r.created_at, r.card_id) from wm.card_image_reports r where r.user_id = p_uid), '[]'),
    'staff_role', (select s.role from wm.staff s where s.user_id = p_uid),
    'stripe_customer_id', (select c.customer_id from wm.stripe_customers c where c.user_id = p_uid),
    'subscriptions', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'status', s.status, 'current_period_end', s.current_period_end,
        'cancel_at_period_end', s.cancel_at_period_end, 'cancel_at', s.cancel_at, 'canceled_at', s.canceled_at,
        'latest_invoice_status', s.latest_invoice_status, 'updated_at', s.updated_at) order by s.updated_at, s.id)
      from wm.subscriptions s where s.user_id = p_uid), '[]'),
    'purchases', coalesce((select jsonb_agg(jsonb_build_object('session_id', u.session_id, 'item', u.item, 'amount', u.amount,
        'currency', u.currency, 'consent', u.consent, 'wb', u.wb, 'created_at', u.created_at) order by u.created_at, u.session_id)
      from wm.purchases u where u.user_id = p_uid), '[]'),
    'last_pack', (select to_jsonb(l) from wm.pack_log l where l.user_id = p_uid),
    'quests', coalesce((select jsonb_agg(to_jsonb(q) order by q.day, q.quest_id) from wm.quest_progress q where q.user_id = p_uid), '[]'));
end $$;

revoke all on schema wm from public, anon, authenticated;
grant usage on schema wm to service_role;
revoke all on all tables in schema wm from public, anon, authenticated;
revoke execute on all functions in schema wm from public, anon, authenticated;
grant execute on all functions in schema wm to service_role;
