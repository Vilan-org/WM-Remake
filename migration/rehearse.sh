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
    bascule 0 "$base" empreinte avant
    PGTZ=Asia/Tokyo PGDATESTYLE=German bascule 0 "$base" empreinte bis
    egal "$base : deux empreintes sans écart, quels que soient les réglages du client" "" cat "$tmp/sortie"
  done
done
egal "durées : l'empreinte y porte son nom" $'inventaire\ncontrole\nempreinte avant\nempreinte bis' cut -f1 "$tmp/$base/durees.tsv"
masse() { grep -ho '"masse": [0-9]*' "$tmp/wm_supprimee_$1/avant.json" "$tmp/wm_marquee_$1/avant.json"; }
egal "masse : la même, mise en tête débitée ou bloquée" "$(masse blocage)" masse debit

# Réglages du client, d'un autre serveur ou de l'hébergeur (délai par instruction), sur des types que le miroir n'a pas : même empreinte.
copie wm_reglages "$base"
q "$(url wm_reglages)" -c "create table public.neuve as select interval '1 day 2 hours' as duree, bytea '\x00ff' as octets, 0.1::float8 + 0.2 as reel"
bascule 0 wm_reglages empreinte avant
PGOPTIONS="$PGOPTIONS -c statement_timeout=20ms -c intervalstyle=iso_8601 -c bytea_output=escape -c extra_float_digits=0" \
  bascule 0 wm_reglages empreinte bis
egal "empreinte : ni les réglages ni le délai par instruction ne la changent" "" cat "$tmp/sortie"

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

# Rapprochement : une base altérée est refusée, table et seau nommés, rien de plus. Chaque SQL rend les écarts attendus.
altere() {  # <libellé> <SQL>
  local attendu
  copie wm_altere "$base"
  mkdir -p "$tmp/wm_altere"
  cp "$tmp/$base/avant.json" "$tmp/wm_altere/"
  attendu="$(q "$(url wm_altere)" -c "create function pg_temp.seau(text, anyelement) returns text language sql as
    \$\$ select \$1 || '/' || left(md5(\$2::text), 2) \$\$" -c "$2" | sort -u)"
  bascule 1 wm_altere empreinte apres
  egal "empreinte : $1" "$attendu" sed -n 's/ : .* → .*//p' "$tmp/sortie"
}
altere "une copie de plus" "with c as (update public.user_cards set count = count + 1
    where id = (select id from public.user_cards where not is_shiny limit 1) returning id, snapshot_rarity)
  select unnest(array['agregat copies ' || snapshot_rarity, pg_temp.seau('public.user_cards', id)]) from c"
altere "une rareté figée" "with c as (update public.user_cards set snapshot_rarity = 'L'
    where id = (select id from public.user_cards where not is_shiny and snapshot_rarity = 'C' limit 1) returning id)
  select unnest(array['agregat copies C', 'agregat copies L', pg_temp.seau('public.user_cards', id)]) from c"
altere "une étiquette ôtée d'une copie" "with e as (delete from public.user_card_tags
    where (user_card_id, tag_id) = (select user_card_id, tag_id from public.user_card_tags limit 1) returning user_card_id)
  select unnest(array['public.user_card_tags', pg_temp.seau('public.user_card_tags', user_card_id)]) from e"
altere "un wikibidou d'un joueur à l'autre, à masse égale" "update public.profiles p set wikibidous_balance = wikibidous_balance + d.ecart
  from (values ('joueur_1', 1), ('joueur_2', -1)) d (pseudo, ecart) where username = pseudo returning pg_temp.seau('public.profiles', id)"
altere "un mot de passe et une identité" "with
    u as (update auth.users set encrypted_password = 'autre' where email = 'joueur_7@test.local' returning id),
    i as (update auth.identities set identity_data = '{}' where email = 'joueur_8@test.local' returning provider_id)
  select pg_temp.seau('auth.users', id) from u union select pg_temp.seau('auth.identities', provider_id) from i"
altere "les autres agrégats" "with
    a as (update public.auctions set status = 'cancelled'
      where id = (select id from public.auctions where status = 'active' and current_bid is null limit 1) returning id),
    e as (update public.trades set status = 'expired' where id = (select id from public.trades where status = 'pending' limit 1) returning id),
    p as (update public.profiles set packs_remaining = packs_remaining + 1 where username = 'joueur_1' returning id),
    s as (update public.user_achievements set claimed_at = now() where (user_id, achievement_id) =
      (select user_id, achievement_id from public.user_achievements where claimed_at is null limit 1) returning user_id)
  select unnest(array['agregat encheres_actives', 'agregat echanges_en_attente', 'agregat paquets', 'agregat succes_reclames'])
  union select pg_temp.seau('public.auctions', id) from a union select pg_temp.seau('public.trades', id) from e
  union select pg_temp.seau('public.profiles', id) from p union select pg_temp.seau('public.user_achievements', user_id) from s"
altere "une table inconnue" "create table public.neuve (id int); select unnest(array['colonne public.neuve.id', 'public.neuve'])"
altere "une colonne figée disparue" "alter table public.cards drop column summary;
  select 'colonne public.cards.summary' union select pg_temp.seau('public.cards', id) from public.cards"
bascule 1 wm_altere empreinte avant
egal "empreinte avant ne se refait pas : refus" "cutover : refus, $tmp/wm_altere/avant.json existe déjà : la référence ne se refait pas" \
  cat "$tmp/sortie"
egal "empreinte avant ne se refait pas : fichier intact" "$(md5sum <"$tmp/$base/avant.json")" md5sum <"$tmp/wm_altere/avant.json"

# Ce qui a le droit de bouger : colonnes ajoutées ou rangées autrement, sessions et connexions, ordre des lignes, et ce que le rattrapage déplace
# (copies en vente au séquestre, leurs liens à part, mises bloquées débitées), remis en place par l'empreinte.
for base in wm_supprimee_debit wm_marquee_blocage; do
  FORME="$(cut -d_ -f2 <<<"$base")" RESERVE="${base##*_}"
  copie wm_deplacee "$base"
  mkdir -p "$tmp/wm_deplacee"
  cp "$tmp/$base/avant.json" "$tmp/wm_deplacee/"
  q "$(url wm_deplacee)" -v reserve="$RESERVE" -f - <<'SQL'
alter table public.profiles add column collection_seen_at timestamptz default now();
delete from auth.sessions;
update auth.users set last_sign_in_at = now();
update public.cards set atk = atk where atk % 2 = 0;
alter table auth.identities rename to identities_avant;
create table auth.identities as
select id, email, updated_at, created_at, last_sign_in_at, provider, identity_data, user_id, provider_id from auth.identities_avant;
create schema wm;
create schema wm_migration;
create table wm.auction_escrow as
select a.id as auction_id, coalesce(to_jsonb(u), jsonb_build_object('id', a.user_card_id, 'user_id', a.seller_id)) as user_card
from public.auctions a left join public.user_cards u on u.id = a.user_card_id where a.status = 'active';
create table wm_migration.liens as
select e.auction_id, array(select tag_id from public.user_card_tags where user_card_id = u.id) as etiquettes, s.position,
  p.id is not null as avatar, p.avatar_url
from wm.auction_escrow e join public.user_cards u on to_jsonb(u.id) = e.user_card -> 'id'
left join public.showcase s on s.user_card_id = u.id left join public.profiles p on p.avatar_user_card_id = u.id;
update public.profiles p set avatar_url = null from wm.auction_escrow e where to_jsonb(p.avatar_user_card_id) = e.user_card -> 'id';
delete from public.user_cards u using wm.auction_escrow e where to_jsonb(u.id) = e.user_card -> 'id';
update public.profiles p set wikibidous_balance = wikibidous_balance - m.mises
from (select current_bidder_id, sum(current_bid) as mises from public.auctions where status = 'active' group by 1) m
where p.id = m.current_bidder_id and :'reserve' = 'blocage';
SQL
  bascule 0 wm_deplacee empreinte apres
  egal "$base : aucun écart après le séquestre" "" cat "$tmp/sortie"
done
q "$(url wm_deplacee)" -c "grant usage on schema auth, wm, wm_migration to authenticated" \
  -c "grant select on all tables in schema public, auth, wm, wm_migration to authenticated"
PGOPTIONS="$PGOPTIONS -c role=authenticated" bascule 1 wm_deplacee empreinte apres
egal "empreinte par un rôle soumis à la RLS : erreur, jamais des lignes en moins" "would be affected by row-level security policy" \
  sed -nE 's/.*(would be affected by row-level security policy).*/\1/p' "$tmp/sortie"

# Refus et usage.
bloc solde_negatif >"$tmp/piege.sql"
q "$essai" -f "$tmp/piege.sql"
bascule 1 wm_essai controle
egal "refus : la ligne bloquante est dite" "solde_negatif|bloquant" sed -nE 's/^(solde_negatif\|bloquant)\|.*/\1/p' "$tmp/sortie"
egal "durées : une ligne par étape faite, aucune pour un refus" $'controle\ncorrections\ncorrections\ncontrole' \
  sed -nE 's/\t[0-9]+\.[0-9]{3}$//p' "$tmp/wm_essai/durees.tsv"
bascule 1 wm_absente corrections  # psql sort en 2 quand la connexion échoue
bascule 1 wm_absente empreinte avant
egal "empreinte interrompue : aucune référence laissée" "" find "$tmp/wm_absente" -name avant.json
bascule 1 wm_absente empreinte apres
egal "empreinte sans référence" "cutover : refus, $tmp/wm_absente/avant.json manque : pas de référence" cat "$tmp/sortie"
usage() {  # <OUT> <étape…> : le message et la sortie d'un mauvais appel
  local code=0
  DATABASE_URL="$essai" OUT="$1" bash "$root/migration/cutover.sh" "${@:2}" 2>&1 || code=$?
  echo "sortie $code"
}
RESERVE='' egal "RESERVE sans défaut" $'cutover : RESERVE=debit|blocage, sans défaut\nsortie 2' usage "$tmp/usage" controle
FORME='' egal "FORME sans défaut" $'cutover : FORME=supprimee|marquee, sans défaut\nsortie 2' usage "$tmp/usage" empreinte avant
egal "empreinte sans nom" $'cutover : empreinte <nom>, en minuscules\nsortie 2' usage "$tmp/usage" empreinte
egal "empreinte hors de OUT" $'cutover : empreinte <nom>, en minuscules\nsortie 2' usage "$tmp/usage" empreinte ../avant
egal "étape inconnue" $'cutover : étape inconnue : gele\nsortie 2' usage "$tmp/usage" gele
egal "OUT obligatoire" $'cutover : variable OUT manquante\nsortie 2' usage '' corrections
egal "OUT hors du dépôt" $'cutover : OUT doit être hors du dépôt\nsortie 2' usage "$root/.cache/bascule" corrections
