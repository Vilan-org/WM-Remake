-- Corrections de la base de l'original, après le gel et avant la première empreinte : les seules lignes « a_corriger » de preflight.sql. Une
-- transaction ; chaque ligne touchée va au journal, dont « avant » suffit à la remettre. Relancée, elle ne trouve plus rien.
-- Ce qui touche à l'argent ou aux copies n'est pas ici : c'est bloquant, et se tranche à la main.
\set ON_ERROR_STOP on
set client_min_messages = warning;
begin;
create schema if not exists wm_migration;
create table if not exists wm_migration.corrections (
  quoi text not null,
  ref uuid not null,
  avant text not null,
  apres text not null,
  primary key (quoi, ref)
);

-- Batailles ouvertes : annulées. L'auto-jointure rend l'ancienne valeur.
with c as (
  update public.battles b set status = 'cancelled' from public.battles o
  where o.id = b.id and b.status in ('pending', 'deck_selection', 'generating_quizzes', 'active')
  returning b.id, o.status as avant, b.status as apres)
insert into wm_migration.corrections (quoi, ref, avant, apres) select 'bataille_ouverte', id, avant, apres from c;

-- Points de guilde de la semaine en cours arrondis à l'entier ; une valeur qui n'est pas un nombre annule tout. Plus vieille, une bataille n'est
-- lue par aucune migration, et y écrire pourrait la dater d'aujourd'hui. « avant » garde le jsonb d'origine, guillemets compris.
with c as (
  update public.battles b set game_state = jsonb_set(b.game_state, '{guildPoints}', to_jsonb(round((b.game_state ->> 'guildPoints')::numeric)::int))
  from public.battles o
  where o.id = b.id and b.status = 'completed' and b.updated_at >= date_trunc('week', now() at time zone 'UTC') at time zone 'UTC'
    and not pg_input_is_valid(b.game_state ->> 'guildPoints', 'integer')
  returning b.id, o.game_state -> 'guildPoints' as avant, b.game_state -> 'guildPoints' as apres)
insert into wm_migration.corrections (quoi, ref, avant, apres) select 'points_illisibles', id, avant, apres from c;
commit;
select quoi, count(*) from wm_migration.corrections group by quoi order by quoi;
