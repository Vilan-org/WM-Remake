# Rapport de charge

Ce rapport dit ce que l'application tient quand beaucoup de joueurs l'utilisent en même temps, comment on l'a mesuré, et ce qu'on n'a pas pu mesurer.

**À lire avant tout chiffre.** Les tirs tournent dans un « runner », une machine que GitHub prête gratuitement pour quelques heures. Elle a 4 cœurs, que se partagent le générateur de charge (k6), l'application (Next.js), PostgREST (le serveur qui ouvre la base à l'application) et la base (PostgreSQL 17). Les chiffres sont donc indicatifs : ni la capacité, ni la latence de l'infrastructure réelle. La machine n'est pas la même d'un tir à l'autre, et la vitesse de son disque pèse sur plusieurs verdicts (partie 4).

Quelques mots utiles :
- **p95** : 95 réponses sur 100 arrivent plus vite que ce temps. **Médiane** : la moitié des réponses arrivent plus vite.
- **Pool** : les connexions à la base, en nombre fixe. Quand elles sont toutes prises, les requêtes attendent en file. Passé un délai, elles échouent.
- **429** : la réponse « ralentis », rendue à un joueur ou un robot qui lit trop vite. **WB** : la monnaie du jeu.
- **Banc de développement** : notre machine de travail, 4 cœurs partagés avec d'autres tâches.

## 1. Le résultat

« Tenu » veut dire que tous les critères jugés du scénario sont tenus, **à chaque tir de la version finale**. Sinon, on écrit « tenu n fois sur N ». La version finale est l'application du commit `6cab4ed`, inchangée jusqu'à `22028eb`. La règle a été fixée après la première série des sept (run 52296457108), avant de lancer les tirs de répétition : aucun critère ne bouge, aucun tir n'est écarté, tous sont publiés (partie 3). « Mesuré » donne le meilleur et le pire des trois dernières séries (runs 52304683736, 52313015505 et 52313041630). Les tirs d'avant, parfois pires, sont dans la partie 3.

Quand 4 cœurs partagés ne peuvent pas jouer la charge du design, on en juge une plus petite. Pour S3, S6 et S7, un critère du design est aussi retiré ou adouci : « tenu » ne dit alors rien de cette cible. La partie 2 dit lequel, et pourquoi.

| Scénario | Ce qu'il simule | Cible du design (§9.2 et §9.7) | Mesuré | Verdict | Ne prouve pas |
|---|---|---|---|---|---|
| **S1** | Tempête d'ouvertures de paquets | 300 ouvertures/s, puis 1 000/s ; p95 sous 300 ms de bout en bout et 15 ms en base ; aucune erreur | Par le web, 150/s : p95 de 8,6 à 360 ms, et de 4,7 à 93 ms en base. Base seule, 300/s : p95 de 6,7 à 102 ms. Aucune erreur | **Tenu 1 fois sur 4** | 1 000 ouvertures/s sous 15 ms, ni 300/s de bout en bout |
| **S2** | Robots sur la liste et le détail du marché | 3 000 lectures/s ; moins de 100 lectures en base par seconde ; p95 sous 200 ms | 100 lectures/s : p95 de 10 à 18 ms. 300/s : 18 à 71 ms, et moins de 12 lectures en base par seconde | Tenu (4 sur 4) | 3 000 lectures/s : chacune garde deux petits appels en base, propres au joueur |
| **S3** | Guerre d'enchères : 500 joueurs sur 5 ventes qui finissent | Argent conservé au WB près, ventes prolongées, p95 sous 100 ms ; une mise sous 20 ms en base | 51 à 57 mises/s pendant la guerre, p95 web de 1 183 à 2 199 ms. À 150 mises/s, p95 en base de 3,0 à 3,9 ms (34 ms au seul tir manqué, avant ces trois séries). Argent exact, 5 ventes prolongées sur 5 | **Tenu 6 fois sur 7** | Un p95 sous 100 ms avec 500 joueurs qui remisent sans attendre |
| **S4** | Collections de 100 000 cartes, page au hasard | p95 sous 150 ms | p95 de 21 à 136 ms | Tenu (4 sur 4) | Les premières lectures d'une base qui vient de démarrer, ni un disque lent : les 136 ms viennent du seul tir joué sur une machine lente (partie 4) |
| **S5** | Échanges de 100 cartes contre 100, dix à la fois | Moins de 500 ms, tout ou rien | 100 échanges sur 100, le plus lent en 130 à 184 ms | Tenu (4 sur 4) | La latence web : mesuré en base seulement. L'annulation complète après une erreur : c'est un test SQL à part qui la prouve (`supabase/tests/28_trades.test.sql`) |
| **S6** | Mélange d'un soir de pointe, 30 min | 25 000 joueurs ; p95 des lectures sous 250 ms, des écritures sous 400 ms ; erreurs sous 0,1 % ; file au pool sous 5 % ; processeur de la base sous 70 % | 255 requêtes/s ; p95 des lectures de 29 à 261 ms, des écritures de 28 à 172 ms ; erreurs : 0,002 % au plus ; file au pool pendant 0,1 à 10,9 % du tir ; jusqu'à 559 actions que k6 n'a pas pu lancer | **Tenu 2 fois sur 4** | 25 000 joueurs : 250 requêtes/s en valent environ 2 000. Ni le processeur de la base sous 70 % |
| **S7** | Robots qui inondent une vente | 200 robots ; 429 en moins de 5 ms ; p95 des autres joueurs à moins de +10 % | 40 robots : 429 en moins de 1 ms ; médiane des autres joueurs × 1,17 à × 1,26, p95 × 0,31 à × 2,22 (les deux p95 sous × 1 ne sont pas une réussite : partie 4) | **Tenu 2 fois sur 8**, 0 fois sur les 3 dernières | Un p95 des autres joueurs à moins de +10 %, ni 200 robots, ni une limite commune à plusieurs serveurs |

## 2. Comment c'est mesuré

**Le tir.** `.github/workflows/load.yml` lance un job par scénario. Chacun reçoit sa propre machine et y monte tout : base neuve, jeu de données, trois processus de l'application (un seul pour S7), puis k6. S5 fait exception : il mesure la base seule, avec son propre petit jeu (`load/bench/run.sh`). Rien ne touche la démo, et aucun secret n'est lu.

**Le jeu de données** (`load/seed.sql`, `load/donnees.sql`) est inventé. Chaque chargement donne le même contenu, aux dates et aux identifiants près : 200 000 joueurs, dont 30 000 avec une session ouverte pour les tirs ; 2,6 millions de cartes au catalogue ; 6 millions de copies possédées, dont 10 joueurs à 100 000 ; 45 000 ventes en cours, 120 000 passées et 297 267 mises ; environ 20 000 échanges en attente et 100 000 clos ; 100 000 batailles, 1,86 million de messages et 1,5 million de notifications. La base pèse 8,4 Gio, relevés au banc de développement. Les limites du jeu (nombre d'ouvertures, de mises et de ventes) sont levées pour les tirs. Sinon, on mesurerait des refus.

**Les réglages de la base.** Le 28 décembre 2026, après les premiers échecs, entre les runs 52302725353 et 52304683736 (commit `efe848f`), la base de tir a repris quatre réglages de l'hébergeur, lus sur la base de démonstration sans rien y écrire : `wal_compression` à `zstd`, `jit` à `off`, `random_page_cost` à 1,1 et `effective_io_concurrency` à 200. Les réglages d'usine de PostgreSQL 17 ne compressent pas ce qui s'écrit au journal (la trace de chaque écriture) et font prendre à la base d'autres chemins pour lire ses données. Aucun critère n'a changé. S5, qui a son propre banc, garde les réglages d'usine.

**La chauffe.** Avant la mesure, dix secondes d'ouvertures par un seul client donnent l'« étalon », qui dit la force de la machine prêtée. Puis dix secondes de lectures réveillent l'application. Pour S6, le réveil est le mélange lui-même : 20 s de montée, puis 20 s à plein débit. Dans tous les cas, ce qui se passe pendant ce démarrage est publié à part, sans être jugé (partie 6).

**Les critères** sont écrits dans la table `SCENARIOS` de `load/run.ts`, depuis le commit `57a0003`, trois heures avant le premier tir. Aucun seuil n'a bougé depuis. Avant ce tir, une seule valeur a été corrigée : S7 compte 60 lectures d'avance par robot au lieu de 30, la limite réelle de l'application (`dd2f440`). Un seul critère s'est ajouté après ce tir, et il est plus sévère : aucune panne pendant le second palier de S3 (`7500abf`).

| Scénario | Ce qui est joué, et les principaux critères (liste complète dans `SCENARIOS`) | Ce qui est publié sans être jugé |
|---|---|---|
| S1 | 150 ouvertures/s par le web pendant 10 min : p95 sous 300 ms, et 15 ms en base. Base seule, 300/s pendant 10 min : p95 sous 15 ms | Base seule, 1 000/s demandées pendant 2 min : le débit obtenu |
| S2 | 100 puis 300 lectures/s : p95 sous 200 ms à 100/s, moins de 15 lectures du marché en base par seconde à 300/s | Le p95 à 300/s |
| S3 | 500 joueurs sur 5 ventes, puis 150 mises/s dont 50 sur une seule vente : au moins 20 mises acceptées/s pendant la guerre, aucune panne, les 5 ventes prolongées, p95 d'une mise sous 20 ms en base à 150/s | Les p95 web |
| S4 | 20 pages/s pendant 2 min : cible du design | Le p95 en base |
| S5 | 100 échanges, dix à la fois : les 100 acceptés, le plus lent sous 500 ms | Le p95 |
| S6 | 250 requêtes/s pendant 30 min : cibles du design, sauf le processeur de la base ; et au moins 240 requêtes/s servies, aucun délai dépassé au pool | La part de la base dans les 4 cœurs, que k6 et l'application prennent aussi |
| S7 | 40 robots, 267 lectures/s, et 40 lectures/s d'autres joueurs, trois fois : 429 sous 5 ms, médiane des autres à moins de +10 %, p95 des autres au plus doublé | Le nombre de 429 |

**S3 et S7 ne jugent pas la cible du design telle quelle.**
- **S3** : le p95 web sous 100 ms n'est pas jugé, parce que 500 joueurs qui remisent sans attendre mesurent leur propre file. Au premier tir, il valait 1 247 ms : la cible du design n'est pas atteinte. Sur la version finale, il va de 1 183 à 2 710 ms.
- **S7** : le design veut le p95 des autres joueurs à moins de +10 %. Le critère codé demande cela à la médiane, et laisse le p95 aller jusqu'au double. La raison : sans aucun robot, le p95 bouge déjà de plus de 10 % d'une mesure à l'autre. Au premier tir, il valait 15,4, puis 10,5, puis 11,4 ms : le premier relevé dépasse les deux autres de 46 et 35 %. Au banc de développement, sans autre travail sur la machine, l'écart est plus petit : 9,5 à 10,7 ms dans un tir, 12,9 à 14,7 ms dans un autre. Ce choix date d'avant le premier tir (`57a0003`). Il venait d'essais faits sur une machine occupée, où le p95 bougeait bien plus. La cible d'origine reste donc **non prouvée** (parties 3 et 4). Sur la version finale, six p95 sur huit vont de × 1,41 à × 2,78 ; les deux autres, × 0,31 et × 0,78, ne prouvent rien : c'est le calme qui était lent.

**Ce qu'on vérifie à la fin de chaque tir**, en plus des temps :
- `wm.check_invariants()` relit la base et ne trouve aucune incohérence d'argent, de cartes ou de ventes ;
- aucun interblocage (deux opérations qui s'attendent l'une l'autre) ;
- sauf S5 : la monnaie en jeu est la même au WB près, chaque succès vu par k6 est écrit en base et l'inverse, et k6 a lancé tout ce qu'il devait.

**Relancer un tir.** Dans GitHub : onglet Actions, « Charge », « Run workflow », avec par exemple `["s6"]`. En ligne de commande : `gh api -X POST repos/{owner}/{repo}/actions/workflows/load.yml/dispatches -f ref=<branche> -f 'inputs[scenarios]=["s6"]'`. Sur sa machine : `node load/run.ts s6`. Il faut Linux, Node 24, PostgreSQL 16 et k6, puis `npm ci`, `bash scripts/get-tools.sh` et `npm run build:test`. L'option `--court` sert à essayer le script ; ses chiffres ne valent rien.

**Lire le résultat.** Le tableau du tir est dans le résumé du run. Le détail est dans l'artefact `charge-s1` à `charge-s7`, gardé 30 jours : critères, temps par fonction, 20 requêtes les plus coûteuses, état de la base avant et après. Pour S5, il n'y a que le résumé du banc.

## 3. Les tirs passés

**La version finale**, tous les tirs. Chaque case donne le verdict, puis le chiffre principal, arrondi :
- S1 : p95 par le web à 150/s, puis en base seule à 300/s. S2 : p95 à 100 lectures/s. S3 : p95 en base d'une mise, à 150/s. S4 : p95. S5 : l'échange le plus lent.
- S6 : p95 des lectures, puis part du tir avec une file au pool. S7 : médiane, puis p95 des autres joueurs, attaque sur calme.
- « Usine » et « hébergeur » : les réglages de la base (partie 2). † : machine à étalon lent, p95 de 17 ms ou plus (partie 4). S5 n'a pas d'étalon, et garde toujours les réglages d'usine.

| Run (commit), réglages | S1 | S2 | S3 | S4 | S5 | S6 | S7 |
|---|---|---|---|---|---|---|---|
| 52274181335 (`6cab4ed`), usine | | | | | | | tenu, × 1,03 ; × 1,60 |
| 52296457108 (`8a154e2`), usine | **manqué** †, 402 ; 95 ms | tenu, 11 ms | **manqué** †, 34 ms | tenu, 27 ms | tenu, 163 ms | **manqué**, 259 ms ; 6,9 % | **manqué**, × 1,19 ; × 2,39 |
| 52302685864 (`b32d4c4`), usine | | | tenu, 3,6 ms | | | | tenu, × 0,86 ; × 1,41 |
| 52302705425 (`b32d4c4`), usine | | | tenu, 2,5 ms | | | | **manqué**, × 1,21 ; × 2,03 |
| 52302725353 (`b32d4c4`), usine | | | tenu, 2,8 ms | | | | **manqué**, × 1,22 ; × 2,78 |
| 52304683736 (`efe848f`), hébergeur | tenu, 8,6 ; 6,7 ms | tenu, 10 ms | tenu, 3,0 ms | tenu, 27 ms | tenu, 184 ms | **manqué** †, 261 ms ; 10,9 % | **manqué**, × 1,26 ; × 2,22 |
| 52313015505 (`22028eb`), hébergeur | **manqué**, 37 ; 40 ms | tenu, 13 ms | tenu, 3,9 ms | tenu, 21 ms | tenu, 176 ms | tenu, 50 ms ; 0,2 % | **manqué**, × 1,17 ; × 0,78 |
| 52313041630 (`22028eb`), hébergeur | **manqué** †, 360 ; 102 ms | tenu, 18 ms | tenu, 3,9 ms | tenu †, 136 ms | tenu, 130 ms | tenu, 29 ms ; 0,1 % | **manqué** †, × 1,24 ; × 0,31 |

S3 au run 52296457108 a aussi accepté 143 mises/s, pour 148 au moins. Les deux S6 manqués ont aussi 2 178, puis 559 actions que k6 n'a pas pu lancer ou finir, et le second un délai dépassé au pool ; les deux S6 tenus n'en ont aucun.

**Les versions d'avant.** Chiffres arrondis. L'étalon compte les ouvertures par seconde d'un seul client.

| Run (commit) | Scénario | Processeur prêté | Étalon | Verdict | Chiffre principal |
|---|---|---|---|---|---|
| 52217895733 (`2e117b8`) | S1 | Xeon 6973P-C | 128 | tenu | 150/s par le web, p95 14 ms ; base seule à 300/s, p95 9,8 ms ; 1 000/s demandées, **755 obtenues**, p95 33 ms |
| | S2 | Xeon 6975P-C | 197 | tenu | p95 12 ms à 100/s, 33 ms à 300/s ; 11,7 lectures en base par seconde |
| | S3 | Xeon 6975P-C | 188 | tenu | 54 mises/s pendant la guerre, p95 web 1 247 ms ; à 150 mises/s, p95 en base 2,0 ms |
| | S4 | EPYC 9V74 | 146 | tenu | p95 30 ms |
| | S5 | EPYC 7763 | non relevé | tenu | 100 échanges sur 100, le plus lent en 189 ms |
| | S6 | EPYC 9V74 | 102,5 | **manqué** | p95 des lectures 2 444 ms, des écritures 1 338 ms ; file au pool pendant 43 % des secondes du tir ; 18 délais dépassés au pool ; 10 619 actions que k6 n'a pas pu lancer ou finir |
| | S7 | EPYC 7763 | 125 | **manqué** | p95 des autres joueurs × 4,69, médiane × 1,43 ; 429 en 2 ms |
| 52254946134 (`94a735d`) | S6 | EPYC 7763 | 131,4 | **manqué** | p95 des lectures 197 ms, des écritures 147 ms ; file au pool pendant 1,9 % des secondes du tir ; un seul critère manqué, 215 actions que k6 n'a pas pu lancer ou finir |

Dans les six S6 de ces deux tableaux, la base prenait de 20,6 à 26,5 % des 4 cœurs.

## 4. Ce que les tirs ont fait corriger

**La liste du marché ralentissait pendant la soirée** (migration `2570`). Pour afficher le total, la base recomptait les 45 000 ventes en cours à chaque lecture. Chaque mise rendait ce comptage plus lent. Le total vient maintenant d'une petite table qui n'a qu'une ligne par vente en cours. Pendant S6, du run 52217895733 (avant) au run 52254946134 (après), la médiane de `wm.market_list` passe de 32 à 28 ms sur les cinq premières minutes et de 77 à 30 ms sur les cinq dernières ; sa moyenne sur les 30 min, de 75 à 30 ms. Les médianes viennent du journal de PostgreSQL, qui garde une instruction sur 50 : 26 à 30 relevés chacune. La moyenne porte sur tous les appels. La même migration accélère la liste des batailles et celle des amis.

**La machine prêtée change d'un tir à l'autre.** Le premier S6 a reçu un EPYC 9V74 (étalon 102,5 ouvertures/s, p95 23,3 ms), le second un EPYC 7763 (131,4/s, p95 9,93 ms) : environ 28 % d'écart. Une part du gain de S6 vient de là. Mais la liste ne ralentit plus au fil du tir, et le banc de développement montre la même chose sur une seule machine : après 30 min de mises, 24 ms avant la correction, 7 ms après.

**Le disque prêté explique très probablement la plupart des échecs de S1, S3 et S6.** Une ouverture, une mise ou une vente n'est définitive qu'après son COMMIT, une écriture que le disque doit confirmer. Selon la machine, le p95 d'un COMMIT va de 0,14 à 90 ms dans ces trois scénarios. Ce sont des indices, pas une preuve.
- **L'étalon va dans ce sens.** Son p95 va de 4,95 à 13,2 ms sur la plupart des machines, de 17,3 à 74,5 ms sur les autres. Sur ces machines lentes, S1, S3 et S6 ont manqué 5 fois sur 5 ; ailleurs, ils ont tenu 11 fois sur 14, toutes versions comprises. Deux réserves : ce seuil de 17 ms a été choisi après avoir vu les résultats ; et l'un des cinq échecs, le premier S6, avait aussi une autre cause, la liste du marché (plus haut).
- **S6.** Pendant les files au pool du run 52304683736, un COMMIT durait 7,5 ms en moyenne, contre 1,2 ms le reste du temps. Au run 52296457108, c'était 10,5 ms contre 0,4, mais l'indice est plus mince : deux COMMIT de 4,3 et 1,8 s font presque toute cette moyenne (0,8 ms sans eux), et l'étalon y était rapide (p95 de 11,9 ms). Sur les 30 min, l'équivalent de 11 et 13 % d'un cœur attendait le disque dans ces deux tirs, contre 3 % environ dans les deux tenus. Le relevé du disque, seconde par seconde, n'existe que pour les deux dernières séries, où S6 a tenu : une attente médiane de 0,1 à 0,2 ms par opération, pour environ 1 000 opérations par seconde. Il ne prouve donc pas la cause des échecs de S6.
- **S3.** Au seul tir manqué, le p95 d'un COMMIT était de 22,5 ms, contre 0,24 à 0,32 ms aux six tirs tenus de la version finale. Une vente est une file : chaque mise attend que la précédente soit écrite sur le disque. Mais au banc de développement, avec des COMMIT aussi lents que ceux de ce tir, S3 tient quatre fois sur quatre (149,7 à 149,8 mises par seconde) : les COMMIT lents n'expliquent donc pas tout l'échec. Le code n'a pas reculé : l'ancien (`2e117b8`) et le nouveau (`8a154e2`) y donnent le même verdict à chaque vitesse de disque essayée.
- **S1.** Ce même relevé couvre un seul échec sur machine lente, celui de S1 au run 52313041630. Il va dans le même sens : pendant les 150 ouvertures/s, une attente médiane de 1,55 ms par opération, contre 0,16 ms au run 52313015505, pour environ 1 000 opérations par seconde aux deux. **Une exception reste sans cause établie** : S1 au run 52313015505. Son étalon est rapide (p95 de 9,87 ms), mais la base seule y plafonne à 488 ouvertures/s, et 300/s y font un p95 de 39,7 ms.

**Une lecture coûtait trop cher au serveur de l'application.** Dans S7, les 40 robots, même freinés, et les autres joueurs prenaient environ 0,7 cœur à un processus qui n'en utilise guère plus d'un. Les autres joueurs attendaient. Trois corrections : une session vérifiée une fois par minute au lieu de deux fois par requête, un seul client de base par processus, la liste et le détail du marché gardés déjà mis en forme. Au banc de développement, sur 12 paires avant et après (`docs/verifications.md`, « M8 »), le temps de processeur par requête baisse de 15 % pour la liste du marché, de 22 % pour le détail d'une vente et de 24 % pour un 429 (médianes). La moitié visée n'est pas atteinte : ce qui reste est surtout le travail du cadre Next.js et de Node. Au banc, avec les vraies durées de S7 et un petit jeu, le p95 des autres joueurs passe de × 4,93 à × 9,55 avant, à × 1,86 à × 2,01 après, pour un critère de moins de 2. Trois tirs sur quatre le tiennent : **c'est à la limite, pas acquis**.

**S7 n'est pas tenu : 2 tirs sur 8 au runner avec la version finale.** L'attaque ajoute environ 0,8 ms à la médiane des autres joueurs et 6 ms à leur p95 (valeurs du milieu de 24 mesures, trois par tir, chacune sans puis avec les robots). Sans les robots, leur médiane est de 5 ms environ : 0,8 ms suffit à dépasser les 10 % permis.
- **D'où vient l'attente.** Un seul processus de l'application sert tout le monde, et son code tourne sur un seul fil d'exécution, un morceau à la fois. Les 40 robots envoient 267 lectures par seconde : 80 sont servies, 187 reçoivent un 429. D'après notre calcul, ils prennent environ un tiers de ce fil, de 25 à 43 % selon la machine. Ils occupent aussi la machine que tout le monde partage : au banc de développement, avec les robots sur un second processus de la même machine, les autres joueurs ralentissent encore (médiane × 1,10, p95 × 1,31, valeurs du milieu de sept mesures). La part de chaque cause n'est pas établie au runner. Ce n'est pas une affaire de disque : cinq des six échecs ont eu lieu sur une machine à étalon rapide.
- **Ce qui a été essayé.** Six petits réglages, au banc de développement : aucun ne tient les deux critères à coup sûr. Le meilleur baisse le p95 cinq fois sur six avec les vraies durées de S7, mais pas le rapport des médianes. Aucun n'est appliqué. La suite est une limite posée devant l'application, au pare-feu de l'hébergeur (partie 7) : nous ne l'avons pas mesurée.
- **Les tirs tenus ne sont pas plus rapides.** Sous attaque, leur p95 va de 14 à 19 ms, contre 11 à 13 ms dans trois des tirs manqués : c'est leur mesure sans robots qui était plus lente. Les deux critères sont des rapports, attaque sur calme. Aux runs 52313015505 et 52313041630, le p95 du calme est plus haut que celui de l'attaque (× 0,78 et × 0,31), parce que des lectures du calme ont attendu le disque : ce n'est pas une réussite, et la médiane y manque quand même.

**La méthode de S6.** Le second tir S6 a manqué un seul critère : 210 actions que k6 n'a pas pu lancer, et 5 batailles arrêtées par une erreur du script de tir, pas du site. Trois choses ont changé dans la méthode, aucune dans les critères : la charge monte au lieu d'arriver d'un coup (partie 2) ; les cartes d'une bataille ne sont plus promises à un échange, ce qui causait les 5 erreurs ; un coup refusé compte comme une bataille échouée. Au banc de développement, à vitesse de machine comparable, l'ancienne méthode manque S6 trois fois sur cinq (p95 des lectures de 132 à 386 ms), la nouvelle le tient six fois sur six (42 à 85 ms). Au runner, elle le tient 2 fois sur 4 (partie 3).

## 5. Le catalogue complet

Les tirs utilisent des cartes inventées. Un autre run, 52206701153, a chargé le vrai catalogue dans une base PostgreSQL 17 jetable, sur une machine du même type : les pages de Wikipédia en français, sans leur description ni leur image.

| Mesure | Résultat |
|---|---|
| Cartes | 2 611 594, aucune en conflit |
| Premier chargement | 13 min 22 s |
| Second chargement, à l'identique | 3 min 26 s, aucune carte changée |
| Taille de la base | 2,34 Go ; 3,4 à 3,5 Go attendus avec descriptions et images |
| Page du catalogue, première, 1 000e ou dernière | p95 de 1 à 3 ms, un seul client |
| Recherche, 300 mots | médiane 4 ms, p95 87 ms, le plus lent 532 ms |
| « Pas encore à moi », joueur de 20 000 cartes | p95 136 ms ; 294 ms à la 1 000e page |

**Recherches lentes connues.** Un mot très courant (« des », 107 788 cartes) prend 0,3 à 0,4 s aux pages 20 et 100. Une lettre ou un chiffre suivi de signes (« c++ », « 1 ( ») prend 6,8 s : l'index ne sert pas, tout le catalogue est relu. C'est sans gravité sur la démo, 22 fois plus petite. C'est à corriger avant de mettre le catalogue complet en ligne.

## 6. Le démarrage à froid

**D'où vient l'attente.** Au second tir S6, la réponse la plus lente a pris 27 s, au démarrage, alors qu'aucune des 20 requêtes SQL les plus coûteuses n'a dépassé 1,7 s. La même pause a été reproduite au banc de développement, sur une machine réduite à 2 cœurs : 58 s au plus vues par k6, 5,4 s au plus dans l'application, 0,8 s au plus devant la base. L'attente est donc devant l'application : Node accepte les connexions neuves une par une, et le tir en ouvrait des centaines d'un coup sur une machine déjà prise. Sur GitHub, ce mécanisme n'a pas été observé directement ; les signes y étaient les mêmes.

**Ce qu'il faut en retenir.** Une application qui démarre à froid devant une foule fait attendre les premiers arrivés. Chez l'hébergeur, un proxy reçoit les connexions à sa place ; son démarrage à froid n'a pas été mesuré. Avec la montée progressive, le démarrage des quatre S6 de la version finale a un p95 de 215, 307, 77 et 134 ms et un maximum de 1 724, 1 056, 711 et 1 096 ms, sans aucune action perdue pendant ce démarrage.

## 7. Ce que ce rapport ne prouve pas

- **L'hébergeur** : ni sa capacité, ni ses temps de réponse, ni la vitesse de son disque, ni ses propres limites.
- **Plusieurs serveurs** : la limite de lectures est comptée dans chaque processus. Un robot réparti sur N serveurs a N fois la limite.
- **La durée** : rien au-delà de 30 minutes.
- **Le vrai réseau et les vrais appareils** : k6 est sur la même machine que l'application et ne dessine rien. Aucune mesure sur Safari, iPhone ou Android.
- **Les inscriptions, les courriels, le paiement et les notifications** envoyées aux téléphones : absents des tirs.
- **Le grand nombre** : 25 000 joueurs, 3 000 lectures/s et 200 robots restent des cibles, jamais jouées. 1 000 ouvertures/s : essayé en base seule, 755 obtenues au premier tir, puis 408, 873, 488 et 517 sur la version finale.

**Avant un soir d'événement** (les points 1 et 2 viennent du design, §9.8) :
1. Passer la base Supabase en Pro, taille XL (4 cœurs réservés), et en 2XL pour la soirée. Le faire avant : le changement coupe le service, moins de 2 min selon le design.
2. Passer l'hébergement Vercel en Pro, dans la même région que la base (Dublin).
3. Poser une limite par adresse IP au pare-feu de l'hébergeur : la limite par joueur ne borne pas le nombre de robots.
4. Rejouer ces scénarios sur un projet jetable de cette taille, **jamais sur la base des joueurs**. Il faudra adapter `load/run.ts` : il refuse aujourd'hui toute base qui n'est pas sur sa propre machine.
5. Corriger les recherches lentes de la partie 5 si le catalogue complet est en ligne.
