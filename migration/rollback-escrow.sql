-- Retour arrière : notre app cesse d'écrire, et la base reprend la forme de l'original, avant le GO comme après. wm reste en place, sans effet. Les
-- droits, les fins d'enchères et les corrections reviennent au dégel (freeze.sql), ses jobs à l'étape jobs de cutover.sh.
--   psql "$URL" -XAtq -v forme=supprimee|marquee -v reserve=debit|blocage [-v marque=<colonne de user_cards>] -f migration/rollback-escrow.sql
-- Un gel, même clos, doit exister. Déjà joué pour ce gel : sans effet, sauf si ce gel a été relancé depuis, et avec lui le relevé de ses triggers.
-- Se joue à tout moment, migrations absentes ou interrompues comprises.
-- « sequestre » : le premier rattrapage a eu lieu. Avant lui, rien à rendre, et une « marque » donnée par erreur effacerait celles des joueurs.
\set ON_ERROR_STOP on
select retour is not null and not exists (select from wm_migration.declencheurs) as joue, to_regnamespace('wm') is not null as wm,
  to_regclass('wm_migration.succes') is not null as migre,
  to_regclass('wm_migration.choix') is not null as sequestre, to_regclass('wm_migration.liens') is not null as liens,
  to_regclass('cron.job') is not null as cron, :'forme' = 'marquee' as marquee, :'reserve' = 'blocage' as blocage from wm_migration.gel \gset
\if :joue
\quit
\endif

-- Validé à part : wm.actor (2200) refuse désormais toute écriture des joueurs. Retirés et non coupés : cron.schedule (9000) ne rallume pas un job.
\if :wm
update wm.config set value = 'true' where key = 'maintenance';
\endif
\if :cron
select cron.unschedule(jobid) from cron.job where jobname like 'wm-%' \g /dev/null
\endif

\if :wm
-- Attend les écritures déjà passées par wm.actor, qui a lu wm.config ; les suivantes y liront la maintenance. Rendu aussitôt : une page tient déjà
-- profiles quand elle attend wm.config, et la suite attend profiles.
begin;
lock table wm.config in access exclusive mode;
commit;
\endif

begin;
\if :wm
-- Puis les règlements, qui ne passent pas par wm.actor.
lock table public.auctions in exclusive mode;

select format('drop trigger %I on %s', t.tgname, c.oid::regclass) from pg_trigger t join pg_class c on c.oid = t.tgrelid
  join pg_proc f on f.oid = t.tgfoid
where c.relnamespace = 'public'::regnamespace and f.pronamespace = 'wm'::regnamespace and not t.tgisinternal \gexec
-- auth.users n'est pas à nous : nos triggers y restent, leurs fonctions ne font plus rien.
select distinct format('create or replace function %s returns trigger language plpgsql as $f$ begin return new; end $f$', f.oid::regprocedure)
from pg_trigger t join pg_proc f on f.oid = t.tgfoid where t.tgrelid = 'auth.users'::regclass and f.pronamespace = 'wm'::regnamespace \gexec
\endif
-- Dans public : encore là si le schéma wm a été supprimé trop tôt.
\if :migre
-- Nos index uniques refuseraient des écritures de l'ancienne app ; les autres ne gênent pas.
select format('drop index public.%I', c.relname) from pg_index i join pg_class c on c.oid = i.indexrelid
where c.relnamespace = 'public'::regnamespace and i.indisunique and c.relname not in (select nom from wm_migration.uniques) \gexec
\ir succes.sql
\endif

\if :sequestre
-- Une unité sortie d'une pile a son propre identifiant au séquestre ; son enchère porte encore celui de la pile.
update public.auctions a set user_card_id = (e.user_card ->> 'id')::uuid from wm.auction_escrow e where e.auction_id = a.id;
\if :marquee
insert into public.user_cards select r.* from wm.auction_escrow e,
  jsonb_populate_record(null::public.user_cards, e.user_card || jsonb_build_object(:'marque', true)) r;
-- wm.escrow_release (1600) a recopié la marque sur les copies rendues ou vendues depuis.
update public.user_cards set :"marque" = false
where :"marque" and id not in (select user_card_id from public.auctions where status = 'active' and user_card_id is not null);
\if :liens
-- Une étiquette supprimée, un emplacement ou un avatar repris depuis : le choix du joueur reste.
create temp table rendues on commit drop as
select l.*, (e.user_card ->> 'id')::uuid as copie, (e.user_card ->> 'user_id')::uuid as vendeur
from wm_migration.liens l join wm.auction_escrow e using (auction_id);
insert into public.user_card_tags (user_card_id, tag_id) select copie, t.id from rendues join public.tags t on t.id = any (etiquettes);
insert into public.showcase (user_id, position, user_card_id) select vendeur, position, copie from rendues where position is not null
on conflict do nothing;
update public.profiles p set avatar_user_card_id = r.copie, avatar_url = r.avatar_url from rendues r
where r.avatar and p.id = r.vendeur and p.avatar_user_card_id is null;
\endif
\endif
\if :blocage
update public.profiles p set wikibidous_balance = p.wikibidous_balance + m.mises
from (select a.current_bidder_id as meneur, sum(a.current_bid) as mises from public.auctions a join wm.auction_escrow e on e.auction_id = a.id
  group by 1) m where p.id = m.meneur;
\endif
delete from wm.auction_escrow where true;
\endif
-- Ses triggers sur les comptes, retirés ou coupés sous le gel : sans celui qui crée les profils, ses inscriptions n'en auraient plus.
select case when t.oid is null then definition else format('alter table %s enable trigger %I', objet, nom) end
from wm_migration.declencheurs left join pg_trigger t on t.tgrelid = objet::regclass and t.tgname = nom
where t.oid is null or t.tgenabled = 'D' \gexec
truncate wm_migration.declencheurs;
-- Un second essai les relève à neuf.
drop table if exists wm_migration.finies, wm_migration.succes, wm_migration.uniques, wm_migration.choix, wm_migration.liens;
update wm_migration.gel set retour = now() where true;
commit;
