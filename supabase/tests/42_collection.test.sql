-- Collection côté serveur (2410_wm_collection.sql, M6c Task 5b) : date de visite (collection_seen), compteur counts.collection de
-- nav_state, vue « Nouvelles » (my_collection_new), succès de collection les plus proches (collection_progress).
-- Une seule transaction pour tout le fichier (now() figé) : les copies sont datées par clock_timestamp() pour tomber entre deux visites.
-- check_invariants est global : chaque bloc ne crée que ses joueurs et ses cartes.

-- Exécute p_sql et renvoie le detail JSON de l'erreur P0001 levée (null si aucune) ; l'effet de p_sql n'est annulé que si p_sql lève.
create function pg_temp.err(p_sql text) returns jsonb language plpgsql as $$
declare d text; begin
  execute p_sql;
  return null;
exception when sqlstate 'P0001' then
  get stacked diagnostics d = pg_exception_detail;
  return d::jsonb;
end $$;

create function pg_temp.inv(p_label text) returns void language plpgsql as $$ begin
  assert wm.check_invariants() = '[]'::jsonb, p_label || ' : ' || wm.check_invariants()::text;
end $$;

-- Copie de p_card obtenue maintenant (wm.grant_copy, datée à l'horloge : now() est figé par la transaction).
create function pg_temp.give(p_uid uuid, p_card uuid) returns uuid language plpgsql as $$
declare k public.user_cards := wm.grant_copy(p_uid, p_card, false); begin
  update public.user_cards set obtained_at = clock_timestamp() where id = k.id;
  return k.id;
end $$;

create function pg_temp.n(p_uid uuid) returns int language sql as $$ select (wm.nav_state(p_uid) #>> '{counts,collection}')::int $$;
create function pg_temp.ids(r jsonb) returns text[] language sql as $$
  select coalesce(array_agg(e ->> 'id' order by o), '{}') from jsonb_array_elements(r -> 'collection') with ordinality x (e, o)
$$;

select pg_temp.inv('début de 42');

-- Rejeu de 2410, deux fois ; colonnes nulles sans défaut ; réglages des quatre fonctions ; lock_timeout avant le verrou de l'écriture.
\ir ../migrations/2410_wm_collection.sql
\ir ../migrations/2410_wm_collection.sql
do $$ begin
  assert (select string_agg(format('%s %s %s %s', column_name, udt_name, is_nullable, coalesce(column_default, '')), ', ' order by column_name)
    from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name like 'collection_seen%')
    = 'collection_seen_at timestamptz YES , collection_seen_prev_at timestamptz YES ', 'colonnes de profiles';
  assert (select array_agg(format('%s:%s:%s:%s', proname, prosecdef, provolatile, proconfig) order by proname)
    from pg_proc where pronamespace = 'wm'::regnamespace and proname in ('collection_seen', 'my_collection_new', 'collection_progress', 'nav_state'))
    = array['collection_progress:t:s:{"search_path=\"\""}', 'collection_seen:t:v:{"search_path=\"\""}',
      'my_collection_new:t:s:{"search_path=\"\""}', 'nav_state:t:s:{"search_path=\"\""}'], 'réglages des fonctions de 2410';
  assert tests.lock_timeout_violations(array['collection_seen']) is null, 'lock_timeout';
end $$;

-- Compteur et « Nouvelles » : joueur neuf, borne à 10, première visite, copie obtenue après, deuxième visite (avec clé rejouée), copie
-- obtenue après la deuxième visite (nouvelle aussi : depuis l'avant-dernière visite), pages ; profil d'un autre joueur intouché.
do $$ declare a uuid := tests.make_user('Col5bA'); b uuid := tests.make_user('Col5bB'); c uuid := tests.image_card('Collection 5b');
  k text := gen_random_uuid()::text; pb jsonb; s1 jsonb; s2 jsonb; r jsonb; x uuid; y uuid; begin
  assert pg_temp.n(a) = 0, 'joueur neuf sans copie';
  perform pg_temp.give(b, c);
  pb := (select to_jsonb(p) from public.profiles p where id = b);
  perform pg_temp.give(a, c) from generate_series(1, 12);
  assert pg_temp.n(a) = 10, 'borne à 10 : ' || pg_temp.n(a);
  -- Sans visite : toute la collection, mêmes clés et même ordre que my_collection triée par obtained_at.
  r := wm.my_collection_new(a);
  assert r = wm.my_collection(a, 0, 50, 'obtained_at') and r ->> 'total' = '12', 'nouvelles sans visite : ' || r::text;
  assert pg_temp.ids(r) = (select array_agg(id::text order by obtained_at desc, id) from public.user_cards where user_id = a), 'ordre';

  s1 := wm.collection_seen(a);
  assert (select array_agg(j order by j) from jsonb_object_keys(s1) j) = array['new_since', 'seen_at'] and s1 ->> 'new_since' is null, s1::text;
  assert (select collection_seen_at from public.profiles where id = a) = (s1 ->> 'seen_at')::timestamptz, 'seen_at écrit';
  assert pg_temp.n(a) = 0, 'première visite';
  x := pg_temp.give(a, c);
  assert pg_temp.n(a) = 1, 'copie obtenue après la visite';

  s2 := wm.collection_seen(a, k);
  assert s2 ->> 'new_since' = s1 ->> 'seen_at' and (s2 ->> 'seen_at')::timestamptz > (s1 ->> 'seen_at')::timestamptz, s2::text;
  r := wm.my_collection_new(a);
  assert pg_temp.ids(r) = array[x::text] and r ->> 'total' = '1', 'exactement la copie entre les deux visites : ' || r::text;
  assert pg_temp.n(a) = 0, 'deuxième visite';
  assert wm.collection_seen(a, k) = s2, 'même clé, même réponse';
  assert (select array[collection_seen_prev_at, collection_seen_at] from public.profiles where id = a)
    = array[(s1 ->> 'seen_at')::timestamptz, (s2 ->> 'seen_at')::timestamptz], 'rejeu sans écriture';

  y := pg_temp.give(a, c);
  assert pg_temp.n(a) = 1 and pg_temp.ids(wm.my_collection_new(a)) = array[y::text, x::text], 'copie après la deuxième visite';
  assert pg_temp.ids(wm.my_collection_new(a, 0, 1)) = array[y::text] and pg_temp.ids(wm.my_collection_new(a, 1, 1)) = array[x::text]
    and pg_temp.ids(wm.my_collection_new(a, 2, 1)) = '{}' and wm.my_collection_new(a, 2, 1) ->> 'total' = '2', 'pages de 1';

  assert (select to_jsonb(p) from public.profiles p where id = b) = pb and pg_temp.n(b) = 1, 'profil de b intouché';
  perform pg_temp.inv('nouvelles');
end $$;

-- Limite assumée (revue de la Task 5b, I1) : une copie reçue par échange ou par l'Entraide (wm.move_copies, en entier ou en partie) garde
-- l'obtained_at de son premier propriétaire ; obtenue avant les visites, elle n'est ni comptée ni « Nouvelle ».
do $$ declare a uuid := tests.make_user('Col5bRecoit'); b uuid := tests.make_user('Col5bDonne'); c uuid := tests.image_card('Collection 5b reçue');
  f uuid; h uuid; begin
  f := pg_temp.give(b, c);
  h := pg_temp.give(b, c);
  update public.user_cards set count = 2 where id = h;
  perform wm.collection_seen(a);
  perform wm.collection_seen(a);
  perform wm.move_copies(b, a, array[f, h], array[1, 1]);
  assert (select count(*) from public.user_cards where user_id = a) = 2 and (select count from public.user_cards where id = h) = 1, 'reçues';
  assert pg_temp.n(a) = 0 and pg_temp.ids(wm.my_collection_new(a)) = '{}' and wm.my_collection_new(a) ->> 'total' = '0',
    'reçues ni comptées ni nouvelles';
  perform pg_temp.inv('reçues');
end $$;

-- Refus de wm.actor, sans écriture : joueur suspendu (403), profil absent (401).
do $$ declare s uuid := tests.make_user('Col5bSusp'); d jsonb; begin
  insert into wm.sanctions (user_id, kind, reason, ends_at) values (s, 'suspension', 'test', now() + interval '1 hour');
  d := pg_temp.err(format('select wm.collection_seen(%L)', s));
  assert d ->> 'status' = '403' and (select collection_seen_at from public.profiles where id = s) is null, 'suspendu : ' || d::text;
  assert pg_temp.err(format('select wm.collection_seen(%L)', gen_random_uuid())) ->> 'status' = '401', 'profil absent';
end $$;

-- Progression : cards et distinct par achievement_value (deux copies d'une même carte : 2 et 1) ; six succès non débloqués des catégories
-- « Cartes et rareté » et « Collection », valeur bornée au seuil, triés par avancement puis seuil puis titre ; un succès débloqué en sort
-- (first_r : atteint, pas encore vérifié, 100 %).
do $$ declare u uuid := tests.make_user('Col5bProg'); c uuid := tests.image_card('Collection 5b progression'); r jsonb; e jsonb;
  want text[] := array['first_r', 'distinct_25', 'cards_50', 'cards_100', 'distinct_100', 'cards_250']; begin
  perform pg_temp.give(u, c) from generate_series(1, 2);
  r := wm.collection_progress(u);
  assert (select array_agg(j order by j) from jsonb_object_keys(r) j) = array['cards', 'distinct', 'next'], 'clés';
  assert (r ->> 'cards')::bigint = wm.achievement_value(u, 'cards_total') and (r ->> 'distinct')::bigint = wm.achievement_value(u, 'distinct_cards')
    and r ->> 'cards' = '2' and r ->> 'distinct' = '1', 'cards et distinct : ' || r::text;
  for e in select jsonb_array_elements(r -> 'next') loop
    assert (select array_agg(j order by j) from jsonb_object_keys(e) j) = array['achievement_id', 'metric', 'rarity', 'threshold', 'title', 'value'],
      e::text;
    assert (e ->> 'value')::bigint = (select least(wm.achievement_value(u, x.metric, x.rarity), x.threshold) from wm.achievement_rules x
      where x.achievement_id = (e ->> 'achievement_id')::uuid) and (e ->> 'value')::int <= (e ->> 'threshold')::int, 'valeur bornée : ' || e::text;
    assert (select a.category in ('Cartes et rareté', 'Collection') and a.title = e ->> 'title' from public.achievements a
      where a.id = (e ->> 'achievement_id')::uuid), 'catégorie et titre : ' || e::text;
  end loop;
  assert (select array_agg(t ->> 'achievement_id' order by o) from jsonb_array_elements(r -> 'next') with ordinality x (t, o))
    = (select array_agg(md5('wm-ach:' || w)::uuid::text order by o) from unnest(want) with ordinality w (w, o)), 'six plus proches : ' || r::text;
  assert (r -> 'next' -> 0 ->> 'rarity') = 'R' and (r -> 'next' -> 1 -> 'rarity') = 'null'::jsonb, 'rareté';
  -- Débloqués (réclamés ou non) : retirés. Sixième place : égalité 1/500 = 2/1000 départagée par le seuil (le titre la renverserait).
  insert into public.user_achievements (user_id, achievement_id) select u, md5('wm-ach:' || w)::uuid from unnest(want[1:2]) w;
  want := array['cards_50', 'cards_100', 'distinct_100', 'cards_250', 'cards_500', 'distinct_500'];
  r := wm.collection_progress(u);
  assert (select array_agg(t ->> 'achievement_id' order by o) from jsonb_array_elements(r -> 'next') with ordinality x (t, o))
    = (select array_agg(md5('wm-ach:' || w)::uuid::text order by o) from unnest(want) with ordinality w (w, o)),
    'succès débloqués retirés, égalité au seuil : ' || r::text;
  perform pg_temp.inv('progression');
end $$;

select pg_temp.inv('fin de 42');
