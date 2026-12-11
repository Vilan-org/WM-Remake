-- ADDITIVE : révélation et vente enrichies du M6c (Task 18, O3) — vues (pageviews) et exemplaires possédés après le paquet (owned_copies)
-- de chaque carte tirée, dernier paquet du joueur (table wm.pack_log, écrite au tirage ; lecture last_pack : « Ton dernier paquet » de
-- /pulls), règle de l'anti-snipe (antisnipe de wm.config) dans rules de shop_state (redéfinie). draw_cards redéfinie : seul endroit où naît
-- la carte d'un paquet, open_pack, pro_daily_claim, claim_special et claim_grace en profitent sans être redéfinies. Index :
-- user_cards_card_user_idx (1300) pour owned_copies, aucun neuf. Suppression du compte (G1, M6a) : dernier paquet effacé par un trigger sur
-- wm.deleted_accounts, contrôlé par check_invariants et exporté par account_export (redéfinies de 2320). Effet sur les règles du jeu : aucun.
-- Idempotente. Compatible pg-safeupdate (préchargé par le PostgREST hébergé, même dans les fonctions) : tout DELETE/UPDATE garde un WHERE.

-- Une ligne par joueur, remplacée à chaque paquet (seul le dernier est lu) : cartes dans l'ordre de la révélation, chacune
-- {card_id, wikipedia_title, rarity, is_shiny, is_new} telle que tirée (snapshot de la copie, vendue ou défaussée depuis ou non) ; image et
-- drapeaux relus de la carte à la lecture (modération). Partie avec le profil, et effacée avec les données propres à la suppression du compte.
create table if not exists wm.pack_log (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  opened_at timestamptz not null,
  cards jsonb not null
);

-- G1 (M6a) : la pierre tombale garde sa ligne profiles, la cascade ne joue pas ; le dernier paquet est une donnée propre, effacé avec les
-- autres (account_delete écrit la pierre tombale en dernier, sous lock_users ; draw_cards écrit sous lock_user, qui refuse ensuite l'acteur
-- supprimé : aucun paquet ne s'écrit après). Trigger plutôt qu'account_delete redéfinie : une redéfinition future ne peut pas l'oublier.
create or replace function wm.pack_log_forget()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from wm.pack_log where user_id = new.user_id;
  return null;
end $$;

create or replace trigger deleted_accounts_pack_log after insert on wm.deleted_accounts
  for each row execute function wm.pack_log_forget();

-- Même signature, même corps et même réponse qu'en 1500 (déployée, non retouchée), plus pageviews (vues de la carte au tirage) et owned_copies
-- (exemplaires de la carte, brillante à part, après le paquet : « xN » du récapitulatif) dans chaque carte, et le paquet écrit dans
-- wm.pack_log. Toujours appelée sous wm.lock_user (open_pack, pro_daily_claim, claim_special, claim_grace) : deux paquets d'un même joueur
-- ne se croisent pas sur sa ligne.
create or replace function wm.draw_cards(p_uid uuid, p_n int, p_exclude public.rarity[] default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_w jsonb := (select value -> case when p.is_pro or p.is_vip then 'pro' else 'free' end
                from wm.config, public.profiles p where key = 'draw_weights' and p.id = p_uid);
  v_shiny jsonb := (select value from wm.config where key = 'shiny');
  v_out jsonb := '[]';
  v_id uuid;
  v_s boolean;
  v_new boolean;
  c public.cards;
  u public.user_cards;
begin
  for k in 1 .. p_n loop
    v_id := wm.pick_card(v_w, p_exclude);
    select * into c from public.cards where id = v_id;
    if not found then  -- aucune rareté tirable, ou pool manqué
      perform wm.raise_err(503, 'catalog_empty', 'Catalogue indisponible, réessaie dans un instant.');
    end if;
    v_s := (v_shiny -> 'scope') ? c.rarity::text and random() < (v_shiny ->> 'rate')::float8;
    v_new := not exists (select from public.user_cards where user_id = p_uid and card_id = c.id and is_shiny = v_s);
    u := wm.grant_copy(p_uid, c.id, v_s);
    v_out := v_out || jsonb_build_object('id', c.id, 'card_id', c.id, 'user_card_id', u.id,
      'card', jsonb_build_object('id', c.id, 'wikipedia_title', u.snapshot_title, 'rarity', u.snapshot_rarity, 'is_shiny', u.is_shiny),
      'wikipedia_title', u.snapshot_title, 'rarity', u.snapshot_rarity, 'snapshot_rarity', u.snapshot_rarity, 'is_shiny', u.is_shiny,
      'image_url', c.image_url, 'wikipedia_url', c.wikipedia_url, 'category', u.snapshot_category, 'summary', c.summary,
      'description', u.snapshot_category, 'atk', u.snapshot_atk, 'def', u.snapshot_def, 'hide_image', c.hide_image,
      'nsfw_image', c.nsfw_image, 'is_new', v_new, 'pageviews', c.pageviews);
  end loop;
  update wm.user_stats set packs_opened = packs_opened + 1, cards_obtained = cards_obtained + p_n where user_id = p_uid;
  v_out := (select coalesce(jsonb_agg(x || jsonb_build_object('owned_copies', (select sum(uc.count) from public.user_cards uc
        where uc.user_id = p_uid and uc.card_id = (x ->> 'card_id')::uuid and uc.is_shiny = (x ->> 'is_shiny')::boolean))
      order by (x ->> 'snapshot_rarity')::public.rarity, (x ->> 'is_shiny')::boolean, ord), '[]')
    from jsonb_array_elements(v_out) with ordinality e (x, ord));
  insert into wm.pack_log (user_id, opened_at, cards)
  values (p_uid, now(), (select coalesce(jsonb_agg(jsonb_build_object('card_id', x -> 'card_id', 'wikipedia_title', x -> 'wikipedia_title',
      'rarity', x -> 'rarity', 'is_shiny', x -> 'is_shiny', 'is_new', x -> 'is_new') order by ord), '[]')
    from jsonb_array_elements(v_out) with ordinality e (x, ord)))
  on conflict (user_id) do update set opened_at = excluded.opened_at, cards = excluded.cards;
  return v_out;
end $$;

-- GET /api/packs/last : date et cartes du dernier paquet, dans l'ordre de la révélation, avec l'image et les drapeaux actuels de la carte
-- (une carte absente du catalogue : sans image). Aucun paquet : opened_at null, cards vide.
create or replace function wm.last_pack(p_uid uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('opened_at', l.opened_at, 'cards', (select coalesce(jsonb_agg(x || jsonb_build_object(
      'image_url', c.image_url, 'hide_image', coalesce(c.hide_image, false), 'nsfw_image', coalesce(c.nsfw_image, false)) order by o), '[]')
    from jsonb_array_elements(l.cards) with ordinality e (x, o) left join public.cards c on c.id = (x ->> 'card_id')::uuid))
  from wm.pack_log l where l.user_id = p_uid), '{"opened_at": null, "cards": []}')
$$;

-- Même signature, même corps et même réponse qu'en 2400 (non encore déployée, livrée avec elle), plus rules.antisnipe = antisnipe de
-- wm.config (window_s, extend_s : fenêtre et prolongation en secondes) : boîte de vente et note de l'enchère.
-- Boutique, en-tête, /settings, « Comment ça marche ? » (G34, G46). Lecture sans actor : la route fait access_check (403) ; ici 401
-- pour un profil absent ou supprimé. subscription : la plus récente non terminale, sinon la plus récente. purchase : seulement une
-- session de p_uid (retour de Checkout, G33).
create or replace function wm.shop_state(p_uid uuid, p_session text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  p public.profiles;
  c jsonb := (select jsonb_object_agg(key, value) from wm.config where key in ('pack_size', 'pack_period_s', 'pro_daily',
    'max_concurrent_auctions', 'battle', 'sales_detail_window', 'shop', 'maintenance', 'antisnipe'));
begin
  select * into p from public.profiles where id = p_uid;
  if not found or exists (select from wm.deleted_accounts where user_id = p_uid) then
    perform wm.raise_err(401, 'unauthorized', 'Session expirée, reconnecte-toi.');
  end if;
  return jsonb_build_object(
    'rules', jsonb_build_object('pack_size', c -> 'pack_size', 'pack_period_s', c -> 'pack_period_s',
      'pro_daily_size', c -> 'pro_daily' -> 'size', 'max_concurrent_auctions', c -> 'max_concurrent_auctions',
      'battle_quota', jsonb_build_object('free', c -> 'battle' -> 'quota_free', 'pro', c -> 'battle' -> 'quota_pro'),
      'sales_detail_days', c -> 'sales_detail_window' -> 'days', 'wb_2500', c -> 'shop' -> 'wb_2500', 'antisnipe', c -> 'antisnipe'),
    'me', jsonb_build_object('balance', p.wikibidous_balance, 'is_pro', p.is_pro, 'is_vip', p.is_vip, 'pack_cap', p.pack_cap,
      'has_customer', exists (select from wm.stripe_customers where user_id = p_uid),
      'subscription', (select jsonb_build_object('status', s.status, 'current_period_end', s.current_period_end,
          'cancel_at_period_end', s.cancel_at_period_end, 'cancel_at', s.cancel_at)
        from wm.subscriptions s where s.user_id = p_uid
        order by s.status in ('canceled', 'incomplete_expired'), s.event_created desc, s.id limit 1)),
    'purchase', (select jsonb_build_object('item', u.item, 'created_at', u.created_at)
      from wm.purchases u where u.session_id = p_session and u.user_id = p_uid),
    'maintenance', coalesce(c -> 'maintenance' = 'true'::jsonb, false),
    'nav', wm.nav_state(p_uid));
end $$;

-- Redéfinie de 2320 : même signature, même corps et même réponse qu'en 2320 (déployée, non retouchée), plus le problème pack_log de
-- deleted_account (une pierre tombale qui garde son dernier paquet, G1). En-tête des contrôles : 2320.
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

-- Redéfinie de 2320 : même signature, même corps et même réponse qu'en 2320 (déployée, non retouchée), plus last_pack : le dernier paquet
-- tel que stocké (wm.pack_log : opened_at, cartes telles que tirées), null sans paquet (droit d'accès : tout ce qui est gardé du joueur).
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
        where i.user_id = p_uid), '[]')),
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
    'last_pack', (select to_jsonb(l) from wm.pack_log l where l.user_id = p_uid));
end $$;

revoke all on schema wm from public, anon, authenticated;
grant usage on schema wm to service_role;
revoke all on all tables in schema wm from public, anon, authenticated;
revoke execute on all functions in schema wm from public, anon, authenticated;
grant execute on all functions in schema wm to service_role;
