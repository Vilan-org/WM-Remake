# M7 — Kit de migration et parité : plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rendre la bascule jouable et prouvée sans l'exploitant : un kit de migration (options A et B) répété sur une base synthétique qui contient chaque piège connu, avec rapprochement identique, 0 violation et durées mesurées ; un rapport de parité qui dit exactement ce qui est conforme, inféré, admis ou jamais comparé à l'original ; et les derniers défauts réels corrigés.

**Architecture:**
- **Un seul exécuteur de bascule** : `migration/cutover.sh <étape>`. Le RUNBOOK cite ses étapes, la répétition (`migration/rehearse.sh`) joue **les mêmes commandes** : ce qui est répété est ce qui sera lancé.
- **Un seul inventaire de catalogue** : `migration/schema-diff.sql` sert à la porte de fidélité, à la répétition des bascules et à celle des `deploy-*.sql`.
- **Un seul générateur de déploiement** : les scripts du M6c (hors dépôt) deviennent `scripts/make-deploy.sh` et `scripts/rehearse-deploy.sh`.
- **Rapprochement sans liste blanche** : `reconcile.sql` recompose la forme de l'original (copies en séquestre et leurs liens, soldes réservés) avant de hacher ; la comparaison exige alors l'égalité stricte.
- **Parité** : trois tableaux typés (`parity/allowed-diffs.ts`, `parity/proofs.ts`, les `RouteSpec`) produisent `docs/parity.md` ; un comparateur de formes attend l'original.

**Tech Stack:** celle du M6c, relevée le 2026-12-23 sur `9a4d676` : next 16.4.6, react 19.3.1, typescript 5.9.3, @supabase/supabase-js 2.118.0, zod 4.6.7, vitest 5.0.5, @playwright/test 1.64.1, stripe 23.1.0, PostgREST v12.2.3, GoTrue v2.197.0, PostgreSQL 16 au banc et 17 en CI, bash, psql. **Aucune dépendance ajoutée.**

**Spec:** `docs/superpowers/specs/2026-10-18-*-rebuild-design.md` (un seul fichier y répond ; nom non recopié, dépôt public), cité D:ligne. Jalon : D:1086. Aussi : R = `docs/rea-recap.md`, S = `docs/suivi.md`, H = `docs/superpowers/HANDOFF.md`, DG = `docs/decisions-graphify.md`, P6c = le plan du M6c. « `2500:216` » = `supabase/migrations/2500_*.sql`, ligne 216. Lignes relevées sur `9a4d676` : les relire avant d'éditer.

**Repérages (non versionnés, à lire par la tâche citée) :** `.superpowers/sdd/m7-reperage/migration.md` (MIG), `parite.md` (PAR), `restes.md` (RES).

---

## Critères de sortie (D:1086) : qui les prouve

| Critère de « Terminé quand » | Prouvé au M7 sans personne | Attend l'exploitant ou l'utilisateur |
|---|---|---|
| Couverture du recap à 100 % | Task 4 (barrière honnête) ; déjà 90/90 | — |
| Rapport de parité : suite complète sur la nouvelle app | Tasks 10 et 11 (`docs/parity.md`), Task 15 (suite complète) | — |
| Rapport de parité : pages publiques, ancien contre nouveau | Task 12 : outil écrit et répété sur notre app | **Ouvert** : le passage sur l'original (décision 6) |
| Répétition A sur synthétique : rapprochement identique, 0 violation, durée mesurée | Tasks 5 à 9 | — |
| Répétition B, mêmes preuves | Task 9 | — |
| Répétition sur DUMP-S dès réception | Task 14 : procédure écrite, commandes répétées sur le dump du miroir | **Ouvert** : le dump |

Périmètre de D:1086 : specs et sélecteurs (Task 4) ; `parity.yml`, REA et diff HAR (Task 12, écarts dits) ; écarts admis (Task 10) ; matrice (Task 11) ; `schema-diff` (Task 1), `reconcile` et diff (Task 6), `synth.sql` (Task 5) ; `smoke.ts`, `stripe-backfill.ts` (Task 13) ; `rollback-escrow.sql` (Task 8) ; `RUNBOOK.md` (Task 14).

**Une case ouverte reste ouverte.** Aucune tâche n'écrit « comparé à l'original », « répété sur DUMP-S » ni « durée réelle de la fenêtre » tant que ce n'est pas arrivé : la matrice affiche `0 route comparée à l'original`.

## Global Constraints

- **U1. Documentation à jour** : lire la documentation de la version installée avant toute API. Next → `node_modules/next/dist/docs/` (`AGENTS.md`) ; Supabase, GoTrue, Playwright, Stripe → Context7, sinon la source de la version épinglée ; PostgreSQL → postgresql.org/docs/17 ; navigateur → MDN ou W3C.
- **U2. Jamais deux fois le même code** : chercher par `grep` avant d'écrire ; étendre l'existant. La revue de chaque tâche cherche les doublons.
- **La plus petite solution complète.** Une étape dont le comportement dépend de l'original et qui n'est pas connaissable n'est pas inventée : elle a sa ligne dans « Ce qui attend l'exploitant ».
- **Interdits du jalon** : aucune requête vers le site d'origine (C34, D:158) ; aucune écriture sur la démo hors de la Task 15, faite par l'utilisateur ; aucun HAR, dump ou inventaire réel commité ou téléversé.
- **Règles des plans M0 à M6c en vigueur** (P6c, « Global Constraints ») : fonctions `wm.*` en `security definer`, `set search_path = ''`, `EXECUTE` à `service_role` seul ; migrations idempotentes, expand-only, PG16 et PG17, en-tête `ADDITIVE`, cinq lignes `revoke`/`grant` finales de `1000_wm_core.sql:173-177` ; tout `DELETE`/`UPDATE` d'une migration garde un `WHERE` (`scripts/check-dml.ts`) ; « tu », apostrophe ASCII, thème sombre ; aucun chemin de code réservé aux tests ; `check_invariants()` = `'[]'` après tout test qui touche l'argent ou les copies.
- **Règle R-num** : numéro = premier libre par pas de 10 après le plus grand sous 9000, soit **`2540`** aujourd'hui (`2530` est le dernier). Une seule migration au M7. Une correction ultérieure prend `2550`, elle ne retouche pas un numéro livré. Une fonction redéfinie reprend le corps entier de sa dernière définition : `grep -n "function wm.<nom>(" supabase/migrations/*.sql | tail -1`.
- **Prérequis de livraison** : `deploy-m6c.sql` lancé et M6c fusionné dans `develop` (H, étape 22). D'ici là, la base de comparaison des scripts de déploiement est `9a4d676`, passée en argument.
- **Banc partagé** : `flock /tmp/wm-banc.lock <commande>` pour tout ce qui monte le banc ou un cluster ; n'arrêter que ses propres processus.
- **Dépôt public** : ni marque ou domaine d'origine (écrire « l'original », lire la constante de `lib/brand.ts` dans le code), ni personne, ni secret, ni nom de modèle d'IA, ni donnée réelle ; dans le RUNBOOK, les identifiants de projet restent des variables.

## Review Focus

1. **Une enchère menée sans ligne de mise du meneur** (ou d'un autre montant) : le meneur dépassé ne serait pas remboursé (`1620:43-48`). Tasks 5 (le contrôle préalable refuse) et 7 (le rattrapage refuse aussi, sans rien écrire).
2. **Une étape de bascule interrompue puis relancée** : index `INVALID` accepté par `if not exists`, 51 succès remis par `2050` au rejeu, double ouverture du grand livre. Tasks 7 et 8.
3. **Des droits rendus incomplets au dégel**, ou une lecture cassée par le gel : droit de colonne sur `starred`, `EXECUTE` venu de `PUBLIC`, fonction appelée par une politique. Task 8.
4. **Le lien « Mot de passe oublié ? » ouvert sur un autre appareil, ou deux fois.** Task 3.
5. **Un appareil abonné aux notifications avec une ancienne clé** : « Activées » alors que rien n'arrive, puis « Activer » qui échoue. Task 3.
6. **`RESERVE` mal choisi** : invariants vides, masse égale, `GO`, puis de l'argent créé (ou débité deux fois) à la première surenchère. Aucun contrôle ne peut le voir : seule la preuve écrite du choix protège. Tasks 5, 7 et 14.
7. **Une vente ou une mise faite chez nous pendant ou après le retour arrière** : copie perdue pour l'ancienne app. Task 8.

## Fichiers

| Fichier | Rôle | Task |
|---|---|---|
| `migration/schema-diff.sql` | Inventaire trié du catalogue, une ligne par objet | 1 |
| `scripts/make-deploy.sh`, `scripts/rehearse-deploy.sh` | Générer et répéter un `deploy-*.sql` | 1 |
| `supabase/migrations/2540_wm_m7_fixes.sql`, `supabase/tests/54_m7_fixes.test.sql` | Restes côté base | 2 |
| `app/callback/route.ts`, `supabase/templates/recovery.html`, `forgot-form.tsx`, `Thread.tsx`, `lib/push-browser.ts`, `push-section.tsx` | Restes côté app | 3 |
| `contract/recap-coverage.ts`, `contract/spec/{rest,collection,guilds}.ts`, `e2e/selectors.spec.ts` | Barrière honnête | 4 |
| `migration/{cutover.sh,rehearse.sh,synth.sql,synth-traps.sql,preflight.sql,corrections.sql}`, option de `scripts/db-test.sh` | Base simulée, contrôle préalable, squelette | 5 |
| `migration/reconcile.sql`, `migration/reconcile-diff.ts` (+ `.test.ts`) | Empreinte et comparaison | 6 |
| `migration/backfill.sql`, `migration/escrow/{supprimee,marquee}.sql` | Rattrapages | 7 |
| `migration/freeze.sql`, `migration/rollback-escrow.sql` | Gel, dégel, retour | 8 |
| `.github/workflows/ci.yml`, `docs/verifications.md` | Répétitions en CI, durées | 9 |
| `parity/allowed-diffs.ts` | Écarts admis | 10 |
| `parity/proofs.ts`, `parity/matrix.ts`, `docs/parity.md` | Matrice | 11 |
| `parity/har-shape-diff.ts`, `parity/compare.ts`, `e2e/parity.spec.ts` | Comparaison avec l'original, prête | 12 |
| `migration/smoke.ts`, `migration/stripe-backfill.ts`, `contract/migration.test.ts` | Fumée, abonnements | 13 |
| `migration/RUNBOOK.md`, spec, `docs/suivi.md` | Procédure et corrections de D | 14 |

**Tailles** : petite = une séance courte, peu de fichiers ; moyenne = plusieurs fichiers ou un test long à écrire ; grande = plusieurs pièces liées ou beaucoup de cas. **Relecture** : deux relecteurs pour les Tasks 2, 7 et 8 (argent, copies, droits), un pour les autres.

**Ordre** : 1 → 2 ; 5 → 6 → 7 → 8 → 9 → 14 → 15 ; 10 → 11 et 10 → 12. Les Tasks 3, 4 et 13 sont indépendantes. Sur un seul arbre de travail, suivre les numéros.

---

### Task 1: Inventaire du catalogue et scripts de déploiement versionnés

**Taille :** moyenne

**Files:**
- Create: `migration/schema-diff.sql`, `scripts/make-deploy.sh`, `scripts/rehearse-deploy.sh`
- Sources à promouvoir (non versionnées) : `.superpowers/sdd/2026-12-06-m6c-interface-jeu/{make-deploy-m6c.sh,rehearse-m6c.sh}`

**Interfaces:**
- Produces: `psql "$URL" -XAtq -v schemas=public,wm -f migration/schema-diff.sql` → lignes `nature|objet|définition`, triées en `collate "C"`. Natures : `extension`, `type` (valeurs d'enum dans l'ordre), `colonne` (type, nullité, défaut), `contrainte`, `index` (définition et `valide`/`INVALIDE`), `vue`, `sequence`, `trigger` (fonction appelée ; tout trigger dont la table **ou** la fonction est dans `schemas`, plus tous ceux d'`auth.users` : `1100:103`, `2520:19`), `politique`, `rls`, `droit` (objet, colonne ou fonction ; bénéficiaire trié, `PUBLIC` compris), `fonction` (`md5(pg_get_functiondef)` sans `\r`), `job` (si `cron.job` existe), `bucket` (si `storage.buckets` existe).
- Produces: `bash scripts/make-deploy.sh <AAAAMMJJ> [base=origin/develop]` → le SQL sur la sortie standard. `bash scripts/rehearse-deploy.sh <fichier.sql> [base=origin/develop]` → sortie 0 si la base déployée égale une base neuve de `HEAD`.
- Consumes: `scripts/db-test.sh --setup-only`.

- [ ] **Step 1: Promouvoir `make-deploy`.** La liste vient du seul `git diff --name-only --diff-filter=A <base> HEAD -- supabase/migrations`, sans liste recopiée. Garder tous ses refus : ordre non lexical, migration livrée modifiée, migration différente de `HEAD`, `concurrently`, transaction imbriquée ; ajouter le refus d'une liste vide. Garder `lock_timeout`, les blocs `-- ===== nom.sql =====`, les lignes d'historique (`<date>%06d` à partir de 10001, `on conflict do nothing`), `notify pgrst`.
- [ ] **Step 2: Preuve par le fichier déjà livré** (le générateur a déjà un résultat attendu, `docs/verifications.md:488`).

```bash
diff <(bash scripts/make-deploy.sh 20261206 0896352 | tail -n +2) \
     <(tail -n +2 .superpowers/sdd/2026-12-06-m6c-interface-jeu/deploy-m6c.sql) && echo IDENTIQUE
```

Attendu : `IDENTIQUE` (la première ligne porte le nom et le commit). À faire avant la Task 2, qui allonge la liste.

- [ ] **Step 3: `schema-diff.sql`.** Lecture seule, sur `pg_catalog`. `select set_config('search_path', '', false)` d'abord : deux bases au `search_path` différent rendent le même texte.
- [ ] **Step 4: Promouvoir `rehearse`** : ses six requêtes de catalogue embarquées (`fns`, `cols`, `idx`, `trg`, `con`, `acl`) sont remplacées par `schema-diff.sql` ; `wm.config` garde sa comparaison, ce sont des données. Garder : deux clusters privés, deux passes, suite SQL sur la base déployée, `check_invariants()`.
- [ ] **Step 5: Lancer sur le M6c.** `flock /tmp/wm-banc.lock bash scripts/rehearse-deploy.sh .superpowers/sdd/2026-12-06-m6c-interface-jeu/deploy-m6c.sql 0896352` → deux `COMMIT`, 0 ligne d'écart, invariants `[]`, tous les tests SQL verts. Puis, dans une copie du fichier, altérer une fonction → sortie 1 et la ligne `fonction|wm.<nom>…` ; altérer le trigger de `2520` → une ligne `trigger|auth.users…`.
- [ ] **Step 6: Commit** — `feat(ops): génération et répétition des déploiements versionnées, un seul inventaire de catalogue`

---

### Task 2: Restes côté base — migration 2540 et `deploy-m7.sql`

**Taille :** moyenne

**Files:**
- Create: `supabase/migrations/2540_wm_m7_fixes.sql`, `supabase/tests/54_m7_fixes.test.sql`
- Modify: `supabase/tests/27_market.test.sql:906` (`counts.bidding`), `supabase/tests/40_stripe.test.sql:239` (« aucune écriture »), `contract/spec/market.ts:488`, `contract/spec/stripe.ts`, `contract/spec/guilds.ts`
- Create (non versionné) : `.superpowers/sdd/2026-12-23-m7-migration-parite/deploy-m7.sql`

**Interfaces:**
- Consumes: `wm.rate_take(p_uid uuid, p_kind text)` (`2490:77`, à appeler sous `wm.lock_user`), `wm.notify_guild(…)`, `scripts/make-deploy.sh` (Task 1).
- Produces: mêmes signatures et mêmes réponses pour `wm.market_mine_lists(uuid, int)`, `wm.stripe_checkout_prepare(uuid, text)`, `wm.stripe_portal_prepare(uuid)`, `wm.guild_invite(uuid, uuid, text)`, `wm.check_invariants()` ; clés `stripe_checkout` et `stripe_portal` dans `wm.config.rate_limits`.

| Reste | Aujourd'hui | Règle neuve |
|---|---|---|
| Pastille « Mes enchères n » (S:172) | compte toutes mes enchères, finies comprises (`2460:44`) | seulement celles de statut `active` ; la liste ne change pas |
| Limite par joueur sur Checkout et Portail (S:256) | aucune | 10 par heure et 30 par heure ; 429 « Le site demande de ralentir » avec `Retry-After` |
| Invitation de guilde répétée (S:169) | notifie à chaque appel (`2010:91-93`) | même inviteur, même joueur, moins d'une heure : `{ok: true}` sans notification, `created_at` gardé |
| `trade_money` (S:584) | ne voit que la somme par référence | une ligne `trade:<id>` d'un échange non accepté est une violation `{check: 'trade_money', ref, user_id}` |

- [ ] **Step 1: Tests SQL rouges** dans `54_m7_fixes.test.sql` (aides de `28_trades`, `34_guilds`, `40_stripe`) :
  - `« Mes enchères » : en cours seulement` — un joueur qui mise sur quatre enchères (en tête, surenchéri, gagnée, perdue) : `counts.bidding = 2`, liste `bidding` de longueur 4, pages 1 et 2 d'accord.
  - `Checkout : dix demandes, la onzième en 429` — `retry_after >= 1` ; un autre joueur n'est pas touché ; la fenêtre passée, la demande repasse.
  - `Portail : trente demandes, joueur suspendu servi` — un suspendu obtient `customer_id` ; la 31e en 429.
  - `rate_limits : valeurs réglées gardées` — `contact.count` mis à 7 avant le rejeu de `2540` vaut 7 après ; les deux clés neuves existent.
  - `invitation répétée` — A invite B deux fois : une notification, `created_at` inchangé ; un autre membre invite : deuxième notification ; ligne vieillie de 61 min : A notifie de nouveau.
  - `trade_money` — deux lignes de somme nulle sur un échange `pending` : deux violations ; sur un échange accepté : `[]`.
  - `verrous` — `tests.lock_timeout_violations(array['stripe_checkout_prepare','stripe_portal_prepare'])` est nul.
- [ ] **Step 2: Lancer** — `flock /tmp/wm-banc.lock npm run test:db` → `FAIL 54_m7_fixes.test.sql`.
- [ ] **Step 3: Écrire `2540`.** Corps entiers repris. Dans les deux fonctions Stripe, `lock_timeout` 2 s, `wm.lock_user`, puis `wm.rate_take` **après** les refus sans verrou. Les clés s'ajoutent par `update wm.config set value = '<les deux défauts>'::jsonb || value where key = 'rate_limits'` : le `on conflict do nothing` de `2490:12-15` ne les poserait pas.
- [ ] **Step 4: Mesurer `quest_money`** (S:210) sur un cluster privé : 2 000 joueurs, 90 jours, trois objectifs, tous réclamés. Relever la durée de `check_invariants()` et son coût estimé. Au-delà de 2 s : remplacer les deux `not exists` par un `full join` sur `(user_id, ref)`, en gardant les deux formes de violation testées (`45_quests.test.sql:303`, `:311`). Sinon, écrire la mesure dans le `shortcut:`.
- [ ] **Step 5: Rejeux et attentes existantes.** Tout test qui rejoue par `\ir` une migration d'où vient une des cinq fonctions rejoue `2540` ensuite. `27_market` : `"bidding":2`. `contract/spec/market.ts:488` : `bidding: 1` puis la valeur qui suit la surenchère. Contrat : `POST /api/stripe/checkout` onzième → 429 et `Retry-After` ; `POST /api/guilds/invite` répété → 200, une notification.
- [ ] **Step 6: Lancer** — `test:db`, puis `npx vitest run --config vitest.contract.config.ts -t "stripe|marketplace|guilds"` → verts.
- [ ] **Step 7: Générer et répéter.** `bash scripts/make-deploy.sh 20261223 <base> > …/deploy-m7.sql`, puis `scripts/rehearse-deploy.sh …/deploy-m7.sql <base>` → 0 écart, `[]`. **Toute retouche de `2540` relance cette étape.**
- [ ] **Step 8: Commit** — `fix(m7): enchères en cours comptées, limites du paiement, invitations répétées, trade_money plus strict`

---

### Task 3: Restes côté app — lien de mot de passe, focus, messages, notifications

**Taille :** moyenne

**Files:**
- Modify: `app/callback/route.ts`, `supabase/templates/recovery.html`, `app/(public)/(site)/forgot-password/forgot-form.tsx:32-51`, `components/dms/Thread.tsx` (nettoyage de l'effet, vers `:168-175`), `lib/push-browser.ts`, `app/(game)/settings/push-section.tsx` (`read`)
- Test: `e2e/auth.spec.ts`, `e2e/dms.spec.ts`, `lib/push-browser.test.ts`
- Modify: `docs/superpowers/HANDOFF.md` (étape 22, point 3 : gabarit à recoller)

**Interfaces:**
- Produces: `GET /callback` accepte `code` (inchangé) **ou** `token_hash` avec `type=recovery`. `pushState(vapidPublic?: string)` ; `subscribePush(vapidPublic: string)` : signature inchangée.

Documentation lue le 2026-12-23 : guide Supabase « Password-based Auth » (`token_hash={{ .TokenHash }}&type=recovery`, `supabase.auth.verifyOtp({ type, token_hash })`) ; source GoTrue v2.197.0 (`TokenHash` = `user.RecoveryToken`, préfixe `pkce_` accepté par la recherche du jeton) ; W3C Push API, `subscribe()` : options différentes de l'abonnement existant → `InvalidStateError`.

- [ ] **Step 1: E2E rouges, lien de mot de passe** (`e2e/auth.spec.ts`) :
  - `mot de passe oublié : le lien s'ouvre dans un autre navigateur` — demande dans un contexte, `latestLink(email)` ouvert dans un second `browser.newContext()` → `/reset-password`, « Ton pseudo est … », mot de passe changé, connexion avec le neuf.
  - `lien déjà utilisé` — le même lien une deuxième fois, contexte neuf → `/reset-password?error=invalid`, « Lien invalide ou expiré ».
  - `jeton d'un autre type refusé` — `/callback?token_hash=x&type=signup` et `type=email` → `/reset-password?error=invalid`, aucun cookie de session.
  - `destination fixe` — `/callback?token_hash=<valide>&type=recovery&next=/collection` → `/reset-password`.
- [ ] **Step 2: Implémenter.** Avec `token_hash`, la destination est toujours `/reset-password` ; `code` garde son chemin : en option A, les gabarits de l'exploitant ne changent pas (D:954). Gabarit : `{{ .SiteURL }}/callback?token_hash={{ .TokenHash }}&type=recovery`. Le test du parcours PKCE (`:465-486`) devient celui du nouveau lien ; garder un cas `code` valide par `/auth/v1/verify`.
- [ ] **Step 3: Focus de « Changer d'adresse »** (S:561). E2E : renvoyer, « Changer d'adresse », deux fois de suite → `#email` a le focus les deux fois. Correctif : `changed` garde un objet neuf à chaque appui.
- [ ] **Step 4: Repère « Nouveau message »** (S:562). E2E : lecture du fil retenue, page quittée, réponse relâchée, message reçu, retour → le séparateur « Nouveau message » est là. Correctif : `gen.current++` au nettoyage, une ligne.
- [ ] **Step 5: Notifications après un changement de clé** (S:307, S:543). Tests unitaires de `lib/push-browser.test.ts` :
  - `pushState(clé) : abonnement d'une autre clé → { state: 'off', sub: null }` ; même clé → `on`.
  - `pushState() sans clé : l'abonnement est rendu` (se déconnecter et supprimer le compte le retirent encore : `lib/sign-out.ts:15`, `components/settings/DeleteAccount.tsx:94`).
  - `subscribePush : ancien abonnement d'une autre clé retiré avant subscribe` ; même clé → aucun `unsubscribe`.

  Comparer `sub.options.applicationServerKey` (nullable) aux octets de `fromBase64Url(vapidPublic)`. Seule `push-section.tsx` passe `prefs.vapid_public`.
- [ ] **Step 6: Test instable `e2e/dms.spec.ts:396`** (S:212). `--repeat-each=20` pour le reproduire ; remplacer l'attente fautive par un événement. S'il ne rougit pas en 60 passages, ne rien réécrire et le noter. `collection.spec.ts:799` et `13_discard_concurrency` : surveillés, pas repris.
- [ ] **Step 7: Lancer** — `npm test`, puis E2E `auth`, `dms`, `settings` → verts. Commit — `fix(m7): lien de mot de passe valable sur tout appareil, focus, repère de message, clé de notifications changée`

---

### Task 4: Barrière honnête — recap, contrat, sélecteurs

**Taille :** petite

**Files:**
- Modify: `contract/recap-coverage.ts:7`, `contract/recap-coverage.test.ts`, `contract/spec/rest.ts` (confiance de `PATCH rest/v1/tags`), `contract/spec/collection.ts`, `contract/spec/guilds.ts`, `e2e/selectors.spec.ts:220`

**Interfaces:**
- Produces: `coverage:recap` ne compte qu'une spec avec au moins un cas.

- [ ] **Step 1: Test rouge.** `le vrai recap` exige exactement **90** routes (au lieu de « au moins 70 ») ; `une spec sans cas ne couvre pas sa route`, sur la fonction de couverture extraite du script : `uncovered(recap: RecapRoute[], specs: Pick<RouteSpec, 'method' | 'path' | 'cases'>[]): RecapRoute[]`.
- [ ] **Step 2: Confiance** : `PATCH rest/v1/tags` = `prob.`, comme R:191.
- [ ] **Step 3: Cas HTTP manquants** (S:609 ; `lib/schemas.ts:46-55`, `:84`) : `GET /api/my-collection` avec `tag_id`, `untagged=1`, `wishlisted_by`, `owned_by` (profil public → ses copies ; privé → 403) ; `GET /api/guilds/members?limit=1&offset=1` → le deuxième membre et le total entier.
- [ ] **Step 4: Unicité** (S:299) : après un aller-retour « Parcourir » → « Mes ventes » → `/collection` → `/marketplace`, `page.locator('[id="marketplace-auction-<id>"]')` **sans filtre** a un seul élément. S'il y en a deux, le défaut est réel : ne pas affaiblir le test, corriger la page.
- [ ] **Step 5: Lancer et commit** — `npm test && npm run coverage:recap` → `90 routes · couvertes : 90` ; contrat et `selectors.spec.ts` verts ; `test(parité): barrière du recap épinglée, filtres et identifiants couverts`

---

### Task 5: Base de l'original simulée, contrôle préalable, exécuteur

**Taille :** grande

**Files:**
- Create: `migration/cutover.sh`, `migration/rehearse.sh`, `migration/synth.sql`, `migration/synth-traps.sql`, `migration/preflight.sql`, `migration/corrections.sql`
- Modify: `scripts/db-test.sh`, `package.json` (`"test:migration": "bash migration/rehearse.sh"`)

**Interfaces:**
- Produces: `bash scripts/db-test.sh --mirror-only` : bootstrap, GoTrue et `0*.sql`, puis arrêt (ni `wm`, ni aides, ni catalogue d'essai), imprime `DATABASE_URL=…`.
- Produces: `MIRROR_SQL=<fichier>` : `db-test.sh` charge ce fichier à la place de `0*.sql`, dans **tous** ses modes. C'est la porte de fidélité : les suites SQL, de contrat et E2E tournent alors sur le schéma du DUMP-S, sans une ligne de plus (D:252). La ligne `CREATE SCHEMA public;`, que `pg_dump -n public` écrit, est filtrée au chargement : elle échouerait sur une base où `public` existe.
- `supprimee` : la copie en vente n'est plus dans `user_cards`. `marquee` : elle y reste, retrouvée par `auctions.user_card_id` (« prob. », R:955), et `$MARQUE` y vaut vrai. Le nom réel vient du DUMP-S ; une marque d'un autre genre se traite dans `escrow/marquee.sql`, seul lecteur de la variable avec `synth.sql` et `rollback-escrow.sql`.
- Produces: `migration/cutover.sh <étape>` ; variables `DATABASE_URL`, `OUT` (dossier hors dépôt, obligatoire), `FORME=supprimee|marquee`, `RESERVE=debit|blocage`, `MARQUE` (en `marquee` : sa colonne booléenne de `user_cards`), `MIRROR_URL` (inventaire seul). `FORME`, `RESERVE` et `MARQUE` n'ont **aucun défaut** : une étape qui en a besoin sort en 2 si l'une manque. Sorties : 0 fait, 1 refus, 2 usage. Chaque étape ajoute `étape<TAB>secondes` à `$OUT/durees.tsv`.

| Étape | Fait | Task |
|---|---|---|
| `inventaire` | `schema-diff.sql` sur la base et sur `MIRROR_URL`, `diff` dans `$OUT/ecarts-schema.txt` | 5 |
| `controle` | `preflight.sql` ; sortie 1 si une ligne `bloquant` | 5 |
| `index` | extensions, `wm_index`, index non uniques en `CONCURRENTLY` | 8 |
| `gel` | droits d'écriture retirés, échues réglées, ses jobs coupés | 8 |
| `corrections` | `corrections.sql`, journalisé | 5 |
| `empreinte <nom>` | `reconcile.sql` → `$OUT/<nom>.json` ; `avant` refuse d'écraser un fichier, tout autre nom sort en 1 au moindre écart avec `avant` | 6 |
| `migrations` | `[12]*.sql` un à un, `lock_timeout` et trois essais | 7 |
| `rattrapage` | `backfill.sql` et l'adaptateur de séquestre | 7 |
| `verdict` | comparaison stricte, `check_invariants() = []`, une ouverture par profil, séquestre égal à l'enchère → `GO` ou `NO-GO` | 7 |
| `degel`, `jobs` | fins repoussées, droits rendus ; puis `9*.sql`, ou **ses** jobs si `retour` a été joué | 8 |
| `retour` | `rollback-escrow.sql` | 8 |

`synth.sql` (variables psql `joueurs`, `cartes`, `copies`, `forme`, `reserve` ; tirage reproductible) contient, dans la base saine :
- comptes Auth confirmés et non confirmés, un sans profil et sans nos métadonnées, identités, sessions ; soldes variés, Pro et VIP ; `pack_cap` hors défaut ;
- copies seules et piles (`count` > 1), brillantes, favorites, étiquettes ordinaires et `[LOCKED]`, souhaits, vitrine ;
- enchères `active` avec et sans meneur, `settled_sold`, `settled_unsold`, `cancelled`, une prolongée ; mises perdues et mise du meneur ; copie en vente selon `forme`, solde du meneur selon `reserve` ; en `marquee`, une copie en vente étiquetée, en vitrine et en avatar ;
- échanges en attente et finis, amis, messages, notifications, abonnements push ;
- batailles finies avec et sans gagnant, dont une de la semaine avec `guildPoints` ; guildes, membres, dons, scores de la semaine ;
- ses **51** succès sous ses identifiants (12 titres connus de R:963, 39 autres neutres), dont des réclamés ;
- un schéma `cron` factice (`cron.job`, `cron.alter_job`) avec trois jobs à lui.

- [ ] **Step 1: `db-test.sh`.** Rouge d'abord : `--mirror-only` rend une base où `to_regnamespace('wm')` est nul et `public.profiles` existe. Puis `MIRROR_SQL=<pg_dump --schema-only -n public du miroir> bash scripts/db-test.sh --setup-only` → `schema-diff` identique à la base ordinaire. Aucun changement pour les modes existants.
- [ ] **Step 2: Pièges et contrôles, rouge.** Un bloc `-- piège <nom> → <contrôle>` par cas dans `synth-traps.sql`. `rehearse.sh` joue pour chacun `begin; <piège>; \i preflight.sql; rollback;` et exige **ce** contrôle, seul à s'ajouter à ceux de la base saine, à la bonne gravité ; la base saine ne rend aucune ligne `bloquant`.

| Piège | Contrôle attendu | Gravité |
|---|---|---|
| type de `public` renommé ; contrainte unique citée par un `on conflict` ôtée (`1810:154`, `1830:47`, `1840:58`, `2000:112-114`) | `type_absent` ; `cle_absente` | bloquant |
| colonne `NOT NULL` sans défaut ajoutée à `user_cards` (S:574) | `colonne_obligatoire` | bloquant |
| trigger étranger sur `auth.users` ou sur `profiles` (S:538) | `trigger_etranger` | bloquant |
| `sync_profile_packs` ou `get_my_profile` d'une autre signature (`0003:13`, `0003:28`) | `fonction_differente` | bloquant |
| une bataille ouverte, puis deux pour une paire (`1900:59`) : toutes signalées | `bataille_ouverte` | `a_corriger` (par `corrections`) |
| `guildPoints` « 500.0 » dans une bataille de la semaine (`2480:316-317`) | `points_illisibles` | `a_corriger` (par `corrections`) |
| deux guildes pour un joueur, deux chefs, deux souhaits ouverts (`2000:43-46`) | `guilde_double`, `chef_double`, `souhait_double` | bloquant |
| enchère menée sans mise du meneur, ou d'un autre montant (`1620:43-48`) | `meneur_sans_mise` | bloquant |
| pseudos égaux à la casse près, solde négatif, `pack_cap` nul | `pseudo_double`, `solde_negatif`, `pack_cap_nul` | bloquant |
| en `blocage`, solde inférieur à la somme de ses mises en tête | `solde_insuffisant` | bloquant |
| politique de lecture de `profiles` plus large que la nôtre | `profils_lisibles` | avertissement |
| compte Auth sans profil (S:636), déjà dans la base saine | `compte_sans_profil` | avertissement (à la main, après le GO) |

- [ ] **Step 3: `preflight.sql`.** Une seule sortie `controle|gravite|detail`, gravité `bloquant`, `a_corriger` ou `avertissement` : identifiants et nombres, jamais un pseudo ni un courriel. Lecture seule ; ne suppose pas que `wm` existe.
- [ ] **Step 4: `corrections.sql`**, après le gel et **avant** la première empreinte, dans une transaction : annuler les batailles ouvertes héritées (leur `game_state` est illisible pour nous, S:279, S:548) ; arrondir `guildPoints` à l'entier. Chaque ligne touchée est journalisée dans `wm_migration.corrections(quoi, ref, avant, apres)` (schéma créé s'il manque, sans aucun droit donné) ; la Task 8 ajoute le refus après `degel`, car les batailles ouvertes sont alors les nôtres. Rien d'autre : ce qui touche à l'argent reste bloquant et se tranche à la main. Test : les deux pièges posés, puis `corrections`, puis `controle` → plus rien ; relance → aucune ligne de plus au journal.
- [ ] **Step 5: Squelette de `cutover.sh` et `rehearse.sh`.** `rehearse.sh` monte `--mirror-only`, charge `synth.sql` et en fait un modèle (`create database … template`) : chaque scénario part d'une copie. `inventaire` contre le miroir → 0 écart sur `public` en `supprimee`, la seule colonne `$MARQUE` en `marquee` (hors du schéma `cron` factice). Une étape inconnue ou `OUT` absent → 2. Une étape pas encore écrite n'existe pas : aucun corps vide.
- [ ] **Step 6: Lancer** — `flock /tmp/wm-banc.lock npm run test:migration` → chaque piège nommé `ok`. Commit — `feat(migration): base de l'original simulée, contrôle préalable et exécuteur des étapes`

---

### Task 6: Rapprochement

**Taille :** moyenne

**Files:**
- Create: `migration/reconcile.sql`, `migration/reconcile-diff.ts`, `migration/reconcile-diff.test.ts`
- Modify: `migration/cutover.sh` (`empreinte`), `migration/rehearse.sh`

**Interfaces:**
- Produces:

```ts
export type Empreinte = {
  colonnes: Record<string, string[]>            // table → colonnes, figées par la première empreinte
  tables: Record<string, { n: number; seaux: Record<string, string> }>  // 256 seaux au plus
  masse: number                                  // Σ soldes ; plus Σ mises en tête quand RESERVE=debit (D:980-984)
  agregats: Record<string, number>
}
export type Ecart = { ou: string; avant: string; apres: string }
export function compare(avant: Empreinte, apres: Empreinte): Ecart[]  // [] = identique
```

- Produces: `cutover.sh empreinte avant` fige les colonnes ; toute autre empreinte relit `$OUT/avant.json` et ne hache que ces colonnes. Les colonnes ajoutées par le M6c (`2410:11-13`, `2430:14`) en sortent d'elles-mêmes.
- Consumes: `FORME`, `RESERVE`.

Choix : **aucune liste blanche.** Tant que `wm.auction_escrow` a des lignes, `reconcile.sql` recompose l'original par des vues temporaires : en `marquee`, `user_cards` = la table plus les lignes du séquestre (`jsonb_populate_record`), et `user_card_tags`, `showcase`, `profiles.avatar_user_card_id` et `avatar_url` = la table plus `wm_migration.liens` (Task 7) ; en `blocage`, le solde = `wikibidous_balance` plus les mises en tête du joueur. L'égalité exigée est stricte. Les échantillons de D:986 disparaissent : toutes les lignes sont hachées.

- [ ] **Step 1: Tests unitaires rouges** : identiques → `[]` ; un seau différent → un écart `public.user_cards/3f` ; table absente ou en plus ; nombre de lignes ; masse d'une unité ; colonne figée disparue → écart `colonne`, jamais un silence.
- [ ] **Step 2: `reconcile.sql`** : toutes les tables de `public` et `auth.identities`, génériques depuis `pg_attribute` ; `auth.users` limité à `id, email, encrypted_password, email_confirmed_at, banned_until` (D:979) ; sessions, jetons et journaux d'`auth` exclus (ils bougent pendant le gel). Fixer `TimeZone`, `DateStyle` et `extra_float_digits` dans le fichier : l'empreinte est un texte. Agrégats de D:985 : Σ `count` par rareté et brillance, enchères actives, échanges en attente, succès réclamés, Σ `packs_remaining`.
- [ ] **Step 3: Preuve sur base synthétique** : `empreinte avant`, `empreinte bis` → `[]`, `avant` une seconde fois → refus, fichier intact ; puis, sur des copies, quatre altérations : un `count` + 1, un `snapshot_rarity`, une étiquette supprimée, 1 WB déplacé d'un joueur à l'autre (masse égale) → un écart dans la bonne table chacune.
- [ ] **Step 4: Commande** — `node migration/reconcile-diff.ts <avant.json> <apres.json>` : une ligne par écart, sortie 1 s'il y en a. Commit — `feat(migration): empreintes de toutes les tables et comparaison stricte`

---

### Task 7: Migrations, rattrapages et verdict

**Taille :** grande

**Files:**
- Create: `migration/backfill.sql`, `migration/escrow/supprimee.sql`, `migration/escrow/marquee.sql`
- Modify: `migration/cutover.sh` (`migrations`, `rattrapage`, `verdict`), `migration/rehearse.sh`, `supabase/migrations/1200_wm_packs.sql:64-65` (commentaire seul : la fonction reste utile à la bascule)

**Interfaces:**
- Consumes: `compare` (Task 6), `wm.rebuild_draw_pool()`, `wm.pool_remove(uuid)`, `wm.lock_user(uuid)`, `wm.check_invariants()`.
- Produces: `wm.auction_escrow` rempli par `migration/escrow/$FORME.sql` : `user_card` = la ligne complète de `public.user_cards`, identifiant d'origine compris (`1600:33-37` ; en `supprimee`, celui d'`auctions.user_card_id`).
- Produces: `wm_migration.liens(auction_id, etiquettes, position, avatar, avatar_url)`, rempli par `marquee.sql` avant le retrait de la copie : ce retrait efface ses étiquettes et sa vitrine (`0001:85`, `0006:23`), l'avatar (`0001:71`) et, par notre trigger, `avatar_url` (`1800:58`).

| Rattrapage | Règle |
|---|---|
| Grand livre | en `blocage` d'abord, débiter les mises en tête qui n'ont pas de ligne `bid:<bid_id>` ; `opening` = solde + Σ mises en tête − `discard_wb` ; puis `bid:<bid_id>` de `−current_bid` pour chaque meneur (D:948 et D:982 à corriger) |
| Historique sans argent | lignes à 0 `battle:<id>` (deux joueurs) et `ach:<id>` (succès réclamés) |
| `user_stats.battles_won` | nombre de batailles finies gagnées, **posé**, jamais ajouté |
| Séquestre | adaptateur ; `duration_minutes` = la plus proche des durées admises de D:271, `shortcut:` pour une enchère prolongée |
| Succès | nos règles rattachées à **ses** lignes par le titre, puis les nôtres retirées (absentes de `wm_migration.succes` ; refus si cette table est vide, car `user_achievements` part en cascade, `0008:77`) ; un succès à lui sans titre connu n'a pas de règle, il ne se débloque pas |
| Tirage | `rebuild_draw_pool()`, puis retrait des cartes de `wm.card_removals` |
| Réglages | `catalog_frozen` et `catalog_stats_frozen` à `true` (cartes sans source : D:950 se fait plus tard, au premier chargement complet) |

Déjà faits par les migrations, à ne pas réécrire : `user_rarity_counts` (`1300:62-64`), `guild_member_scores` (`2480:313`). Une seule transaction : 12 s mesurées pour 40 000 joueurs (MIG §11), pas de lots. Rejeu, permis même après le GO (`2050` remet nos succès) : chaque ligne n'agit que là où sa trace manque ; tirage et réglages au premier passage seulement (aucune ligne `opening`). Les comptes Auth sans profil ne sont **pas** rattrapés ici : la requête de S:636 filtre sur nos métadonnées, qu'un compte hérité n'a pas, et un profil ajouté entre les deux empreintes serait un écart.

- [ ] **Step 1: Assertions rouges dans `rehearse.sh`**, sur les quatre combinaisons `FORME` × `RESERVE` :
  - `check_invariants() = []` et `verdict` → `GO`, sortie 0 ;
  - `migrations` et `rattrapage` rejoués à la suite → même empreinte, même nombre de lignes au grand livre, 51 succès (ses identifiants, aucun des nôtres) ;
  - chaque succès aux 12 titres connus a sa règle ; aucun joueur ne peut réclamer deux fois ;
  - une surenchère après rattrapage rembourse l'ancien meneur : solde rendu, invariants `[]` ;
  - une enchère héritée sans mise, annulée, rend la copie : favori faux, `obtained_at` d'origine si `marquee` ;
  - aucune carte retirée dans `wm.draw_pool` ;
  - **Review Focus 1** : piège `meneur_sans_mise` forcé malgré `controle` → `rattrapage` sort en 1 et n'écrit rien (grand livre vide) ;
  - **Review Focus 2** : `migrations` interrompue après `1900` puis relancée → même résultat final qu'en une fois.
- [ ] **Step 2: Implémenter** `backfill.sql`, les deux adaptateurs et les trois étapes. `migrations` refuse de tourner si `$OUT/avant.json` manque ou si `preflight.sql`, relancé, rend une ligne `bloquant` ou `a_corriger` : les données ont pu changer depuis J-1. La Task 8 lève ce contrôle après `degel` : nos batailles ouvertes et nos mises déjà débitées le feraient refuser à tort. `migrations` relève aussi ses succès dans `wm_migration.succes(id)` avant la première migration, si cette table manque. `verdict` exige aussi une ligne `opening` par profil (l'invariant ignore un joueur sans ligne, `2500:222`) et, pour chaque enchère active, `card_id`, `is_shiny`, rareté, attaque, défense et vendeur du séquestre égaux à ceux de l'enchère, quand elle les porte. Il imprime les écarts et les violations avant `NO-GO`, sortie 1.
- [ ] **Step 3: Prouver que le verdict sait refuser**, chaque cas à part → `NO-GO` : une ligne du séquestre retirée ; un `snapshot_atk` de `user_cards` modifié ; une ouverture retirée ; la brillance d'une copie au séquestre changée ; `FORME=supprimee` sur une base `marquee` (`escrow owned`, `2500:261-262`). `FORME=marquee` sur une base `supprimee` : refus de `rattrapage`, rien d'écrit.
- [ ] **Step 4: Dire ce qu'il ne voit pas (Review Focus 6).** Les deux croisements de `RESERVE` rendent `GO` **à tort** : une assertion le fixe, suivie de la surenchère qui le démontre (base en `blocage`, `RESERVE=debit` : le meneur dépassé est remboursé d'une mise jamais débitée, `1620:43-48`, somme des soldes et des mises en hausse ; l'inverse débite deux fois, et `solde_insuffisant` ne l'arrête que si un meneur est trop pauvre : ici, tous ont de quoi). Sans `RESERVE` → sortie 2.
- [ ] **Step 5: Lancer** — `npm run test:migration` → quatre `GO`, les refus de Step 3, les deux faux `GO` de Step 4. Commit — `feat(migration): rattrapages rejouables et verdict sans écart permis`

La troisième forme possible, une table à part (R:954-957), n'est **pas** écrite : ses noms seraient inventés. Le RUNBOOK dit comment ajouter `escrow/table.sql` au DUMP-S.

---

### Task 8: Index, gel, dégel et retour arrière

**Taille :** grande

**Files:**
- Create: `migration/freeze.sql`, `migration/rollback-escrow.sql`
- Modify: `migration/cutover.sh` (`index`, `gel`, `degel`, `jobs`, `retour`), `migration/rehearse.sh`

**Interfaces:**
- Produces: `freeze.sql -v mode=on|off` ; schéma `wm_migration` : `gel(debut, fin, retour)`, `droits(nature, objet, colonne, beneficiaire, privilege, transmissible)`, `jobs(jobid, active)`, `fins(auction_id, avant, apres)`.
- Consumes: `migration/escrow/$FORME.sql` (sens inverse dans `rollback-escrow.sql`), `wm_migration.succes`, `liens` et `corrections` (Tasks 5 et 7).

- [ ] **Step 1: `index`, avant T0.** Les instructions sont **extraites** des migrations, jamais recopiées : `sed 's/--.*//' supabase/migrations/[12]*.sql | awk -v RS=';'`, en gardant `create extension`, la création de `wm_index` (`1300:69-78`) et `create index if not exists … on public.`, passé en `CONCURRENTLY`. Vérifié le 2026-12-23 : 65 index sur `public`, dont 4 uniques (`1900:59`, `2000:43`, `:44`, `:46`). **Les 4 uniques attendent `migrations`** : posés avant T0, ils refuseraient des écritures de l'ancienne app. Tests :
  - 61 index valides, aucun `wm` créé, aucun trigger de plus ;
  - **Review Focus 2** : un index marqué `INVALID` est supprimé puis refait ; une relance ne change rien ;
  - chaîne complète avec et sans `index` → même `schema-diff`.
- [ ] **Step 2: `gel`.** Sauver puis retirer, pour `anon`, `authenticated` **et `PUBLIC`** : `insert`, `update`, `delete`, `truncate` sur les tables, vues et séquences de `public` (droits de colonne compris) et `execute` sur ses fonctions hors extensions et hors fonctions dont dépend une politique (`pg_depend`) : sans elles, la lecture sous RLS échoue. `service_role` reçoit un droit explicite sur ce qu'il ne tenait que de `PUBLIC`, retiré au dégel. Attendre qu'aucune enchère échue ne soit active (cinq minutes au plus, sinon sortie 1, ses jobs encore actifs), puis couper ses jobs. Tests :
  - en `authenticated`, étoile, étiquette, souhait et `sync_profile_packs` (avec son propre identifiant) refusés, code `42501` exigé : sur le miroir seul, cette fonction échoue déjà en `3F000`, faute de `wm` ;
  - deux objets posés par ce scénario, une politique qui appelle une fonction et une fonction que `service_role` ne tient que de `PUBLIC` : la lecture passe, `service_role` écrit et appelle encore ;
  - relance pendant un gel ouvert → la sauvegarde des droits d'origine n'est pas écrasée ; après `gel.fin`, un gel neuf reprend une sauvegarde neuve ;
  - une enchère échue gardée active → sortie 1.
- [ ] **Step 3: `degel`.** Une transaction : `end_at` des enchères actives repoussé de la durée du gel, journalisé enchère par enchère dans `fins` (D:994), puis droits reposés **depuis la sauvegarde**, puis `gel.fin`. Si `retour` a été joué, le journal des `corrections` est d'abord rejoué à l'envers, puis vidé. C'est le seul endroit qui rend les droits et repousse les fins, au GO comme au NO-GO ; gel déjà clos → sans effet. Tests :
  - **Review Focus 3** : les droits de `public`, lus par `aclexplode` et triés, égalent ceux d'avant le gel, avec un `grant` de colonne, un `execute` de `PUBLIC` et un droit sur une table inconnue de nous ;
  - chaque `end_at` = `avant` + une même durée ; relance → aucun second décalage ;
  - une enchère qui finissait pendant le gel est encore ouverte après ;
  - après `degel`, `corrections` refuse ; `migrations` et `rattrapage` rejoués après une mise, une vente neuve, une bataille ouverte et un succès réclamé → aucun solde, aucune copie, aucune bataille ne change.
- [ ] **Step 4: `jobs`, après `degel` seulement.** Joue `9*.sql`, ou remet ses jobs selon `wm_migration.jobs` si `retour` a été joué ; refuse si `gel.fin` est nul (un régleur, le nôtre ou le sien, réglerait des enchères pendant le rapprochement ou avant le report des fins, D:1002 à corriger). Sans pg_cron préchargé, ces fichiers ne font rien (`9000:9`) : l'étape l'écrit. Avec pg_cron, elle exige sept jobs `wm-%` actifs.
- [ ] **Step 5: `retour`.** `wm` ne reste pas inerte (D:1011 à corriger) : notre app écrit par `service_role`, que rien n'arrête. Même suite avant et après le GO : `retour`, `degel`, `jobs`. `rollback-escrow.sql`, sans effet s'il a déjà été joué pour ce gel, saute ce qui vise un `wm` absent :
  1. `wm.config.maintenance = true`, validé à part et laissé ainsi (`wm.actor` refuse alors ventes et mises, `2200:81-83`) ; nos jobs coupés ;
  2. le reste en **une transaction**, qui verrouille d'abord `wm.config`, puis `public.auctions` (un règlement en cours, qui ne passe pas par `wm.actor`) : toute action déjà passée par `wm.actor` tient `wm.config` en lecture jusqu'à sa fin, elle finit donc avant (joué : vente en cours attendue, vente suivante en 503) ;
  3. tous les triggers de `public` dont la fonction est dans `wm`, retirés par une boucle sur `pg_trigger`, sans liste écrite ; les 4 index uniques de Step 1 aussi, ils refuseraient des écritures de l'ancienne app ;
  4. `wm.handle_new_user` et `wm.email_confirmed` rendues sans effet : aucun droit sur `auth.users` n'est nécessaire ;
  5. succès absents de `wm_migration.succes` retirés, avec le même refus si elle est vide (les nôtres, si le NO-GO tombe entre `migrations` et `rattrapage`), puis cette table supprimée : un second essai la relève à neuf ;
  6. copies des enchères encore actives rendues à sa forme : `supprimee`, rien à écrire dans `user_cards` ; `marquee`, ligne réinsérée avec l'identifiant du séquestre, `auctions.user_card_id` mis à cet identifiant (une unité sortie d'une pile en a un neuf, `1600:148-149`, `1610:42-44`), `liens` reposés puis vidés, `$MARQUE` vraie pour ces copies et fausse partout ailleurs (`escrow_release` recopie la marque sur la copie rendue ou vendue : joué) ;
  7. en `blocage`, mises en tête recréditées ; `wm.auction_escrow` vidée, ce qui dit à `reconcile.sql` de ne plus recomposer ; `gel.retour` posé.

  Tests, pour les quatre combinaisons :
  - retour avant le dégel, puis retour après `migrations` seules → `empreinte retour` sans écart avec `avant`, étiquettes, vitrine, avatar et `avatar_url` compris ; puis `degel` : fins repoussées, batailles annulées et points arrondis revenus à leur valeur d'origine ; puis `jobs` : les siens actifs comme avant, aucune enchère échue pendant la fenêtre réglée avant son report ;
  - retour après une mise et deux ventes neuves (copie seule, unité d'une pile de trois) → aucune copie perdue ni double, masse conservée, mise et ventes neuves dans la forme d'origine, marque et `user_card_id` compris ;
  - **Review Focus 7** : vente ouverte dans une transaction encore en cours → `retour` l'attend et la rend ; vente ou mise tentée après → 503, rien d'écrit ;
  - inscription à l'ancienne (`auth.users` sans nos métadonnées) acceptée, mot de passe gardé à la confirmation ;
  - triggers et index uniques de `public` identiques à ceux d'avant ;
  - **second essai** : après un retour, l'ancienne app écrit (un solde change), puis `drop schema wm cascade` et la chaîne entière avec un `OUT` neuf → `GO`. Sans ce `drop`, l'ouverture du grand livre est périmée : `verdict` doit alors dire `NO-GO` (`ledger_balance`).
- [ ] **Step 6: Lancer et commit** — `feat(migration): gel réversible, index avant la fenêtre et retour arrière prouvé`

---

### Task 9: Répétitions A et B, CI et durées

**Taille :** moyenne

**Files:**
- Modify: `migration/rehearse.sh`, `.github/workflows/ci.yml` (job `integration`, après `test:db`), `docs/verifications.md`

**Interfaces:**
- Produces: `bash migration/rehearse.sh [--joueurs n --cartes n --copies n]` ; défaut petit (200 joueurs) ; tableau final `étape | A | B`, lu dans les `durees.tsv`.

- [ ] **Step 1: Chaîne A** : `inventaire`, `controle`, `index`, `gel`, `corrections`, `empreinte avant`, `migrations`, `rattrapage`, `empreinte apres`, `verdict`, `degel`, `jobs`.
- [ ] **Step 2: Chaîne B, dans l'ordre exact de la fenêtre.** Source : `gel`, `corrections`, `empreinte avant`, `pg_dump -Fc` (`wm_migration` et le gel ouvert partent avec). Cible neuve (rôles déjà là), même `OUT` : `pg_restore`, `empreinte restauree` (0 écart avec l'`avant` de la **source**), `index`, `migrations`, `rattrapage`, `empreinte apres`, `verdict`, `degel`, `jobs`. Ni `gel`, ni `corrections`, ni `empreinte avant` sur la cible : la référence serait prise après une perte de restauration. Test négatif : une ligne ôtée après `pg_restore` → `empreinte restauree` en 1 et `verdict` `NO-GO`. Assertion : `compare(apresA, apresB)` = `[]` ; sessions et empreintes de mot de passe d'`auth` présentes.
- [ ] **Step 3: Client PostgreSQL.** `${PG_DUMP:-pg_dump}` et `${PG_RESTORE:-pg_restore}` : un client plus ancien que le serveur refuse. En CI, lire `pg_dump --version` ; s'il est sous 17, passer par l'image `postgres:17` du service (`docker run --rm -i --network host`). Version du runner non vérifiée.
- [ ] **Step 4: CI.** `- run: npm run test:migration` dans `integration`. Aucun workflow de plus : `migration-rehearsal` (D:222) rejouerait les mêmes déclencheurs. Viser moins de 5 min ; relever la durée réelle.
- [ ] **Step 5: Durées** sur le grand volume (40 000 joueurs, 554 000 cartes, 1,2 M de copies : un cinquième de D:851), sous flock, `fsync=on` : un tableau par étape dans `docs/verifications.md`, avec machine et version. Écrire à côté : « mesuré sur synthétique, au cinquième du volume de D:851, hors hébergement ; ne vaut pas pour la fenêtre réelle ». Somme de `gel` à `degel` au-delà de 10 min : le dire et nommer l'étape à réduire.
- [ ] **Step 6: Lancer et commit** — `feat(migration): répétitions A et B en CI, durées relevées`

---

### Task 10: Écarts admis

**Taille :** moyenne

**Files:**
- Create: `parity/allowed-diffs.ts`, `parity/allowed-diffs.test.ts`
- Modify: `docs/suivi.md:105-168` (remplacé par un renvoi)

**Interfaces:**
- Produces:

```ts
export type EcartAdmis = {
  id: string        // stable : 'E9', 'R20', 'D-1'…
  route: string     // clé de routeKey, page ('/pulls') ou '*'
  ecart: string     // ce qu'un client voit
  raison: string
  source: string    // 'S:154', 'D:697'… ligne au moment de la reprise
}
export const allowedDiffs: readonly EcartAdmis[]
```

Fichier `.ts` et non `.yaml` : aucun lecteur YAML dans le dépôt, deux programmes le lisent (Tasks 11 et 12).

- [ ] **Step 1: Test** : identifiants uniques ; aucun champ vide ; une route `/api/…` ou `rest/v1/…` existe dans `specs` (`contract/spec/index.ts`), sauf `*` ; aucune entrée ne contient la marque (`normalizeBrand`, constante de `lib/brand.ts`, à exporter).
- [ ] **Step 2: Trier S:105-168 et D:697-711**, une entrée par écart **observable** :

| Lignes | Destination |
|---|---|
| D:697-711 (15), S:106, 109 à 113, 115, 121, 128, 129, 133, E1 à E19 et V11 (S:146-168) | `allowed-diffs.ts` |
| À ajouter : `rarityCounts` et `total` de `GET /api/cards` en liste de souhaits et dans « Pas encore à moi » (S:249, **en tête** : seul écart qui change le sens d'une donnée) ; dotation de 10 paquets (S:59) ; cloche unique (S:302, couverte par E9) ; tuile du marché sous 640 px (S:173) ; h1 du profil (S:187) | `allowed-diffs.ts` |
| À ajouter : 429 du Checkout et du Portail (Task 2) | `allowed-diffs.ts` |
| S:114 et 117 (collusion chiffrée), 119, 130, 131, 139, 140, 142, 143 : internes | restent dans DG |
| S:118, 120, 122 à 126, 136, 144, 293 : l'original est inconnu | matrice, statut `inféré` (Task 11) |
| S:107, 108 : exceptions axe, DOM fidèle | déjà dans `e2e/a11y.spec.ts:31-33` et `:754-757` |
| S:124, 132 : routes ajoutées | déjà `confidence: 'ajouté'` |
| S:134, 135, 137, 141 | à lire une par une ; dans le doute, `allowed-diffs.ts` |

- [ ] **Step 3: `docs/suivi.md`** : la liste devient un renvoi vers le fichier ; aucune ligne perdue (compter avant et après, noter les deux nombres dans le message de commit). Commit — `feat(parité): écarts admis typés, un par écart observable`

---

### Task 11: Matrice de parité

**Taille :** grande

**Files:**
- Create: `parity/proofs.ts`, `parity/matrix.ts`, `parity/matrix.test.ts`, `docs/parity.md` (généré)
- Modify: `.github/workflows/ci.yml` (job `checks`), `package.json` (`"parity:matrix": "node parity/matrix.ts"`)

**Interfaces:**
- Consumes: `specs`, `parseRecapRoutes`, `routeKey` (`lib/contract.ts`), `allowedDiffs`.
- Produces:

```ts
export type Statut = 'ok' | 'inféré' | 'à fournir par l\'exploitant' | 'non repris' | 'comparé à l\'original'
export type Preuve = { fichier: string; texte: string }   // texte présent tel quel dans le fichier
export type Ligne = { cle: string; statut: Statut; preuves: Preuve[]; note?: string }
export const proofs: readonly Ligne[]                      // R§2, R§5, R§6.8, tenu à la main
export function recapRows(md: string): string[]            // clés attendues : 28 (R§2), 80 (R§5), 27 (R§6.8)
export function render(lignes: Ligne[]): string            // docs/parity.md
```

- Produces: `node parity/matrix.ts` écrit le fichier ; `--check` sort en 1 s'il diffère, sans l'écrire.

Pas de rapports JSON de Vitest et de Playwright (D:1026) : les règles de R§5 sont prouvées en SQL, qui n'en produit pas, et la CI du même commit garantit déjà que les tests passent. Limite à écrire dans le fichier généré : un test sauté compterait comme preuve.

- [ ] **Step 1: Tests rouges** : `recapRows` rend 28, 80 et 27 clés sur le vrai recap (R§6.8 : découpe sur ` · ` hors guillemets « », soit 22, puis une clé par `#id` de la liste à virgules ; des variantes séparées par « / » restent une clé) ; une ligne du recap sans entrée → erreur nommant la clé ; une entrée sans ligne → erreur ; une preuve dont le texte n'existe plus → erreur nommant le fichier ; `ok` sans preuve → erreur ; `comparé à l'original` sans mesure consignée dans `docs/verifications.md` → erreur ; la marque d'origine absente du rendu.
- [ ] **Step 2: Routes** (90 et quatre GoTrue, R:303-306) : sans saisie. `conf.` → `ok` ; `prob.`, `inc.` et tout R§3.7 à §3.10 → `inféré` (C34, D:158) ; preuve = le premier cas de la spec.
- [ ] **Step 3: Remplir `proofs.ts`** (environ 135 lignes, le vrai travail) : chercher la preuve par `grep` dans `supabase/tests`, `contract/spec`, `e2e`. Sans preuve, écrire le test s'il tient en une assertion ; sinon `inféré` avec une note. Jamais `ok` par défaut. `#signup-otp-code` : `e2e/auth.spec.ts:47`. Les 39 succès déduits (S:120, G8) : `inféré`.
- [ ] **Step 4: En-tête du rendu**, calculé et jamais écrit à la main :

```text
Routes : N conformes à une forme observée · M inférées · 0 comparée à l'original
Écarts admis : K (parity/allowed-diffs.ts)
```

Attendu après la Task 4 : environ 31 et 59 (PAR §3). Un autre nombre s'explique, il ne se force pas.

- [ ] **Step 5: CI** : `- run: node parity/matrix.ts --check` après `coverage:recap`. Commit — `feat(parité): matrice générée et vérifiée, une ligne par page, route, règle et sélecteur`

---

### Task 12: Comparaison avec l'original, prête et répétée sur notre app

**Taille :** moyenne

**Files:**
- Create: `parity/har-shape-diff.ts`, `parity/har-shape-diff.test.ts`, `parity/compare.ts`, `parity/compare.test.ts`, `e2e/parity.spec.ts`
- Modify: `lib/brand.ts` (constante exportée), `package.json` (`"parity": "node parity/compare.ts"`)

**Interfaces:**
- Consumes: `routeKey`, `allowedDiffs`.
- Produces:

```ts
export type Forme = Record<string, { statuts: number[]; corps: string[]; erreurs: string[] }>  // clé routeKey ; corps = « chemin: type »
export function formes(har: Har): Forme                                   // aucune valeur gardée, sauf le texte français des erreurs
export function diffFormes(a: Forme, b: Forme, admis: readonly EcartAdmis[]): { ecarts: string[]; admis: string[]; nonObserve: string[] }
export function permis(base: string, chemin: string, accord: boolean): boolean   // garde C34
export async function capture(o: { browser: Browser; base: string; chemins: string[]; session?: string; accord: boolean }): Promise<Forme>
```

- Produces: `npm run parity -- <base A> <base B> [--connecte --session-a f --session-b f] [--accord]`.

- [ ] **Step 1: `har-shape-diff`, tests rouges** sur deux HAR fabriqués : identiques → `[]` ; clé retirée ; type changé ; statut changé ; texte d'erreur changé ; tableau vide d'un côté ou champ toujours nul → `nonObserve`, jamais « identique » ; écart déclaré → `admis` ; uuid et pseudos des chemins ramenés à `{}` avant `routeKey`.
- [ ] **Step 2: Garde C34, tests rouges** : hôte de l'original (reconnu par la constante de `lib/brand.ts`, jamais écrit ici) → seulement `/`, `/login`, `/signup`, `/rules`, `/terms`, `/privacy`, sans session ; tout autre chemin, ou `--connecte`, → refus avant l'ouverture du navigateur ; `--accord` lève ce refus. Un hôte à nous → tout permis.
- [ ] **Step 3: `compare.ts`** : ouvre chaque page des deux bases dans Chromium, enregistre un HAR (`recordHar`, `content: 'embed'`) dans un dossier temporaire effacé en `finally`, compare. Pages publiques : statut, redirection, titre, présence des sélecteurs publics de R§6.8. `--connecte` : les pages de R§2.2, **lecture seule**, aucun clic. Une visite par page. Sortie : le rapport de formes, jamais une valeur ni un HAR.
- [ ] **Step 4: Répétition au banc** (`e2e/parity.spec.ts`) : notre app contre elle-même avec un joueur qui possède copies, enchère, échange et guilde → 0 écart, toutes les pages de R§2.2 visitées ; puis une réponse altérée par `page.route` (clé `pending` retirée de `/api/my-collection`) → un écart, sur cette route ; aucun fichier `.har` après le test.
- [ ] **Step 5: REA** (D:1022-1024). Une étape bornée, **hors dépôt**, sur notre banc : `npx rea-agents@7.2.0 capture-browser-scenario … --detail complete --json` sur une page publique et une page connectée. Consigner la commande qui marche, ou l'échec, dans le RUNBOOK. Rien n'est ajouté aux dépendances. Exige Node ^22.23.4 ou ^24.22.1.
- [ ] **Step 6: Lancer et commit** — `feat(parité): comparateur de formes et garde des pages publiques, répétés sur notre app`

**Écart au périmètre, dit** : pas de `parity.yml`. Les artefacts d'un dépôt public se téléchargent et un HAR porte des sessions ; aucun compte de parité dans les secrets GitHub (D:1055) ; D:1025 fait déjà tourner la suite depuis un poste. Les parcours qui **écrivent** (mise, échange, défausse, bataille ; D:1022) s'écrivent le jour de l'accord : sans l'original en face, leurs sélecteurs viseraient des pages jamais vues.

---

### Task 13: Fumée et abonnements

**Taille :** moyenne

**Files:**
- Create: `migration/smoke.ts`, `migration/stripe-backfill.ts`, `migration/stripe-backfill.test.ts`, `contract/migration.test.ts`
- Modify: `vitest.config.ts` (exclusion), `vitest.contract.config.ts` (inclusion, `fileParallelism: false` : les deux fichiers partagent le banc, et celui-ci le gèle)

**Interfaces:**
- Consumes: `gotrue`, `idem` (`contract/users.ts`), la forme du cookie de `sessionCookie` (`contract/jwt.ts:25`, à rendre réutilisable avec une vraie session et un nom de cookie donné), `assertTestKey` (`scripts/stripe-clock.mjs:21`), `wm.stripe_apply(p_event jsonb)` (`2310:45`).
- Produces:

```ts
export type Etape = { nom: string; ok: boolean; detail: string }
export async function smoke(o: { app: string; supabase: string; secretKey: string; publishableKey: string; a: string; b: string; cookieName?: string }): Promise<Etape[]>
export async function stripeBackfill(o: {
  subscriptions: AsyncIterable<Stripe.Subscription>; uidOf(customer: string): string | null
  apply(event: object): Promise<void>; isPro(uid: string): Promise<boolean>; blanc: boolean
}): Promise<{ appliques: number; changentPro: string[]; nonApparies: string[] }>
```

- [ ] **Step 1: `smoke`, test de contrat rouge** : contre le banc (`env.plain`), toutes les étapes `ok` dans l'ordre : santé, connexion des deux comptes, ouverture, deux enchères créées, une mise sur la première, retrait de la seconde, échange créé puis accepté, défausse, refus exact d'une route Pro à un joueur gratuit, clé de notifications servie. Santé : `GET /api/health` tel qu'il est (`wm.health`, `1940:59`) ; `?deep=1` n'existe pas (D:1005 à corriger). Les invariants se relancent par `verdict`. **Joué une fois normalement, une fois sous gel** (`freeze.sql` en `on`, puis `off` en `finally`) : la fumée passe avant le dégel. D'où l'absence de `sync_profile_packs`, appelée par le navigateur en `authenticated` (`app/(game)/pulls/pulls-client.tsx:46`) : le gel lui retire ce droit, elle se vérifie après `degel`. Puis : base éteinte ou un compte inconnu → `ok: false` à l'étape fautive, les suivantes non jouées, sortie 1.
- [ ] **Step 2: Connexion** : la clé de service demande un jeton à usage unique (`POST /admin/generate_link`), échangé par `POST /verify`. Les deux comptes sont dédiés, créés avant la fenêtre ; `wm.set_human_verified` par le schéma `wm`. Les secrets se lisent dans l'environnement, jamais en argument ni au journal. **Vérifié dans la source de GoTrue v2.197.0 ; sur le service hébergé, non vérifié : essayé sur la démo à la Task 15, pas dans la fenêtre.**
- [ ] **Step 3: `stripe-backfill`, tests rouges** avec de faux abonnements : un événement `customer.subscription.updated` par abonnement, d'identifiant déterministe → relance sans effet ; client inconnu → `nonApparies`, rien d'appliqué ; `blanc` → aucune écriture, `changentPro` rempli ; clé hors test → refus. Test de contrat : contre la vraie `wm.stripe_apply` du banc, `is_pro` et `wm.subscriptions` posés, `check_invariants() = []`.
- [ ] **Step 4: Limites en tête de fichier** : clé de test seulement (D:104, `lib/stripe.ts:27-34`, `2310:72`) ; après le dégel (`2310:59-60` répond 503 en maintenance) ; l'appariement client ↔ joueur (R:965) vient d'un fichier `client,uid` fourni par l'exploitant, à défaut de `metadata.uid`.
- [ ] **Step 5: Lancer et commit** — `feat(migration): fumée par l'API et reprise des abonnements, testées au banc`

---

### Task 14: RUNBOOK et corrections de la spec

**Taille :** moyenne

**Files:**
- Create: `migration/RUNBOOK.md`, `migration/runbook.test.ts`
- Modify: la spec, `docs/suivi.md`, `docs/decisions-graphify.md`

**Interfaces:**
- Consumes: toutes les étapes de `cutover.sh`, `smoke.ts`, `stripe-backfill.ts`, `compare.ts`.

- [ ] **Step 1: Test** : chaque `cutover.sh <étape>` cité existe dans le script et chaque étape du script est citée ; chaque fichier cité existe ; ni marque d'origine, ni référence de projet Supabase, ni courriel.
- [ ] **Step 2: Déroulé**, une ligne = commande, responsable, durée relevée, « si ça échoue » :

| Quand | Étapes |
|---|---|
| À réception du DUMP-S | DUMP-S **complet** dans une base vide, `inventaire` (triggers d'`auth.users` et `storage` compris), corriger le miroir jusqu'à 0 écart ; `MIRROR_SQL` = son schéma `public`, plus ses triggers d'`auth.users`, suites SQL et contrat ; `FORME`, `MARQUE` et `RESERVE` tranchés sur preuve ; les trois lignes « à décider » ci-dessous ; répétition A et B sur sa copie |
| J-7 | annonce ; domaine, clés, `NEXT_PUBLIC_*` (figées à la construction) et build prêts ; clé JWT importée **avant** T0, secret hérité gardé ; deux comptes de fumée |
| J-1 | `controle`, `index`, dernière répétition, retour arrière lu à voix haute |
| T0, lundi 00:05 UTC | ancienne app en maintenance, inscriptions fermées, `gel`, `corrections`, `empreinte avant` |
| Fenêtre | (B : dump, restauration, `empreinte restauree`, `index`) `migrations`, `rattrapage`, `empreinte apres`, `verdict` |
| GO | fumée sur l'URL du déploiement, joueurs encore dehors ; `degel` ; `jobs` ; `/pulls` ouvert avec un compte de fumée (le stock s'affiche : `sync_profile_packs` a retrouvé son droit) ; domaine et webhook ; inscriptions rouvertes |
| NO-GO | `retour`, `empreinte retour` (0 écart ; après la fumée, ses deux comptes seulement), `degel`, `jobs`, inscriptions et ancienne app rouvertes ; en B, sur la source |
| Retour après le GO, 2 h au plus (D:1008-1013) | `retour`, `degel` (sans effet), `jobs`, domaine et webhook rendus, ancienne app rouverte ; au-delà, corriger vers l'avant |
| Après | `stripe-backfill` à blanc puis réel ; événements Stripe manqués rejoués (30 jours) ; `check_invariants()` toutes les heures pendant 48 h |

L'ordre change celui de D:1002-1006 : la fumée passe avant le dégel et le domaine, les jobs après. `wm.config.maintenance` ne sert pas pendant la fenêtre : elle refuserait aussi la fumée (`2200:81-83`) et `wm` n'existe pas à T0 ; seul `retour` la pose.

À écrire à côté du déroulé :
  - **`RESERVE` se prouve** : le corps de sa fonction de mise, lu dans le DUMP-S, débite `wikibidous_balance` ou non ; les lignes citées sont gardées dans `$OUT`, hors dépôt. D:981 (« observé, prob. ») ne suffit pas : une erreur donne `GO` et crée ou débite de l'argent (Task 7, Step 4).
  - **À décider au DUMP-S**, trois lignes : chacun de ses jobs et triggers, gardé ou remplacé (D:945 ; `gel` coupe tous les jobs, `jobs` ne pose que les nôtres, les siens gardés se rallument à la main) ; `wm.apply_regen` (`1100:171`) comparée ligne à ligne au corps de **sa** `sync_profile_packs` (D:954), car `fonction_differente` ne lit que la signature et deux régénérations différentes créent ou perdent des paquets, écart corrigé par une migration `2550` ; sanctions, cartes retirées, paquets du jour ou spéciaux déjà réclamés, préférences (R:964, R:966), chaque table trouvée ayant sa ligne dans `backfill.sql`, sinon la perte est écrite.
  - **Pertes acceptées** : après un GO, les batailles annulées par `corrections` le restent, même en cas de retour ; les copies héritées en vente reviennent sans étiquettes, vitrine ni avatar, règle de notre app (`1600:134-135`).
  - **La fumée écrit pour de vrai** : une enchère misée reste au marché entre les deux comptes dédiés, et un retour après elle n'est plus égal à `avant` : l'écart ne doit nommer que ces deux comptes.
  - **Option B** (D:959-966, D:1012) : projet Pro ; rôles, schéma, puis données avec `session_replication_role = replica` et `--no-owner` ; `empreinte restauree` avant toute écriture ; secret JWT hérité importé et `NEXT_PUBLIC_AUTH_COOKIE_NAME` posé avant la construction (`lib/supabase/browser.ts:6`), sinon tout le monde se reconnecte avec son mot de passe ; SMTP, gabarits français, longueur de l'OTP, captcha et limites d'inscription repris un à un ; retour après le GO : nos écritures exportées depuis le grand livre, rejouées à la main sur la source.

- [ ] **Step 3: Lignes déjà promises** (MIG §9.4, RES lot G), sans les réécrire ailleurs : S:222, S:279, S:282, S:535 à 550, S:634, S:636 ; H:269-270. Plus : schémas exposés (**ajouter** `wm` à la valeur existante) ; clés VAPID reprises de l'exploitant ; garde de marque de `lib/brand.ts` ; `STRIPE_API_URL` absente en production ; rejouer `migrations` ou `2050` impose `rattrapage` ensuite ; rafale de « Succès atteint » au premier passage, acceptée (S:221) ; option Stripe « Limit customers to one subscription » (S:256, à essayer en mode test) ; règle de pare-feu Vercel sur `/api/human-check` et `/api/username-available` (S:169) ; ajout de `escrow/table.sql` si sa forme est une table à part ; lecture d'un écart par seau.
- [ ] **Step 4: Corriger la spec**, chaque ligne avec sa raison en une phrase :

| Lignes | Correction |
|---|---|
| D:51, 216, 696, 1086, 1103 | `allowed-diffs.ts` |
| D:100 | l'observation de sessions connectées exige l'accord (C34 prime) |
| D:126, 946 | trois colonnes ajoutées à `public`, seule exception (décision 1) |
| D:964 | bannière « Reconnecte-toi » non construite : à écrire seulement si l'import du secret échoue en répétition ; l'annonce J-7 le dit |
| D:971 | sessions, jetons et journaux d'`auth` hors de l'empreinte : ils bougent pendant le gel |
| D:216, 222, 1021-1024, 1055 | ni `parity.yml`, ni `migration-rehearsal`, ni comptes de parité dans GitHub ; REA 7.2.0 lit les corps JSON |
| D:947-950, 982, 986, 994 | ouverture avec mises réservées, `bid:<id>`, pas de lots, pas d'échantillon, écart `end_at` après le verdict |
| D:955-956 | clé JWT avant T0 ; ne plus promettre « les outils tiers continuent de marcher » (décision 4) |
| D:1000-1006, 1011 | ordre du RUNBOOK, fumée sans synchronisation des paquets ; `wm` rendu inerte par `retour`, notre app en maintenance |
| D:1018, 1026 | barrière déjà active, mais le script ne vérifie ni l'existence d'un gestionnaire (un cas de contrat la prouve depuis la Task 4) ni un test RLS par route `rest/v1` (22 sur 22 lues à la main, PAR §2) ; matrice sans rapports JSON, quatrième statut |

- [ ] **Step 5: `docs/suivi.md` et DG** : fermer les entrées réglées (RES §6, « À fermer », et celles des Tasks 2 à 4 ; S:550 « main not a direct child » est périmé) ; DG : une section « Décisions du plan M7 ». Commit — `docs(m7): RUNBOOK de bascule vérifié par un test, spec corrigée`

---

### Task 15 (contrôleur): Livraison et clôture

**Taille :** petite

**Files:**
- Modify: `docs/verifications.md`, `docs/superpowers/HANDOFF.md`, `docs/suivi.md`

- [ ] **Step 1: Contrôles complets** : `typecheck`, `lint`, `npm test`, `coverage:recap`, `parity/matrix.ts --check`, `test:db`, `test:migration`, `build:test`, contrat, E2E ; puis `ci.yml` sur la branche → les deux jobs verts sur PostgreSQL 17. C'est « suite complète sur la nouvelle app » de D:1086.
- [ ] **Step 2: Prérequis** : M6c livré et fusionné (H, étape 22). Régénérer `deploy-m7.sql` contre `origin/develop` : il ne contient que `2540`. Le répéter.
- [ ] **Step 3: Relevé de la démo** en lecture seule, puis **étape humaine** : `deploy-m7.sql` au SQL Editor.
- [ ] **Step 4: Fusion** après le SQL ; une fois déployé, jamais avant, **étape humaine** : gabarit `recovery.html` recollé dans « Reset password » (d'ici là, le lien reste celui d'avant, rien ne casse). Puis essai : lien de mot de passe ouvert sur un second appareil ; pastille « Mes enchères » ; par l'utilisateur, `smoke.ts` une fois contre la démo avec deux comptes d'essai : c'est la seule preuve de `generate_link` sur un GoTrue hébergé avant la fenêtre.
- [ ] **Step 5: HANDOFF** : état du M7 critère par critère, **les deux cases ouvertes nommées comme telles** (pages publiques de l'original, DUMP-S), chemins du kit. Commit — `docs: M7 livré, deux critères en attente de l'exploitant`

---

## Ce qui attend l'exploitant

Préparé et répété sur synthétique ; **rien de ceci n'est fait**.

| Il faut | Pour | Prêt au M7 |
|---|---|---|
| DUMP-S (schéma complet, `auth` compris) et, à part, le contenu de `cron.job` (`--schema-only` ne le porte pas) | Noms, contraintes, triggers, politiques, jobs à garder ou remplacer ; forme et marque du séquestre (R:954-957) ; suites sur son schéma | `MIRROR_SQL`, `inventaire`, `controle`, deux adaptateurs |
| Le corps de sa fonction de mise et de `sync_profile_packs` | Prouver `RESERVE`, ce qu'aucun contrôle ne rattrape ; aligner `wm.apply_regen` | RUNBOOK, assertion des deux faux `GO` |
| DUMP-D ou agrégats | Ses 51 succès et leurs critères (R:963), types de notification (R:959), doublons réels ; sanctions, cartes retirées, paquets déjà réclamés, préférences (R:964, R:966) | rattachement par titre, contrôles |
| Accord écrit et deux comptes de test | Pages connectées, 58 routes inférées, REA | comparateur, garde, `--accord` |
| Accès à ses réglages (Auth, DNS, VAPID, Stripe, Turnstile) | Fenêtre, sessions gardées, webhook, durée réelle | RUNBOOK |
| Export Stripe et table client ↔ joueur (R:965) | Abonnements réels | `stripe-backfill.ts`, en mode test |

## Restes non repris, avec leur destination

| Reste | Destination |
|---|---|
| Boutons staff : offrir des paquets, corriger un solde (S:256, S:623) | décision à part ; une compensation passe par un SQL relu |
| « Voir l'image » pour le staff (S:642) ; auteur et licence sous l'avatar (S:304) | décision 8 ; sinon M8 |
| « Demander une carte » depuis les cartes des coéquipiers (S:283) | après le M7, c'est une fonction |
| Carte reçue absente de « Nouvelles » (S:641) ; fuseau des objectifs (S:207-209) ; raretés au téléphone (S:262) ; dons d'une guilde dissoute (S:281) ; pseudo d'un compte jamais confirmé (S:197) | état actuel gardé |
| Passage en live de Stripe, taxes (S:257) ; coût de `GET /api/friends` et du rang (S:232, S:236) ; chargement du catalogue (S:567-571) ; banque de quiz (S:624) | M8 |
| Toasts devant un pied collé (S:170), bords Stripe (S:256), courses rares sans argent, écarts visuels du M6c (S:260-270), aides E2E recopiées (S:271-278), dette de tests (S:554-632) | laissés, raisons dans RES §6 ; corrigés quand on touche le fichier |
| Index hérités redondants (S:539) | après J+14, ligne du RUNBOOK |

## Décisions pour l'utilisateur

Chacune a un défaut appliqué sans réponse ; aucune ne bloque le début du M7.

1. **Trois colonnes ajoutées à ses tables par le M6c** (`profiles.collection_seen_at`, `collection_seen_prev_at`, `battles.end_reason`), alors que D:946 en promettait zéro. *Défaut : les garder et le dire. Seule urgence : les déplacer coûte moins tant que le M6c n'est pas livré.*
2. **Victoires héritées** : comptées dans « depuis toujours » et pour les succès ? *Défaut : oui, sans verser de wikibidous.*
3. **Inscriptions fermées pendant la fenêtre** (un réglage de son projet, D:954 l'excluait). *Défaut : oui, rouvertes à la fin.*
4. **Outils tiers** qui utilisent l'ancienne clé publique : la documentation Supabase annonce la fin de ces clés. *Défaut : ne plus promettre que rien ne change ; vérifier l'échéance dans son tableau de bord et annoncer la nouvelle clé.*
5. **Paiements réels.** *Défaut : le M7 reste en mode test ; les deux gardes du code restent.*
6. **Un passage unique sur les six pages publiques de l'original**, depuis l'ordinateur de l'utilisateur, une visite par page, rien de copié dans le dépôt. *Défaut : non fait ; le critère reste ouvert et la matrice le dit. L'outil est prêt, il suffit d'un oui.*
7. **Contacter l'exploitant** pour l'accord, les comptes de test et le dump. *Défaut : non (D:1118) ; parcours connectés et REA attendent, la matrice affiche 0 route comparée.*
8. **« Voir l'image » pour le staff et auteur de l'image d'avatar** (H, étape 17 ; D:97-107). *Défaut : pas au M7. L'auteur de l'avatar est une exigence de licence : à trancher avant toute ouverture publique.*
9. **Titres des 39 succès déduits** (H, étape 14). *Défaut : gardés, marqués « inféré » ; un titre se change ensuite par une mise à jour de données.*

## Auto-revue

- **Couverture de D:1086** : chaque pièce du périmètre et chaque critère de « Terminé quand » pointe une tâche (premier tableau). Trois écarts sont dits et non cachés : pas de `parity.yml` ni de parcours d'écriture (Task 12), REA essayé hors dépôt (Task 12), pas de workflow `migration-rehearsal` (Task 9). Deux critères restent ouverts : pages publiques de l'original, DUMP-S.
- **D §6.1, 8.1, 8.4, 11, 12.1, 12.2** : porte de fidélité (Tasks 1, 5, 14) ; contrat (Task 4) ; écarts (Task 10) ; option A, B, rapprochement, runbook, retour, preuve (Tasks 5 à 14 ; de l'option B, ce qui dépend d'un vrai projet n'est qu'écrit dans le RUNBOOK) ; ligne « Migration » de D:1042 et CI (Task 9).
- **Noms** : `FORME`, `RESERVE`, `MARQUE`, `OUT`, `MIRROR_SQL`, `Empreinte`, `compare`, `EcartAdmis`, `allowedDiffs`, `routeKey`, `permis` ont la même écriture dans toutes les tâches. Aucune étape de `cutover.sh` n'est appelée avant la tâche qui l'écrit.
- **Review Focus** : 1 → Tasks 5 et 7 ; 2 → Tasks 7 et 8 ; 3 → Task 8 ; 4 et 5 → Task 3 ; 6 → Tasks 5, 7 et 14 ; 7 → Task 8. Chaque entrée a son test nommé.
- **Proportion** : une migration, un exécuteur, un inventaire, un générateur. Écartés : troisième forme de séquestre inventée, liste blanche de rapprochement, rapports JSON, workflow de plus, lots de rattrapage, `?deep=1`.
- **Non vérifié** : aucune des étapes n'a été jouée pour écrire ce plan, sauf l'extraction des index et le brouillon de la sonde (MIG §11 : formes `supprimee` et `debit` seulement) et trois points de `retour` (attente par le verrou de `wm.config`, marque recopiée par `escrow_release`, `avatar_url` effacée) ; droits réels de `postgres` sur la base de l'exploitant ; pg_cron réel ; version de `pg_dump` du runner ; lien d'administration sur le GoTrue hébergé ; REA jamais exécuté ; fin exacte des anciennes clés.

## Exécution

Une tâche à la fois, par superpowers:subagent-driven-development (mode déjà en usage) : implémentation, revue de la tâche, corrections, puis la suivante. Point de contrôle complet (suite entière) après les Tasks 4, 9 et 13. La Task 15 revient au contrôleur, ses étapes humaines à l'utilisateur.
