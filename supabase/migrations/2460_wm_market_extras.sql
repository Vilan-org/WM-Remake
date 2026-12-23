-- ADDITIVE : marché et catalogue enrichis du M6c (Task 22, O6) — avatar du vendeur et du meneur dans l'objet Auction (auction_json) et de
-- chaque miseur de l'historique du détail (auction_detail) ; total réservé dans les onglets du joueur (market_mine_lists : ses mises en tête,
-- débitées à la mise) ; fenêtre des ventes (sales_summary_window de wm.config) dans le résumé du marché d'une carte (card_sales_summary),
-- lue par la fiche au lieu d'un nombre en dur ; décompte par rareté et total de la liste de souhaits et de « Pas encore à moi » (cards_list,
-- servie par cards_page). Effet sur les règles du jeu : aucun (lectures seulement). Idempotente.
-- Compatible pg-safeupdate (préchargé par le PostgREST hébergé, même dans les fonctions) : aucun DELETE/UPDATE ici.

-- Même signature, même corps et même réponse qu'en 1600 (déployée, non retouchée), plus avatar_url du vendeur et du meneur.
-- Seul constructeur de l'objet Auction (P5) : colonnes + champs calculés (M3-6). owned est un overlay par joueur, posé ailleurs.
create or replace function wm.auction_json(a public.auctions)
returns jsonb language sql stable security definer set search_path = '' as $$
  select to_jsonb(a) || jsonb_build_object(
    'seller', (select jsonb_build_object('id', p.id, 'username', p.username, 'avatar_url', p.avatar_url) from public.profiles p
      where p.id = a.seller_id),
    'current_bidder', (select jsonb_build_object('username', p.username, 'avatar_url', p.avatar_url) from public.profiles p
      where p.id = a.current_bidder_id),
    'card', (select jsonb_build_object('id', c.id, 'wikipedia_title', c.wikipedia_title, 'wikipedia_url', c.wikipedia_url, 'rarity', c.rarity,
        'category', c.category, 'image_url', c.image_url, 'hide_image', c.hide_image, 'nsfw_image', c.nsfw_image, 'atk', c.atk, 'def', c.def,
        'q_score', c.q_score, 'pageviews', c.pageviews)
      from public.cards c where c.id = a.card_id),
    'effective_bid', coalesce(a.current_bid, a.base_amount),
    'bid_count', a.bids_count,
    'buyer_id', a.winner_id,
    'min_next_bid', wm.min_next_bid(a))
$$;

-- Même signature, même corps et même réponse qu'en 1640 (déployée, non retouchée), plus reserved : la somme de mes mises en tête des
-- enchères actives (débitées à la mise, rendues à la surenchère : l'invariant reservation de check_invariants), toutes pages comprises,
-- par auctions_active_bidder_idx.
-- ?mine=1, non caché : selling entier (au plus le plafond) ; bidding, won et history par pages de 50 à partir de 1. owned posé ici (P11).
-- stable : sellingCount, counts et listes lus sur un seul instantané.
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
    'bidding', (select count(distinct auction_id) from public.auction_bids where bidder_id = p_uid),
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

-- Même signature, même corps et même réponse qu'en 1640 (déployée, non retouchée), plus avatar_url de chaque miseur de l'historique.
-- Détail partagé : une enchère échue encore active est réglée d'abord, puis relue (règlement paresseux, M3-18). volatile : PostgREST exécute
-- une fonction stable en lecture seule, et le règlement écrit. Retirée → 404 comme inconnue (M3-16).
create or replace function wm.auction_detail(p_auction_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.auctions;
begin
  select * into a from public.auctions where id = p_auction_id;
  if found and a.status = 'active' and a.end_at <= clock_timestamp() then
    perform wm.settle_auction(a.id);
    select * into a from public.auctions where id = a.id;
  end if;
  if a.id is null or a.status = 'cancelled' then
    perform wm.raise_err(404, null, 'Enchère introuvable');
  end if;
  return jsonb_build_object('auction', wm.auction_json(a), 'bids', (select coalesce(jsonb_agg(jsonb_build_object('amount', b.amount,
      'placed_at', b.placed_at, 'created_at', b.placed_at, 'bidder', jsonb_build_object('username', p.username, 'avatar_url', p.avatar_url))
      order by b.placed_at desc, b.id), '[]')
    from (select * from public.auction_bids where auction_id = a.id order by placed_at desc, id limit 50) b
    join public.profiles p on p.id = b.bidder_id));
end $$;

-- Même signature, même corps et même réponse qu'en 1640 (déployée, non retouchée), plus window : la fenêtre sales_summary_window, que
-- count ne dépasse jamais (« sur les N dernières ventes » de la fiche, lu ici et non écrit dans l'interface).
-- Partagé : moyenne arrondie et nombre des sales_summary_window dernières ventes de la carte, par rareté figée ; une rareté sans vente est
-- absente. Une sous-requête par rareté suit auctions_sales_idx.
create or replace function wm.card_sales_summary(p_card_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_n int := (select value::int from wm.config where key = 'sales_summary_window');
begin
  if not exists (select from public.cards where id = p_card_id) then
    perform wm.raise_err(404, null, 'Carte introuvable');
  end if;
  return jsonb_build_object('window', v_n, 'summary', (select coalesce(jsonb_object_agg(r, jsonb_build_object('average', round(s.average)::int,
      'count', s.n)), '{}')
    from unnest(enum_range(null::public.rarity)) r
    cross join lateral (select avg(final_price) average, count(*) n from (select final_price from public.auctions
      where card_id = p_card_id and snapshot_rarity = r and status = 'settled_sold' order by settled_at desc, id limit v_n) x) s
    where s.n > 0));
end $$;

-- Même signature, même corps et même réponse qu'en 1520 (déployée, non retouchée ; corps de la page de 1400 sans overlay, limité au pool),
-- la clause de rareté posée à part dans le filtre (mêmes lignes), plus, sans recherche, pour la liste de souhaits et « Pas encore à moi » :
-- rarityCounts (toutes les raretés, comme la page du catalogue) et le total des raretés demandées ; « Pas encore à moi » garde searchHasMore.
-- Souhaits : comptés sur le filtre, que la liste de souhaits borne. Manquantes seules : catalogue moins mes cartes différentes, par rareté du
-- pool (celle de catalog_stats, que catalog_merge garde égale à celle de la carte), sans parcourir le catalogue.
-- Recherche : total null et searchHasMore sans rarityCounts, d'où le bandeau « Recherche active » (D§7.4).
create or replace function wm.cards_list(p_uid uuid, p_page int, p_q text, p_rarity public.rarity[], p_wishlist boolean, p_missing boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_q text := nullif(btrim(p_q), '');
  v_rar public.rarity[] := nullif(p_rarity, '{}');
  v_off bigint := 50 * greatest(coalesce(p_page, 0), 0)::bigint;
  v_pat text;
  v_where text;
  v_ids uuid[];
  v_n bigint;
  v_meta jsonb;
  v_counts jsonb;
begin
  if char_length(v_q) < 2 then
    perform wm.raise_err(400, 'invalid_request', 'La recherche demande au moins 2 caractères');
  end if;
  if v_q is null and p_wishlist is not true and p_missing is not true then
    -- limit : sous-requête latérale non aplatie, donc un parcours d'intervalle de la PK par rareté quelle que soit la taille du pool (D§7.4).
    v_ids := array(select d.card_id
      from (select rarity, sum(n) over (order by rarity desc) - n before from wm.catalog_stats where v_rar is null or rarity = any (v_rar)) k
      cross join lateral (select card_id, seq from wm.draw_pool
                          where rarity = k.rarity and seq between v_off - k.before + 1 and v_off - k.before + 50 order by seq limit 50) d
      order by k.rarity desc, d.seq);
    v_meta := jsonb_build_object('total', (select coalesce(sum(n), 0) from wm.catalog_stats where v_rar is null or rarity = any (v_rar)),
      'rarityCounts', (select jsonb_object_agg(r, coalesce(s.n, 0)) from unnest(enum_range(null::public.rarity)) r
                       left join wm.catalog_stats s on s.rarity = r));
  else
    -- Jokers LIKE pris à la lettre ; 2 caractères : préfixe du titre (index text_pattern_ops), sinon trigramme sans accents ni casse.
    v_pat := replace(replace(replace(case when char_length(v_q) = 2 then lower(v_q) else extensions.unaccent('extensions.unaccent', lower(v_q)) end,
      '\', '\\'), '%', '\%'), '_', '\_');
    -- Valeurs en littéraux : le plan ne garde que les filtres posés, et le préfixe LIKE constant peut prendre l'index. Sans la rareté, ajoutée
    -- à la lecture des cartes : le décompte par rareté porte sur toutes.
    v_where := concat_ws(' and ',
      case when char_length(v_q) = 2 then format('lower(c.wikipedia_title) like %L', v_pat || '%')
           -- Ni lettre ni chiffre : aucun trigramme, l'index rendrait tout le catalogue à trier ; 'false' coupe le plan sans lecture.
           when v_q !~ '[[:alnum:]]' then 'false'
           when v_q is not null then format('wm_index.search_text(c.wikipedia_title, c.category) like %L', '%' || v_pat || '%') end,
      case when p_wishlist then format('exists (select from public.wishlist_items w where w.user_id = %L and w.card_id = c.id)', p_uid) end,
      -- shortcut: anti-jointure, tri complet et offset ; à revoir au M8 sur le catalogue complet (2,77 M cartes).
      case when p_missing then format('not exists (select from public.user_cards uc where uc.user_id = %L and uc.card_id = c.id)', p_uid) end);
    -- 51 lues : la 51e décide searchHasMore. Ordre du catalogue dans chaque rareté (seq, D§7.4).
    execute format('select array(select c.id from public.cards c join wm.draw_pool d on d.card_id = c.id where %s
      order by c.rarity desc, d.seq, c.id limit 51 offset %s)',
      concat_ws(' and ', v_where, case when v_rar is not null then format('c.rarity = any (%L)', v_rar) end), v_off) into v_ids;
    if v_q is null then
      execute format('select jsonb_object_agg(r, coalesce(k.n, 0)), coalesce(sum(k.n) filter (where $1 is null or r = any ($1)), 0)
        from unnest(enum_range(null::public.rarity)) r left join (%s) k on k.rarity = r', case when p_wishlist
          then format('select c.rarity, count(*) n from public.cards c join wm.draw_pool d on d.card_id = c.id where %s group by c.rarity', v_where)
          else format('select s.rarity, s.n - coalesce(o.n, 0) n from wm.catalog_stats s left join (select d.rarity, count(distinct uc.card_id) n
            from public.user_cards uc join wm.draw_pool d on d.card_id = uc.card_id where uc.user_id = %L group by d.rarity) o
            on o.rarity = s.rarity', p_uid) end)
        into v_counts, v_n using v_rar;
      v_meta := jsonb_build_object('total', v_n, 'rarityCounts', v_counts)
        || case when p_missing then jsonb_build_object('searchHasMore', cardinality(v_ids) > 50) else '{}' end;
    else
      v_meta := jsonb_build_object('total', null, 'searchHasMore', cardinality(v_ids) > 50);
    end if;
  end if;
  v_ids := v_ids[1:50];
  return v_meta || jsonb_build_object(
    'cards', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'atk', c.atk, 'def', c.def, 'lang', c.lang, 'rarity', c.rarity,
        'q_score', c.q_score, 'category', c.category, 'image_url', c.image_url, 'pageviews', c.pageviews, 'hide_image', c.hide_image,
        'nsfw_image', c.nsfw_image, 'wikipedia_url', c.wikipedia_url, 'wikipedia_title', c.wikipedia_title, 'summary', c.summary,
        'pageviews_refreshed_at', c.pageviews_refreshed_at, 'qscore_refreshed_at', c.qscore_refreshed_at) order by p.o), '[]')
      from unnest(v_ids) with ordinality p (id, o) join public.cards c on c.id = p.id));
end $$;

revoke all on schema wm from public, anon, authenticated;
grant usage on schema wm to service_role;
revoke all on all tables in schema wm from public, anon, authenticated;
revoke execute on all functions in schema wm from public, anon, authenticated;
grant execute on all functions in schema wm to service_role;
