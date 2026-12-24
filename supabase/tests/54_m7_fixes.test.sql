-- Restes du M7 côté base (2540_wm_m7_fixes.sql) : enchères en cours comptées, débit de Checkout et du Portail, invitation de guilde
-- répétée, ligne trade: d'un échange non accepté.
-- Une seule transaction pour tout le fichier (now() figé) : une fenêtre se vieillit en reculant ses lignes.

-- Exécute p_sql et renvoie le detail JSON de l'erreur P0001 levée (null si aucune) ; l'effet de p_sql n'est annulé que si p_sql lève.
create function pg_temp.err(p_sql text) returns jsonb language plpgsql as $$
declare d text; begin
  execute p_sql;
  return null;
exception when sqlstate 'P0001' then
  get stacked diagnostics d = pg_exception_detail;
  return d::jsonb;
end $$;

create function pg_temp.inv(p_label text) returns void language plpgsql as $$ begin
  assert wm.check_invariants() = '[]'::jsonb, p_label || ' : ' || wm.check_invariants()::text;
end $$;

-- Joueur vérifié (fenêtres anti-bot remises à zéro).
create function pg_temp.player(p_name text, p_balance int default 0) returns uuid language plpgsql as $$
declare u uuid := tests.make_user(p_name, p_balance); begin
  perform wm.set_human_verified(u);
  return u;
end $$;

-- Refus de wm.rate_take, corps entier.
create function pg_temp.slow(p_retry int) returns jsonb language sql as $$
  select jsonb_build_object('status', 429, 'error', 'Le site demande de ralentir', 'message', 'Le site demande de ralentir', 'retry_after', p_retry)
$$;

-- Notifications d'invitation reçues.
create function pg_temp.invited(p_uid uuid) returns bigint language sql as $$
  select count(*) from public.notifications where user_id = p_uid and type = 'guild_invite'
$$;

select pg_temp.inv('début de 54');

-- rate_limits : une base d'avant 2540, dont l'opérateur a réglé contact, reçoit les deux clés et garde son réglage ; au rejeu, une clé neuve
-- réglée garde aussi le sien.
update wm.config set value = (value - '{stripe_checkout,stripe_portal}'::text[]) || '{"contact": {"count": 7, "window_s": 3600}}'
where key = 'rate_limits';
\ir ../migrations/2540_wm_m7_fixes.sql
do $$ begin
  assert (select value from wm.config where key = 'rate_limits') = '{"contact": {"count": 7, "window_s": 3600},
    "email_change": {"count": 3, "window_s": 3600}, "stripe_checkout": {"count": 10, "window_s": 3600},
    "stripe_portal": {"count": 30, "window_s": 3600}}', (select value::text from wm.config where key = 'rate_limits');
  update wm.config set value = value || '{"stripe_checkout": {"count": 4, "window_s": 60}}' where key = 'rate_limits';
end $$;
\ir ../migrations/2540_wm_m7_fixes.sql
do $$ begin
  assert (select value -> 'stripe_checkout' from wm.config where key = 'rate_limits') = '{"count": 4, "window_s": 60}', 'réglage écrasé';
  update wm.config set value = value || '{"contact": {"count": 3, "window_s": 3600}, "stripe_checkout": {"count": 10, "window_s": 3600}}'
  where key = 'rate_limits';
end $$;

-- « Mes enchères » : quatre enchères misées (en tête, surenchérie, gagnée, perdue), deux en cours. La liste les garde toutes, et chaque page
-- rend le même compte.
do $$ declare p uuid := pg_temp.player('M7Mise', 1000); q uuid := pg_temp.player('M7Rival', 1000); s uuid := pg_temp.player('M7Vend');
  c uuid := tests.image_card('M7 enchères'); a uuid[]; r jsonb; r2 jsonb; begin
  a := array(select (wm.create_auction(s, (wm.grant_copy(s, c, false)).id, 10, 60) ->> 'id')::uuid from generate_series(1, 4));
  perform wm.place_bid(p, x, 10) from unnest(a) x;
  perform wm.place_bid(q, x, 11) from unnest(array[a[2], a[4]]) x;
  update public.auctions set end_at = now() - interval '1 minute' where id in (a[3], a[4]);
  perform wm.settle_auction(x) from unnest(a[3:4]) x;
  r := wm.market_mine_lists(p);
  r2 := wm.market_mine_lists(p, 2);
  assert r #> '{counts,bidding}' = '2' and r2 #> '{counts,bidding}' = '2', format('compte : %s puis %s', r -> 'counts', r2 -> 'counts');
  assert jsonb_array_length(r -> 'bidding') = 4 and r2 -> 'bidding' = '[]', 'liste : ' || (r -> 'bidding')::text;
  assert (select jsonb_object_agg(e ->> 'id', e -> 'my_state') from jsonb_array_elements(r -> 'bidding') e)
    = jsonb_build_object(a[1], 'leading', a[2], 'outbid', a[3], 'won', a[4], 'lost'), 'états : ' || (r -> 'bidding')::text;
  perform pg_temp.inv('mes enchères');
end $$;

-- Checkout : dix demandes par heure et par joueur, la onzième en 429 jusqu'à la sortie de la plus ancienne ; un article inconnu est refusé
-- avant le débit ; un autre joueur n'est pas touché ; la fenêtre passée, la demande repasse.
do $$ declare u uuid := pg_temp.player('M7Achat'); o uuid := pg_temp.player('M7Achat2'); q text := 'select wm.stripe_checkout_prepare(%L, %L)';
  d jsonb; begin
  for i in 1..10 loop
    assert wm.stripe_checkout_prepare(u, 'wb_2500') = jsonb_build_object('customer_id', null, 'email', u || '@test.local'), 'demande ' || i;
  end loop;
  update wm.rate_events set at = now() - interval '50 minutes' where user_id = u;
  d := pg_temp.err(format(q, u, 'wb_2500'));
  assert d = pg_temp.slow(600), coalesce(d::text, 'onzième acceptée');
  assert pg_temp.err(format(q, u, 'x')) ->> 'error' = 'Article inconnu', 'article refusé après le débit';
  assert wm.stripe_checkout_prepare(o, 'wb_2500') ->> 'email' = o || '@test.local', 'autre joueur';
  update wm.rate_events set at = now() - interval '61 minutes' where user_id = u;
  assert wm.stripe_checkout_prepare(u, 'wb_2500') ->> 'email' = u || '@test.local', 'fenêtre passée';
  perform pg_temp.inv('checkout');
end $$;

-- Portail : trente demandes par heure, un joueur suspendu servi (il doit pouvoir résilier), la 31e en 429 ; sans Customer, le 404 d'abord.
do $$ declare u uuid := pg_temp.player('M7Portail'); q text := 'select wm.stripe_portal_prepare(%L)'; d jsonb; begin
  insert into wm.stripe_customers (customer_id, user_id) values ('cus_bench_m7', u);
  insert into wm.sanctions (user_id, kind, reason) values (u, 'suspension', 'test');
  for i in 1..30 loop
    assert wm.stripe_portal_prepare(u) = '{"customer_id": "cus_bench_m7"}', 'demande ' || i;
  end loop;
  d := pg_temp.err(format(q, u));
  assert d = pg_temp.slow(3600), coalesce(d::text, 'trente et unième acceptée');
  delete from wm.stripe_customers where user_id = u;
  assert pg_temp.err(format(q, u)) ->> 'code' = 'no_customer', '404 après le débit';
  perform pg_temp.inv('portail');
end $$;

-- Invitation répétée : même inviteur, même joueur, moins d'une heure → même réponse, sans notification ni instant réécrit ; un autre membre
-- notifie, puis l'inviteur d'avant aussi (l'invitation n'est plus la sienne) ; une heure passée, il notifie de nouveau.
do $$ declare a uuid := pg_temp.player('M7GuiA'); b uuid := pg_temp.player('M7GuiB'); m uuid := pg_temp.player('M7GuiM');
  g uuid; t timestamptz; begin
  insert into public.friendships (requester_id, addressee_id, status) values (a, b, 'accepted'), (a, m, 'accepted'), (m, b, 'accepted');
  g := (wm.guild_create(a, 'Guilde M7') -> 'guild' ->> 'id')::uuid;
  perform wm.guild_invite(a, m);
  perform wm.guild_join(m, g);
  assert wm.guild_invite(a, b) = '{"ok": true}', 'première';
  select created_at into t from wm.guild_invites where guild_id = g and user_id = b;
  assert wm.guild_invite(a, b) = '{"ok": true}', 'répétée';
  assert pg_temp.invited(b) = 1, format('répétée : %s notifications', pg_temp.invited(b));
  assert (select created_at = t and inviter_id = a from wm.guild_invites where guild_id = g and user_id = b), 'instant réécrit';
  perform wm.guild_invite(m, b);
  assert pg_temp.invited(b) = 2, format('autre membre : %s notifications', pg_temp.invited(b));
  assert (select created_at > t and inviter_id = m from wm.guild_invites where guild_id = g and user_id = b), 'ligne de l''autre membre';
  perform wm.guild_invite(a, b);
  assert pg_temp.invited(b) = 3, format('inviteur d''avant : %s notifications', pg_temp.invited(b));
  update wm.guild_invites set created_at = clock_timestamp() - interval '59 minutes' where guild_id = g and user_id = b;
  perform wm.guild_invite(a, b);
  assert pg_temp.invited(b) = 3, format('à 59 minutes : %s notifications', pg_temp.invited(b));
  update wm.guild_invites set created_at = clock_timestamp() - interval '61 minutes' where guild_id = g and user_id = b;
  perform wm.guild_invite(a, b);
  assert pg_temp.invited(b) = 4, format('à 61 minutes : %s notifications', pg_temp.invited(b));
  assert (select created_at > t from wm.guild_invites where guild_id = g and user_id = b), 'instant gardé après une heure';
end $$;

-- trade_money : deux lignes de somme nulle sur un échange qui n'est pas accepté, quel que soit son statut : deux violations ; accepté : aucune.
do $$ declare a uuid := pg_temp.player('M7Troc1'); b uuid := pg_temp.player('M7Troc2', 10); t uuid; s public.trade_status; d jsonb; begin
  insert into public.trades (initiator_id, recipient_id, expires_at) values (a, b, now() + interval '1 hour') returning id into t;
  perform wm.wallet_apply(a, 5, 'trade', 'trade:' || t);
  perform wm.wallet_apply(b, -5, 'trade', 'trade:' || t);
  foreach s in array array_remove(enum_range(null::public.trade_status), 'accepted') loop
    update public.trades set status = s where id = t;
    d := wm.check_invariants();
    assert jsonb_array_length(d) = 2 and d @> jsonb_build_array(jsonb_build_object('check', 'trade_money', 'ref', 'trade:' || t, 'user_id', a),
      jsonb_build_object('check', 'trade_money', 'ref', 'trade:' || t, 'user_id', b)), format('%s : %s', s, d);
  end loop;
  update public.trades set status = 'accepted' where id = t;
  perform pg_temp.inv('échange accepté');
end $$;

-- Verrous : lock_timeout posé avant le verrou du joueur, lui-même pris avant wm.rate_take (deux demandes simultanées ne se croisent pas).
do $$ declare fs text[] := array['stripe_checkout_prepare', 'stripe_portal_prepare']; begin
  assert tests.lock_timeout_violations(fs) is null, tests.lock_timeout_violations(fs);
  assert (select bool_and(strpos(prosrc, 'wm.lock_user(') between 1 and strpos(prosrc, 'wm.rate_take(')) from pg_proc
    where pronamespace = 'wm'::regnamespace and proname = any (fs)), 'débit compté hors du verrou';
end $$;
