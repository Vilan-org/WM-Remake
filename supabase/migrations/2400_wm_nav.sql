-- ADDITIVE : compteurs de la coquille du M6c (J12, C7, C9) — paquets disponibles sans écriture (packs_now), comptes de la barre latérale
-- et de la barre basse (nav_state), servis par la clé nav de shop_state (redéfinie). Lectures stable, sans actor ni verrou ; aucun index
-- neuf (ceux de chaque compteur existent, vérifiés par supabase/tests/41_nav.test.sql). Effet sur les règles du jeu : aucun. Idempotente.
-- Compatible pg-safeupdate (préchargé par le PostgREST hébergé, même dans les fonctions) : aucun DELETE/UPDATE ici.

-- Stock que wm.apply_regen (1100) écrirait, sans écrire ni verrouiller : la coquille n'appelle jamais sync_profile_packs ni get_my_profile.
-- La période est l'écart de wm.next_regen_at au dernier paquet (règle Pro ou VIP de 1100, non recopiée) ; une horloge en avance (open_pack
-- concurrent validé après now()) ne retire rien, comme le n > 0 de apply_regen.
create or replace function wm.packs_now(p public.profiles)
returns int language sql stable security definer set search_path = '' as $$
  select case when p.packs_remaining >= p.pack_cap or p.packs_last_regen_at is null then p.packs_remaining
    else least(p.pack_cap, p.packs_remaining + greatest(0, floor(extract(epoch from now() - p.packs_last_regen_at)
      / extract(epoch from wm.next_regen_at(p) - p.packs_last_regen_at))::int)) end
$$;

-- Comptes de la coquille (E6) : chacun count(*) d'une sous-requête limit 10 (affiché « 9+ »), servie par son index. Bataille à moi et encore
-- jouable : défi reçu non échu (battle_read_status) ; puis, avant l'échéance d'inactivité (idle_at de battle_json), deck à poser, attaque à
-- mon tour, quiz où je défends (C9, règle de battleLine). Offres reçues non échues (statut lu de trade_json). Profil absent : clés nulles
-- (shop_state, seul appelant, refuse avant).
create or replace function wm.nav_state(p_uid uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare p public.profiles;
begin
  select * into p from public.profiles where id = p_uid;
  return jsonb_build_object('username', p.username, 'avatar_url', p.avatar_url,
    'packs', jsonb_build_object('available', wm.packs_now(p), 'cap', p.pack_cap),
    'counts', jsonb_build_object(
      'battle', (select count(*) from (select 1 from public.battles b
        where p_uid in (b.challenger_id, b.opponent_id)
          and ((b.status = 'pending' and b.opponent_id = p_uid and wm.battle_read_status(b) = 'pending')
            or (b.updated_at + make_interval(hours => (select (value ->> 'idle_loss_h')::int from wm.config where key = 'battle')) > clock_timestamp()
              and ((b.status = 'deck_selection' and not exists (select from public.battle_decks d where d.battle_id = b.id and d.user_id = p_uid))
                or (b.status = 'active' and b.game_state ->> 'phase' = 'attack' and b.game_state ->> 'currentTurnUserId' = p_uid::text)
                or (b.status = 'active' and b.game_state ->> 'phase' = 'quiz' and b.game_state #>> '{pendingAttack,defenderId}' = p_uid::text))))
        limit 10) x),
      'trades', (select count(*) from (
        select 1 from public.trades where recipient_id = p_uid and status = 'pending' and expires_at > clock_timestamp() limit 10) x),
      'achievements', (select count(*) from (
        select 1 from public.user_achievements where user_id = p_uid and claimed_at is null limit 10) x),
      'friends', (select count(*) from (
        select 1 from public.friendships where addressee_id = p_uid and status = 'pending' limit 10) x),
      'dms', (select count(*) from (
        select 1 from public.chat_messages where recipient_id = p_uid and not read limit 10) x)));
end $$;

-- Même signature, même corps et même réponse qu'en 2300 (déployée, non retouchée), plus la clé nav = wm.nav_state(p_uid).
-- Boutique, en-tête, /settings, « Comment ça marche ? » (G34, G46). Lecture sans actor : la route fait access_check (403) ; ici 401
-- pour un profil absent ou supprimé. subscription : la plus récente non terminale, sinon la plus récente. purchase : seulement une
-- session de p_uid (retour de Checkout, G33).
create or replace function wm.shop_state(p_uid uuid, p_session text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  p public.profiles;
  c jsonb := (select jsonb_object_agg(key, value) from wm.config where key in ('pack_size', 'pack_period_s', 'pro_daily',
    'max_concurrent_auctions', 'battle', 'sales_detail_window', 'shop', 'maintenance'));
begin
  select * into p from public.profiles where id = p_uid;
  if not found or exists (select from wm.deleted_accounts where user_id = p_uid) then
    perform wm.raise_err(401, 'unauthorized', 'Session expirée, reconnecte-toi.');
  end if;
  return jsonb_build_object(
    'rules', jsonb_build_object('pack_size', c -> 'pack_size', 'pack_period_s', c -> 'pack_period_s',
      'pro_daily_size', c -> 'pro_daily' -> 'size', 'max_concurrent_auctions', c -> 'max_concurrent_auctions',
      'battle_quota', jsonb_build_object('free', c -> 'battle' -> 'quota_free', 'pro', c -> 'battle' -> 'quota_pro'),
      'sales_detail_days', c -> 'sales_detail_window' -> 'days', 'wb_2500', c -> 'shop' -> 'wb_2500'),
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
