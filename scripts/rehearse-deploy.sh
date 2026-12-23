#!/usr/bin/env bash
# Répète une livraison : la base de <base>, puis deux passes du fichier, doit égaler une base neuve de HEAD.
#   bash scripts/rehearse-deploy.sh <fichier.sql> [base=origin/develop]
# Sortie 0 : catalogue et wm.config identiques, invariants vides, tests SQL de HEAD verts sur la base déployée. Deux clusters privés, hors du banc.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
file="${1:-}" base="${2:-origin/develop}"
[[ -f $file ]] || { echo "usage : rehearse-deploy.sh <fichier.sql> [base=origin/develop]" >&2; exit 2; }
export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"
tmp="$(mktemp -d /tmp/wm-rehearse.XXXX)"
chmod 755 "$tmp"  # les clusters y tournent sous postgres
stop() {
  wait  # un montage encore en cours laisserait son cluster derrière lui
  for d in "$tmp"/*/scripts/db-test.sh; do bash "$d" --stop || true; done
  rm -rf "$tmp"
}
trap stop EXIT
q() { psql "$1" -XAtq -v ON_ERROR_STOP=1 "${@:2}"; }

# up <nom> <commit> <port> : une copie exportée et son cluster. Sans catalogue d'essai : les tests SQL qui le veulent le chargent eux-mêmes.
up() {
  local d="$tmp/$1"
  mkdir "$d"
  git -C "$root" archive "$2" | tar -x -C "$d"
  cp "$root/scripts/db-test.sh" "$d/scripts/"  # même montage des deux côtés
  mkdir "$d/.cache"
  ln -s "$root/.cache/gotrue" "$d/.cache/"
  mv "$d/supabase/seed.sql" "$d/"
  env -u DATABASE_URL PG_PORT="$3" bash "$d/scripts/db-test.sh" --setup-only >/dev/null
  mv "$d/seed.sql" "$d/supabase/"
}
up base "$base" 54398 & a=$!
up neuve HEAD 54397 & b=$!
wait $a
wait $b
srv=postgres://postgres:postgres@127.0.0.1:54398
deployee=$srv/wm_test neuve=postgres://postgres:postgres@127.0.0.1:54397/wm_test

# Historique de la base hébergée, que le fichier remplit.
q "$deployee" -c 'create schema supabase_migrations' -c 'create table supabase_migrations.schema_migrations
  (version text primary key, statements text[], name text, created_by text, idempotency_key text, rollback text[])'
for pass in 1 2; do
  psql "$deployee" -X -v ON_ERROR_STOP=1 -f "$file" >"$tmp/passe" 2>&1 || { tail -n 20 "$tmp/passe" >&2; exit 1; }
  lignes="$(q "$deployee" -c 'select count(*) from supabase_migrations.schema_migrations')"
  echo "passe $pass : $(tail -n 1 "$tmp/passe") ; historique : $lignes lignes"
done

ko=0
etat() {
  q "$1" -v schemas=public,wm,wm_index -f "$root/migration/schema-diff.sql"
  q "$1" -c "select 'config|' || key || '|' || value from wm.config order by 1"
}
etat "$deployee" >"$tmp/deployee.txt"
etat "$neuve" >"$tmp/neuve.txt"
if diff "$tmp/deployee.txt" "$tmp/neuve.txt"; then
  echo "0 écart, sur :"
  cut -d'|' -f1 "$tmp/neuve.txt" | uniq -c
else
  echo "ÉCARTS ci-dessus (« < » base déployée, « > » base neuve)"
  ko=1
fi
invariants="$(q "$deployee" -c 'select wm.check_invariants()')"
echo "check_invariants : $invariants"
[[ $invariants == '[]' ]] || ko=1

# Deux files de tests, sur deux copies de la base déployée.
q "$deployee" -f "$tmp/neuve/supabase/tests/helpers.sql" >/dev/null
q "$srv/postgres" -c 'create database wm_copy template wm_test'
tests=("$tmp"/neuve/supabase/tests/*.test.sql)
file_de_tests() {  # <url> <0|1> : un test sur deux
  for ((i = $2; i < ${#tests[@]}; i += 2)); do
    if q "$1" -c begin -f "${tests[i]}" -c rollback >/dev/null; then echo ok; else echo "FAIL ${tests[i]##*/}"; fi
  done
}
file_de_tests "$deployee" 0 >"$tmp/file0" & a=$!
file_de_tests "$srv/wm_copy" 1 >"$tmp/file1" & b=$!
wait $a
wait $b
sort "$tmp"/file? | uniq -c
grep -q FAIL "$tmp"/file? && ko=1
exit $ko
