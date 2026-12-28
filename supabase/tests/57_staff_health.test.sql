-- Santé vue par le staff (2560_wm_staff_health.sql) : garde, clés, tâches pg_cron, dernier passage du catalogue, invariants cassés ou coupés
-- par le délai. Une seule transaction pour tout le fichier (now() figé) ; le rollback du banc défait tout, faux schéma cron compris.

-- Exécute p_sql et renvoie le detail JSON de l'erreur P0001 levée (null si aucune) ; l'effet de p_sql n'est annulé que si p_sql lève.
create function pg_temp.err(p_sql text) returns jsonb language plpgsql as $$
declare d text; begin
  execute p_sql;
  return null;
exception when sqlstate 'P0001' then
  get stacked diagnostics d = pg_exception_detail;
  return d::jsonb;
end $$;

-- Lue par un modérateur : les clés de wm.staff_health que wm.health n'a pas.
create function pg_temp.sante() returns jsonb language sql as $$
  select wm.staff_health(user_id) from wm.staff where user_id = (select id from public.profiles where username = 'SanteMo')
$$;

-- Garde : les deux refus de wm.staff_dashboard, joueur et staff sanctionné. Sans pg_cron ni passage du catalogue : wm.health(), plus quatre clés,
-- que la santé publique n'a pas.
do $$ declare pl uuid := tests.make_user('SantePl'); mo uuid := tests.make_user('SanteMo'); re uuid := tests.make_user('SanteRe'); u uuid; d jsonb; begin
  insert into wm.staff (user_id, role) values (mo, 'moderator'), (re, 'admin');
  insert into wm.sanctions (user_id, kind) values (re, 'ban');
  foreach u in array array[pl, re] loop
    d := pg_temp.err(format('select wm.staff_health(%L)', u));
    assert d ->> 'status' = '403' and d = pg_temp.err(format('select wm.staff_dashboard(%L)', u)), 'refus : ' || coalesce(d::text, 'aucun');
  end loop;
  delete from wm.catalog_runs where true;
  d := pg_temp.sante();
  assert d - array['jobs', 'catalog_at', 'db_bytes', 'invariants'] = wm.health(), 'clés de wm.health : ' || d::text;
  assert d @> '{"jobs": [], "catalog_at": null, "invariants": []}' and (d ->> 'db_bytes')::bigint > 1e6, d::text;
  assert not wm.health() ?| array['jobs', 'catalog_at', 'db_bytes', 'invariants'], 'santé publique : ' || wm.health()::text;
end $$;

-- Dernier passage du catalogue, quel que soit l'ordre des lignes.
insert into wm.catalog_runs (mode, finished_at, summary) values ('sample', now() - interval '3 days', '{}'), ('sample', now() - interval '40 days', '{}');
do $$ begin
  assert (pg_temp.sante() ->> 'catalog_at')::timestamptz = now() - interval '3 days', pg_temp.sante()::text;
end $$;

-- Faux pg_cron 1.6 (comme 27_market.test.sql). Par nom : dernier passage (runid), en échec après un succès ; en cours, sans fin ; aucun passage ;
-- tâche inactive ; passage sans heure, qui n'emprunte pas celle du précédent ; tâche sans nom, à la fin, dite par son numéro. Sans tâche : [].
-- Colonne renommée : jobs nul, le reste rendu.
create schema cron;
create table cron.job (jobid bigint, jobname text, schedule text, command text, active boolean);
create table cron.job_run_details (jobid bigint, runid bigint, status text, start_time timestamptz, end_time timestamptz);
do $$ begin
  assert pg_temp.sante() -> 'jobs' = '[]', 'pg_cron sans tâche : ' || pg_temp.sante()::text;
end $$;
insert into cron.job values (1, 'wm-settle', '10 seconds', '', true), (2, 'wm-purge', '7 * * * *', '', false), (3, 'wm-alerts', '10 seconds', '', true),
  (4, 'wm-neuve', '0 0 1 * *', '', true), (5, 'wm-coupee', '10 seconds', '', true), (6, null, '10 seconds', '', true);
insert into cron.job_run_details values
  (1, 9, 'failed', now() - interval '6 seconds', now() - interval '5 seconds'),
  (1, 2, 'succeeded', now() - interval '16 seconds', now() - interval '15 seconds'),
  (2, 3, 'succeeded', now() - interval '61 minutes', now() - interval '1 hour'),
  (3, 4, 'succeeded', now() - interval '12 seconds', now() - interval '11 seconds'),
  (3, 8, 'running', now() - interval '2 seconds', null),
  (5, 5, 'succeeded', now() - interval '6 minutes', now() - interval '6 minutes'),
  (5, 10, 'failed', null, null);
do $$ declare d jsonb := pg_temp.sante(); begin
  assert d -> 'jobs' = jsonb_build_array(
    jsonb_build_object('name', 'wm-alerts', 'active', true, 'last_at', now() - interval '2 seconds', 'last_status', 'running'),
    jsonb_build_object('name', 'wm-coupee', 'active', true, 'last_at', null, 'last_status', 'failed'),
    jsonb_build_object('name', 'wm-neuve', 'active', true, 'last_at', null, 'last_status', null),
    jsonb_build_object('name', 'wm-purge', 'active', false, 'last_at', now() - interval '1 hour', 'last_status', 'succeeded'),
    jsonb_build_object('name', 'wm-settle', 'active', true, 'last_at', now() - interval '5 seconds', 'last_status', 'failed'),
    jsonb_build_object('name', 'n° 6', 'active', true, 'last_at', null, 'last_status', null)), d::text;
  alter table cron.job rename column jobname to name;
  d := pg_temp.sante();
  assert d -> 'jobs' = 'null' and d -> 'invariants' = '[]' and d -> 'settle_lag_s' = '86400', 'lecture de cron en erreur : ' || d::text;
  alter table cron.job rename column name to jobname;
end $$;

-- Invariant cassé ici même (solde changé sans ligne au grand livre) : il ressort tel que check_invariants le rend.
savepoint casse;
do $$ declare u uuid := (select id from public.profiles where username = 'SantePl'); d jsonb; begin
  perform wm.wallet_apply(u, 5, 'test', 'test:sante');
  update public.profiles set wikibidous_balance = 4 where id = u;
  d := pg_temp.sante();
  assert d -> 'invariants' = jsonb_build_array(jsonb_build_object('check', 'ledger_balance', 'user_id', u, 'balance', 4, 'ledger_sum', 5,
    'discard_wb', 0)), d::text;
end $$;
rollback to savepoint casse;

-- Contrôle plus long que le délai de la base : coupé, invariants nul, tout le reste rendu.
savepoint lent;
create or replace function wm.check_invariants() returns jsonb language sql security definer set search_path = '' as $$ select '[]'::jsonb from pg_sleep(60) $$;
set local statement_timeout = '2s';
do $$ declare d jsonb := pg_temp.sante(); begin
  assert d -> 'invariants' = 'null' and d - array['jobs', 'catalog_at', 'db_bytes', 'invariants'] = wm.health()
    and jsonb_array_length(d -> 'jobs') = 6 and d ->> 'catalog_at' is not null, d::text;
end $$;
rollback to savepoint lent;
