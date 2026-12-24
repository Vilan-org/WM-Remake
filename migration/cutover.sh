#!/usr/bin/env bash
# Exécuteur de la bascule : une étape par appel, sur la base de $DATABASE_URL. migration/rehearse.sh joue ces mêmes commandes.
#   bash migration/cutover.sh inventaire    écarts de schéma entre la base de $MIRROR_URL (le miroir) et celle-ci, dans $OUT/ecarts-schema.txt
#   bash migration/cutover.sh controle      preflight.sql dans $OUT/controle.txt ; refus si une ligne est bloquante
#   bash migration/cutover.sh index         avant T0 : extensions, wm_index et nos index non uniques, sans bloquer les écritures ; un index resté
#                                           invalide est refait. Les uniques attendent « migrations » : ils en refuseraient à l'ancienne app
#   bash migration/cutover.sh gel           freeze.sql : droits d'écriture du navigateur retirés, inscriptions, suppressions, confirmations de
#                                           courriel et nouveaux mots de passe refusés, enchères échues laissées à son régleur, puis ses jobs
#                                           coupés et ceux en cours attendus, cinq minutes en tout. Fait seulement s'il dit « gel complet ».
#                                           Refusé ou interrompu, il est absent, rien n'est fermé, ou inachevé : tout reste fermé, et seuls
#                                           « gel » relancé, « degel » et « retour » passent
#   bash migration/cutover.sh corrections   corrections.sql, journalisé dans la base ; refus hors d'un gel ouvert, ou après un rattrapage
#   bash migration/cutover.sh empreinte <nom>   reconcile.sql dans $OUT/<nom>.json. « avant » est la référence : elle fige les colonnes et ne
#                                           se prend qu'une fois par gel, quel que soit OUT, base restaurée comprise ; refus sur un gel inachevé
#                                           ou clos, ou entre migrations et rattrapage. Tout autre nom lui est comparé, refus au moindre écart
#   bash migration/cutover.sh migrations    supabase/migrations/[12]*.sql ; refus sans $OUT/avant.json, hors d'un gel ouvert, sans référence prise
#                                           sous ce gel, ou si « controle » trouve à redire. Après un premier « rattrapage », se rejoue sans ce
#                                           fichier, et gel clos aussi, alors sans ce contrôle : ce serait notre activité qu'il jugerait
#   bash migration/cutover.sh rattrapage    backfill.sql, avec le séquestre de escrow/$FORME.sql ; refus si « migrations » n'a pas fini, et hors
#                                           d'un gel ouvert comme elle
#   bash migration/cutover.sh verdict       même refus, puis nouvelle empreinte comparée à « avant » et verdict.sql : GO, ou écarts, violations et
#                                           NO-GO
#   bash migration/cutover.sh retour        rollback-escrow.sql, avant le GO comme après : notre app en maintenance, la base rendue à sa forme, et
#                                           ses triggers sur les comptes, retirés à la main sous le gel, remis
#   bash migration/cutover.sh degel         freeze.sql : fins d'enchères repoussées de la durée du gel, droits rendus, comptes rouverts ; après
#                                           « retour », corrections défaites. Refus après un rattrapage sans GO : retour d'abord. Sans effet sur
#                                           un gel déjà clos
#   bash migration/cutover.sh jobs          supabase/migrations/9*.sql après « rattrapage », refus s'il manque un de nos jobs ; après « retour »,
#                                           ou si « migrations » n'a pas commencé, ses jobs à lui, tels qu'avant le premier gel ; refus entre les
#                                           deux, si un de ses triggers retirés n'a pas été remis, et avant « degel » : un régleur prendrait les
#                                           enchères dont la fin n'est pas encore repoussée
# Ordre : inventaire, controle, index ; gel, corrections, empreinte avant, migrations, rattrapage, verdict. GO : degel, jobs. NO-GO, ou retour
# après le GO : retour, degel, jobs. Nouvel essai après un retour : schéma wm supprimé une fois « jobs » joué, jamais avant, OUT neuf, puis gel.
# Schéma wm supprimé trop tôt, après un rattrapage : toute étape sauf « gel » refuse, car les copies en vente et les mises n'étaient plus que là.
# Les reprendre d'une sauvegarde à la forme de FORME et RESERVE, en marquee avec étiquettes, vitrine et avatar, puis drop table
# wm_migration.choix, retour, degel, jobs.
# Ses triggers que « controle » dit étrangers (création de ses profils) se retirent entre gel et migrations, à la main, jamais avant le gel. Le
# trigger seul : sans sa fonction, à recréer d'abord, retour ne peut pas le remettre.
# Avant « degel », aucune page de notre app n'ouvre une enchère échue : wm.auction_detail la réglerait, maintenance ou non.
# De « migrations » à la fin du premier « rattrapage », personne ne touche à l'argent ni aux copies : le gel arrête le navigateur, la maintenance
# de l'ancienne app arrête son serveur, et wm.config.maintenance, à vrai dès que wm existe, arrête le nôtre.
# migrations et rattrapage se rejouent, même après le GO : à la suite, wm.config.maintenance à vrai du début de l'une à la fin de l'autre.
# OUT : dossier hors du dépôt, il reçoit de vraies données. RESERVE=debit|blocage (controle, empreinte, migrations, rattrapage, verdict, retour) :
# comment l'original réserve une mise en tête. FORME=supprimee|marquee (empreinte, rattrapage, verdict, retour) : ce que devient chez lui une
# copie en vente ; en marquee, MARQUE (rattrapage, retour) nomme sa colonne booléenne de user_cards. Aucun défaut : un mauvais choix crée ou perd
# des wikibidous ou des copies, et le verdict ne voit pas un mauvais RESERVE. Les choix du premier rattrapage tiennent jusqu'à « retour ».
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
lis_table() {  # <table> <requête> : rien tant que cette table n'existe pas
  lecture "$DATABASE_URL" -v requete="$2" -f - <<<"select :'requete' where to_regclass('$1') is not null \gexec"
}
# <nom> <options de psql> : un verrou tenu ailleurs a trois fois cinq secondes pour partir, et un interblocage avec une lecture se rejoue.
insiste() {
  local essai=1
  until sql "$DATABASE_URL" -c "set lock_timeout = '5s'" "${@:2}"; do
    ((essai++ < 3)) || refus "$1 en échec après trois essais"
  done
}
controle() {  # <gravités refusées>
  choix RESERVE
  lecture "$DATABASE_URL" -v reserve="$RESERVE" -f "$ici/preflight.sql" >"$OUT/controle.txt"
  cut -d'|' -f1,2 "$OUT/controle.txt" | uniq -c
  if grep -E "\|($1)\|" "$OUT/controle.txt" >&2; then refus "lignes ci-dessus à traiter ($OUT/controle.txt)"; fi
}
tout_gel='inachevé|inachevé après retour|ouvert|ouvert après retour|clos|clos après retour'
# <états admis> : lit celui du gel dans $gel, et refuse les autres. « après retour » : rollback-escrow.sql est passé. $prise : la référence prise
# sous ce gel. $faits : les choix du premier rattrapage, vide s'il n'a pas eu lieu, ou si retour l'a défait.
exige_gel() {
  local sequestre
  gel="$(lis_table wm_migration.gel "select concat(case when fin is not null then 'clos' when complet is null then 'inachevé' else 'ouvert' end,
    case when retour is not null then ' après retour' end) from wm_migration.gel")"
  : "${gel:=absent}"
  [[ "|$1|" == *"|$gel|"* ]] || refus "gel $gel, attendu : ${1//|/ ou }"
  prise="$(lis_table wm_migration.gel "select reference from wm_migration.gel")"
  faits="$(lis_table wm_migration.choix "select concat_ws(' ', forme, reserve, marque) from wm_migration.choix")"
  sequestre="$(lis_table wm.auction_escrow "select 'oui'")"
  [[ -z $faits || -n $sequestre ]] || refus "schéma wm supprimé avant le retour : copies en vente et mises à reprendre d'une sauvegarde, puis \
drop table wm_migration.choix et retour"
}
# Nos succès se mêlent aux siens de « migrations » au premier rattrapage.
non_migree() {
  local entamees
  entamees="$(lis_table wm_migration.succes "select 'oui'")"
  [[ -z $entamees ]] || refus "migrations sans rattrapage : retour d'abord"
}
# migrations, rattrapage : sous un gel ouvert, ou en rejeu. Celui-ci mêle nos succès aux siens et fait attendre les paiements : site fermé.
passage() {
  local maintenance
  exige_gel 'ouvert|clos'
  if [[ -n $faits ]]; then
    maintenance="$(lecture "$DATABASE_URL" -c "select value from wm.config where key = 'maintenance'")"
    [[ $maintenance == true ]] || refus "rejeu sur un site ouvert : wm.config.maintenance d'abord à vrai, jusqu'à la fin de rattrapage"
  else
    [[ $gel == ouvert ]] || refus "gel clos avant le premier rattrapage"
    # Sinon une seconde, prise après une perte, la cacherait au verdict.
    [[ -n $prise ]] || { non_migree; refus "aucune référence prise sous ce gel : OUT neuf, puis empreinte avant (option B : sur la source, et nouveau dump)"; }
  fi
}
choix_sequestre() {  # RESERVE, FORME et, en marquee, MARQUE, dans $voulus
  choix RESERVE FORME
  voulus="$FORME $RESERVE"
  [[ $FORME == supprimee ]] || { exige MARQUE; voulus+=" $MARQUE"; }
}
memes_choix() { [[ -z $faits || $faits == "$voulus" ]] || refus "le premier rattrapage a été fait avec « $faits », pas « $voulus »"; }
# wm_migration.finies n'existe que si la dernière « migrations » est allée au bout : à moitié migrée, la base garde un vieux wm.check_invariants.
# Sans le schéma wm, supprimé depuis, tout est à refaire.
finies() {
  local trace
  trace="$(lis_table wm_migration.finies "select 'oui' where to_regnamespace('wm') is not null")"
  [[ -n $trace ]] || refus "la dernière « migrations » n'est pas allée au bout"
}
reference() { [[ -e "$avant" ]] || refus "$avant manque : reprendre l'OUT de ce gel, ou empreinte avant s'il n'en a pas"; }
# <nom> : $OUT/<nom>.json, sur les colonnes d'« avant » pour toute autre. Nom provisoire : interrompue, elle ne passe pas pour la référence. Le gel
# retient la sienne, que pg_dump emporte avec lui.
empreinte() {
  local figees=()
  [[ $1 == avant ]] || figees=(-v avant="$avant")
  lecture "$DATABASE_URL" -v forme="$FORME" -v reserve="$RESERVE" "${figees[@]}" -f "$ici/reconcile.sql" >"$OUT/$1.json.partiel"
  [[ $1 != avant || $gel == absent ]] ||
    sql "$DATABASE_URL" -v fichier="$avant" -f - <<<"update wm_migration.gel set reference = :'fichier' where true"
  mv "$OUT/$1.json.partiel" "$OUT/$1.json"
}
ecarts() { node "$ici/reconcile-diff.ts" "$avant" "$OUT/$1.json"; }

exige DATABASE_URL OUT
OUT="$(realpath -m "$OUT")"
[[ "$OUT/" != "$(dirname "$ici")"/* ]] || usage "OUT doit être hors du dépôt"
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
      reste="$(insiste freeze.sql -v mode=on -f "$ici/freeze.sql")"
      [[ -n $reste ]] || break
      ((essai < 60)) || refus "gel inachevé après cinq minutes, le relancer, ou retour, degel, jobs :"$'\n'"$reste"
      sleep 5
    done
    echo "gel complet : navigateur et comptes fermés, ses jobs coupés"
    ;;
  corrections)
    exige_gel ouvert
    [[ -z $faits ]] || refus "rattrapage déjà fait : les batailles ouvertes sont celles de nos joueurs"
    sql "$DATABASE_URL" -f "$ici/corrections.sql"
    ;;
  empreinte)
    choix RESERVE FORME
    [[ "${2:-}" =~ ^[a-z0-9_]+$ ]] || usage "empreinte <nom>, en minuscules"
    if [[ $2 == avant ]]; then
      exige_gel 'absent|ouvert'
      [[ ! -e "$avant" ]] || refus "$avant existe déjà : la référence ne se refait pas"
      [[ -z $prise ]] || refus "ce gel a déjà sa référence, $prise : une autre cacherait ce qui s'est perdu depuis. Fichier perdu : retour, degel, \
jobs, puis nouvel essai"
      [[ -n $faits ]] || non_migree
      empreinte avant
    else
      reference
      empreinte "$2"
      ecarts "$2" || refus "écarts ci-dessus avec $avant"
    fi
    ;;
  migrations)
    choix RESERVE
    passage
    [[ -n $faits ]] || reference  # un rejeu ne compare plus rien, et OUT s'efface à J+14
    [[ $gel == clos ]] || controle 'bloquant|a_corriger'  # les données ont pu changer depuis J-1
    # Ses succès et ses index uniques, relevés avant que les nôtres ne s'y mêlent : backfill.sql et rollback-escrow.sql retirent ce qui n'y est pas.
    sql "$DATABASE_URL" -1 -c 'create table if not exists wm_migration.succes as select id from public.achievements' \
      -c "create table if not exists wm_migration.uniques as select relname as nom from pg_index join pg_class on oid = indexrelid
        where indisunique and relnamespace = 'public'::regnamespace" -c 'drop table if exists wm_migration.finies'
    for fichier in "$ici"/../supabase/migrations/[12]*.sql; do
      fermeture=()
      # Dans la transaction qui crée wm.config ; backfill.sql la lève.
      [[ $fichier != */1000_* ]] || fermeture=(-c "update wm.config set value = 'true' where key = 'maintenance'")
      # Un fichier, une transaction : coupé, il ne laisse rien, et l'étape se relance.
      insiste "${fichier##*/}" -1 -f "$fichier" "${fermeture[@]}" >/dev/null
    done
    sql "$DATABASE_URL" -c 'create table wm_migration.finies ()'
    ;;
  rattrapage)
    choix_sequestre
    passage
    finies
    memes_choix
    sql "$DATABASE_URL" -v forme="$FORME" -v reserve="$RESERVE" -v marque="${MARQUE:-}" -f "$ici/backfill.sql" >/dev/null
    ;;
  verdict)
    choix RESERVE FORME
    reference
    exige_gel "$tout_gel"
    finies
    empreinte verdict
    violations="$(lecture "$DATABASE_URL" -f "$ici/verdict.sql")"
    verdict=GO
    ecarts verdict || verdict=NO-GO
    [[ -z $violations ]] || { echo "$violations"; verdict=NO-GO; }
    [[ $verdict != GO ]] || sql "$DATABASE_URL" -c 'update wm_migration.choix set go = true where true'
    echo "$verdict"
    [[ $verdict == GO ]] || exit 1
    ;;
  retour)
    choix_sequestre
    exige_gel "$tout_gel"
    memes_choix
    insiste rollback-escrow.sql -v forme="$FORME" -v reserve="$RESERVE" -v marque="${MARQUE:-}" -f "$ici/rollback-escrow.sql" >/dev/null
    ;;
  degel)
    exige_gel "$tout_gel"
    go="$(lis_table wm_migration.choix 'select go from wm_migration.choix')"
    [[ $go != f ]] || refus "rattrapage sans GO : retour d'abord, ou verdict s'il n'a pas été joué"
    insiste freeze.sql -v mode=off -f "$ici/freeze.sql" >/dev/null
    ;;
  jobs)
    exige_gel 'clos|clos après retour'
    if [[ -z $faits ]]; then
      non_migree
      retires="$(lis_table wm_migration.declencheurs "select string_agg(objet || '.' || nom, ', ' order by objet, nom) from wm_migration.declencheurs
        where not exists (select from pg_trigger where tgrelid = objet::regclass and tgname = nom and tgenabled <> 'D')")"
      [[ -z $retires ]] || refus "ses triggers retirés n'ont pas été remis ($retires) : retour d'abord"
      # Un job qu'il a supprimé depuis est passé, un job déjà coupé n'est pas touché. Rendus, un gel à venir les relèvera à neuf.
      sql "$DATABASE_URL" -1 -f - >/dev/null <<'SQL'
select format('select cron.alter_job(jobid, active := true) from cron.job where jobid = %s', jobid) from wm_migration.jobs where active \gexec
truncate wm_migration.jobs, wm_migration.declencheurs;
SQL
    else
      # Chez l'hébergeur, « create extension » (9000) reprend à chaque fois les droits de ce rôle sur cron.job, et échoue s'il s'en est donné lui-même,
      # ce que font son guide d'installation et 9000. Celui-ci rend le droit ensuite.
      sql "$DATABASE_URL" -f - <<<"select 'revoke select on cron.job from current_user' where to_regclass('cron.job') is not null \gexec"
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
