-- Limites du jeu ouvertes pour les tirs (load/seed.sql, load/bench/setup.sql), sur la base du banc seulement : lancé ailleurs (la démo),
-- il s'arrête avant toute écriture, et avec lui le fichier qui l'inclut s'il a posé ON_ERROR_STOP avant l'inclusion.
\set ON_ERROR_STOP on
do $$ begin
  if current_database() <> 'wm_test' then
    raise exception 'charge : base wm_test du banc seulement, pas %', current_database();
  end if;
end $$;

-- Ni rafale ni plafond : un joueur revient bien plus vite qu'un humain, le tir ne mesurerait que des refus.
update wm.config set value = '0' where key = 'open_min_interval_s';
update wm.config set value = '1000000' where key = 'open_daily_cap';
update wm.config set value = '{"count": 1000000, "window_s": 60}' where key in ('open_burst', 'market_bid_burst', 'market_list_burst');
update wm.config set value = '{"free": 100000, "pro": 100000}' where key = 'max_concurrent_auctions';
-- Minimum suivant = mise + 1 : au ratio 1,1, l'enchère disputée dépasserait tout solde après environ 190 mises.
update wm.config set value = '{"ratio": 1}' where key = 'bid_increment';
