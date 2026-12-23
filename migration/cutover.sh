#!/usr/bin/env bash
# Exécuteur de la bascule : une étape par appel, sur la base de $DATABASE_URL. migration/rehearse.sh joue ces mêmes commandes.
#   bash migration/cutover.sh inventaire    écarts de schéma entre la base de $MIRROR_URL (le miroir) et celle-ci, dans $OUT/ecarts-schema.txt
#   bash migration/cutover.sh controle      preflight.sql dans $OUT/controle.txt ; refus si une ligne est bloquante
#   bash migration/cutover.sh corrections   corrections.sql, journalisé dans la base
# OUT : dossier hors du dépôt, il reçoit de vraies données. RESERVE=debit|blocage (controle) : comment l'original réserve une mise en tête ; aucun
# défaut, un mauvais choix crée ou perd des wikibidous.
# Sorties : 0 fait, 1 refus ou erreur, 2 usage. Une étape faite ajoute « étape<TAB>secondes » à $OUT/durees.tsv.
set -euo pipefail
ici="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"

usage() { echo "cutover : $1" >&2; exit 2; }
exige() { local v; for v; do [[ -n "${!v:-}" ]] || usage "variable $v manquante"; done; }
# psql sort en 2 si la connexion tombe : ramené à 1, 2 est réservé à l'usage.
sql() { psql "$1" -XAtq -v ON_ERROR_STOP=1 "${@:2}" || return 1; }
lecture() { sql "$1" -c 'set default_transaction_read_only = on' "${@:2}"; }

exige DATABASE_URL OUT
[[ "$(realpath -m "$OUT")/" != "$(dirname "$ici")"/* ]] || usage "OUT doit être hors du dépôt"
mkdir -p "$OUT"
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
    [[ "${RESERVE:-}" =~ ^(debit|blocage)$ ]] || usage "RESERVE=debit|blocage, sans défaut"
    lecture "$DATABASE_URL" -v reserve="$RESERVE" -f "$ici/preflight.sql" >"$OUT/controle.txt"
    cut -d'|' -f1,2 "$OUT/controle.txt" | uniq -c
    if grep '|bloquant|' "$OUT/controle.txt" >&2; then
      echo "cutover : refus, lignes bloquantes ci-dessus ($OUT/controle.txt)" >&2
      exit 1
    fi
    ;;
  corrections)
    sql "$DATABASE_URL" -f "$ici/corrections.sql"
    ;;
  *) usage "étape inconnue : ${1:-aucune}" ;;
esac
ms=$(((${EPOCHREALTIME/[.,]/} - debut) / 1000))
printf '%s\t%d.%03d\n' "$1" $((ms / 1000)) $((ms % 1000)) >>"$OUT/durees.tsv"
