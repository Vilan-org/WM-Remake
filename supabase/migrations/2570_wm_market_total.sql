-- ADDITIVE : liste du marché stable sous les mises (M8, Task 15 ; D§9.2) — sans filtre, le total de wm.market_list vient du séquestre au lieu
-- d'un décompte des enchères actives. Mêmes réponses. Effet sur les règles du jeu : aucun. Idempotente.
-- Compatible pg-safeupdate (préchargé par le PostgREST hébergé, même dans les fonctions) : aucun DELETE/UPDATE ici.

-- Le total compte le séquestre par sa clé, sans relire la table sur les pages que le dernier vacuum a marquées. Chaque règlement démarque la
-- sienne : à 45 000 ventes en cours, le seuil par défaut (20 %) laisserait passer 9 000 règlements et presque toutes les pages, 1 % en laisse 500.
alter table wm.auction_escrow set (autovacuum_vacuum_scale_factor = 0.01);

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

revoke all on schema wm from public, anon, authenticated;
grant usage on schema wm to service_role;
revoke all on all tables in schema wm from public, anon, authenticated;
revoke execute on all functions in schema wm from public, anon, authenticated;
grant execute on all functions in schema wm to service_role;
