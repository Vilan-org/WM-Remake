-- ADDITIVE : collection côté serveur du M6c (Task 5b, V3, V6) — dates de visite de la collection (profiles, colonnes nulles), écriture
-- joueur collection_seen, compteur counts.collection de nav_state (redéfinie), vue « Nouvelles » (my_collection_new), succès de collection
-- les plus proches (collection_progress, seuils lus dans achievement_rules). Index : user_cards_user_obtained_idx (1300), aucun neuf.
-- Effet sur les règles du jeu : aucun. Idempotente.
-- Limites (revue de la Task 5b) : une copie reçue par échange ou par l'Entraide (wm.move_copies) garde l'obtained_at de son premier
-- propriétaire (M5b-13, classement de la semaine) ; obtenue avant la visite, elle ne compte ni au compteur ni dans « Nouvelles » (question
-- à l'utilisateur : docs/suivi.md, « À décider »). Une copie dont la transaction a commencé avant la visite (obtained_at = now()) non plus.
-- Compatible pg-safeupdate (préchargé par le PostgREST hébergé, même dans les fonctions) : tout DELETE/UPDATE garde un WHERE.

-- Nulles et sans défaut : aucune réécriture de la table. seen : dernière visite (compteur) ; prev : la précédente (« Nouvelles »).
alter table public.profiles
  add column if not exists collection_seen_at timestamptz,
  add column if not exists collection_seen_prev_at timestamptz;

-- POST /api/my-collection/seen : la visite courante devient la précédente. new_since : début des « Nouvelles » (null : toutes).
create or replace function wm.collection_seen(p_uid uuid, p_idem text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_resp jsonb;
  p public.profiles;
begin
  v_resp := wm.idem_claim(p_uid, p_idem);
  if v_resp is not null then
    return v_resp;
  end if;
  perform wm.actor(p_uid);
  perform set_config('lock_timeout', '2s', true);
  perform wm.lock_user(p_uid);
  update public.profiles set collection_seen_prev_at = collection_seen_at, collection_seen_at = clock_timestamp() where id = p_uid
  returning * into p;
  return wm.idem_store(p_uid, p_idem, jsonb_build_object('seen_at', p.collection_seen_at, 'new_since', p.collection_seen_prev_at));
end $$;

-- Même signature, même corps et même réponse qu'en 2400 (non encore déployée, livrée avec elle), plus counts.collection : copies obtenues
-- depuis la dernière visite de la collection (toutes si aucune).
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
        select 1 from public.chat_messages where recipient_id = p_uid and not read limit 10) x),
      'collection', (select count(*) from (
        select 1 from public.user_cards where user_id = p_uid and obtained_at > coalesce(p.collection_seen_at, '-infinity') limit 10) x)));
end $$;

-- GET /api/my-collection/new : même forme que my_collection, copies obtenues depuis l'avant-dernière visite (toutes si aucune), tri
-- obtained_at desc, id. Ces copies sont le début de cet ordre : la page p des « Nouvelles » est la page p de my_collection triée par
-- obtained_at, privée des anciennes (aucun objet recopié) ; total : leur nombre.
create or replace function wm.my_collection_new(p_uid uuid, p_page int default 0, p_limit int default 50)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_since timestamptz := coalesce((select collection_seen_prev_at from public.profiles where id = p_uid), '-infinity');
  r jsonb := wm.my_collection(p_uid, p_page, p_limit, 'obtained_at');
begin
  return r || jsonb_build_object(
    'collection', (select coalesce(jsonb_agg(e order by o), '[]') from jsonb_array_elements(r -> 'collection') with ordinality x (e, o)
      where (e ->> 'obtained_at')::timestamptz > v_since),
    'total', (select count(*) from public.user_cards where user_id = p_uid and obtained_at > v_since));
end $$;

-- GET /api/my-collection/progress : copies et cartes différentes (métriques des succès), puis les six succès non débloqués les plus
-- proches de « Cartes et rareté » et « Collection » ; valeur bornée au seuil (atteint mais pas encore vérifié : 100 %).
create or replace function wm.collection_progress(p_uid uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('cards', wm.achievement_value(p_uid, 'cards_total'), 'distinct', wm.achievement_value(p_uid, 'distinct_cards'),
    'next', coalesce(jsonb_agg(jsonb_build_object('achievement_id', n.achievement_id, 'title', n.title, 'metric', n.metric, 'rarity', n.rarity,
      'value', n.value, 'threshold', n.threshold) order by n.value::numeric / n.threshold desc, n.threshold, n.title), '[]'))
  from (select * from (select r.achievement_id, a.title, r.metric, r.rarity, r.threshold,
        least(wm.achievement_value(p_uid, r.metric, r.rarity), r.threshold) value
      from wm.achievement_rules r join public.achievements a on a.id = r.achievement_id
      where a.category in ('Cartes et rareté', 'Collection')
        and not exists (select from public.user_achievements u where u.user_id = p_uid and u.achievement_id = r.achievement_id)) v
    order by v.value::numeric / v.threshold desc, v.threshold, v.title limit 6) n
$$;

revoke all on schema wm from public, anon, authenticated;
grant usage on schema wm to service_role;
revoke all on all tables in schema wm from public, anon, authenticated;
revoke execute on all functions in schema wm from public, anon, authenticated;
grant execute on all functions in schema wm to service_role;
