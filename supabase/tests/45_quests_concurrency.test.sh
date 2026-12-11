#!/usr/bin/env bash
# quest_claim en parallèle sur un même objectif atteint (Task 20, O2 ; joueur supprimé à la sortie) : 20 réclamations sans clé
# d'idempotence → 1 succès, 19 already_claimed ; une seule ligne quest:<jour>:open au grand livre, solde de la récompense, invariants vides.
set -euo pipefail
q() { psql "$DATABASE_URL" -qXAt -v ON_ERROR_STOP=1 "$@"; }
tmp="$(mktemp -d)"
tag="quests_$RANDOM$RANDOM"
uid="$(q -c "select tests.make_user('$tag')")"
cleanup() {
  q -c "delete from auth.users where id = '$uid'" >/dev/null
  rm -rf "$tmp"
}
trap cleanup EXIT

reward="$(q -c "select q ->> 'reward' from wm.config, jsonb_array_elements(value -> 'quests') q where key = 'daily_quests' and q ->> 'id' = 'open'")"
q -c "insert into wm.quest_progress (user_id, day, quest_id, progress)
      select '$uid', (now() at time zone 'Europe/Paris')::date, 'open', (q ->> 'target')::int
      from wm.config, jsonb_array_elements(value -> 'quests') q where key = 'daily_quests' and q ->> 'id' = 'open'" >/dev/null

# Le profil est verrouillé le temps de lancer les 20 appels : ils se disputent tous le même verrou à sa libération.
q -c "begin; select from public.profiles where id = '$uid' for update; select pg_sleep(2); commit;" >/dev/null &
blocker=$!
until [[ "$(q -c "select count(*) from pg_stat_activity where wait_event = 'PgSleep'")" == 1 ]]; do kill -0 "$blocker"; done

pids=()
for i in $(seq 20); do
  q -c "set role service_role; select wm.quest_claim('$uid', 'open', 'Europe/Paris')" >/dev/null 2>"$tmp/c$i" & pids+=($!)
done
wait "$blocker"
fails=0
for p in "${pids[@]}"; do wait "$p" || fails=$((fails + 1)); done

[[ $fails == 19 ]] || { echo "échecs : $fails (19 attendus)" >&2; cat "$tmp"/* >&2; exit 1; }
[[ "$(grep -l already_claimed "$tmp"/c* | wc -l)" == 19 ]] || { echo "erreur inattendue" >&2; cat "$tmp"/* >&2; exit 1; }

got="$(q -c "select format('%s %s %s', (select count(*) from wm.wb_ledger where user_id = p.id and reason = 'quest'),
    (select count(*) from wm.quest_progress where user_id = p.id and claimed_at is not null), p.wikibidous_balance)
  from public.profiles p where p.id = '$uid'")"
[[ $got == "1 1 $reward" ]] || { echo "lignes quest, objectifs réclamés, solde : $got (attendu 1 1 $reward)" >&2; exit 1; }
[[ "$(q -c 'select wm.check_invariants()')" == '[]' ]] || { echo "invariants violés" >&2; exit 1; }
