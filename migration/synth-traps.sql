-- Pièges du contrôle préalable. rehearse.sh joue chaque bloc à part sur la base simulée saine (marquee, blocage), puis preflight.sql, et annule tout.
-- En-tête : -- piège <nom> → <contrôle attendu> <gravité> <lignes de plus>, ou « → rien » quand le contrôle doit se taire.

-- piège types_renommes → type_absent bloquant 5
alter type public.rarity rename to rarete;
alter type public.battle_status rename to etat_bataille;
alter type public.guild_role rename to role_guilde;
alter type public.report_reason rename to motif;
alter type public.trade_status rename to etat_echange;

-- piège cles_otees → cle_absente bloquant 6
-- Ni un index partiel ni une contrainte différable ne remplacent la clé : « on conflict » les ignore.
alter table public.showcase drop constraint showcase_pkey;
alter table public.reports drop constraint reports_reporter_id_reported_user_id_key;
alter table public.reports add unique (reporter_id, reported_user_id) deferrable;
alter table public.push_subscriptions drop constraint push_subscriptions_endpoint_key;
create unique index on public.push_subscriptions (endpoint) where auth <> '';
alter table public.guild_weekly_scores drop constraint guild_weekly_scores_pkey;
alter table public.achievements drop constraint achievements_pkey cascade;
alter table public.user_achievements drop constraint user_achievements_pkey;

-- piège colonne_inconnue → colonne_obligatoire bloquant 1
alter table public.user_cards add column provenance text not null default 'paquet';
alter table public.user_cards alter column provenance drop default;

-- piège triggers_etrangers → trigger_etranger bloquant 2
create function public.piege() returns trigger language plpgsql as 'begin return new; end';
create trigger cree_profil after insert on auth.users for each row execute function public.piege();
create trigger suit_profil after update on public.profiles for each row execute function public.piege();
-- Déjà coupé : ne compte pas.
create trigger coupe after update on public.profiles for each row execute function public.piege();
alter table public.profiles disable trigger coupe;

-- piège fonctions_changees → fonction_differente bloquant 2
-- Un paramètre renommé d'un côté, un autre type rendu de l'autre.
do $$ declare d text := pg_get_functiondef('public.sync_profile_packs(uuid)'::regprocedure); begin
  drop function public.sync_profile_packs(uuid);
  execute replace(d, 'user_id uuid', 'joueur uuid');
end $$;
drop function public.get_my_profile();
create function public.get_my_profile() returns json language sql as 'select null::json';

-- piège bataille_ouverte → bataille_ouverte a_corriger 1
update public.battles set status = 'pending' where id = (select id from public.battles where status = 'cancelled' order by id limit 1);

-- piège batailles_doubles → bataille_ouverte a_corriger 2
insert into public.battles (challenger_id, opponent_id, status)
select a, b, 'active' from (select challenger_id, opponent_id from public.battles order by id limit 1) p (x, y), lateral (values (x, y), (y, x)) v (a, b);

-- piège points_decimaux → points_illisibles a_corriger 1
update public.battles set game_state = jsonb_set(game_state, '{guildPoints}', '500.0') where game_state ? 'guildPoints';

-- piège points_hors_nombre → points_illisibles bloquant 2
update public.battles b set game_state = v.etat::jsonb, updated_at = now()
from (select id, row_number() over (order by id) as rang from public.battles where status = 'completed') r
join (values (1, '{"guildPoints": "beaucoup"}'), (2, '{"guildPoints": 1e12}')) v (rang, etat) using (rang) where b.id = r.id;

-- piège points_anciens → rien
-- Finies dans la dernière seconde de la semaine passée : aucune migration ne lit ces points.
update public.battles b set game_state = v.etat::jsonb, updated_at = date_trunc('week', now() at time zone 'UTC') at time zone 'UTC' - interval '1 second'
from (select id, row_number() over (order by id) as rang from public.battles where status = 'completed' and not game_state ? 'guildPoints') r
join (values (1, '{"guildPoints": "beaucoup"}'), (2, '{"guildPoints": 500.0}')) v (rang, etat) using (rang) where b.id = r.id;

-- piège deux_guildes → guilde_double bloquant 1
insert into public.guild_members (guild_id, user_id)
select g.id, m.user_id from (select guild_id, user_id from public.guild_members where role = 'member' order by user_id limit 1) m
join lateral (select id from public.guilds where id <> m.guild_id order by id limit 1) g on true;

-- piège deux_chefs → chef_double bloquant 1
update public.guild_members set role = 'leader' where user_id = (select user_id from public.guild_members where role = 'member' order by user_id limit 1);

-- piège deux_souhaits → souhait_double bloquant 1
insert into public.guild_wishlists (guild_id, user_id, card_id)
select guild_id, user_id, card_id from public.guild_wishlists where fulfilled_at is null order by id limit 1;

-- piège meneur_sans_mise → meneur_sans_mise bloquant 1
delete from public.auction_bids b using (select id, current_bidder_id from public.auctions where status = 'active' and current_bidder_id is not null
  order by id limit 1) a where b.auction_id = a.id and b.bidder_id = a.current_bidder_id;

-- piège mise_autre_montant → meneur_sans_mise bloquant 1
update public.auctions set current_bid = current_bid - 1
where id = (select id from public.auctions where status = 'active' and current_bidder_id is not null order by id limit 1);

-- piège pseudos_egaux → pseudo_double bloquant 1
drop index public.profiles_username_lower_key;
update public.profiles set username = (select upper(username) from public.profiles order by id limit 1)
where id = (select id from public.profiles order by id offset 1 limit 1);

-- piège solde_negatif → solde_negatif bloquant 1
alter table public.profiles drop constraint profiles_wikibidous_balance_check;
update public.profiles set wikibidous_balance = -1 where id = (select id from public.profiles where wikibidous_balance = 0 order by id limit 1);

-- piège pack_cap_nul → pack_cap_nul bloquant 1
alter table public.profiles alter column pack_cap drop not null;
update public.profiles set pack_cap = null where id = (select id from public.profiles order by id limit 1);

-- piège solde_insuffisant → solde_insuffisant bloquant 1
-- Tous les meneurs au solde exact de leurs mises, un seul en dessous.
update public.profiles p set wikibidous_balance = m.mises - case when m.rang = 1 then 1 else 0 end
from (select current_bidder_id, sum(current_bid) as mises, row_number() over (order by current_bidder_id) as rang
  from public.auctions where status = 'active' and current_bidder_id is not null group by 1) m where p.id = m.current_bidder_id;

-- piège profils_publics → profils_lisibles avertissement 1
create policy profils_publics on public.profiles for select to authenticated using (is_public);
-- La nôtre, écrite autrement : ne compte pas.
create policy son_profil on public.profiles for select to authenticated using (auth.uid() = id);
