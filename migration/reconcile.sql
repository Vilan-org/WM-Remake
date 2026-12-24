-- Empreinte des données de l'original, en JSON sur une ligne : le type Empreinte de reconcile-diff.ts, qui compare deux empreintes.
--   psql "$URL" -XAtq -v forme=supprimee|marquee -v reserve=debit|blocage [-v avant=<première empreinte>] -f migration/reconcile.sql
-- Toutes les tables de public, auth.identities et cinq colonnes d'auth.users ; sessions, jetons et journaux d'auth bougent pendant le gel. Une
-- table connue d'« avant » n'est lue que sur les colonnes d'alors, dans l'ordre d'alors : celles que nos migrations ajoutent ne comptent pas.
-- Lignes d'un écart « <table>/<seau> » : where left(md5(concat(<première colonne>)), 2) = '<seau>', TimeZone à UTC si c'est une date.
-- Aucun écart n'est permis : ce que le rattrapage a déplacé est remis en place avant de hacher, pour chaque enchère au séquestre (copie, ses
-- étiquettes, sa vitrine et son avatar en marquee ; mise du meneur en blocage). Séquestre vide ou absent : tables telles quelles. Lecture seule.
\set ON_ERROR_STOP on
-- L'empreinte est un texte : ce qui change l'écriture d'une date, d'un intervalle, d'un flottant ou d'un bytea est fixé.
set search_path = '';
set timezone = 'UTC';
set datestyle = 'ISO, MDY';
set intervalstyle = 'postgres';
set extra_float_digits = 1;
set bytea_output = 'hex';
-- Une ligne cachée par la RLS fait échouer, au lieu de manquer des deux côtés.
set row_security = off;
-- 40 000 joueurs, 1,2 M de copies : 15 s, et 17 à 21 avec la compilation à la volée, pour le même résultat.
set jit = off;
\if :{?avant}
  \set avant `cat :'avant'`
\else
  \set avant '{"colonnes": {}}'
\endif

-- Tables créées par la bascule : une requête vide, aux mêmes types, tant qu'elles n'existent pas.
select case when to_regclass('wm.auction_escrow') is null then 'null::uuid, null::jsonb where false'
    else 'auction_id, user_card from wm.auction_escrow' end as sequestre,
  case when to_regclass('wm_migration.liens') is null then 'null::uuid, null::uuid[], null::smallint, null::boolean, null::text where false'
    else 'auction_id, etiquettes, position, avatar, avatar_url from wm_migration.liens' end as liens \gset

-- Colonnes lues, et une requête par table : nom, nombre de lignes, empreinte de chaque seau. Les quatre tables remises en place se lisent dans les
-- CTE du même nom, plus bas.
select jsonb_object_agg(nom, noms) as colonnes, string_agg(format($q$
  select %L as nom, jsonb_build_object('n', coalesce(sum(n), 0), 'seaux', coalesce(jsonb_object_agg(seau, md5), '{}')) as contenu from (
    select seau, count(*) as n, md5(string_agg(ligne, '' order by ligne collate "C")) as md5
    from (select left(md5(concat(x.%I)), 2) as seau, md5(row(%s)::text) as ligne from %s x) l group by seau) s$q$, nom, noms ->> 0, liste,
    case when nom in ('public.user_cards', 'public.user_card_tags', 'public.showcase', 'public.profiles') then split_part(nom, '.', 2) else nom end),
  ' union all ') as requetes
from (select c.oid::regclass::text as nom, jsonb_agg(a.attname order by array_position(figees.noms, a.attname::text), a.attnum) as noms,
    string_agg(format('x.%I', a.attname), ', ' order by array_position(figees.noms, a.attname::text), a.attnum) as liste
  from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
  cross join lateral (select array(select jsonb_array_elements_text(:'avant'::jsonb -> 'colonnes' -> c.oid::regclass::text)) as noms) figees
  where (c.relnamespace = 'public'::regnamespace and c.relkind = 'r' or c.oid = 'auth.identities'::regclass
      or c.oid = 'auth.users'::regclass and a.attname in ('id', 'email', 'encrypted_password', 'email_confirmed_at', 'banned_until'))
    and (figees.noms = '{}' or a.attname = any (figees.noms))
  group by c.oid) t \gset

with sequestre (auction_id, user_card) as (select :sequestre),
liens (auction_id, etiquettes, position, avatar, avatar_url) as (select :liens),
rendues as (select (e.user_card ->> 'id')::uuid as id, (e.user_card ->> 'user_id')::uuid as user_id, e.user_card, l.*
  from sequestre e left join liens l using (auction_id) where :'forme' = 'marquee'),
user_cards as not materialized (select * from public.user_cards
  union all select u.* from rendues r, jsonb_populate_record(null::public.user_cards, r.user_card) u),
user_card_tags as (select * from public.user_card_tags
  union all select t.* from rendues r, unnest(r.etiquettes) etiquette,
    jsonb_populate_record(null::public.user_card_tags, jsonb_build_object('user_card_id', r.id, 'tag_id', etiquette)) t),
showcase as (select * from public.showcase
  union all select s.* from rendues r,
    jsonb_populate_record(null::public.showcase, jsonb_build_object('user_id', r.user_id, 'position', r.position, 'user_card_id', r.id)) s
  where r.position is not null),
mises as (select a.current_bidder_id as id, sum(a.current_bid) as mises from public.auctions a join sequestre e on e.auction_id = a.id
  where :'reserve' = 'blocage' group by 1),
profiles as not materialized (select r.* from public.profiles p left join mises m on m.id = p.id left join rendues c on c.user_id = p.id and c.avatar,
  jsonb_populate_record(p, jsonb_build_object('wikibidous_balance', p.wikibidous_balance + coalesce(m.mises, 0))
    || case when c.avatar then jsonb_build_object('avatar_user_card_id', c.id, 'avatar_url', c.avatar_url) else '{}' end) r)
select jsonb_build_object('colonnes', :'colonnes'::jsonb, 'tables', (select jsonb_object_agg(nom, contenu) from (:requetes) r),
  -- Une mise en tête déjà débitée n'est plus dans les soldes ; seulement bloquée, elle y est encore.
  'masse', (select coalesce(sum(wikibidous_balance), 0) from profiles) + (select coalesce(sum(current_bid), 0) from public.auctions
    where status = 'active' and current_bidder_id is not null and :'reserve' = 'debit'),
  'agregats', (select coalesce(jsonb_object_agg(concat_ws(' ', 'copies', snapshot_rarity, case when is_shiny then 'brillantes' end), n), '{}')
      from (select snapshot_rarity, is_shiny, sum(count) as n from user_cards group by 1, 2) c)
    || jsonb_build_object('encheres_actives', (select count(*) from public.auctions where status = 'active'),
      'echanges_en_attente', (select count(*) from public.trades where status = 'pending'),
      'succes_reclames', (select count(*) from public.user_achievements where claimed_at is not null),
      'paquets', (select coalesce(sum(packs_remaining), 0) from public.profiles)));
