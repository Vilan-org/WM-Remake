# M8 — Charge et démo : plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Savoir, chiffres à l'appui, ce que l'application tient à grande échelle ; corriger ce qui ne tient pas ; et présenter une démo vivante, entretenue et vérifiée page par page et route par route.

**Architecture:**
- **Tirs gratuits** : un job GitHub par scénario, PostgreSQL 17 + PostgREST + `next start` + k6 dans le même runner (repli écrit à D:868). Le HTTP prouve la justesse sous concurrence et une latence à débit réduit ; `pgbench` prouve le budget en base ; rien ne prouve la capacité de l'hébergeur.
- **Un seul jeu de charge** (`load/seed.sql`) pour les tirs, les mesures SQL et le catalogue synthétique.
- **Corrections de lecture** dans une migration, chacune mesurée avant et après sur le même jeu.
- **Démo** : une fonction rejouable `wm_demo.seed()` hors des migrations, appelée par un job pg_cron, bâtie sur les fonctions `wm.*` du jeu ; elle remplit, entretient et remet en état.
- **Vérification en ligne** : Playwright sur le site publié, sans banc, une requête à la fois.

**Tech Stack:** celle du M7 (next 16.4.6, react 19.3.1, typescript 5.9.3, vitest 5.0.5, @playwright/test 1.64.1, PostgREST v12.2.3, GoTrue v2.197.0, PostgreSQL 16 au banc et 17 en CI) et k6 v2.4.0, binaire épinglé par SHA-256. **Aucune dépendance npm ajoutée.**

**Spec:** `docs/superpowers/specs/2026-10-18-*-rebuild-design.md` (un seul fichier y répond ; nom non recopié, dépôt public), cité D:ligne : §9 (charge), §10 (catalogue), §7.12 et §12.3 (santé), D:1090 (jalon). Aussi : R = `docs/rea-recap.md`, S = `docs/suivi.md`, V = `docs/verifications.md`, H = `docs/superpowers/HANDOFF.md`. Lignes relevées sur `7b2297c` : les relire avant d'éditer.

**Repérages (non versionnés, à lire par la tâche citée) :** `.superpowers/sdd/m8-reperage/` : `banc.md` (BAN), `chemins-lents.md` (LEN) et `sql/`, `demo.md` (DEM), `catalogue.md` (CAT), `relecture.md` (REL).

---

## Critères de sortie (D:1090) : ce qui est prouvé, et comment

| Critère | Prouvé au M8, sans dépense | Reste ouvert |
|---|---|---|
| S1 à S7 atteints en tables journalisées | Tasks 6 à 8 et 13 : critères d'origine pour S3 (masse), S4 et S5 ; critères adaptés pour S1, S2, S6, S7, avec la colonne « ne prouve pas » | Débits de D:855-866 sur une infrastructure payante : mêmes scripts, à rejouer là-bas |
| Catalogue complet | Task 9 : 2,6 M de pages réelles dans le PostgreSQL 17 du runner | Descriptions, images et licences du catalogue entier (20 à 28 h d'appels) ; mise en ligne (≈ 3,5 Go, l'offre gratuite s'arrête à 0,5) |
| Jeu de démo | Task 10 | Le SQL est lancé par l'utilisateur |
| Porte et noindex vérifiés de l'extérieur | Task 11, chaque jour | — |
| Chaque page du §2 et chaque route du §3 sans erreur sur la démo | Tasks 12 et 14 | — |
| `health.yml` vert 7 jours de suite | Tenu (13 jours au 27 décembre) ; recompté en Task 14 | — |
| Renouvellement Pro en horloge de test | — | Joué par l'utilisateur (`docs/recette-m6b.md` §8) : lui seul a la clé de test |

**Une case ouverte reste ouverte.** Aucun texte du dépôt n'écrit « tient 25 000 joueurs », « catalogue complet en ligne » ni un temps mesuré au runner comme celui de l'hébergeur.

## Global Constraints

- **Aucune dépense** : ni projet payant, ni runner payant.
- **U1. Documentation à jour** : lire la documentation de la version installée avant toute API. Next → `node_modules/next/dist/docs/` ; k6, Playwright, Supabase → Context7 ou leur site ; PostgreSQL → postgresql.org/docs/17 ; Actions → docs.github.com.
- **U2. Jamais deux fois le même code** : chercher par `grep` avant d'écrire ; étendre ou exporter l'existant. La revue de chaque tâche cherche les doublons.
- **La plus petite solution complète** ; aucune option « pour plus tard ». Un raccourci connu porte `shortcut: <limite>, <quand le lever>`.
- **Règles des plans M0 à M7 en vigueur** : fonctions `wm.*` en `security definer`, `set search_path = ''`, `EXECUTE` à `service_role` seul ; migrations idempotentes, expand-only, PG16 et PG17, en-tête `ADDITIVE`, cinq lignes `revoke`/`grant` finales de `1000_wm_core.sql:173-177` ; `DELETE`/`UPDATE` gardent un `WHERE` ; « tu », apostrophe ASCII, thème sombre ; aucun chemin de code réservé aux tests ; `check_invariants()` = `'[]'` après tout test qui touche l'argent ou les copies.
- **Règle R-num** : Task 2 prend `2550`, Task 4 prend `2560` ; aucune autre migration. Un numéro livré (≤ 2540, 9000 à 9030) ne se modifie jamais. Une fonction redéfinie reprend le corps entier de sa dernière définition : `grep -n "function wm.<nom>(" supabase/migrations/*.sql | tail -1`.
- **La démo ne s'écrit que par l'utilisateur** (SQL Editor, ou parcours qu'il a autorisé). Aucune requête vers le site d'origine.
- **Banc partagé** : `flock /tmp/wm-banc.lock <commande>` pour tout ce qui monte le banc ou un cluster du dépôt ; n'arrêter que ses propres processus ; effacer ses bases (55 Go de disque).
- **Dépôt public** : ni marque ou domaine d'origine, ni personne, ni secret, ni argument de vente, ni nom de modèle d'IA, ni donnée réelle.
- **Les documents partagés** (`docs/verifications.md`, `docs/suivi.md`, `docs/superpowers/HANDOFF.md`) ne sont écrits que par le contrôleur ; une tâche met son texte dans son rapport.

## Review Focus

1. **Une correction de lecture qui change le résultat** : ordre d'une page, total, doublon ou carte manquante à la frontière d'une page. Task 2 : égalité stricte avec l'ancienne requête, sur chaque combinaison de filtres.
2. **Un joueur normal freiné par la limite des lectures** : plusieurs onglets ouverts, page qui relit toutes les 2 s, retour après veille. Task 3.
3. **`wm_demo` qui touche un vrai compte** : surenchère sur un joueur, carte ou solde modifié, retrait en cascade. Task 10.
4. **Un tir vert parce que tout est refusé** : 403, 409, 429 ou rejeu idempotent comptés comme des succès. Tasks 7 et 8.
5. **Un `mode: full` lancé vers la démo** : 3,4 Go sur un disque de 2 Go, base arrêtée. Task 1.
6. **Le passage mensuel du 3 janvier** sur une démo grossie par le jeu et par les index neufs. Tasks 2, 10 et 14 : la taille est relue avant et après.

## Fichiers

| Fichier | Rôle | Task |
|---|---|---|
| `catalog/src/http.ts` (+ test), `.github/workflows/catalog.yml` | Erreurs passagères de l'API ; `full` ne vise plus la démo | 1 |
| `supabase/migrations/2550_wm_m8_reads.sql`, `supabase/tests/55_m8_reads.test.sql`, `lib/leaderboard-cache.ts` | Lectures à grande échelle | 2 |
| `lib/read-limit.ts`, `lib/route.ts` (+ tests) | 429 sur les lectures en rafale | 3 |
| `supabase/migrations/2560_wm_staff_health.sql`, `app/api/admin/health/`, `app/(game)/admin/health/`, `components/admin/` | Page de santé du staff | 4 |
| `contract/harness.ts`, `scripts/db-test.sh` si besoin | Banc qui ne mesure pas ses jetons | 5 |
| `load/seed.sql` | Jeu de charge | 6 |
| `load/k6.js`, `load/run.ts`, `load/bench/run.sh` | Scénarios et verdict | 7 |
| `.github/workflows/load.yml` | Un job par scénario | 8 |
| `.github/workflows/catalog.yml`, `load/catalog.sql` | Cible `runner` | 9 |
| `demo/jeu.sql`, `demo/retrait.sql`, `supabase/tests/56_demo.test.sh` | Jeu de démo | 10 |
| `.github/workflows/health.yml` | Porte, noindex, invariants | 11 |
| `e2e/demo/`, `playwright.demo.config.ts`, `.github/workflows/demo.yml` | Parcours en ligne | 12 |

## Organisation

Trois arbres de travail, fusionnés dans le tronc par lot : **T** (tronc : Tasks 1, 2, 3, 4), **K** (charge : Tasks 5 à 9), **D** (démo : Tasks 10 à 12). Lots : 1 = {1, 2 | 5, 6 | 10, 11} ; 2 = {3 | 7, 8 | 12} ; 3 = {4 | 9} ; puis Task 13, revue finale et Task 14. Une tâche commence quand la précédente du même arbre est approuvée. Task 2 avant 9 et 13 ; Task 3 avant les tirs S2 et S7 ; Task 5 avant 7.

---

### Task 1: Le passage mensuel du catalogue, sans danger ni panne passagère

**Files:** Modify `catalog/src/http.ts:114`, `catalog/src/http.test.ts`, `.github/workflows/catalog.yml:482`. Lire CAT §5 et §6.

**Interfaces:** aucune nouvelle. `error.code` qui commence par `internal_api_error` est un échec passager (`await transient(error.code)`), comme un 5xx : MediaWiki le rend en HTTP 200 (panne du run 41640410792, 3 novembre).

- [ ] **Step 1: Tests rouges** dans `http.test.ts`, sur le modèle des cas `maxlag` : (a) 200 `{"error":{"code":"internal_api_error_DBConnectionError"}}` puis un corps valide → corps rendu, 2 requêtes ; (b) la même erreur sans fin → rejet « abandon après », `maxRetries + 1` requêtes ; (c) `toomanyvalues` → rejet dès la première requête.
- [ ] **Step 2: La branche**, avant `if (error) throw`. `npx vitest run catalog/src/http.test.ts` vert.
- [ ] **Step 3: `load` refuse `full`** : ajouter `&& inputs.mode != 'full'` à la condition du job `load`, avec un `shortcut:` d'une ligne (3,4 Go pour un disque de 2 Go ; à lever quand la cible aura la place). Un run planifié (`inputs` vides) doit toujours charger : le montrer en relisant l'expression, dans le rapport.
- [ ] **Step 4: Un échec se voit** : le run de novembre a échoué sans que personne le sache. Un job final, `if: failure()` et `github.event_name == 'schedule'`, ouvre ou commente une issue, sur le modèle de `health.yml:28-37`.
- [ ] **Step 5: Commit** `fix(catalogue): reprendre les erreurs passagères de l'API, jamais le mode full vers la démo`.

**Critère :** tests verts ; `node catalog/src/cli.ts` inchangé ailleurs. **À publier avant le 3 janvier 05:41 UTC**, sur ordre de l'utilisateur.

### Task 2: Les lectures à grande échelle (migration 2550)

Lire LEN §2 à §6 et REL §2.1, §2.2 en entier. Bases de travail : `.superpowers/sdd/m8-reperage/sql/` (`correctifs.sql`, `avant.sql`, `mesures.sh`, `taches.sql`, `ab.sh`).

**Files:** Create `supabase/migrations/2550_wm_m8_reads.sql`, `supabase/tests/55_m8_reads.test.sql` ; Modify `lib/leaderboard-cache.ts` (+ test).

**Interfaces:** aucune signature ni réponse publique ne change, sauf :
- `wm.leaderboard_value(p_uid uuid, p_board text, p_period text) returns jsonb` = `{value, losses}` (neuve). `wm.leaderboard_me` **reste intacte** : l'ancien déploiement l'appelle encore entre le SQL et la fusion.
- `wm.leaderboard_top` rend en plus `steps` (`[[valeur, rang], …]`) et `week_end` ; `playerBoardCall` calcule `me.rank` (rang du plus grand palier ≤ la valeur ; `n + 1` sous le dernier ; `null` à zéro), relit hors cache si `week_end` est passé (comme `guildBoardCall`) et **retire `steps` et `week_end` de sa réponse** : `contract/spec/leaderboard.ts` ne change pas.

**Corrections (numéros de LEN §3) :**
1. `cards_list` : index `draw_pool_order_idx (rarity desc, seq)`, tri `d.rarity desc, d.seq`, **filtre sur `d.rarity`** et non `c.rarity`, et la **sonde bornée** de REL §2.1 (moins de 2 000 correspondances : partir d'elles ; sinon parcourir le pool). Sans ces deux ajouts, un mot rare passe de 9 ms à 10 s.
2. Index `user_cards_user_card_idx (user_id, card_id) include (snapshot_rarity)`. Les deux index devenus préfixes restent (`migration/RUNBOOK.md:165`).
3. `work_mem` 32 Mo et `jit` à `off` par `set_config(…, true)` dans le corps, jamais en clause `set`.
4. Recherche en collection : une lecture au lieu de deux.
5. `pending_trade_card_ids` par les échanges en attente, avec la barrière `offset 0` commentée.
6. `quiz_next` : jointure et 20 000 lignes au plus ; **garder `set statement_timeout = '60s'`** (posé en `1960`).
7. Le rang par l'échelle, ci-dessus.
8. `profile_collection` : un regroupement au lieu de six comptes.
9. `collection_filter` « sans étiquette » : `not in (…)`, haché une fois. Page 100 d'une baleine : plus de 20 s → 0,1 s.

- [ ] **Step 1: Tests rouges** `55_m8_reads.test.sql` : (a) l'`explain` du filtre « sans étiquette » contient `hashed SubPlan` et pas `Anti Join` ; (b) `quiz_next` sur plus de 20 000 candidates laisse 20 000 lignes et rend les mieux placées ; (c) les deux index existent ; (d) **égalité stricte** avec l'ancienne requête, recopiée dans le test : catalogue (recherche, manquantes, chaque rareté, pages 0, 1, dernière ; joueur vide, joueur qui a tout), collection (tri, étiquette, sans étiquette, recherche), profil ; (e) `leaderboard_value` et `steps` donnent à chaque joueur du jeu le rang de `leaderboard_me`, sur les six tableaux.
- [ ] **Step 2: Tests rouges** `lib/leaderboard-cache.test.ts` : égalité de valeurs, entre deux paliers, au-dessus du premier, sous le dernier, à zéro ; `steps` absent de la réponse ; semaine passée relue hors cache.
- [ ] **Step 3: La migration et le TypeScript.** `npm run test:db` vert, contrat vert ; ancien `playerBoardCall` (`git show 7b2297c:lib/leaderboard-cache.ts`) vert sur la nouvelle base.
- [ ] **Step 4: La preuve au volume complet** (2,6 M de cartes, 6 M de copies, cluster à soi au-dessus du port 54400, PG16, `fsync=on`) : `mesures.sh` avant et après ; **300 mots tirés de `pg_stats.histogram_bounds`, maximum sous 250 ms**. Au-dessus de 250 ms de p95, seules restent, consignées : manquantes page 1 000, « martin » page 100, page entière des succès d'une baleine. Le tableau va dans le rapport de tâche.
- [ ] **Step 5: Commit** `perf(wm): lectures à grande échelle`.

### Task 3: Une limite de débit sur les lectures

Demandée par D:349 (« WAF Vercel par IP, si le plan le permet ») et par D §9.2 (« Bot qui déborde : 429 en < 5 ms »). Aucune lecture n'en a : des bots à 150 req/s font passer le p95 des autres joueurs de 34 ms à 2,6 s (BAN §4.4). Écart consigné : **par joueur et par instance**, dans l'application, au lieu de par IP au pare-feu.

**Files:** Create `lib/read-limit.ts`, `lib/read-limit.test.ts` ; Modify `lib/route.ts:108-115`, `lib/route.test.ts`, `parity/allowed-diffs.ts` si l'écart est observable au sens de D:696.

**Interfaces:**
- Produces: `readLimited(uid: string, pathname: string, now?: number): HttpError | null`. Seau à jetons par joueur, deux seaux comptés à part, moyennes de D:349 : `/api/marketplace*` 30 d'avance puis 2 par seconde (120 par minute) ; tout autre chemin 150 d'avance puis 10 par seconde (600 par minute). Une fenêtre fixe laisserait passer 18 s de rafale chaque minute (REL §2.3).
- Refus : 429, corps `{error, message}` = « Le site demande de ralentir », `retry_after` et `retryAfter` = secondes entières jusqu'au prochain jeton, au moins 1.
- Mémoire bornée : un joueur dont le seau est plein depuis longtemps est oublié. `shortcut: par instance, un robot réparti sur N instances a N fois la limite ; règle WAF par IP quand le plan le permet`.
- Appel : `route()`, GET et HEAD connectés, **après** `getClaims()` et **avant** `accessDenied()` (aucun appel à la base pour un refus).

- [ ] **Step 1: Tests rouges** `read-limit.test.ts` : 30 lectures du marché passent, la 31e est refusée, admise 500 ms après ; deux joueurs indépendants ; les deux seaux indépendants ; 151e autre lecture refusée ; après une heure et 10 000 joueurs, la mémoire est rendue. `route.test.ts` : un GET refusé n'appelle ni `accessDenied` ni la RPC et porte `Retry-After` ; un POST n'est jamais compté.
- [ ] **Step 2: Le code.** Chercher d'abord un corps 429 déjà écrit en TypeScript.
- [ ] **Step 3: Ce que voit le joueur** : compter les lectures que lance chaque écran à l'ouverture et par minute (marché, détail d'une enchère dans les 2 dernières minutes, collection feuilletée vite, plusieurs onglets) ; la réserve doit couvrir au moins trois ouvertures d'affilée de l'écran le plus bavard, sinon relever la réserve et l'écrire. Chaque lecture périodique garde l'affichage en place sur un 429 et reprend seule ; un écran qui perdrait son contenu se corrige dans la lecture partagée, avec sa spec E2E.
- [ ] **Step 4:** contrat et E2E complets verts, sans aucun 429 parasite (compté dans les journaux du banc). **Commit** `feat(api): limite de débit des lectures par joueur`.

### Task 4: `/admin/health`

**Files:** Create `supabase/migrations/2560_wm_staff_health.sql`, `app/api/admin/health/route.ts`, `app/(game)/admin/health/page.tsx` et son client ; Modify `app/(game)/admin/dashboard-client.tsx:168-181` (section « Santé » sortie en composant partagé), `components/admin/AdminNav.tsx`, `contract/spec/admin.ts`, `e2e/admin-tools.spec.ts`, `e2e/a11y.spec.ts` (`READY`). Test SQL `supabase/tests/57_staff_health.test.sql`. Lire DEM §1.

**Interfaces:**
- Produces: `wm.staff_health(p_uid uuid) returns jsonb` = `wm.health()` + `jobs: [{name, active, last_at, last_status}]`, `catalog_at`, `invariants` (résultat de `wm.check_invariants()`), `db_bytes`. Premier appel : la garde de staff des autres `wm.staff_*`. `cron.*` lu par `execute` sous `to_regclass`, comme `wm.health()` (`1940:59-101`) ; sans pg_cron, `jobs` = `[]`.
- `wm.health()` et `/api/health` ne changent pas : leur JSON est public, ni la taille de la base ni les noms des tâches n'ont à en sortir.

- [ ] **Step 1: Test SQL rouge** : non-staff → même refus que `wm.staff_dashboard` ; staff → toutes les clés ; un invariant cassé dans la transaction du test ressort dans `invariants`.
- [ ] **Step 2: Migration, route, contrat** (`contract/spec/admin.ts` : refus d'un non-staff, forme pour un staff).
- [ ] **Step 3: La page**, avec les composants admin existants : une ligne par tâche (nom, dernier passage, état), âge du catalogue, « Aucun écart » ou la liste des écarts, taille de la base. Une tâche inactive ou en échec est signalée par le texte, pas par la seule couleur. Un `settle_lag_s` négatif s'affiche « à l'instant ».
- [ ] **Step 4: E2E** : page ouverte par un staff, atteinte depuis la navigation ; axe sans violation sérieuse à 1280 et 360 px, sans défilement horizontal.
- [ ] **Step 5: Commit** `feat(admin): page Santé`.

Écart à D:646 consigné : pas de bouton « Réinitialiser la démo » ni de `DEMO_MODE` ; `wm_demo.seed()` (Task 10) le remplace. Retirer `DEMO_MODE` de `.env.example`.

### Task 5: Un banc qui ne mesure pas ses propres jetons

**Files:** Modify `contract/harness.ts` (passerelle `:195-205`, `startBackend`, `startNext`). Lire BAN §4.1 et §3.5.

**Interfaces:**
- La passerelle garde le jeton signé de chaque rôle et le refait quand il lui reste moins de 5 min (elle en signait un par requête : 16 ms de vérification à chaque fois dans PostgREST).
- `startBackend()` pose `PGRST_JWT_CACHE_MAX_LIFETIME=3600` ; tout `PGRST_*` de l'environnement reste transmis.
- `startNext(name, backend, port?)` : port libre au choix pour des processus en plus ; `--keepAliveTimeout 70000` (lire `node_modules/next/dist/docs/`, `next start`).

- [ ] **Step 1: Test rouge** : deux requêtes à la clé secrète portent le même `Authorization` ; une clé utilisateur passe telle quelle.
- [ ] **Step 2: Le code**, puis contrat et E2E complets verts.
- [ ] **Step 3: Mesure** avant et après, `/api/health` sur un processus, 30 s : consignée dans le rapport.
- [ ] **Step 4: Commit** `test(banc): jetons gardés par la passerelle et par PostgREST`.

### Task 6: Le jeu de charge

**Files:** Create `load/seed.sql`, à partir de `.superpowers/sdd/m8-reperage/sql/seed.sql` et `prep.sql` (LEN).

**Interfaces:** `psql -v cards=… -v players=… -v copies=… -v whales=… -v whale_copies=… -v active=… -f load/seed.sql` ; volumes par défaut de D:853, avec 2,61 M de cartes **chargées** (décompte de décembre par rareté ; 5 % des titres générés sont en double, donc en demander ≈ 2,75 M). Même garde `wm_test` que `load/bench/setup.sql`. Fin : `vacuum analyze`, puis `wm.check_invariants()` = `[]` sinon erreur. Fonction `bench.uid(n)` pour nommer un joueur.

- [ ] **Step 1: Reprendre les deux fichiers en un**, sans ce que la mesure seule demandait ; les commentaires disent le pourquoi.
- [ ] **Step 2: Deux chargements au banc** : `players=30000 copies=1200000 cards=260000` en moins de 5 min ; volumes par défaut mesurés une fois (durée, taille), `count(*)` des cartes entre 2,55 et 2,65 M.
- [ ] **Step 3: Commit** `test(charge): jeu de données`.

### Task 7: Les scénarios et leur verdict

**Files:** Create `load/k6.js`, `load/run.ts`, `load/run.test.ts` ; Modify `load/bench/run.sh:12-14` (accepter `DATABASE_URL`). Lire BAN §2, §3, §5, §7 en entier.

**Interfaces:**
- `node load/run.ts <s1|s2|s3|s4|s5|s6|s7> [--court]` : base (`startBackend`), `load/seed.sql`, 3 `next` (`startNext`), 30 000 cookies (`authCookie`), calibration (10 s de `pgbench` sur `open_pack`), tir, relevés, verdict. `--court` : 10 s par palier et un petit jeu, pour les essais et la CI locale. S5 appelle `load/bench/run.sh`.
- Relevés : succès métier **comptés en base** ; masse monétaire et interblocages avant et après ; p95 par RPC lu dans le journal échantillonné de PostgreSQL (`log_min_duration_sample`, BAN §3.6 ; **jamais** `Server-Timing`, qui ne compte que du temps CPU) ; appels par seconde de `pg_stat_statements` ; `/metrics` de PostgREST chaque seconde ; CPU par processus ; `check_invariants()`. Règlement des enchères échues toutes les 10 s (pg_cron absent).
- Sortie : `load/resultats/<scénario>.json` (ignoré par git) et un tableau Markdown sur la sortie standard, avec la ligne « Ne prouve pas ». Code non nul si un critère est manqué, si k6 a des `dropped_iterations`, si un invariant ou la masse bouge, ou s'il y a un interblocage.
- Critères : tableau de BAN §5, écrit dans `load/run.ts` comme seule source, **avant** le premier tir. Hors de portée du runner, écrits d'avance « non prouvés » : S1 à 1 000/s sous 15 ms, S2 à 3 000 req/s, S6 à 25 000 joueurs, S7 à 200 robots.
- S1 : plafonds et stock ouverts (dit dans le résultat), joueurs à tour de rôle, sinon 12 % des ouvertures tombent sur un stock vide. S2 : au moins 300 joueurs différents, sinon le tir mesure la limite de la Task 3. S6 : le mélange de D §9.1, plus batailles, guildes, classements et contrôle d'accès (S, C15 et M6a). S7 : limites **livrées** de la Task 3, un processus `next`, 40 robots à 400 lectures par minute lancés 90 s avant la mesure, 3 alternances calme et charge.
- Le journal de PostgreSQL se lit par la commande `PG_LOGS` : `docker logs <service>` en CI, le fichier du cluster au banc.

- [ ] **Step 1: Test rouge** de la partie pure de `run.ts` (percentiles d'un journal PostgreSQL, lecture de `/metrics`, verdict à partir d'un relevé).
- [ ] **Step 2: Un scénario après l'autre**, chacun essayé en `--court`.
- [ ] **Step 3: Pannes provoquées** : un solde modifié à la main, un seuil impossible, un débit inatteignable, tous les joueurs refusés (403) → sortie non nulle chaque fois, message lisible.
- [ ] **Step 4: Commit** `test(charge): scénarios S1 à S7`.

### Task 8: `load.yml`

**Files:** Create `.github/workflows/load.yml`. Lire BAN §1, `ci.yml:36-75`.

**Interfaces:** `workflow_dispatch` (entrée `scenarios`, défaut tous), plus un `push` limité à la branche de travail et à ce fichier : GitHub ne lance à la main qu'un fichier déjà connu (M2-8) ; ce `push` est **retiré avant la fusion** ; matrice d'un job par scénario, `fail-fast: false`, `timeout-minutes: 90` ; `postgres:17` avec `pg_stat_statements` préchargé et `--shm-size=1g` ; k6 épinglé par SHA-256 ; `contents: read`, **aucun secret** ; tableau dans `$GITHUB_STEP_SUMMARY`, JSON en artefact 30 jours.

- [ ] **Step 1: Le workflow**, mêmes étapes de préparation que `ci.yml` (ancres YAML par fichier : les recopier est ici inévitable, rester au minimum).
- [ ] **Step 2: Contrôle local** : `npx --yes` interdit ; relire l'expression de la matrice, et jouer chaque ligne `run:` au banc avec `--court`.
- [ ] **Step 3: Commit** `ci(charge): tirs S1 à S7 à la demande`. Le premier run est lancé par le contrôleur (Task 13).

### Task 9: Le catalogue complet dans le PostgreSQL du runner

**Files:** Modify `.github/workflows/catalog.yml` ; Create `load/catalog.sql`. Lire CAT §3, §8 (C1) et §9.

**Interfaces:** celles de CAT C1 : `target: runner` saute `wikidata`, `commons`, `compute` et `load` ; job `runner` sans aucun secret, URL locale écrite en dur, `postgres:17`, `--shm-size=1g`, 120 min. `load/catalog.sql` : garde `wm_test`, tailles, pool, invariants, lectures chronométrées avec leur plan.

- [ ] **Step 1: Le job et le fichier SQL** ; `load/catalog.sql` joué au banc sur le jeu de la Task 6.
- [ ] **Step 2: Commit** `ci(catalogue): cible runner, catalogue complet sans la démo`.
- [ ] **Step 3 (contrôleur): essai** `sample`, `sample_rate` 0,01, puis `full`. Jamais entre le 3 janvier 05:00 UTC et la fin du passage planifié (même groupe `catalog`).

**Critère :** run vert, 2,6 M de cartes au pool, `inserted` + `conflicts` = `cards`, second passage `unchanged` = total, invariants `[]`, `wm.catalog_runs` de la démo inchangé.

### Task 10: Le jeu de démo

**Files:** Create `demo/jeu.sql`, `demo/retrait.sql`, `supabase/tests/56_demo.test.sh` ; Modify `scripts/check-dml.ts` (dossier `demo/`). Lire DEM §3 à §6 et les pièges ; prototype : `/tmp/claude-0/s/584521292111/scratchpad/demo.sql` et `clear-fn.sql`.

**Interfaces:**
- Schéma `wm_demo`, jamais dans une migration ni dans un `deploy-*.sql` : `wm_demo.players(user_id, ord)`, `procedure wm_demo.seed()` (premier remplissage, entretien et remise en état : la même, rejouable), `wm_demo.clear() returns jsonb`, table `wm_demo.runs` (date, comptes d'objets, erreurs ; 200 lignes gardées). Job pg_cron `wm-demo`, `*/10 * * * *`, `call wm_demo.seed()`, posé seulement si pg_cron est là.
- **Un `commit` après chaque action** : d'un seul tenant, un passage accumule des verrous sans ordre et s'interbloque avec de vrais joueurs (REL §2.4, reproduit). La démo exécute les jobs par connexion ordinaire (`cron.use_background_workers` = off), qui admet `commit` dans une procédure.
- `demo/jeu.sql` ne fait que créer les objets et poser le job (la requête du tableau de bord s'arrête à 60 s) ; il rend l'adresse du compte présenté et la ligne à lancer pour lui donner un mot de passe. **Aucun mot de passe dans le dépôt.**
- Contenu : 12 comptes `Demo_…` en `@demo.invalid`, bio « Compte de démonstration. » ; `Demo_Phare` est le compte présenté, avec ventes, mises, échanges reçus et envoyés, défi reçu, succès à réclamer, vitrine pleine, avatar. 2 guildes, 24 ventes vivantes, 60 à 150 cartes par compte.
- Fonctions `wm.*` partout ; seules écritures directes : `auth.users`, et ce que le prototype a prouvé impossible autrement, une ligne de commentaire par cas.
- Préférences : cartes **avec image**, puis avec une banque de quiz ; decks pris dans les banques.
- **Jamais un vrai compte** : la fonction n'agit que pour `wm_demo.players` ; aucune mise quand un vrai joueur mène ; aucune demande d'ami, aucun message, aucun échange, aucun défi vers un compte hors registre ; un pseudo de démo déjà pris hors registre lève une erreur avant toute écriture.
- Erreurs d'une étape : écrites dans `wm_demo.runs` avec l'étape et le message ; jamais avalées.
- `clear()` : `wm.account_delete` pour les 12, rien d'autre. La cascade sur `auth.users` effacerait les messages et amitiés d'un vrai joueur (REL §2.4, reproduit). Prix : 12 comptes « Joueur supprimé ».

- [ ] **Step 1: Test rouge** `56_demo.test.sh` (la suite SQL joue chaque test dans une transaction ; celui-ci a besoin de commits) : deux `call seed()` de suite → mêmes comptes d'objets, invariants `[]` ; 7 jours simulés, lundi compris → au moins 20 ventes vivantes à chaque passage, 0 erreur non expliquée ; un vrai joueur mène une vente de démo → `seed()` ne surenchérit pas ; empreinte de toutes les lignes d'un vrai compte identique avant et après `seed()` ; un vrai joueur ami d'un compte de démo, auteur d'un message, acheteur d'une carte → tout est encore là après `clear()`, invariants `[]`, et `seed()` refonctionne ensuite ; pseudo pris → erreur et rien d'écrit ; 25 s de mises de 6 clients pendant des passages en boucle → `pg_stat_database.deadlocks` inchangé et aucun refus technique côté joueurs.
- [ ] **Step 2: Le code.**
- [ ] **Step 3: À l'écran** : banc rempli par `seed()`, connexion avec `Demo_Phare`, captures à 1280 et 390 px de `/pulls`, `/collection`, `/marketplace`, `/trades`, `/friends`, `/dms`, `/guild`, `/battle`, `/leaderboard`, `/achievements`, `/profile`, regardées une par une ; chaque écran vide ou pauvre est corrigé dans le jeu.
- [ ] **Step 4: Commit** `feat(demo): comptes de démonstration vivants`.

### Task 11: La santé surveille la porte et l'argent

**Files:** Modify `.github/workflows/health.yml`. Lire DEM §7.

- [ ] **Step 1: Étapes ajoutées**, une requête à la fois : `/` → 307 vers `/gate`, `x-robots-tag` contient `noindex` ; `/api/cards` → 401 ; `/robots.txt` contient `Disallow: /` ; RPC `check_invariants` = `[]` avec `Content-Profile: wm` et le secret déjà utilisé par `quiz-bank.yml`. L'issue ouverte nomme le contrôle fautif.
- [ ] **Step 2: Chaque contrôle échoue** sur une réponse fausse : essai local des `grep` et `jq` avec un fichier faux, sorties dans le rapport. Le secret n'apparaît dans aucun journal.
- [ ] **Step 3: Commit** `ci(santé): porte, noindex et invariants`.

### Task 12: Chaque page et chaque route, en ligne

**Files:** Create `playwright.demo.config.ts`, `e2e/demo/entree.ts`, `e2e/demo/pages.spec.ts`, `e2e/demo/routes.spec.ts`, `.github/workflows/demo.yml` ; Modify `e2e/a11y.spec.ts` (`READY` et `PUBLIC` sortis dans un module partagé), `migration/smoke.ts` (`connecte` exportée). Lire DEM §7.

**Interfaces:**
- Entrée : formulaire `/gate` avec `DEMO_GATE_PASSWORD`, puis session d'un compte de `wm_demo.players` par `connecte` (aucun mot de passe de compte). `workers: 1`, `trace: 'off'` (une trace garderait les jetons).
- `pages.spec.ts` : les pages de R §2, publiques et connectées, marqueur « prête » atteint, aucune réponse 5xx, aucune erreur de console. Les pages `/admin` ne sont pas dans R §2 : elles restent prouvées au banc.
- `routes.spec.ts` : une table `clé de route → appel` pour les 90 routes de R §3, fermée par `uncovered()` (`lib/contract.ts`) ; statut attendu pour chacune, refus documentés compris ; écritures **entre comptes de démo seulement**, en allers-retours ; `check_invariants()` = `[]` à la fin.
- Les deux specs passent d'abord **au banc** (jeu de la Task 10, serveur avec porte), puis en ligne par `demo.yml` (`workflow_dispatch` ; même `push` provisoire que la Task 8, retiré avant la fusion).
- Un défi `x-vercel-mitigated` s'annonce comme tel dans l'échec, jamais comme une page cassée.

- [ ] **Step 1: Pages au banc. Step 2: Routes au banc**, 90 clés sur 90. **Step 3: `demo.yml`**, secrets `DEMO_GATE_PASSWORD` et ceux de `quiz-bank.yml`, artefact du rapport sans trace. **Step 4: Commit** `test(demo): chaque page et chaque route du site en ligne`.

### Task 13 (contrôleur): Tirs, corrections, rapport

- [ ] CI complète du tronc verte ; `load.yml` lancé, 7 scénarios ; `catalog.yml` `full` / `runner`.
- [ ] Un critère manqué : cause trouvée, corrigée dans la tâche qui la porte, tir rejoué. Un critère que le runner ne peut pas atteindre est **écrit comme tel**, sans le baisser après coup.
- [ ] `docs/charge.md` : méthode, machine, tableau par scénario (cible de D §9.2, mesuré, « ne prouve pas », numéro de run), catalogue complet, corrections avec avant et après. Le chapeau dit : mesuré dans un runner GitHub de 4 cœurs que se partagent le générateur, l'application et la base ; indicatif, ni la capacité ni la latence de l'infrastructure réelle.
- [ ] Matrice de parité et répétition de bascule rejouées (`parity/matrix.ts`, `npm run test:migration`), jointes au rapport.
- [ ] Section M8 de S : chaque ligne « fait » (commit) ou « laissé, parce que ». Écarts écrits : pas de passe de fumée de 10 min sur la démo (D:854), pas de `supabase inspect db` (D:1063), pas de bouton de remise à zéro (D:646), export d'un compte de plus de 15 000 copies (44 Mo à 100 000), limite des lectures par joueur (D:349).
- [ ] D §9.6, §10.5 et S à jour (2,61 M de cartes, 3,4 à 3,5 Go, gonflement unique, règles de l'offre gratuite : CAT §5.4).

### Task 14 (contrôleur): Livraison

- [ ] Revue finale de la branche, corrections, CI verte.
- [ ] Taille de la démo relue ; `deploy-m8.sql` par `scripts/make-deploy.sh`, répété par `scripts/rehearse-deploy.sh` ; index lourds créés hors transaction si la répétition montre un verrou long.
- [ ] L'utilisateur lance `deploy-m8.sql`, puis `demo/jeu.sql` ; contrôles en lecture seule ; fusion dans `develop` sur son ordre ; Vercel et `health.yml` verts.
- [ ] Le jeu de démo est posé **après** le passage du 3 janvier, ou la taille est relue entre les deux.
- [ ] `demo.yml` sur le site publié ; `health.yml` vert 7 jours de suite recompté ; H et V à jour.
