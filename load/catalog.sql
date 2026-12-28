-- Le catalogue chargé, mesuré (M8, Task 9) : tailles, pool dense, invariants, puis lectures du catalogue chronométrées avec leur plan, sur une
-- base wm_test jetable (cible runner de catalog.yml, ou load/seed.sql au banc). Un joueur d'essai de 20 000 cartes reste dans la base.
--   psql "$DATABASE_URL" -X -f load/catalog.sql 2>&1 | sed -E 's/\{[0-9a-f,-]{99,}\}/{…}/g'
-- sed : les plans, sur la sortie d'erreur, recopient les ids des correspondances, jusqu'à 200 000. Dépôt public : le journal ne montre que des
-- chiffres, des plans et quelques mots seuls, jamais une réponse, donc ni titre ni résumé.
\set ON_ERROR_STOP on
\set QUIET on
-- Pour sa garde (wm_test, sinon arrêt) ; les limites du jeu qu'il ouvre ne touchent pas ces lectures.
\ir reglages.sql
\pset footer off
set client_min_messages = warning;

\echo '== Tailles'
select round(pg_database_size(current_database()) / 1e9, 2) as "base, Go", (select round(sum(size) / 1e9, 2) from pg_ls_waldir()) as "WAL, Go",
  (select count(*) from public.cards) as cartes, (select sum(n) from wm.catalog_stats) as "au pool" \gx
select c.oid::regclass as relation, round(pg_table_size(c.oid) / 1e6, 1) as "Mo" from pg_class c
where c.relkind in ('r', 'i') and c.relnamespace in ('public'::regnamespace, 'wm'::regnamespace) order by pg_table_size(c.oid) desc limit 15;

\echo '== Pool'
select rarity, s.n as cartes, count(seq) as "au pool", min(seq) as "premier numéro", max(seq) as "dernier"
from wm.catalog_stats s left join wm.draw_pool d using (rarity) where s.n > 0 group by rarity, s.n order by rarity desc;
do $$ declare v jsonb := wm.check_invariants(); begin
  if (select count(*) from wm.draw_pool) is distinct from (select sum(n) from wm.catalog_stats) or exists (
    select from wm.catalog_stats s left join wm.draw_pool d using (rarity) group by rarity, s.n
    having count(d.seq) <> s.n or coalesce(min(d.seq), 1) <> 1 or coalesce(max(d.seq), 0) <> s.n) then
    raise exception 'catalog.sql : pool troué, ou différent de catalog_stats';
  end if;
  if v <> '[]' then raise exception 'catalog.sql : invariants violés : %', left(v::text, 500); end if;
end $$;
\echo 'pool dense, invariants []'

-- « Pas encore à moi » : un joueur neuf, 20 000 cartes du pool.
select tests.make_user('cat_' || floor(extract(epoch from now()))::bigint) as uid \gset
insert into public.user_cards (user_id, card_id, count, snapshot_title, snapshot_rarity, snapshot_category, snapshot_atk, snapshot_def)
select :'uid', c.id, 1, c.wikipedia_title, c.rarity, c.category, c.atk, c.def
from (select card_id from wm.draw_pool order by md5(card_id::text) limit 20000) d join public.cards c on c.id = d.card_id;
analyze public.user_cards;

-- 300 mots des bornes d'histogramme : mille bornes au lieu de cent, le temps du tirage. Annulé, les statistiques d'origine servent aux mesures.
begin;
set local default_statistics_target = 1000;
analyze public.cards (wikipedia_title, category);
select array(select w from (select distinct regexp_split_to_table(wm_index.search_text(b, ''), '[^a-z0-9]+') w from pg_stats,
    unnest(histogram_bounds::text::text[]) b where schemaname = 'public' and tablename = 'cards' and attname in ('wikipedia_title', 'category')) x
  where length(w) > 2 order by md5(w) limit 300) as mots300 \gset
rollback;

-- Mots entiers du pool. courant : le plus porté. commun : le plus porté parmi ceux que moins de 51 cartes R et plus portent, même au milieu d'un
-- autre mot ; sa page ne se remplit pas en tête du pool, le cas que le jeu de charge, aux raretés tirées au hasard, ne montre pas.
create temp table mot as select w, count(*) n, count(*) filter (where d.rarity >= 'R') hautes
from wm.draw_pool d join public.cards c on c.id = d.card_id,
  regexp_split_to_table(wm_index.search_text(c.wikipedia_title, c.category), '[^a-z0-9]+') w where length(w) > 2 group by w;
create temp table choix as select m.*, k.* from (select * from (select 'courant' role, w from mot order by n desc, w limit 1) x
  union all select * from (select 'commun', w from mot where hautes < 51 order by n desc, w limit 20) y
  union all values ('sans trigramme', 'c++'), ('sans trigramme', '1 (')) m
cross join lateral (select count(*) n, count(*) filter (where d.rarity >= 'R') hautes from public.cards c join wm.draw_pool d on d.card_id = c.id
  where wm_index.search_text(c.wikipedia_title, c.category) like '%' || m.w || '%') k;
delete from choix where role = 'commun' and w <> (select w from choix where role = 'commun' order by hautes < 51 desc, n desc, w limit 1);
\echo '== Mots choisis'
select role, w as mot, n as correspondances, hautes as "dont R et plus" from choix order by role, w;

create temp table lecture (id int generated always as identity, cas text, passages int, q text);
insert into lecture (cas, passages, q)
select concat_ws(', ', coalesce('« ' || mot || ' »', 'catalogue'), rar, 'page ' || page), 5,
  format('select wm.cards_page_shared(%s, ''rarity'', %L, %L)', page, mot, rar)
from (values (null, null, array[0, 1000, (select (sum(n)::int - 1) / 50 from wm.catalog_stats)]), (null, '{L,UR}', '{0}'), ('pa', null, '{0}'),
    ('paris', null, '{0}'), ('commune', null, '{0,20,100}')) v (mot, rar, pages), unnest(pages) page
union all select format('« %s » (%s), page %s', w, role, page), 5, format('select wm.cards_page_shared(%s, ''rarity'', %L)', page, w)
  from choix, unnest(case role when 'courant' then array[0, 20, 100] else '{0}' end) page
union all select concat_ws(', ', '« Pas encore à moi »', rar, 'page ' || page), 5,
    format('select wm.cards_page(%L, %s, null, %L, false, true)', :'uid', page, rar)
  from (values (0, null), (1000, null), (0, '{C}')) v (page, rar)
union all select '1 000 tirages', 5, 'select count(wm.pick_card(''null'')) from generate_series(1, 1000)'
union all select '300 mots des histogrammes, page 0', 1, format('select wm.cards_page_shared(0, ''rarity'', %L)', w) from unnest(:'mots300'::text[]) w;

create function pg_temp.ms(p_q text) returns float8 language plpgsql as $$
declare t0 timestamptz := clock_timestamp(); begin
  execute p_q;
  return extract(epoch from clock_timestamp() - t0) * 1000;
end $$;
create temp table mesure (id int, ms float8);
-- Une transaction par passage, comme sous PostgREST : les réglages que pose une lecture ne servent pas à la suivante.
select format('insert into mesure values (%s, pg_temp.ms(%L))', id, q) from lecture, generate_series(1, passages) order by id \gexec
\echo '== Lectures, ms, un seul client'
select cas, count(*) as passages, round(percentile_cont(0.5) within group (order by ms)::numeric, 1) as p50,
  round(percentile_cont(0.95) within group (order by ms)::numeric, 1) as p95, round(max(ms)::numeric, 1) as max
from lecture join mesure using (id) group by cas order by min(id);

\echo '== Plans des instructions de plus de 1 ms, puis durée en ms de la lecture ; à la fin, le plus lent des 300 mots'
load 'auto_explain';
set auto_explain.log_min_duration = 1;
set auto_explain.log_nested_statements = on;
set auto_explain.log_analyze = on;
set auto_explain.log_parameter_max_length = 0;
-- Au client seul : GitHub imprime le journal du serveur en fin de job, sans passer par ce sed.
set log_min_messages = fatal;
set client_min_messages = log;
select format('select pg_temp.ms(%L) as %I', q, cas) from lecture join mesure using (id) group by id, cas, q, passages
having passages > 1 or max(ms) = (select max(ms) from mesure join lecture using (id) where passages = 1) order by id \gexec
