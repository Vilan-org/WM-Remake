#!/usr/bin/env bash
# Jeu de démo (demo/jeu.sql, demo/retrait.sql) : ses passages valident au fur et à mesure, donc un script et une copie jetable de la base.
# L'heure y est simulée : now() et clock_timestamp() y avancent des minutes de tests.clock, la même pour toutes les sessions.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
url="$(sed -E 's#/[^/?]*(\?.*)?$#/wm_demo_test\1#' <<<"$DATABASE_URL")"
q() { psql "$url" -qXAt -v ON_ERROR_STOP=1 "$@"; }
main() { psql "$DATABASE_URL" -qXAt -v ON_ERROR_STOP=1 "$@"; }
tmp="$(mktemp -d)"
cleanup() {
  wait
  main -c 'drop database if exists wm_demo_test with (force)' >/dev/null
  rm -rf "$tmp"
}
trap cleanup EXIT
fail() { echo "$1" >&2; q -c "select id, started_at, ended_at, objects, errors from wm_demo.runs where errors <> '[]' or ended_at is null order by id desc limit 5" >&2; exit 1; }
is() { [[ "$2" == "$3" ]] || fail "$1 : $2 au lieu de $3"; }
errors() { q -c "select coalesce(jsonb_agg(e), '[]') from wm_demo.runs, jsonb_array_elements(errors) e"; }

main -c 'drop database if exists wm_demo_test with (force)' -c "create database wm_demo_test template \"$(main -c 'select current_database()')\"" \
  -c 'alter database wm_demo_test set synchronous_commit = off'
[[ "$(q -c 'select count(*) > 0 from public.cards')" == t ]] || q -f "$root/supabase/seed.sql" >/dev/null
q >/dev/null <<'SQL'
set check_function_bodies = off;  -- wm_demo n'est pas encore là
create sequence tests.clock minvalue 0 start 0;
select setval('tests.clock', 0);
-- Corps d'une seule expression : le planificateur l'incorpore. Appelées telles quelles, ces deux fonctions intégrées resteraient celles du C.
create function tests.shift() returns interval language sql stable as $$ select last_value * interval '1 minute' from tests.clock $$;
create or replace function pg_catalog.now() returns timestamptz language sql stable as $$ select transaction_timestamp() + tests.shift() $$;
create or replace function pg_catalog.clock_timestamp() returns timestamptz language sql volatile as $$ select timeofday()::timestamptz + tests.shift() $$;

-- Lignes par table, et empreinte de celles qui citent un compte.
create function tests.prints(p_like text) returns jsonb language plpgsql as $$
declare t regclass; r record; j jsonb := '{}';
begin
  for t in select oid from pg_class where relkind = 'r' and relnamespace::regnamespace::text in ('public', 'wm', 'auth', 'wm_demo') order by oid::regclass::text loop
    execute format('select count(*) n, md5(string_agg(x::text, chr(10) order by x::text)) h from %s x where x::text like $1', t) into r using p_like;
    j := j || case when r.n > 0 then jsonb_build_object(t::text, r.n || ' ' || r.h) else '{}' end;
  end loop;
  return j;
end $$;

create function tests.demo(p_ord int) returns uuid language sql as $$ select user_id from wm_demo.players where ord = p_ord $$;
create function tests.live() returns int language sql as
$$ select count(*)::int from public.auctions a join wm_demo.players d on d.user_id = a.seller_id where a.status = 'active' and a.end_at > now() $$;

-- p_minutes de plus, les jobs du jeu, puis un passage.
create table tests.lives (before int, after int);
create procedure tests.pass(p_minutes int) language plpgsql as $$
declare n int;
begin
  perform setval('tests.clock', (select last_value + p_minutes from tests.clock));
  commit;
  n := tests.live();
  perform wm.settle_due_auctions(500);
  commit;
  perform wm.expire_trades();
  commit;
  perform wm.expire_battles();
  commit;
  call wm_demo.seed();
  insert into tests.lives values (n, tests.live());
  commit;
end $$;

-- Un vrai joueur qui mise sans arrêt pendant p_seconds : ses mises acceptées et les codes de ses refus.
create table tests.bids (code text);
create procedure tests.bidder(p_uid uuid, p_seconds int) language plpgsql as $$
declare v_end timestamptz := timeofday()::timestamptz + p_seconds * interval '1 second'; a public.auctions; v_code text;
begin
  while timeofday()::timestamptz < v_end loop
    perform wm.set_human_verified(p_uid);
    commit;
    select * into a from public.auctions where status = 'active' and end_at > now() and current_bidder_id is distinct from p_uid
    order by current_bidder_id in (select user_id from wm_demo.players) desc nulls last, random() limit 1;  -- là où le jeu mise
    begin
      perform wm.place_bid(p_uid, a.id, wm.min_next_bid(a));
      v_code := 'ok';
    exception when others then
      v_code := sqlstate;
    end;
    insert into tests.bids values (v_code);
    commit;
    perform pg_sleep(random() * 0.2);
  end loop;
end $$;
SQL

q -c "select setval('tests.clock', 90)" >/dev/null
is "heure simulée" "$(q -c "select now() - transaction_timestamp(), clock_timestamp() - now() < '1 second'")" "01:30:00|t"

# Pose rejouable, sans pg_cron puis avec (un double du sien) : un seul job.
q -f "$root/demo/jeu.sql" >/dev/null
q >/dev/null <<'SQL'
create schema cron;
create table cron.job (jobid bigint generated always as identity, jobname text primary key, schedule text, command text);
create function cron.schedule(text, text, text) returns bigint language sql as $$ insert into cron.job (jobname, schedule, command) values ($1, $2, $3)
  on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command returning jobid $$;
create function cron.unschedule(bigint) returns boolean language sql as $$ delete from cron.job where jobid = $1 returning true $$;
SQL
q -f "$root/demo/jeu.sql" >/dev/null
[[ "$(q -f "$root/demo/jeu.sql")" == *"demo_phare@demo.invalid|update auth.users set encrypted_password = "* ]] || fail "adresse et ligne du mot de passe non rendues"
is "job" "$(q -c "select jobname, schedule, command from cron.job")" "wm-demo|*/10 * * * *|call wm_demo.seed()"

# Un pseudo du jeu déjà pris par un vrai joueur, à la casse près : erreur, et rien d'écrit.
taken="$(q -c "select tests.make_user('demo_iris')")"
before="$(q -c "select tests.prints('%')")"
! q -c 'call wm_demo.seed()' 2>"$tmp/taken" || fail "pseudo pris accepté"
grep -q 'déjà pris.*Demo_Iris' "$tmp/taken" || { cat "$tmp/taken" >&2; fail "refus inattendu"; }
is "base après le refus" "$(q -c "select tests.prints('%')")" "$before"
q -c "delete from auth.users where id = '$taken'" >/dev/null

# Premier remplissage, puis un second passage qui n'a rien à faire.
q -c 'call wm_demo.seed()' -c 'call wm_demo.seed()'
is "erreurs du remplissage" "$(errors)" "[]"
is "comptes d'objets de deux passages de suite" "$(q -c 'select count(*), count(distinct objects), count(ended_at) from wm_demo.runs')" "2|1|2"
is "invariants" "$(q -c 'select wm.check_invariants()')" "[]"
is "contenu du jeu" "$(q -F ' ' <<'SQL'
select count(*), count(distinct m.guild_id), min(c.n) >= 60 and max(c.n) <= 150, bool_and(p.bio = 'Compte de démonstration.' and p.is_public),
  bool_and(p.username ~ '^Demo_' and u.email ~ '^demo_[a-z]+@demo\.invalid$' and u.encrypted_password is null), tests.live()
from wm_demo.players d join public.profiles p on p.id = d.user_id join auth.users u on u.id = d.user_id join public.guild_members m using (user_id)
cross join lateral (select count(*) n from public.user_cards where user_id = d.user_id) c
SQL
)" "12 2 t t t 24"
# Le compte présenté : ventes, mises, échanges reçus et envoyés, défi et demande reçus, succès à réclamer, vitrine pleine, messages non lus.
presented() {
  q -F ' ' <<'SQL'
select (select count(*) from public.auctions where seller_id = x and status = 'active') >= 2,
  (select count(distinct auction_id) from public.auction_bids b join public.auctions a on a.id = auction_id where bidder_id = x and a.status = 'active') >= 3,
  (select count(*) from public.trades where recipient_id = x and status = 'pending'),
  (select count(*) from public.trades where initiator_id = x and status = 'pending'),
  (select count(*) from public.battles where opponent_id = x and status = 'pending'),
  (select count(*) from public.battles where x in (challenger_id, opponent_id) and status = 'active'),
  (select count(*) from public.battles where x in (challenger_id, opponent_id) and status = 'completed') >= 6,
  (select count(*) from public.friendships where addressee_id = x and status = 'pending'),
  (select count(*) from public.showcase where user_id = x), (select count(*) from public.chat_messages where recipient_id = x and not read) > 0,
  (select count(*) from public.guild_members m join public.guild_members y using (guild_id) where y.user_id = x)
from tests.demo(1) x
SQL
}
is "compte présenté" "$(presented)" "t t 2 2 1 1 t 1 4 t 6"
is "succès à réclamer" "$(q -c 'select count(*) from public.user_achievements where user_id = tests.demo(1) and claimed_at is null')" 4

# Une présentation use ce qui attend le compte présenté, et lui retire un ami. Tant qu'il sert, le jeu ne joue pas à sa place ; le lendemain, tout
# est remis en état.
q >/dev/null <<'SQL'
select wm.access_seen(tests.demo(1));
select wm.friend_action(tests.demo(1), id, 'accept') from public.friendships where addressee_id = tests.demo(1) and status = 'pending';
select wm.trade_action(tests.demo(1), id, case when recipient_id = tests.demo(1) then 'decline' else 'cancel' end)
from public.trades where tests.demo(1) in (initiator_id, recipient_id) and status = 'pending';
select wm.battle_action(tests.demo(1), id, 'decline', '{}') from public.battles where opponent_id = tests.demo(1) and status = 'pending';
select wm.guild_kick(tests.demo(1), tests.demo(3));
select wm.friend_remove(tests.demo(1), id) from public.friendships
where tests.demo(1) in (requester_id, addressee_id) and tests.demo(2) in (requester_id, addressee_id);
update public.chat_messages set read = true where recipient_id = tests.demo(1) and not read;
SQL
q -c 'call wm_demo.seed()'
is "compte présenté en cours de présentation" "$(presented)" "t t 1 0 1 1 t 1 4 f 5"
# Demo_Nuage, accepté pendant la visite, l'a défié ; le jeu retire ensuite cette amitié : le défi, que personne ne peut plus accepter, est refusé.
q -c "update public.battles set challenger_id = tests.demo(12) where opponent_id = tests.demo(1) and status = 'pending'" -c 'call tests.pass(31)'
is "défis entre comptes qui ne sont plus amis" "$(q -c "select count(*) from public.battles where status = 'pending' and not wm.are_friends(challenger_id, opponent_id)")" 0
q -c 'call tests.pass(1500)' -c 'call tests.pass(10)'
is "compte présenté le lendemain" "$(presented)" "t t 2 2 1 1 t 1 4 t 6"
is "erreurs de la remise en état" "$(errors)" "[]"

# Une vraie joueuse, amie d'un compte du jeu, l'a en échange et en défi, mène une de ses ventes et a demandé le compte présenté en ami : une
# journée de passages (sans règlement) ne touche aucune de ses lignes.
real="$(q -c "select tests.make_user('vraie', 1000000)")"
q >/dev/null <<SQL
select wm.set_human_verified('$real');
select wm.friend_request('$real', tests.demo(2));
select wm.friend_action(tests.demo(2), (select id from public.friendships where requester_id = '$real'), 'accept');
select wm.friend_request('$real', tests.demo(1));
select wm.chat_send('$real', tests.demo(2), 'Bonjour !');
select wm.grant_copy('$real', card_id, false) from (select card_id from wm.draw_pool where rarity = 'C' order by seq limit 12) c;
select wm.create_trade('$real', tests.demo(2), (select jsonb_build_array(jsonb_build_object('user_card_id', id, 'card_id', card_id, 'offered_by', '$real'))
  from public.user_cards where user_id = '$real' limit 1), 0, 0);
select wm.battle_create('$real', tests.demo(2), 'UTC');
select wm.place_bid('$real', a.id, wm.min_next_bid(a)) from public.auctions a where seller_id = tests.demo(3) and status = 'active' order by end_at desc limit 1;
SQL
before="$(q -c "select tests.prints('%$real%')")"
[[ "$(q -c "select count(*) from jsonb_object_keys('$before'::jsonb)")" -ge 12 ]] || fail "empreinte trop pauvre : $before"
for _ in {1..24}; do q -c "select setval('tests.clock', (select last_value + 60 from tests.clock))" -c 'call wm_demo.seed()' >/dev/null; done
is "lignes de la vraie joueuse" "$(q -c "select tests.prints('%$real%')")" "$before"
is "erreurs de la journée" "$(errors)" "[]"

# 25 s de mises de six vrais joueurs pendant des passages en boucle : ni interblocage, ni refus technique, ni surenchère du jeu sur eux.
bidders=()
for i in 1 2 3 4 5 6; do
  uid="$(q -c "select tests.make_user('miseur$i', 100000000)")"
  q -c "call tests.bidder('$uid', 25)" & bidders+=($!)
done
passes=0
while kill -0 "${bidders[0]}" 2>/dev/null; do q -c 'call tests.pass(180)' >/dev/null; passes=$((passes + 1)); done
for p in "${bidders[@]}"; do wait "$p" || fail "client en erreur"; done
sleep 1  # statistiques versées à la fin des sessions
is "interblocages" "$(q -c 'select deadlocks from pg_stat_database where datname = current_database()')" 0
is "refus techniques" "$(q -c "select count(*) from tests.bids where code in ('40P01', '55P03')")" 0
[[ "$(q -c "select count(*) > 300 from tests.bids where code = 'ok'")" == t && $passes -ge 5 ]] || fail "charge trop faible : $(q -c 'select code, count(*) from tests.bids group by 1'), $passes passages"
is "mises du jeu au-dessus d'un vrai joueur" "$(q <<'SQL'
select count(*) from public.auction_bids b where bidder_id in (select user_id from wm_demo.players)
  and exists (select from public.auction_bids r where r.auction_id = b.auction_id and r.amount < b.amount and r.bidder_id not in (select user_id from wm_demo.players))
SQL
)" 0
is "erreurs sous la charge" "$(errors)" "[]"
is "invariants sous la charge" "$(q -c 'select wm.check_invariants()')" "[]"
echo "charge : $(q -c 'select code, count(*) from tests.bids group by 1' | tr '\n' ' ')en $passes passages"

# Sept jours, donc un lundi : au moins 20 ventes à chaque passage, avant comme après lui, sans erreur. La vraie joueuse y emporte une vente du
# jeu ; un compte du jeu presque vidé retrouve 60 cartes. Un échange que l'ami ne peut pas payer et un compte banni n'arrêtent aucune étape ;
# un avertissement ne change rien ; un compte seul dans sa guilde n'y écrit rien.
q >/dev/null <<SQL
select wm.set_human_verified('$real');
select wm.place_bid('$real', a.id, wm.min_next_bid(a)) from public.auctions a where seller_id in (select user_id from wm_demo.players) and status = 'active'
  and current_bidder_id is distinct from '$real' order by end_at desc limit 1;
select wm.bulk_discard(tests.demo(9), array(select id from wm_demo.spare where ord = 9 limit 50));
select wm.create_trade(tests.demo(1), tests.demo(7), (select jsonb_build_array(jsonb_build_object('user_card_id', id, 'card_id', card_id,
  'offered_by', user_id)) from wm_demo.spare where ord = 1 limit 1), 0, 10000);
insert into wm.staff values (tests.make_user('equipe'), 'admin');
select wm.admin_sanction((select user_id from wm.staff), tests.demo(ord), kind, null, 'Essai de modération') from (values (5, 'ban'), (3, 'warning')) s (ord, kind);
select wm.guild_leave(tests.demo(11));
select wm.guild_create(tests.demo(11), 'Guilde d''un seul');
SQL
is "comptes que le jeu fait agir" "$(q -c "select string_agg(ord::text, ' ' order by ord) from wm_demo.actors")" "1 2 3 4 6 7 8 9 10 11 12"
q -c 'truncate tests.lives' -c 'do $$ begin for i in 1 .. 7 * 144 loop call tests.pass(10); end loop; end $$'
is "passages d'une semaine" "$(q -c 'select count(*), min(before) >= 20, min(after) >= 20 from tests.lives')" "1008|t|t"
is "comptes sous 60 cartes" "$(q -c "select count(*) from wm_demo.players d where (select count(*) from public.user_cards where user_id = d.user_id) < 60")" 0
is "erreurs de la semaine" "$(errors)" "[]"
is "conversations vivantes" "$(q <<'SQL'
select (select max(created_at) from public.chat_messages where recipient_id = tests.demo(1)) > now() - interval '25 hours',
  (select count(*) from (select from public.guild_chat_messages group by guild_id having max(created_at) > now() - interval '25 hours') g)
SQL
)" "t|2"
is "invariants de la semaine" "$(q -c 'select wm.check_invariants()')" "[]"
is "passages gardés" "$(q -c 'select count(*) from wm_demo.runs')" 200

# Retrait : les achats, les messages et l'argent des vrais joueurs restent, les comptes deviennent des « Joueur supprimé », et tout se remet en place.
kept="select (select count(*) from public.chat_messages where sender_id = '$real'), (select md5(string_agg(c::text, '' order by id)) from public.user_cards c
  where user_id not in (select user_id from wm_demo.players)), (select count(*) from public.user_cards where user_id = '$real') > 12,
  (select sum(wikibidous_balance) from public.profiles p where not exists (select from wm_demo.players where user_id = p.id) and p.username !~ '^Joueur')
  + (select coalesce(sum(current_bid), 0) from public.auctions where status = 'active' and current_bidder_id not in (select user_id from wm_demo.players))"
is "message et achat de la vraie joueuse" "$(q -c "$kept" | cut -d'|' -f1,3)" "1|t"
before="$(q -c "$kept")"
is "retrait" "$(q -f "$root/demo/retrait.sql" | tail -1)" '{"deleted": 12, "invariants": []}'
is "vrais joueurs après le retrait" "$(q -c "$kept")" "$before"
is "retiré" "$(q -c "select count(*), (select count(*) from wm_demo.players), (select count(*) from cron.job) from public.profiles where username ~ '^Joueur supprimé'")" "12|0|0"
is "suppressions GoTrue en attente au tableau de bord" "$(q -c "select wm.staff_dashboard((select user_id from wm.staff)) -> 'auth_pending'")" 0
# Un retrait pendant un passage l'arrête : aucun compte ne revient.
q -c 'call wm_demo.seed()' & seed=$!
until [[ "$(q -c 'select count(*) from wm_demo.players')" -ge 3 ]]; do kill -0 "$seed" || fail "passage fini avant le retrait"; done
q -c 'select wm_demo.clear()' >/dev/null
wait "$seed" || fail "passage en erreur"
is "comptes après un retrait en plein passage" "$(q -c 'select count(*) from wm_demo.players')" 0
# Un remplissage coupé avant les échanges, et le compte présenté sert aussitôt : un échange par ami pair l'attend, pas un de plus.
q >/dev/null <<'SQL'
select wm_demo.account() from generate_series(1, 12);
select wm_demo.friendship() from generate_series(1, 150);
select wm.access_seen(tests.demo(1));
call wm_demo.seed();
SQL
is "échanges reçus pendant le remplissage" "$(q -c 'select count(*) from public.trades where recipient_id = tests.demo(1)')" 4
q -c 'call tests.pass(31)'
is "remise en état" "$(q -c "select (select count(*) from wm_demo.actors), objects ->> 'players', objects ->> 'auctions_live', errors from wm_demo.runs order by id desc limit 1")" "12|12|24|[]"
is "invariants à la fin" "$(q -c 'select wm.check_invariants()')" "[]"
