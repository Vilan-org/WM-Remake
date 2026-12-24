#!/usr/bin/env bash
# Répète la bascule sur une base de l'original simulée (synth.sql), par les commandes mêmes de cutover.sh : npm run test:migration.
# D'abord ses deux chaînes entières, A (sur place) et B (dump, puis base neuve), ensuite chaque cas à part ; finit par la durée de leurs étapes.
#   bash migration/rehearse.sh [--joueurs n] [--cartes n] [--copies n]   à ce volume, les deux chaînes seules, pour ces durées (PG_FSYNC=on)
# Cluster du banc (sous son verrou s'il est partagé), ou serveur de $DATABASE_URL. S'arrête au premier « FAIL ».
# PG_DUMP, PG_RESTORE : les commandes à lancer si celles d'ici sont plus anciennes que le serveur, qu'elles refuseraient.
set -Eeuo pipefail
shopt -s inherit_errexit  # une commande en échec dans $(…) arrête aussi le script
trap 'echo "rehearse.sh:$LINENO : sortie $? de « $BASH_COMMAND »" >&2' ERR
joueurs=200 cartes=1000 copies=4000 volume=$#
while (($#)); do
  [[ "$1" =~ ^--(joueurs|cartes|copies)$ && "${2:-}" =~ ^[0-9]+$ ]] || { echo "rehearse : [--joueurs n] [--cartes n] [--copies n]" >&2; exit 2; }
  declare "${1#--}=$2"
  shift 2
done
: "${PG_DUMP:=pg_dump}" "${PG_RESTORE:=pg_restore}"
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"
export LC_ALL=C.UTF-8  # comm : même ordre que le « collate "C" » des inventaires
tmp="$(mktemp -d)"
trace="$tmp"  # brouillons de l'étape en cours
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
depuis() { "${@:2}" | comm -3 "$1" -; }  # <fichier trié> <commande…> : lignes parties ou, après une tabulation, venues depuis ce fichier
q() { psql "$1" -XAtq -v ON_ERROR_STOP=1 "${@:2}"; }
erreur() { { ! q "$@" 2>&1 >/dev/null || echo "ERROR:  aucune"; } | sed -n 's/.*ERROR:  //p'; }  # le message d'une requête qui doit échouer
banc() { bash "$root/scripts/db-test.sh" "$1" | sed 's/^DATABASE_URL=//'; }  # monte wm_test, rend son URL
url() { sed "s#/wm_test#/$1#" <<<"$wm_test"; }
copie() { q "$(url postgres)" -c "drop database if exists $1 with (force)" -c "create database $1 template $2"; }  # <base neuve> <modèle>
schema() { q "$(url "$1")" -v schemas=public,wm,wm_index -f "$root/migration/schema-diff.sql"; }
# <sortie attendue> <base> <étape…> : cutover.sh sur cette base, son dossier OUT à son nom. FORME, RESERVE et MARQUE viennent de l'environnement.
bascule() {
  local code=0
  DATABASE_URL="$(url "$2")" MIRROR_URL="$(url wm_miroir)" OUT="$tmp/$2" bash "$root/migration/cutover.sh" "${@:3}" >"$trace/sortie" 2>&1 || code=$?
  [[ $code == "$1" ]] || echec "cutover.sh ${*:3} sur $2 : sortie $code, attendue $1"$'\n'"$(cat "$trace/sortie")"
}

synth() {  # <base neuve> : l'original simulé, au volume et aux choix courants
  copie "$1" wm_miroir
  q "$(url "$1")" -v joueurs="$joueurs" -v cartes="$cartes" -v copies="$copies" -v forme="$FORME" -v reserve="$RESERVE" -v marque="$MARQUE" \
    -f "$root/migration/synth.sql"
}
# Des objets que le miroir n'a pas : une fonction dont dépend une politique, une autre que service_role ne tient que de PUBLIC, une table inconnue,
# un droit de colonne, et deux triggers à lui qui nomment leur table sans schéma.
decor() {  # <base>
  q "$(url "$1")" -f - <<'SQL'
create function public.visible(uuid) returns boolean language sql stable as 'select true';
create policy visibles on public.user_cards for select to authenticated using (public.visible(user_id));
create function public.reservee() returns int language sql as 'select 1';
create table public.archives (id int);
grant select, insert on public.archives to public;
grant delete on public.archives to anon, service_role;
grant update (id) on public.archives to authenticated with grant option;
grant update (bio) on public.profiles to authenticated;
create sequence public.numeros;
grant usage, update on sequence public.numeros to anon;
create table public.suivi (quand timestamptz);
create function public.suivre() returns trigger language plpgsql as 'begin insert into suivi values (now()); return null; end';
create trigger suivre after update on public.auctions for each row when (old.end_at <> new.end_at) execute function public.suivre();
create trigger suivre after update of status on public.battles for each row execute function public.suivre();
SQL
}
reprise() {  # <base neuve> <modèle> : la base et sa référence
  copie "$1" "$2"
  mkdir -p "$tmp/$1"
  cp "$tmp/$2/avant.json" "$tmp/$1/"
}

# Montage du miroir seul.
wm_test="$(banc --mirror-only)"
egal "--mirror-only : public, sans wm ni helpers" "t|t|t" \
  q "$wm_test" -c "select to_regclass('public.profiles') is not null, to_regnamespace('wm') is null, to_regnamespace('tests') is null"
copie wm_miroir wm_test
DATABASE_URL="$(url postgres)"
export DATABASE_URL MARQUE=en_vente FORME RESERVE

# Les deux chaînes, sur le couple de choix qui déplace le plus : copies marquées à retirer avec leurs liens, mises à débiter.
FORME=marquee RESERVE=blocage
synth wm_a
decor wm_a
copie wm_b wm_a
# A, sur place.
for etape in inventaire controle index gel corrections "empreinte avant" migrations rattrapage "empreinte apres" verdict degel jobs; do
  bascule 0 wm_a $etape
done
# B, dans l'ordre de la fenêtre : gel et référence sur la source, dump, puis tout le reste sur une base neuve, au même OUT. Une référence reprise
# là-bas tairait ce que la restauration a perdu.
chrono() {  # <étape> <commande…> : sa durée, au journal de B
  local debut="${EPOCHREALTIME/[.,]/}"
  "${@:2}"
  printf '%s\t%.3f\n' "$1" "$((${EPOCHREALTIME/[.,]/} - debut))e-6" >>"$tmp/wm_b/durees.tsv"
}
restaure() {  # <base neuve>
  copie "$1" template0
  ln -s wm_b "$tmp/$1"
  $PG_RESTORE --exit-on-error -d "$(url "$1")" <"$tmp/b.dump"
}
for etape in gel corrections "empreinte avant"; do bascule 0 wm_b $etape; done
chrono pg_dump $PG_DUMP -Fc "$(url wm_b)" >"$tmp/b.dump"
chrono pg_restore restaure wm_cible
# Chez l'hébergeur, un dump n'emporte pas le schéma auth, donc pas le trigger du gel : « inventaire » contre la source n'en fait pas un écart.
q "$(url wm_cible)" -c "drop trigger wm_gel on auth.users"
schema wm_b >"$tmp/schema.txt"
egal "B : même schéma que la source gelée" "" depuis "$tmp/schema.txt" schema wm_cible
for etape in "empreinte restauree" index migrations rattrapage "empreinte apres" verdict degel jobs; do bascule 0 wm_cible $etape; done
ab() {
  local code=0
  node "$root/migration/reconcile-diff.ts" "$tmp/wm_a/apres.json" "$tmp/wm_b/apres.json" || code=$?
  echo "sortie $code"
}
egal "A et B : même empreinte au bout" "sortie 0" ab
schema wm_a >"$tmp/schema.txt"
egal "A et B : même schéma, droits compris" "" depuis "$tmp/schema.txt" schema wm_cible
egal "B : sessions et empreintes de mot de passe d'auth restaurées" "$(((joueurs + 3) / 4))|$((joueurs + 1))" q "$(url wm_cible)" -c "select
  (select count(*) from auth.sessions), (select count(*) from auth.users where encrypted_password like '\$2a\$10\$%')"
tableau() {  # durées en secondes ; dernière ligne : la fenêtre, telle que chaque chaîne l'a jouée
  awk -F'\t' 'BEGIN { print "étape | A | B\n--- | --- | ---" }
    FNR == 1 { chaine++ }
    !vues[$1]++ { etapes[++n] = $1 }
    $1 == "gel" { ouvert = 1 }
    { d[chaine, $1] = $2 }
    ouvert { d[chaine, "gel à degel"] += $2 }
    $1 == "degel" { ouvert = 0 }
    function duree(c, e) { return (c, e) in d ? d[c, e] : "-" }
    END { etapes[++n] = "gel à degel"; for (i = 1; i <= n; i++) print etapes[i] " | " duree(1, etapes[i]) " | " duree(2, etapes[i]) }' \
    "$tmp/wm_a/durees.tsv" "$tmp/wm_b/durees.tsv"
}
if ((volume)); then
  tableau
  exit
fi

# Schéma public d'un dump à la place de 0*.sql : un index ôté du dump est le seul écart de la base complète. Chez l'hébergeur, le dump porte
# aussi les droits par défaut d'un rôle que le banc n'a pas.
$PG_DUMP --schema-only -n public "$(url wm_miroir)" | sed '/user_cards_user_id_idx/d' >"$tmp/miroir.sql"
echo 'ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO postgres;' >>"$tmp/miroir.sql"
banc --setup-only >/dev/null
schema wm_test >"$tmp/ordinaire.txt"
MIRROR_SQL="$tmp/miroir.sql" banc --setup-only >/dev/null
schema wm_test >"$tmp/dump.txt"
index="$(grep '^index|public.user_cards_user_id_idx|' "$tmp/ordinaire.txt")"
egal "MIRROR_SQL : base complète sur le schéma du dump" "$index" comm -3 "$tmp/ordinaire.txt" "$tmp/dump.txt"
egal "contrôle d'une base déjà migrée : nos triggers ne comptent pas" "" q "$(url wm_test)" -v reserve=debit -f "$root/migration/preflight.sql"

# Quatre bases saines, une par couple de choix encore inconnus ; chaque scénario part d'une copie.
for FORME in supprimee marquee; do
  for RESERVE in debit blocage; do
    base="wm_${FORME}_$RESERVE"
    synth "$base"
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
    egal "$base : deux empreintes sans écart, quels que soient les réglages du client" "" cat "$trace/sortie"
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
egal "empreinte : ni les réglages ni le délai par instruction ne la changent" "" cat "$trace/sortie"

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

# Index avant la fenêtre : les nôtres qui ne sont pas uniques, leur schéma, et rien d'autre. Un index resté invalide est refait, s'il est à nous.
copie wm_avance "$base"
avance="$(url wm_avance)"
schema wm_avance >"$tmp/sans.txt"
ajouts() {
  depuis "$tmp/sans.txt" schema wm_avance | sed -E 's/^\t/+/; s/^(\+index)\|public\..* valide$/\1/' | cut -d'|' -f1,2 | uniq -c | sed 's/^ *//'
}
indexes() { q "$avance" -c "select oid, relname, indisvalid from pg_index join pg_class on oid = indexrelid
  where relnamespace = 'public'::regnamespace order by relname"; }
refaits() { indexes | { diff "$tmp/index.txt" - || [[ $? -eq 1 ]]; } | sed -nE 's/^([<>]) [0-9]+\|/\1 /p'; }
q "$avance" -f - <<'SQL'
create schema essai;
create function essai.bloquant() returns event_trigger language plpgsql as $$ begin
  if tg_tag = 'CREATE INDEX' and current_query() !~* 'index concurrently' then
    raise exception 'index qui bloque les écritures';
  end if;
end $$;
create event trigger bloquant on ddl_command_start execute function essai.bloquant();
SQL
bascule 0 wm_avance index
egal "index : 61 de plus, valides, sans wm ni trigger" \
  $'1 +droit|wm_index.search_text(text,text)\n1 +droit|wm_index\n1 +fonction|wm_index.search_text(text,text)\n61 +index' ajouts
q "$avance" -c "update pg_index set indisvalid = false
  where indexrelid in ('public.auctions_active_card_idx'::regclass, 'public.user_cards_user_id_idx'::regclass)"
indexes >"$tmp/index.txt"
bascule 0 wm_avance index
egal "index : le nôtre resté invalide est refait, le sien non" $'< auctions_active_card_idx|f\n> auctions_active_card_idx|t' refaits
indexes >"$tmp/index.txt"
bascule 0 wm_avance index
egal "index : relancée, rien ne change" "" refaits

# Gel : droits, enchères échues, jobs, puis dégel.
gestes() {  # <base> : code par code, le joueur 3 (étoile, étiquette, souhait, sync_profile_packs, lecture), service_role (écrit, appelle), puis le
  # service des comptes (inscription, suppression, courriel confirmé, nouveau mot de passe ; connexion par un lien de mot de passe oublié)
  q "$(url "$1")" -f - 2>/dev/null <<'SQL' | paste -sd' '
\set ON_ERROR_STOP off
select md5('joueur:3')::uuid as joueur, md5('copie:2')::uuid as copie, md5('À échanger:3')::uuid as etiquette, md5('carte:500')::uuid as carte \gset
select set_config('request.jwt.claims', jsonb_build_object('sub', :'joueur')::text, false) \g /dev/null
set role authenticated;
begin; update public.user_cards set starred = not starred where id = :'copie'; \echo :SQLSTATE
rollback; begin; insert into public.user_card_tags (user_card_id, tag_id) values (:'copie', :'etiquette'); \echo :SQLSTATE
rollback; begin; insert into public.wishlist_items (user_id, card_id) values (:'joueur', :'carte'); \echo :SQLSTATE
rollback; select from public.sync_profile_packs(:'joueur'); \echo :SQLSTATE
select count(*) > 0 from public.user_cards;
set role service_role;
begin; insert into public.archives values (1); \echo :SQLSTATE
rollback; select public.reservee();
set role supabase_auth_admin;
begin; insert into auth.users (id, email) values (gen_random_uuid(), 'neuf@test.local'); \echo :SQLSTATE
rollback; begin; delete from auth.users where email = 'joueur_0@test.local'; \echo :SQLSTATE
rollback; begin; update auth.users set confirmation_token = '', email_confirmed_at = now() where email = 'joueur_9@test.local'; \echo :SQLSTATE
rollback; begin; update auth.users set encrypted_password = 'neuf' where email = 'joueur_1@test.local'; \echo :SQLSTATE
rollback; begin; update auth.users set recovery_token = 'lien', recovery_sent_at = now(), last_sign_in_at = now() where email = 'joueur_1@test.local';
\echo :SQLSTATE
rollback;
SQL
}
droits() { schema "$1" | grep '^droit|public'; }
etat_jobs() { q "$(url "$1")" -c "select string_agg(concat_ws(' ', jobname, active), ', ' order by jobid) from cron.job"; }
mkdir "$tmp/bin"
cat >"$tmp/bin/sleep" <<'SH'
#!/usr/bin/env bash
# Le temps passe sans attendre ; à la $REGLE-ième pause, son régleur finit les enchères échues.
echo "$1" >>"$PAUSES"
[[ $(wc -l <"$PAUSES") != "${REGLE:-}" ]] || psql "$DATABASE_URL" -Xqc "update public.auctions set status = 'settled_unsold', settled_at = now()
  where status = 'active' and end_at <= now()"
SH
chmod +x "$tmp/bin/sleep"
export PAUSES="$tmp/pauses.txt"
reprise wm_gele "$base"
gele="$(url wm_gele)"
decor wm_gele
droits wm_gele >"$tmp/droits.txt"
siens="settle-auctions t, refresh-rarity t, expire-trades f, tache-hote f"
coupes="settle-auctions f, refresh-rarity f, expire-trades f, tache-hote f"
libres="00000 00000 00000 3F000 t 00000 1 00000 00000 00000 00000 00000"
egal "avant le gel : le joueur écrit, sauf ce qui demande wm" "$libres" gestes wm_gele
bascule 1 wm_gele corrections
egal "corrections : refus sans gel" "cutover : refus, gel absent, attendu : ouvert" cat "$trace/sortie"
q "$gele" -c "grant insert on public.archives to service_role with grant option" -c "set role service_role" -c "grant insert on public.archives to anon"
bascule 1 wm_gele gel
egal "gel : refus d'un droit donné par un autre que le propriétaire" "refus : gel incomplet, droits à retirer à la main : INSERT public.archives anon" \
  sed -n '1s/.*ERROR:  //p' "$trace/sortie"
egal "gel refusé : rien d'écrit" t q "$gele" -c "select to_regnamespace('wm_migration') is null"
q "$gele" -c "revoke insert on public.archives from service_role cascade"
egal "gel : décor remis" "" depuis "$tmp/droits.txt" droits wm_gele
echue="$(q "$gele" -c "update public.auctions set end_at = now() - interval '1 minute' where id = (select id from public.auctions
  where status = 'active' and current_bidder_id is null order by id limit 1) returning id")"
PATH="$tmp/bin:$PATH" bascule 1 wm_gele gel
egal "gel : refus tant qu'une enchère échue est active" \
  "cutover : refus, gel inachevé après cinq minutes, le relancer, ou retour, degel, jobs :"$'\n'"enchère échue encore active : $echue" cat "$trace/sortie"
egal "gel : cinq minutes au plus" 295 awk '{ s += $1 } END { print s }' "$PAUSES"
egal "gel refusé : ses jobs tournent toujours" "$siens" etat_jobs wm_gele
for cas in "corrections:ouvert" "empreinte avant:absent ou ouvert" "migrations:ouvert ou clos" "jobs:clos ou clos après retour"; do
  bascule 1 wm_gele ${cas%:*}
  egal "${cas%:*} : refus sur un gel inachevé" "cutover : refus, gel inachevé, attendu : ${cas#*:}" cat "$trace/sortie"
done
copie wm_inacheve wm_gele
for etape in retour degel jobs; do bascule 0 wm_inacheve $etape; done
egal "gel inachevé : retour, degel et jobs rendent les droits" "" depuis "$tmp/droits.txt" droits wm_inacheve
egal "gel inachevé : retour, degel et jobs laissent ses jobs" "$siens" etat_jobs wm_inacheve
sauvegarde() { q "$gele" -c "table wm_migration.droits" -c "table wm_migration.jobs" -c "select debut, fin from wm_migration.gel" | sort; }
sauvegarde >"$tmp/sauvegarde.txt"
rm "$PAUSES"
REGLE=2 PATH="$tmp/bin:$PATH" bascule 0 wm_gele gel
egal "gel : attend son régleur, puis coupe ses jobs" $'5\n5' cat "$PAUSES"
egal "gel : dit qu'il est complet" "gel complet : navigateur et comptes fermés, ses jobs coupés" cat "$trace/sortie"
egal "gel : ses jobs coupés" "$coupes" etat_jobs wm_gele
egal "gel : le joueur n'écrit plus et lit encore, service_role garde tout, les comptes ne font plus que se connecter" \
  "42501 42501 42501 42501 t 00000 1 P0001 P0001 P0001 P0001 00000" gestes wm_gele
q "$gele" -c "create table public.tardive ()" -c "grant insert on public.tardive to anon" \
  -c "update public.auctions set end_at = now() where id = (select id from public.auctions where status = 'active' order by id limit 1)"
PATH="$tmp/bin:$PATH" bascule 0 wm_gele gel
egal "gel relancé : une enchère finie depuis la coupure de ses jobs ne le retient pas" $'5\n5' cat "$PAUSES"
egal "gel relancé : la sauvegarde d'origine, plus ce qui est apparu depuis" \
  $'\t1|t\n\t2|t\n\t3|f\n\t4|f\n\ttable|public.tardive||anon|INSERT|f' depuis "$tmp/sauvegarde.txt" sauvegarde
bascule 1 wm_gele jobs
egal "jobs : refus avant le dégel" "cutover : refus, gel ouvert, attendu : clos ou clos après retour" cat "$trace/sortie"
bascule 0 wm_gele degel
q "$gele" -c "drop table public.tardive"
egal "dégel : droits d'avant" "" depuis "$tmp/droits.txt" droits wm_gele
egal "dégel : le joueur écrit de nouveau, les comptes rouvrent" "$libres" gestes wm_gele
bascule 1 wm_gele corrections
egal "corrections : refus après le dégel" "cutover : refus, gel clos, attendu : ouvert" cat "$trace/sortie"
q "$gele" -c "grant truncate on public.archives to anon"
droits wm_gele >"$tmp/droits.txt"
sauvegarde >"$tmp/sauvegarde.txt"
bascule 0 wm_gele gel
repris() { depuis "$tmp/sauvegarde.txt" sauvegarde | sed -n '/|public\./p'; }
egal "gel après un dégel : sauvegarde neuve" $'\ttable|public.archives||anon|TRUNCATE|f\ntable|public.tardive||anon|INSERT|f' repris
bascule 0 wm_gele degel
egal "second dégel : droits d'avant ce gel" "" depuis "$tmp/droits.txt" droits wm_gele
egal "second dégel : au journal, les fins de ce gel seulement" t q "$gele" -c "select count(*) > 0 and count(*) = count(distinct auction_id)
  from wm_migration.fins"
# Fenêtre abandonnée, deux gels plus tard : ses jobs d'avant le premier, moins celui qu'il a supprimé. Rendus, le gel suivant les relève à neuf.
q "$gele" -c "select cron.unschedule(jobid) from cron.job where jobname = 'expire-trades'" >/dev/null
bascule 0 wm_gele jobs
egal "jobs après deux gels sans migrations : les siens comme avant" "settle-auctions t, refresh-rarity t, tache-hote f" etat_jobs wm_gele
q "$gele" -c "update cron.job set active = false where jobname = 'refresh-rarity'"
for etape in gel degel jobs jobs; do bascule 0 wm_gele $etape; done
egal "jobs rendus : le gel suivant les relève à neuf, une relance ne change rien" "settle-auctions t, refresh-rarity f, tache-hote f" etat_jobs wm_gele
# Sans pg_cron : complet dès qu'aucune enchère n'est échue, et le reste même si une autre finit ensuite, que plus rien ne réglera.
copie wm_sans_cron "$base"
q "$(url wm_sans_cron)" -c "drop schema cron cascade"
bascule 0 wm_sans_cron gel
q "$(url wm_sans_cron)" -c "update public.auctions set end_at = now() where id = (select id from public.auctions where status = 'active' order by id limit 1)"
PATH="$tmp/bin:$PATH" bascule 0 wm_sans_cron gel
bascule 0 wm_sans_cron corrections

# Un verrou tenu ailleurs : l'étape attend cinq secondes au plus, trois fois, puis refuse ; relancée, elle passe.
coupures() {  # <base> <motif> : les cinq prochaines instructions à ce motif échouent
  q "$(url "$1")" -f - <<SQL
create schema essai;
create sequence essai.coupures;
create function essai.coupe() returns event_trigger language plpgsql as \$\$ begin
  if current_query() like '%$2%' and nextval('essai.coupures') <= 5 then
    raise exception 'coupure, lock_timeout %', current_setting('lock_timeout');
  end if;
end \$\$;
create event trigger coupe on ddl_command_start execute function essai.coupe();
SQL
}
trois_essais() {  # <base> <étape> <fichier>
  bascule 1 "$1" "$2"
  egal "$2 : trois essais, cinq secondes d'attente au plus pour un verrou" \
    $'coupure, lock_timeout 5s\ncoupure, lock_timeout 5s\ncoupure, lock_timeout 5s\ncutover : refus, '"$3 en échec après trois essais" \
    sed -n 's/.*ERROR:  //p; /^cutover/p' "$trace/sortie"
}
copie wm_verrou "$base"
coupures wm_verrou "trigger %wm_gel %"
for etape in gel degel; do
  trois_essais wm_verrou $etape freeze.sql
  bascule 0 wm_verrou $etape
  q "$(url wm_verrou)" -c "alter sequence essai.coupures restart"
done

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
  sed 's/^ *//' "$trace/sortie"
journal() { q "$essai" -c 'select quoi, avant, apres, count(*) from wm_migration.corrections group by 1, 2, 3 order by 1, 2'; }
bascule 0 wm_essai gel
attendu=$'bataille_ouverte|active|cancelled|2\nbataille_ouverte|pending|cancelled|1\npoints_illisibles|500.0|500|1'
for passe in 1 2; do
  bascule 0 wm_essai corrections
  egal "corrections, passe $passe : journal" "$attendu" journal
done
egal "corrections : la base porte les valeurs du journal" 4 q "$essai" -c "select count(*) from wm_migration.corrections c join public.battles b
  on b.id = c.ref and c.apres = case c.quoi when 'bataille_ouverte' then b.status::text else b.game_state ->> 'guildPoints' end"
bascule 0 wm_essai controle
egal "corrections : plus rien à corriger" "$(<"$sain")" cat "$tmp/wm_essai/controle.txt"
copie wm_valide wm_essai
batailles() { q "$(url "$1")" -c "select id, status, game_state from public.battles order by id"; }
batailles wm_valide >"$tmp/batailles.txt"
for etape in degel gel retour degel jobs; do bascule 0 wm_valide $etape; done
egal "jobs : un second gel, puis un retour, les rendent comme avant le premier" "$siens" etat_jobs wm_valide
egal "corrections gardées par un premier dégel : le retour d'un essai suivant n'y touche pas" "" \
  depuis "$tmp/batailles.txt" batailles wm_valide

# Rapprochement : une base altérée est refusée, table et seau nommés, rien de plus. Chaque SQL rend les écarts attendus.
defaut() {  # <modèle> <SQL> : wm_altere = ce modèle et sa référence, plus ce SQL, dont la sortie triée devient $attendu
  reprise wm_altere "$1"
  attendu="$(q "$(url wm_altere)" -c "create function pg_temp.seau(text, anyelement) returns text language sql as
    \$\$ select \$1 || '/' || left(md5(\$2::text), 2) \$\$" -c "$2" | sort -u)"
}
altere() {  # <libellé> <SQL>
  defaut "$base" "$2"
  bascule 1 wm_altere empreinte apres
  egal "empreinte : $1" "$attendu" sed -n 's/ : .* → .*//p' "$trace/sortie"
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
  cat "$trace/sortie"
egal "empreinte avant ne se refait pas : fichier intact" "$(md5sum <"$tmp/$base/avant.json")" md5sum <"$tmp/wm_altere/avant.json"

# Une ligne perdue par la restauration : vue aussitôt, et encore au verdict si on passe outre.
restaure wm_perdue
defaut wm_perdue "with m as (delete from public.chat_messages where id = (select id from public.chat_messages limit 1) returning id)
  select unnest(array['public.chat_messages', pg_temp.seau('public.chat_messages', id)]) from m"
bascule 1 wm_altere empreinte restauree
egal "B : une ligne perdue par la restauration" "$attendu" sed -n 's/ : .* → .*//p' "$trace/sortie"
for etape in migrations rattrapage; do bascule 0 wm_altere $etape; done
bascule 1 wm_altere verdict
egal "B : une ligne perdue par la restauration, au verdict" "$attendu"$'\nNO-GO' sed 's/ : .* → .*//' "$trace/sortie"
bascule 1 wm_altere degel
egal "degel : refus après un NO-GO" "cutover : refus, rattrapage sans GO : retour d'abord, ou verdict s'il n'a pas été joué" cat "$trace/sortie"
rm "$tmp/wm_perdue"
bascule 1 wm_perdue empreinte avant
egal "B : une seconde référence, refusée même avec un autre OUT" \
  "cutover : refus, ce gel a déjà sa référence, $tmp/wm_b/avant.json : une autre cacherait ce qui s'est perdu depuis. Fichier perdu : retour, \
degel, jobs, puis nouvel essai" cat "$trace/sortie"

# La chaîne, sur les quatre couples, puis rejouée. Départ : la base saine, plus une colonne inconnue de nous sur les copies, un meneur qui ne
# paierait pas deux fois ses mises, un de ses succès au titre d'une de nos règles inférées, de quoi corriger, et deux triggers à lui sur les comptes.
# Le gel dure depuis 45 minutes ; une enchère sans mise y a fini.
fins() { q "$(url "$1")" -c "select id, end_at from public.auctions where status = 'active' order by id"; }
# Ce que le retour doit rendre : tout le schéma public, sauf nos colonnes et nos index qui ne sont pas uniques.
origine() { schema "$1" | sed -n '/^[a-z]*|public\./p' | sed '/^colonne|/d; /^index|/{ /UNIQUE/!d }'; }
retire() {  # <base> : ces deux triggers, comme l'exploitant le fait sous le gel, l'un supprimé, l'autre coupé
  q "$(url "$1")" -c "drop trigger cree_profil on auth.users" -c "alter table public.profiles disable trigger suivre"
}
depart() {  # <base neuve> <modèle> [index] : jusqu'à « empreinte avant » comprise
  copie "$1" "$2"
  decor "$1"
  q "$(url "$1")" -v reserve="$RESERVE" -f - <<'SQL'
alter table public.user_cards add column provenance text not null default 'paquet';
update public.user_cards u set provenance = 'échange' from public.auctions a where a.status = 'active' and a.user_card_id = u.id;
update public.achievements set title = 'Première victoire' where title = 'Succès 13';
update public.profiles p set wikibidous_balance = case when :'reserve' = 'blocage' then m.mises else 0 end
from (select current_bidder_id, sum(current_bid) as mises from public.auctions where status = 'active' group by 1 order by 1 limit 1) m
where p.id = m.current_bidder_id;
create function public.cree_profil() returns trigger language plpgsql security definer set search_path = public as $$ begin
  insert into profiles (id, username) values (new.id, new.raw_user_meta_data ->> 'username');
  return new;
end $$;
create trigger cree_profil after insert on auth.users for each row execute function public.cree_profil();
create trigger suivre after update on public.profiles for each row execute function public.suivre();
SQL
  for piege in bataille_ouverte points_decimaux; do q "$(url "$1")" -c "$(bloc $piege)"; done
  mkdir -p "$tmp/$1"
  batailles "$1" >"$tmp/$1/batailles.txt"
  origine "$1" >"$tmp/$1/origine.txt"
  [[ -z "${3:-}" ]] || bascule 0 "$1" index
  bascule 0 "$1" gel
  retire "$1"
  q "$(url "$1")" -c "update wm_migration.gel set debut = debut - interval '45 minutes'" -c "update public.auctions a
    set created_at = created_at + ecart, end_at = end_at + ecart from (select id, now() - interval '5 minutes' - end_at as ecart from public.auctions
      where status = 'active' and current_bidder_id is null order by id offset 1 limit 1) e where a.id = e.id"
  bascule 0 "$1" corrections
  bascule 0 "$1" empreinte avant
}
# <base> : schéma et données, sans l'ordre des lignes, ni les compteurs d'identité, ni ceux de rareté à zéro, que le recomptage de 1300 ôte.
etat() {
  $PG_DUMP -n public -n wm -n wm_index -n wm_migration "$(url "$1")" |
    sed -E '/^\\/d; /pg_catalog\.setval/d; /^[-0-9a-f]{36}\t[A-Z]+\t[tf]\t0\t0$/d' | sort
}
change() { depuis "$2" etat "$1" | cut -c1-200; }  # <base> <état d'avant>
surenchere() {  # <base> <rollback|commit> : ce que le meneur dépassé reçoit en plus ou en moins de sa mise, et les invariants
  q "$(url "$1")" -v fin="$2" -f - <<'SQL'
begin;
select a.id as enchere, a.current_bidder_id as meneur, p.wikibidous_balance + a.current_bid as du, wm.min_next_bid(a) as mise,
  (select id from public.profiles where id not in (a.seller_id, a.current_bidder_id) order by wikibidous_balance desc, id limit 1) as autre
from public.auctions a join public.profiles p on p.id = a.current_bidder_id where a.status = 'active' order by a.id limit 1 \gset
select wm.set_human_verified(:'autre') \g /dev/null
select wm.place_bid(:'autre', :'enchere', :mise) \g /dev/null
select wikibidous_balance - :du, wm.check_invariants() from public.profiles where id = :'meneur';
:fin;
SQL
}
repousse() {  # <base> : après « degel », les fins de fins.txt repoussées de la durée du gel, une seule fois
  egal "$1 : dégel, chaque fin au journal" "" depuis "$trace/fins.txt" q "$(url "$1")" -c "select auction_id, avant from wm_migration.fins order by 1"
  egal "$1 : dégel, fins repoussées de la durée du gel, l'enchère qui y finissait rouverte" "t|t|1" q "$(url "$1")" -c "select
    bool_and(a.end_at = f.apres and a.end_at > now()), bool_and(f.apres - f.avant = g.fin - g.debut and g.fin - g.debut > interval '45 minutes'),
    count(*) filter (where f.avant <= g.fin) from wm_migration.gel g, wm_migration.fins f join public.auctions a on a.id = f.auction_id"
  fins "$1" >"$trace/fins.txt"
  bascule 0 "$1" degel
  egal "$1 : second dégel sans effet" "" depuis "$trace/fins.txt" fins "$1"
}
recule() {  # <base neuve> <modèle> <suite> : retour avant le dégel ; la base d'avant le gel, aux fins d'enchères près
  reprise "$1" "$2"
  bascule 0 "$1" retour
  bascule 0 "$1" empreinte retour
  egal "$1 : aucun écart" "" cat "$trace/sortie"
  bascule 1 "$1" jobs
  egal "$1 : ses jobs attendent le dégel" "cutover : refus, gel ouvert après retour, attendu : clos ou clos après retour" cat "$trace/sortie"
  fins "$1" >"$trace/fins.txt"
  bascule 0 "$1" degel
  repousse "$1"
  egal "$1 : batailles et points d'origine" "" depuis "$tmp/$3/batailles.txt" batailles "$1"
  egal "$1 : schéma public d'origine" "" depuis "$tmp/$3/origine.txt" origine "$1"
  bascule 0 "$1" jobs
  egal "$1 : ses jobs comme avant" "$siens" etat_jobs "$1"
}
a_vendre="public.user_cards u where not wm.card_locked(u.user_id, u.card_id)
  and not exists (select from public.auctions a where a.seller_id = u.user_id and a.status = 'active')"
partie() {  # <base> : une surenchère, deux ventes, une bataille ouverte, un succès réclamé
  egal "$1 : surenchère après le dégel" "0|[]" surenchere "$1" commit
  q "$(url "$1")" -c "select wm.set_human_verified(id) from public.profiles" \
    -c "select wm.battle_create(requester_id, addressee_id) from (select * from public.friendships where status = 'accepted' order by id limit 1) f" \
    -c "select wm.achievements_claim(user_id, achievement_id) from (select * from public.user_achievements where claimed_at is null
      order by user_id, achievement_id limit 1) s" >/dev/null
  egal "$1 : une copie seule et une unité d'une pile de trois en vente" "1 3" q "$(url "$1")" -c "select string_agg(count::text, ' ' order by count)
    from (select distinct on (count) * from $a_vendre and count in (1, 3) order by count, id) v, wm.create_auction(user_id, id, 10, 60)"
}
fermee() {  # <base> : notre app refuse la vente et la mise
  local geste
  for geste in "wm.create_auction(user_id, id, 10, 60) from (select id, user_id from $a_vendre and count = 1 order by id limit 1) v" \
    "wm.place_bid(p.id, a.id, 100000) from public.auctions a, public.profiles p where a.status = 'active' and p.id <> a.seller_id limit 1"; do
    egal "$1 : ${geste%%(*} refusé" "Maintenance en cours, reviens dans quelques minutes." erreur "$(url "$1")" -c "select $geste"
  done
}
attends() {  # <n> <table, ou rien> : le SQL qui attend que n verrous soient demandés en vain (sur cette table)
  cat <<SQL
do \$\$ begin
  while (select count(*) from pg_locks where not granted and database = (select oid from pg_database where datname = current_database())
      and ('$2' = '' or relation = to_regclass('$2'))) < $1 loop
    perform pg_sleep(0.05);
  end loop;
end \$\$;
SQL
}
# <base> <n> <table, ou rien> <SQL> : en fond, joue ce SQL et ne le valide qu'une fois n verrous attendus. Pris dans un interblocage, ce n'est pas
# lui qui échoue.
retiens() {
  q "$(url "$1")" -f - >/dev/null <<SQL &
set statement_timeout = '30s';
set deadlock_timeout = '1min';
begin;
$4;
$(attends "$2" "$3")
commit;
SQL
  lances+=($!)
  until [[ "$(q "$(url "$1")" -c "select count(*) from pg_stat_activity
    where datname = current_database() and wait_event = 'PgSleep'")" == "${#lances[@]}" ]]; do
    kill -0 "$!"
  done
}
rejoint() { local lance; for lance in "${lances[@]}"; do wait "$lance"; done; }
copies() {  # <base> <les copies en vente ont quitté user_cards : true ou false> : copies de chaque joueur, par carte
  q "$(url "$1")" -c "select user_id, card_id, is_shiny, sum(n) from (select user_id, card_id, is_shiny, count as n from public.user_cards
    union all select seller_id, card_id, is_shiny, 1 from public.auctions where status = 'active' and $2) c group by 1, 2, 3 order by 1, 2, 3"
}
hors_forme() {  # <base> : enchères actives dont la copie n'est pas à la forme de l'original, copies marquées de trop, lignes au séquestre
  local copie="u.id is not null" marque="" marquees=0
  [[ $FORME == supprimee ]] || copie="u.id is null" marquees="(select count(*) from public.user_cards where $MARQUE) - count(*)" marque="
    and u.$MARQUE and u.count = 1 and u.user_id = a.seller_id and (u.card_id, u.is_shiny, u.snapshot_atk) = (a.card_id, a.is_shiny, a.snapshot_atk)"
  q "$(url "$1")" -c "select count(*) filter (where $copie), $marquees, (select count(*) from wm.auction_escrow)
    from public.auctions a left join public.user_cards u on u.id = a.user_card_id $marque where a.status = 'active'"
}
soldes() {  # <base> <mises en tête à ajouter : 0 ou 1>
  q "$(url "$1")" -c "select p.id, p.wikibidous_balance + $2 * coalesce(sum(a.current_bid), 0) from public.profiles p
    left join public.auctions a on a.current_bidder_id = p.id and a.status = 'active' group by p.id order by p.id"
}
chaine() {  # <base> : une base gardée d'un premier essai, jusqu'au rattrapage
  local etape
  for etape in index gel; do bascule 0 "$1" $etape; done
  retire "$1"
  for etape in controle corrections "empreinte avant" migrations rattrapage; do bascule 0 "$1" $etape; done
}
sans_mise="from public.auctions a join public.cards c on c.id = a.card_id left join public.user_cards u on u.id = a.user_card_id
  where a.status = 'active' and a.current_bidder_id is null order by a.id limit 1"
annulation() {  # <base> : la copie rendue par une enchère héritée sans mise, et les invariants
  q "$(url "$1")" -f - <<SQL
begin;
select a.id as enchere, a.seller_id as vendeur $sans_mise \\gset
select wm.cancel_auction(:'vendeur', :'enchere') ->> 'user_card_id' as copie \\gset
select user_id, count, starred, obtained_at, provenance, snapshot_title, wm.check_invariants() from public.user_cards where id = :'copie';
rollback;
SQL
}
regles='1:first_rarity:SR:1 2:first_rarity:UR:1 3:first_rarity:L:1 4:cards_total:50 5:cards_total:100 6:cards_total:250 7:showcase_full:4'
regles+=' 8:battles_won:5 9:battles_won:10 10:battles_won:25 11:battles_won:50 12:battles_won:100'
couple() {  # FORME et RESERVE du couple ; ses brouillons dans son dossier
  suite="suite_${FORME}_$RESERVE" trace="$tmp/suite_${FORME}_$RESERVE"
  # Un couple sur deux passe par « index » : même schéma au bout.
  avance=""
  [[ $RESERVE == blocage ]] || avance=index
  depart "$suite" "wm_${FORME}_$RESERVE" $avance
  base="$(url "$suite")"
  rendue="$(q "$base" -c "select a.seller_id, 1, false, coalesce(u.obtained_at, a.created_at), coalesce(u.provenance, 'paquet'), c.wikipedia_title,
    '[]' $sans_mise")"
  reprise "prete_${FORME}_$RESERVE" "$suite"
  bascule 0 "$suite" migrations
  reprise "migree_${FORME}_$RESERVE" "$suite"
  fermee "$suite"
  # Avant le rattrapage : une carte retirée, un vainqueur de bataille qui a déjà défaussé.
  q "$base" -c "insert into wm.card_removals (card_id) select id from public.cards order by id limit 1" \
    -c "insert into wm.user_stats (user_id, discard_wb) select winner_id, 5 from public.battles where status = 'completed' and winner_id is not null
      order by id limit 1"
  bascule 0 "$suite" rattrapage
  # Ce qui a le droit de bouger : sessions et connexions, ordre des lignes et des colonnes.
  q "$base" -c "delete from auth.sessions" -c "update auth.users set last_sign_in_at = now()" \
    -c "update public.cards set atk = atk where atk % 2 = 0" -c "alter table auth.identities rename to identities_avant" \
    -c "create table auth.identities as select id, email, updated_at, created_at, last_sign_in_at, provider, identity_data, user_id, provider_id
      from auth.identities_avant"
  bascule 0 "$suite" verdict
  egal "$suite : verdict" GO cat "$trace/sortie"
  egal "$suite : ses 51 succès, aucun des nôtres" "51|51" q "$base" -c "select count(*), count(s.id) from public.achievements a
    left join wm_migration.succes s using (id)"
  egal "$suite : nos règles sur ses 12 titres connus, et sur eux seuls" "$regles" q "$base" -c "select string_agg(
    concat_ws(':', a.sort_order, r.metric, r.rarity, r.threshold), ' ' order by a.sort_order)
    from wm.achievement_rules r join public.achievements a on a.id = r.achievement_id"
  egal "$suite : un succès réclamé chez lui ne l'est pas deux fois" "Ce succès a déjà été réclamé" erreur "$base" -c "select
    wm.achievements_claim(user_id, achievement_id) from public.user_achievements where claimed_at is not null limit 1"
  egal "$suite : surenchère, ancien meneur remboursé" "0|[]" surenchere "$suite" rollback
  egal "$suite : enchère sans mise annulée, copie rendue" "$rendue" annulation "$suite"
  egal "$suite : soldes après chaque ligne, victoires et durées" "0|0|0" q "$base" -c "select
    (select count(*) from (select balance_after - coalesce(discard_wb, 0) - sum(delta) over (partition by user_id order by id) as ecart
      from wm.wb_ledger left join wm.user_stats using (user_id)) l where ecart <> 0),
    (select count(*) from (select winner_id, count(*) from public.battles where status = 'completed' and winner_id is not null group by 1
      except select user_id, battles_won from wm.user_stats) v),
    (select count(*) from wm.auction_escrow e join public.auctions a on a.id = e.auction_id
      where e.duration_minutes <> floor(extract(epoch from a.end_at - a.created_at) / 60))"
  egal "$suite : tirage sans la carte retirée, catalogue gelé" "999|0|true true" q "$base" -c "select
    (select count(*) from wm.draw_pool), (select count(*) from wm.draw_pool join wm.card_removals using (card_id)),
    (select string_agg(value::text, ' ') from wm.config where key in ('catalog_frozen', 'catalog_stats_frozen'))"
  for etape in migrations rattrapage; do
    bascule 1 "$suite" $etape
    egal "$suite : $etape rejouée sur un site ouvert, refus" \
      "cutover : refus, rejeu sur un site ouvert : wm.config.maintenance d'abord à vrai, jusqu'à la fin de rattrapage" cat "$trace/sortie"
  done
  # Rejeu en maintenance, après deux décisions prises depuis : catalogue dégelé, une carte de moins au tirage.
  q "$base" -c "update wm.config set value = 'true' where key = 'maintenance'" \
    -c "update wm.config set value = 'false' where key = 'catalog_frozen'" \
    -c "select wm.pool_remove(card_id) from wm.draw_pool order by card_id limit 1" >/dev/null
  etat "$suite" >"$trace/etat.txt"
  bascule 0 "$suite" migrations
  bascule 0 "$suite" rattrapage
  egal "$suite : migrations et rattrapage rejoués, rien ne change" "" change "$suite" "$trace/etat.txt"
  bascule 0 "$suite" verdict
  recule "retour_${FORME}_$RESERVE" "$suite" "$suite"
  recule "retour_tot_${FORME}_$RESERVE" "migree_${FORME}_$RESERVE" "$suite"

  # GO : le dégel ne change que les fins ; une partie jouée ensuite sort intacte d'un rejeu.
  joue="joue_${FORME}_$RESERVE"
  base="$(url "$joue")"
  ferme="update wm.config set value = 'true' where key = 'maintenance'"
  ouvre="update wm.config set value = 'false' where key = 'maintenance'"
  reprise "$joue" "$suite"
  q "$base" -c "$ouvre"
  fins "$joue" >"$trace/fins.txt"
  bascule 0 "$joue" degel
  repousse "$joue"
  droits_changes() { depuis "$tmp/$suite/origine.txt" origine "$joue" | sed -n '/droit|/p'; }
  egal "$joue : droits d'avant le gel" "" droits_changes
  bascule 0 "$joue" jobs
  partie "$joue"
  q "$base" -c "$ferme"
  etat "$joue" >"$trace/etat.txt"
  mv "$tmp/$joue/avant.json" "$trace/ecartee.json"  # comme un OUT effacé à J+14
  bascule 0 "$joue" migrations
  bascule 0 "$joue" rattrapage
  mv "$trace/ecartee.json" "$tmp/$joue/avant.json"
  egal "$joue : rejeu sans avant.json, après une mise, deux ventes, une bataille ouverte et un succès réclamé, rien ne change" "" \
    change "$joue" "$trace/etat.txt"

  # Retour après le GO, pendant une vente et un règlement encore ouverts, et une page chargée entre-temps : il les attend, puis plus rien de nous
  # n'écrit.
  q "$base" -c "$ouvre" -c "insert into cron.job (jobname, schedule, command) values ('wm-settle', '10 seconds', 'select 1')" \
    -c "update public.auctions set end_at = now() - interval '1 minute' where id = (select a.id $sans_mise)"
  # Le joueur 3, dont la copie en vente était étiquetée, en vitrine et en avatar, a choisi autre chose depuis.
  q "$base" -c "delete from public.tags where id = md5('À échanger:3')::uuid" -c "insert into public.showcase (user_id, position, user_card_id)
      values (md5('joueur:3')::uuid, 0, md5('copie:2')::uuid)" \
    -c "update public.profiles set avatar_user_card_id = md5('copie:2')::uuid where id = md5('joueur:3')::uuid"
  copies "$joue" true >"$trace/copies.txt"
  en_tete=0 sorties=true
  [[ $RESERVE == debit ]] || en_tete=1
  [[ $FORME == supprimee ]] || sorties=false
  soldes "$joue" $en_tete >"$trace/soldes.txt"
  lances=()
  retiens "$joue" 2 wm.config "select wm.create_auction(user_id, id, 10, 60) from (select id, user_id from $a_vendre and count = 1 order by id limit 1) v"
  retiens "$joue" 1 public.auctions "select wm.settle_auction(id) from public.auctions where status = 'active' and end_at <= now()"
  retiens "$joue" 0 "" "$(attends 1 wm.config) select wm.nav_state(id) from public.profiles limit 1"
  bascule 0 "$joue" retour
  rejoint
  egal "$joue : retour, passé du premier coup malgré la page" "" cat "$trace/sortie"
  egal "$joue : retour, aucune copie perdue ni double" "" depuis "$trace/copies.txt" copies "$joue" $sorties
  egal "$joue : retour, vente en cours comprise, chaque enchère à sa forme" "0|0|0" hors_forme "$joue"
  egal "$joue : retour, vitrine et avatar choisis depuis gardés" "t|t" q "$base" -c "select user_card_id = md5('copie:2')::uuid,
    avatar_user_card_id = user_card_id from public.showcase join public.profiles on id = user_id where id = md5('joueur:3')::uuid"
  egal "$joue : retour, soldes à sa forme" "" depuis "$trace/soldes.txt" soldes "$joue" 0
  egal "$joue : retour, règlement en cours fini avant" 0 q "$base" -c "select count(*) from public.auctions where status = 'active' and end_at <= now()"
  etat "$joue" >"$trace/etat.txt"
  fermee "$joue"
  bascule 0 "$joue" retour
  egal "$joue : rien d'écrit, second retour sans effet" "" change "$joue" "$trace/etat.txt"
  egal "$joue : inscription à l'ancienne, profil créé par son trigger, mot de passe gardé à la confirmation" $'1\nsecret' q "$base" \
    -c "insert into auth.users (id, email, encrypted_password, confirmation_sent_at, raw_user_meta_data)
    values (gen_random_uuid(), 'ancien@test.local', 'secret', now(), '{\"username\": \"ancien\"}')" \
    -c "select count(*) from public.profiles where username = 'ancien'" \
    -c "update auth.users set email_confirmed_at = now() where email = 'ancien@test.local' returning encrypted_password"
  fins "$joue" >"$trace/fins.txt"
  bascule 0 "$joue" degel
  egal "$joue : dégel après le GO sans effet" "" depuis "$trace/fins.txt" fins "$joue"
  egal "$joue : schéma public d'origine" "" depuis "$tmp/$suite/origine.txt" origine "$joue"
  bascule 0 "$joue" jobs
  egal "$joue : ses jobs comme avant, aucun des nôtres" "$siens" etat_jobs "$joue"

  # Second essai, une fois que l'ancienne app a écrit (un solde, un succès de plus) : schéma wm neuf, sinon le grand livre est périmé.
  q "$base" -c "delete from auth.users where email = 'ancien@test.local'" -c "update public.profiles set wikibidous_balance = wikibidous_balance + 7
    where id = (select id from public.profiles order by id limit 1)" \
    -c "insert into public.achievements (id, title, description, wikibidous_reward, sort_order, category, threshold)
      values (gen_random_uuid(), 'Succès 52', 'Ajouté entre deux essais', 10, 52, 'Collection', 1)"
  second="second_${FORME}_$RESERVE"
  copie "$second" "$joue"
  chaine "$second"
  bascule 1 "$second" verdict
  constats() { sed -nE 's/.*"check": "(ledger_balance)".*/\1/p; /^NO-GO$/p' "$trace/sortie" | sort -u; }
  egal "$second : verdict sur un grand livre périmé" $'NO-GO\nledger_balance' constats
  copie "$second" "$joue"
  rm -r "$tmp/$second"
  q "$(url "$second")" -c "drop schema wm cascade"
  chaine "$second"
  bascule 0 "$second" verdict
  egal "$second : verdict, schéma wm neuf" GO cat "$trace/sortie"
}
# Les quatre couples en même temps, chacun ses bases et son journal ; un échec fait échouer le tout, une fois tous les journaux dits.
couples=()
for FORME in supprimee marquee; do
  for RESERVE in debit blocage; do
    journal="$tmp/suite_${FORME}_$RESERVE/journal.txt"
    mkdir "${journal%/*}"
    couple >"$journal" 2>&1 &
    couples+=("$! $journal")
  done
done
rate=0
for lance in "${couples[@]}"; do
  wait "${lance%% *}" || rate=1
  cat "${lance#* }"
done
[[ $rate == 0 ]] || exit 1
for FORME in supprimee marquee; do
  schema "suite_${FORME}_debit" >"$tmp/schema.txt"
  egal "$FORME : même schéma, « index » joué d'avance ou non" "" depuis "$tmp/schema.txt" schema "suite_${FORME}_blocage"
done

# Jobs après un GO : sans pg_cron préchargé, l'étape dit qu'il n'y en a pas ; avec lui (simulé), elle joue nos 9*.sql et compte leurs sept jobs.
# Un gel remis avant un retour n'y touche pas, et ne prend pas les siens, coupés, pour leur état d'origine, ni ses triggers, retirés.
# L'hébergeur rejoue son script à chaque « create extension », même sans effet ; il échoue si le rôle s'est donné un droit sur cron.job, comme le
# demande son guide d'installation. Simulé par un déclencheur, au même code d'erreur.
reprise wm_jobs suite_marquee_blocage
bascule 0 wm_jobs degel
bascule 0 wm_jobs jobs
egal "jobs : sans pg_cron, aucun, et c'est dit" "pg_cron n'est pas préchargé : aucun job posé, rien ne règle les enchères échues" cat "$trace/sortie"
q "$(url wm_jobs)" -f - <<'SQL'
create schema essai;
create function essai.current_setting(text) returns text language sql as $$ select 'pg_cron, pg_net' $$;
create view essai.pg_available_extensions as select 'pg_cron' as name;
insert into pg_extension (oid, extname, extowner, extnamespace, extrelocatable, extversion)
select 90000 + n, nom, 10, 'cron'::regnamespace, false, '0' from unnest(array['pg_cron', 'pg_net']) with ordinality e (nom, n);
grant all privileges on all tables in schema cron to current_user;
create function essai.hebergeur() returns event_trigger language plpgsql as $$ begin
  if current_query() ~ 'create extension if not exists pg_cron' and exists (select from pg_class, aclexplode(relacl) a
      where oid = 'cron.job'::regclass and a.grantor = a.grantee and a.privilege_type = 'SELECT') then
    raise exception using errcode = 'dependent_privilege_descriptors_still_exist', message = 'dependent privileges exist';
  end if;
end $$;
create event trigger hebergeur on ddl_command_start when tag in ('CREATE EXTENSION') execute function essai.hebergeur();
SQL
nos="wm-settle t, wm-wishlist-alerts t, wm-purge t, wm-cron-history t, wm-trade-expire t, wm-push-wake t, wm-battle-expire t"
for passe in 1 2; do
  PGOPTIONS="$PGOPTIONS -c search_path=essai,pg_catalog" bascule 0 wm_jobs jobs
  egal "jobs, passe $passe : nos sept posés, les siens restent coupés" "$coupes, $nos" etat_jobs wm_jobs
  egal "jobs, passe $passe : aucun avertissement" "" cat "$trace/sortie"
done
bascule 0 wm_jobs gel
egal "gel après un GO : nos jobs tournent toujours" "$coupes, $nos" etat_jobs wm_jobs
bascule 1 wm_jobs corrections
egal "corrections : refus après un rattrapage" "cutover : refus, rattrapage déjà fait : les batailles ouvertes sont celles de nos joueurs" \
  cat "$trace/sortie"
bascule 0 wm_jobs degel
q "$(url wm_jobs)" -c "update cron.job set active = false where jobname = 'wm-purge'"
PGOPTIONS="$PGOPTIONS -c search_path=essai,pg_catalog" bascule 1 wm_jobs jobs
egal "jobs : refus s'il en manque un" "cutover : refus, 6 jobs « wm-% » actifs sur 7" cat "$trace/sortie"
for etape in gel retour degel jobs; do bascule 0 wm_jobs $etape; done
egal "jobs : après un GO, un gel et un retour, les siens comme avant" "$siens" etat_jobs wm_jobs
egal "jobs : après un GO, un gel et un retour, ses triggers comme avant" "" depuis "$tmp/suite_marquee_blocage/origine.txt" origine wm_jobs
bascule 1 wm_jobs verdict
egal "verdict : refus après un retour" "cutover : refus, la dernière « migrations » n'est pas allée au bout" cat "$trace/sortie"

# Un de ses jobs en cours quand le gel le coupe : pg_cron le dit arrêté, sa session finit et valide. Le gel n'est complet qu'après elle.
copie wm_tache "$base"
lances=()
PGAPPNAME=pg_cron retiens wm_tache 1 "" "update public.profiles set bio = 'job' where username = 'joueur_1'"
session="$(q "$(url wm_tache)" -c "select pid from pg_stat_activity where datname = current_database() and application_name = 'pg_cron'")"
PATH="$tmp/bin:$PATH" bascule 1 wm_tache gel
egal "gel : refus tant qu'un de ses jobs, coupé, tourne encore" \
  "cutover : refus, gel inachevé après cinq minutes, le relancer, ou retour, degel, jobs :"$'\n'"job encore en cours : session $session" cat "$trace/sortie"
bascule 1 wm_tache corrections
egal "corrections : refus tant qu'un de ses jobs tourne" "cutover : refus, gel inachevé, attendu : ouvert" cat "$trace/sortie"
q "$(url wm_tache)" -1 -c "lock table public.profiles in exclusive mode"  # le job attendait ce verrou pour finir
rejoint
bascule 0 wm_tache gel
bascule 0 wm_tache corrections

# Fenêtre abandonnée avant migrations, sans retour : ses triggers retirés manqueraient à ses inscriptions.
reprise wm_altere prete_marquee_blocage
bascule 0 wm_altere degel
bascule 1 wm_altere jobs
egal "jobs : refus tant que ses triggers retirés manquent" \
  "cutover : refus, ses triggers retirés n'ont pas été remis (auth.users.cree_profil, public.profiles.suivre) : retour d'abord" cat "$trace/sortie"
for etape in retour jobs; do bascule 0 wm_altere $etape; done
egal "jobs : après ce retour, les siens comme avant" "$siens" etat_jobs wm_altere

# Gel relancé après un retour, sans dégel, et ses triggers retirés une seconde fois : un second retour les remet.
reprise wm_altere prete_marquee_blocage
for etape in retour gel; do bascule 0 wm_altere $etape; done
retire wm_altere
for etape in retour degel jobs; do bascule 0 wm_altere $etape; done
egal "retour, gel relancé, retour : schéma public d'origine, ses triggers compris" "" depuis "$tmp/suite_marquee_blocage/origine.txt" origine wm_altere

inachevee() {  # <base> <moment>
  local etape
  for etape in rattrapage verdict; do
    bascule 1 "$1" $etape
    egal "$etape refusé : $2" "cutover : refus, la dernière « migrations » n'est pas allée au bout" cat "$trace/sortie"
  done
}
# Le schéma wm supprimé trop tôt emporte le séquestre et le grand livre : aucune étape ne se dit faite, et l'issue du message mène au bout.
reprise wm_altere suite_marquee_blocage
q "$(url wm_altere)" -c "drop schema wm cascade"
for etape in migrations rattrapage verdict degel retour; do
  bascule 1 wm_altere $etape
  egal "$etape : refus sans le schéma wm d'un rattrapage" "cutover : refus, schéma wm supprimé avant le retour : copies en vente et mises à \
reprendre d'une sauvegarde, puis drop table wm_migration.choix et retour" cat "$trace/sortie"
done
egal "retour refusé : pas marqué fait" t q "$(url wm_altere)" -c "select retour is null from wm_migration.gel"
q "$(url wm_altere)" -c "drop table wm_migration.choix"
for etape in retour degel jobs; do bascule 0 wm_altere $etape; done
egal "retour sans le schéma wm : ses jobs comme avant" "$siens" etat_jobs wm_altere
egal "retour sans le schéma wm : schéma public d'origine" "" depuis "$tmp/suite_marquee_blocage/origine.txt" origine wm_altere
egal "retour sans le schéma wm : rien au relevé qui gênerait le rattrapage d'un nouvel essai" t \
  q "$(url wm_altere)" -c "select to_regclass('wm_migration.liens') is null"
# Avant tout rattrapage, rien n'est perdu : nos succès et nos index uniques partent quand même.
reprise wm_altere migree_marquee_blocage
q "$(url wm_altere)" -c "drop schema wm cascade"
inachevee wm_altere "schéma wm supprimé avant tout rattrapage"
recule retour_wm_supprime wm_altere suite_marquee_blocage

# Un dégel avant le premier rattrapage, ou après un retour : le navigateur écrit de nouveau, plus rien ne passe sans un gel, ni sans une référence
# prise sous ce gel : après un NO-GO, une nouvelle cacherait la perte.
perimee="cutover : refus, aucune référence prise sous ce gel : OUT neuf, puis empreinte avant (option B : sur la source, et nouveau dump)"
entamee="cutover : refus, migrations sans rattrapage : retour d'abord"
for cas in "migrations prete" "migrations joue" "rattrapage migree"; do
  etape="${cas% *}"
  reprise wm_altere "${cas#* }_marquee_blocage"
  bascule 0 wm_altere gel
  bascule 0 wm_altere degel
  etat wm_altere >"$trace/etat.txt"
  bascule 1 wm_altere "$etape"
  egal "$etape : refus, gel clos trop tôt (${cas#* })" "cutover : refus, gel clos avant le premier rattrapage" cat "$trace/sortie"
  egal "$etape : refus, gel clos trop tôt (${cas#* }), rien d'écrit" "" change wm_altere "$trace/etat.txt"
  bascule 0 wm_altere gel
  bascule 1 wm_altere "$etape"
  attendu="$perimee"
  [[ $etape == migrations ]] || attendu="$entamee"
  egal "$etape : refus, référence d'avant ce gel (${cas#* })" "$attendu" cat "$trace/sortie"
done
rm "$tmp/wm_altere/avant.json"
bascule 1 wm_altere empreinte avant
egal "empreinte avant : refus entre migrations et rattrapage" "$entamee" cat "$trace/sortie"
bascule 0 wm_altere degel
bascule 1 wm_altere jobs
egal "jobs : refus entre migrations et rattrapage" "$entamee" cat "$trace/sortie"

# Les choix du premier rattrapage tiennent jusqu'au retour.
reprise wm_altere suite_marquee_blocage
etat wm_altere >"$trace/etat.txt"
for autre in FORME=supprimee RESERVE=debit MARQUE=starred; do
  for etape in rattrapage retour; do
    (export "${autre?}"; bascule 1 wm_altere $etape)
    voulus="$(export "${autre?}"; echo "$FORME $RESERVE$([[ $FORME == supprimee ]] || echo " $MARQUE")")"
    egal "$etape : refus, $autre après un rattrapage en marquee blocage" \
      "cutover : refus, le premier rattrapage a été fait avec « marquee blocage en_vente », pas « $voulus »" cat "$trace/sortie"
  done
done
egal "autres choix refusés : rien d'écrit" "" change wm_altere "$trace/etat.txt"

# Retour pris dans un interblocage avec une lecture : rejoué, il passe.
lances=()
retiens wm_altere 0 "" "lock table public.profiles in access share mode; $(attends 1 public.profiles) select from public.auctions for share"
bascule 0 wm_altere retour
rejoint
egal "retour : un interblocage, puis il passe" "deadlock detected" sed -n 's/.*ERROR:  //p' "$trace/sortie"
egal "retour après un interblocage : chaque enchère à sa forme" "0|0|0" hors_forme wm_altere

# Après le GO, une copie d'une pile mise en vente : son enchère garde l'identifiant de la pile, le contrôle n'y trouve rien à redire.
copie wm_altere suite_marquee_blocage
q "$(url wm_altere)" -f - >/dev/null <<'SQL'
update wm.config set value = 'false' where key = 'maintenance';
select id as pile, user_id as vendeur from public.user_cards where count > 1 order by id limit 1 \gset
select wm.set_human_verified(:'vendeur');
select wm.create_auction(:'vendeur', :'pile', 10, 60);
SQL
bascule 0 wm_altere controle
egal "contrôle après le GO : une copie d'une pile en vente ne compte pas" "$(<"$sain")" sed '/^trigger_sans_chemin|/d' "$tmp/wm_altere/controle.txt"

# Interrompue après 1900, puis relancée : la deuxième fonction de 1910 échoue cinq fois, trois au premier passage, deux au second. Tant que la
# dernière « migrations » n'a pas fini, un rejeu compris, ni rattrapage ni verdict.
reprise wm_coupee prete_marquee_blocage
coupee="$(url wm_coupee)"
coupures wm_coupee "function wm.quiz_check_one(p_q jsonb"
trois_essais wm_coupee migrations 1910_wm_quiz_templates.sql
egal "migrations interrompues : 1900 en place, rien de 1910" "t|t" q "$coupee" -c "select to_regclass('wm.card_quizzes') is not null,
  to_regprocedure('wm.quiz_norm(text)') is null"
inachevee wm_coupee "migrations interrompues, première passe"
recule retour_coupee wm_coupee suite_marquee_blocage
bascule 0 wm_coupee migrations
etat migree_marquee_blocage >"$trace/etat.txt"
egal "migrations relancées : même base qu'en une fois" "" change wm_coupee "$trace/etat.txt"
q "$coupee" -c "alter sequence essai.coupures restart"
bascule 1 wm_coupee migrations
inachevee wm_coupee "migrations interrompues, rejeu"

# migrations refuse sans référence, ou si les données ont changé depuis J-1 ; rien n'est migré.
FORME=marquee RESERVE=blocage base=prete_marquee_blocage
for nom in bataille_ouverte solde_negatif; do
  defaut "$base" "$(bloc "$nom")"
  bascule 1 wm_altere migrations
  egal "migrations : refus pour $nom" "$nom" sed -nE "s/^($nom)\|(bloquant|a_corriger)\|.*/\1/p" "$trace/sortie"
done
rm "$tmp/wm_altere/avant.json"
bascule 1 wm_altere migrations
manque="avant.json manque : reprendre l'OUT de ce gel, ou empreinte avant s'il n'en a pas"
egal "migrations : refus sans empreinte" "cutover : refus, $tmp/wm_altere/$manque" cat "$trace/sortie"
egal "migrations refusées : wm absent" t q "$(url wm_altere)" -c "select to_regnamespace('wm') is null"
recule retour_sans_wm "$base" suite_marquee_blocage
reprise wm_tot "$base"
for fichier in "$root"/supabase/migrations/1[0-2]*.sql; do q "$(url wm_tot)" -1 -f "$fichier" >/dev/null; done
recule retour_sans_sequestre wm_tot suite_marquee_blocage
# Avant le premier rattrapage, rien n'a relevé la marque : une autre, donnée par erreur, n'efface aucune étoile.
MARQUE=starred recule retour_autre_marque migree_marquee_blocage suite_marquee_blocage
reprise wm_altere wm_marquee_blocage
bascule 1 wm_altere migrations
egal "migrations : refus sans gel" "cutover : refus, gel absent, attendu : ouvert ou clos" cat "$trace/sortie"
bascule 0 wm_altere gel
bascule 1 wm_altere migrations
egal "migrations : refus, référence prise sans gel" "$perimee" cat "$trace/sortie"
rm "$tmp/wm_altere/avant.json"
for etape in "empreinte avant" migrations; do bascule 0 wm_altere $etape; done

# rattrapage refuse, et n'écrit rien.
refuse() {  # <libellé> <forme de la base> <SQL, qui rend la fin du message>
  copie wm_altere "migree_$2_blocage"
  attendu="$(q "$(url wm_altere)" -c "$3")"
  etat wm_altere >"$trace/etat.txt"
  bascule 1 wm_altere rattrapage
  egal "rattrapage : refus, $1" "refus : $attendu" sed -n 's/.*ERROR:  //p' "$trace/sortie"
  egal "rattrapage : refus, $1, rien d'écrit" "" change wm_altere "$trace/etat.txt"
}
menees="from public.auctions where status = 'active' and current_bidder_id is not null order by id limit 1"
for nom in meneur_sans_mise mise_autre_montant compteur_a_zero mise_sans_meneur; do
  refuse "$nom" marquee "select 'enchères où le meneur et les mises se contredisent : ' || id $menees; $(bloc "$nom")"
done
refuse ventes_ambigues marquee "$(bloc ventes_ambigues)
  select 'copies en vente à démêler : ' || string_agg(user_card_id::text, ' ' order by user_card_id) from vendues where rang in (1, 2, 4, 6, 8)"
refuse cles_etrangeres marquee "$(bloc cles_etrangeres)
  select 'clés étrangères inconnues vers user_cards : auctions.copie_en_vente profiles.avatar'"
en_vente="from public.auctions where status = 'active' and user_card_id"
refuse "FORME=marquee sur une base supprimee" supprimee \
  "select 'enchères actives sans copie marquée : ' || string_agg(id::text, ' ' order by id) $en_vente is not null"
refuse "copie sans marque" marquee "with u as (update public.user_cards set $MARQUE = false
    where id = (select user_card_id $en_vente is not null order by id limit 1) returning id)
  select 'enchères actives sans copie marquée : ' || id $en_vente = (select id from u)"
refuse "ses succès non relevés" marquee "delete from wm_migration.succes; select 'wm_migration.succes est vide'"

# Deux rattrapages ensemble, retenus tous deux avant d'écrire, puis lâchés : chaque mise n'est débitée qu'une fois, même si tous ont de quoi payer.
copie wm_double migree_supprimee_blocage
double="$(url wm_double)"
q "$double" -c "update public.profiles set wikibidous_balance = wikibidous_balance + 10000 where true"
lances=()
retiens wm_double 2 "" "lock table public.profiles in exclusive mode"
for passe in 1 2; do
  FORME=supprimee bascule 0 wm_double rattrapage &
  lances+=($!)
done
rejoint
egal "deux rattrapages ensemble : invariants" "[]" q "$double" -c "select wm.check_invariants()"

# Le verdict sait refuser : chaque défaut à part, ses lignes et NO-GO.
refus_verdict() {  # <libellé> <modèle> <SQL>
  defaut "$2" "$3"
  bascule 1 wm_altere verdict
  egal "verdict : $1" "$attendu"$'\nNO-GO' sed 's/ : .* → .*//' "$trace/sortie"
}
FORME=supprimee RESERVE=debit
refus_verdict "une ligne du séquestre retirée" suite_supprimee_debit "delete from wm.auction_escrow
  where auction_id = (select auction_id from wm.auction_escrow limit 1)
  returning jsonb_build_object('check', 'escrow', 'auction_id', auction_id, 'problem', 'missing')"
refus_verdict "une attaque figée changée" suite_supprimee_debit "update public.user_cards set snapshot_atk = snapshot_atk + 1
  where id = (select id from public.user_cards limit 1) returning pg_temp.seau('public.user_cards', id)"
refus_verdict "une ouverture retirée, sans autre ligne au grand livre" suite_supprimee_debit "delete from wm.wb_ledger
  where user_id = (select user_id from wm.wb_ledger group by 1 having count(*) = 1 and sum(delta) > 0 limit 1)
  returning jsonb_build_object('check', 'opening', 'user_id', user_id, 'problem', 'missing')"
refus_verdict "un tirage vide" suite_supprimee_debit "delete from wm.draw_pool; select jsonb_build_object('check', 'draw_pool', 'problem', 'empty')"
refus_verdict "une copie au séquestre qui n'est pas celle de l'enchère" suite_supprimee_debit "update wm.auction_escrow e
  set user_card = e.user_card || jsonb_build_object(champ, case champ when 'is_shiny' then to_jsonb(not (e.user_card ->> champ)::boolean) else 'null' end)
  from (select auction_id, row_number() over () as rang from wm.auction_escrow) r
  join unnest(array['is_shiny', 'user_id', 'card_id', 'snapshot_rarity', 'snapshot_atk', 'snapshot_def']) with ordinality c (champ, rang) using (rang)
  where e.auction_id = r.auction_id returning jsonb_build_object('check', 'escrow', 'auction_id', e.auction_id, 'problem', 'different')"
FORME=marquee
refus_verdict "une étiquette d'une copie en vente oubliée" suite_marquee_debit "with l as (update wm_migration.liens set etiquettes = '{}'
    where etiquettes <> '{}' returning auction_id)
  select unnest(array['public.user_card_tags', pg_temp.seau('public.user_card_tags', user_card_id)]) from l join public.auctions on id = auction_id"
copie wm_croisee migree_marquee_debit
mkdir -p "$tmp/wm_croisee"
cp "$tmp/suite_marquee_debit/avant.json" "$tmp/wm_croisee/"
FORME=supprimee bascule 0 wm_croisee rattrapage
FORME=supprimee bascule 1 wm_croisee verdict
attendu="$(q "$(url wm_croisee)" -c "select jsonb_build_object('check', 'escrow', 'auction_id', id, 'problem', 'owned') $en_vente is not null" | sort)"
egal "verdict : FORME=supprimee sur une base marquee" "$attendu"$'\nNO-GO' cat "$trace/sortie"

# Ce que le verdict ne voit pas : RESERVE mal choisi rend GO, et la première surenchère rend une mise jamais débitée, ou n'en rend qu'une sur
# deux. Seul le relevé écrit du choix protège. Masse vraie : celle de l'empreinte faite avec le bon choix.
masse_vraie="$(masse debit | sed -n '1s/.* //p')"
mises="$(q "$(url wm_supprimee_debit)" -c "select sum(current_bid) from public.auctions where status = 'active'")"
FORME=supprimee
for base in debit blocage; do
  RESERVE=blocage ecart=-$mises effet="mises débitées deux fois"
  [[ $base == debit ]] || RESERVE=debit ecart=$mises effet="mises rendues sans avoir été débitées"
  copie wm_faux "wm_supprimee_$base"
  rm -rf "$tmp/wm_faux"
  for etape in gel "empreinte avant" migrations rattrapage verdict; do bascule 0 wm_faux $etape; done
  egal "RESERVE=$RESERVE sur une base en $base : GO à tort" GO cat "$trace/sortie"
  egal "RESERVE=$RESERVE sur une base en $base : surenchère sans violation" "0|[]" surenchere wm_faux commit
  egal "RESERVE=$RESERVE sur une base en $base : $effet" "$((masse_vraie + ecart))" q "$(url wm_faux)" -c "select sum(wikibidous_balance)
    + (select sum(current_bid) from public.auctions where status = 'active') from public.profiles"
done

FORME=marquee RESERVE=blocage base=wm_marquee_blocage
copie wm_rls "$base"
q "$(url wm_rls)" -c "grant select on all tables in schema public, auth to authenticated"
PGOPTIONS="$PGOPTIONS -c role=authenticated" bascule 1 wm_rls empreinte avant
egal "empreinte par un rôle soumis à la RLS : erreur, jamais des lignes en moins" "would be affected by row-level security policy" \
  sed -nE 's/.*(would be affected by row-level security policy).*/\1/p' "$trace/sortie"

# Refus et usage.
bloc solde_negatif >"$tmp/piege.sql"
q "$essai" -f "$tmp/piege.sql"
bascule 1 wm_essai controle
egal "refus : la ligne bloquante est dite" "solde_negatif|bloquant" sed -nE 's/^(solde_negatif\|bloquant)\|.*/\1/p' "$trace/sortie"
egal "durées : une ligne par étape faite, aucune pour un refus" $'controle\ngel\ncorrections\ncorrections\ncontrole' \
  sed -nE 's/\t[0-9]+\.[0-9]{3}$//p' "$tmp/wm_essai/durees.tsv"
bascule 1 wm_absente corrections  # psql sort en 2 quand la connexion échoue
egal "empreinte interrompue : aucune référence laissée" "" find "$tmp/wm_rls" -name avant.json
bascule 1 wm_absente empreinte apres
egal "empreinte sans référence" "cutover : refus, $tmp/wm_absente/$manque" cat "$trace/sortie"
usage() {  # <OUT> <étape…> : le message et la sortie d'un mauvais appel
  local code=0
  DATABASE_URL="$essai" OUT="$1" bash "$root/migration/cutover.sh" "${@:2}" 2>&1 || code=$?
  echo "sortie $code"
}
RESERVE='' egal "RESERVE sans défaut" $'cutover : RESERVE=debit|blocage, sans défaut\nsortie 2' usage "$tmp/usage" controle
FORME='' egal "FORME sans défaut" $'cutover : FORME=supprimee|marquee, sans défaut\nsortie 2' usage "$tmp/usage" empreinte avant
for etape in migrations rattrapage verdict retour; do
  RESERVE='' egal "$etape : RESERVE sans défaut" $'cutover : RESERVE=debit|blocage, sans défaut\nsortie 2' usage "$tmp/usage" $etape
done
for etape in rattrapage verdict retour; do
  FORME='' egal "$etape : FORME sans défaut" $'cutover : FORME=supprimee|marquee, sans défaut\nsortie 2' usage "$tmp/usage" $etape
done
for etape in rattrapage retour; do
  MARQUE='' egal "$etape en marquee : MARQUE sans défaut" $'cutover : variable MARQUE manquante\nsortie 2' usage "$tmp/usage" $etape
done
egal "empreinte sans nom" $'cutover : empreinte <nom>, en minuscules\nsortie 2' usage "$tmp/usage" empreinte
egal "empreinte hors de OUT" $'cutover : empreinte <nom>, en minuscules\nsortie 2' usage "$tmp/usage" empreinte ../avant
egal "étape inconnue" $'cutover : étape inconnue : gele\nsortie 2' usage "$tmp/usage" gele
egal "OUT obligatoire" $'cutover : variable OUT manquante\nsortie 2' usage '' corrections
egal "OUT hors du dépôt" $'cutover : OUT doit être hors du dépôt\nsortie 2' usage "$root/.cache/bascule" corrections
tableau
