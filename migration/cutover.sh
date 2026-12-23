#!/usr/bin/env bash
# Exécuteur de la bascule : une étape par appel, sur la base de $DATABASE_URL. migration/rehearse.sh joue ces mêmes commandes.
#   bash migration/cutover.sh inventaire    écarts de schéma entre la base de $MIRROR_URL (le miroir) et celle-ci, dans $OUT/ecarts-schema.txt
#   bash migration/cutover.sh controle      preflight.sql dans $OUT/controle.txt ; refus si une ligne est bloquante
#   bash migration/cutover.sh index         avant T0 : extensions, wm_index et nos index non uniques, sans bloquer les écritures ; un index resté
#                                           invalide est refait. Les uniques attendent « migrations » : ils en refuseraient à l'ancienne app
#   bash migration/cutover.sh gel           freeze.sql : droits d'écriture du navigateur retirés, enchères échues laissées cinq minutes à son
#                                           régleur, puis ses jobs coupés. S'il en reste, refus, droits toujours retirés : relancer, ou degel
#   bash migration/cutover.sh corrections   corrections.sql, journalisé dans la base ; refus hors d'un gel ouvert
#   bash migration/cutover.sh empreinte <nom>   reconcile.sql dans $OUT/<nom>.json. « avant » est la référence : elle fige les colonnes et ne
#                                           s'écrase pas ; tout autre nom lui est comparé, refus au moindre écart
#   bash migration/cutover.sh migrations    supabase/migrations/[12]*.sql ; refus sans gel ni $OUT/avant.json, ou si « controle » trouve à redire
#                                           (après « degel », il n'est plus joué : ce serait notre activité qu'il jugerait)
#   bash migration/cutover.sh rattrapage    backfill.sql, avec le séquestre de escrow/$FORME.sql ; refus si « migrations » n'a pas fini
#   bash migration/cutover.sh verdict       même refus, puis nouvelle empreinte comparée à « avant » et verdict.sql : GO, ou écarts, violations et
#                                           NO-GO
#   bash migration/cutover.sh retour        rollback-escrow.sql, avant le GO comme après : notre app en maintenance, la base rendue à sa forme
#   bash migration/cutover.sh degel         freeze.sql : fins d'enchères repoussées de la durée du gel, droits rendus ; après « retour »,
#                                           corrections défaites. Sans effet sur un gel déjà clos
#   bash migration/cutover.sh jobs          supabase/migrations/9*.sql, ou ses jobs à lui après « retour » ; refus avant « degel », un régleur
#                                           prendrait les enchères dont la fin n'est pas encore repoussée
# GO : degel, jobs. NO-GO, ou retour après le GO : retour, degel, jobs. Nouvel essai après un retour : schéma wm supprimé, OUT neuf, puis gel.
# De « migrations » à la fin du premier « rattrapage », personne ne touche à l'argent ni aux copies : le gel arrête le navigateur, la maintenance
# de l'ancienne app arrête son serveur, et wm.config.maintenance, à vrai dès que wm existe, arrête le nôtre.
# migrations et rattrapage se rejouent, même après le GO : à la suite, wm.config.maintenance à vrai du début de l'une à la fin de l'autre.
# OUT : dossier hors du dépôt, il reçoit de vraies données. RESERVE=debit|blocage (controle, empreinte, migrations, rattrapage, verdict, retour) :
# comment l'original réserve une mise en tête. FORME=supprimee|marquee (empreinte, rattrapage, verdict, retour) : ce que devient chez lui une
# copie en vente ; en marquee, MARQUE (rattrapage, retour) nomme sa colonne booléenne de user_cards. Aucun défaut : un mauvais choix crée ou perd
# des wikibidous ou des copies, et le verdict ne voit pas un mauvais RESERVE.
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
tout_gel='ouvert|ouvert après retour|clos|clos après retour'
# <états admis> : lit celui du gel dans $gel, et refuse les autres. « après retour » : rollback-escrow.sql est passé.
exige_gel() {
  gel="$(lecture "$DATABASE_URL" -f - <<'SQL'
select $$select concat(case when fin is null then 'ouvert' else 'clos' end, case when retour is not null then ' après retour' end)
  from wm_migration.gel$$ where to_regclass('wm_migration.gel') is not null \gexec
SQL
  )"
  [[ "|$1|" == *"|$gel|"* ]] || refus "gel ${gel:-absent}, attendu : ${1//|/ ou }"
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
  index)
    # Extraits de nos migrations, jamais recopiés. « if not exists » laisserait en place un index resté invalide.
    lignes="$(sed 's/--.*//' "$ici"/../supabase/migrations/[12]*.sql | awk -v RS=';' '{ gsub(/[ \n]+/, " ") }
      /^ (create (extension|schema if not exists wm_index|or replace function wm_index)|grant [a-z]+ on [a-z]+ wm_index)/ { print $0 ";" }
      /^ create index if not exists [a-z_]+ on public\./ { sub("index", "index concurrently"); print $0 ";" }')"
    sql "$DATABASE_URL" -v lignes="$lignes" -f - <<'SQL'
select format('drop index concurrently public.%I', relname) from pg_index join pg_class on oid = indexrelid
where relnamespace = 'public'::regnamespace and not indisvalid and strpos(:'lignes', format(' %I on public.', relname)) > 0 \gexec
:lignes
SQL
    ;;
  gel)
    for ((essai = 1; ; essai++)); do
      echues="$(sql "$DATABASE_URL" -v mode=on -f "$ici/freeze.sql")"
      [[ -n $echues ]] || break
      ((essai < 60)) || refus "enchères échues encore actives après cinq minutes, ses jobs tournent toujours :"$'\n'"$echues"
      sleep 5
    done
    ;;
  corrections)
    exige_gel ouvert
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
    exige_gel 'ouvert|clos'
    ferme
    [[ $gel == clos ]] || controle 'bloquant|a_corriger'  # les données ont pu changer depuis J-1
    # Ses succès et ses index uniques, relevés avant que les nôtres ne s'y mêlent : backfill.sql et rollback-escrow.sql retirent ce qui n'y est pas.
    sql "$DATABASE_URL" -1 -c 'create table if not exists wm_migration.succes as select id from public.achievements' \
      -c "create table if not exists wm_migration.uniques as select relname as nom from pg_index join pg_class on oid = indexrelid
        where indisunique and relnamespace = 'public'::regnamespace" -c 'drop table if exists wm_migration.finies'
    for fichier in "$ici"/../supabase/migrations/[12]*.sql; do
      essai=1 fermeture=()
      # Dans la transaction qui crée wm.config ; backfill.sql la lève.
      [[ $fichier != */1000_* ]] || fermeture=(-c "update wm.config set value = 'true' where key = 'maintenance'")
      # Un fichier, une transaction : coupé, il ne laisse rien, et l'étape se relance. Un verrou tenu ailleurs a trois fois cinq secondes pour partir.
      until sql "$DATABASE_URL" -1 -c "set lock_timeout = '5s'" -f "$fichier" "${fermeture[@]}" >/dev/null; do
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
  retour)
    choix RESERVE FORME
    [[ $FORME == supprimee ]] || exige MARQUE
    exige_gel "$tout_gel"
    sql "$DATABASE_URL" -v forme="$FORME" -v reserve="$RESERVE" -v marque="${MARQUE:-}" -f "$ici/rollback-escrow.sql" >/dev/null
    ;;
  degel)
    exige_gel "$tout_gel"
    sql "$DATABASE_URL" -v mode=off -f "$ici/freeze.sql" >/dev/null
    ;;
  jobs)
    exige_gel 'clos|clos après retour'
    if [[ $gel == *retour ]]; then
      sql "$DATABASE_URL" -f - >/dev/null <<'SQL'
select format('select cron.alter_job(%s, active := %L)', jobid, active) from wm_migration.jobs \gexec
SQL
    else
      for fichier in "$ici"/../supabase/migrations/9*.sql; do sql "$DATABASE_URL" -f "$fichier" >/dev/null; done
      charge="$(lecture "$DATABASE_URL" -c "select current_setting('shared_preload_libraries') ~ 'pg_cron'")"
      if [[ $charge == f ]]; then
        echo "pg_cron n'est pas préchargé : aucun job posé, rien ne règle les enchères échues"
      else
        attendus="$(cat "$ici"/../supabase/migrations/9*.sql | grep -c "cron\.schedule('wm-")"
        actifs="$(lecture "$DATABASE_URL" -c "select count(*) from cron.job where active and jobname like 'wm-%'")"
        [[ $actifs == "$attendus" ]] || refus "$actifs jobs « wm-% » actifs sur $attendus"
      fi
    fi
    ;;
  *) usage "étape inconnue : ${1:-aucune}" ;;
esac
ms=$(((${EPOCHREALTIME/[.,]/} - debut) / 1000))
printf '%s\t%d.%03d\n' "$*" $((ms / 1000)) $((ms % 1000)) >>"$OUT/durees.tsv"
