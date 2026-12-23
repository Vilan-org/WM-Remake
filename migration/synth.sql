-- Base de l'original simulée, chargée sur le miroir seul (0*.sql) : chaque cas que la bascule doit tenir, y compris les deux choix encore inconnus.
--   forme   : copie en vente supprimee de user_cards, ou marquee (elle y reste, la colonne booléenne « marque » à vrai)
--   reserve : mise en tête retirée du solde (debit), ou seulement bloquée (blocage)
-- Banc seulement. Rien n'est tiré au sort : identifiants et montants viennent du rang, deux chargements ne diffèrent que par leurs dates.
--   psql "$URL" -qX -v joueurs=200 -v cartes=1000 -v copies=4000 -v forme=marquee -v reserve=blocage -v marque=en_vente -f migration/synth.sql
-- Il faut joueurs >= 80 (quatre guildes) et copies >= 4 × joueurs (une vitrine pleine).
\set ON_ERROR_STOP on
select :'forme' = 'marquee' as marquee, :'reserve' = 'debit' as debit \gset
begin;
do $$ begin
  if exists (select from auth.users) then
    raise exception 'synth.sql : base vide du banc seulement';
  end if;
end $$;
-- Identifiant de la ligne n d'un genre.
create function pg_temp.id(text, bigint) returns uuid language sql immutable as $$ select md5($1 || ':' || $2)::uuid $$;

-- Comptes : le 0 n'a ni profil ni métadonnées, un sur dix n'est pas confirmé, aucun ne porte les métadonnées de notre inscription.
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data,
  raw_user_meta_data, confirmation_token, recovery_token, email_change_token_new, email_change)
select '00000000-0000-0000-0000-000000000000', pg_temp.id('joueur', n), 'authenticated', 'authenticated', 'joueur_' || n || '@test.local',
  '$2a$10$' || left(md5('a' || n) || md5('b' || n), 53), case when n % 10 <> 9 then now() - interval '90 days' end, now() - interval '90 days', now(),
  '{"provider": "email", "providers": ["email"]}', case when n = 0 then '{}' else jsonb_build_object('username', 'joueur_' || n) end, '', '', '', ''
from generate_series(0, :joueurs) n;
insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at)
select pg_temp.id('identite', n), pg_temp.id('joueur', n), pg_temp.id('joueur', n),
  jsonb_build_object('sub', pg_temp.id('joueur', n), 'email', 'joueur_' || n || '@test.local'), 'email', now(), now()
from generate_series(0, :joueurs) n;
insert into auth.sessions (id, user_id, created_at, updated_at, aal)
select pg_temp.id('session', n), pg_temp.id('joueur', n), now(), now(), 'aal1' from generate_series(1, :joueurs, 4) n;

-- Seule la première moitié des joueurs a des soldes nuls : les meneurs viennent de la seconde, tous ont de quoi payer deux fois leurs mises.
insert into public.profiles (id, username, bio, is_public, created_at, last_seen_at, is_pro, is_vip, pack_cap, packs_remaining, packs_last_regen_at,
  wikibidous_balance)
select pg_temp.id('joueur', n), 'joueur_' || n, case when n % 4 = 0 then 'Bio ' || n end, n % 7 <> 0, now() - interval '90 days',
  now() - n % 500 * interval '1 hour', n % 20 = 1, n % 40 = 1, case when n % 9 = 1 then 25 else 10 end, n % 11, now() - n % 300 * interval '1 minute',
  case when n % 10 = 0 and n <= :joueurs / 2 then 0 else 1000 + n * 37 % 5000 end
from generate_series(1, :joueurs) n;

insert into public.cards (id, wikipedia_title, wikipedia_url, rarity, atk, def, q_score, pageviews, category, summary)
select pg_temp.id('carte', n), 'Article ' || n, 'https://fr.wikipedia.org/wiki/Article_' || n,
  (case when n % 100 = 0 then 'L' when n % 100 < 3 then 'UR' when n % 100 < 7 then 'SR' when n % 100 < 15 then 'R' when n % 100 < 35 then 'PC'
    else 'C' end)::public.rarity, n * 31 % 9999, n * 17 % 9999, n % 9000 / 100.0, n * 13 % 100000, 'Catégorie ' || n % 12, 'Résumé ' || n
from generate_series(1, :cartes) n;

-- Une colonne supprimée laisse sa trace au catalogue, comme dans toute base qui a vécu.
alter table public.user_cards add column ancienne int;
alter table public.user_cards drop column ancienne;
-- Copies 0, 1, 2… du joueur n : rangs n - 1, n - 1 + joueurs, n - 1 + 2 × joueurs… Une sur cinquante est une pile de trois.
insert into public.user_cards (id, user_id, card_id, count, starred, is_shiny, snapshot_title, snapshot_rarity, snapshot_category, snapshot_atk,
  snapshot_def, obtained_at)
select pg_temp.id('copie', g), pg_temp.id('joueur', 1 + g % :joueurs), c.id, case when g % 50 = 0 then 3 else 1 end, g % 11 = 0, g % 40 = 0,
  c.wikipedia_title, c.rarity, c.category, c.atk, c.def, now() - g % 200 * interval '1 day'
from generate_series(0, :copies - 1) g join public.cards c on c.id = pg_temp.id('carte', 1 + g::bigint * 7 % :cartes);

insert into public.tags (id, user_id, name, color)
select pg_temp.id(nom, n), pg_temp.id('joueur', n), nom, couleur
from generate_series(3, :joueurs, 3) n, (values ('À échanger', '#2dd4bf'), ('[LOCKED]', null)) t (nom, couleur);
insert into public.user_card_tags (user_card_id, tag_id)
select pg_temp.id('copie', g), pg_temp.id(nom, 1 + g % :joueurs)
from generate_series(0, :copies - 1) g, (values ('À échanger', 5), ('[LOCKED]', 9)) t (nom, pas)
where (1 + g % :joueurs) % 3 = 0 and g % pas = 0;
insert into public.wishlist_items (user_id, card_id)
select pg_temp.id('joueur', n), pg_temp.id('carte', 1 + (n * 3 + m * 5) % :cartes) from generate_series(1, :joueurs) n, generate_series(0, 1) m;
insert into public.showcase (user_id, position, user_card_id)
select pg_temp.id('joueur', n), m, pg_temp.id('copie', n - 1 + m * :joueurs) from generate_series(5, :joueurs, 5) n, generate_series(0, 3) m;
update public.profiles p set avatar_user_card_id = pg_temp.id('copie', n - 1), avatar_url = 'https://images.test/' || n || '.jpg'
from generate_series(5, :joueurs, 5) n where p.id = pg_temp.id('joueur', n);

-- Enchères par six : deux menées (même meneur), une sans mise, une vendue, une invendue, une annulée. Le vendeur k vend la carte k ; la 1 a été
-- prolongée ; la 4 est réglée cette semaine.
create temp table vente on commit drop as
select k, pg_temp.id('enchere', k) as id, pg_temp.id('vente', k) as copie, pg_temp.id('joueur', k) as vendeur,
  pg_temp.id('joueur', :joueurs / 2 + 1 + k / 6 % (:joueurs / 2)) as meneur, pg_temp.id('joueur', :joueurs / 2 + 1 + (k / 6 + 1) % (:joueurs / 2)) as battu,
  (array['cancelled', 'active', 'active', 'active', 'settled_sold', 'settled_unsold'])[1 + k % 6]::public.auction_status as etat,
  k % 6 in (1, 2, 4) as menee, k % 10 = 1 as brillante, 10 + k % 50 as mise,
  now() - case when k % 6 in (1, 2, 3) then interval '1 hour' else interval '10 days' end as debut,
  (array[180, 360, 720, 1440])[1 + k % 4] * interval '1 minute' + case when k = 1 then interval '47 seconds' else interval '0' end as duree
from generate_series(1, :joueurs / 2) k;
insert into public.auctions (id, seller_id, card_id, user_card_id, snapshot_rarity, snapshot_atk, snapshot_def, snapshot_search_document, is_shiny,
  base_amount, listing_base_amount, current_bid, current_bidder_id, bids_count, final_price, status, end_at, created_at, settled_at, winner_id)
select v.id, vendeur, c.id, copie, c.rarity, c.atk, c.def, lower(c.wikipedia_title), brillante, mise, mise, case when menee then mise + 10 end,
  case when menee then meneur end, case when menee then 3 else 0 end, case when etat = 'settled_sold' then mise + 10 end, etat, debut + duree, debut,
  case when k = 4 then now() when etat in ('settled_sold', 'settled_unsold') then debut + duree end, case when etat = 'settled_sold' then meneur end
from vente v join public.cards c on c.id = pg_temp.id('carte', k);
-- Trois mises par enchère menée : le meneur, un joueur battu, puis de nouveau le meneur.
insert into public.auction_bids (id, auction_id, bidder_id, amount, placed_at)
select pg_temp.id('mise', k * 3 + r), id, case when r = 1 then battu else meneur end, mise + 5 * r, debut + (r + 1) * interval '1 minute'
from vente, generate_series(0, 2) r where menee;
\if :debit
update public.profiles p set wikibidous_balance = wikibidous_balance - m.mises
from (select current_bidder_id, sum(current_bid) as mises from public.auctions where status = 'active' group by 1) m where p.id = m.current_bidder_id;
\endif
\if :marquee
alter table public.user_cards add column :"marque" boolean not null default false;
insert into public.user_cards (id, user_id, card_id, starred, is_shiny, snapshot_title, snapshot_rarity, snapshot_category, snapshot_atk, snapshot_def,
  obtained_at, :"marque")
select copie, vendeur, c.id, k % 6 = 3, brillante, c.wikipedia_title, c.rarity, c.category, c.atk, c.def, now() - k * interval '1 day', true
from vente v join public.cards c on c.id = pg_temp.id('carte', k) where etat = 'active';
-- La copie en vente du joueur 3 est aussi étiquetée, en vitrine et en avatar.
insert into public.user_card_tags (user_card_id, tag_id) values (pg_temp.id('vente', 3), pg_temp.id('À échanger', 3));
insert into public.showcase (user_id, position, user_card_id) values (pg_temp.id('joueur', 3), 0, pg_temp.id('vente', 3));
update public.profiles set avatar_user_card_id = pg_temp.id('vente', 3), avatar_url = 'https://images.test/3.jpg' where id = pg_temp.id('joueur', 3);
\endif

-- Échanges de tous les états, une copie de chaque côté.
insert into public.trades (id, status, initiator_id, recipient_id, initiator_wikibidous, created_at, updated_at, completed_at, closed_at, expires_at)
select pg_temp.id('echange', t), etat, pg_temp.id('joueur', t), pg_temp.id('joueur', t + :joueurs / 4), t % 3 * 10, now() - interval '1 day', now(),
  case when etat = 'accepted' then now() end, case when etat <> 'pending' then now() end, now() + interval '2 days'
from generate_series(1, :joueurs / 4) t,
  lateral (select (enum_range(null::public.trade_status))[1 + t % 6] as etat) e;
insert into public.trade_items (id, trade_id, offered_by, user_card_id, card_id, snapshot_rarity, is_shiny)
select pg_temp.id('element', n), pg_temp.id('echange', 1 + (n - 1) % (:joueurs / 4)), uc.user_id, uc.id, uc.card_id, uc.snapshot_rarity, uc.is_shiny
from generate_series(1, :joueurs / 4 * 2) n join public.user_cards uc on uc.id = pg_temp.id('copie', n - 1 + 2 * :joueurs);

insert into public.friendships (id, requester_id, addressee_id, status)
select pg_temp.id('amitie', n), pg_temp.id('joueur', n), pg_temp.id('joueur', n + 1), case when n % 3 = 0 then 'pending' else 'accepted' end::public.friendship_status
from generate_series(1, :joueurs - 1) n;
insert into public.chat_messages (id, sender_id, recipient_id, content, read)
select pg_temp.id('message', n), pg_temp.id('joueur', n), pg_temp.id('joueur', n + 1), 'Message ' || n, n % 2 = 0 from generate_series(1, :joueurs - 1) n;
insert into public.notifications (id, user_id, type, data, read)
select pg_temp.id('notification', k), battu, 'auction_outbid', jsonb_build_object('auction_id', id), k % 2 = 0 from vente where menee;
insert into public.push_subscriptions (id, user_id, endpoint, p256dh, auth)
select pg_temp.id('push', n), pg_temp.id('joueur', n), 'https://push.test/' || n, 'p256dh-' || n, 'auth-' || n from generate_series(8, :joueurs, 8) n;
insert into public.reports (id, reporter_id, reported_user_id, reason)
select pg_temp.id('signalement', n), pg_temp.id('joueur', n), pg_temp.id('joueur', n + 1), 'spam' from generate_series(1, :joueurs - 1, 50) n;

-- Une guilde pour vingt joueurs ; la première moitié des joueurs s'y répartit, les premiers en sont les chefs.
insert into public.guilds (id, name, leader_id)
select pg_temp.id('guilde', g), 'Guilde ' || g, pg_temp.id('joueur', g) from generate_series(1, :joueurs / 20) g;
insert into public.guild_members (guild_id, user_id, role, joined_at)
select pg_temp.id('guilde', 1 + (n - 1) % (:joueurs / 20)), pg_temp.id('joueur', n), case when n <= :joueurs / 20 then 'leader' else 'member' end::public.guild_role,
  now() - interval '60 days'
from generate_series(1, :joueurs / 2) n;
insert into public.guild_chat_messages (id, guild_id, user_id, content)
select pg_temp.id('message_guilde', row_number() over (order by user_id)), guild_id, user_id, 'Bonjour' from public.guild_members;
-- Un souhait ouvert ou exaucé par membre, le don venant du chef.
insert into public.guild_wishlists (id, guild_id, user_id, card_id, fulfilled_at)
select pg_temp.id('souhait', n), pg_temp.id('guilde', 1 + (n - 1) % (:joueurs / 20)), pg_temp.id('joueur', n), pg_temp.id('carte', n),
  case when n % 2 = 0 then now() - interval '3 days' end
from generate_series(:joueurs / 20 + 1, :joueurs / 2) n;
insert into public.guild_donations (id, guild_id, wishlist_id, donor_id, recipient_id, user_card_id)
select pg_temp.id('don', row_number() over (order by w.id)), w.guild_id, w.id, g.leader_id, w.user_id, pg_temp.id('copie_donnee', row_number() over (order by w.id))
from public.guild_wishlists w join public.guilds g on g.id = w.guild_id where w.fulfilled_at is not null;

-- Batailles closes par quatre : gagnée par l'un, par l'autre, sans gagnant, annulée. La 1 a fini cette semaine et rapporté des points de guilde.
insert into public.battles (id, challenger_id, opponent_id, winner_id, status, game_state, created_at, updated_at)
select pg_temp.id('bataille', b), pg_temp.id('joueur', b), pg_temp.id('joueur', b + 1),
  case b % 4 when 1 then pg_temp.id('joueur', b) when 2 then pg_temp.id('joueur', b + 1) end,
  case when b % 4 = 0 then 'cancelled' else 'completed' end::public.battle_status, case when b = 1 then '{"guildPoints": 500}' else '{}' end::jsonb,
  now() - interval '20 days', case when b = 1 then now() else now() - interval '15 days' end
from generate_series(1, :joueurs / 4) b;
insert into public.battle_decks (battle_id, user_id, card_ids)
select b.id, u, array[pg_temp.id('carte', 1), pg_temp.id('carte', 2), pg_temp.id('carte', 3)]
from public.battles b, unnest(array[b.challenger_id, b.opponent_id]) u where b.status = 'completed';
-- Semaine en cours : la bataille 1 (guilde 1) et la vente 4 (guilde 4) ; semaine passée : des points quelconques.
insert into public.guild_weekly_scores (week_start, guild_id, score_battles, score_wb)
select (date_trunc('week', now() at time zone 'UTC') - s * interval '7 days') at time zone 'UTC', pg_temp.id('guilde', g),
  case when s = 1 then g * 100 when g = 1 then 500 else 0 end,
  case when s = 1 then g * 10 when g = 4 then (select final_price from public.auctions where id = pg_temp.id('enchere', 4)) else 0 end
from generate_series(1, :joueurs / 20) g, generate_series(0, 1) s;

-- Ses 51 succès sous ses identifiants : les 12 titres connus (R:630), puis 39 titres neutres.
insert into public.achievements (id, title, description, wikibidous_reward, sort_order, category, threshold)
select pg_temp.id('succes', s), coalesce(titre, 'Succès ' || s), 'Description ' || s, coalesce(gain, 10), s, coalesce(categorie, 'Collection'), coalesce(seuil, s)
from generate_series(1, 51) s left join (values
  (1, 'Cartes et rareté', 'Super rare', 1, 10), (2, 'Cartes et rareté', 'Ultra rare', 1, 25), (3, 'Cartes et rareté', 'Légendaire !', 1, 75),
  (4, 'Collection', 'Débutant', 50, 10), (5, 'Collection', 'Amateur', 100, 15), (6, 'Collection', 'Collectionneur', 250, 25),
  (7, 'Collection', 'Exposition', 4, 25), (8, 'Combat', 'Combattant', 5, 50), (9, 'Combat', 'Stratège', 10, 100),
  (10, 'Combat', 'Vétéran', 25, 200), (11, 'Combat', 'Champion', 50, 500), (12, 'Combat', 'Invincible', 100, 750)
) connu (rang, categorie, titre, seuil, gain) on rang = s;
-- Deux succès par joueur de la première moitié, le premier réclamé.
insert into public.user_achievements (user_id, achievement_id, claimed_at)
select pg_temp.id('joueur', n), pg_temp.id('succes', 1 + (n + r) % 51), case when r = 0 then now() - interval '5 days' end
from generate_series(1, :joueurs / 2) n, generate_series(0, 1) r;

-- pg_cron factice, colonnes, schedule, alter_job et unschedule de la vraie extension ; trois jobs à lui, le dernier déjà coupé, et un d'un autre
-- rôle, coupé aussi.
create schema cron;
create table cron.job (jobid bigint generated always as identity primary key, schedule text not null, command text not null,
  nodename text not null default 'localhost', nodeport int not null default 5432, database text not null default current_database(),
  username text not null default current_user, active boolean not null default true, jobname text, unique (jobname, username));
-- Comme la vraie : un job du même nom garde son état.
create function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as $$
  insert into cron.job (jobname, schedule, command) values ($1, $2, $3)
  on conflict (jobname, username) do update set schedule = excluded.schedule, command = excluded.command returning jobid $$;
-- Comme la vraie pour qui n'est pas superutilisateur : seulement ses propres jobs. Ses autres paramètres (schedule, command…) ne sont pas simulés :
-- les passer échoue.
create function cron.alter_job(job_id bigint, active boolean) returns void language plpgsql as $$ begin
  update cron.job j set active = $2 where j.jobid = $1 and j.username = current_user;
  if not found then
    raise exception 'Job % does not exist or you don''t own it', $1;
  end if;
end $$;
create function cron.unschedule(job_id bigint) returns boolean language sql as $$ delete from cron.job j where j.jobid = $1 returning true $$;
insert into cron.job (jobname, schedule, command, active) values
  ('settle-auctions', '* * * * *', 'select 1', true),
  ('refresh-rarity', '0 3 * * *', 'select 2', true),
  ('expire-trades', '*/15 * * * *', 'select 3', false);
insert into cron.job (jobname, schedule, command, active, username) values ('tache-hote', '0 4 * * *', 'select 4', false, 'supabase_auth_admin');
commit;
analyze;
