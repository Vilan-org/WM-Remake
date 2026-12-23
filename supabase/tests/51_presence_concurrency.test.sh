#!/usr/bin/env bash
# access_seen contre la suppression du compte (Task 26, G1 ; joueur supprimé à la sortie) : la lecture connectée passe pendant que la
# suppression tient le profil, et son écriture n'arrive qu'après le commit de la suppression (un SHARE sur public.profiles, demandé pendant
# la suppression et tenu 1 s, la fait attendre) → 401 « Session expirée », aucune date pour la pierre tombale, invariants vides.
set -euo pipefail
q() { psql "$DATABASE_URL" -qXAt -v ON_ERROR_STOP=1 "$@"; }
tmp="$(mktemp -d)"
tag="seen_$RANDOM$RANDOM"
uid="$(q -c "select tests.make_user('$tag')")"
cleanup() {
  wait  # appels encore en vol après un échec : rien n'est supprimé sous eux
  q -c "select set_config('wm.allow_tombstone_delete', 'on', false)" -c "delete from auth.users where id = '$uid'" >/dev/null
  rm -rf "$tmp"
}
trap cleanup EXIT
fail() { echo "$1" >&2; cat "$tmp"/* >&2; exit 1; }
# Attend qu'une seule session de la base remplisse la condition $2 (pg_stat_activity) tant que l'appel $1 tourne : fini avant (erreur,
# verrou accordé d'emblée), le test échoue au lieu de tourner sans fin sous le verrou du banc.
waiting() {
  until [[ "$(q -c "select count(*) from pg_stat_activity where datname = current_database() and $2")" == 1 ]]; do
    kill -0 "$1" 2>/dev/null || fail "attente sans fin : $2"
    sleep 0.05
  done
}

q -c "update public.profiles set last_seen_at = now() - interval '1 hour' where id = '$uid'" >/dev/null
name="$(q -c "select username from public.profiles where id = '$uid'")"
# Suppression du compte, validée 2 s après la pierre tombale.
q -c "begin; select wm.account_delete('$uid', '$name'); select pg_sleep(2); commit;" >/dev/null 2>"$tmp/delete" & del=$!
waiting "$del" "wait_event = 'PgSleep'"
# SHARE sur public.profiles : attend la suppression, puis tenu 1 s ; une écriture demandée entre-temps passe après lui.
q -c "begin; lock table public.profiles in share mode; select pg_sleep(1); commit;" >/dev/null 2>"$tmp/share" & share=$!
waiting "$share" "wait_event_type = 'Lock' and query like 'begin; lock table%'"
# La lecture connectée (route() → accessDenied) : son écriture attend derrière le SHARE.
q -c "set role service_role; select wm.access_seen('$uid')" >/dev/null 2>"$tmp/seen" & seen=$!
waiting "$seen" "wait_event_type = 'Lock' and query like 'set role service_role;%'"
wait "$del" || fail "suppression en erreur"
wait "$share" || fail "SHARE en erreur"
! wait "$seen" || fail "access_seen servi après la suppression"
grep -q 'Session expirée' "$tmp/seen" || fail "refus inattendu"
got="$(q -c "select format('%s %s', last_seen_at is null, wm.check_invariants()) from public.profiles where id = '$uid'")"
[[ $got == "t []" ]] || fail "date effacée, invariants : $got"
