-- ADDITIVE : lectures à grande échelle (M8, Task 2 ; D§9.2) — index du pool dans l'ordre du catalogue et des cartes d'un joueur ; mêmes
-- réponses pour le catalogue (cards_list), la collection (collection_filter, my_collection, my_collection_stats, pending_trade_card_ids),
-- le profil (profile_collection) et le classement (leaderboard_values) ; leaderboard_top rend en plus steps et week_end, et
-- leaderboard_value lit la valeur d'un joueur sans classer les autres ; file du quiz bornée (quiz_next). wm.leaderboard_me reste celle de
-- 2470 : le déploiement précédent l'appelle, et profile_get aussi. Mesures : docs/verifications.md, M8.
-- Effet sur les règles du jeu : aucun. Idempotente.
-- Compatible pg-safeupdate (préchargé par le PostgREST hébergé, même dans les fonctions) : aucun DELETE/UPDATE ici.
--
-- work_mem et jit se posent dans le corps, par set_config(…, true) : pour la transaction, donc pour l'appel sous PostgREST. À 4 Mo, le
-- parcours de 100 000 copies perd le détail de ses pages et les tris débordent sur disque ; jit se recompile à chaque texte dynamique. Jamais
-- en clause set : 10_wm_core.test.sql n'admet que search_path, et une redéfinition perdrait la clause.

-- Ordre du catalogue (rareté desc, seq) : la page d'une recherche ou de « Pas encore à moi » s'arrête à sa 51e carte, sans trier les autres.
create index if not exists draw_pool_order_idx on wm.draw_pool (rarity desc, seq);
-- Cartes différentes d'un joueur sans lire la table. user_cards_user_id_idx et user_cards_card_id_idx, préfixes d'autres index, restent :
-- leur suppression est au runbook de la bascule, à J+14 (migration/RUNBOOK.md).
create index if not exists user_cards_user_card_idx on public.user_cards (user_id, card_id) include (snapshot_rarity);

-- Redéfinie de 2460 : même signature et même réponse. Rareté du pool au lieu de celle de la carte dans la page : catalog_merge les garde
-- égales, et le parcours de draw_pool_order_idx saute ainsi les raretés non demandées.
-- Sans recherche, pour la liste de souhaits et « Pas encore à moi » : rarityCounts (toutes les raretés, comme la page du catalogue) et le
-- total des raretés demandées ; « Pas encore à moi » garde searchHasMore. Souhaits : comptés sur le filtre, que la liste de souhaits borne.
-- Manquantes seules : catalogue moins mes cartes différentes, par rareté du pool (celle de catalog_stats), sans parcourir le catalogue.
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
  v_in text := case when v_rar is null then 'true' else format('d.rarity = any (%L)', v_rar) end;
  v_page text;
  v_probe text;
  v_max bigint := 40 * (v_off + 50);
  v_walk bigint;
  v_few uuid[];
  v_n bigint;
  v_meta jsonb;
  v_counts jsonb;
begin
  perform set_config('work_mem', '32MB', true), set_config('jit', 'off', true);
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
      case when p_missing then format('not exists (select from public.user_cards uc where uc.user_id = %L and uc.card_id = c.id)', p_uid) end);
    -- 51 lues : la 51e décide searchHasMore. Ordre du catalogue dans chaque rareté (seq, D§7.4).
    -- shortcut: les pages passées sont relues (offset) : ≈ 0,4 s à la page 1 000 de « Pas encore à moi », à paginer par clé si elles servent.
    v_page := 'select array(select d.card_id from %s where %s and ' || v_in || ' order by d.rarity desc, d.seq limit 51 offset ' || v_off || ')';
    if v_q is null then
      -- Souhaits : offset 0 est une barrière, la page part de la liste. Sans elle, le plan descend le pool à la recherche de cartes qui peuvent
      -- être toutes au bout (3 000 souhaits communs : 1 s au lieu de 15 ms).
      execute case when p_wishlist
        then format(v_page, format('(select d.* from wm.draw_pool d join public.cards c on c.id = d.card_id where %s offset 0) d', v_where), 'true')
        else format(v_page, 'wm.draw_pool d join public.cards c on c.id = d.card_id', v_where) end into v_ids;
    else
      -- Le planificateur estime à 1 % du catalogue un mot que quatre cartes portent, et lirait alors tout le pool. Les correspondances sont
      -- donc sondées d'abord, par leur index, 40 fois plus loin que la page : moins nombreuses, la page part d'elles.
      -- Sans aides : elles lisent des dizaines de milliers de cartes d'avance avant que la 51e trouvée n'arrête le parcours du pool.
      perform set_config('max_parallel_workers_per_gather', '0', true), set_config('enable_seqscan', 'off', true);
      v_probe := 'select array(select c.id from public.cards c where ' || v_where || ' limit $1)';
      execute v_probe into v_few using v_max;
      if cardinality(v_few) = v_max then
        -- Sinon, du pool, par un trentième du catalogue au plus : la page y tient (un quarantième en moyenne), sauf celle d'un mot absent des
        -- hautes raretés ; elle part alors de toutes ses correspondances.
        v_walk := (select coalesce(sum(n), 0) / 30 from wm.catalog_stats);
        execute format(v_page, format('(select * from wm.draw_pool d where %s order by d.rarity desc, d.seq limit %s) d
          join public.cards c on c.id = d.card_id', v_in, v_walk), v_where) into v_ids;
        if cardinality(v_ids) < 51 and (select sum(n) from wm.catalog_stats where v_rar is null or rarity = any (v_rar)) > v_walk then
          v_ids := null;
          execute v_probe into v_few using null::bigint;
        end if;
      end if;
      if v_ids is null then
        execute format(v_page, 'wm.draw_pool d', 'd.card_id = any ($1)') into v_ids using v_few;
      end if;
      perform set_config('enable_seqscan', 'on', true);
    end if;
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

-- Redéfinie de 1710 : même signature, mêmes copies retenues. « Sans étiquette » par un ensemble haché une fois (user_card_tags.user_card_id
-- n'est jamais nul) : l'anti-jointure estimait une centaine d'étiquettes pour 200 000 et, selon le dernier analyze, les relisait pour chaque
-- copie (page 100 d'une baleine au-delà de 20 s).
-- Clause where (ET) des copies lues par my_collection et my_collection_stats, valeurs en littéraux : le plan ne garde que les filtres posés.
-- La collection d'un autre : profil public ou ami ; sa liste de souhaits : ami (S:36).
create or replace function wm.collection_filter(p_uid uuid, p_q text, p_rarity public.rarity[], p_tag_id uuid, p_untagged boolean,
  p_wishlisted_by uuid, p_owned_by uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_q text := extensions.unaccent('extensions.unaccent', lower(nullif(btrim(p_q), '')));
begin
  if coalesce(p_owned_by, p_uid) is distinct from p_uid
     and not coalesce((select is_public from public.profiles where id = p_owned_by), false) and not wm.are_friends(p_uid, p_owned_by) then
    perform wm.raise_err(403, 'FORBIDDEN', 'Cette collection est privée');
  end if;
  if coalesce(p_wishlisted_by, p_uid) is distinct from p_uid and not wm.are_friends(p_uid, p_wishlisted_by) then
    perform wm.raise_err(403, 'FORBIDDEN', 'Vous devez être amis pour voir sa liste de souhaits');
  end if;
  return concat_ws(' and ', format('uc.user_id = %L', coalesce(p_owned_by, p_uid)),
    case when v_q is not null then format('strpos(wm_index.search_text(uc.snapshot_title, uc.snapshot_category), %L) > 0', v_q) end,
    case when p_rarity <> '{}' then format('uc.snapshot_rarity = any (%L)', p_rarity) end,
    -- Étiquettes du lecteur seulement, comme les items : celles d'un autre joueur sont privées (RLS) et ne filtrent rien.
    case when p_tag_id is not null then format('exists (select from public.user_card_tags ut join public.tags t on t.id = ut.tag_id
      and t.user_id = %L where ut.user_card_id = uc.id and ut.tag_id = %L)', p_uid, p_tag_id) end,
    case when p_untagged then format('uc.id not in (select ut.user_card_id from public.user_card_tags ut join public.tags t on t.id = ut.tag_id
      and t.user_id = %L)', p_uid) end,
    case when p_wishlisted_by is not null
      then format('uc.card_id in (select w.card_id from public.wishlist_items w where w.user_id = %L)', p_wishlisted_by) end);
end $$;

-- Redéfinie de 1700 : même signature, même réponse. pendingTradeCardIds (C13) : card_id et user_card_id de mes éléments en attente, en texte,
-- triés et sans doublon. Part de mes échanges en attente, pas de tout mon historique d'offres. offset 0 est une barrière : sans elle, le plan
-- croise l'index des offres à chaque échange (300 ms au lieu de 10).
create or replace function wm.pending_trade_card_ids(p_uid uuid)
returns jsonb language sql security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by x), '[]') from (
    select distinct x from public.trades t
    cross join lateral (select k.offered_by, k.card_id, k.user_card_id from public.trade_items k where k.trade_id = t.id offset 0) i,
      unnest(array[i.card_id::text, i.user_card_id::text]) x
    where p_uid in (t.initiator_id, t.recipient_id) and t.status = 'pending' and t.expires_at > clock_timestamp() and i.offered_by = p_uid) s
$$;

-- Redéfinie de 1300 : même signature, même réponse. {total, rarities} ; sans autre filtre que la rareté, lu dans user_rarity_counts (O(1)),
-- sinon un comptage groupé sur les mêmes filtres.
create or replace function wm.my_collection_stats(p_uid uuid, p_q text default null, p_rarity public.rarity[] default null,
  p_tag_id uuid default null, p_untagged boolean default false, p_wishlisted_by uuid default null, p_owned_by uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_where text := wm.collection_filter(p_uid, p_q, p_rarity, p_tag_id, p_untagged, p_wishlisted_by, p_owned_by);
  v_n jsonb;
begin
  perform set_config('work_mem', '32MB', true), set_config('jit', 'off', true);
  if nullif(btrim(p_q), '') is null and p_tag_id is null and not coalesce(p_untagged, false) and p_wishlisted_by is null then
    v_n := (select jsonb_object_agg(snapshot_rarity, n) from (select snapshot_rarity, sum(rows) n from wm.user_rarity_counts
            where user_id = coalesce(p_owned_by, p_uid) and (p_rarity is null or p_rarity = '{}' or snapshot_rarity = any (p_rarity))
            group by 1) x);
  else
    execute format('select jsonb_object_agg(snapshot_rarity, n) from (select uc.snapshot_rarity, count(*) n from public.user_cards uc
                    where %s group by 1) x', v_where) into v_n;
  end if;
  return (select jsonb_build_object('total', sum(n), 'rarities', jsonb_agg(jsonb_build_object('rarity', r, 'key', r, 'name', name,
      'count', n, 'total', n, 'value', n) order by r desc))
    from (select r, name, coalesce((v_n ->> r::text)::int, 0) n
          from unnest(enum_range(null::public.rarity), array['Commune', 'Peu commune', 'Rare', 'Super rare', 'Ultra rare', 'Légendaire']) x (r, name)) y);
end $$;

-- Redéfinie de 1700 : même signature, même réponse.
create or replace function wm.my_collection(p_uid uuid, p_page int default 0, p_limit int default 50, p_sort text default 'rarity',
  p_q text default null, p_rarity public.rarity[] default null, p_tag_id uuid default null, p_untagged boolean default false,
  p_wishlisted_by uuid default null, p_owned_by uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_limit int := least(greatest(coalesce(p_limit, 50), 1), 50);
  -- Ordre stable : clé de tri, puis obtained_at desc, id ; rarity et obtained_at suivent leur index.
  v_order text := case coalesce(p_sort, 'rarity') when 'rarity' then 'uc.snapshot_rarity desc, ' when 'obtained_at' then '' when 'added' then ''
    when 'name' then 'uc.snapshot_title, ' when 'atk' then 'uc.snapshot_atk desc, ' when 'def' then 'uc.snapshot_def desc, '
    when 'starred' then 'uc.starred desc, ' end || 'uc.obtained_at desc, uc.id';
  v_ids uuid[];
  v_n bigint;
begin
  perform set_config('work_mem', '32MB', true), set_config('jit', 'off', true);
  if v_order is null then
    perform wm.raise_err(400, 'invalid_request', 'Tri inconnu');
  end if;
  -- Jointure différée (D§7.3) : les ids de la page par l'index du tri, puis seulement ces lignes, leur carte et leurs étiquettes.
  -- Recherche : une seule lecture des copies pour la page et le total, strpos étant calculé sur chacune.
  execute format(case when nullif(btrim(p_q), '') is null
      then 'select array(select uc.id from public.user_cards uc where %s order by %s limit %s offset %s), null'
      else 'with uc as materialized (select id, snapshot_rarity, snapshot_title, snapshot_atk, snapshot_def, starred, obtained_at
          from public.user_cards uc where %s)
        select array(select uc.id from uc order by %s limit %s offset %s), (select count(*) from uc)' end,
    wm.collection_filter(p_uid, p_q, p_rarity, p_tag_id, p_untagged, p_wishlisted_by, p_owned_by), v_order, v_limit,
    v_limit * greatest(coalesce(p_page, 0), 0)::bigint)
  into v_ids, v_n;
  return jsonb_build_object('collection', (select coalesce(jsonb_agg(jsonb_build_object('id', uc.id, 'user_id', uc.user_id, 'card_id', uc.card_id,
        'card', jsonb_build_object('id', c.id, 'wikipedia_title', c.wikipedia_title, 'rarity', c.rarity, 'category', c.category, 'atk', c.atk,
          'def', c.def, 'image_url', c.image_url, 'hide_image', c.hide_image, 'nsfw_image', c.nsfw_image, 'wikipedia_url', c.wikipedia_url,
          'description', c.category, 'summary', c.summary),
        'snapshot_title', uc.snapshot_title, 'snapshot_rarity', uc.snapshot_rarity, 'snapshot_category', uc.snapshot_category,
        'snapshot_atk', uc.snapshot_atk, 'snapshot_def', uc.snapshot_def, 'is_shiny', uc.is_shiny, 'starred', uc.starred, 'count', uc.count,
        -- Étiquettes du lecteur seulement (RLS) : celles d'un autre joueur restent privées.
        'tags', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'color', t.color) order by t.name, t.id)
          from public.user_card_tags ut join public.tags t on t.id = ut.tag_id where ut.user_card_id = uc.id and t.user_id = p_uid), '[]'),
        'obtained_at', uc.obtained_at) order by p.ord), '[]')
      from unnest(v_ids) with ordinality p (id, ord) join public.user_cards uc on uc.id = p.id join public.cards c on c.id = uc.card_id),
    'total', coalesce(to_jsonb(v_n), wm.my_collection_stats(p_uid, p_q, p_rarity, p_tag_id, p_untagged, p_wishlisted_by, p_owned_by) -> 'total'),
    -- Les échanges d'un autre joueur ne regardent pas le lecteur.
    'pendingTradeCardIds', case when coalesce(p_owned_by, p_uid) = p_uid then wm.pending_trade_card_ids(p_uid) else '[]'::jsonb end);
end $$;

-- Redéfinie de 1810 : même signature, même réponse ; un parcours des copies au lieu d'un par rareté.
-- Collection d'un joueur par pseudo : items réduits (ni étiquettes ni favoris), rarityCounts en cartes uniques sur toute la collection.
-- Un profil privé s'ouvre aussi à ses amis (P21 c).
create or replace function wm.profile_collection(p_uid uuid, p_username text, p_page int default 0, p_q text default null,
  p_stats boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  p public.profiles;
  r jsonb;
begin
  select * into p from public.profiles where lower(username) = lower(p_username);
  if not found then
    perform wm.raise_err(404, null, 'Joueur introuvable');
  end if;
  if not p.is_public and p.id is distinct from p_uid and not wm.are_friends(p_uid, p.id) then
    perform wm.raise_err(403, 'FORBIDDEN', 'Ce profil est privé');
  end if;
  r := wm.my_collection(p.id, p_page, 50, 'rarity', p_q);
  return jsonb_build_object('collection', (select coalesce(jsonb_agg(jsonb_build_object('id', x -> 'id', 'card', x -> 'card', 'count', x -> 'count',
      'is_shiny', x -> 'is_shiny', 'snapshot_rarity', x -> 'snapshot_rarity') order by o), '[]')
      from jsonb_array_elements(r -> 'collection') with ordinality e (x, o)), 'total', r -> 'total')
    || case when p_stats then jsonb_build_object('rarityCounts', (select jsonb_object_agg(k, coalesce(x.n, 0)) from unnest(enum_range(null::public.rarity)) k
         left join (select uc.snapshot_rarity, count(distinct uc.card_id) n from public.user_cards uc where uc.user_id = p.id group by 1) x
         on x.snapshot_rarity = k))
       else '{}' end;
end $$;

-- Redéfinie de 1950 : même signature, même réponse, délai de 60 s de 1960 gardé (un create or replace sans lui l'effacerait).
-- File du générateur (C12) : remet d'abord en file, en une instruction triée par card_id, les cartes possédées (60) ou L, UR, SR (50, 40,
-- 30), à la plus haute de leurs priorités (une ligne par carte, PF18), sauf banque llm ou retrait ; puis rend au plus 1 500 cartes prêtes, en
-- priority desc, pageviews desc, card_id. Ni actor ni maintenance.
-- shortcut: 20 000 cartes par passage, les mieux placées, déjà en file comprises : queued de wm.health() ne montre donc que la tête du retard ;
-- à relever si 20 000 cartes échouent trois fois sans quitter la file.
create or replace function wm.quiz_next(p_limit int)
returns jsonb language plpgsql volatile security definer set search_path = '' set statement_timeout = '60s' as $$
begin
  -- La remise en file attend les insertions en vol de quiz_ensure.
  perform set_config('lock_timeout', '2s', true);
  insert into wm.quiz_queue (card_id, priority)
  select x.id, x.p from (
    select c.id, greatest(case when u.card_id is not null then 60 end, case c.rarity when 'L' then 50 when 'UR' then 40 when 'SR' then 30 end) p
    from public.cards c left join (select distinct card_id from public.user_cards) u on u.card_id = c.id
    where (c.rarity in ('L', 'UR', 'SR') or u.card_id is not null)
      and not exists (select from wm.card_quizzes q where q.card_id = c.id and q.source = 'llm')
      and not exists (select from wm.card_removals k where k.card_id = c.id)
    order by p desc, c.pageviews desc, c.id limit 20000) x
  order by x.id
  on conflict do nothing;
  -- Hors banque llm : l'instruction (2) de quiz_ensure, dont l'instantané précède le commit d'un quiz_store, attend la ligne que celui-ci
  -- supprime puis la recrée à 100.
  -- shortcut: cette ligne orpheline reste comptée par wm.health() jusqu'à l'effacement de la banque ; cas rare, un nettoyage au M6 si /admin/health la montre.
  return (select coalesce(jsonb_agg(jsonb_build_object('card_id', x.id, 'page_id', x.page_id, 'title', x.wikipedia_title,
      'category', x.category, 'summary', x.summary, 'rarity', x.rarity) order by x.priority desc, x.pageviews desc, x.id), '[]')
    from (select c.id, s.page_id, c.wikipedia_title, c.category, c.summary, c.rarity, f.priority, c.pageviews
      from wm.quiz_queue f
      join public.cards c on c.id = f.card_id
      left join wm.card_source s on s.card_id = c.id
      where f.attempts < 3 and f.next_try_at <= now()
        and not exists (select from wm.card_removals k where k.card_id = f.card_id)
        and not exists (select from wm.card_quizzes q where q.card_id = f.card_id and q.source = 'llm')
      order by f.priority desc, c.pageviews desc, c.id
      limit least(greatest(p_limit, 0), 1500)) x);
end $$;

-- Corps de 2060, plus p_uid : nul, tous les joueurs ; sinon la valeur de ce joueur, par ses index (son rang rendu ici est alors sans objet).
-- Pas de défaut à p_uid : la signature de 2060 reste, et ses appels ne sont pas ambigus quand la bascule rejoue toutes les migrations.
-- Agrégat unique des classements de joueurs (C12) : valeur et rang de chaque joueur à valeur > 0. Sert leaderboard_top (entries, steps),
-- leaderboard_value et leaderboard_me, qui ne peuvent donc pas diverger. Refus de board puis de période : 400.
-- G17 : tout joueur est classé, profil réservé aux amis compris. Une copie reçue par échange garde son obtained_at d'origine (M5b-13).
create or replace function wm.leaderboard_values(p_board text, p_period text, p_uid uuid)
returns table (user_id uuid, value bigint, rnk bigint) language plpgsql stable security definer set search_path = '' as $$
declare ws timestamptz := wm.week_start(now());
begin
  -- Plan refait à chaque appel : un plan générique ne sait pas si p_uid est posé.
  perform set_config('work_mem', '32MB', true), set_config('jit', 'off', true), set_config('plan_cache_mode', 'force_custom_plan', true);
  if p_board is null or p_board not in ('battles', 'collection', 'legendary') then
    perform wm.raise_err(400, 'invalid_request', 'Classement inconnu');
  end if;
  if p_period is null or p_period not in ('week', 'all') then
    perform wm.raise_err(400, 'invalid_request', 'Période inconnue');
  end if;
  return query
  select v.uid, v.n, rank() over (order by v.n desc)
  from (
    select b.uid, b.n from (
      select s.user_id uid, s.battles_won::bigint n from wm.user_stats s
        where p_board = 'battles' and p_period = 'all' and (p_uid is null or s.user_id = p_uid)
      union all
      select bt.winner_id, count(*) from public.battles bt
        where p_board = 'battles' and p_period = 'week' and bt.status = 'completed' and bt.updated_at >= ws and bt.winner_id is not null
          and (p_uid is null or bt.winner_id = p_uid)
        group by bt.winner_id
      union all
      select c.user_id, sum(c.copies) from wm.user_rarity_counts c
        where p_period = 'all' and (p_board = 'collection' or (p_board = 'legendary' and c.snapshot_rarity = 'L'))
          and (p_uid is null or c.user_id = p_uid)
        group by c.user_id
      union all
      select uc.user_id, sum(uc.count) from public.user_cards uc
        where p_period = 'week' and p_board <> 'battles' and uc.obtained_at >= ws and (p_board = 'collection' or uc.snapshot_rarity = 'L')
          and (p_uid is null or uc.user_id = p_uid)
        group by uc.user_id
    ) b where b.n > 0
  ) v;
end $$;

-- Redéfinie de 2060 : même signature, même réponse (leaderboard_me).
create or replace function wm.leaderboard_values(p_board text, p_period text)
returns table (user_id uuid, value bigint, rnk bigint) language sql stable security definer set search_path = '' as $$
  select * from wm.leaderboard_values(p_board, p_period, null)
$$;

-- Redéfinie de 2480 : même signature, même réponse, plus deux clés que lib/leaderboard-cache.ts lit et retire. steps : l'échelle [[valeur,
-- rang], …], valeurs décroissantes, finie par [0, nombre de classés + 1] ; le rang d'une valeur est celui du plus grand palier qu'elle atteint,
-- exact, égalités comprises. week_end (nul en « toujours ») : borne exclusive de la semaine, comme guild_leaderboard.
-- pro et guild des profils publics (le top est partagé par tous les lecteurs, en cache : aucune amitié n'y est lue), lus pour les seules
-- lignes du top (la ligne du profil passe la limite, wm.player_tags est appelée après).
create or replace function wm.leaderboard_top(p_board text, p_period text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_entries jsonb;
  v_steps jsonb;
begin
  with l as materialized (select * from wm.leaderboard_values(p_board, p_period, null)),
    cap as materialized (select (value ->> 'leaderboard')::int n from wm.config where key = 'list_caps')
  select (select coalesce(jsonb_agg(jsonb_build_object('rank', t.rnk, 'user_id', t.user_id, 'username', t.username, 'avatar_url', t.avatar_url,
      'value', t.value) || wm.player_tags(t.p, false) order by t.value desc, t.username, t.user_id), '[]')
    from (
      select l.user_id, l.value, l.rnk, p.username, p.avatar_url, p
      -- Profils des seuls premiers, égalités comprises : le pseudo départage après.
      from (select * from l order by value desc fetch first (select n from cap) rows with ties) l join public.profiles p on p.id = l.user_id
      order by l.value desc, p.username, l.user_id
      limit (select n from cap)
    ) t),
    (select jsonb_agg(jsonb_build_array(s.value, s.rnk) order by s.value desc)
      from (select distinct value, rnk from l union all select 0, count(*) + 1 from l) s)
  into v_entries, v_steps;
  return jsonb_build_object('board', p_board, 'period', p_period, 'entries', v_entries, 'steps', v_steps,
    'week_start', case when p_period = 'week' then wm.week_start(now()) end,
    'week_end', case when p_period = 'week' then (wm.week_start(now()) at time zone 'UTC' + interval '7 days') at time zone 'UTC' end);
end $$;

-- Valeur du lecteur, toujours fraîche, et ses défaites au classement des victoires (2470) : batailles finies (completed, toujours un gagnant)
-- perdues sur la même période ; nul (SQL NULL) à 0 (D-C14). Son rang se lit dans steps.
create or replace function wm.leaderboard_value(p_uid uuid, p_board text, p_period text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('value', l.value) || case when p_board = 'battles' then jsonb_build_object('losses', (
      select count(*) from public.battles b where b.status = 'completed' and p_uid in (b.challenger_id, b.opponent_id) and b.winner_id <> p_uid
        and (p_period = 'all' or b.updated_at >= wm.week_start(now())))) else '{}' end
  from wm.leaderboard_values(p_board, p_period, p_uid) l
  where l.user_id = p_uid
$$;

revoke all on schema wm from public, anon, authenticated;
grant usage on schema wm to service_role;
revoke all on all tables in schema wm from public, anon, authenticated;
revoke execute on all functions in schema wm from public, anon, authenticated;
grant execute on all functions in schema wm to service_role;
