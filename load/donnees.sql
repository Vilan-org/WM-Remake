-- Qui fait quoi pendant un tir : listes JSON écrites dans :dossier, lues par load/k6.js. Joueurs désignés par leur numéro, parmi les
-- :joueurs premiers (ceux qui ont un cookie) ; :duree est celle du plus long palier, chauffe comprise, en secondes : assez de cibles pour ne jamais
-- resservir.
\set ON_ERROR_STOP on
\pset format unaligned
\pset tuples_only on
set client_min_messages = warning;
create temp table j as select n, bench.uid(n) id from generate_series(1, :joueurs) n;
create unique index on j (id);
create temp table engagee as select distinct i.offered_by, i.card_id from public.trade_items i join public.trades t on t.id = i.trade_id and t.status = 'pending';
create index on engagee (offered_by, card_id);
analyze j;
analyze engagee;

\o :dossier/uids.json
select json_agg(id order by n) from j;

-- [id, vendeur, joueur en tête, prochaine mise] : les plus récentes, qui finissent les dernières.
\o :dossier/encheres.json
select json_agg(json_build_array(a.id, v.n, t.n, a.min)) from (select *, wm.min_next_bid(x) min from public.auctions x where status = 'active'
  order by end_at desc limit 100 * :duree + 100) a left join j v on v.id = a.seller_id left join j t on t.id = a.current_bidder_id;

-- Copies libres (ni échange en attente, ni baleine), au hasard : 40 défausses par seconde, le reste en vente.
create temp table libre as
select row_number() over () k, x.* from (select j.n, c.id, c.card_id from public.user_cards c join j on j.id = c.user_id
  where j.n > 10 and not exists (select from engagee e where e.offered_by = c.user_id and e.card_id = c.card_id)
  order by random() limit 44 * :duree) x;
\o :dossier/defausses.json
select json_agg(json_build_array(n, id)) from libre where k <= 41 * :duree;
\o :dossier/ventes.json
select json_agg(json_build_array(n, card_id)) from libre where k > 41 * :duree;

-- Échanges en attente dont aucune copie n'est promise ailleurs : le destinataire peut accepter chacun.
\o :dossier/echanges.json
select json_agg(json_build_array(j.n, t.id)) from (select * from public.trades t where status = 'pending' and not exists (
    select from public.trade_items i join public.trade_items autre on autre.user_card_id = i.user_card_id and autre.trade_id <> i.trade_id
    join public.trades u on u.id = autre.trade_id and u.status = 'pending' where i.trade_id = t.id)) t
join j on j.id = t.recipient_id;

-- [joueur, uid de l'ami, pseudo de l'ami] : profil public, pour que sa page se lise.
create temp table ami as select a.n, a.id, b.n n_ami, b.id ami, p.username, p.is_public from public.friendships f
join j a on a.id = f.requester_id join j b on b.id = f.addressee_id join public.profiles p on p.id = b.id
where f.status = 'accepted' and a.n > 10 and b.n > 10;
\o :dossier/amis.json
select json_agg(json_build_array(n, ami, username)) from (select * from ami where is_public order by random() limit 5000) x;

-- [joueur, uid, ses 3 cartes] de l'auteur du défi puis de son ami ; un seul défi par auteur (3 par jour). Cartes qu'aucun autre
-- scénario ne sort de sa main pendant le tir : ni défausse, ni vente, ni échange en attente.
create temp table main as select n, id, (select json_agg(card_id) from (select distinct on (c.card_id) c.card_id from public.user_cards c
    where c.user_id = j.id and not exists (select from libre l where l.id = c.id)
      and not exists (select from engagee e where e.offered_by = c.user_id and e.card_id = c.card_id) order by c.card_id limit 3) x) cartes
from j where n in (select n from ami union select n_ami from ami);
\o :dossier/batailles.json
select json_agg(json_build_array(a.n, a.id, a.cartes, b.n, b.id, b.cartes)) from (select distinct on (n) n, n_ami from ami order by n, n_ami) d
join main a using (n) join main b on b.n = d.n_ami where json_array_length(a.cartes) = 3 and json_array_length(b.cartes) = 3;
\o
