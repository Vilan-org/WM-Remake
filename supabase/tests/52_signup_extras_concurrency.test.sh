#!/usr/bin/env bash
# « Changer d'adresse » en concurrence (Task 27, O11, Q22 ; comptes supprimés à la sortie). (1) Une inscription du même pseudo pendant que
# la libération tient le profil (2 s avant son commit) est refusée « Ce pseudo est déjà pris » avant ce commit ; après, une autre la prend,
# un seul profil. (2) Deux libérations du même compte : la seconde attend le verrou du profil, puis rend released vrai (pierre tombale
# relue), sans erreur. Invariants vides.
set -euo pipefail
q() { psql "$DATABASE_URL" -qXAt -v ON_ERROR_STOP=1 "$@"; }
tmp="$(mktemp -d)"
tag="rel$RANDOM$RANDOM"
key="$(printf 'c3%.0s' {1..32})"
ids=()
cleanup() {
  wait  # appels encore en vol après un échec : rien n'est supprimé sous eux
  for id in "${ids[@]}"; do
    q -c "select set_config('wm.allow_tombstone_delete', 'on', false)" -c "delete from auth.users where id = '$id'" >/dev/null
  done
  rm -rf "$tmp"
}
trap cleanup EXIT
fail() { echo "$1" >&2; cat "$tmp"/* >&2; exit 1; }
# Attend qu'une seule session de la base remplisse la condition $2 (pg_stat_activity) tant que l'appel $1 tourne (51_presence_concurrency).
waiting() {
  until [[ "$(q -c "select count(*) from pg_stat_activity where datname = current_database() and $2")" == 1 ]]; do
    kill -0 "$1" 2>/dev/null || fail "attente sans fin : $2"
    sleep 0.05
  done
}
# Inscription non confirmée telle que GoTrue l'écrit (le trigger crée le profil) ; $3 : clé du formulaire, ou vide.
signup_sql() {
  echo "insert into auth.users (instance_id, id, aud, role, email, created_at, updated_at, raw_user_meta_data, confirmation_token,
    recovery_token, email_change_token_new, email_change) values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(),
    'authenticated', 'authenticated', '$2', now(), now(), jsonb_strip_nulls(jsonb_build_object('username', '$1', 'age_confirmed', true,
    'terms_version', 'test', 'release_hash', encode(sha256(convert_to(nullif('$3', ''), 'UTF8')), 'hex'))), '', '', '', '') returning id"
}
signup() { q -c "$(signup_sql "$@")"; }

# (1) Libération contre une inscription du même pseudo.
owner="$(signup "${tag}a" "$tag-a@test.local" "$key")"
ids+=("$owner")
q -c "begin; select wm.signup_release('$owner', '$key'); select pg_sleep(2); commit;" >/dev/null 2>"$tmp/release" & rel=$!
waiting "$rel" "wait_event = 'PgSleep'"
! q -c "$(signup_sql "${tag}A" "$tag-b@test.local" '')" >/dev/null 2>"$tmp/early" || fail "pseudo pris avant la fin de la libération"
kill -0 "$rel" 2>/dev/null || fail "libération finie avant le refus"
grep -q 'Ce pseudo est déjà pris' "$tmp/early" || fail "refus inattendu"
wait "$rel" || fail "libération en erreur"
ids+=("$(signup "${tag}A" "$tag-c@test.local" '')")
got="$(q -c "select format('%s %s', count(*), wm.check_invariants()) from public.profiles where lower(username) = lower('${tag}a')")"
[[ $got == "1 []" ]] || fail "profils du pseudo, invariants : $got"

# (2) Deux libérations du même compte.
twice="$(signup "${tag}t" "$tag-t@test.local" "$key")"
ids+=("$twice")
q -c "begin; select wm.signup_release('$twice', '$key'); select pg_sleep(1); commit;" >/dev/null 2>"$tmp/first" & first=$!
waiting "$first" "wait_event = 'PgSleep'"
q -c "select wm.signup_release('$twice', '$key')" >"$tmp/second.out" 2>"$tmp/second" & second=$!
waiting "$second" "wait_event_type = 'Lock' and query like 'select wm.signup_release%'"
wait "$first" || fail "première libération en erreur"
wait "$second" || fail "seconde libération en erreur"
grep -q '"released": true' "$tmp/second.out" || fail "seconde libération : $(cat "$tmp/second.out")"
got="$(q -c "select format('%s %s', count(*), wm.check_invariants()) from wm.deleted_accounts where user_id = '$twice'")"
[[ $got == "1 []" ]] || fail "pierre tombale, invariants : $got"
