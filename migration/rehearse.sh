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
erreur() { { ! q "$@" 2>&1 >/dev/null; } | sed -n 's/.*ERROR:  //p'; }  # le message d'une requête qui doit échouer
banc() { bash "$root/scripts/db-test.sh" "$1" | sed 's/^DATABASE_URL=//'; }  # monte wm_test, rend son URL
url() { sed "s#/wm_test#/$1#" <<<"$wm_test"; }
copie() { q "$(url postgres)" -c "drop database if exists $1 with (force)" -c "create database $1 template $2"; }  # <base neuve> <modèle>
schema() { q "$(url "$1")" -v schemas=public,wm,wm_index -f "$root/migration/schema-diff.sql"; }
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
schema wm_test >"$tmp/ordinaire.txt"
MIRROR_SQL="$tmp/miroir.sql" banc --setup-only >/dev/null
schema wm_test >"$tmp/dump.txt"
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
defaut() {  # <modèle> <SQL> : wm_altere = ce modèle et sa référence, plus ce SQL, dont la sortie triée devient $attendu
  copie wm_altere "$1"
  mkdir -p "$tmp/wm_altere"
  cp "$tmp/$1/avant.json" "$tmp/wm_altere/"
  attendu="$(q "$(url wm_altere)" -c "create function pg_temp.seau(text, anyelement) returns text language sql as
    \$\$ select \$1 || '/' || left(md5(\$2::text), 2) \$\$" -c "$2" | sort -u)"
}
altere() {  # <libellé> <SQL>
  defaut "$base" "$2"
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

# La chaîne, sur les quatre couples, puis rejouée. Départ : la base saine, plus une colonne inconnue de nous sur les copies, un meneur qui ne
# paierait pas deux fois ses mises, et un de ses succès au titre d'une de nos règles inférées.
depart() {  # <base neuve> <modèle> : jusqu'à « empreinte avant » comprise
  copie "$1" "$2"
  q "$(url "$1")" -v reserve="$RESERVE" -f - <<'SQL'
alter table public.user_cards add column provenance text not null default 'paquet';
update public.user_cards u set provenance = 'échange' from public.auctions a where a.status = 'active' and a.user_card_id = u.id;
update public.achievements set title = 'Première victoire' where title = 'Succès 13';
update public.profiles p set wikibidous_balance = case when :'reserve' = 'blocage' then m.mises else 0 end
from (select current_bidder_id, sum(current_bid) as mises from public.auctions where status = 'active' group by 1 order by 1 limit 1) m
where p.id = m.current_bidder_id;
SQL
  bascule 0 "$1" empreinte avant
}
# <base> : schéma et données, sans l'ordre des lignes, ni les compteurs d'identité, ni ceux de rareté à zéro, que le recomptage de 1300 ôte.
etat() {
  pg_dump -n public -n wm -n wm_index -n wm_migration "$(url "$1")" |
    sed -E '/^\\/d; /pg_catalog\.setval/d; /^[-0-9a-f]{36}\t[A-Z]+\t[tf]\t0\t0$/d' | sort
}
change() { etat "$1" | comm -3 "$2" - | cut -c1-200; }  # <base> <état d'avant>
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
for FORME in supprimee marquee; do
  for RESERVE in debit blocage; do
    suite="suite_${FORME}_$RESERVE"
    depart "$suite" "wm_${FORME}_$RESERVE"
    base="$(url "$suite")"
    rendue="$(q "$base" -c "select a.seller_id, 1, false, coalesce(u.obtained_at, a.created_at), coalesce(u.provenance, 'paquet'), c.wikipedia_title,
      '[]' $sans_mise")"
    bascule 0 "$suite" migrations
    copie "migree_${FORME}_$RESERVE" "$suite"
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
    egal "$suite : verdict" GO cat "$tmp/sortie"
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
        "cutover : refus, rejeu sur un site ouvert : wm.config.maintenance d'abord à vrai, jusqu'à la fin de rattrapage" cat "$tmp/sortie"
    done
    # Rejeu en maintenance, après deux décisions prises depuis : catalogue dégelé, une carte de moins au tirage.
    q "$base" -c "update wm.config set value = 'true' where key = 'maintenance'" \
      -c "update wm.config set value = 'false' where key = 'catalog_frozen'" \
      -c "select wm.pool_remove(card_id) from wm.draw_pool order by card_id limit 1" >/dev/null
    etat "$suite" >"$tmp/etat.txt"
    bascule 0 "$suite" migrations
    bascule 0 "$suite" rattrapage
    egal "$suite : migrations et rattrapage rejoués, rien ne change" "" change "$suite" "$tmp/etat.txt"
    bascule 0 "$suite" verdict
  done
done

# Après le GO, une copie d'une pile mise en vente : son enchère garde l'identifiant de la pile, le contrôle n'y trouve rien à redire.
copie wm_altere suite_marquee_blocage
q "$(url wm_altere)" -f - >/dev/null <<'SQL'
update wm.config set value = 'false' where key = 'maintenance';
select id as pile, user_id as vendeur from public.user_cards where count > 1 order by id limit 1 \gset
select wm.set_human_verified(:'vendeur');
select wm.create_auction(:'vendeur', :'pile', 10, 60);
SQL
bascule 0 wm_altere controle
egal "contrôle après le GO : une copie d'une pile en vente ne compte pas" "$(<"$sain")" cat "$tmp/wm_altere/controle.txt"

# Interrompue après 1900, puis relancée : la deuxième fonction de 1910 échoue cinq fois, trois au premier passage, deux au second. Tant que la
# dernière « migrations » n'a pas fini, un rejeu compris, ni rattrapage ni verdict.
inachevee() {  # <moment>
  local etape
  for etape in rattrapage verdict; do
    bascule 1 wm_coupee $etape
    egal "$etape refusé : migrations interrompues, $1" "cutover : refus, la dernière « migrations » n'est pas allée au bout" cat "$tmp/sortie"
  done
}
depart wm_coupee wm_marquee_blocage
coupee="$(url wm_coupee)"
q "$coupee" -f - <<'SQL'
create schema essai;
create sequence essai.coupures;
create function essai.coupe() returns event_trigger language plpgsql as $$ begin
  if current_query() like '%function wm.quiz_check_one(p_q jsonb%' and nextval('essai.coupures') <= 5 then
    raise exception 'coupure, lock_timeout %', current_setting('lock_timeout');
  end if;
end $$;
create event trigger coupe on ddl_command_start execute function essai.coupe();
SQL
bascule 1 wm_coupee migrations
egal "migrations interrompues : trois essais, cinq secondes d'attente au plus pour un verrou" \
  $'coupure, lock_timeout 5s\ncoupure, lock_timeout 5s\ncoupure, lock_timeout 5s\ncutover : refus, 1910_wm_quiz_templates.sql en échec après trois essais' \
  sed -n 's/.*ERROR:  //p; /^cutover/p' "$tmp/sortie"
egal "migrations interrompues : 1900 en place, rien de 1910" "t|t" q "$coupee" -c "select to_regclass('wm.card_quizzes') is not null,
  to_regprocedure('wm.quiz_norm(text)') is null"
inachevee "première passe"
bascule 0 wm_coupee migrations
etat migree_marquee_blocage >"$tmp/etat.txt"
egal "migrations relancées : même base qu'en une fois" "" change wm_coupee "$tmp/etat.txt"
q "$coupee" -c "alter sequence essai.coupures restart"
bascule 1 wm_coupee migrations
inachevee rejeu

# migrations refuse sans référence, ou si les données ont changé depuis J-1 ; rien n'est migré.
FORME=marquee RESERVE=blocage base=wm_marquee_blocage
for nom in bataille_ouverte solde_negatif; do
  defaut "$base" "$(bloc "$nom")"
  bascule 1 wm_altere migrations
  egal "migrations : refus pour $nom" "$nom" sed -nE "s/^($nom)\|(bloquant|a_corriger)\|.*/\1/p" "$tmp/sortie"
done
rm "$tmp/wm_altere/avant.json"
bascule 1 wm_altere migrations
egal "migrations : refus sans empreinte" "cutover : refus, $tmp/wm_altere/avant.json manque : pas de référence" cat "$tmp/sortie"
egal "migrations refusées : wm absent" t q "$(url wm_altere)" -c "select to_regnamespace('wm') is null"

# rattrapage refuse, et n'écrit rien.
refuse() {  # <libellé> <forme de la base> <SQL, qui rend la fin du message>
  copie wm_altere "migree_$2_blocage"
  attendu="$(q "$(url wm_altere)" -c "$3")"
  etat wm_altere >"$tmp/etat.txt"
  bascule 1 wm_altere rattrapage
  egal "rattrapage : refus, $1" "rattrapage refusé : $attendu" sed -n 's/.*ERROR:  //p' "$tmp/sortie"
  egal "rattrapage : refus, $1, rien d'écrit" "" change wm_altere "$tmp/etat.txt"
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
q "$double" -f - <<'SQL' &
set statement_timeout = '30s';
begin;
lock table public.profiles in exclusive mode;
do $$ begin
  while (select count(*) from pg_locks where not granted and database = (select oid from pg_database where datname = current_database())) < 2 loop
    perform pg_sleep(0.05);
  end loop;
end $$;
commit;
SQL
lances=($!)
until [[ "$(q "$double" -c "select count(*) from pg_stat_activity where datname = current_database() and wait_event = 'PgSleep'")" == 1 ]]; do
  kill -0 "${lances[0]}"
done
for passe in 1 2; do
  FORME=supprimee bascule 0 wm_double rattrapage &
  lances+=($!)
done
for lance in "${lances[@]}"; do wait "$lance"; done
egal "deux rattrapages ensemble : invariants" "[]" q "$double" -c "select wm.check_invariants()"

# Le verdict sait refuser : chaque défaut à part, ses lignes et NO-GO.
refus_verdict() {  # <libellé> <modèle> <SQL>
  defaut "$2" "$3"
  bascule 1 wm_altere verdict
  egal "verdict : $1" "$attendu"$'\nNO-GO' sed 's/ : .* → .*//' "$tmp/sortie"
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
egal "verdict : FORME=supprimee sur une base marquee" "$attendu"$'\nNO-GO' cat "$tmp/sortie"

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
  for etape in "empreinte avant" migrations rattrapage verdict; do bascule 0 wm_faux $etape; done
  egal "RESERVE=$RESERVE sur une base en $base : GO à tort" GO cat "$tmp/sortie"
  egal "RESERVE=$RESERVE sur une base en $base : surenchère sans violation" "0|[]" surenchere wm_faux commit
  egal "RESERVE=$RESERVE sur une base en $base : $effet" "$((masse_vraie + ecart))" q "$(url wm_faux)" -c "select sum(wikibidous_balance)
    + (select sum(current_bid) from public.auctions where status = 'active') from public.profiles"
done

FORME=marquee RESERVE=blocage base=wm_marquee_blocage
copie wm_altere suite_marquee_blocage
q "$(url wm_altere)" -c "grant usage on schema auth, wm, wm_migration to authenticated" \
  -c "grant select on all tables in schema public, auth, wm, wm_migration to authenticated"
PGOPTIONS="$PGOPTIONS -c role=authenticated" bascule 1 wm_altere empreinte rls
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
for etape in migrations rattrapage verdict; do
  RESERVE='' egal "$etape : RESERVE sans défaut" $'cutover : RESERVE=debit|blocage, sans défaut\nsortie 2' usage "$tmp/usage" $etape
done
for etape in rattrapage verdict; do
  FORME='' egal "$etape : FORME sans défaut" $'cutover : FORME=supprimee|marquee, sans défaut\nsortie 2' usage "$tmp/usage" $etape
done
MARQUE='' egal "rattrapage en marquee : MARQUE sans défaut" $'cutover : variable MARQUE manquante\nsortie 2' usage "$tmp/usage" rattrapage
egal "empreinte sans nom" $'cutover : empreinte <nom>, en minuscules\nsortie 2' usage "$tmp/usage" empreinte
egal "empreinte hors de OUT" $'cutover : empreinte <nom>, en minuscules\nsortie 2' usage "$tmp/usage" empreinte ../avant
egal "étape inconnue" $'cutover : étape inconnue : gele\nsortie 2' usage "$tmp/usage" gele
egal "OUT obligatoire" $'cutover : variable OUT manquante\nsortie 2' usage '' corrections
egal "OUT hors du dépôt" $'cutover : OUT doit être hors du dépôt\nsortie 2' usage "$root/.cache/bascule" corrections
