-- Inventaire du catalogue, une ligne « nature|objet|définition » par objet, trié octet par octet : deux bases se comparent par diff.
-- Lecture seule ; PG16 et PG17. Rien n'est supposé présent : ni wm, ni auth.users, ni cron.job, ni storage.buckets.
--   psql "$URL" -XAtq -v schemas=public,wm -f migration/schema-diff.sql
\set ON_ERROR_STOP on
-- Noms toujours qualifiés, quel que soit le search_path de la base ou du rôle.
select set_config('search_path', '', false) \gset
-- Tables absentes de certaines bases : leur requête n'entre dans la suivante que si elles existent.
-- La RLS de pg_cron ne montre que ses propres jobs à un rôle ordinaire : lancer avec le rôle qui les a créés.
select case when to_regclass('cron.job') is null then '' else
    $q$union all select 'job', jobname, concat_ws(' ', schedule, case when active then 'actif' else 'inactif' end, command) from cron.job$q$ end as jobs,
  case when to_regclass('storage.buckets') is null then '' else
    $q$union all select 'bucket', id, concat_ws(' ', case when public then 'public' else 'privé' end, file_size_limit, allowed_mime_types::text)
      from storage.buckets$q$ end as buckets \gset

with ns as (select oid, nspname, nspowner, nspacl from pg_namespace where nspname = any (string_to_array(:'schemas', ','))),
rel as (select c.oid, c.oid::regclass::text as nom, c.relkind, c.relowner, c.relacl, c.relrowsecurity, c.relforcerowsecurity
  from pg_class c join ns on ns.oid = c.relnamespace),
fn as (select p.oid, p.oid::regprocedure::text as nom, p.prokind, p.proowner, p.proacl from pg_proc p join ns on ns.oid = p.pronamespace),
droits as (  -- un droit jamais modifié est nul au catalogue : acldefault le rend tel qu'il s'applique (EXECUTE à PUBLIC compris)
  select nspname::text as nom, coalesce(nspacl, acldefault('n', nspowner)) as acl from ns
  union all select nom, coalesce(relacl, acldefault(case relkind when 'S' then 's' else 'r' end::"char", relowner)) from rel
    where relkind in ('r', 'p', 'v', 'm', 'f', 'S')
  union all select rel.nom || '.' || quote_ident(a.attname), a.attacl from rel join pg_attribute a on a.attrelid = rel.oid
    where a.attacl is not null and not a.attisdropped
  union all select nom, coalesce(proacl, acldefault('f', proowner)) from fn),
inventaire (nature, objet, definition) as (
  select 'extension', e.extname::text, concat_ws(' ', e.extnamespace::regnamespace, e.extversion) from pg_extension e
  union all
  select 'type', t.oid::regtype::text, concat_ws(' ', t.typtype, format_type(nullif(t.typbasetype, 0), t.typtypmod),
      (select string_agg(quote_literal(v.enumlabel), ',' order by v.enumsortorder) from pg_enum v where v.enumtypid = t.oid))
    from pg_type t join ns on ns.oid = t.typnamespace
    where t.typtype in ('e', 'd') or t.typrelid in (select oid from rel where relkind = 'c')
  union all
  select 'colonne', rel.nom || '.' || quote_ident(a.attname), concat_ws(' ', format_type(a.atttypid, a.atttypmod),
      case when a.attnotnull then 'not null' end, case when a.attidentity <> '' then concat('identity ', a.attidentity) end,
      case when a.attgenerated <> '' then concat('generated ', a.attgenerated) end, 'default ' || pg_get_expr(d.adbin, d.adrelid))
    from rel join pg_attribute a on a.attrelid = rel.oid left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
    where rel.relkind in ('r', 'p', 'v', 'm', 'f', 'c') and a.attnum > 0 and not a.attisdropped
  union all
  select 'contrainte', concat_ws('.', nullif(k.conrelid, 0)::regclass, quote_ident(k.conname)), pg_get_constraintdef(k.oid)
    from pg_constraint k join ns on ns.oid = k.connamespace
  union all
  select 'index', rel.nom, pg_get_indexdef(i.indexrelid) || case when i.indisvalid then ' valide' else ' INVALIDE' end
    from pg_index i join rel on rel.oid = i.indexrelid
  union all
  select 'vue', rel.nom, concat_ws(' ', pg_get_viewdef(rel.oid), c.reloptions::text) from rel join pg_class c on c.oid = rel.oid where rel.relkind in ('v', 'm')
  union all
  select 'sequence', rel.nom, concat_ws(' ', s.seqtypid::regtype, 'start', s.seqstart, 'increment', s.seqincrement, 'min', s.seqmin, 'max', s.seqmax,
      'cache', s.seqcache, case when s.seqcycle then 'cycle' end)
    from pg_sequence s join rel on rel.oid = s.seqrelid
  union all
  select 'trigger', t.tgrelid::regclass || '.' || quote_ident(t.tgname),
      pg_get_triggerdef(t.oid) || case t.tgenabled when 'O' then '' when 'D' then ' DÉSACTIVÉ' else concat(' enable ', t.tgenabled) end
    from pg_trigger t
    where not t.tgisinternal and t.tgname <> 'wm_gel'
      and (t.tgrelid in (select oid from rel) or t.tgfoid in (select oid from fn) or t.tgrelid = to_regclass('auth.users'))
  union all
  select 'politique', rel.nom || '.' || quote_ident(p.polname), concat_ws(' ', case when p.polpermissive then 'permissive' else 'restrictive' end,
      p.polcmd, 'to', (select string_agg(case r when 0 then 'PUBLIC' else r::regrole::text end, ',' order by r::regrole::text collate "C")
        from unnest(p.polroles) r),
      'using ' || pg_get_expr(p.polqual, p.polrelid), 'with check ' || pg_get_expr(p.polwithcheck, p.polrelid))
    from pg_policy p join rel on rel.oid = p.polrelid
  union all
  select 'rls', nom, case when relrowsecurity then 'active' else 'inactive' end || case when relforcerowsecurity then ' forcée' else '' end
    from rel where relkind in ('r', 'p')
  union all  -- « * » : droit transmissible (with grant option)
  select 'droit', d.nom, string_agg(b.nom || '=' || a.privilege_type || case when a.is_grantable then '*' else '' end, ' '
      order by b.nom collate "C", a.privilege_type collate "C")
    from droits d, aclexplode(d.acl) a, lateral (select case a.grantee when 0 then 'PUBLIC' else a.grantee::regrole::text end as nom) b
    group by d.nom
  union all
  select 'fonction', nom, case prokind when 'a' then 'agrégat' else md5(replace(pg_get_functiondef(oid), E'\r', '')) end from fn
  :jobs
  :buckets
)
-- Une définition tient sur une ligne : fin de ligne en espace, \r ôté.
select format('%s|%s|%s', nature, objet, translate(definition, E'\n\r', ' ')) collate "C" as ligne from inventaire order by ligne;
