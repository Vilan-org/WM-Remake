-- Requêtes communes à preflight.sql, qui en fait des lignes du contrôle, et à backfill.sql, qui refuse sur les mêmes. Ce qui est déjà au séquestre
-- ou au grand livre, quand ils existent, ne compte plus.
--   :tetes   enchères menées, ou sans meneur malgré une mise à hauteur de current_bid. La mise du meneur est sa dernière, celle que wm.place_bid
--            (1620) lui rendrait. couverte : elle vaut current_bid, et bids_count, seul lu par wm.cancel_auction (1610), n'est pas à zéro ; faux
--            ou null, l'enchère se contredit. debitee : le grand livre a déjà cette mise.
--   :ventes  copies en vente qui ne peuvent pas aller seules au séquestre et en revenir : en pile, en vente deux fois, ou en vitrine ou en avatar
--            ailleurs qu'à une seule place chez leur vendeur. Une copie déjà sortie de user_cards (« supprimee ») ne compte pas.
--   :cles    clés étrangères vers user_cards autres que les trois du miroir, « on delete » compris : toute mise en vente retire la copie de
--            user_cards, ce qui échouerait ou emporterait leurs lignes sans retour.
select format($q$select distinct on (a.id) a.id, a.current_bidder_id as meneur, a.current_bid as mise, 'bid:' || b.id as ref,
    b.bidder_id = a.current_bidder_id and b.amount = a.current_bid and a.bids_count > 0 as couverte, %s as debitee
  from public.auctions a left join public.auction_bids b on b.auction_id = a.id
    and (b.bidder_id = a.current_bidder_id or a.current_bidder_id is null and b.amount >= coalesce(a.current_bid, 0))
  where a.status = 'active' and (a.current_bidder_id is not null or b.id is not null) order by a.id, b.placed_at desc$q$,
  case when to_regclass('wm.wb_ledger') is null then 'false'
    else $q$exists (select from wm.wb_ledger l where l.reason = 'bid' and l.ref = 'bid:' || b.id)$q$ end) as tetes,
format($q$select a.user_card_id as copie from public.auctions a join public.user_cards u on u.id = a.user_card_id
    left join public.showcase v on v.user_card_id = u.id left join public.profiles p on p.avatar_user_card_id = u.id
  where a.status = 'active' %s
  group by a.user_card_id, u.count
  having u.count > 1 or count(*) > 1 or bool_or(v.user_id <> u.user_id) or bool_or(p.id <> u.user_id)$q$,
  case when to_regclass('wm.auction_escrow') is not null
    then 'and not exists (select from wm.auction_escrow e where e.auction_id = a.id)' end) as ventes,
$q$select c.conrelid::regclass || '.' || quote_ident(c.conname) as cle
  from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
  where c.contype = 'f' and c.confrelid = 'public.user_cards'::regclass and (c.conrelid, a.attname, c.confdeltype) not in (
    ('public.profiles'::regclass, 'avatar_user_card_id', 'n'), ('public.user_card_tags'::regclass, 'user_card_id', 'c'),
    ('public.showcase'::regclass, 'user_card_id', 'c'))$q$ as cles \gset
