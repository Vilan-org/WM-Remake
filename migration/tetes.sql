-- Pose :tetes, la requête des enchères menées, commune à preflight.sql (qui les contrôle) et à backfill.sql (qui les débite) : la mise du meneur
-- est sa dernière, celle que wm.place_bid (1620) lui rendrait. couverte : elle vaut current_bid ; debitee : le grand livre, s'il existe, l'a déjà.
select format($q$select distinct on (a.id) a.id, a.current_bidder_id as meneur, a.current_bid as mise, 'bid:' || b.id as ref,
    b.amount = a.current_bid as couverte, %s as debitee
  from public.auctions a left join public.auction_bids b on b.auction_id = a.id and b.bidder_id = a.current_bidder_id
  where a.status = 'active' and a.current_bidder_id is not null order by a.id, b.placed_at desc$q$,
  case when to_regclass('wm.wb_ledger') is null then 'false'
    else $q$exists (select from wm.wb_ledger l where l.reason = 'bid' and l.ref = 'bid:' || b.id)$q$ end) as tetes \gset
