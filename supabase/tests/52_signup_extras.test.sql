-- Inscription et pages publiques (2510_wm_signup_extras.sql, M6c Task 27, O11, Q22) : réserve par défaut (pack_cap_default, égale au
-- défaut de public.profiles.pack_cap) ; règles chiffrées des pages publiques (wm.public_rules : liste blanche de wm.config, nombre de
-- succès, trois succès de démonstration) ; « Changer d'adresse » (wm.signup_release) : un compte jamais confirmé, prouvé par sa clé, est
-- supprimé par account_delete (pierre tombale, pseudo rendu) ; un autre inscrit ne prend le pseudo qu'après la libération (course réelle :
-- 52_signup_extras_concurrency.test.sh). Une seule transaction pour tout le fichier.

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

-- Inscription telle que GoTrue l'écrit, non confirmée, avec l'empreinte de la clé du formulaire (p_key null : sans empreinte).
create function pg_temp.signup(p_username text, p_email text, p_key text) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid(); begin
  insert into auth.users (instance_id, id, aud, role, email, created_at, updated_at, raw_user_meta_data,
    confirmation_token, recovery_token, email_change_token_new, email_change)
  values ('00000000-0000-0000-0000-000000000000', v, 'authenticated', 'authenticated', p_email, now(), now(),
    jsonb_strip_nulls(jsonb_build_object('username', p_username, 'age_confirmed', true, 'terms_version', 'test',
      'release_hash', encode(sha256(convert_to(p_key, 'UTF8')), 'hex'))), '', '', '', '');
  return v;
end $$;

create function pg_temp.release(p_uid uuid, p_key text) returns jsonb language sql as $$ select wm.signup_release(p_uid, p_key) $$;

-- Pseudo pris : le refus du trigger d'inscription, au format de wm.raise_err ; libre, l'inscription d'essai passe et reste.
create function pg_temp.taken(p_username text) returns boolean language sql as $$
  select coalesce(pg_temp.err(format('select pg_temp.signup(%L, %L, null)', p_username, gen_random_uuid() || '@test.local')) ->> 'code'
    = 'username_taken', false)
$$;

do $$ begin
  assert (select count(*) from public.profiles) = 0, 'base sans joueur';
end $$;
select pg_temp.inv('début de 52');

-- Rejeu de 2510 deux fois (M5b-18, R-num : fonctions neuves). Réglages, aucun droit hors service_role, valeur de la réserve.
\ir ../migrations/2510_wm_signup_extras.sql
\ir ../migrations/2510_wm_signup_extras.sql
do $$ begin
  assert (select array_agg(format('%s:%s:%s', proname, prosecdef, provolatile) order by proname)
    from pg_proc where pronamespace = 'wm'::regnamespace and proname in ('public_rules', 'signup_release')
      and proconfig = array['search_path=""']) = array['public_rules:t:s', 'signup_release:t:v'], 'réglages des fonctions';
  assert not exists (select from pg_proc p where p.pronamespace = 'wm'::regnamespace and p.proname in ('public_rules', 'signup_release')
    and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))), 'droits';
  -- « ne change rien » : la valeur montrée par l'accueil est la réserve donnée à un nouveau compte.
  assert (select value from wm.config where key = 'pack_cap_default') = '10'::jsonb, 'pack_cap_default';
  assert (select column_default from information_schema.columns where table_schema = 'public' and table_name = 'profiles'
    and column_name = 'pack_cap') = (select value #>> '{}' from wm.config where key = 'pack_cap_default'), 'égale au défaut de pack_cap';
end $$;

-- public_rules : la liste blanche seule (ni maintenance ni poids de tirage), 51 succès, les trois de la démonstration ; une valeur changée
-- est relue.
do $$ declare r jsonb := wm.public_rules(); begin
  assert (select array_agg(k order by k) from jsonb_object_keys(r) k) = array['achievements', 'config', 'demo'], r::text;
  assert (select array_agg(k order by k) from jsonb_object_keys(r -> 'config') k)
    = array['battle', 'guild', 'pack_cap_default', 'pack_period_s', 'pack_size'], (r -> 'config')::text;
  assert r #> '{config,pack_size}' = '5' and r #> '{config,pack_period_s,free}' = '600' and r #> '{config,pack_cap_default}' = '10'
    and r #> '{config,battle,quota_free}' = '3' and r #> '{config,guild,donations_per_day}' = '1', (r -> 'config')::text;
  assert r -> 'achievements' = '51' and (r ->> 'achievements')::int = (select count(*) from wm.achievement_rules), r ->> 'achievements';
  assert r -> 'demo' = '{"first_l": {"title": "Légendaire !", "reward": 75, "threshold": 1, "description": "Obtiens ta première carte légendaire."},
    "wins_5": {"title": "Combattant", "reward": 50, "threshold": 5, "description": "Gagne 5 batailles."},
    "cards_250": {"title": "Collectionneur", "reward": 25, "threshold": 250, "description": "Possède 250 cartes."}}'::jsonb, (r -> 'demo')::text;
  update wm.config set value = '7' where key = 'pack_size';
  assert wm.public_rules() #> '{config,pack_size}' = '7', 'relue';
  update wm.config set value = '5' where key = 'pack_size';
end $$;

-- Changer d'adresse : le compte en attente tient le pseudo ; clé fausse, absente, compte inconnu ou confirmé → released faux, rien ne
-- change ; bonne clé → pierre tombale (account_delete), pseudo libre, auth_done_at nul jusqu'à la suppression GoTrue (route).
do $$ declare
  k text := repeat('ab', 32);
  u uuid := pg_temp.signup('Rel_Owner', 'rel-a@test.local', k);
  c uuid := pg_temp.signup('Rel_Done', 'rel-c@test.local', k);
  r jsonb;
begin
  assert pg_temp.taken('rel_owner'), 'en attente : pseudo pris (autre casse)';
  assert pg_temp.release(u, repeat('cd', 32)) = '{"released": false}', 'clé fausse';
  assert pg_temp.release(u, null) = '{"released": false}', 'clé absente';
  assert pg_temp.release(gen_random_uuid(), k) = '{"released": false}', 'compte inconnu';
  update auth.users set email_confirmed_at = now() where id = c;
  assert pg_temp.release(c, k) = '{"released": false}', 'compte confirmé';
  assert not exists (select from wm.deleted_accounts where user_id in (u, c))
    and (select string_agg(username, ',' order by username) from public.profiles where id in (u, c)) = 'Rel_Done,Rel_Owner', 'rien de changé';

  r := pg_temp.release(u, k);
  assert r = jsonb_build_object('released', true, 'user_id', u), r::text;
  assert (select username from public.profiles where id = u) = 'Joueur supprimé ' || substr(md5(u::text), 1, 8), 'pierre tombale';
  assert (select auth_done_at is null from wm.deleted_accounts where user_id = u), 'GoTrue à faire';
  assert not pg_temp.taken('Rel_Owner'), 'pseudo rendu';
  -- Rejouée avant la suppression GoTrue : même réponse, rien de plus ; après (métadonnées vidées, compte marqué) : released faux.
  assert pg_temp.release(u, k) = r, 'rejouée';
  update auth.users set deleted_at = now(), raw_user_meta_data = '{}' where id = u;
  assert pg_temp.release(u, k) = '{"released": false}', 'après GoTrue';
  perform pg_temp.inv('libération');
end $$;

-- Q22 : après la libération, le premier inscrit prend le pseudo ; la nouvelle inscription du propriétaire (autre adresse) est refusée
-- comme toute autre, et l'inverse.
do $$ declare
  k text := repeat('0f', 32);
  u uuid := pg_temp.signup('Rel_Race', 'rel-r@test.local', k);
  v uuid;
begin
  perform pg_temp.release(u, k);
  v := pg_temp.signup('rel_race', 'rel-other@test.local', null);
  assert (select username from public.profiles where id = v) = 'rel_race', 'autre inscrit';
  assert pg_temp.taken('Rel_Race'), 'propriétaire refusé ensuite';
  assert (select count(*) from public.profiles where lower(username) = 'rel_race') = 1, 'un seul profil';
end $$;

-- Une erreur d'account_delete autre que la pierre tombale relue (maintenance : 503) passe telle quelle, sans rien écrire.
do $$ declare
  k text := repeat('77', 32);
  u uuid := pg_temp.signup('Rel_Maint', 'rel-m@test.local', k);
begin
  update wm.config set value = 'true' where key = 'maintenance';
  assert pg_temp.err(format('select pg_temp.release(%L, %L)', u, k)) ->> 'code' = 'maintenance', 'maintenance';
  update wm.config set value = 'false' where key = 'maintenance';
  assert not exists (select from wm.deleted_accounts where user_id = u) and pg_temp.taken('Rel_Maint'), 'rien d''écrit';
end $$;

-- Adresse bannie (report G1) : la sanction reportée n'empêche pas la libération ; l'empreinte reste dans wm.banned_emails.
do $$ declare
  k text := repeat('99', 32);
  u uuid;
begin
  insert into wm.banned_emails (email_hash, user_id) values (wm.email_hash('rel-ban@test.local'), gen_random_uuid());
  u := pg_temp.signup('Rel_Ban', 'rel-ban@test.local', k);
  assert exists (select from wm.sanctions where user_id = u and kind = 'ban'), 'ban reporté';
  assert pg_temp.release(u, k) ->> 'released' = 'true', 'libéré';
  assert (select count(*) from wm.banned_emails where email_hash = wm.email_hash('rel-ban@test.local')) = 1, 'empreinte gardée';
end $$;

select pg_temp.inv('fin de 52');
