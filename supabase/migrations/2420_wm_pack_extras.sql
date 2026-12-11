-- ADDITIVE : révélation et vente enrichies du M6c (Task 18, O3) — vues (pageviews) et exemplaires possédés après le paquet (owned_copies)
-- de chaque carte tirée, dernier paquet du joueur (table wm.pack_log, écrite au tirage ; lecture last_pack : « Ton dernier paquet » de
-- /pulls), règle de l'anti-snipe (antisnipe de wm.config) dans rules de shop_state (redéfinie). draw_cards redéfinie : seul endroit où naît
-- la carte d'un paquet, open_pack, pro_daily_claim, claim_special et claim_grace en profitent sans être redéfinies. Index :
-- user_cards_card_user_idx (1300) pour owned_copies, aucun neuf. Effet sur les règles du jeu : aucun. Idempotente.
-- Compatible pg-safeupdate (préchargé par le PostgREST hébergé, même dans les fonctions) : aucun DELETE/UPDATE neuf.

-- Une ligne par joueur, remplacée à chaque paquet (seul le dernier est lu) : cartes dans l'ordre de la révélation, chacune
-- {card_id, wikipedia_title, rarity, is_shiny, is_new} telle que tirée (snapshot de la copie, vendue ou défaussée depuis ou non) ; image et
-- drapeaux relus de la carte à la lecture (modération). Partie avec le profil ; la suppression douce (2250) la laisse, illisible sans session.
create table if not exists wm.pack_log (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  opened_at timestamptz not null,
  cards jsonb not null
);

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

revoke all on schema wm from public, anon, authenticated;
grant usage on schema wm to service_role;
revoke all on all tables in schema wm from public, anon, authenticated;
revoke execute on all functions in schema wm from public, anon, authenticated;
grant execute on all functions in schema wm to service_role;
