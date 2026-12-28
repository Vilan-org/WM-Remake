-- ADDITIVE : santé vue par le staff (M8, Task 4 ; D§7.12) — wm.staff_health, lue par /admin/health. wm.health() et /api/health ne changent
-- pas : leur JSON est public, ni les noms des tâches ni la taille de la base n'ont à en sortir. Idempotente.
-- Compatible pg-safeupdate (préchargé par le PostgREST hébergé, même dans les fonctions) : aucun DELETE/UPDATE ici.

-- wm.health(), plus : jobs, les tâches pg_cron par nom (« n° {jobid} » sans nom) avec leur dernier passage (cron.* par SQL dynamique, comme
-- wm.health ; [] sans pg_cron, nul si la lecture échoue ; last_at et last_status nuls sans passage gardé, wm.purge_cron_history efface à 24 h ;
-- last_at seul nul : passage sans heure, sa connexion n'a pas abouti) ; catalog_at, le dernier passage du catalogue ; db_bytes ; invariants, les
-- écarts de wm.check_invariants(), en dernier : le délai de la base ne coupe qu'eux.
create or replace function wm.staff_health(p_uid uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_jobs jsonb := '[]';
  v_out jsonb;
begin
  perform wm.staff_actor(p_uid);
  begin  -- to_regclass lève aussi (droit manquant sur le schéma cron) : dans le bloc
    if to_regclass('cron.job') is not null and to_regclass('cron.job_run_details') is not null then
      execute $q$
        select coalesce(jsonb_agg(jsonb_build_object('name', coalesce(j.jobname, 'n° ' || j.jobid), 'active', j.active,
          'last_at', coalesce(r.end_time, r.start_time), 'last_status', r.status) order by j.jobname), '[]')
        from cron.job j
        left join (select distinct on (jobid) * from cron.job_run_details order by jobid, runid desc) r on r.jobid = j.jobid
      $q$ into v_jobs;
    end if;
  exception when others then
    raise warning 'wm.staff_health : % %', sqlstate, sqlerrm;
    v_jobs := null;
  end;
  v_out := wm.health() || jsonb_build_object('jobs', v_jobs, 'catalog_at', (select max(finished_at) from wm.catalog_runs),
    'db_bytes', pg_database_size(current_database()));
  -- shortcut: calcul entier à chaque lecture, 7,5 s à 6 M de copies ; au-delà des 8 s de l'hébergeur, invariants nul : passer alors à un job qui garde son résultat.
  begin
    return v_out || jsonb_build_object('invariants', wm.check_invariants());
  exception when query_canceled then
    return v_out || '{"invariants": null}';
  end;
end $$;

revoke all on schema wm from public, anon, authenticated;
grant usage on schema wm to service_role;
revoke all on all tables in schema wm from public, anon, authenticated;
revoke execute on all functions in schema wm from public, anon, authenticated;
grant execute on all functions in schema wm to service_role;
