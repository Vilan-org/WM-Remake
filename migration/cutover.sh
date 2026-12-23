#!/usr/bin/env bash
# Exécuteur de la bascule : une étape par appel, sur la base de $DATABASE_URL. migration/rehearse.sh joue ces mêmes commandes.
#   bash migration/cutover.sh inventaire    écarts de schéma entre la base de $MIRROR_URL (le miroir) et celle-ci, dans $OUT/ecarts-schema.txt
#   bash migration/cutover.sh controle      preflight.sql dans $OUT/controle.txt ; refus si une ligne est bloquante
#   bash migration/cutover.sh corrections   corrections.sql, journalisé dans la base
#   bash migration/cutover.sh empreinte <nom>   reconcile.sql dans $OUT/<nom>.json. « avant » est la référence : elle fige les colonnes et ne
#                                           s'écrase pas ; tout autre nom lui est comparé, refus au moindre écart
#   bash migration/cutover.sh migrations    supabase/migrations/[12]*.sql ; refus sans $OUT/avant.json, ou si « controle » trouve à redire
#   bash migration/cutover.sh rattrapage    backfill.sql, avec le séquestre de escrow/$FORME.sql ; refus si « migrations » n'a pas fini
#   bash migration/cutover.sh verdict       même refus, puis nouvelle empreinte comparée à « avant » et verdict.sql : GO, ou écarts, violations et
#                                           NO-GO
# migrations et rattrapage se rejouent, même après le GO : à la suite, wm.config.maintenance à vrai du début de l'une à la fin de l'autre.
# OUT : dossier hors du dépôt, il reçoit de vraies données. RESERVE=debit|blocage (toutes sauf inventaire et corrections) : comment l'original
# réserve une mise en tête. FORME=supprimee|marquee (empreinte, rattrapage, verdict) : ce que devient chez lui une copie en vente ; en marquee,
# MARQUE (rattrapage) nomme sa colonne booléenne de user_cards. Aucun défaut : un mauvais choix crée ou perd des wikibidous ou des copies, et le
# verdict ne voit pas un mauvais RESERVE.
# Sorties : 0 fait, 1 refus ou erreur, 2 usage. Une étape faite ajoute « étape<TAB>secondes » à $OUT/durees.tsv.
set -euo pipefail
ici="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"

usage() { echo "cutover : $1" >&2; exit 2; }
exige() { local v; for v; do [[ -n "${!v:-}" ]] || usage "variable $v manquante"; done; }
choix() {  # RESERVE, FORME ou les deux
  local v
  local -A admis=([RESERVE]='debit|blocage' [FORME]='supprimee|marquee')
  for v; do [[ "${!v:-}" =~ ^(${admis[$v]})$ ]] || usage "$v=${admis[$v]}, sans défaut"; done
}
refus() { echo "cutover : refus, $1" >&2; exit 1; }
# psql sort en 2 si la connexion tombe : ramené à 1, 2 est réservé à l'usage. L'hébergeur coupe par défaut une instruction à 2 minutes : délai levé.
sql() { psql "$1" -XAtq -v ON_ERROR_STOP=1 -c 'set statement_timeout = 0' -c 'set client_min_messages = warning' "${@:2}" || return 1; }
lecture() { sql "$1" -c 'set default_transaction_read_only = on' "${@:2}"; }
controle() {  # <gravités refusées>
  choix RESERVE
  lecture "$DATABASE_URL" -v reserve="$RESERVE" -f "$ici/preflight.sql" >"$OUT/controle.txt"
  cut -d'|' -f1,2 "$OUT/controle.txt" | uniq -c
  if grep -E "\|($1)\|" "$OUT/controle.txt" >&2; then refus "lignes ci-dessus à traiter ($OUT/controle.txt)"; fi
}
# Un rejeu trouve le grand livre ouvert. D'ici la fin de rattrapage, nos succès sont mêlés aux siens et les paiements attendent : site fermé.
ferme() {
  local ouvert
  ouvert="$(lecture "$DATABASE_URL" -f - <<'SQL'
select $$select 'ouvert' where exists (select from wm.wb_ledger where reason = 'opening')
  and not exists (select from wm.config where key = 'maintenance' and value = 'true')$$ where to_regclass('wm.wb_ledger') is not null \gexec
SQL
  )"
  [[ -z $ouvert ]] || refus "rejeu sur un site ouvert : wm.config.maintenance d'abord à vrai, jusqu'à la fin de rattrapage"
}
# wm_migration.finies n'existe que si la dernière « migrations » est allée au bout : à moitié migrée, la base garde un vieux wm.check_invariants.
finies() {
  local trace
  trace="$(lecture "$DATABASE_URL" -c "select to_regclass('wm_migration.finies')")"
  [[ -n $trace ]] || refus "la dernière « migrations » n'est pas allée au bout"
}
reference() { [[ -e "$avant" ]] || refus "$avant manque : pas de référence"; }
# <nom> : $OUT/<nom>.json, sur les colonnes d'« avant » pour toute autre. Nom provisoire : interrompue, elle ne passe pas pour la référence.
empreinte() {
  local figees=()
  [[ $1 == avant ]] || figees=(-v avant="$avant")
  lecture "$DATABASE_URL" -v forme="$FORME" -v reserve="$RESERVE" "${figees[@]}" -f "$ici/reconcile.sql" >"$OUT/$1.json.partiel"
  mv "$OUT/$1.json.partiel" "$OUT/$1.json"
}
ecarts() { node "$ici/reconcile-diff.ts" "$avant" "$OUT/$1.json"; }

exige DATABASE_URL OUT
[[ "$(realpath -m "$OUT")/" != "$(dirname "$ici")"/* ]] || usage "OUT doit être hors du dépôt"
mkdir -p "$OUT"
avant="$OUT/avant.json"
debut="${EPOCHREALTIME/[.,]/}"
case "${1:-}" in
  inventaire)
    exige MIRROR_URL
    lecture "$MIRROR_URL" -v schemas=public -f "$ici/schema-diff.sql" >"$OUT/schema-miroir.txt"
    lecture "$DATABASE_URL" -v schemas=public -f "$ici/schema-diff.sql" >"$OUT/schema-base.txt"
    diff "$OUT/schema-miroir.txt" "$OUT/schema-base.txt" >"$OUT/ecarts-schema.txt" || [[ $? -eq 1 ]]
    echo "$(sed -n '/^[<>]/p' "$OUT/ecarts-schema.txt" | wc -l) lignes d'écart (« < » miroir, « > » base) : $OUT/ecarts-schema.txt"
    ;;
  controle)
    controle bloquant
    ;;
  corrections)
    sql "$DATABASE_URL" -f "$ici/corrections.sql"
    ;;
  empreinte)
    choix RESERVE FORME
    [[ "${2:-}" =~ ^[a-z0-9_]+$ ]] || usage "empreinte <nom>, en minuscules"
    if [[ $2 == avant ]]; then
      [[ ! -e "$avant" ]] || refus "$avant existe déjà : la référence ne se refait pas"
      empreinte avant
    else
      reference
      empreinte "$2"
      ecarts "$2" || refus "écarts ci-dessus avec $avant"
    fi
    ;;
  migrations)
    choix RESERVE
    reference
    ferme
    controle 'bloquant|a_corriger'  # les données ont pu changer depuis J-1
    # Ses succès, relevés avant que 2050 n'y mêle les nôtres : backfill.sql retire tout ce qui n'y est pas.
    sql "$DATABASE_URL" -c 'create schema if not exists wm_migration' \
      -c 'create table if not exists wm_migration.succes as select id from public.achievements' \
      -c 'drop table if exists wm_migration.finies'
    for fichier in "$ici"/../supabase/migrations/[12]*.sql; do
      essai=1
      # Un fichier, une transaction : coupé, il ne laisse rien, et l'étape se relance. Un verrou tenu ailleurs a trois fois cinq secondes pour partir.
      until sql "$DATABASE_URL" -1 -c "set lock_timeout = '5s'" -f "$fichier" >/dev/null; do
        ((essai++ < 3)) || refus "${fichier##*/} en échec après trois essais"
      done
    done
    sql "$DATABASE_URL" -c 'create table wm_migration.finies ()'
    ;;
  rattrapage)
    choix RESERVE FORME
    [[ $FORME == supprimee ]] || exige MARQUE
    finies
    ferme
    sql "$DATABASE_URL" -v forme="$FORME" -v reserve="$RESERVE" -v marque="${MARQUE:-}" -f "$ici/backfill.sql" >/dev/null
    ;;
  verdict)
    choix RESERVE FORME
    reference
    finies
    empreinte verdict
    violations="$(lecture "$DATABASE_URL" -f "$ici/verdict.sql")"
    verdict=GO
    ecarts verdict || verdict=NO-GO
    [[ -z $violations ]] || { echo "$violations"; verdict=NO-GO; }
    echo "$verdict"
    [[ $verdict == GO ]] || exit 1
    ;;
  *) usage "étape inconnue : ${1:-aucune}" ;;
esac
ms=$(((${EPOCHREALTIME/[.,]/} - debut) / 1000))
printf '%s\t%d.%03d\n' "$*" $((ms / 1000)) $((ms % 1000)) >>"$OUT/durees.tsv"
