#!/usr/bin/env bash
# Répète la bascule sur une base de l'original simulée (synth.sql), par les commandes mêmes de cutover.sh : npm run test:migration.
# Cluster du banc (sous son verrou s'il est partagé), ou serveur de $DATABASE_URL. S'arrête au premier « FAIL ».
set -euo pipefail
shopt -s inherit_errexit  # une commande en échec dans $(…) arrête aussi le script
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"
export LC_ALL=C.UTF-8  # comm : même ordre que le « collate "C" » des inventaires
tmp="$(mktemp -d)"
local_pg=false
[[ -n "${DATABASE_URL:-}" ]] || local_pg=true
fin() {
  [[ $? -eq 0 ]] || echo "répétition en échec" >&2
  rm -rf "$tmp"
  if $local_pg; then bash "$root/scripts/db-test.sh" --stop; fi
}
trap fin EXIT

echec() { echo "FAIL $1" >&2; exit 1; }
egal() {  # <libellé> <attendu> <commande…>
  local obtenu
  obtenu="$("${@:3}")"
  [[ "$2" == "$obtenu" ]] || echec "$1"$'\n'"attendu : $2"$'\n'"obtenu  : $obtenu"
  echo "ok $1"
}
q() { psql "$1" -XAtq -v ON_ERROR_STOP=1 "${@:2}"; }
banc() { bash "$root/scripts/db-test.sh" "$1" | sed 's/^DATABASE_URL=//'; }  # monte wm_test, rend son URL
url() { sed "s#/wm_test#/$1#" <<<"$wm_test"; }
copie() { q "$(url postgres)" -c "drop database if exists $1 with (force)" -c "create database $1 template $2"; }  # <base neuve> <modèle>
schema() { q "$(url wm_test)" -v schemas=public,wm,wm_index -f "$root/migration/schema-diff.sql"; }
# <sortie attendue> <base> <étape…> : cutover.sh sur cette base, son dossier OUT à son nom. FORME, RESERVE et MARQUE viennent de l'environnement.
bascule() {
  local code=0
  DATABASE_URL="$(url "$2")" MIRROR_URL="$(url wm_miroir)" OUT="$tmp/$2" bash "$root/migration/cutover.sh" "${@:3}" >"$tmp/sortie" 2>&1 || code=$?
  [[ $code == "$1" ]] || echec "cutover.sh ${*:3} sur $2 : sortie $code, attendue $1"$'\n'"$(cat "$tmp/sortie")"
}

# Montage du miroir seul, puis schéma public d'un dump à la place de 0*.sql : un index ôté du dump est le seul écart de la base complète.
wm_test="$(banc --mirror-only)"
egal "--mirror-only : public, sans wm ni helpers" "t|t|t" \
  q "$wm_test" -c "select to_regclass('public.profiles') is not null, to_regnamespace('wm') is null, to_regnamespace('tests') is null"
copie wm_miroir wm_test
pg_dump --schema-only -n public "$wm_test" | sed '/user_cards_user_id_idx/d' >"$tmp/miroir.sql"
DATABASE_URL="$(url postgres)"
export DATABASE_URL
banc --setup-only >/dev/null
schema >"$tmp/ordinaire.txt"
MIRROR_SQL="$tmp/miroir.sql" banc --setup-only >/dev/null
schema >"$tmp/dump.txt"
index="$(grep '^index|public.user_cards_user_id_idx|' "$tmp/ordinaire.txt")"
egal "MIRROR_SQL : base complète sur le schéma du dump" "$index" comm -3 "$tmp/ordinaire.txt" "$tmp/dump.txt"
egal "contrôle d'une base déjà migrée : nos triggers ne comptent pas" "" q "$(url wm_test)" -v reserve=debit -f "$root/migration/preflight.sql"

# Quatre bases saines, une par couple de choix encore inconnus ; chaque scénario part d'une copie.
export MARQUE=en_vente FORME RESERVE
for FORME in supprimee marquee; do
  for RESERVE in debit blocage; do
    base="wm_${FORME}_$RESERVE"
    copie "$base" wm_miroir
    q "$(url "$base")" -v joueurs=200 -v cartes=1000 -v copies=4000 -v forme="$FORME" -v reserve="$RESERVE" -v marque="$MARQUE" -f "$root/migration/synth.sql"
    egal "$base : aucune table de public vide" "" \
      q "$(url "$base")" -c "select oid::regclass from pg_class where relkind = 'r' and relnamespace = 'public'::regnamespace and reltuples <= 0"
    bascule 0 "$base" inventaire
    attendu=""
    [[ $FORME == supprimee ]] || attendu="> colonne|public.user_cards.$MARQUE|boolean not null default false"
    egal "$base : inventaire" "$attendu" sed -n '/^[<>] job|/d; /^[<>]/p' "$tmp/$base/ecarts-schema.txt"
    bascule 0 "$base" controle
    sans_profil="$(q "$(url "$base")" -c "select 'compte_sans_profil|avertissement|' || id from auth.users where raw_user_meta_data = '{}'")"
    egal "$base : contrôle, un compte sans profil et rien d'autre" "$sans_profil" cat "$tmp/$base/controle.txt"
  done
done

# Pièges, un à un dans une transaction annulée : le contrôle attendu, à sa gravité, et lui seul s'ajoute à la base saine.
FORME=marquee RESERVE=blocage base=wm_marquee_blocage
sain="$tmp/$base/controle.txt"
pieges="$root/migration/synth-traps.sql"
bloc() { awk -v nom="$1" '/^-- piège /{dans = $3 == nom} dans' "$pieges"; }
ecarts() {  # <piège> <reserve> : « nombre > contrôle|gravité » par contrôle qui change
  bloc "$1" >"$tmp/piege.sql"
  q "$(url "$base")" -v reserve="$2" -c begin -f "$tmp/piege.sql" -f "$root/migration/preflight.sql" -c rollback >"$tmp/piege.txt"
  cat "$tmp/piege.txt" >>"$tmp/pieges.txt"
  { diff "$sain" "$tmp/piege.txt" || [[ $? -eq 1 ]]; } | sed -n '/^[<>]/p' | cut -d'|' -f1,2 | uniq -c | sed 's/^ *//'
}
liste="$(grep '^-- piège ' "$pieges")"
while read -r _ _ nom _ controle gravite n; do
  attendu="$n > $controle|$gravite"
  [[ $controle != rien ]] || attendu=""
  egal "piège $nom → $controle${gravite:+ ($gravite)}" "$attendu" ecarts "$nom" blocage
done <<<"$liste"
egal "piège solde_insuffisant sans effet quand la mise est déjà débitée" "" ecarts solde_insuffisant debit
egal "contrôle sans pseudo ni courriel" "" sed -n '/joueur_/Ip; /@/p' "$tmp/pieges.txt"

# Corrections : les lignes « a_corriger » disparaissent, le journal garde de quoi revenir, une relance ne fait rien. Les points des semaines
# passées, illisibles eux aussi, n'y entrent pas.
copie wm_essai "$base"
essai="$(url wm_essai)"
for nom in bataille_ouverte batailles_doubles points_decimaux points_anciens; do
  bloc "$nom" >"$tmp/piege.sql"
  q "$essai" -f "$tmp/piege.sql"
done
bascule 0 wm_essai controle
egal "à corriger n'est pas un refus" $'3 bataille_ouverte|a_corriger\n1 compte_sans_profil|avertissement\n1 points_illisibles|a_corriger' \
  sed 's/^ *//' "$tmp/sortie"
journal() { q "$essai" -c 'select quoi, avant, apres, count(*) from wm_migration.corrections group by 1, 2, 3 order by 1, 2'; }
attendu=$'bataille_ouverte|active|cancelled|2\nbataille_ouverte|pending|cancelled|1\npoints_illisibles|500.0|500|1'
for passe in 1 2; do
  bascule 0 wm_essai corrections
  egal "corrections, passe $passe : journal" "$attendu" journal
done
egal "corrections : la base porte les valeurs du journal" 4 q "$essai" -c "select count(*) from wm_migration.corrections c join public.battles b
  on b.id = c.ref and c.apres = case c.quoi when 'bataille_ouverte' then b.status::text else b.game_state ->> 'guildPoints' end"
bascule 0 wm_essai controle
egal "corrections : plus rien à corriger" "$(<"$sain")" cat "$tmp/wm_essai/controle.txt"

# Refus et usage.
bloc solde_negatif >"$tmp/piege.sql"
q "$essai" -f "$tmp/piege.sql"
bascule 1 wm_essai controle
egal "refus : la ligne bloquante est dite" "solde_negatif|bloquant" sed -nE 's/^(solde_negatif\|bloquant)\|.*/\1/p' "$tmp/sortie"
egal "durées : une ligne par étape faite, aucune pour un refus" $'controle\ncorrections\ncorrections\ncontrole' \
  sed -nE 's/\t[0-9]+\.[0-9]{3}$//p' "$tmp/wm_essai/durees.tsv"
bascule 1 wm_absente corrections  # psql sort en 2 quand la connexion échoue
usage() {  # <OUT> <étape> : le message et la sortie d'un mauvais appel
  local code=0
  DATABASE_URL="$essai" OUT="$1" bash "$root/migration/cutover.sh" "$2" 2>&1 || code=$?
  echo "sortie $code"
}
RESERVE='' egal "RESERVE sans défaut" $'cutover : RESERVE=debit|blocage, sans défaut\nsortie 2' usage "$tmp/usage" controle
egal "étape inconnue" $'cutover : étape inconnue : gele\nsortie 2' usage "$tmp/usage" gele
egal "OUT obligatoire" $'cutover : variable OUT manquante\nsortie 2' usage '' corrections
egal "OUT hors du dépôt" $'cutover : OUT doit être hors du dépôt\nsortie 2' usage "$root/.cache/bascule" corrections
