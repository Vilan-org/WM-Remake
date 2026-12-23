-- Rattrapages, après les migrations : ce que nos tables doivent déduire des données de l'original. Une transaction. Se rejoue, même après le GO,
-- et le doit si les migrations sont rejouées (2050 remet nos succès) : chaque ligne n'agit que là où sa trace manque, tirage et réglages au
-- premier passage seulement. Un succès qu'une migration future ajouterait serait retiré par ce rejeu : lui donner d'abord sa ligne dans
-- wm_migration.succes.
--   psql "$URL" -XAtq -v forme=supprimee|marquee -v reserve=debit|blocage -v marque=<colonne de user_cards, vide en supprimee> -f migration/backfill.sql
-- Déjà faits par les migrations : wm.user_rarity_counts (1300), wm.guild_member_scores (2480). wm.rebuild_draw_pool (1200), que son commentaire
-- réserve au catalogue d'essai et promet de retirer, sert aussi ici. Comptes Auth sans profil : à la main, après le GO.
\set ON_ERROR_STOP on
begin;
-- Un motif annule tout ; null, aucun défaut trouvé, passe.
create function pg_temp.refus(motif text) returns void language plpgsql as $$
begin
  if motif is not null then
    raise exception 'refus : %', motif;
  end if;
end $$;
-- Un seul rattrapage à la fois, et aucun paiement pendant : le second attend, puis lit les mises que le premier vient de débiter.
lock table wm.wb_ledger in share row exclusive mode;
select :'reserve' = 'blocage' as blocage, not exists (select from wm.wb_ledger where reason = 'opening') as premier \gset

-- Grand livre. L'ouverture est le solde d'avant les mises en tête, puis chacune a sa ligne, sous la référence que wm.place_bid rembourse.
\ir communes.sql
create temp table tetes on commit drop as select * from (:tetes) t where not debitee;
select pg_temp.refus('enchères où le meneur et les mises se contredisent : ' || string_agg(id::text, ' ' order by id))
from tetes where couverte is not true;
\if :blocage
update public.profiles p set wikibidous_balance = p.wikibidous_balance - m.mises
from (select meneur, sum(mise) as mises from tetes group by 1) m where p.id = m.meneur;
\endif
insert into wm.wb_ledger (user_id, delta, reason, ref, balance_after)
select p.id, o.solde - coalesce(s.discard_wb, 0), 'opening', 'opening', o.solde
from public.profiles p left join wm.user_stats s on s.user_id = p.id
cross join lateral (select p.wikibidous_balance + coalesce(sum(mise), 0) as solde from tetes where meneur = p.id) o
where not exists (select from wm.wb_ledger l where l.user_id = p.id)
on conflict do nothing;
insert into wm.wb_ledger (user_id, delta, reason, ref, balance_after)
select t.meneur, -t.mise, 'bid', t.ref,
  p.wikibidous_balance + sum(t.mise) over (partition by t.meneur) - sum(t.mise) over (partition by t.meneur order by t.ref)
from tetes t join public.profiles p on p.id = t.meneur order by t.meneur, t.ref
on conflict do nothing;

-- Historique sans argent : les gains sont déjà dans l'ouverture, mais une bataille finie et un succès réclamé ont toujours leur ligne.
insert into wm.wb_ledger (user_id, delta, reason, ref, balance_after)
select p.id, 0, h.reason, h.ref, p.wikibidous_balance
from (select joueur, 'battle' as reason, 'battle:' || b.id as ref
    from public.battles b, unnest(array[b.challenger_id, b.opponent_id]) joueur where b.status = 'completed'
  union all select user_id, 'achievement', 'ach:' || achievement_id from public.user_achievements where claimed_at is not null) h
join public.profiles p on p.id = h.joueur
on conflict do nothing;
-- Compte posé, jamais ajouté ; plus bas que le compteur, il date d'avant une bataille finie pendant ce rejeu.
insert into wm.user_stats as s (user_id, battles_won)
select winner_id, count(*) from public.battles where status = 'completed' and winner_id is not null group by 1
on conflict (user_id) do update set battles_won = excluded.battles_won where s.battles_won < excluded.battles_won;

-- Séquestre des enchères en cours, selon ce que l'original fait d'une copie en vente. Durée : la plus proche de celles admises.
-- shortcut: une enchère prolongée peut tomber sur la durée au-dessus ; elle ne sert qu'à dater la baisse de prix (1610), à lire au DUMP-S s'il la garde.
create temp table a_sequestrer on commit drop as
select a.id, a.user_card_id as copie, (select d::int from wm.config, jsonb_array_elements_text(value) d where key = 'auction_durations'
  order by abs(d::int - extract(epoch from a.end_at - a.created_at) / 60), d::int limit 1) as duree
from public.auctions a where a.status = 'active' and not exists (select from wm.auction_escrow e where e.auction_id = a.id);
\ir escrow/:forme.sql

-- Succès : nos règles connues passent aux siens par le titre, puis les nôtres partent. Sans règle, un succès à lui ne se débloque pas.
insert into wm.achievement_rules (achievement_id, metric, threshold, rarity, inferred)
select sien.id, r.metric, r.threshold, r.rarity, false
from wm.achievement_rules r join public.achievements a on a.id = r.achievement_id
join public.achievements sien on sien.title = a.title and sien.id in (select id from wm_migration.succes)
where not r.inferred and a.id not in (select id from wm_migration.succes)
on conflict do nothing;
\ir succes.sql

\if :premier
select wm.rebuild_draw_pool();
select wm.pool_remove(card_id) from wm.card_removals;
-- Ses cartes n'ont pas encore de source : un chargement du catalogue les sortirait du tirage.
update wm.config set value = 'true' where key in ('catalog_frozen', 'catalog_stats_frozen');
-- Posée par « migrations » (cutover.sh) : à partir d'ici, notre app trouve le grand livre et le séquestre en place.
update wm.config set value = 'false' where key = 'maintenance';
\endif
-- Lu par cutover.sh : ce rattrapage a eu lieu, et ce que retour aura à défaire ; go, posé par « verdict ». Le retour retire la table.
create table if not exists wm_migration.choix as select :'forme' as forme, :'reserve' as reserve,
  case :'forme' when 'marquee' then :'marque' end as marque, false as go;
commit;
