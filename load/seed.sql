-- Jeu de charge du M8 (D §9.7), sur une base wm_test neuve du banc seulement (scripts/db-test.sh --setup-only) :
--   psql "$DATABASE_URL" -f load/seed.sql                                              volumes de D §9.7
--   psql "$DATABASE_URL" -v players=30000 -v copies=1200000 -v cards=260000 -f load/seed.sql
-- cards : titres générés ; un sur vingt est en double et tombe, 2 750 000 en laissent 2,61 M, le décompte de décembre. copies compte celles
-- des baleines (whales × whale_copies), joueurs 1 à whales. bench.uid(n) est le joueur n ; plus n est petit, plus il est actif.
-- Déterministe (hachage du numéro de ligne), aux ids des cartes et des copies et aux dates près, comptées depuis maintenant.
-- Triggers et clés étrangères sautés pendant le chargement (session_replication_role) : les tables dérivées sont recalculées ici, et
-- wm.check_invariants() clôt le fichier.
-- Avant l'inclusion : sans lui, un reglages.sql introuvable, ou refusé par sa garde, laisserait passer le TRUNCATE sur n'importe quelle base.
\set ON_ERROR_STOP on
\ir reglages.sql
\if :{?cards}
\else
\set cards 2750000
\endif
\if :{?players}
\else
\set players 200000
\endif
\if :{?copies}
\else
\set copies 6000000
\endif
\if :{?whales}
\else
\set whales 10
\endif
\if :{?whale_copies}
\else
\set whale_copies 100000
\endif
\if :{?active}
\else
\set active 45000
\endif
select :whales::bigint * :whale_copies >= :copies as trop \gset
\if :trop
do $$ begin raise exception 'seed.sql : whales × whale_copies doit rester sous copies, sinon les autres joueurs n''ont rien'; end $$;
\endif
-- Le reste suit : aux volumes par défaut, 120 000 enchères passées, 500 000 amitiés, 20 000 échanges en attente et 100 000 clos,
-- 100 000 batailles, 1,5 M de messages et autant de notifications, 2 000 guildes.
select :active * 8 / 3 as settled, :players * 5 / 2 as friends, :players / 10 as pending, :players / 2 as closed, :players / 2 as battles,
  :players * 15 / 2 as messages, :players / 100 as guilds \gset

set client_min_messages = warning;
set synchronous_commit = off;
set session_replication_role = replica;
set maintenance_work_mem = '1GB';
set work_mem = '256MB';

create schema bench;
-- Tirage uniforme [0, 1) et entier [0, k) déterministes, un flux par graine.
create function bench.u(n bigint, s bigint) returns float8 language sql immutable parallel safe as
  $$ select (pg_catalog.hashint8extended(n, s) & 9007199254740991)::float8 / 9007199254740992 $$;
create function bench.h(n bigint, s bigint, k int) returns int language sql immutable parallel safe as
  $$ select ((pg_catalog.hashint8extended(n, s) & 4611686018427387903) % k)::int $$;
-- Id d'un nom : son md5, version et variante posées, sans quoi les routes le refusent (z.uuid(), lib/schemas.ts) et le tir ne mesure que des 400.
create function bench.id(t text) returns uuid language sql immutable parallel safe as
  $$ select overlay(overlay(pg_catalog.md5(t) placing '4' from 13) placing '8' from 17)::uuid $$;
create function bench.uid(n bigint) returns uuid language sql immutable parallel safe as $$ select bench.id('joueur' || n) $$;

-- Noms propres (24 × 16 × 24 = 9 216) et communes (× 24 formes), prénoms fréquents : la répartition des initiales suit des titres réels.
create function bench.nom(k bigint) returns text language sql immutable parallel safe as $$
  select (array['Mar','Ber','Dub','Lam','Gar','Ro','Per','Mo','Lef','Cha','Bon','Fau','Gui','Lan','Va','De','Ser','Tou','Cor','Bri','Mal','Pel','Sau','Vil'])[1 + k % 24]
    || (array['ti','na','ou','el','a','ro','i','en','an','on','au','er','ai','in','o','eu'])[1 + k / 24 % 16]
    || (array['ne','rd','ville','lac','court','gny','net','ux','bert','chon','ry','zac','lle','ges','mont','dier','val','reau','sson','lin','quet','tte','vet','nac'])[1 + k / 384 % 24]
$$;
create function bench.commune(k bigint) returns text language sql immutable parallel safe as $$
  select (array['','','','','','','','','Saint-','Saint-','Saint-','Sainte-','La ','Le ','Les ','Villers-','Mont-','Neuville-','','','','','',''])[1 + k / 9216 % 24]
    || bench.nom(k)
    || (array['','','','','','','','','','','','','','','','','','','-sur-Loire','-en-Bray','-les-Bains','-sur-Mer','-le-Grand','-sous-Bois'])[1 + k / 9216 % 24]
$$;
create function bench.prenom(k bigint) returns text language sql immutable parallel safe as $$
  select (array['Jean','Marie','Pierre','Michel','André','Philippe','René','Louis','Alain','Jacques','Bernard','Marcel','Daniel','Roger','Robert','Paul',
    'Claude','Christian','Henri','Georges','Nicolas','François','Patrick','Gérard','Christophe','Joseph','Julien','Maurice','Laurent','Frédéric','Éric','David',
    'Stéphane','Pascal','Sébastien','Alexandre','Thierry','Olivier','Antoine','Raymond','Guy','Dominique','Charles','Didier','Marc','Vincent','Yves','Guillaume',
    'Anne','Catherine','Isabelle','Sophie','Hélène','Émilie','Léa','Élise','John','William','James','Thomas','George','Peter','Richard','Karl',
    'Hans','Friedrich','Giovanni','Carlos','José','Juan','Luis','Miguel','Ivan','Sergueï','Vladimir','Anna','Maria','Elena','Ahmed','Mohamed'])[1 + k % 80]
$$;

-- Le catalogue du seed de développement s'en va. Index des deux grandes tables construits après leur chargement, comme dans une
-- restauration, depuis leur définition du moment : une migration peut en changer sans toucher à ce fichier.
truncate public.cards, public.user_cards, wm.draw_pool, wm.catalog_stats, wm.card_source, wm.card_media cascade;
create temp table idx as select indrelid::regclass::text tab, format('drop index %s', indexrelid::regclass) d, pg_get_indexdef(indexrelid) c
from pg_index where indrelid in ('public.cards'::regclass, 'public.user_cards'::regclass) and not indisunique;
select d from idx \gexec

-- Genre du titre (t) par hachage ; la partie variable vient de n (radix mixte) ou, si elle peut se répéter, un numéro départage.
-- Raretés aux parts du décompte de décembre (L 1 782, UR 10 577, SR 58 751, R 161 175, PC 466 035 sur 2 611 594). Résumés d'environ
-- 420 caractères en moyenne, coupés à 1 200 (D §10.1).
insert into public.cards (wikipedia_title, wikipedia_url, rarity, atk, def, q_score, pageviews, pageviews_refreshed_at, qscore_refreshed_at,
  category, summary, image_url, created_at)
select title, 'https://fr.wikipedia.org/wiki/' || replace(title, ' ', '_'), r, 1000 + (9000 * bench.u(n, 1))::int,
  1000 + (9000 * bench.u(n, 2))::int, round((100 * bench.u(n, 2))::numeric, 2),
  case r when 'L' then 20000 + bench.h(n, 3, 180000) when 'UR' then 5000 + bench.h(n, 3, 15000) when 'SR' then 1000 + bench.h(n, 3, 4000)
    when 'R' then 250 + bench.h(n, 3, 750) when 'PC' then 50 + bench.h(n, 3, 200) else bench.h(n, 3, 50) end,
  '2026-12-01', '2026-12-03', case when bench.u(n, 4) < 0.8 then cat end,
  left(title || ' est ' || coalesce(cat, 'un article') || '. ' || (
    select string_agg('Il est cité en ' || 1500 + bench.h(n * 31 + i, 5, 520) || ' par ' || bench.prenom(bench.h(n * 31 + i, 6, 80)) || ' '
      || bench.nom(bench.h(n * 31 + i, 7, 9216)) || ' à ' || bench.commune(bench.h(n * 31 + i, 8, 221184)) || ', dans ses travaux sur '
      || (array['la région','le patrimoine','les arts','la musique','le sport','les sciences','la botanique','la guerre','le cinéma','la littérature'])[1 + bench.h(n * 31 + i, 9, 10)], '. ')
    from generate_series(1, 1 + bench.h(n, 10, 7)) i), 1200),
  case when bench.u(n, 11) < 0.605 then 'https://upload.wikimedia.org/wikipedia/commons/thumb/' || substr(md5(n::text), 1, 1) || '/'
    || substr(md5(n::text), 1, 2) || '/Image_' || md5('f' || n) || '.jpg/330px-Image_' || md5('f' || n) || '.jpg' end,
  '2026-12-03'
from (
  select n, bench.u(n, 12) t,
    case when bench.u(n, 13) < 0.000682 then 'L' when bench.u(n, 13) < 0.004732 then 'UR' when bench.u(n, 13) < 0.027228 then 'SR'
      when bench.u(n, 13) < 0.088943 then 'R' when bench.u(n, 13) < 0.267391 then 'PC' else 'C' end::public.rarity r
  from generate_series(1, :cards) n
) x
cross join lateral (select
  case when t < 0.32 then bench.prenom(n) || ' ' || bench.nom(n / 80) || case when n / 80 >= 9216 then ' (' || 1700 + n / 737280 * 7 % 320 || ')' else '' end
    when t < 0.45 then bench.commune(n % 221184) || case when n >= 221184 then ' (' || (array['Aisne','Marne','Gironde','Ardèche','Oise','Sarthe','Vienne','Lozère','Gers','Jura','Doubs','Somme'])[1 + n / 221184 % 12] || ')' else '' end
    when t < 0.55 then (array['Le ','La ','Les ','L''Affaire ','Un ','Une ','Mon ','Au '])[1 + n % 8] || bench.nom(n / 8 % 9216)
      || (array[' perdu',' noire',' de minuit',' sauvage',' bleu',' éternel',' du silence',' de Paris',' secret',' blanche'])[1 + n / 73728 % 10]
      || ' (film, ' || 1920 + n / 737280 * 13 % 105 + bench.h(n, 14, 20) || ')'
    when t < 0.62 then 'Saison ' || 1900 + n % 125 || '-' || 1901 + n % 125 || ' ' || (array['du FC ','de l''AS ','du Racing Club de ','du Stade '])[1 + n / 125 % 4]
      || bench.commune(n / 500)
    when t < 0.71 then (array['Papilio','Carabus','Quercus','Agaricus','Rosa','Salix','Turdus','Bombus','Viola','Allium','Orchis','Conus'])[1 + n % 12]
      || ' ' || lower(bench.nom(n / 12 % 9216)) || (array['ensis','icus','ata','oides','ii','ana'])[1 + n / 110592 % 6] || case when n >= 663552 then ' var. ' || n / 663552 else '' end
    when t < 0.80 then (array['Église Saint-Martin de ','Gare de ','Château de ','Pont de ','Abbaye de ','Canton de ','Église Notre-Dame de ','Musée de '])[1 + n % 8]
      || bench.commune(n / 8)
    when t < 0.815 then 'Rue ' || (array['de ','du Général-','Saint-','des ','de la '])[1 + n % 5] || bench.nom(n / 5 % 9216) || ' (Paris)' || case when n >= 46080 then ' ' || n / 46080 else '' end
    when t < 0.90 then (array['Championnat du monde de ','Coupe de France de ','Tournoi de ','Grand Prix de ','Élections législatives de '])[1 + n % 5]
      || bench.commune(n / 5 % 221184) || ' ' || 1900 + bench.h(n, 15, 125) || case when n >= 1105920 then ' (' || n / 1105920 + 1 || ')' else '' end
    else (array['Bataille de ','Liste des ','Histoire de ','Canal de ','Langue ','Ordre de ','Groupe ','Traité de ','Lac de ','Mont '])[1 + n % 10]
      || bench.commune(n / 10 % 221184) || case when n >= 2211840 then ' (homonyme)' else '' end end title,
  case when t < 0.32 then (array['footballeur','homme politique','acteur','peintre','écrivain','cycliste','musicien','historien','réalisateur','actrice','général','philosophe',
      'joueur de tennis','chanteuse','architecte','botaniste'])[1 + bench.h(n, 16, 16)] || ' '
      || (array['français','américain','britannique','allemand','italien','espagnol','belge','suisse','canadien','russe'])[1 + bench.h(n, 17, 10)]
    when t < 0.45 then (array['commune française du département de ','commune italienne de la province de ','commune allemande de ','localité de '])[1 + bench.h(n, 18, 4)]
      || (array['la Marne','la Gironde','l''Ardèche','l''Oise','la Sarthe','la Lozère','la Somme','l''Aisne'])[1 + bench.h(n, 19, 8)]
    when t < 0.55 then 'film de ' || bench.prenom(bench.h(n, 20, 80)) || ' ' || bench.nom(bench.h(n, 21, 9216)) || ', sorti en ' || 1920 + bench.h(n, 14, 105)
    when t < 0.62 then 'saison de club de football' when t < 0.71 then (array['espèce de plantes','espèce d''insectes','espèce d''oiseaux','espèce de champignons'])[1 + bench.h(n, 22, 4)]
    when t < 0.80 then 'édifice situé en France' when t < 0.815 then 'voie de Paris, en France' when t < 0.90 then 'compétition sportive'
    else null end cat) c
on conflict (lang, wikipedia_title) do nothing;
select c from idx where tab = 'cards' \gexec
select wm.rebuild_draw_pool();
insert into wm.card_source (card_id, page_id) select id, 10 + 4 * row_number() over () from public.cards;
insert into wm.card_media (card_id, file, author, license, license_url)
select id, 'Image_' || md5(id::text) || '.jpg', bench.prenom(hashtext(id::text)::bigint & 1023) || ' (photographe)', 'CC BY-SA 4.0',
  'https://creativecommons.org/licenses/by-sa/4.0/' from public.cards where image_url is not null;

-- Cartes numérotées sans trou, dans un ordre sans rapport avec leur titre, pour tirer au hasard par jointure : une rareté y a la part du
-- catalogue, comme au tirage (C8).
create temp table carte as
select row_number() over (order by md5(wikipedia_title))::int k, id card_id, wikipedia_title title, rarity, category, atk, def from public.cards;
create unique index on carte (k);
analyze carte;
select count(*) as n_cards from carte \gset

-- Copies : 1 à :whales sont les baleines, puis une densité en 1/√n (aux volumes par défaut, 11 000 copies au plus, 19 en médiane). Insérées
-- dans l'ordre des dates : celles d'un joueur sont dispersées dans toute la table, comme en production.
insert into public.user_cards (user_id, card_id, count, starred, is_shiny, snapshot_title, snapshot_rarity, snapshot_category, snapshot_atk, snapshot_def, obtained_at)
select bench.uid(x.owner), c.card_id, case when bench.u(x.n, 40) < 0.015 then 2 + bench.h(x.n, 41, 3) else 1 end, bench.u(x.n, 42) < 0.01,
  c.rarity = 'L' and bench.u(x.n, 43) < 0.01, c.title, c.rarity, c.category, c.atk, c.def, x.at
from (select n, case when n <= :whales::bigint * :whale_copies then 1 + n % :whales else :whales + 1 + floor((:players - :whales) * bench.u(n, 44) ^ 2)::int end owner,
    1 + floor(:n_cards * bench.u(n, 45))::int k, now() - interval '120 days' * bench.u(n, 46) ^ 2 as at
  from generate_series(1, :copies) n) x
join carte c using (k)
order by x.at;
select c from idx where tab = 'user_cards' \gexec
insert into wm.user_rarity_counts (user_id, snapshot_rarity, is_shiny, rows, copies)
select user_id, snapshot_rarity, is_shiny, count(*), sum(count) from public.user_cards group by 1, 2, 3;
-- Les copies les plus récentes de chacun : celles que l'on étiquette et que l'on échange.
create temp table recent as select *, count(*) over (partition by user_id) nb from (
  select row_number() over (partition by user_id order by obtained_at desc, id) r, id, user_id, card_id, snapshot_rarity, is_shiny from public.user_cards) x where r <= 110;
create index on recent (user_id);
analyze recent;

-- Un joueur sur quatre a deux étiquettes, sur ses 8 dernières copies ; 4 souhaits par joueur, sur les cartes les plus demandées.
insert into public.tags (id, user_id, name) select bench.id('tag' || n || '-' || t), bench.uid(n), 'perso ' || t
from generate_series(1, :players / 4) n, generate_series(1, 2) t;
insert into public.user_card_tags (user_card_id, tag_id)
select k.id, bench.id('tag' || n || '-' || 1 + k.r % 2) from generate_series(1, :players / 4) n join recent k on k.user_id = bench.uid(n) and k.r <= 8;
insert into public.wishlist_items (user_id, card_id) select bench.uid(1 + bench.h(n, 51, :players)), c.card_id
from generate_series(1, :players * 4) n join carte c on c.k = 1 + floor(:n_cards * bench.u(n, 52) ^ 3)::int on conflict do nothing;

-- Marché : enchères passées, puis en cours (fin dans 6 à 30 h, pour que rien n'échoie de soi-même pendant un tir), séquestre compris. Trois
-- sur cinq ont 1 à 5 mises, jamais du vendeur ni deux fois du même joueur.
create temp table enchere as
select n, n > :settled active, bench.id('enchere' || n) id, 1 + (n::bigint * 7919) % :players seller, c.*, 10 + bench.h(n, 60, 490) base,
  case when bench.u(n, 64) < 0.6 then 1 + bench.h(n, 66, 5) else 0 end n_bids,
  case when n > :settled then now() - interval '18 hours' * bench.u(n, 61) else now() - interval '90 days' * bench.u(n, 62) - interval '1 day' end created
from generate_series(1, :settled + :active) n join carte c on c.k = 1 + floor(:n_cards * bench.u(n, 63) ^ 1.5)::int;
create temp table mise as
select bench.id('mise' || n || '-' || j) id, a.id auction_id, a.active, a.seller, j, n_bids, 1 + (seller + 16 + 101 * j) % :players bidder,
  ceil(base * power(1.1, j - 1))::int + j amount, created + d * j / (n_bids + 1) as at, created + d * (j + 1) / (n_bids + 1) relance
from enchere a cross join lateral (select least(interval '5 hours', now() - created) d) x cross join lateral generate_series(1, n_bids) j;
analyze mise;
insert into public.auctions (id, seller_id, card_id, user_card_id, snapshot_rarity, snapshot_atk, snapshot_def, snapshot_search_document, base_amount,
  listing_base_amount, current_bid, current_bidder_id, bids_count, final_price, status, end_at, created_at, settled_at, winner_id)
select a.id, bench.uid(a.seller), a.card_id, bench.id('sequestre' || a.n), a.rarity, a.atk, a.def, concat_ws(' ', a.title, a.category, left(c.summary, 300)),
  a.base, a.base, b.amount, bench.uid(b.bidder), a.n_bids, case when not a.active then b.amount end,
  (case when a.active then 'active' when b.id is null then 'settled_unsold' else 'settled_sold' end)::public.auction_status,
  a.created + case when a.active then interval '24 hours' + interval '6 hours' * bench.u(a.n, 65) else interval '6 hours' end, a.created,
  case when not a.active then a.created + interval '6 hours 5 seconds' end, case when not a.active then bench.uid(b.bidder) end
from enchere a join public.cards c on c.id = a.card_id left join mise b on b.auction_id = a.id and b.j = b.n_bids;
insert into public.auction_bids (id, auction_id, bidder_id, amount, placed_at) select id, auction_id, bench.uid(bidder), amount, at from mise order by at;
-- Jamais l'alias k : to_jsonb(k) prendrait la colonne k d'enchere, un numéro, et aucune enchère ne pourrait finir ni être retirée.
insert into wm.auction_escrow (auction_id, user_card, duration_minutes)
select a.id, to_jsonb(copie), 1440 from enchere a
cross join lateral (select bench.id('sequestre' || a.n) id, bench.uid(a.seller) user_id, a.card_id, 1 count, false starred, false is_shiny, a.title snapshot_title,
  a.rarity snapshot_rarity, a.category snapshot_category, a.atk snapshot_atk, a.def snapshot_def, a.created obtained_at) copie where a.active;

-- Amis : 5 par joueur en moyenne, plus d'un millier pour le joueur 1 ; une demande sur dix attend. Échanges, batailles et messages se font
-- entre amis (table ami, les paires acceptées), comme l'application l'exige : un tir peut les accepter ou les poursuivre.
create temp table paire as select distinct on (least(a, b), greatest(a, b)) a, b, bench.u(n, 70) < 0.9 amis, now() - interval '90 days' * bench.u(n, 71) as at
from (select n, 1 + floor(:players * bench.u(n, 72) ^ 2)::int a, 1 + bench.h(n, 73, :players) b from generate_series(1, :friends) n) x
where a <> b order by least(a, b), greatest(a, b), n;
insert into public.friendships (requester_id, addressee_id, status, created_at)
select bench.uid(a), bench.uid(b), case when amis then 'accepted' else 'pending' end::public.friendship_status, at from paire;
create temp table ami as select row_number() over (order by bench.u(a::bigint * :players + b, 74))::int k, bench.uid(a) a, bench.uid(b) b from paire where amis;
create unique index on ami (k);
analyze ami;
select count(*) as n_ami from ami \gset

-- Échanges : 1 à 8 cartes par côté, 100 pour un sur cent (moins si le joueur en a moins), prises à partir d'une copie qui change avec n : deux
-- échanges d'un même joueur se disputent rarement la même. Au moins une carte en tout, comme dans wm.create_trade.
create temp table echange as
select n, bench.id('echange' || n) id, a, b, n > :closed pending, bench.u(n, 80) x,
  case when bench.u(n, 82) < 0.01 then 100 else 1 + floor(8 * bench.u(n, 83) ^ 2)::int end taille,
  now() - case when n > :closed then interval '100 hours' * bench.u(n, 87) else interval '8 days' + interval '100 days' * bench.u(n, 81) end created
from generate_series(1, :closed + :pending) n join ami on k = 1 + bench.h(n, 84, :n_ami);
insert into public.trade_items (trade_id, offered_by, user_card_id, card_id, snapshot_rarity, is_shiny)
select t.id, k.user_id, k.id, k.card_id, k.snapshot_rarity, k.is_shiny from echange t
join recent k on k.user_id in (t.a, t.b) and (k.r + t.n) % k.nb < t.taille;
insert into public.trades (id, status, initiator_id, recipient_id, initiator_wikibidous, recipient_wikibidous, created_at, updated_at, accepted_at, completed_at, closed_at, expires_at)
select id, (case when pending then 'pending' when ok then 'accepted' when x < 0.75 then 'declined' when x < 0.9 then 'cancelled' else 'expired' end)::public.trade_status,
  a, b, case when n % 3 = 0 then 50 else 0 end, case when n % 5 = 0 then 20 else 0 end, created, fin, case when ok then fin end, case when ok then fin end,
  case when not pending then fin end, created + interval '168 hours'
from (select *, not pending and x < 0.55 ok, created + case when pending then interval '0' else interval '1 hour' end fin from echange) t
where exists (select from public.trade_items i where i.trade_id = t.id);

insert into public.battles (id, challenger_id, opponent_id, winner_id, status, game_state, created_at, updated_at, end_reason)
select bench.id('bataille' || n), a, b, case when bench.u(n, 90) < 0.5 then a else b end, 'completed',
  jsonb_build_object('phase', 'over', 'guildPoints', 500, 'players', jsonb_build_object(a, '{"hp": 0}'::jsonb, b, '{"hp": 1200}'::jsonb)), at, at + interval '20 minutes', 'ko'
from (select n, a, b, now() - interval '20 minutes' - interval '30 days' * bench.u(n, 93) as at from generate_series(1, :battles) n join ami on k = 1 + bench.h(n, 91, :n_ami)) x;

-- Conversations par tranches de 12 messages ; autant de notifications.
insert into public.chat_messages (sender_id, recipient_id, content, read, created_at)
select case when n % 2 = 0 then a else b end, case when n % 2 = 0 then b else a end, 'Message ' || n || ' : tu veux échanger ta ' || bench.nom(n % 9216) || ' ?',
  bench.u(n, 100) < 0.95, now() - interval '60 days' * bench.u(n, 101)
from generate_series(1, :messages) n join ami on k = 1 + bench.h(n / 12, 102, :n_ami);
insert into public.notifications (user_id, type, data, read, created_at)
select bench.uid(1 + floor(:players * bench.u(i, 110) ^ 2)::int), 'wishlist_listed',
  -- Forme de wm.notification_data (2490) : sans rarity, wm.notifications_list ne lirait pas la carte.
  jsonb_build_object('auction_id', e.id, 'card_id', e.card_id, 'card_title', e.title, 'wikipedia_title', e.title, 'rarity', e.rarity,
    'amount', e.base, 'end_at', e.created + interval '24 hours'), bench.u(i, 111) < 0.7, now() - interval '30 days' * bench.u(i, 112)
from generate_series(1, :messages) i join enchere e on e.n = 1 + bench.h(i, 113, :settled + :active);

-- Guildes : trois joueurs sur cinq, tailles inégales, sous le plafond de 200 ; points de chaque semaine comptés comme wm.guild_score_add
-- (victoires et ventes depuis l'entrée du joueur).
insert into public.guilds (id, name, leader_id, created_at) select bench.id('guilde' || g), bench.nom(g) || ' ' || g, bench.uid(g), now() - interval '100 days'
from generate_series(1, :guilds) g;
insert into public.guild_members (guild_id, user_id, role, joined_at)
select bench.id('guilde' || case when n <= :guilds then n else 1 + floor(:guilds * bench.u(n, 120) ^ 1.1)::int end), bench.uid(n),
  case when n <= :guilds then 'leader' else 'member' end::public.guild_role, now() - interval '99 days' * bench.u(n, 121)
from generate_series(1, :players * 3 / 5) n;
insert into wm.guild_member_scores (guild_id, week_start, user_id, wins, score_battles, score_wb)
select m.guild_id, wm.week_start(x.at), m.user_id, sum(x.win), sum(x.win * 500), sum(x.wb) from public.guild_members m
join (select winner_id user_id, updated_at as at, 1 win, 0 wb from public.battles
  union all select seller_id, settled_at, 0, final_price from public.auctions where status = 'settled_sold') x on x.user_id = m.user_id and x.at >= m.joined_at
group by 1, 2, 3;
insert into public.guild_weekly_scores (week_start, guild_id, score_battles, score_wb)
select week_start, guild_id, sum(score_battles), sum(score_wb) from wm.guild_member_scores group by 1, 2;
insert into public.guild_chat_messages (guild_id, user_id, content, created_at)
select guild_id, user_id, 'Bonsoir la guilde, message ' || i, joined_at + (now() - joined_at) * i / 4 from public.guild_members, generate_series(1, 3) i;

-- Grand livre : une ouverture qui couvre tout ce qui précède, puis mises, remboursements, règlements, échanges et batailles.
insert into wm.wb_ledger (user_id, delta, reason, ref, balance_after, created_at)
select user_id, delta, reason, ref, sum(delta) over (partition by user_id order by at, reason, ref), at from (
  select bench.uid(n) user_id, 100000 delta, 'opening' reason, 'opening' ref, now() - interval '200 days' as at from generate_series(1, :players) n
  union all select bench.uid(bidder), -amount, 'bid', 'bid:' || id, at from mise
  union all select bench.uid(bidder), amount, 'refund', 'refund:' || id, relance from mise where j < n_bids
  union all select seller_id, final_price, 'settle', 'settle:' || id, settled_at from public.auctions where status = 'settled_sold'
  union all select v.u, v.d, 'trade', 'trade:' || t.id, t.accepted_at from public.trades t cross join lateral (values
    (t.initiator_id, t.recipient_wikibidous - t.initiator_wikibidous), (t.recipient_id, t.initiator_wikibidous - t.recipient_wikibidous)) v (u, d)
    where t.status = 'accepted' and v.d <> 0
  union all select v.u, case when v.u = b.winner_id then 50 else 10 end, 'battle', 'battle:' || b.id, b.updated_at
    from public.battles b cross join lateral (values (b.challenger_id), (b.opponent_id)) v (u)) l
order by at, reason, ref;

-- Joueurs, une fois leur solde et leurs compteurs connus : vérifiés pour 30 jours, 1 000 paquets en stock (aucun tir ne doit tomber sur un
-- stock vide).
insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, created_at, updated_at, raw_user_meta_data,
  confirmation_token, recovery_token, email_change_token_new, email_change)
select '00000000-0000-0000-0000-000000000000', bench.uid(n), 'authenticated', 'authenticated', 'j' || n || '@test.local', now(), now(), now(), '{}', '', '', '', ''
from generate_series(1, :players) n;
insert into public.profiles (id, username, is_public, created_at, is_pro, packs_remaining, last_seen_at, wikibidous_balance)
select bench.uid(n), lower(translate(bench.prenom(bench.h(n, 30, 80)), 'éÉïçèêô', 'eEiceeo')) || '_' || n, bench.u(n, 31) < 0.85,
  now() - interval '200 days', bench.u(n, 33) < 0.05, 1000, now() - interval '10 days' * bench.u(n, 34), l.solde
from generate_series(1, :players) n join (select user_id, sum(delta) solde from wm.wb_ledger group by 1) l on l.user_id = bench.uid(n);
insert into wm.user_state (user_id, human_verified_until) select id, now() + interval '30 days' from public.profiles;
insert into wm.user_prefs (user_id) select id from public.profiles;
insert into wm.user_stats (user_id, packs_opened, cards_obtained, battles_won)
select p.id, coalesce(k.c, 0) / 5, coalesce(k.c, 0), coalesce(w.n, 0) from public.profiles p
left join (select user_id, sum(copies) c from wm.user_rarity_counts group by 1) k on k.user_id = p.id
left join (select winner_id, count(*) n from public.battles group by 1) w on w.winner_id = p.id;

set session_replication_role = origin;
-- Sans statistiques, un échange 100 ↔ 100 passe de 0,1 à 2,4 s ; sans carte de visibilité, chaque lecture par index relit la table.
vacuum analyze;
do $$ declare v jsonb := wm.check_invariants(); begin
  if v <> '[]' then raise exception 'seed.sql : invariants violés : %', left(v::text, 500); end if;
end $$;
