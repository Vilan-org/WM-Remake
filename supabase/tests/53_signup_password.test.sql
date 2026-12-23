-- Mot de passe d'un compte (2520_wm_signup_password.sql, M6c Task 27b) : confirmer une adresse par un courriel vide le mot de passe posé
-- avant ; un compte créé confirmé, déjà confirmé ou qui change d'adresse garde le sien. Le même parcours par le vrai GoTrue :
-- contract/spec/auth.ts. Une seule transaction pour tout le fichier.

create function pg_temp.inv(p_label text) returns void language plpgsql as $$ begin
  assert wm.check_invariants() = '[]'::jsonb, p_label || ' : ' || wm.check_invariants()::text;
end $$;

-- Compte en attente tel que GoTrue l'écrit, avec un mot de passe ; aucun courriel encore envoyé.
create function pg_temp.pending(p_username text) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid(); begin
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, created_at, updated_at, raw_user_meta_data,
    confirmation_token, recovery_token, email_change_token_new, email_change)
  values ('00000000-0000-0000-0000-000000000000', v, 'authenticated', 'authenticated', v || '@test.local', 'avant', now(), now(),
    jsonb_build_object('username', p_username, 'age_confirmed', true, 'terms_version', 'test'), '', '', '', '');
  return v;
end $$;

-- Écriture de GoTrue à la confirmation (User.Confirm : ces deux colonnes seulement).
create function pg_temp.confirm(p_uid uuid) returns void language sql as $$
  update auth.users set confirmation_token = '', email_confirmed_at = now() where id = p_uid $$;

create function pg_temp.pwd(p_uid uuid) returns text language sql as $$
  select coalesce(encrypted_password, 'aucun') from auth.users where id = p_uid $$;

-- Rejeu de 2520 deux fois (M5b-18, R-num : fonction et trigger neufs) ; réglages, aucun droit hors service_role, un seul trigger.
\ir ../migrations/2520_wm_signup_password.sql
\ir ../migrations/2520_wm_signup_password.sql
do $$ begin
  assert (select prosecdef and proconfig = array['search_path=""'] from pg_proc where oid = 'wm.email_confirmed()'::regprocedure), 'réglages';
  assert not has_function_privilege('anon', 'wm.email_confirmed()', 'execute')
    and not has_function_privilege('authenticated', 'wm.email_confirmed()', 'execute'), 'droits';
  assert (select array_agg(tgname::text order by tgname) from pg_trigger where tgrelid = 'auth.users'::regclass and tgname like 'wm\_%')
    = array['wm_on_auth_email_confirmed', 'wm_on_auth_user_created'], 'triggers';
end $$;

-- Code d'inscription, ou lien de mot de passe demandé par un compte en attente : mot de passe gardé jusqu'à la confirmation, vidé par elle ;
-- celui qu'enregistre ensuite la personne reste, même si la date de confirmation est réécrite.
do $$ declare
  col text;
  u uuid;
begin
  foreach col in array array['confirmation_sent_at', 'recovery_sent_at'] loop
    u := pg_temp.pending('Pwd_' || left(col, 8));
    execute format('update auth.users set %I = now() where id = %L', col, u);
    assert pg_temp.pwd(u) = 'avant', col || ' : en attente';
    perform pg_temp.confirm(u);
    assert pg_temp.pwd(u) = 'aucun', col || ' : confirmé';
    assert (select email_confirmed_at is not null from auth.users where id = u), col || ' : confirmation écrite';
    update auth.users set encrypted_password = 'choisi' where id = u;
    perform pg_temp.confirm(u);
    assert pg_temp.pwd(u) = 'choisi', col || ' : déjà confirmé';
  end loop;
end $$;

-- Aucun courriel : créé puis confirmé par l'API admin, ou inséré confirmé (import du M7, tests.make_user) ; puis changement d'adresse.
do $$ declare
  a uuid := pg_temp.pending('Pwd_admin');
  i uuid := tests.make_user('Pwd_import');
  u uuid;
begin
  perform pg_temp.confirm(a);
  update auth.users set encrypted_password = 'avant' where id = i;
  foreach u in array array[a, i] loop
    assert pg_temp.pwd(u) = 'avant', 'créé confirmé';
    update auth.users set email_change = 'n-' || email, email_change_sent_at = now(), confirmation_sent_at = now() where id = u;
    update auth.users set email = email_change, email_change = '', email_confirmed_at = now() where id = u;
    assert pg_temp.pwd(u) = 'avant', 'changement d''adresse';
  end loop;
end $$;

select pg_temp.inv('fin de 53');
