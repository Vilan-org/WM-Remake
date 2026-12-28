-- ADDITIVE : lectures sous la charge (M8, Task 15 ; tir S6, D§9.7) — sans filtre, le total de wm.market_list vient du séquestre au lieu d'un
-- décompte des enchères actives, que chaque mise ralentissait ; wm.battles_list lit chaque bataille close une fois au lieu de onze ;
-- wm.friends_list ne passe plus par wm.friendship_json à chaque ligne. Mêmes réponses. Effet sur les règles du jeu : aucun. Idempotente.
-- Compatible pg-safeupdate (préchargé par le PostgREST hébergé, même dans les fonctions) : aucun DELETE/UPDATE ici.

-- Le total compte le séquestre par sa clé, sans relire la table sur les pages que le dernier vacuum a marquées. Chaque règlement démarque la
-- sienne : à 45 000 ventes en cours, le seuil par défaut (20 %) laisserait passer 9 000 règlements et presque toutes les pages, 1 % en laisse 500.
alter table wm.auction_escrow set (autovacuum_vacuum_scale_factor = 0.01);

-- Redéfinie de 1640 : même signature, même réponse.
-- Partagée, sans joueur : enchères active seulement, pages de 1 à 50 lignes à partir de 1 (P17, P24). Clause en littéraux comme
-- wm.cards_list (1520) : le plan ne garde que les filtres posés. stable : un seul instantané pour les ids, le total et les objets, sinon une
-- enchère réglée entre deux instructions sortirait avec son nouveau statut.
create or replace function wm.market_list(p_page int default 1, p_limit int default 50, p_sort text default 'recent', p_q text default null,
  p_rarity public.rarity[] default null, p_card_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_page int := coalesce(p_page, 1);
  v_limit int := least(greatest(coalesce(p_limit, 50), 1), 50);
  v_q text := nullif(btrim(p_q), '');
  -- Clés des index partiels de 1600 (création, fin, prix effectif), puis id : ordre stable d'une page à l'autre.
  v_order text := case coalesce(p_sort, 'recent') when 'recent' then 'created_at desc, id' when 'ending_soon' then 'end_at, id'
    when 'price_asc' then 'coalesce(current_bid, base_amount), id' when 'price_desc' then 'coalesce(current_bid, base_amount) desc, id' end;
  v_where text;
  v_ids uuid[];
  v_n bigint;
begin
  if v_page < 1 then
    perform wm.raise_err(400, 'invalid_request', 'La page commence à 1');
  end if;
  if v_order is null then
    perform wm.raise_err(400, 'invalid_request', 'Tri inconnu');
  end if;
  if char_length(v_q) < 2 then
    perform wm.raise_err(400, 'invalid_request', 'La recherche demande au moins 2 caractères');
  end if;
  v_where := concat_ws(' and ', 'status = ''active''',
    -- Ni lettre ni chiffre : 'false' coupe le plan sans lecture. Sinon %q%, même à 2 caractères (aucun index de préfixe ici, et peu d'enchères
    -- actives), jokers LIKE pris à la lettre, sur l'expression exacte de auctions_active_search_idx.
    case when v_q !~ '[[:alnum:]]' then 'false'
         when v_q is not null then format('wm_index.search_text(snapshot_search_document, null) like %L', '%' || replace(replace(replace(
           extensions.unaccent('extensions.unaccent', lower(v_q)), '\', '\\'), '%', '\%'), '_', '\_') || '%') end,
    case when p_rarity <> '{}' then format('snapshot_rarity = any (%L)', p_rarity) end,
    case when p_card_id is not null then format('card_id = %L', p_card_id) end);
  -- Jointure différée (1300) : les ids de la page par l'index du tri, puis l'objet Auction de ces lignes seulement.
  execute format('select array(select id from public.auctions where %s order by %s limit %s offset %s)', v_where, v_order, v_limit,
    (v_page - 1)::bigint * v_limit) into v_ids;
  -- Sans filtre : une ligne de séquestre par enchère active (invariant escrow de check_invariants), posée et retirée avec elle, qu'aucune mise ne
  -- réécrit. Compter les enchères relisait une à une dans la table les lignes des pages touchées par une mise depuis le dernier vacuum.
  if v_where = 'status = ''active''' then
    select count(*) into v_n from wm.auction_escrow;
  else
    execute format('select count(*) from public.auctions where %s', v_where) into v_n;
  end if;
  return jsonb_build_object('auctions', (select coalesce(jsonb_agg(wm.auction_json(a) order by p.o), '[]')
      from unnest(v_ids) with ordinality p (id, o) join public.auctions a on a.id = p.id),
    'hasMore', v_page::bigint * v_limit < v_n, 'total', v_n);
end $$;

-- Redéfinie de 2430 : même signature, même réponse.
create or replace function wm.battles_list(p_uid uuid, p_tz text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'battles', (select coalesce(jsonb_agg(x.j order by x.created_at desc, x.id desc), '[]') from (
        select b.created_at, b.id, wm.battle_json(b, p_uid) j from public.battles b
        where p_uid in (b.challenger_id, b.opponent_id) and b.status in ('pending', 'deck_selection', 'generating_quizzes', 'active')
        union all
        select (k.b).created_at, (k.b).id, (j.v - 'game_state') || jsonb_build_object('summary', case when g.p ? p_uid::text then jsonb_build_object(
            'my_hp', g.p #> array[p_uid::text, 'currentHp'], 'my_max', g.p #> array[p_uid::text, 'maxHp'],
            'their_hp', g.p #> array[g.o, 'currentHp'], 'their_max', g.p #> array[g.o, 'maxHp']) end)
        from (select b from public.battles b where p_uid in (b.challenger_id, b.opponent_id) and b.status in ('completed', 'cancelled')
          order by b.created_at desc, b.id desc limit (select (value ->> 'battles_closed')::int from wm.config where key = 'list_caps')) k,
          -- offset 0 est une barrière : sans elle, le plan recopie l'appel à chaque usage de j.v, onze par bataille.
          lateral (select wm.battle_json(k.b, p_uid) v offset 0) j,
          lateral (select case when jsonb_typeof(j.v #> '{game_state,players}') = 'object' then j.v #> '{game_state,players}' end p,
            (case when (k.b).challenger_id = p_uid then (k.b).opponent_id else (k.b).challenger_id end)::text o) g) x),
    'challenge_quota', wm.battle_quota(p_uid, p_tz),
    'rules', (select value from wm.config where key = 'battle'))
$$;

-- Redéfinie de 1710 : même signature, même réponse. Chaque ligne est celle de wm.friendship_json (2500), écrite ici : appelée par ligne, cette
-- fonction faisait replanifier les requêtes de player_tags et de presence à chaque amitié ; ici elles sont planifiées une fois pour la liste.
create or replace function wm.friends_list(p_uid uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('friendships', coalesce(jsonb_agg(to_jsonb(f) || jsonb_build_object(
    'requester', (select jsonb_build_object('id', p.id, 'username', p.username, 'avatar_url', p.avatar_url) || wm.player_tags(p, f.status = 'accepted')
        || wm.presence(p, f.status = 'accepted')
      from public.profiles p where p.id = f.requester_id),
    'addressee', (select jsonb_build_object('id', p.id, 'username', p.username, 'avatar_url', p.avatar_url) || wm.player_tags(p, f.status = 'accepted')
        || wm.presence(p, f.status = 'accepted')
      from public.profiles p where p.id = f.addressee_id)) order by f.created_at desc, f.id), '[]'))
  from public.friendships f where p_uid in (f.requester_id, f.addressee_id)
$$;

revoke all on schema wm from public, anon, authenticated;
grant usage on schema wm to service_role;
revoke all on all tables in schema wm from public, anon, authenticated;
revoke execute on all functions in schema wm from public, anon, authenticated;
grant execute on all functions in schema wm to service_role;
