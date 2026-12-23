-- Révélation et vente enrichies (2420_wm_pack_extras.sql, M6c Task 18, O3) : vues et exemplaires possédés de chaque carte tirée (draw_cards,
-- donc open_pack, Pro du jour, paquets spéciaux et grâce), dernier paquet (pack_log écrit au tirage, last_pack), anti-snipe dans rules de
-- shop_state. Une seule transaction pour tout le fichier (now() figé) ; mini-catalogue créé ici (le catalogue d'essai n'est pas chargé), tirage forcé par
-- draw_weights (gratuit : C seule ; Pro et VIP : R seule) ; check_invariants est global : chaque bloc ne crée que ses joueurs.

create function pg_temp.inv(p_label text) returns void language plpgsql as $$ begin
  assert wm.check_invariants() = '[]'::jsonb, p_label || ' : ' || wm.check_invariants()::text;
end $$;

-- Joueur vérifié avec p_stock paquets.
create function pg_temp.player(p_name text, p_stock int default 1) returns uuid language plpgsql as $$
declare u uuid := tests.make_user(p_name); begin
  perform wm.set_human_verified(u);
  update public.profiles set packs_remaining = p_stock where id = u;
  return u;
end $$;

-- Exemplaires possédés de (carte, brillante).
create function pg_temp.owned(p_uid uuid, p_card uuid, p_shiny boolean) returns bigint language sql as $$
  select sum(count) from public.user_cards where user_id = p_uid and card_id = p_card and is_shiny = p_shiny
$$;

-- Ce que pack_log garde d'une carte tirée : sa carte, son titre et sa rareté figés, brillante, nouvelle (dans l'ordre de la révélation).
create function pg_temp.logged(p_cards jsonb) returns jsonb language sql as $$
  select coalesce(jsonb_agg(jsonb_build_object('card_id', x -> 'card_id', 'wikipedia_title', x -> 'wikipedia_title', 'rarity', x -> 'rarity',
    'is_shiny', x -> 'is_shiny', 'is_new', x -> 'is_new') order by i), '[]')
  from jsonb_array_elements(p_cards) with ordinality e (x, i)
$$;

select pg_temp.inv('début de 43');

-- Rejeu de 1200 puis 1500, qui définissent draw_cards, puis de 2420, deux fois (R-num, M5b-18 : l'ordre lexical redonne le corps de 2420,
-- que les blocs suivants exercent) : table (une ligne par joueur, partie avec le profil), trigger de la suppression, réglages des fonctions,
-- aucun droit hors service_role.
\ir ../migrations/1200_wm_packs.sql
\ir ../migrations/1500_wm_pool.sql
\ir ../migrations/2420_wm_pack_extras.sql
\ir ../migrations/2420_wm_pack_extras.sql
-- Puis 2440 (Task 20, O2), qui redéfinit draw_cards, battle_finish, grace_status, check_invariants et account_export (M5b-18).
\ir ../migrations/2440_wm_daily_quests.sql
-- Puis 2480 (Task 24, O9), qui redéfinit account_export (statistiques par membre) et guild_score_add (M5b-18).
\ir ../migrations/2480_wm_social_extras.sql
\ir ../migrations/2490_wm_profile_extras.sql
\ir ../migrations/2500_wm_presence.sql
\ir ../migrations/2530_wm_recent_day.sql
\ir ../migrations/2540_wm_m7_fixes.sql
do $$ begin
  assert (select string_agg(format('%s %s %s', column_name, udt_name, is_nullable), ', ' order by column_name)
    from information_schema.columns where table_schema = 'wm' and table_name = 'pack_log')
    = 'cards jsonb NO, opened_at timestamptz NO, user_id uuid NO', 'colonnes de pack_log';
  assert (select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'wm.pack_log'::regclass and contype = 'p') = 'PRIMARY KEY (user_id)',
    'une ligne par joueur';
  assert (select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'wm.pack_log'::regclass and contype = 'f')
    = 'FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE', 'partie avec le profil';
  assert (select array_agg(format('%s:%s:%s:%s', proname, prosecdef, provolatile, proconfig) order by proname)
    from pg_proc where pronamespace = 'wm'::regnamespace
      and proname in ('account_export', 'check_invariants', 'draw_cards', 'last_pack', 'pack_log_forget', 'shop_state'))
    = array['account_export:t:v:{"search_path=\"\""}', 'check_invariants:t:v:{"search_path=\"\""}', 'draw_cards:t:v:{"search_path=\"\""}',
      'last_pack:t:s:{"search_path=\"\""}', 'pack_log_forget:t:v:{"search_path=\"\""}', 'shop_state:t:s:{"search_path=\"\""}'],
    'réglages des fonctions de 2420';
  assert (select pg_get_triggerdef(oid) from pg_trigger where tgrelid = 'wm.deleted_accounts'::regclass and tgname = 'deleted_accounts_pack_log')
    = 'CREATE TRIGGER deleted_accounts_pack_log AFTER INSERT ON wm.deleted_accounts FOR EACH ROW EXECUTE FUNCTION wm.pack_log_forget()',
    'trigger de la suppression';
  assert not has_table_privilege('authenticated', 'wm.pack_log', 'select') and not has_table_privilege('anon', 'wm.pack_log', 'select')
    and not has_function_privilege('authenticated', 'wm.last_pack(uuid)', 'execute')
    and has_function_privilege('service_role', 'wm.last_pack(uuid)', 'execute'), 'droits';
end $$;

-- Mini-catalogue : une C à 42 vues, une R à image et 300 vues ; gratuit → C, Pro et VIP → R ; brillantes impossibles (scope L).
do $$ begin
  insert into public.cards (wikipedia_title, wikipedia_url, rarity, atk, def, category, summary, pageviews, image_url) values
    ('Extra C', 'https://fr.wikipedia.org/wiki/Extra_C', 'C', 10, 20, 'Essai', 'Résumé', 42, null),
    ('Extra R', 'https://fr.wikipedia.org/wiki/Extra_R', 'R', 30, 40, 'Essai', 'Résumé', 300, 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7');
  perform wm.rebuild_draw_pool();
  update wm.config set value = '{"free":{"C":1},"pro":{"R":1}}' where key = 'draw_weights';
  update wm.config set value = '0' where key = 'open_min_interval_s';
end $$;

-- Joueur sans paquet ouvert : last_pack → aucun paquet.
do $$ declare u uuid := pg_temp.player('Last0'); begin
  assert wm.last_pack(u) = '{"opened_at": null, "cards": []}'::jsonb, wm.last_pack(u)::text;
end $$;

-- open_pack (une copie de la C déjà là) : chaque carte porte pageviews (vues de la carte) et owned_copies (exemplaires après le paquet,
-- 1 + 5), les clés d'avant restent (dont owned_copies du paquet) ; pack_log = ce paquet, à now() ; last_pack le relit avec l'image et
-- les drapeaux de la carte ; clé rejouée → même corps, pack_log intact.
do $$ declare u uuid := pg_temp.player('Extra1', 3); c uuid := (select id from public.cards where wikipedia_title = 'Extra C');
  k text := gen_random_uuid()::text; r jsonb; again jsonb; l jsonb; begin
  perform wm.grant_copy(u, c, false);
  r := wm.open_pack(u, 'Europe/Paris', k);
  assert r ?& array['cards', 'packs_remaining', 'packs_last_regen_at', 'next_regen_at', 'owned_copies'], r::text;
  assert jsonb_array_length(r -> 'cards') = 5 and (select bool_and(x ->> 'card_id' = c::text and x -> 'pageviews' = '42'
      and x -> 'owned_copies' = '6' and x ->> 'is_new' = 'false' and x ?& array['id', 'user_card_id', 'card', 'snapshot_rarity', 'summary', 'description'])
    from jsonb_array_elements(r -> 'cards') x), 'cartes : ' || r::text;
  assert r -> 'owned_copies' = jsonb_build_array(jsonb_build_object('card_id', c, 'is_shiny', false, 'count', 6)), 'owned_copies du paquet';
  assert (select opened_at = now() and cards = pg_temp.logged(r -> 'cards') from wm.pack_log where user_id = u), 'pack_log';
  assert jsonb_array_length((select cards from wm.pack_log where user_id = u)) = 5, 'cinq cartes au journal';
  l := wm.last_pack(u);
  assert l = jsonb_build_object('opened_at', now(), 'cards', (select jsonb_agg(x || '{"image_url": null, "hide_image": false, "nsfw_image": false}'::jsonb
    order by i) from jsonb_array_elements(pg_temp.logged(r -> 'cards')) with ordinality e (x, i))), 'last_pack : ' || l::text;
  again := wm.open_pack(u, 'Europe/Paris', k);
  assert again = r and pg_temp.owned(u, c, false) = 6 and (select count(*) from wm.pack_log where user_id = u) = 1
    and wm.last_pack(u) = l, 'clé rejouée';
end $$;

-- Un paquet en remplace un autre ; nouvelle carte : la première nouvelle, les suivantes doublons, owned_copies = total après le paquet.
-- Pro du jour (VIP, R seule, 15 cartes), puis grâce (2 cartes), puis paquet spécial (1 carte) : mêmes clés, journal remplacé à chaque fois ;
-- image et drapeaux de last_pack relus de la carte (modération après le tirage).
do $$ declare u uuid := pg_temp.player('Extra2'); c uuid := (select id from public.cards where wikipedia_title = 'Extra C');
  rr uuid := (select id from public.cards where wikipedia_title = 'Extra R'); sp uuid; r jsonb; begin
  update public.profiles set is_vip = true where id = u;
  r := wm.pro_daily_claim(u, 'Europe/Paris');
  assert jsonb_array_length(r -> 'cards') = 15 and (select bool_and(x ->> 'card_id' = rr::text and x -> 'pageviews' = '300' and x -> 'owned_copies' = '15')
    from jsonb_array_elements(r -> 'cards') x), 'Pro du jour : ' || r::text;
  assert (select array_agg(x ->> 'is_new' order by i) from jsonb_array_elements(r -> 'cards') with ordinality e (x, i))
    = array['true'] || array_fill('false'::text, array[14]), 'nouvelle puis doublons';
  assert (select cards = pg_temp.logged(r -> 'cards') from wm.pack_log where user_id = u), 'journal du Pro du jour';
  update public.cards set nsfw_image = true, hide_image = true where id = rr;
  assert (select bool_and(x -> 'image_url' = to_jsonb((select image_url from public.cards where id = rr)) and x -> 'hide_image' = 'true'
      and x -> 'nsfw_image' = 'true' and x ->> 'wikipedia_title' = 'Extra R' and x ->> 'rarity' = 'R')
    from jsonb_array_elements(wm.last_pack(u) -> 'cards') x), 'drapeaux relus : ' || wm.last_pack(u)::text;
  update public.cards set nsfw_image = false, hide_image = false where id = rr;
  update public.profiles set is_vip = false where id = u;
  insert into wm.grace_grants (user_id, size) values (u, 2);
  r := wm.claim_grace(u);
  assert (select array_agg(format('%s:%s:%s', x -> 'pageviews', x -> 'owned_copies', x ->> 'is_new') order by i)
    from jsonb_array_elements(r -> 'cards') with ordinality e (x, i)) = array['42:2:true', '42:2:false'], 'grâce : ' || r::text;
  assert (select cards = pg_temp.logged(r -> 'cards') from wm.pack_log where user_id = u), 'journal de la grâce';
  insert into wm.special_packs (name, size) values ('Extra', 1) returning id into sp;
  r := wm.claim_special(u, sp);
  assert jsonb_array_length(r -> 'cards') = 1 and r #> '{cards,0,pageviews}' = '42' and r #> '{cards,0,owned_copies}' = '3', 'spécial : ' || r::text;
  assert (select cards = pg_temp.logged(r -> 'cards') from wm.pack_log where user_id = u) and jsonb_array_length(wm.last_pack(u) -> 'cards') = 1,
    'journal du paquet spécial';
  assert pg_temp.owned(u, c, false) = 3 and pg_temp.owned(u, rr, false) = 15, 'copies';
end $$;

-- Carte retirée du catalogue après le tirage (aucune clé sur pack_log) : last_pack la garde, sans image.
do $$ declare u uuid := pg_temp.player('Extra3'); x uuid; r jsonb; begin
  insert into public.cards (wikipedia_title, wikipedia_url, rarity, atk, def) values ('Extra X', 'https://fr.wikipedia.org/wiki/Extra_X', 'C', 1, 1)
  returning id into x;
  insert into wm.pack_log (user_id, opened_at, cards) values (u, now(), jsonb_build_array(jsonb_build_object('card_id', x, 'wikipedia_title',
    'Extra X', 'rarity', 'C', 'is_shiny', false, 'is_new', true)));
  delete from public.cards where id = x;
  r := wm.last_pack(u);
  assert r -> 'cards' = jsonb_build_array(jsonb_build_object('card_id', x, 'wikipedia_title', 'Extra X', 'rarity', 'C', 'is_shiny', false, 'is_new', true,
    'image_url', null, 'hide_image', false, 'nsfw_image', false)), r::text;
end $$;

-- shop_state : rules.antisnipe = antisnipe de wm.config (fenêtre et prolongation, en secondes), suit la config ; clés d'avant intactes.
do $$ declare u uuid := tests.make_user('Snipe1'); s jsonb; begin
  s := wm.shop_state(u);
  assert s -> 'rules' -> 'antisnipe' = '{"window_s": 10, "extend_s": 60}'::jsonb, s::text;
  assert (select array_agg(k order by k) from jsonb_object_keys(s -> 'rules') k) = array['antisnipe', 'battle_quota', 'max_concurrent_auctions',
    'pack_period_s', 'pack_size', 'pro_daily_size', 'sales_detail_days', 'wb_2500'], 'clés de rules';
  assert s ?& array['rules', 'me', 'purchase', 'maintenance', 'nav'] and s -> 'nav' ? 'counts', 'clés de shop_state';
  update wm.config set value = '{"window_s": 30, "extend_s": 120}' where key = 'antisnipe';
  assert wm.shop_state(u) #> '{rules,antisnipe}' = '{"window_s": 30, "extend_s": 120}'::jsonb, 'config relue';
  update wm.config set value = '{"window_s": 10, "extend_s": 60}' where key = 'antisnipe';
end $$;

-- Suppression du compte (G1, M6a) : la pierre tombale garde sa ligne profiles, la cascade ne joue pas ; le dernier paquet est effacé avec les
-- données propres (trigger sur wm.deleted_accounts), et check_invariants signale une pierre tombale qui le garderait (deleted_account,
-- pack_log). Export : le dernier paquet tel que stocké (last_pack ; null sans paquet).
do $$ declare u uuid := pg_temp.player('Extra4'); v uuid := pg_temp.player('Extra5'); r jsonb; x jsonb; begin
  assert wm.account_export(v) -> 'last_pack' = 'null', 'export sans paquet';
  r := wm.open_pack(u, 'Europe/Paris');
  x := wm.account_export(u);
  assert x -> 'last_pack' = (select to_jsonb(l) from wm.pack_log l where l.user_id = u) and x #> '{last_pack,cards}' = pg_temp.logged(r -> 'cards'),
    'export : ' || (x -> 'last_pack')::text;
  perform wm.account_delete(u, 'Extra4');
  assert not exists (select from wm.pack_log where user_id = u), 'dernier paquet gardé par la pierre tombale';
  assert wm.last_pack(u) = '{"opened_at": null, "cards": []}'::jsonb, 'last_pack après la suppression';
  perform pg_temp.inv('après la suppression');
  insert into wm.pack_log (user_id, opened_at, cards) values (u, now(), '[]');
  assert wm.check_invariants() = jsonb_build_array(jsonb_build_object('check', 'deleted_account', 'user_id', u, 'problem', 'pack_log')),
    'pierre tombale avec un dernier paquet : ' || wm.check_invariants()::text;
  delete from wm.pack_log where user_id = u;
end $$;

select pg_temp.inv('fin de 43');
