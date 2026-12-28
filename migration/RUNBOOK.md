# RUNBOOK de bascule

Passer le site de l'original sur notre app, avec les commandes que `migration/rehearse.sh` répète. **Aucune donnée réelle n'a encore servi** : ni le DUMP-S, ni un projet hébergé. La répétition tourne en superutilisateur et sans pg_cron. Ses commandes de base de données ont été jouées à la main, en A et en B, sur deux des quatre couples `FORME` et `RESERVE`, avec un propriétaire ordinaire, le vrai pg_cron et supautils (`docs/verifications.md`, « M7 — Task 9 »). Une ligne « à essayer » se joue sur une copie avant de fixer la date.

Deux choses arrêtent encore une vraie bascule, exprès :
- **Paiements.** `lib/stripe.ts` refuse toute clé hors mode test et `wm.stripe_apply` ignore un événement réel : aucun abonnement réel ne serait repris. Prérequis : `docs/superpowers/HANDOFF.md`, « Exploitation de Stripe ».
- **Marque.** `lib/brand.ts` arrête la construction si la marque d'origine est posée sans la porte de démo. Lever cette garde demande l'accord écrit de l'exploitant.

## Avant toute commande

```bash
export DATABASE_URL=…   # la base à basculer ; en B, la sienne jusqu'à la restauration
export SOURCE="$DATABASE_URL"   # en B, reste la sienne quand DATABASE_URL passe à la base neuve
export OUT=…            # un dossier neuf, hors du dépôt : il reçoit de vraies données
export RESERVE=…        # debit ou blocage
export FORME=…          # supprimee ou marquee
export MARQUE=…         # en marquee seulement : la colonne booléenne de user_cards
```

- **Qui** : l'**exploitant** tient l'ancienne app et ses réglages ; l'**opérateur** lance les commandes ; le **décideur** dit GO ou NO-GO. Les noms s'écrivent dans `$OUT`, jamais ici.
- **Connexion** : directe, ou par le pooler en mode session (port 5432). Jamais le mode transaction (6543) : le délai levé et la lecture seule n'y tiennent pas.
- **Une étape est faite quand elle sort en 0.** 1 est un refus ou une erreur, 2 une faute d'usage. Ne jamais passer à la suivante sinon : le message dit pourquoi, et l'étape se relance. Seule exception : `controle` à J-1, quand `trigger_etranger` est sa seule ligne bloquante et que ce trigger crée ses profils. Un gel refusé ou coupé (Ctrl-C) est inachevé : seuls `gel` relancé, `degel` et `retour` passent alors.
- **`$OUT` se garde** au moins jusqu'à J+1 : `empreinte avant` ne se prend qu'une fois par gel, même avec un autre dossier, et `migrations` comme `verdict` la redemandent jusqu'au GO. Une empreinte prise avant le gel en cours est refusée : un nouvel essai prend un dossier neuf. Dossier perdu avant le GO : `retour`, `degel`, `jobs`, puis nouvel essai ; `degel` puis `gel` seuls perdraient ce que `corrections` a noté pour le retour. Tous s'effacent à J+14 : ils contiennent de vraies données, en B jusqu'aux empreintes des mots de passe.
- **Option A** (préférée) : tout se joue sur sa base. **Option B** : sur une base neuve, restaurée de la sienne.
- **Durées** : deux passages sur des données simulées, un cinquième du volume visé, hors hébergement (`docs/verifications.md`, « M7 — Task 9 »). Elles ne valent pas pour la vraie fenêtre ; la répétition sur sa copie en donnera d'autres, dans `$OUT/durees.tsv`. « — » : non relevée.

## Déroulé

### 1. À réception du DUMP-S

| Étape | Qui | Durée | Si ça échoue |
|---|---|---|---|
| Fournir le schéma complet, `auth` et `storage` compris (`pg_dump --schema-only`, client 17), et à part le contenu de `cron.job`, que ce dump ne porte pas | exploitant | — | `pg_dump` refuse un serveur plus récent que lui |
| Sur un serveur PostgreSQL 17 vide : `DATABASE_URL=<serveur> bash scripts/db-test.sh --mirror-only` monte le miroir ; créer les rôles que le dump nomme et qui manquent (dont `supabase_admin`) ; charger le dump dans une autre base, vide | opérateur | — | Un dump 17 ne se charge pas sur un serveur 16. Une extension absente se note ; toute autre erreur s'explique d'abord |
| `DATABASE_URL=<base du dump> MIRROR_URL=<miroir> bash migration/cutover.sh inventaire`, puis corriger le miroir jusqu'à n'avoir que des écarts expliqués | opérateur | 0,1 s | Voir « Lire l'inventaire » |
| `pg_dump --schema-only -n public` de cette base dans un fichier, plus ses triggers d'`auth.users` gardés ; puis `npm run build:test`, `env -u DATABASE_URL PGBIN=<binaires 17> MIRROR_SQL=<fichier> npm run test:db` et `env -u DATABASE_URL PGBIN=<binaires 17> MIRROR_SQL=<fichier> npm run test:contract` | opérateur | — | Nos fonctions ne marchent pas sur ses tables : corriger par une migration, avant tout le reste. Sans `env -u`, ces suites supprimeraient puis recréeraient une base `wm_test` sur le serveur de `$DATABASE_URL` |
| Trancher `RESERVE`, `FORME` et `MARQUE` sur preuve, puis les trois lignes « À décider » | décideur | — | Sans preuve écrite, la date n'est pas fixée |
| Répéter les deux chaînes sur son schéma, données simulées : `env -u DATABASE_URL PGBIN=<binaires 17> PATH="<binaires 17>:$PATH" MIRROR_SQL=<fichier> bash migration/rehearse.sh --joueurs 200 --cartes 1000 --copies 4000` | opérateur | 15 s sur le dump du miroir, en 16 | Sans `env -u`, la répétition viserait la base de `$DATABASE_URL` |
| Répéter ce RUNBOOK en entier, A et B, sur une copie de ses données | tous | — | Une colonne inconnue remplie d'office, ou une copie restée dans `user_cards` en `supprimee`, ne se voit qu'ici |

### 2. J-7

| Étape | Qui | Durée | Si ça échoue |
|---|---|---|---|
| Annoncer la date, la coupure (moins de 15 min visées), les inscriptions fermées pendant ce temps et, en B, une reconnexion possible avec le même mot de passe : aucune bannière ne le dira | exploitant | — | — |
| Poser les variables de `.env.example`, `STRIPE_API_URL` absente, puis construire l'app de production. Les `NEXT_PUBLIC_*` et les `LEGAL_*` sont figées à la construction | opérateur | — | Toute correction demande une nouvelle construction |
| Reprendre de l'exploitant ses clés VAPID et Turnstile | exploitant | — | Une clé VAPID neuve fait tomber tous les abonnements aux notifications |
| Clé de signature des jetons, avant T0 : « Migrate JWT secret », puis « Rotate keys », **sans révoquer** le secret hérité. Personne n'est déconnecté | exploitant | — | Si l'ancienne app vérifie elle-même ses jetons avec ce secret, elle refuserait les nouveaux : ne pas tourner la clé avant le GO |
| Relever l'échéance des anciennes clés publiques dans son tableau de bord, et annoncer la nouvelle aux outils tiers | exploitant | — | Ils s'arrêteront à cette échéance, bascule ou non |
| Stripe : point d'entrée du webhook créé, désactivé ; option « Limit customers to one subscription » essayée en mode test (elle demande le lien de connexion du portail) | exploitant | — | Sans elle, deux onglets peuvent créer deux abonnements |
| Pare-feu Vercel : une règle de débit par adresse IP sur `/api/human-check` et `/api/username-available` (Hobby : une seule règle, donc les deux chemins dans la même) | opérateur | — | — |
| Domaine ajouté au projet Vercel, sans y pointer | opérateur | — | — |
| Créer dans l'ancienne app deux comptes de fumée : gratuits, amis, un paquet au moins pour A et un wikibidou pour B à chaque passage | opérateur | — | La fumée s'arrête à « mise » ou à « échange créé » |

### 3. J-1

| Étape | Qui | Durée | Si ça échoue |
|---|---|---|---|
| `bash migration/cutover.sh controle`, puis garder une copie de `$OUT/controle.txt` : `migrations` le réécrit, et le gel en fait sortir `fonction_ouverte` | opérateur | 0,2 s | Voir « Lignes du contrôle » |
| `bash migration/cutover.sh index` : sans bloquer le site ; pose aussi `pg_trgm`, `unaccent` et `wm_index` | opérateur | 9 s | Relancer : un index resté invalide est refait |
| Relire `clients.csv` (`client,uid`), abonnements terminés compris, puis `node migration/stripe-backfill.ts clients.csv --blanc`, avec les variables que nomme l'en-tête du script ; garder la sortie dans `$OUT`. En B, ces variables désignent ici la source, au GO la base neuve | opérateur | 15 s pour 250 abonnements au banc | Corriger le fichier **avant** la reprise : une ligne corrigée ensuite ne déplace plus l'abonnement |
| Dernière répétition sur la copie la plus récente | opérateur | — | Reporter |
| Lire à voix haute « NO-GO » et « Retour après le GO » ; nommer le décideur | tous | — | — |

### 4. T0, lundi 00:05 UTC

| Étape | Qui | Durée | Si ça échoue |
|---|---|---|---|
| Ancienne app en maintenance, webhook de paiement compris ; inscriptions fermées. Son régleur d'enchères tourne encore | exploitant | — | Reporter |
| `bash migration/cutover.sh gel` | opérateur | 0,1 s, plus l'attente de ses jobs en cours et des enchères échues (5 min au plus) | Gel inachevé, droits du navigateur retirés : traiter ce que le message nomme et relancer, ou abandonner par le NO-GO entier : `degel` seul laisserait ses jobs coupés. « freeze.sql en échec après trois essais » : une transaction longue tient un verrou, souvent sur `auth.users` ; attendre et relancer. Si aucun gel n'a encore abouti, rien n'est fermé |
| Si son régleur n'est pas un job pg_cron, l'arrêter maintenant, pas avant : `gel` compte sur lui pour vider les enchères échues | exploitant | — | — |
| Retirer le trigger qui crée ses profils, si `controle` l'a nommé : `drop trigger <nom> on auth.users`, et lui seul : sans sa fonction, `retour` ne pourrait pas le remettre. Après `gel`, jamais avant : retiré plus tôt, il casserait les inscriptions du site en service. `gel` en garde la définition, `retour` le remet | opérateur | — | `migrations` refuse tant qu'il est là |
| `bash migration/cutover.sh corrections`, avant tout rattrapage : elle refuse ensuite | opérateur | 0,1 s | Un nombre illisible annule tout : le corriger à la main |
| `bash migration/cutover.sh empreinte avant` | opérateur | 15 à 21 s | — |
| `pg_dump -Fc -n public -f "$OUT/avant.dump" "$DATABASE_URL"` (client 17) : la sauvegarde que demande « Schéma `wm` supprimé avant `retour` ». Inutile en B, `$OUT/data.sql` en tient lieu | opérateur | — | Ne pas continuer sans elle |

Pendant le gel, la base refuse toute inscription, suppression de compte et confirmation d'adresse ; un lien refusé remarche après `degel`. Se connecter passe. Demander un nouveau mot de passe aussi, mais pas le choisir : le lien est alors usé, en redemander un après `degel`.

`wm.config.maintenance` ne sert pas à fermer le site ici : le schéma `wm` n'existe pas encore. `migrations` la pose, le premier `rattrapage` la lève, `retour` la repose.

### 5. Fenêtre

En B, jouer d'abord « Option B », puis revenir ici : `$DATABASE_URL` est alors la base neuve.

| Étape | Qui | Durée | Si ça échoue |
|---|---|---|---|
| `bash migration/cutover.sh migrations` | opérateur | 4 à 5 s | Relancer : chaque fichier est une transaction, et un verrou tenu a déjà été attendu trois fois. Elle recommence par le contrôle |
| `bash migration/cutover.sh rattrapage` | opérateur | 13 à 16 s | Rien n'est écrit ; le message nomme les lignes. Une pile en vente ou une copie sans marque ne se voit qu'ici, en `marquee` |
| Réglages que les migrations laissent vides : voir « Réglages après les migrations » | opérateur | — | La fumée s'arrête à « santé » si `wm` n'est pas exposé |
| `bash migration/cutover.sh empreinte apres` | opérateur | 15 à 17 s | Écart : voir « Lire un écart » |
| `bash migration/cutover.sh verdict` | opérateur | 16 à 18 s | `NO-GO` |

De `gel` à `degel`, commandes seules : 66 et 72 s en A, 115 et 120 s en B. Avant `degel`, personne ne va sur notre app hors de la fumée, et nul n'ouvre la fiche d'une enchère échue : elle serait réglée d'office, et le verdict dirait NO-GO.

### 6. GO

| Étape | Qui | Durée | Si ça échoue |
|---|---|---|---|
| `APP_URL=<url du déploiement> SMOKE_A=<adresse> SMOKE_B=<adresse> node migration/smoke.ts`, avec les variables que nomme l'en-tête du script, joueurs encore dehors | opérateur | — | NO-GO |
| `psql "$DATABASE_URL" -XAtq -f migration/verdict.sql` : aucune ligne. Pas l'étape `verdict` : la fumée a changé l'empreinte | opérateur | — | NO-GO |
| **Dire GO** | décideur | — | — |
| `bash migration/cutover.sh degel` | opérateur | 0,4 à 0,6 s | Un objet sauvegardé a disparu : le recréer, ou retirer sa ligne de `wm_migration.droits`, puis relancer. Un verrou tenu, comme au `gel` : rien n'est rouvert, relancer |
| Retirer `execute` sur ses fonctions que `fonction_ouverte` a nommées et que son navigateur appelait : `degel` vient de le rendre | opérateur | — | Ne pas pointer le domaine avant |
| `bash migration/cutover.sh jobs` | opérateur | 0,2 à 0,3 s, sans pg_cron | Refus s'il manque un de nos jobs : relancer |
| Ouvrir `/pulls` avec un compte de fumée : le stock s'affiche, donc `sync_profile_packs` a retrouvé son droit | opérateur | — | Retour après le GO |
| `node migration/stripe-backfill.ts clients.csv`, sortie gardée dans `$OUT`. **Avant le domaine** : un abonné pas encore repris se verrait proposer un second abonnement, et ne pourrait pas résilier le premier | opérateur | comme à J-1 | Sortie 1, abonnement nommé : dans une transaction, corriger `user_id` de `wm.subscriptions` et de `wm.stripe_customers`, puis `is_pro` des deux joueurs, et relancer. Un des « Clients sans joueur » a un abonnement en cours : compléter `clients.csv` et relancer avant de continuer |
| Pointer le domaine ; activer notre webhook, couper l'ancien | exploitant | — | Retour après le GO |
| Rouvrir les inscriptions | exploitant | — | — |
| Une minute après `jobs`, `wm-settle`, `wm-wishlist-alerts` et `wm-push-wake` ont un run dans `cron.job_run_details` ; les autres dans l'heure | opérateur | — | `select cron.alter_job(jobid, active := true) from cron.job where jobname = '<job>'` |

### 7. NO-GO

En B, d'abord `export DATABASE_URL="$SOURCE"` : tout se joue sur la **source**, seule à porter ses jobs ; la base neuve est abandonnée.

| Étape | Qui | Durée | Si ça échoue |
|---|---|---|---|
| `bash migration/cutover.sh retour` : séquestre rendu, son trigger de profils remis, notre app en maintenance | opérateur | — | Après trois essais, notre app est déjà en maintenance : attendre la fin de l'action en cours, relancer |
| `bash migration/cutover.sh empreinte retour`, si `avant.json` existe : 0 écart. Après la fumée, seulement les lignes de ses deux comptes et la masse, que sa défausse augmente | opérateur | — | Ne pas rouvrir avant d'avoir expliqué chaque ligne |
| `bash migration/cutover.sh degel` | opérateur | — | Refusé avant `retour` après un rattrapage sans `GO`, mais pas avant tout rattrapage, ni sur la source en B : tenir l'ordre, un gel clos ne rend plus les batailles annulées par `corrections`. Sinon, comme au GO |
| `bash migration/cutover.sh jobs` : les siens, tels qu'avant le gel | opérateur | — | — |
| Rouvrir l'ancienne app et les inscriptions ; rallumer son régleur s'il n'est pas dans pg_cron | exploitant | — | — |

**Schéma `wm` supprimé avant `retour`**, par erreur, après un rattrapage : les étapes refusent, car les copies en vente et les mises n'étaient plus que là. Les remettre depuis `$OUT/avant.dump`, en `marquee` avec leurs étiquettes, vitrine et avatar, puis `drop table wm_migration.choix`, `retour`, `degel`, `jobs`.

**Nouvel essai** : après `jobs`, jamais avant, supprimer le schéma `wm` et le retirer des schémas exposés **dans la même transaction** (`drop schema if exists wm cascade` puis `alter role authenticator set pgrst.db_schemas = …`, puis `notify pgrst, 'reload config'`) : un schéma exposé qui n'existe plus met l'API en erreur. Dossier `$OUT` neuf, puis `gel`.

### 8. Retour après le GO, deux heures au plus

Au-delà, on corrige vers l'avant. L'ancienne app reste en maintenance jusqu'à la dernière ligne.

**En B**, trois gestes d'abord, sur la base neuve, que `retour` ne ferme pas :

1. y poser `wm.config.maintenance` (« Rejouer les migrations ») ;
2. y retirer nos jobs, que la maintenance n'arrête pas tous : `select cron.unschedule(jobname) from cron.job where jobname like 'wm-%'` ;
3. exporter son grand livre (`wm.wb_ledger`) dans `$OUT` : la source n'a pas nos écritures, elles se rejouent à la main.

Puis `export DATABASE_URL="$SOURCE"` : tout le tableau se joue sur la source, où le gel est encore ouvert. `degel` y agit, et la commande sous le tableau n'y change rien.

| Étape | Qui | Durée | Si ça échoue |
|---|---|---|---|
| Couper notre webhook : `retour` ne l'arrête pas ; notre app répond 503 et Stripe réessaie | exploitant | — | — |
| `retour`, `degel` (sans effet, le gel est clos), `jobs` : les commandes du NO-GO, sans l'empreinte | opérateur | — | Comme au NO-GO |
| Rendre leur Pro aux joueurs que la reprise a nommés sous « dont Pro perdu » (sortie gardée dans `$OUT`) : `retour` ne remet pas `is_pro`. Sans objet en B | opérateur | — | — |
| Rendre `execute` sur les fonctions retirées au GO : commande ci-dessous | opérateur | — | Ne pas rouvrir avant : l'ancienne app appellerait des fonctions refusées |
| Rallumer son régleur s'il n'est pas dans pg_cron | exploitant | — | Ses enchères échues ne se régleraient plus, sans aucune erreur |
| Rendre le domaine et l'ancien webhook, puis rouvrir l'ancienne app, et les inscriptions si le GO ne l'avait pas encore fait | exploitant | — | — |

La sauvegarde du gel garde qui appelait ces fonctions ; un droit déjà rendu ne change pas :

```bash
psql "$DATABASE_URL" -XAtq -v ON_ERROR_STOP=1 -f - <<'SQL'
select format('grant execute on routine %s to %s', objet, beneficiaire) from wm_migration.droits
where nature = 'routine' and beneficiaire <> 'service_role' \gexec
SQL
```

### 9. Après

| Étape | Qui | Durée | Si ça échoue |
|---|---|---|---|
| Notre webhook activé, relancer une fois la reprise des abonnements : un changement survenu entre-temps n'aurait été vu de personne | opérateur | comme à J-1 | Comme au GO |
| Rejouer les événements Stripe créés depuis T0 que l'ancienne app n'a **pas reçus** (`delivery_success=false`) : `stripe events resend <événement> --webhook-endpoint=<le nôtre>`, 30 jours au plus. Voir « Ce qu'un rejeu fait » | opérateur | — | — |
| Toutes les heures pendant 48 h : `psql "$DATABASE_URL" -XAtqc 'select wm.check_invariants()'` rend `[]` | opérateur | — | Mettre en maintenance et chercher la cause |
| Rattraper les comptes sans profil que le contrôle a nommés (ci-dessous) | opérateur | — | — |
| J+14 : arrêter l'ancienne pile ; `drop index concurrently` de `user_cards_user_id_idx` et `user_cards_card_id_idx`, que les nôtres remplacent | opérateur | — | — |

**Ce qu'un rejeu fait.** `wm.stripe_events` n'écarte que les événements que **notre** app a déjà reçus. Un achat de wikibidous déjà crédité par l'ancienne app le serait une seconde fois : ne jamais en rejouer un d'avant T0. Un achat ouvert par l'ancienne app ne crédite que si sa session porte notre `metadata.item` ; sinon, rien ne le dit : relire le solde, et compenser par un SQL relu. Un abonnement rejoué remet seulement son état.

Un joueur qui revient peut recevoir d'un coup une notification « Succès atteint » par succès déjà mérité : c'est accepté, une seule fois par joueur.

## Lire les sorties

**L'inventaire.** « < » est le miroir, « > » sa base. À chercher en plus des noms et des types :
- une RLS coupée : le contrôle ne lit que les politiques, elle ne se voit qu'ici ;
- une vue, ou une politique dont la fonction en appelle une autre : elle ne se lit plus pendant le gel ;
- le droit `MAINTAIN`, qui n'existe qu'à partir de PostgreSQL 17 : ce n'est pas un écart entre deux versions différentes.

**Lignes du contrôle.** `bloquant` arrête aussi `migrations` ; `a_corriger` attend `corrections` ; `avertissement` n'arrête rien.

| Ligne | Que faire |
|---|---|
| `trigger_etranger` | Attendue à J-1 s'il crée ses profils par un trigger : elle part à T0, après `gel`. Pour un autre trigger, décider avant |
| `trigger_sans_chemin` | Avant T0 : `alter function <nom> set search_path = public`. Sinon les mises échouent après le GO, et le verdict ne le voit pas |
| `fonction_ouverte` | Fonction `security definer` que le navigateur peut appeler. Si seul son job l'appelle : `revoke execute on function <nom> from public, anon, authenticated` avant T0. Si son navigateur l'appelle : le même retrait au GO, après `degel` et avant le domaine |
| `job_etranger` | Job actif d'un autre rôle, que `gel` ne peut pas couper : à faire couper par son propriétaire avant T0 |
| `objet_etranger` | Objet de `public` d'un autre propriétaire, dont `gel` ne peut pas retirer les droits : à régler avec l'exploitant avant T0 |
| `cle_etrangere` | Une table à lui dépend des copies : décider de son sort, puis écrire la ligne dans `migration/corrections.sql` |
| `vente_ambigue` | En `supprimee`, vider `auctions.user_card_id` des enchères nommées suffit ; en `marquee`, démêler à la main |
| `profils_lisibles` | Sa politique de lecture des profils est plus large que la nôtre, et la bascule la garde. Notre app n'en a pas besoin, l'ancienne peut s'en servir : la resserrer une fois le retour exclu |
| `compte_sans_profil` | Après le GO, requête ci-dessous |
| les autres `bloquant` | Un schéma, de l'argent ou des copies que notre app ne sait pas reprendre tels quels : à trancher avec l'exploitant |

**Lire un écart.** `<table>/<seau>` se retrouve par `where left(md5(concat(<première colonne>)), 2) = '<seau>'`, `TimeZone` à `UTC` si c'est une date. Un écart qu'on n'explique pas est un NO-GO ; toute correction à la main après `empreinte avant` y mène aussi : la faire au nouvel essai, avant elle. Une empreinte refusée juste après le gel : une page avait déjà une transaction ouverte ; attendre et relancer.

**Compte sans profil.** Rien ne crée un profil manquant ; nous n'inventons pas de pseudo. Pour ceux qui en ont choisi un valable :

```sql
insert into public.profiles (id, username)
select u.id, u.raw_user_meta_data ->> 'username' from auth.users u
where not exists (select from public.profiles p where p.id = u.id)
  and u.raw_user_meta_data -> 'age_confirmed' = 'true'::jsonb
  and coalesce(btrim(u.raw_user_meta_data ->> 'terms_version'), '') <> ''
  and wm.username_problem(u.raw_user_meta_data ->> 'username') is null;
```

puis `select wm.lock_user('<id>')` pour chacun.

## À décider au DUMP-S

- **`RESERVE` se prouve.** Lire le corps de sa fonction de mise : elle débite `wikibidous_balance` (`debit`) ou non (`blocage`). Garder ces lignes dans `$OUT`. Un mauvais choix donne `GO`, puis crée ou débite de l'argent à la première surenchère : aucun contrôle ne le voit.
- **`FORME`** : sa fonction de mise en vente retire la copie de `user_cards` (`supprimee`) ou la marque (`marquee`, avec `MARQUE`). S'il la range dans une table à part, écrire d'abord une troisième forme à côté de `migration/escrow/marquee.sql`, dans les fichiers qui lisent `FORME`, et la répéter.
- **Ses jobs et ses triggers**, un par un : gardé ou remplacé. `gel` coupe tous ses jobs, et au GO `jobs` ne pose que les nôtres : un job gardé se rallume à la main. Deux régleurs d'enchères ne tournent jamais ensemble.
- **`wm.apply_regen`** (`supabase/migrations/1100_wm_accounts.sql`), comparée ligne à ligne à sa `sync_profile_packs` : le contrôle n'en lit que la signature, et deux régénérations différentes créent ou perdent des paquets. Un écart se corrige par une migration neuve, au premier numéro libre.
- **Sanctions, cartes retirées, paquets du jour ou spéciaux déjà réclamés, préférences** : chaque table trouvée a sa ligne dans `migration/backfill.sql`, ou sa perte est écrite ici.

## Pertes acceptées

- Les batailles ouvertes sont annulées par `corrections` ; après un GO elles le restent, même en cas de retour. Leur état n'est pas lisible par nos fonctions, et deux batailles ouvertes d'une même paire seraient refusées.
- Les copies en vente à T0 reviennent, invendues, sans étiquettes, vitrine ni avatar : c'est la règle de notre app. Une copie mise en vente chez nous après le GO ne les retrouve pas non plus au retour.
- Les victoires héritées comptent dans « depuis toujours » et pour les succès, sans verser de wikibidous ; un succès déjà réclamé chez lui ne se réclame pas deux fois.
- **La fumée écrit pour de vrai** : sa première enchère, misée, reste au marché entre les deux comptes dédiés.

## Réglages après les migrations

- **Exposer `wm`** à l'API, après `migrations` et jamais avant : un schéma absent met l'API en erreur. **Ajouter** `wm` à la valeur existante, sans l'écraser ; elle se lit dans les réglages de la Data API, « Exposed schemas », car le rôle ne la porte pas tant que personne ne l'a changée en SQL : `alter role authenticator set pgrst.db_schemas = '<valeur existante>, wm'`, puis `notify pgrst, 'reload config'` et `notify pgrst, 'reload schema'`.
- **Réveil des notifications** : `update wm.config set value = to_jsonb('https://<domaine>/api/cron/push'::text) where key = 'push_wake_url'`, et le secret `CRON_SECRET` dans Vault, égal à la variable de l'app. Sans eux, une notification née d'un job attend la visite d'un joueur.
- **Équipe** : `insert into wm.staff (user_id, role) values ('<id>', 'admin')`.

## Option B

Procédure de l'hébergeur (« Backup and Restore using the CLI », CLI 3.6 ou plus), **à essayer** sur un vrai projet : la répétition restaure un dump entier dans une base vide, alors que chez l'hébergeur le schéma `auth` existe déjà.

1. **Avant la fenêtre** : projet Pro neuf, même version de PostgreSQL. Importer le secret JWT de la source et poser `NEXT_PUBLIC_AUTH_COOKIE_NAME`, le nom de son cookie de session, **avant** la construction (`lib/supabase/browser.ts`) ; sinon tout le monde se reconnecte. Reprendre un à un : SMTP, gabarits français (`supabase/templates/confirmation.html`, `supabase/templates/email_change.html`, `supabase/templates/recovery.html`), longueur du code, captcha, limites d'inscription. Ni les réglages d'Auth, ni les fichiers de `storage`, ni les fonctions Edge ne suivent un dump.
2. **À T0**, sur la source : tout « T0 », comme en A.
3. **Dump puis restauration** (11 s et 13 à 14 s en répétition, par `pg_dump -Fc` et `pg_restore` d'un seul tenant) : rôles, schéma, puis données, triggers coupés. Entre les deux, `DATABASE_URL` passe à la base neuve, pour toute la suite.

   ```bash
   supabase db dump --remote="$SOURCE" -f "$OUT/roles.sql" --role-only
   supabase db dump --remote="$SOURCE" -f "$OUT/schema.sql"
   supabase db dump --remote="$SOURCE" -f "$OUT/data.sql" --use-copy --data-only -x storage.buckets_vectors -x storage.vector_indexes
   export DATABASE_URL=…   # la base neuve
   for t in tables sequences functions; do
     psql "$DATABASE_URL" -c "alter default privileges for role postgres in schema public revoke all on $t from anon, authenticated, service_role"
   done
   psql "$DATABASE_URL" --single-transaction --variable ON_ERROR_STOP=1 --file "$OUT/roles.sql" --file "$OUT/schema.sql" \
     --command 'set session_replication_role = replica' --file "$OUT/data.sql"
   ```

   La boucle ôte les droits qu'un projet neuf donne au navigateur sur toute table créée ; sans elle ils s'ajouteraient à ceux de la source, et ni l'empreinte ni le verdict ne le verraient. Le dump remet ensuite les réglages de la source.

   Trop lent au vrai volume : `pg_dump -Fc` dans un fichier, puis `pg_restore --no-owner -j 8`, non répété avec `-j`.
4. `bash migration/cutover.sh empreinte restauree` (16 à 17 s), **avant toute écriture** : 0 écart. Si elle dit que `avant.json` manque, `empreinte avant` a été oubliée à la source : l'y prendre, jamais ici, puis refaire le dump.
5. `analyze` : un dump n'emporte pas les statistiques.
6. `MIRROR_URL="$SOURCE" bash migration/cutover.sh inventaire` : 0 écart, hors les lignes `job|`. Ni l'empreinte ni le verdict ne voient un droit perdu en route.
7. `bash migration/cutover.sh index` (9 s), puis « Fenêtre ».

## Après la bascule

- **Rejouer les migrations** : toujours l'étape entière, puis `rattrapage`, d'un trait et en maintenance. Entre les deux, nos succès se mêlent aux siens. `$OUT` peut être neuf ; mêmes `RESERVE`, `FORME` et `MARQUE` :

  ```bash
  psql "$DATABASE_URL" -c "update wm.config set value = 'true' where key = 'maintenance'" &&
    bash migration/cutover.sh migrations && bash migration/cutover.sh rattrapage &&
    psql "$DATABASE_URL" -c "update wm.config set value = 'false' where key = 'maintenance'"
  ```

- **Jamais une migration seule**, ni un script de déploiement de la démo : une ancienne version de nos fonctions reviendrait sans erreur, et `2050` remet nos succès. Un gel remis après le GO n'arrête ni nos jobs ni notre app.
- **Une migration qui ajoute un succès** donne d'abord son identifiant à `wm_migration.succes`, sinon le rejeu le retire.
- **Le kit passe par `psql`**, ni par l'éditeur SQL ni par un outil qui demande une confirmation à chaque `delete`. Il n'écrit pas l'historique de la CLI : avant tout `supabase db push`, `supabase migration repair <version> --status applied --remote="$DATABASE_URL"` pour chaque fichier déjà joué (sans l'adresse, la CLI exige `supabase link`).
- **Supprimer des cartes** : d'abord les échanges en attente qui les portent et leurs lignes de `trade_items`, dont `card_id` n'a pas de cascade.
- **Paquets d'un nouveau compte** : l'horloge de régénération part à sa première visite, pas à l'inscription.
- **Notifications** : réveil et arrêt d'urgence d'un job, rotation des clés VAPID : `docs/superpowers/HANDOFF.md`, « Exploitation du push ».

## Comparer avec l'original

Six pages publiques sans accord (`/`, `/login`, `/signup`, `/rules`, `/terms`, `/privacy`), une visite par page. **Une session exige l'accord écrit de l'exploitant.** Rien de copié dans le dépôt : ni HAR, ni capture, ni JSON.

```bash
npm run parity -- <original> <notre app>
npm run parity -- <original> <notre app> --connecte --session-a <fichier> --session-b <fichier> --accord
```

Une session est un fichier `storageState` de Playwright. REA, dans un dossier vide hors du dépôt et sans être `root` : `npm install --ignore-scripts rea-agents@7.2.0`, puis `node_modules/.bin/rea capture-browser-scenario scenario.json --detail complete --json`. Le scénario et ses limites : `docs/verifications.md`, « M7 — Task 12 ». Une comparaison faite se consigne dans ce même fichier, ligne par ligne ; la matrice la lit.
