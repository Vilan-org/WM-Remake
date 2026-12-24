-- Gel (mode=on) et dégel (mode=off) des écritures de public pour anon, authenticated et PUBLIC, donc pour le navigateur et l'API directe.
-- service_role écrit toujours : l'ancienne app est mise en maintenance de son côté, la nôtre par cutover.sh.
--   psql "$URL" -XAtq -v mode=on|off -f migration/freeze.sql
-- on   sauve puis retire les droits, ferme les comptes (trigger wm_gel) et relève ses triggers sur eux, une transaction. S'il reste des enchères
--      échues, que son régleur doit finir, les imprime ; sinon sauve puis coupe ses jobs, pas les nôtres, et imprime les sessions de ceux qui
--      tournent encore. Rien d'imprimé : le gel est complet (gel.complet) ; sinon il est inachevé, relancer. Se relance pendant le gel sans
--      toucher à la sauvegarde ; après un dégel, ouvre un gel neuf, mais garde le relevé de ses jobs et de ses triggers tant que cutover.sh ne
--      les lui a pas rendus.
-- off  une transaction : corrections.sql défait si retour a été joué, fins des enchères repoussées de la durée du gel, droits reposés depuis la
--      sauvegarde, comptes rouverts. Sans effet sur un gel déjà clos. Seul endroit qui repousse les fins et rend les droits, au GO comme au NO-GO.
\set ON_ERROR_STOP on
select :'mode'::boolean as gel, to_regclass('cron.job') is not null as cron \gset
begin;
\if :gel
-- Noms toujours qualifiés dans la sauvegarde. Pas au dégel : ses triggers, qui partent alors, peuvent compter sur le chemin ordinaire.
set search_path = '';
create schema if not exists wm_migration;
-- reference : le fichier d'« empreinte avant » (cutover.sh), une fois par gel.
create table if not exists wm_migration.gel (debut timestamptz not null, fin timestamptz, retour timestamptz, complet timestamptz, reference text);
-- À service_role, un droit donné par le gel et que le dégel retire ; aux autres, un droit retiré et que le dégel rend.
create table if not exists wm_migration.droits (nature text not null, objet text not null, colonne text, beneficiaire text not null,
  privilege text not null, transmissible boolean not null);
create table if not exists wm_migration.jobs (jobid bigint primary key, active boolean not null);
create table if not exists wm_migration.fins (auction_id uuid not null, avant timestamptz not null, apres timestamptz not null);
create table if not exists wm_migration.declencheurs (objet text, nom text, definition text not null, primary key (objet, nom));
lock table wm_migration.gel in share row exclusive mode;
select not exists (select from wm_migration.gel where fin is null) as neuf \gset
\if :neuf
truncate wm_migration.gel, wm_migration.droits, wm_migration.fins;
insert into wm_migration.gel (debut) values (now());
-- Celles d'un essai précédent : défaites, ou gardées après un GO. Ce gel n'a pas à y revenir.
drop table if exists wm_migration.corrections;
\endif

-- Les triggers que le contrôle (trigger_etranger) fait retirer sous le gel ; rollback-escrow.sql les remet. Déjà retiré : la ligne reste.
insert into wm_migration.declencheurs (objet, nom, definition)
select t.tgrelid::regclass::text, t.tgname, pg_get_triggerdef(t.oid) from pg_trigger t join pg_proc f on f.oid = t.tgfoid
where t.tgrelid in ('auth.users'::regclass, 'public.profiles'::regclass) and not t.tgisinternal and t.tgenabled <> 'D'
  and f.pronamespace::regnamespace::text not in ('wm', 'wm_migration')
on conflict (objet, nom) do update set definition = excluded.definition;

-- Droits d'écriture tenus en ce moment. Un droit jamais modifié est nul au catalogue : EXECUTE à PUBLIC, pour une fonction. Celles qu'appelle une
-- politique restent permises : sans elles, la lecture échouerait. Celles que ces fonctions appellent à leur tour ne se voient pas au catalogue.
create temp view tenus as
select nature, objet, colonne, case a.grantee when 0 then 'PUBLIC' else a.grantee::regrole::text end as beneficiaire,
  a.privilege_type as privilege, a.is_grantable as transmissible
from (select case relkind when 'S' then 'sequence' else 'table' end, oid::regclass::text, null, relacl from pg_class
    where relnamespace = 'public'::regnamespace
  union all select 'table', attrelid::regclass::text, quote_ident(attname), attacl from pg_attribute join pg_class c on c.oid = attrelid
    where relnamespace = 'public'::regnamespace and not attisdropped
  union all select 'routine', p.oid::regprocedure::text, null, coalesce(proacl, acldefault('f', proowner)) from pg_proc p
    where pronamespace = 'public'::regnamespace and not exists (select from pg_depend d
      where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e'
        or d.refclassid = 'pg_proc'::regclass and d.refobjid = p.oid and d.classid = 'pg_policy'::regclass)
) o (nature, objet, colonne, acl), aclexplode(o.acl) a
where a.privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'EXECUTE')
  and (a.grantee = 0 or a.grantee::regrole::text in ('anon', 'authenticated', 'service_role'));
insert into wm_migration.droits (nature, objet, colonne, beneficiaire, privilege, transmissible)
select nature, objet, colonne, beneficiaire, privilege, transmissible from tenus where beneficiaire <> 'service_role'
union all
-- Ce que service_role ne tenait que de PUBLIC.
select nature, objet, colonne, 'service_role', privilege, false from tenus t where beneficiaire = 'PUBLIC' and not exists (select from tenus s
  where s.beneficiaire = 'service_role' and (s.nature, s.objet, s.colonne, s.privilege) is not distinct from (t.nature, t.objet, t.colonne, t.privilege));
\else
select fin is not null as clos, retour is not null and to_regclass('wm_migration.corrections') is not null as defaire
from wm_migration.gel for update \gset
\if :clos
\quit
\endif
\if :defaire
update public.battles b set status = c.avant::public.battle_status from wm_migration.corrections c where c.quoi = 'bataille_ouverte' and c.ref = b.id;
update public.battles b set game_state = jsonb_set(b.game_state, '{guildPoints}', c.avant::jsonb) from wm_migration.corrections c
where c.quoi = 'points_illisibles' and c.ref = b.id;
truncate wm_migration.corrections;
\endif
-- L'auto-jointure rend l'ancienne valeur.
with f as (update public.auctions a set end_at = o.end_at + (now() - g.debut) from public.auctions o, wm_migration.gel g
  where o.id = a.id and a.status = 'active' returning a.id, o.end_at as avant, a.end_at as apres)
insert into wm_migration.fins (auction_id, avant, apres) select id, avant, apres from f;
\endif

select format('%s %s%s on %s %s %s %s%s', case when retirer then 'revoke' else 'grant' end, privilege, ' (' || colonne || ')', nature, objet,
  case when retirer then 'from' else 'to' end, beneficiaire, case when transmissible and not retirer then ' with grant option' end)
from (select *, (beneficiaire <> 'service_role') = :'gel' as retirer from wm_migration.droits) d \gexec

\if :gel
-- Un droit donné par un autre que le propriétaire survit à revoke, sans erreur.
do $$ declare reste text := (select string_agg(concat_ws(' ', privilege, objet, colonne, beneficiaire), ', ') from tenus
  where beneficiaire <> 'service_role'); begin
  if reste is not null then
    raise exception 'refus : gel incomplet, droits à retirer à la main : %', reste;
  end if;
end $$;
-- Le service des comptes écrit avec son propre rôle : une inscription ou un courriel confirmé pendant la fenêtre donnerait NO-GO. Une connexion et
-- l'ouverture d'un lien de mot de passe oublié n'écrivent aucune de ces colonnes ; choisir le nouveau, si. Refusé, mais le lien a déjà servi : en
-- demander un autre après le dégel.
create or replace function wm_migration.comptes_fermes() returns trigger language plpgsql as $$ begin
  raise exception 'bascule en cours : comptes fermés jusqu''au dégel';
end $$;
create or replace trigger wm_gel before insert or delete or update of id, email, encrypted_password, email_confirmed_at, banned_until on auth.users
  for each statement execute function wm_migration.comptes_fermes();
\else
drop trigger if exists wm_gel on auth.users;
update wm_migration.gel set fin = now() where true;
\endif
commit;

\if :gel
-- Relancé une fois complet, ou ses jobs coupés, ce qui a fini depuis attend le dégel.
select complet is null and not exists (select from wm_migration.jobs)
  and exists (select from public.auctions where status = 'active' and end_at <= now()) as echues from wm_migration.gel \gset
\if :echues
select 'enchère échue encore active : ' || id from public.auctions where status = 'active' and end_at <= now() order by id;
\else
\if :cron
begin;
insert into wm_migration.jobs (jobid, active) select jobid, active from cron.job where (jobname like 'wm-%') is not true on conflict do nothing;
select cron.alter_job(jobid, active := false) from cron.job j join wm_migration.jobs using (jobid) where j.active \g /dev/null
commit;
\endif
-- Coupé en route, un job est « failed » au journal de pg_cron, mais sa session finit et valide : le gel n'est complet qu'après elle.
with sessions as (select pid from pg_stat_activity
    where datname = current_database() and state = 'active' and 'pg_cron' in (application_name, backend_type)),
  fini as (update wm_migration.gel set complet = now() where complet is null and not exists (select from sessions))
select 'job encore en cours : session ' || pid from sessions order by pid;
\endif
\endif
