#!/usr/bin/env bash
# SQL de livraison sur la sortie standard : les migrations que HEAD ajoute à la base livrée, en une transaction relançable telle quelle.
#   bash scripts/make-deploy.sh <AAAAMMJJ> [base=origin/develop] > deploy-x.sql    puis : bash scripts/rehearse-deploy.sh deploy-x.sql
set -euo pipefail
export LC_ALL=C  # ordre lexical des migrations
cd "$(dirname "${BASH_SOURCE[0]}")/.."
date="${1:-}" base="${2:-origin/develop}" dir=supabase/migrations
fail() { echo "make-deploy : $*" >&2; exit 1; }
[[ $date =~ ^[0-9]{8}$ ]] || { echo "usage : make-deploy.sh <AAAAMMJJ> [base=origin/develop]" >&2; exit 2; }

# Une affectation par commande git : en échec, elle arrête le script.
head="$(git rev-parse --short HEAD)"
changed="$(git diff --name-only --diff-filter=a "$base" HEAD -- $dir)"
[[ -z $changed ]] || fail "migration déjà livrée, modifiée ou absente de HEAD : $changed"
dirty="$(git status --porcelain -- $dir)"
[[ -z $dirty ]] || fail "une migration diffère de HEAD : $dirty"
added="$(git diff --name-only --diff-filter=A "$base" HEAD -- $dir)"
[[ -n $added ]] || fail "aucune migration à livrer depuis $base"
mapfile -t files <<<"$added"
# Règle R-num : après la dernière livrée sous 9000 (9xxx : tâches cron, à part), sinon une base neuve ne les joue pas dans cet ordre.
last="$(git ls-tree --name-only "$base" $dir/ | grep -v '/9' | tail -n 1)"
[[ ${files[0]} > $last ]] || fail "ordre non lexical : ${files[0]##*/} avant ${last##*/}, déjà livrée"
if grep -niE '^(begin|commit|rollback|start transaction);|\bconcurrently\b' "${files[@]}" >&2; then
  fail "commande interdite dans une transaction, ou transaction imbriquée"
fi

echo "-- Livraison $date, générée depuis $head ; tout ou rien, relançable telle quelle."
printf '%s\n' 'begin;' "set local lock_timeout = '5s';"
for f in "${files[@]}"; do
  printf '\n-- ===== %s =====\n' "${f##*/}"
  cat "$f"
done
printf '\ninsert into supabase_migrations.schema_migrations (version, name, created_by) values\n'
for i in "${!files[@]}"; do
  name="${files[i]##*/}" sep=,
  ((i + 1 < ${#files[@]})) || sep=
  printf "  ('%s%06d', '%s', 'sql-editor')%s\n" "$date" $((10001 + i)) "${name%.sql}" "$sep"
done
printf '%s\n' 'on conflict (version) do nothing;' "notify pgrst, 'reload schema';" 'commit;'
