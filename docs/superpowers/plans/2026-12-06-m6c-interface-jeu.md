# M6c — Interface « jeu » : coquille en familles, compteurs, aura brume, tous les écrans au dessin des maquettes : plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mettre l'app au dessin des maquettes r5 validées par l'utilisateur le 2026-12-06 (« oui, ça nous convient parfaitement, on met ça en place ») : une coquille en quatre familles avec compteurs, une barre basse à cinq onglets et un menu d'avatar au téléphone, une révélation de carte de dos puis retournée dans une aura de brume graduée par rareté, et chaque écran du jeu (paquets, collection, fiche, bataille, échanges, marché, catalogue, succès, classement, amis, messages, guilde, profil, paramètres, pages publiques) restylé au dessin « jeu ». **Aucune fonction de l'app ne disparaît** ; le contrat DOM (R§6.3, R§6.4, R§6.8, D§8.5-8.6, règles P6a:42) tient ; les écarts voulus E1 à E18 sont consignés. **Chaque ajout des maquettes est construit** (V7) et consigné comme développement en plus (`docs/suivi.md`, section « Ajouts du M6c ») ; ceux qui demandent des données neuves ont leurs tâches backend : la Task 5b (Collection : compteur, « Nouvelles », anneaux du prochain succès, **obligatoire**) et les Tasks 18 à 27 (ajouts backend O2 à O11, **à faire**, dans l'ordre fixé), chacune avec son effet sur les règles du jeu ; la Task 28 livre `deploy-m6c.sql`.

**Architecture:**
- **Fondation (Tasks 1 à 8, avec 5b)**, strictement dans cet ordre : filet de sélecteurs (`e2e/selectors.spec.ts`), harnais de capture hors dépôt et amorçage des états ; jetons et formats ; primitives UI (boutons, onglets, badges, montants, compte à rebours déplacé du marché, vides, retour, blason, saison, modale à placements, aide, toasts) ; carte (mini, vedette, liseré, reflet, dos, paquet) ; lecture des compteurs (`wm.nav_state`, servie dans `wm.shop_state`) ; Collection côté serveur (`2410` : cartes nouvelles, `counts.collection`, progression vers le prochain succès) ; coquille (grille, barre latérale en familles, pied de profil, barre basse à 5 onglets, menu d'avatar, cloche ancrée) ; aura (`lib/aura.ts`, `components/fx/Aura.tsx`, `app/aura.css`, deux textures WebP) ; retournement et cérémonie de la révélation.
- **Écrans (Tasks 9 à 17)**, une famille par tâche, **une sous-tâche par écran** là où la reprise de tests est lourde (bataille 11a-11b, échanges 12a-12c, marché 13a-13c, communauté 15a-15c, compte 16a-16d) : chaque (sous-)tâche reprend la structure et le style de la maquette, garde les textes et le DOM du contrat, rend la variante « sans donnée » de tout ajout dont la donnée arrive par une tâche backend plus tardive, et écrit ses ajouts dans `docs/suivi.md`.
- **Ajouts backend (Tasks 18 à 27)**, à faire après la Task 17, dans l'ordre O3, O4, O2, O5, O6, O7, O9, O10, O8, O11 : une migration par tâche (numéro : **règle R-num**, section « Ajouts backend »), ses tests SQL et de contrat, puis le branchement de l'interface.
- **Livraison (Task 28)** : `deploy-m6c.sql` (contrôleur), répétition sur base fraîche.
- **Clôture (Task 29)** : harmonisation, `docs/DESIGN.md` réécrit, `docs/suivi.md`, `docs/decisions-graphify.md` et `docs/superpowers/HANDOFF.md` à jour, contrôles complets, comparaison de toutes les captures.

**Tech Stack:** celle du M6b (vérifiée le 2026-12-06 sur `f183c66`) : next et eslint-config-next 16.4.6 (App Router, `proxy.ts`, `cacheComponents` ; 16.4.2 jusqu'au 2026-12-06, voir `docs/verifications.md`), react 19.3.1, typescript 5.9.3, tailwindcss 4.3.3 (`@theme static`), lucide-react 1.59.0, @supabase/supabase-js 2.118.0, zod 4.6.7, vitest 5.0.5, @playwright/test 1.64.1, @axe-core/playwright 4.14.0, stripe 23.1.0, PostgREST v12.2.3, GoTrue v2.197.0, PostgreSQL 16 au banc et 17 en CI. **Aucune dépendance ajoutée.** Polices déjà servies par `next/font/local` (Rubik, Inter, `app/layout.tsx`).

**Spec:** `docs/superpowers/specs/2026-10-18-*-rebuild-design.md` (un seul fichier y répond ; nom non recopié, dépôt public), cité D§section ou D:ligne (D§8.1, D§8.2, D§8.5, D§8.6, D:662, D:1020, D:1086). Le récap `docs/rea-recap.md` est cité R§ (R§2.2, R§6.3, R§6.4, R§6.5, R§6.7, R§6.8) et R:ligne ; le plan du M6a P6a:ligne ; le plan du M6b P6b:ligne (`docs/superpowers/plans/2026-11-02-m6b-pro-stripe.md`) ; `docs/suivi.md` S:ligne ; `docs/decisions-graphify.md` DG:ligne. Numéros de ligne relevés le 2026-12-06 sur `f183c66` : relire avant d'éditer.

**Sources visuelles et analyses (hors dépôt, lecture seule) :** toutes sous **`WM_M6C`**, un dossier durable hors du dépôt et hors de tout dossier temporaire de session (défaut `/home/user/wm-m6c` ; chaque commande commence par `export WM_M6C=${WM_M6C:-/home/user/wm-m6c};` : l'environnement d'un sous-agent ne garde pas les `export` d'un appel à l'autre). Le contrôleur l'installe avant la Task 1 (Task 1, Step 0) depuis le dossier de travail de la session de conception, **dont le chemin n'est jamais écrit dans le dépôt** (dossier temporaire, vidable, absent des autres sessions et des sous-agents relancés ailleurs) ; une archive `wm-m6c.tar.gz` de `WM_M6C` (`/home/user/wm-m6c.tar.gz`, hors du dépôt) sert à toute session d'une autre machine ; le contrôleur la garde hors du dépôt et la remet à l'utilisateur (fichier envoyé dans la conversation), qui la dépose dans `/home/user/` de la nouvelle session ; une session sans `$WM_M6C/maquettes-r5/shots` (467 fichiers) s'arrête avant la Task 1 et demande l'archive, jamais sans M.
- **M** = `$WM_M6C/maquettes-r5` : maquettes r5, **la source de vérité visuelle**. Pages `M/<écran>.html` ouvertes dans Chromium (états par `?etat=…`, `?panneau=notifications|menu|boutique`, `?rarete=c|pc|r|sr|ur|l` pour `M/revelation.html`), styles `M/jeu.css`, `M/aura.css`, `M/textures.css`, `M/ecran-*.css`, logique `M/jeu.js`, `M/aura.js`, `M/ecran-*.js`, captures `M/shots/<nom>[--etat]-bureau.png | -tel.png | -bureau-plein.png | -tel-plein.png` (467 fichiers), rapports `M/rapports/*-fabrication.md`, `*-revue.md`, `controle-final.md`, `harmonisation.md`, `revue-finition.md`, `revue-gout.md`, composants `M/COMPOSANTS.md`.
  - **M est HORS dépôt et ne doit jamais y être copié** (ni pages, ni scripts, ni données `data-r3.js`/`social.js`, ni vignettes `M/img/*` de Commons, ni captures, ni planches, ni `M/fonts/fine.woff2`, ni `M/textures/cuire.js`). On le lit en place et on **réécrit** dans l'app.
  - **Seules exceptions** : `M/textures/brume.webp` (90 Ko, 512 × 512) et `M/textures/grain.webp` (22 Ko, 200 × 200), cuites par nos soins (bruit procédural, aucune image source), copiées telles quelles dans `public/textures/` (Task 7).
- **A** = `$WM_M6C/analyse` : dix analyses d'écart app / maquettes (`fondation.md`, `contraintes.md`, `jouer-paquets.md`, `jouer-bataille.md`, `echanges.md`, `marche.md`, `progresser.md`, `communaute.md`, `compte.md`, `public.md`). Ce plan recopie chaque valeur dont une tâche a besoin ; A donne en plus les tableaux complets par fichier:ligne (« Tests qui casseront », « Contrat DOM présent »), à relire au début de chaque tâche d'écran.
- **S** = `$WM_M6C/capture` : harnais de capture et amorçage des états (Task 1), hors dépôt ; dans les commandes, `S`, `M` et `A` s'écrivent `"$WM_M6C/capture"`, `"$WM_M6C/maquettes-r5"`, `"$WM_M6C/analyse"`.

## Global Constraints

- **Consignes de l'utilisateur (2026-12-06), valables pour tout le code du jalon et pour chaque agent** (la revue de chaque tâche les vérifie) :
  - **U1. Documentation à jour** : avant d'écrire du code qui s'appuie sur une API, lire la documentation officielle de la version installée, jamais un souvenir : Next 16.4.6 → `node_modules/next/dist/docs/` (déjà exigé par `AGENTS.md`) ; React 19.3 → https://react.dev/reference/react ; Tailwind 4.3 → https://tailwindcss.com/docs ; TypeScript 5.9 → https://www.typescriptlang.org/docs/ ; CSS, HTML et API du navigateur → MDN (https://developer.mozilla.org), en vérifiant le statut Baseline avant d'adopter une fonction récente. Quand la version actuelle offre une technique plus simple que l'ancienne (par exemple `ref` en prop au lieu de `forwardRef` en React 19, thème déclaré en CSS avec `@theme` en Tailwind 4, `@starting-style`, `:has()`, `color-mix()` ou les requêtes de conteneur en CSS), la préférer, sauf si le contrat DOM ou un test existant l'interdit. Chaque rapport d'implémentation cite les pages de documentation lues pour les API utilisées.
  - **U2. Jamais deux fois le même code** : avant d'écrire une fonction, un composant, un hook, une classe CSS, une constante, un schéma zod ou une fonction SQL, chercher s'il existe déjà (`grep` dans `lib/`, `components/`, `app/`, `app/globals.css`, `supabase/migrations/`) ; s'il existe, l'importer et le réutiliser, en l'étendant sans casser ses appelants si besoin ; une logique utile à deux endroits est écrite une seule fois dans un module partagé, jamais recopiée ni réécrite. La revue de chaque tâche cherche explicitement les doublons (code recopié, deuxième version d'un utilitaire existant, styles répétés au lieu d'une classe ou d'un composant) et les rejette.
- **Toutes les contraintes globales des plans M0 à M6b restent en vigueur** (P6b:17-38, P6a:20-44) :
  - versions exactes, épingles sans `^` ; lire le guide de `node_modules/next/dist/docs/` avant de toucher une API Next (`AGENTS.md`) : ici `cacheComponents`, Activity (jusqu'à 3 pages cachées gardées dans le DOM), `next/font`, `metadata` ;
  - fonctions `wm.*` en `security definer` et `set search_path = ''`, `EXECUTE` à `service_role` seul ; chaque migration `wm` finit par les cinq lignes `revoke`/`grant` de `1000_wm_core.sql:173-177` ;
  - migrations idempotentes, rejouables deux fois, expand-only, PG16 et PG17, en-tête `ADDITIVE` et ligne pg-safeupdate de `2060:1-3` ;
  - une fonction redéfinie garde sa signature et sa réponse (clés en plus permises) et reprend **le corps entier** de sa dernière définition (relevée par `grep` au début de la tâche), en-tête « même signature, même corps et même réponse qu'en XXXX (déployée, non retouchée), plus … » ; rejeux dans les tests (M5b-18) : tout test qui `\ir` la migration d'origine est suivi du `\ir` de la redéfinition ;
  - tout `DELETE`/`UPDATE` garde un `WHERE` (`scripts/check-dml.ts`) ; chaînes d'erreur exactes par `wm.raise_err` ;
  - « tu » dans tout texte neuf ; apostrophe ASCII dans les chaînes ; thème sombre seulement ; **aucun chemin de code réservé aux tests** (le harnais fige par `animations: 'disabled'` et `reducedMotion`, jamais par un paramètre d'URL ou un drapeau) ;
  - formes JSON : clés en plus permises, jamais de clé retirée ; aucun contrat HTTP existant ne change ;
  - chemin d'une écriture joueur : `idem_claim` → `wm.actor` → refus sans verrou → `lock_timeout` 2 s → verrous C4 → refus sous verrou → écritures → `idem_store` ;
  - `check_invariants()` = `'[]'` à la fin de tout test qui touche l'argent ou les copies.
- **Règles UI des plans précédents** (P6a:42-44, P5b:44-46, P6b:36-38, A/contraintes.md §1.6), toutes en vigueur :
  1. on **ajoute** des classes, on n'en **retire** jamais ; on garde les nœuds porteurs (envelopper ou ajouter un frère, oui ; remplacer, non) ;
  2. `nav.hidden a` compte toujours **13** liens (`e2e/admin.spec.ts:53`, compte brut) ; le sous-menu d'admin est un `nav` sans la classe `hidden` ;
  3. jamais `aria-label="Fermer"` nu hors de la modale de carte (`components/card/CardModal.tsx`) : « Fermer le menu », « Fermer les notifications », « Fermer la boutique », « Fermer l'analyse du marché »… ; les deux violations existantes sont corrigées quand une tâche les touche (`components/shell/NotificationPanel.tsx:71`, Task 6 ; `app/(game)/marketplace/[auctionId]/auction-client.tsx:350`, Task 13b) ; **tous les dialogues de M ont ce défaut** : ne pas le recopier ;
  4. cibles tactiles ≥ 44 px, mesurées à `44 - 0.01` près (`e2e/battle.spec.ts:8-9`) ;
  5. texte libre (pseudo, motif, message, nom de guilde) en `wrap-anywhere`, messages en `whitespace-pre-wrap` ;
  6. pseudo dans une URL par `encodeURIComponent` ;
  7. avatar à côté du pseudo : `alt=""` ;
  8. aucun `id` fixe **neuf** (`useId`), surtout dans un composant qui peut se répéter ; **liste blanche des ids fixes** (relevée le 2026-12-06 sur `f183c66` par `grep -rnoE 'id="[a-zA-Z][^"]*"' app components`) : ceux du contrat (`signup-form`, `username`, `email`, `password`, `signup-otp-code`, `friend-list-search`, `marketplace-auction-<id>`), `wm-toasts`, ceux de `/settings` (`settings-tab-general`, `settings-general`, `settings-profile`, `settings-prefs`, `settings-account`, `settings-username`, `settings-username-hint`, `settings-password`, `settings-password-confirm`, `settings-notifications`, `settings-subscription`, `settings-data`, `settings-delete` : ancres du sommaire de la Task 16a, quatre lus par le READY de `e2e/a11y.spec.ts:36`), ceux de la porte (`gate-password`, `gate-error`) et de l'admin (`admin-disputes`, `admin-stripe-pending`, `admin-deleted-purchases`, `admin-health`) ; `more-sheet-title` disparaît avec la feuille « Plus » (Task 6, titre du menu d'avatar par `useId`), `gc-search-error` passe en `useId` (Task 13c) ; une ancre neuve d'une section de page unique s'ajoute à cette liste dans la tâche qui la crée ; M en a beaucoup (`unread-n`, `dlg-t`, `push-t`…) : les remplacer ;
  9. le placeholder « Rechercher par titre ou catégorie... » (trois points ASCII) **seulement sur `/collection`** (`components/collection/CollectionToolbar.tsx:37`) ; M le reprend sur la bataille, l'échange, le marché, le catalogue et le profil : interdit ;
  10. toute commande inactive **neuve** : `aria-disabled` et une garde dans le gestionnaire, jamais `disabled` ; exceptions du contrat à ne pas changer : « Encore N cartes » (`disabled={left > 0}` : tant qu'une carte reste à voir, `PackOpening.tsx:222`) et boutons ronds de la révélation, favori de `Card` (`disabled={!onToggleStar}`), « Ouvrir » à stock vide ;
  11. le focus ne tombe jamais sur `body` (fermeture d'un dialogue, tuile retirée, changement de page) ;
  12. chaque lecture qui alimente un écran a son `data-ready` ; un 2xx illisible est un échec, avec la boucle E2E `for (const [label, reply] of [['500', { status: 500 }], ['200 illisible', { status: 200, body: 'x' }]] as const)` par `routeOnce` ; issue incertaine dite (`UNSURE`, `lib/api.ts:40`) ; clés `apiOnce` oubliées une fois l'issue connue ; relecture à chaque affichage (Activity) ;
  13. 360 px sans défilement horizontal sur chaque écran (`scrollWidth <= clientWidth`), en-tête compris ;
  14. E2E : `makePlayer`/`login` par test, un `finally` qui entoure **tout** le setup (guildes avant `auth.users`), `wm.config` changé en `try`/`finally`, aucune requête vers Stripe réel ni vers `upload.wikimedia.org`, deux joueurs = deux `browser.newContext()`.
- **Contrat DOM à garder** (détail : A/contraintes.md §1 ; filet : `e2e/selectors.spec.ts`, Task 1) :
  - coquille (R§6.3, D§8.5) : racine `body > div.flex.h-dvh` (la classe `flex` reste ; une grille s'ajoute en `md:grid`) ; `nav[aria-label="Navigation principale"].hidden.w-64.md:flex` ; ses 13 liens, chacun avec un `svg.lucide-<icône>` en deuxième classe (`classList[1]`) et le texte exact de `components/shell/nav.ts` ; lien actif `aria-current="page"` (préfixe `href/`) avec `bg-[var(--color-accent)]/10 text-[var(--color-accent)]` ; `main.min-h-0.flex-1.overflow-y-auto` ; logo `a[href="/pulls"] > h1` (une seule occurrence) ; cloche `button[type=button][aria-label="Notifications"]` aux classes préfixées `relative p-2 rounded-xl `, `aria-describedby` vers un sr-only, badge en **span frère** `aria-hidden`, « 9+ » dès 10, `size-11` ; solde `button[type=button][aria-haspopup=dialog][title="Ouvrir la boutique"]`, texte `formatInt` + sr-only « wikibidou(s) », échec « — » + sr-only « Solde indisponible », `ProBadge` à côté ; barre basse `nav[aria-label="Navigation principale"].md:hidden.order-last` avec `pb-[calc(6px+env(safe-area-inset-bottom,0px))]` ; `<dialog>` modal (aria-modal, piège de Tab, Échap, focus rendu à l'ouvreur, « Fermer le menu ») ; `main h1` = titre de `navEntry` et `document.title` = `^<titre> — ` ; `PageHeader` `h1.text-2xl.md:text-3xl.font-bold…wrap-anywhere` ; `navEntry(href)` lève sur une entrée inconnue ; `html[lang=fr]` ; pied de page dans `main` (mention Wikimedia, Crédits, Conditions, Règles, Confidentialité, `StaffLink` « Administration »), jamais dans un `nav` (`e2e/credits.spec.ts:25`) ; spinner `role=status` ;
  - carte (R§6.4, `components/card/Card.tsx`, `Card.test.tsx`) : classes de la racine (`<taille> glow-<r> relative rounded-2xl overflow-hidden cursor-pointer hover:z-10 transition-all duration-300 hover:scale-105 motion-reduce:hover:scale-100`), tailles `lg` `w-72 h-[420px]` et grille `w-[clamp(8.4rem,43vw,10rem)] h-[clamp(11.8rem,60vw,14rem)]`, **ordre et classes des enfants existants** (fond `rarity-bg-*`, dégradé, zone image `h-[45%]`, badge de rareté au style inline exact, favori, zone texte > h3 > bouton nommé du titre, pastille ami `rounded-full bg-sky-300/65`, stats Swords/Shield, voile L `legendary-shimmer-sheen`) ;
  - modale de carte (R§6.5) : portail, boîte `card-frame … max-w-2xl max-h-[90vh] overflow-y-auto`, `role=dialog` `aria-modal`, `aria-label="Fermer"` (seul « Fermer » nu permis), chaînes exactes de `CardModal.test.tsx:49-50`, tablist « Vue de la carte », PRO `bg-violet-500/20 text-violet-300`, « Retirer l'étiquette X », « Ajouter une étiquette… », « Mise de départ », Q-Score (avec un point), « Mettre aux enchères », « Défausser » ;
  - révélation et `/pulls` (D§8.5) : `div.card-frame` du stock avec « paquets disponibles » et `span.font-mono` ; `[data-stock-bar] > *` = 10 segments ; région « Paquet PRO du jour » ; dialogue « Comment ça marche ? » ; scène `div.animate-card-flip.relative.touch-none.cursor-grab` ; « Encore N cartes » puis « Continuer » (`disabled` natif tant qu'une carte reste à voir) ; boutons ronds « Carte précédente » / « Carte suivante » `w-12 h-12 disabled:opacity-20` ; points « Aller à la carte N » (actif `w-3 h-3 scale-125`) ; aria-live polite sr-only `Carte k / n : <titre>, <Rareté>[, Brillante][, Nouvelle]` ; balayage de 80 px ; région « Récapitulatif » (5 `div[class*="glow-"]`, « Nouvelle », « Retour aux paquets ») ; classes `reveal-glow-sr|ur|l`, `div.glow-l`, `[data-motion]`, `[data-cinematic]` (`e2e/pulls.spec.ts:315-331`) ; `main h1` = « Paquets » pendant la révélation ; **ordre des cartes de l'app** (meilleure en dernier, R§2.2) ;
  - sélecteurs R§6.8 : `div#marketplace-auction-<id> > a.card-frame.block.p-3` avec `time[datetime].text-amber-600.tabular-nums` et `p.truncate` « Vendu par … » ; bouton d'offre `aria-label="Voir le détail de l'échange"` + `time[dateTime]` ; couleur de rareté en style inline des pastilles d'échange ; placeholder de recherche et select « Trier les cartes » de `/collection` ; grilles (`collection-client.tsx:337`, `:342` ; `global-client.tsx:239` ; `market-client.tsx:250`) — **jamais d'enveloppe neuve autour d'une carte dans ces grilles** (`global-client.tsx:239` : cartes en enfants directs, « sans wrapper », lues par `grid > div[class*="glow-"]` dans `global-collection.spec.ts:9-11`, `profile.spec.ts:616`, `a11y.spec.ts:321`) ; un signet ou un marqueur est un enfant ajouté en fin de la carte ou se place hors de la grille ; bandeau `main .card-frame` « cartes au total » / « Recherche active » de `/global-collection` (`global-client.tsx:175-193`) ; pastilles de rareté (`var(--color-rarity-x)30`, ordre, `opacity-80`) ; `#friend-list-search` ; ids d'authentification ; onglets du marché `border-b-2 border-amber-500 text-amber-600` ; onglets des échanges `border-b-2 border-[var(--color-accent)] text-[var(--color-accent)]` et couleurs de statut `.text-amber-600`, `.text-red-400`, `.text-green-400`, `.text-[var(--color-foreground)]/60`, `.text-sky-400`, `svg.lucide-arrow-left-right` ; `span.rounded-full.bg-sky-300/65`, `lucide-bookmark` ; `main .card-frame > img` (vitrine, avatar) ; `input[name="sounds"]` ; 404 `<title>Page introuvable</title>` sans la marque (`contract/spec/gate.ts:64`, `app/not-found.tsx`) ; `div[class*="glow-"]` porte toujours un `h3` (R§6.4, `docs/rea-recap.md:714`) : une carte sans `h3` (mini) n'a aucune classe contenant `glow-` ; `.wm-belt-card` (absent aujourd'hui, ajouté à l'accueil, Task 17) ;
  - jetons (`lib/contrast.test.ts:98-100`) : background `#0d0d0d`, accent `#34d399`, raretés `#b8f2d5 #b1cff2 #c6a7f2 #ed6fa3 #fa9931 #ffe144`, teintes foncées `#2b7d58 #2c5c99 #6439b8 #a8235b #9a4f05 #fa9931` ; keyframes gardées par leur nom (`fade-in-up`, `card-flip`, `reveal-glow`, `pack-shake`) ; classes `card-frame`, `glow-c…l`, `reveal-glow-*`, `legendary-shimmer-sheen`.
- **Écarts voulus E1 à E18** (validés par l'utilisateur le 2026-12-06 avec les maquettes, sauf E18, défaut du plan en attente de Q26), **consignés dans `docs/suivi.md`**, section « M7 — Parité et qualité », liste « Écarts permis à consigner dans `allowed-diffs.yaml` » (S:105 et suivantes), sous un nouveau sous-point « interface « jeu » (M6c) » : une ligne par écart (identifiant, routes, référence R§/D§ contredite, ce qui change, « validé par l'utilisateur le 2026-12-06 », tests mis à jour en fichier:ligne). La tâche qui réalise l'écart écrit sa ligne et le cite dans son message de commit (« Écart E<n> consigné dans docs/suivi.md »). `docs/DESIGN.md` est réécrit sur ces points à la Task 29. **`docs/rea-recap.md` ne change jamais** (c'est le relevé de l'original, la référence que les écarts contredisent).

  | Id | Écart | Référence contredite | Tâche |
  |---|---|---|---|
  | E1 | barre latérale en quatre familles à intertitres, 13 liens dans l'ordre des familles | R§2.2 (ordre), D§8.5 (« 13 entrées dans l'ordre exact ») | 6 |
  | E2 | pied de la barre latérale : bloc profil (avatar, pseudo, lien « Profil », roue Paramètres) | R§2.2 | 6 |
  | E3 | barre basse à 5 onglets, plus de « Plus » | R§2.2, D§8.5, DESIGN.md (« Mobile : quatre entrées et Plus ») | 6 |
  | E4 | menu ouvert par l'avatar de l'en-tête au téléphone, pastille sur l'avatar | R§2.2, D§8.5 | 6 |
  | E5 | solde au bureau sous le bloc profil, plus en haut à droite ; en haut au téléphone | R§2.2 (« Solde de WB en haut à droite »), DESIGN.md | 6 |
  | E6 | compteurs dans la barre latérale et la barre basse (Paquets et Collection compris, `counts.collection` de la Task 5b) | aucune (ajout) | 6 |
  | E7 | révélation : carte de dos puis retournement 3D, aura brume graduée | D§8.5, DESIGN.md (« jamais une gloire de rayons », « pas de halo sur le chrome ») | 8 |
  | E8 | panneau « Objectifs du jour » sur `/pulls` | aucune (ajout) | 20 (O2) |
  | E9 | cloche et logo en haut de la barre latérale au bureau, dans l'en-tête au téléphone | R:138 (deux cloches dans l'original), D§8.5 | 6 |
  | E10 | habillage « jeu » (surfaces, rayons, typographie, boutons) | DESIGN.md | 2 |
  | E11 | `/profile` devient une vue (J16) ; avatar, à propos et visibilité s'éditent dans `/settings`, la vitrine dans la modale « Ma vitrine » ; h1 « Profil » gardé | R:134 | 16a, 16b |
  | E12 | succès non atteint : « Pas encore atteint » au lieu de « Verrouillé » | texte de l'app (`achievements-client.tsx:167`, M5b), R:135 | 14 |
  | E13 | fin de bataille : « Revanche » (défi direct, POST, compte dans le quota) au lieu du lien « Nouveau défi » vers `/battle` | texte et comportement de l'app (`arena-client.tsx:353`, M5a) | 11b |
  | E14 | h1 de l'arène « Contre {pseudo} » au lieu de « Bataille » | D§8.5 (`main h1` = titre de `navEntry`) | 11b |
  | E15 | composition d'un échange : `Pagination` au lieu de « Charger la suite » | comportement de l'app (`TradeComposer.tsx:74-84`, M4a) | 12c |
  | E16 | actions d'un ami (Voir le profil, Défier, Retirer de mes amis) dans un menu « … » | R:132 | 15a |
  | E17 | « Message à {pseudo} » de retour sur l'offre de la liste des échanges | M4b-24, R:127 (écart permis existant, S:112, à remplacer) | 12a |
  | E18 | boutique sans tuile « Recharge de paquets » ni avantage « De meilleures chances de rareté », `/pulls` vide sans « Recharger » (maquettes `paquets--boutique`, `paquets--vide`) | maquettes validées (V7) ; G1 et G7 du M6b | 9, 16d (en attente de Q26) |
- **Ajouts consignés (V7)** : chaque tâche d'écran ou backend écrit, dans `docs/suivi.md`, section « Ajouts du M6c (développement en plus, validé le 2026-12-06) » (créée à la Task 2 sous « M7 — Parité et qualité »), une ligne par ajout qu'elle construit (écran, ajout, fichier, tâche) ; la Task 29 relit la section contre le tableau « Ajouts des maquettes ».
- **Aucune fonction de l'app ne disparaît.** Liste à tenir (absentes des maquettes ou déjà là) ; chaque tâche dit où elle les loge (rubrique « Fonctions à garder »), la Task 29 les recense une à une :
  - paquets spéciaux et dotations de grâce (« Paquets offerts », `components/packs/BonusPacks.tsx`), « Paquet PRO du jour » (`ProDailyBlock`), « Comment ça marche ? » lu de la config (`HowItWorks`), bannière Pro à stock vide ;
  - Collection : « Filtrer par étiquette », « Appliquer une étiquette », « Retirer l'étiquette », « Tout sélectionner » (`components/collection/SelectionBar.tsx`, `CollectionToolbar.tsx`) ;
  - enchère, côté vendeur : « Retirer », « Baisser le prix » / « Nouveau prix » / « Valider », « Finaliser la vente » ; bascule « Liste de souhaits » de la page d'enchère (`auction-client.tsx`) ;
  - guilde : fil de l'onglet « Chat » (`Thread` `kind: 'guild'`, `guild-client.tsx:178`), « Créer une guilde », invitations « Rejoindre » / « Refuser » (`NoGuild.tsx`), « Exclure », « Nommer chef » (`GuildMembers.tsx`), « Donner » de l'Entraide (`GuildHelp.tsx`), ma demande (`PUT`/`DELETE /api/guilds/wishlist`) ;
  - notifications : « Tout marquer comme lu », « Marquer comme lu » par ligne ;
  - paramètres : « Changer le mot de passe », « Profil public » ; profil d'un autre : « Modifier le signalement » (`components/profile/ReportModal.tsx`) ;
  - page 404 (`app/not-found.tsx`, titre « Page introuvable » sans la marque) ;
  - sons (`lib/sounds.ts`, `playFlip`, `playLegendary`, case « Sons » `input[name="sounds"]`) et « Masquer les images sensibles » ;
  - notifications push (`lib/push-browser.ts`, section push de `/settings`, `PUSH_FAMILIES`) ;
  - lien staff « Administration » (`components/shell/StaffLink.tsx`, dans le pied), espace admin (`app/(game)/admin/`), porte de démo `/gate` ;
  - crédits d'image (`components/card/ImageCredit.tsx`), « Signaler l'image », page `/credits`, pied de page (`components/shell/Footer.tsx`) ;
  - boutique, abonnement Pro et Portail Stripe (`components/shop/*`, `components/settings/Subscription.tsx`), export des données, suppression de compte, choix de l'avatar, « Se déconnecter » ;
  - toute lecture en échec avec « Réessayer », tout état `UNSURE`, tout `data-ready`.
- **Marque** : uniquement par `lib/brand.ts` (`brand.name`, `brand.prefix`, `brand.rest`, `pageTitle`), réglée par `NEXT_PUBLIC_BRAND_NAME` (défaut `BRAND_DEFAULT`). Jamais de nom de marque en dur dans `app/`, `components/`, `public/` ; jamais la marque d'origine (M l'écrit dans son logo, son pied, ses paramètres, ses textes push : ne rien recopier) ; aucun monogramme tiré des initiales de la marque d'origine (le dos de carte et le paquet portent `brand.prefix` + `brand.rest`).
- **Aucun asset de l'original, aucune image générée** : pas d'illustration, d'icône, de logo ni de photo ajoutés ; icônes par `lucide-react` 1.59.0 ; motifs en CSS ou SVG écrits à la main ; seules les deux textures WebP de M entrent (`public/textures/`).
- **Typographie française des textes neufs** : espace fine insécable U+202F avant `;`, `!`, `?` et comme séparateur de milliers (toujours par `formatInt`, `lib/format.ts:4`) ; espace insécable U+00A0 avant `:` ; écrites en échappement (`' ?'`, `{' '}:`) dans les littéraux. **Les chaînes existantes vérifiées par un test ou par le contrat (R§6.7, D§8.2) gardent leur forme exacte** (espace normale ou aucune) : on n'ajoute pas d'espace fine à un texte existant (A/contraintes.md §5.4 ; conflit C2).
- **Mouvement** : seuls `transform`, ses propriétés individuelles `translate`, `rotate`, `scale` (composées comme lui, aussi peu coûteuses ; les images-clés gardées par C4 s'en servent : `fade-in-up`, `reveal-glow`, `pack-shake`, `reveal-sweep`, `legendary-flash`, `legendary-sheen`) et `opacity` s'animent ; le grain ne bouge jamais (au plus un fondu d'apparition, une fois) ; aucune boucle infinie quand `prefers-reduced-motion: reduce` ; en mouvement réduit, la carte se montre face visible sans rotation et l'aura est figée (`--card-flip-turn: 0deg`, `--reveal-glow-from: 1`, keyframes sous `@media (prefers-reduced-motion: no-preference)`).
- **Accessibilité** : WCAG 2.2 AA ; axe à 0 violation `serious`/`critical` (tags de `e2e/a11y.spec.ts`), tolérances existantes seulement (`TAG_OPTION` nested-interactive, label-content-name-mismatch du bouton d'offre) ; tout couple texte/fond neuf entre dans `lib/contrast.test.ts` (≥ 4,5).
- **Aucune donnée inventée** : quand la maquette montre une donnée que l'API ne donne pas encore (présence, avatar d'un tiers, statistiques, vues…), la tâche d'écran rend la variante sans cette donnée ; la tâche backend qui l'apporte (Tasks 18 à 27) la branche ensuite.
- **Dépôt public** (M2-R1) : aucun secret, aucun nom de joueur de la démo (les pseudos des captures de M sont des inventions de M : ne pas les reprendre dans le dépôt, les amorçages du harnais prennent des noms neutres), **aucun nom de modèle d'IA dans les fichiers** (chaque tâche porte « Modèle : fort » ou « Modèle : courant », C1). Chaque commit finit, après une ligne vide, par les lignes d'attribution que donne la session du contrôleur, et par elles seules.
- **Contrôles de chaque tâche** (la CI reste verte après chaque tâche) :
  - rapides, hors verrou : `npm run typecheck && npm run lint && npm test && npm run coverage:recap` (90/90) ;
  - ciblés, **sous le verrou du banc** : `cd /home/user/wm-remake && flock /tmp/wm-banc.lock bash -c 'npm run build:test && PW_CHROMIUM_PATH=/opt/pw-browsers/chromium npx playwright test e2e/selectors.spec.ts <specs de la tâche>'` ; une tâche SQL fait aussi `npm run test:db` (sous le verrou : il détruit `.cache/pg`) et, si une réponse comparée par le contrat change, `npm run test:contract` ;
  - complets, sous le verrou, aux points de contrôle (fin des Tasks 8, 11b, 12c, 13c, 15c, 16d et 17, chaque tâche backend 18 à 27, Task 29) : `flock /tmp/wm-banc.lock bash -c 'npm run test:db && npm run build:test && npm run test:contract && PW_CHROMIUM_PATH=/opt/pw-browsers/chromium npm run test:e2e'` ;
  - fouilles (vides, sauf les exceptions dites) :
    - marque d'origine : `B=$(sed -n "s/^const ORIGINAL = '\(.*\)'$/\1/p" lib/brand.ts); grep -rniE "$(echo "$B" | sed 's/^wiki/wiki ?/')" app components public e2e` ;
    - marque par défaut en dur : `grep -rn "$(sed -n "s/^export const BRAND_DEFAULT = '\(.*\)'$/\1/p" lib/brand.ts)" app components public` ;
    - `grep -rn 'aria-label="Fermer"' app components` → seulement `components/card/CardModal.tsx` et `CardModal.test.tsx`, plus `NotificationPanel.tsx:71` jusqu'à la Task 6 et `auction-client.tsx:350` jusqu'à la Task 13b (état relevé le 2026-12-06) ;
    - `grep -rn "’" app components lib` (apostrophe typographique) ;
    - `grep -rn 'Rechercher par titre ou catégorie' app components` → seulement `CollectionToolbar.tsx` ;
    - `grep -rnoE 'id="[a-zA-Z][^"]*"' <fichiers touchés>` → chaque id trouvé est dans la liste blanche de la règle 8 (la fouille n'est pas vide : `/settings`, `/gate`, l'admin en ont) ; tout autre id fixe la fait échouer ;
    - `grep -rn '/tmp/claude' app components lib e2e public` → vide (aucun chemin de dossier temporaire de session dans le dépôt ; ce plan est relu dans le même but avant chacun de ses commits) ;
  - Node local 22.23.5 contre `.nvmrc` 24 (engines ≥ 22.22) : la CI tranche.
- **Un seul écrivain à la fois** : les tâches sont strictement séquentielles ; aucune ne commence avant le commit de la précédente.

## Décisions validées par l'utilisateur (2026-12-06)

- **V1. Barre latérale en quatre familles à intertitres** : Jouer (Paquets, Collection, Bataille) ; Échanger (Échanges, Marché, Toutes les cartes) ; Progresser (Succès, Classement) ; Communauté (Amis, Messages, Guilde). Pied : bloc profil (avatar, pseudo, « Profil », roue des Paramètres), solde juste dessous. Plus de solde en haut à droite au bureau.
- **V2. Téléphone** : barre basse à 5 onglets (Paquets, Collection, Bataille, Échanges, Marché) ; tout le reste par un menu ouvert depuis l'avatar, avec une pastille sur l'avatar (succès à réclamer, messages non lus, demandes d'ami) ; solde en haut.
- **V3. Compteurs** dans la barre latérale et la barre basse, Paquets et Collection compris.
- **V4. Paquets** : le panneau « Paquet PRO du jour » reste ; « Objectifs du jour » est gardé mais c'est un AJOUT ; « Série de 5 jours » est retirée.
- **V5. Révélation** : aura brume graduée par rareté — C : halo seul ; PC : une nappe ; R : deux nappes, éclats, bord irisé ; SR : rayons courts, flash ; UR : rayons longs, cœur chaud, vignette, onde ; L : seconde couche de rayons, rayons à travers la brume, flash doré, reflet. La carte arrive de dos puis se retourne en 3D ; seuls transform et opacity s'animent ; grain statique ; mouvement réduit respecté ; ordre des cartes de l'app (meilleure en dernier, R§2.2).
- **V6. Le bandeau bilan de la Collection et la barre latérale sont « parfaits »** : à reproduire tels quels.
- **V7. Tout ajout des maquettes est accepté** et signalé comme développement en plus (section « Ajouts » ; `docs/suivi.md`, « Ajouts du M6c ») : les ajouts qui demandent du backend sont des tâches **à faire** (5b, 18 à 27), pas des options ; seules restent ouvertes les règles qu'aucune maquette ne fixe (Q8, Q20, Q22, Q26).

## Choix par défaut du plan (chacun rouvrable, section « Questions ouvertes »)

- **J1. Une instance** de la cloche et du logo (un seul `header`, placé par la grille au bureau) : `e2e/shell.spec.ts:35-36`, `a11y.spec.ts:201-202` et les ~12 locators stricts de la cloche ne changent pas. Le **solde** existe en **deux instances dont une seule est visible** par largeur (en-tête `md:hidden` au téléphone, pied de la barre latérale au bureau, la barre latérale étant `hidden` au téléphone) : les locators `header button[title="Ouvrir la boutique"]` deviennent `page.locator('button[title="Ouvrir la boutique"]').filter({ visible: true })`. **Une seule pastille PRO visible par point de rupture** : sous `sm`, dans le menu d'avatar seulement (l'en-tête de 360 px n'a pas la place, A/fondation.md §2.4) ; de `sm` à `md`, dans l'en-tête à côté du solde ; dès `md`, dans le pied de la barre latérale à côté du pseudo, et `Balance` ne la rend plus (prop `pro={false}` en pied).
- **J2. Pas de menu d'avatar au bureau** : le pied de la barre latérale en tient lieu.
- **J3. Carte `lg` 288 × 420 inchangée** ; nouvelles tailles `mini` (56 × 78) et `vedette` (196 × 286).
- **J4. Textes de l'app gardés quand la maquette ne fait que les reformuler** (un libellé vérifié par un test ne change pas pour une reformulation) ; on prend de la maquette la structure, la hiérarchie, le style et les états ; les textes des **ajouts** viennent de la maquette, passés au « tu » et à la typographie française, apostrophes ASCII. Exceptions décidées ici, chacune avec son écart : h1 de l'arène « Contre <pseudo> » (Task 11b, E14), « Revanche » (Task 11b, E13), « Pas encore atteint » (Task 14, E12) ; confirmation de la défausse (Task 10, ajout) ; onglets et vides neufs que la structure impose (listés par tâche).
- **J5. Révélation** : libellés et commandes du contrat gardés (« Encore N cartes », « Continuer », boutons ronds, points, « Récapitulatif », « Retour aux paquets ») ; « Ouvrir un autre paquet » et « Voir dans la collection » s'ajoutent au récapitulatif **après** « Retour aux paquets » dans l'ordre du DOM (`pulls.spec.ts:156-157` : Tab depuis le titre « Récapitulatif » mène à « Retour aux paquets »).
- **J6. `type=number`** gardé pour les mises et la mise de départ (`SellBox.test.tsx:21-23`, `e2e/marketplace.spec.ts:271`).
- **J7. « Auction not found »** gardé (D§8.2).
- **J8. Listes d'onglets ARIA gardées** (marché, échanges, profil, guilde, classement « Vues du classement ») ; onglet Classement de la guilde gardé ; radios du quiz et « Valider ma réponse » gardés ; routes de l'arène inchangées ; cases à cocher stylées en interrupteurs sans changer de rôle (`getByRole('checkbox')`, `input[name="sounds"]`).
- **J9. Recharge de paquets et « meilleures chances » non construites par défaut** (G1 et G7 du M6b ; S « hors périmètre ») alors que les maquettes validées les montrent (`paquets--boutique`, `paquets--vide`) : **question ouverte Q26**, écart E18 consigné en attendant ; variante rendue décrite aux Tasks 9 et 16d ; `components/shop/ShopOffers.test.tsx:46-48` (aucune « cote », « réserve », « chance ») reste vrai.
- **J10. Textures** copiées dans `public/textures/` ; `M/textures/cuire.js` reste hors dépôt (provenance écrite dans `docs/DESIGN.md`, Task 29) ; `M/fonts/fine.woff2` non copiée (Inter couvre U+202F ; vérifié sur capture à la Task 2).
- **J11. `--color-rarity-l-dark` reste `#fa9931`** (le `#b7791f` de M est refusé).
- **J12. Compteurs** : servis par une clé `nav` ajoutée à `wm.shop_state` (option A de A/fondation.md §3) : la boutique est déjà relue à chaque navigation et au retour au premier plan par `ShopProvider` ; aucun sondage de 30 s ; une lecture en échec n'affiche **aucun** badge (jamais « 0 », ni un compte périmé : `ShopProvider` garde l'ancien `state` quand `failed` est vrai, les compteurs se masquent donc sur `failed`) ; le compteur Succès suppose que les succès atteints ont leur ligne : la coquille déclenche `POST /api/achievements/check` (route existante, limitée en SQL) au plus une fois toutes les 5 min par onglet, avec la même horloge que `/achievements` (Task 6) ; affichage `formatInt(n)` jusqu'à 9, « 9+ » dès 10 (règle de la cloche), sauf le compteur Paquets qui montre le nombre exact disponible (borné par la réserve).
- **J13. Liens de la barre latérale à 44 px** (`min-h-11`), 40 px seulement en fenêtre basse (`@media (min-width: 768px) and (max-height: 760px)`, viewport Playwright par défaut 1280 × 720 compris), jamais sous 36.
- **J14. « Se déconnecter »** dans le menu d'avatar en plus de `/settings` (même code, extrait en `lib/sign-out.ts`).
- **J15. Aura** sur la révélation (variante `scene`), la vitrine du profil (variante `vedette`), l'échelle d'aide (variante `vitrine`) ; jamais sur une grille, ni sur le chrome, ni dans le bandeau de la Collection (la maquette n'y a aucune carte vedette).
- **J16. `/profile` devient la vue de son propre profil** (maquette `profil.html`, écart E11) ; l'édition (avatar, pseudo, bio, visibilité) passe dans `/settings` ; la vitrine s'édite dans une modale « Ma vitrine ». Le `main h1` reste « Profil » (contrat : titre de `navEntry`, `shell.spec.ts:87-96`, `profile.spec.ts:649-657`), en `sr-only` si la maquette n'en montre pas ; le pseudo est un `h2` du héros.
- **J17. Pagination du haut** (Collection, catalogue) : un texte « Page x sur y » sans boutons, pour ne pas doubler les boutons « Précédent »/« Suivant » des tests stricts.

## Conflits trouvés

- **C1. Modèle recommandé par nom contre « aucun nom de modèle d'IA dans les fichiers »** : chaque tâche porte « Modèle : fort » (SQL, coquille, aura, contrat, écrans à forte reprise de tests) ou « Modèle : courant » ; le contrôleur traduit.
- **C2. Typographie française (U+202F, U+00A0) contre les chaînes exactes** (R§6.7, D§8.2, A/contraintes.md §3.1 et §5.4) : la typographie s'applique aux textes neufs ; les textes existants vérifiés gardent leur forme. Q11.
- **C3. Les maquettes vouvoient par endroits** (pages publiques, aide) : « tu » partout dans le neuf ; `e2e/auth.spec.ts:140` (« Nous vous enverrons… ») est mis à jour à la Task 17.
- **C4. A/fondation.md propose de remplacer `.reveal-glow*` et `.legendary-cinematic`** (globals.css:214-239) par `.ceremony[data-rarete]` : `e2e/pulls.spec.ts:315-331` vérifie `reveal-glow-*`, `div.glow-l`, `[data-motion]`, `[data-cinematic]`. Correctif : les classes et attributs restent posés ; leurs règles CSS peuvent être allégées ; `.ceremony[data-rarete]` et `.vignette` s'ajoutent. Leurs images-clés animent `translate`, `rotate` ou `scale` (`globals.css:36-67`, `:260-285`) : la règle « Mouvement » et les tests de la Task 8 les admettent (propriétés composées comme `transform`).
- **C5. La maquette met le pseudo et l'avatar dans le lien Profil et le compteur dans le texte des liens** : `e2e/shell.spec.ts:24` (texte exact) et `:30` (svg) casseraient. Correctif : lien Profil au seul texte « Profil » avec un svg `User`, pseudo et avatar en frères (lien étiré `after:absolute after:inset-0`, roue au-dessus en `z-10`) ; compteurs en frère du lien (patron de la cloche).
- **C6. Plafond des compteurs** : « 9+ » dès 10 (cloche, A/contraintes.md §3.3) contre « 99+ » (A/fondation.md). Retenu J12. Q3.
- **C7. Transport des compteurs** : option A (clé dans `shop_state`) contre B (`GET /api/nav`). Retenu A (J12) : zéro route, zéro magasin neuf. Prix : redéfinir `wm.shop_state` en entier, recaler `supabase/tests/40_stripe.test.sql:183` et `contract/spec/stripe.ts:18-30`. Q4.
- **C8. Libellés de révélation de la maquette** (« Suivante », « Ton paquet », rangée de mini-cartes à la place des boutons ronds et des points) contre le contrat (`e2e/pulls.spec.ts:80-141`) : J5.
- **C9. Règle du « à toi de jouer » en quiz** : A/jouer-bataille.md compte la défense par `pendingAttack.defenderId = moi`, comme `battleLine` (`components/battle/types.ts:112-113`), et non par `currentTurnUserId` : retenu.
- **C10. `M/` réutilise le placeholder de recherche de la Collection, des ids fixes et des « Fermer » nus** : interdits par les règles 3, 8 et 9.
- **C11. `docs/DESIGN.md` interdit « une gloire de rayons » et prescrit « Mobile : quatre entrées et Plus »** : contredit par E7 et E3, réécrit à la Task 29.
- **C12. `npm` dit next 16.4.6** alors que les analyses citent 16.4.2 : la mise à jour est déjà faite (`f183c66`) ; aucune incidence.
- **C13. Le flake connu de `e2e/admin.spec.ts`** (lignes 140, 248, parfois 20 ; S, « Reportés du M6b ») peut rougir un passage complet : il n'est pas causé par ce plan ; le relancer une fois avant d'enquêter.
- **C14. Ajouts backend qui redéfinissent les mêmes fonctions** (`open_pack` par O3 et O2 ; `shop_state` par 2400, O3 ; `nav_state` par 2400 et 2410 ; fonctions de bataille par O4 et O2 ; `profile_json` par O9, O10 et O8 ; `friendship_json` par O9 et O8 ; classements par O7 et O9 ; `guild_get` par O7 et O9 ; `guild_members` par O7, O9 et O8 ; `get_prefs` par O10 et O8) : une tâche faite plus tard sous un numéro plus petit serait écrasée, sur une base neuve appliquée dans l'ordre lexical, par une tâche déjà livrée, et la production (appliquée dans l'ordre chronologique) divergerait. Correctif : ordre fixé, règle R-num (section « Ajouts backend »), liste des fonctions et des conflits par tâche.

## Review Focus

- **Contrat DOM cassé en silence** (classe retirée, 14ᵉ lien dans `nav.hidden`, « Fermer » nu, id fixe, enfant de carte déplacé, placeholder de recherche recopié) → `e2e/selectors.spec.ts` vert après **chaque** tâche ; Tasks 1, 4, 6, 8, 29.
- **Fonction de l'app perdue** (paquets offerts, sons, push, lien staff, pied de page, crédits d'image, « Signaler l'image », boutique, abonnement, export, avatar) → chaque tâche liste ce qu'elle garde ; inventaire et captures de contrôle à la Task 29.
- **Compteur faux ou trompeur** (« 0 » sur une lecture en échec, compteur qui ne retombe pas après l'action, bataille comptée au mauvais joueur, paquets comptés sans la régénération) → Tasks 5, 6 ; relecture après action dans chaque tâche d'écran.
- **Mouvement** (propriété autre que transform, translate, rotate, scale ou opacity animée, boucle infinie en mouvement réduit, grain qui bouge, rotation visible en mouvement réduit, aura qui tourne avec la carte) → Tasks 7, 8 (`lib/aura.test.ts` lit `app/aura.css` ; E2E `getAnimations()`).
- **Marque et assets** (nom de marque en dur, marque d'origine, monogramme, fichier de M recopié, image générée) → fouilles de chaque tâche ; Tasks 4, 7, 17, 29.
- **Téléphone** (débordement à 360 px, cible sous 44 px, en-tête trop chargé avec une marque longue, feuille qui cache la barre basse) → Tasks 6, 9 à 17, 29.
- **Ajout qui change les règles du jeu sans décision** (Objectifs du jour) → Task 20 construite avec les valeurs de la maquette et les défauts de Q8 (fuseau, réserve pleine), qu'une réponse contraire rouvre ; `check_invariants() = '[]'`.
- **Migration écrasée ou divergente** (C14) → règle R-num, Task 28 (répétition de `deploy-m6c.sql` sur base fraîche, `md5` des fonctions `wm` = tête).
- **Doublon ou API écrite de mémoire** (U1, U2 : utilitaire réécrit, styles recopiés au lieu d'une classe ou d'un composant, documentation non lue) → revue de chaque tâche ; chaque rapport d'implémentation cite les pages de documentation lues.

## Fichiers

| Fichier | Rôle | Tâche |
|---|---|---|
| `e2e/selectors.spec.ts` | Filet du contrat DOM | 1, 17 (`.wm-belt-card`) |
| `app/globals.css`, `lib/contrast.test.ts`, `lib/format.ts`, `lib/format.test.ts`, `components/ui/button.ts` | Jetons, échelle typographique, formats, boutons | 2 |
| `components/ui/{Tabs,Badge,Amount,Empty,BackLink,GuildCrest,SeasonBadge}.tsx`, `components/ui/Countdown.tsx` (déplacé de `components/market/Countdown.tsx`), `components/ui/{Modal,HelpDialog,Avatar}.tsx`, `components/ui/toast.ts`, `components/ui/tabs.ts` | Primitives | 3 |
| `components/card/{Card,CardBack}.tsx`, `components/card/Card.test.tsx`, `components/packs/PackArt.tsx` | Carte, dos, paquet | 4 |
| `supabase/migrations/2400_wm_nav.sql`, `supabase/tests/41_nav.test.sql`, `supabase/tests/40_stripe.test.sql`, `contract/spec/stripe.ts`, `lib/shop.ts` | Lecture des compteurs | 5 |
| `app/(game)/layout.tsx`, `components/shell/{Sidebar,BottomBar,NavLink,Logo,Balance,Bell,NotificationPanel,AvatarMenu,NavCount}.tsx`, `components/shell/nav.ts`, `components/shop/ShopProvider.tsx`, `lib/sign-out.ts`, `app/(game)/settings/settings-client.tsx` | Coquille | 6 |
| `lib/aura.ts`, `lib/aura.test.ts`, `components/fx/Aura.tsx`, `app/aura.css`, `public/textures/{brume,grain}.webp` | Aura | 7 |
| `components/packs/PackOpening.tsx` | Retournement, cérémonie | 8 |
| `app/(game)/pulls/*`, `components/packs/*` | Paquets | 9 |
| `app/(game)/collection/*`, `components/collection/*`, `components/card/{CardModal,SellBox,TagPicker}.tsx` | Collection, fiche | 10 |
| `app/(game)/battle/**`, `components/battle/*` | Bataille : lobby, arène | 11a, 11b |
| `app/(game)/trades/**`, `components/trades/*` | Échanges : liste, détail, composition | 12a, 12b, 12c |
| `app/(game)/marketplace/**`, `app/(game)/global-collection/*`, `components/market/*` | Marché, enchère, catalogue | 13a, 13b, 13c |
| `app/(game)/achievements/*`, `app/(game)/leaderboard/*`, `components/ui/DataTable.tsx` | Succès, classement | 14 |
| `app/(game)/friends/*`, `app/(game)/dms/*`, `app/(game)/guild/*`, `components/guild/*` | Communauté : amis, messages, guilde | 15a, 15b, 15c |
| `app/(game)/profile/**`, `app/(game)/settings/*`, `components/settings/*`, `components/shop/*` | Compte : paramètres, profil, profil d'un autre, boutique | 16a, 16b, 16c, 16d |
| `app/(public)/**`, `components/auth/*`, `components/legal/*` | Pages publiques | 17 |
| `supabase/migrations/2410_wm_collection.sql`, `supabase/tests/42_collection.test.sql`, `contract/spec/collection.ts`, `app/api/my-collection/{seen,new,progress}/route.ts`, `lib/shop.ts` | Collection côté serveur (nouvelles, `counts.collection`, prochain succès) | 5b |
| `supabase/migrations/24{20..90}_*.sql`, `2500_*.sql`, `2510_*.sql` (numéros : règle R-num), `supabase/tests/43_*.test.sql` à `52_*.test.sql` (un numéro par tâche backend, dans l'ordre des Tasks 18 à 27 : 43 O3, 44 O4, 45 O2, 46 O5, 47 O6, 48 O7, 49 O9, 50 O10, 51 O8, 52 O11), `contract/spec/*.ts` | Ajouts backend | 18 à 27 |
| `.superpowers/sdd/2026-12-06-m6c-interface-jeu/{make-deploy-m6c.sh,deploy-m6c.sql}` (non versionnés), `docs/verifications.md` | Livraison | 28 |
| `docs/DESIGN.md`, `docs/suivi.md`, `docs/decisions-graphify.md`, `docs/superpowers/HANDOFF.md` | Passation (`docs/suivi.md` : chaque tâche y écrit ses écarts et ses ajouts) | 2 à 27, 29 |

## Recette de vérification visuelle

Elle sert à chaque tâche à partir de la Task 2 ; la Task 1 l'installe.

1. **Banc et verrou** (A/contraintes.md §4.1) : passerelle 54321 (faux Stripe, faux Turnstile « dev-bypass »), PostgREST 54322, GoTrue 54323, Mailpit 54324/54325, PostgreSQL jetable 54329 (`.cache/pg`), `next start` 3100 (sans porte) et 3101 (porte, mot de passe « test-gate »), `next dev` 3102 facultatif. Verrou unique **`/tmp/wm-banc.lock`**, global à la machine (tous les worktrees) : sous le verrou, `build:test`, `test:db` (détruit `.cache/pg`), `test:contract`, `test:e2e`, les captures et toute session `next dev` branchée sur le banc. `assertFree` réessaie les ports jusqu'à 65 s ; arrêt par SIGTERM. Worktree neuf : `npm ci` puis `bash scripts/get-tools.sh`.
2. **Harnais S** (hors dépôt) :
   - `ln -s /home/user/wm-remake/node_modules S/node_modules` ;
   - `S/capture.config.ts` reprend `playwright.config.ts` : `testDir: S`, `use.baseURL 'http://127.0.0.1:3100'`, `launchOptions.executablePath = process.env.PW_CHROMIUM_PATH`, `webServer: { command: 'node contract/serve.ts', cwd: '/home/user/wm-remake', url: 'http://127.0.0.1:3101/api/health', reuseExistingServer: false, timeout: 120_000, gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 } }`, `workers: 1` ;
   - `S/capture.spec.ts` importe `/home/user/wm-remake/e2e/fixtures.ts` **par chemin absolu** (il lit `../.cache/backend.json` relativement à lui-même) et en tire `test`, `expect`, `makePlayer`, `sql`, `giveCopies`, `imageCopy`, `befriend`, `makeGuild`, `cookieFor`, `routeOnce`.
3. **Joueur et données réalistes** (noms neutres, jamais ceux de M) :
   - joueur principal par `login({ username: 'capture_' + suffixe, balance: 12480, pro: true })` ;
   - cartes à image : insérer dans `public.cards` les cartes de `M/data-r3.js` (titre, palier, atk, def, vues) avec `image_url = 'https://upload.wikimedia.org/capture/<fichier>'` fictif, puis `wm.grant_copy` ; à la capture, `page.route('https://upload.wikimedia.org/**', r => r.fulfill({ path: M + '/img/<fichier>', headers: { 'Access-Control-Allow-Origin': '*' } }))` — **aucune requête réelle** (le bac à sable reçoit 429) ; les cartes insérées sont supprimées en `finally` avec leurs copies ;
   - collection : `giveCopies(u, r, n)` pour chaque rareté, `imageCopy(u)`, favoris (`user_cards.starred`), vitrine, `wishlist_items` ;
   - social : `befriend(a, b)`, `wm.friend_request` en attente, `public.chat_messages` non lus, `public.notifications` lues et non lues, `makeGuild(leader, members, name)`, `wm.guild_wish_set` ;
   - jeu : `wm.battle_create` puis `wm.battle_action` (accept, submit_deck) pour « à toi de jouer », `wm.create_trade` en attente, `wm.create_auction` + `wm.place_bid`, `wm.achievements_check` (succès à réclamer), `profiles.packs_remaining` ;
   - `wm.config` changé seulement en `try`/`finally` ; nettoyage : guildes, puis `delete from auth.users where id in (…)`.
   - **Amorçage des états** (planifié, pas improvisé) : `S/amorcage.ts` exporte un amorçage par famille, **réutilisant les fixtures et les aides des specs existantes** (`makePlayer`, `giveCopies`, `imageCopy`, `befriend`, `makeGuild`, `sql`, `routeOnce`, et les aides de données de `e2e/trades.spec.ts`, `e2e/marketplace.spec.ts:137-139`, `e2e/battle.spec.ts`, `e2e/guild.spec.ts`) : `amorceBase` (joueur principal, collection, cartes à image ; Task 1), `amorceJouer` (paquets, révélation, collection, fiche ; Task 1), puis chaque tâche d'écran ajoute la sienne (`amorceBataille` 11a, `amorceEchanges` 12a, `amorceMarche` 13a, `amorceProgresser` 14, `amorceCommunaute` 15a, `amorceCompte` 16a, `amorcePublic` 17), que ses sous-tâches b, c, d étendent pour les états qu'elles capturent (chaque tâche d'écran nomme le sien dans ses Files et au début de son Step « Captures »). Un état qui n'est qu'un dialogue, une aide, un onglet ou une saisie s'obtient par un clic sur l'état de base, sans amorçage propre ; un état d'erreur (`500`, `429`, introuvable) par `routeOnce`. Chaque tâche ne capture que les états qu'elle liste.
4. **Lancer sous le verrou** :
   `export WM_M6C=${WM_M6C:-/home/user/wm-m6c}; cd /home/user/wm-remake && flock /tmp/wm-banc.lock bash -c 'npm run build:test && PW_CHROMIUM_PATH=/opt/pw-browsers/chromium npx playwright test --config S/capture.config.ts --trace off [--grep <écran>]'`.
   Itération facultative : `next dev -p 3102` avec les variables de `startNext` (`NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_test`, `SUPABASE_SECRET_KEY=sb_secret_test`, `TURNSTILE_*`, `CRON_SECRET=test-cron`, `STRIPE_*` factices, `STRIPE_API_URL` vers la passerelle), banc lancé et verrou tenu toute la session ; la vérification finale se fait toujours sur `build:test`.
5. **Capturer** : contextes bureau `{ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }` et téléphone `{ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }` (ceux de `M/capture.js`) ; toujours `page.goto` avant une capture (Activity garde des pages cachées : locators `visible`) ; attendre `document.fonts.ready` et le sélecteur READY de la route (`e2e/a11y.spec.ts:32`) ; `page.screenshot({ path, fullPage: false, animations: 'disabled', caret: 'hide' })` pour chaque état, bureau et téléphone ; la variante `fullPage: true` seulement pour l'état par défaut de chaque écran (≈ 2 captures par état au lieu de 4) ; révélation : une capture par palier (C, PC, R, SR, UR, L) en `reducedMotion: 'reduce'`, plus une à mi-retournement en mouvement normal ; dialogues ouverts (menu d'avatar, notifications, boutique, modale de carte, aides). Nommage aligné sur `M/shots` : `S/app/<nom>[--etat]-bureau.png`, `-tel.png`, `-bureau-plein.png`, `-tel-plein.png`.
6. **Comparer** : `montage S/app/<nom>-bureau.png M/shots/<nom>-bureau.png -tile 2x1 -geometry +16+0 -background '#222' S/cmp/<nom>-bureau.png`, puis lire l'image (outil Read). On juge structure, hiérarchie, couleurs, espacements, états ; un chiffre différent (données différentes) ne compte pas. `compare -metric AE -fuzz 10%` seulement entre deux captures de l'app (avant / après une retouche). Dans la même passe : axe (tags de `a11y.spec`), 360 px sans défilement horizontal, cibles ≥ 44 px au téléphone. Non comparables à M (absents des maquettes, capturés pour prouver qu'ils ont survécu) : pied de page, espace admin, `/gate`, `/credits`, « Paquets offerts », « Signaler l'image », crédits d'image. Chaque tâche consigne dans son rapport la liste des paires comparées et les écarts restants.

---

### Task 1: Filet du contrat DOM, harnais de capture, captures « avant »

Modèle : fort · un relecteur : exhaustivité du contrat. La revue vérifie U1 et U2 (pages de documentation lues et citées dans le rapport, aucun doublon).

**Files:**
- Create: `e2e/selectors.spec.ts`
- Hors dépôt : `$WM_M6C/` (copie durable de M et A, Step 0), `S/capture.config.ts`, `S/capture.spec.ts`, `S/amorcage.ts` (`amorceBase`, `amorceJouer`), `S/app/avant/*.png`

**Interfaces:**
- Consumes : `e2e/fixtures.ts` (`test`, `login`, `makePlayer`, `giveCopies`, `imageCopy`, `befriend`, `sql`, `routeOnce`), les specs existantes comme modèle de données (`e2e/marketplace.spec.ts:137-139`, `e2e/trades.spec.ts`, `e2e/pulls.spec.ts`).
- Produces : `e2e/selectors.spec.ts`, un `test.describe` par famille, chacun vert sur `f183c66` **avant** tout restylage, rejoué après chaque tâche :
  - **coquille** (1280 × 800, `/pulls`) : `body > div.flex.h-dvh` ; `nav[aria-label="Navigation principale"].hidden.w-64.md\:flex` visible ; `nav.hidden a` compte 13 (sans filtre) ; l'ensemble des `href` de `nav.hidden a` = les 13 de `components/shell/nav.ts`, et pour chaque `href` son `svg` a pour `classList[1]` l'icône attendue (**comparaison par ensemble, pas par ordre** : l'ordre change en E1) ; `nav.hidden a[aria-current="page"]` a les classes `bg-[var(--color-accent)]/10 text-[var(--color-accent)]` ; `main.min-h-0.flex-1.overflow-y-auto` ; `a[href="/pulls"] > h1` compte 1 ; `button[type="button"][aria-label="Notifications"]` compte 1, sa classe commence par `relative p-2 rounded-xl ` ; `button[type="button"][aria-haspopup="dialog"][title="Ouvrir la boutique"]` : exactement un visible ; `html[lang="fr"]` ; dans `main`, le pied avec les liens `/credits`, `/terms`, `/rules`, `/privacy` ; `nav a[href="/credits"]` compte 0 ; `[aria-label="Fermer"]` compte 0 ;
  - **coquille téléphone** (390 × 844) : `nav[aria-label="Navigation principale"].md\:hidden.order-last` a la classe `pb-[calc(6px+env(safe-area-inset-bottom,0px))]` ; toute cible de `header a, header button, nav.order-last a, nav.order-last button` ≥ 44 − 0,01 ; aucun défilement horizontal à 360 px ;
  - **carte** (`/collection`, une copie de chaque rareté) : classes de la racine d'une carte de grille ; liste ordonnée des classes des enfants existants (préfixe, pour tolérer les enfants ajoutés en fin à la Task 4) ; bouton nommé du titre dans `h3` ;
  - **modale de carte** : `role=dialog` `aria-modal="true"`, tablist « Vue de la carte », un `[aria-label="Fermer"]` dans le dialogue, boutons « Mettre aux enchères » et « Défausser » ;
  - **révélation** (`/pulls`, ouverture d'un paquet) : `[data-stock-bar] > *` compte 10 ; région « Paquet PRO du jour » ; `div.animate-card-flip.relative.touch-none.cursor-grab` ; statut aria-live `^Carte 1 / 5 : .+, ` ; « Carte précédente », « Carte suivante », points « Aller à la carte 1 » ; après la dernière carte, région « Récapitulatif » avec 5 `div[class*="glow-"]` et « Retour aux paquets » ;
  - **R§6.8** : une vente posée par `sql` → `div#marketplace-auction-<id> > a.card-frame.block.p-3`, avec `time[datetime].text-amber-600.tabular-nums` et `p.truncate` ; une offre d'échange → `[aria-label="Voir le détail de l'échange"]` avec un `time[datetime]` ; placeholder « Rechercher par titre ou catégorie... » : 1 sur `/collection`, 0 sur `/global-collection`, `/battle`, `/trades/new?with=<ami>`, `/marketplace`, `/profile` ; `#friend-list-search` sur `/friends` ; `#signup-form`, `#username`, `#email`, `#password` sur `/signup`, `#email`, `#password` sur `/login` ; `main .card-frame > img` sur `/profile` d'un joueur avec vitrine ; `input[name="sounds"]` sur `/settings` ; onglet actif du marché `border-b-2 border-amber-500 text-amber-600` ; onglet actif des échanges `border-b-2 border-[var(--color-accent)] text-[var(--color-accent)]` ;
  - **grilles et bandeaux du contrat** (ajoutés au filet, revue du 2026-12-06) : `/global-collection` → `main div.flex.flex-wrap.justify-center.gap-3 > div[class*="glow-"]` compte 50, aucun `div.relative.isolate.group` ni `div.absolute.top-2.right-2` dans la grille (`global-collection.spec.ts:9-11`, `:35-40`), chaque `div[class*="glow-"]` de la page contient un `h3` ; `/collection` → grille `div.flex.flex-wrap.justify-center.gap-3` dont chaque enfant est un `div.relative.isolate.group` contenant la carte (`collection-client.tsx:337`, `:342`) ; `/marketplace` → `div.flex.flex-wrap.justify-center.gap-3 > div[id^="marketplace-auction-"]` (`market-client.tsx:250`) ; bandeau `main .card-frame` « cartes au total » de `/global-collection` (et « Recherche active : pas de décompte par rareté ni de total exact » sur une recherche ; `global-collection.spec.ts:31-33`) ; pastilles de rareté (`RarityChips`) : ordre L, UR, SR, R, PC, C, style inline `background-color: var(--color-rarity-<x>)30`, `opacity-80` sur une non choisie quand une autre l'est (`RarityChips.test.tsx`) ; `select[aria-label="Trier les cartes"]` sur `/collection` ; une offre d'échange → `svg.lucide-arrow-left-right` (`trades.spec.ts:106`), couleur de statut (`.text-amber-600`, `.text-red-400`, `.text-green-400`, `.text-[var(--color-foreground)]/60`, `.text-sky-400` selon le statut, `TradeCard.test.tsx:30`), pastilles de cartes au fond inline `var(--color-rarity-<x>)22` (`ItemChips.tsx:13`) ; pastille ami `span.rounded-full.bg-sky-300\/65` (`global-collection.spec.ts:102`) ; bascule « Liste de souhaits » avec `svg.lucide-bookmark` (`global-collection.spec.ts:135`) ; 404 : `/route-inexistante` → titre de document exactement « Page introuvable » (`contract/spec/gate.ts:64`) et titre « Page introuvable » (`admin.spec.ts:24`).
- [ ] **Step 0 (contrôleur) : installer `WM_M6C`** : `export WM_M6C=${WM_M6C:-/home/user/wm-m6c}; mkdir -p "$WM_M6C"` puis copier dedans, depuis le dossier de travail de la session de conception (chemin connu du contrôleur, jamais écrit dans le dépôt), `maquettes-r5/` (M : pages, styles, scripts, textures, `shots/`, `rapports/`, `planches/`, `parcours/` ; M ne contient aucune capture ni image de l'original : le vérifier, et exclure tout fichier qui en viendrait) et `r6/analyse/` (A) ; `tar czf "$(dirname "$WM_M6C")/wm-m6c.tar.gz" -C "$(dirname "$WM_M6C")" "$(basename "$WM_M6C")"` (soit `/home/user/wm-m6c.tar.gz`, hors du dépôt) pour les autres machines ; `git -C /home/user/wm-remake status --porcelain | grep -iE 'wm-m6c|maquettes|\.tar\.gz'` → vide ; vérifier `ls "$WM_M6C/maquettes-r5/shots" | wc -l` = 467 et la présence de `textures/brume.webp`, `textures/grain.webp`, `_aura-source/`.
- [ ] **Step 1: Écrire `e2e/selectors.spec.ts`** (hygiène E2E de la règle 14 ; chaque valeur ci-dessus recopiée d'un test existant, citer en commentaire le fichier:ligne source).
- [ ] **Step 2: Le faire passer sur `f183c66`** : `flock /tmp/wm-banc.lock bash -c 'npm run build:test && PW_CHROMIUM_PATH=/opt/pw-browsers/chromium npx playwright test e2e/selectors.spec.ts --repeat-each 2'` → vert. Un rouge ici est un sélecteur mal recopié, jamais une raison de changer l'app.
- [ ] **Step 3: Installer le harnais S** (Recette, points 2 à 4), écrire `S/amorcage.ts` (`amorceBase`, `amorceJouer`, Recette point 3) et capturer l'app **avant** la refonte, bureau et téléphone, chaque route de jeu et publique dans son état par défaut, dans `S/app/avant/`.
- [ ] **Step 4: Contrôles rapides** → vert.
- [ ] **Step 5: Commit** — `test(e2e): filet des sélecteurs du contrat DOM (coquille, carte, modale, révélation, R§6.8) avant la refonte « jeu »`

---

### Task 2: Jetons, échelle typographique, boutons, formats (E10)

Modèle : courant · un relecteur. La revue vérifie U1 et U2 (pages de documentation lues et citées dans le rapport, aucun doublon).

**Files:**
- Modify: `app/globals.css`, `lib/contrast.test.ts`, `components/ui/button.ts`, `lib/format.ts`, `lib/format.test.ts`, `docs/suivi.md`

**Interfaces:**
- Produces :
  - jetons ajoutés dans `@theme static` (hex à 6 chiffres, aucun renommage) : `--color-accent-edge: #1a8a61`, `--color-coin: #fcd34d`. Les autres jetons de `M/jeu.css:15-34` existent déjà sous leur nom de l'app (`surface #151917`, `surface-light #1e2421` = « surface-2 », `border #2b322e`, `foreground #f2f4f3`, `accent-light` = « accent-l », `accent-foreground` = « accent-ink », `--ease-out-expo` = « ease ») : ne rien dupliquer ; « line-strong » = `border-[var(--color-foreground)]/40` (déjà employé par `ghost`) ;
  - classes de composants (`@layer components`) : `.panel` = `card-frame` + `p-[18px]` (toujours avec `card-frame` dans le JSX, jamais à sa place) ; `.panel-h` (en-tête de panneau, `h2` en `text-[17px] font-bold`) ; `.eyebrow` (sur-titre, `text-xs font-bold uppercase tracking-wide text-[var(--color-foreground)]/70`) ; `.big` = `text-[28px] md:text-[40px] font-extrabold tabular-nums` ; `.stat` = `text-[26px] font-extrabold tabular-nums` ; titre de modale `text-xl font-bold` ; titre de page inchangé (`PageHeader`) ;
  - `components/ui/button.ts`, chaînes ajoutées (les quatre existantes ne changent pas) : `play` (`inline-flex min-h-[60px] min-w-[260px] items-center justify-center gap-2 rounded-2xl bg-[var(--color-accent)] px-6 text-[22px] font-extrabold text-[var(--color-accent-foreground)] shadow-[0_5px_0_var(--color-accent-edge)] transition-transform active:translate-y-[3px] active:shadow-[0_2px_0_var(--color-accent-edge)] aria-disabled:cursor-progress aria-disabled:opacity-80 motion-reduce:transition-none`) ; `playSm` (même chose à `min-h-12 min-w-0 text-base`) ; `proCta` (violet `#a78bfa`, texte `#1a1033`, couple ajouté à `contrast.test.ts`) ; `line` (contour 44 px) ; `ghostSm` (`ghost` à `text-xs px-3`, toujours `min-h-11`) ; `claim` (44 px, accent, pour « Réclamer ») ; `iconBtn` (`inline-flex size-11 items-center justify-center rounded-xl hover:bg-[var(--color-surface-light)]`) ; `pressed` (état `aria-pressed="true"`) ; `linkAccent` (lien accent dans une phrase, exempt de 44 px car en ligne) ;
  - `lib/format.ts` : `formatAgo(iso: string, now = Date.now()): string` (« à l'instant » < 1 min, « il y a N min », « il y a N h », « hier », puis `formatShortDate`) ; `ordinal(n: number): string` (« 1er » pour un joueur, « 1re » pour une guilde par `ordinal(n, 'f')`, « 2e »…) ; **pas de `formatDuration`** tant que `formatRemaining`/`formatCountdown` (`lib/format.ts:10-16`) couvrent l'affichage.
- [ ] **Step 1: Tests qui échouent** : `lib/format.test.ts` (`formatAgo` aux bornes 59 s, 60 s, 59 min, 60 min, 23 h, hier, avant-hier ; `ordinal(1)` = « 1er », `ordinal(1, 'f')` = « 1re », `ordinal(2)` = « 2e », `ordinal(11)` = « 11e ») ; `lib/contrast.test.ts` : couples neufs `#062b1e` sur `#34d399` (bouton `play`), `#1a1033` sur `#a78bfa` (`proCta`), `#fcd34d` sur `#151917` (montants en pièce), chacun ≥ 4,5 ; valeurs figées de `:98-100` inchangées.
- [ ] **Step 2: `npm test`** → échec.
- [ ] **Step 3: Implémenter** ; vérifier sur une capture de `/pulls` qu'un nombre de 5 chiffres (`formatInt(12480)`) rend l'espace fine sans glyphe de repli (J10).
- [ ] **Step 4: Consigner E10** dans `docs/suivi.md` (sous-point « interface « jeu » (M6c) » de la liste des écarts permis) et **créer la section « Ajouts du M6c (développement en plus, validé le 2026-12-06) »** sous « M7 — Parité et qualité » (en-tête de tableau : écran, ajout, fichier, tâche ; vide à ce stade), que chaque tâche suivante remplit (Global Constraints, « Ajouts consignés »).
- [ ] **Step 5: Contrôles rapides ; ciblés** `e2e/selectors.spec.ts e2e/a11y.spec.ts` → vert.
- [ ] **Step 6: Commit** — `feat(ui): jetons accent-edge et pièce, échelle typographique « jeu », boutons play et dérivés, formatAgo et ordinal (Écart E10 consigné dans docs/suivi.md, section « Ajouts du M6c » ouverte)`

---

### Task 3: Primitives — onglets, badges, montants, vides, retour, blason, saison, avatar, modale à placements, aide, toasts

Modèle : courant · un relecteur. La revue vérifie U1 et U2 (pages de documentation lues et citées dans le rapport, aucun doublon).

**Files:**
- Create: `components/ui/Tabs.tsx`, `components/ui/Badge.tsx`, `components/ui/Amount.tsx`, `components/ui/Empty.tsx`, `components/ui/BackLink.tsx`, `components/ui/GuildCrest.tsx`, `components/ui/SeasonBadge.tsx`, `components/ui/primitives.test.tsx`
- Move: `components/market/Countdown.tsx` → `components/ui/Countdown.tsx` (`git mv`, aucun second compte à rebours) ; imports mis à jour : `components/market/AuctionTile.tsx:5`, `app/(game)/marketplace/[auctionId]/auction-client.tsx:9`, `app/(game)/trades/[id]/trade-client.tsx:7`, `app/(game)/battle/[id]/arena-client.tsx:10`
- Modify: `components/ui/Modal.tsx`, `components/ui/HelpDialog.tsx`, `components/ui/Avatar.tsx`, `components/ui/toast.ts`, `app/globals.css`

**Interfaces:**
- Consumes : `tabKey` (`components/ui/tabs.ts:4`), `formatInt`, `wikibidous`, `WCoin`, `Countdown` existant (`components/market/Countdown.tsx`, déplacé).
- Produces (signatures ; présentation pure, testable par `renderToStaticMarkup` comme `Bell.test.tsx`) :
  - `Tabs<T extends string>({ label, tabs, value, onChange, counts? }: { label: string; tabs: readonly { id: T; label: string }[]; value: T; onChange(t: T): void; counts?: Partial<Record<T, number>> })` : `role=tablist` nommé, `role=tab` `aria-selected`, flèches par `tabKey`, ids par `useId`, compteur en `span` dans l'onglet ; `classNameActive` en prop pour que le marché garde `border-b-2 border-amber-500 text-amber-600` et les échanges `border-b-2 border-[var(--color-accent)] text-[var(--color-accent)]` (classes ajoutées, jamais retirées) ; `TabLinks` (même rendu en liens `aria-current="page"`) seulement là où l'app a déjà des liens ;
  - `Badge({ tone, children }: { tone: 'accent' | 'gold' | 'alert' | 'neutral' | 'pro'; children: ReactNode })` ;
  - `Amount({ n, size = 'md' }: { n: number; size?: 'sm' | 'md' | 'lg' })` : `WCoin` + `formatInt(n)` + sr-only ` wikibidou(s)` ;
  - `Countdown({ endAt, over = false, className }: { endAt: string; over?: boolean; className?: string })` : **le composant du marché déplacé**, signature et rendu gardés (`time[dateTime]` aux classes `text-amber-600 tabular-nums`, contrat R§6.8, `trades.spec.ts:138`, « Terminée », rendu serveur nul, horloge `subscribeClock`/`serverNow`) ; `className` **s'ajoute** aux classes gardées (règle 1) ;
  - `Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode })` : `p[tabIndex=-1]` focalisable pour le focus après suppression ;
  - `BackLink({ href, children }: { href: string; children: string })` : `ArrowLeft` + texte, 44 px ;
  - `GuildCrest({ name, size = 40, mine = false }: { name: string; size?: number; mine?: boolean })` : pictogramme `Castle` lucide sur fond dérivé du nom (aucune image), `aria-hidden` ;
  - `SeasonBadge({ season, endsAt }: { season: string; endsAt: string })` : « Saison S53 · fin dans … » (garder « Saison S53 » en texte, `e2e/guild.spec.ts:688`) ;
  - `Avatar` : tailles ajoutées `xs` (28 px) et `md` (38 px) ; `sm`, `lg` inchangées ;
  - `Modal` : prop `placement?: 'center' | 'sheet' | 'anchor-bell'` (défaut `'center'`, rendu actuel inchangé) ; `'sheet'` : au téléphone, feuille du bas (`rounded-t-[22px]`, `div.sheet-grip[aria-hidden]`, `max-h-[88dvh]`, `pb` de la zone sûre), centrée dès `md` ; `'anchor-bell'` : feuille au téléphone ; dès `md`, panneau `fixed w-[400px] max-h-[calc(100dvh-96px)]` placé par mesure de l'ancre, reçue par une prop `anchor: RefObject<HTMLElement | null>` (obligatoire avec `'anchor-bell'`) : au montage (`useLayoutEffect`) et sur `resize`, `const r = anchor.current!.getBoundingClientRect()`, `left = Math.max(12, Math.min(r.left, innerWidth - panel.offsetWidth - 12))`, `top = r.bottom + 10`, en styles inline ; la flèche `::before` est à `left: calc(var(--fleche) - 7px)` avec `--fleche = Math.round(r.left + r.width / 2 - left)` px (port de `M/jeu.js:405-420` et de `M/jeu.css:493-494`) ; sous `md` (`matchMedia('(max-width: 767px)')`), les styles inline sont effacés et le panneau rendu en feuille ; aucune classe `left-4` ni `top-16` ; focus, Échap, voile, piège de Tab : ceux de `Modal`, inchangés ;
  - `HelpDialog({ children, title = 'Comment ça marche ?' })` : le déclencheur garde son nom accessible exact (`e2e/pulls.spec.ts:635`) ; au téléphone, icône seule de 44 px (texte en sr-only), texte visible dès `sm` ; bouton de fin « Compris » ; fermeture « Fermer l'aide » ;
  - `toast` : `#wm-toasts` (`role=status`, hors React) restylé (pastille sombre, bord accent), à 86 px du bas au téléphone pour passer au-dessus de la barre basse, `bottom-6` dès `md`.
- **États de maquette** : `M/composants.html` (défaut, `?etat=aide`) ; `M/COMPOSANTS.md`.
- [ ] **Step 1: Tests qui échouent** (`components/ui/primitives.test.tsx`) : `Tabs` (rôles, `aria-selected`, compteur, classes actives transmises) ; `Amount(1)` contient « wikibidou » et `Amount(2)` « wikibidous » ; `Empty` rend un `p` `tabindex="-1"` ; `HelpDialog` : le déclencheur a le nom « Comment ça marche ? » quel que soit le placement ; `Modal placement="sheet"` contient `sheet-grip`.
- [ ] **Step 2: `npm test`** → échec ; **Step 3: Implémenter.**
- [ ] **Step 4: Contrôles rapides ; ciblés** `e2e/selectors.spec.ts e2e/pulls.spec.ts e2e/a11y.spec.ts e2e/marketplace.spec.ts e2e/trades.spec.ts e2e/battle.spec.ts` → vert (le restylage de `HelpDialog` et des toasts touche `/pulls` ; le déplacement de `Countdown` touche le marché, l'échange et l'arène) ; `grep -rn 'market/Countdown' app components` → vide.
- [ ] **Step 5: Captures** : aucune route de démonstration n'entre dans l'app ; comparer les primitives là où elles servent déjà, `/pulls` aide ouverte et un toast, contre `paquets--aide-bureau.png`, `paquets--aide-tel.png` et `M/composants.html` (lu en place).
- [ ] **Step 6: Commit** — `feat(ui): primitives « jeu » (onglets, badges, montants, vides, retour, blason, saison), compte à rebours du marché déplacé dans ui, modale en feuille ou ancrée, aide et toasts restylés`

---

### Task 4: Carte — mini, vedette, liseré, reflet, halo à trois couches, « Brillante », dos, paquet

Modèle : fort · un relecteur : contrat de la carte. La revue vérifie U1 et U2 (pages de documentation lues et citées dans le rapport, aucun doublon).

**Files:**
- Create: `components/card/CardBack.tsx`, `components/packs/PackArt.tsx`
- Modify: `components/card/Card.tsx`, `components/card/Card.test.tsx` (seulement si la liste complète des enfants y est comparée, voir Step 1), `components/market/AuctionTile.test.tsx:62-64` (attend `'✨'` : voir « Brillante » ci-dessous), `app/globals.css`

**Interfaces:**
- Consumes : `brand` (`lib/brand.ts`), `RARITY`/libellés (`lib/rarity.ts`).
- Produces :
  - `Card` : tailles ajoutées `mini` (`w-14 h-[78px]`, 56 × 78) et `vedette` (`w-[196px] h-[286px]`, rendu complet du contrat : `glow-<r>`, `h3`, enfants dans l'ordre) ; `lg` et grille inchangées (J3). En `mini`, **rendu à part** (ce n'est pas une carte du contrat R§6.4) : racine `div[role="img"][aria-label="<titre>, <Rareté>"]` aux classes `relative overflow-hidden rounded-[9px]` (un seul rayon) et un liseré de rareté (`border` à `var(--color-rarity-<r>)`), **aucune classe contenant `glow-`** (un `div[class*="glow-"]` porte toujours un `h3`, R§6.8), ni `h3`, ni bouton de titre, ni favori, ni stats (la mini-carte n'est jamais la seule porte vers la fiche) ;
  - deux enfants **ajoutés en fin**, après le voile L, jamais entre des enfants existants : `div.card-line[aria-hidden]` (`pointer-events-none absolute inset-[3px] rounded-[13px] border-[1.5px] z-[25]`, couleur `color-mix(in srgb, var(--color-rarity-<r>-dark) 42%, transparent)`) ; `div.card-sheen[aria-hidden]` pour SR, UR et L seulement (reflet en `transform`, statique en mouvement réduit) ;
  - `glow-c` … `glow-l` (noms inchangés) : trois ombres empilées, opacités de la couche externe 28, 28, 36, 50, 58, 72 % de C à L ;
  - « Brillante » : le ✨ devient un point `span[role="img"][aria-label="Brillante"]` **qui garde le glyphe ✨ en `span.sr-only`** (texte du DOM inchangé : `AuctionTile.test.tsx:62-64` et tout test qui lit `'✨'` restent verts sans changement ; le texte « Brillante » de l'aria-live de la révélation ne change pas) ;
  - `CardBack({ size }: { size: 'grid' | 'lg' | 'vedette' | 'mini' })` : `div[role="img"][aria-label="Carte encore cachée"]`, motif CSS, `brand.prefix` en accent + `brand.rest` (repli `brand.name` si `prefix` nul) ; aucun monogramme ;
  - `PackArt({ size = 'lg' })` : SVG écrit à la main, `aria-hidden`, nom de la marque par `brand.prefix` et `brand.rest`, « 5 cartes » lu par l'appelant (jamais en dur dans le SVG).
- **États de maquette** : cartes de `M/collection.html`, `M/carte.html`, `M/revelation.html?etat=recap` (mini) ; `M/paquets.html` (paquet) ; dos dans `M/revelation.html` (premier temps du retournement) et `M/collection.html?etat=vide` (éventail).
- **Fonctions à garder** : favori (« Ajouter aux favoris » / « Retirer des favoris »), image `crossOrigin=anonymous`, emblème SVG `role=img` `aria-label=brand.name` sans image, masquage `nsfw_image`/`hide_image`, pastille ami, stats `formatInt`.
- **Tests** : `components/card/Card.test.tsx` reste vert **sans changement** pour tout ce qui y est vérifié (classes de la racine, ordre et classes des enfants existants, style du badge, chaînes `:27`, `:83-84`, `:105`, `:107`) ; si une assertion compare la liste **complète** des enfants, la passer en préfixe (enfants existants, dans l'ordre) et vérifier les deux ajoutés en fin : mise à jour légitime, le contrat R§6.4 porte sur les enfants existants, et la règle 1 permet d'ajouter un frère.
- [ ] **Step 1: Tests qui échouent** (`Card.test.tsx`) : `mini` a `role="img"` et le nom « <titre>, <Rareté> », aucun `h3`, aucune classe contenant `glow-`, un seul `rounded-` ; une carte brillante contient toujours `'✨'` (sr-only) ; `card-line` et `card-sheen` sont les derniers enfants ; `card-sheen` absent en C, PC, R ; `CardBack` a le nom « Carte encore cachée » et contient `brand.rest`.
- [ ] **Step 2: `npm test`** → échec ; **Step 3: Implémenter.**
- [ ] **Step 4: Contrôles rapides** (dont `components/market/AuctionTile.test.tsx` : vert sans changement grâce au ✨ sr-only ; s'il fallait le toucher, la mise à jour est listée ici) **; ciblés** `e2e/selectors.spec.ts e2e/collection.spec.ts e2e/global-collection.spec.ts e2e/pulls.spec.ts e2e/marketplace.spec.ts e2e/market-journey.spec.ts` ; fouilles de marque → vert.
- [ ] **Step 5: Captures** `collection-bureau`, `collection-tel`, `carte-bureau` contre M (halo, liseré, reflet ; cartes de 148 px de M contre la grille de l'app : écart de taille attendu).
- [ ] **Step 6: Commit** — `feat(card): tailles mini et vedette, liseré et reflet de rareté, halo à trois couches, point « Brillante », dos de carte et paquet dessinés à la marque configurée`

---

### Task 5: Lecture des compteurs — `wm.packs_now`, `wm.nav_state`, clé `nav` de `wm.shop_state`

Modèle : fort · deux relecteurs (dont un adverse) : redéfinition d'une fonction déployée, règle du tour de bataille. La revue vérifie U1 et U2 (pages de documentation lues et citées dans le rapport, aucun doublon).

**Files:**
- Create: `supabase/migrations/2400_wm_nav.sql`, `supabase/tests/41_nav.test.sql`
- Modify: `supabase/tests/40_stripe.test.sql` (rejeu après `:87`, clés de `:183`), `contract/spec/stripe.ts:18-30`, `lib/shop.ts` (type `ShopState`)

**Interfaces:**
- Consumes : `wm.shop_state` (`2300_wm_stripe_core.sql:99`, dernière définition à relever par `grep`), `wm.config` (`pack_period_s`), `public.profiles` (`packs_remaining`, `pack_cap`, `packs_last_regen_at`, `is_pro`, `is_vip`, `username`, `avatar_url`), tables des batailles, decks, échanges, amitiés, messages, succès (noms de colonnes relevés dans le schéma au début de la tâche).
- Produces :
  - `wm.packs_now(p public.profiles) returns int` (`language sql stable`) : `p.packs_remaining` si `p.packs_remaining >= p.pack_cap` ou `p.packs_last_regen_at is null` ; sinon `least(p.pack_cap, p.packs_remaining + floor(extract(epoch from now() - p.packs_last_regen_at) / <période>)::int)`, période = `pack_period_s.pro` si `p.is_pro or p.is_vip`, sinon `pack_period_s.free`. **Aucune écriture** : la coquille n'appelle jamais `sync_profile_packs` ni `get_my_profile` (elles écrivent et verrouillent) ;
  - `wm.nav_state(p_uid uuid) returns jsonb` (`stable`) → `{username, avatar_url, packs: {available: packs_now, cap: pack_cap}, counts: {battle, trades, achievements, friends, dms}}` ; chaque compte = `count(*)` sur une sous-requête `limit 10` (borne à 10, affichée « 9+ ») :
    - `battle` : batailles où c'est à moi **et encore jouables** — `pending` dont je suis l'adversaire et `wm.battle_read_status(b) = 'pending'` (défi non échu : `created_at + invite_ttl_h > clock_timestamp()`, `1920_wm_battles.sql:22-27`) ; `deck_selection` sans ligne de deck à moi ; `active`, phase `attack`, `currentTurnUserId` = moi ; `active`, phase `quiz`, `pendingAttack.defenderId` = moi (C9, même règle que `battleLine`) ; pour ces trois derniers, `updated_at + idle_loss_h > clock_timestamp()` (même borne que l'`idle_at` de `battle_json`, `1920:38-39` ; `invite_ttl_h` et `idle_loss_h` lus dans `wm.config` clé `battle`, jamais en dur) ;
    - `trades` : offres `pending` dont je suis le destinataire **et non échues** (`expires_at > clock_timestamp()`, même règle que `trade_json`, `1700_wm_trade_core.sql:77`) ; `achievements` : mes succès débloqués non réclamés (`claimed_at is null`) ; `friends` : demandes `pending` qui me sont adressées ; `dms` : messages non lus qui me sont adressés ;
  - `wm.shop_state(p_uid, p_session)` redéfinie en `2400` : « même signature, même corps et même réponse qu'en 2300 (déployée, non retouchée), plus la clé `nav` = `wm.nav_state(p_uid)` » ;
  - `ShopState.nav: { username: string; avatar_url: string | null; packs: { available: number; cap: number }; counts: { battle: number; trades: number; achievements: number; friends: number; dms: number; collection?: number } }` (`collection` ajouté par la Task 5b, qui redéfinit `nav_state` juste après ; optionnel dans le type pour que la Task 5 soit verte seule) ;
  - **effet sur les règles du jeu : aucun** (lecture seule).
- [ ] **Step 1: Tests qui échouent** (`41_nav.test.sql`, une transaction, aides de `34_guilds.test.sql:6-14`) :
  - `packs_now` : stock plein → inchangé ; `packs_last_regen_at` nul → inchangé ; gratuit à 2/10, régénération il y a 25 min (période 600 s) → 4 ; Pro à 2/10, il y a 10 min (180 s) → 5 ; VIP comme Pro ; jamais au-delà de `pack_cap` ; **égalité** avec le stock qu'écrirait `wm.sync_profile_packs` sur le même profil (appel dans une sous-transaction annulée) ;
  - `nav_state` : clés exactes ; chaque compte à 0 pour un joueur neuf ; une offre reçue → `trades` 1, envoyée → 0 ; une demande d'ami reçue → `friends` 1, envoyée → 0 ; un message non lu reçu → `dms` 1, lu → 0 ; un succès débloqué non réclamé → `achievements` 1, réclamé → 0 ; bataille `pending` reçue → `battle` 1 pour l'adversaire, 0 pour le défieur ; `deck_selection` avant et après mon deck ; `active`/`attack` selon `currentTurnUserId` ; `active`/`quiz` : 1 pour le défenseur de `pendingAttack`, 0 pour l'attaquant ; 12 offres reçues → `trades` = 10 ; **une offre reçue échue** (`expires_at` passé, statut encore `pending` : le cron ne l'a pas passée) → `trades` 0 ; **un défi `pending` reçu échu** (`created_at` reculé au-delà de `invite_ttl_h`) → `battle` 0 ; **une bataille `active` à mon tour, inactive au-delà de `idle_loss_h`** → `battle` 0 ; `provolatile = 's'` ;
  - `shop_state` : clés de premier niveau `['maintenance', 'me', 'nav', 'purchase', 'rules']` ; `nav` = `nav_state(u)`.
  - `40_stripe.test.sql` : `\ir ../migrations/2400_wm_nav.sql` après `:87` (rejeu M5b-18) ; `:183` attend les cinq clés (mise à jour légitime : clé ajoutée, règle « clés en plus permises »).
- [ ] **Step 2: `flock /tmp/wm-banc.lock npm run test:db`** → `FAIL 41_nav.test.sql`.
- [ ] **Step 3: Implémenter `2400`** ; fin `revoke`/`grant`.
- [ ] **Step 3b: Coût** : `ShopProvider` relit `shop_state` à chaque changement de chemin et à chaque `visibilitychange` ; `nav_state` y ajoute une lecture du profil et cinq compteurs (six avec `counts.collection`, Task 5b). Dans `41_nav.test.sql`, sur un jeu réaliste (un joueur avec 2 000 copies, 300 offres reçues dont 200 closes, 200 batailles, 500 messages, 100 amitiés, 51 succès ; `analyze` des tables), deux contrôles :
  - (a) **temps** : `explain (analyze, format json) select wm.nav_state(u)` → `assert (j->0->>'Execution Time')::numeric < 20` ; ce plan ne montre pas le corps de la fonction (plpgsql, `security definer` : jamais inlinée), aucun Seq Scan ne s'y lit ;
  - (b) **index**, un par compteur, sur le patron de `supabase/tests/28_trades.test.sql:398-401` : la sous-requête exacte de `nav_state` (même texte, uid par `format('%L')`) sous `set local enable_seqscan = off; execute 'explain (format json) …' into j; reset enable_seqscan; assert strpos(j::text, '"<index>"') > 0, j::text;`, avec les index attendus : `trades` → `trades_recipient_idx` ; `battle` → `battles_opponent_idx` et `battles_challenger_idx` ; `friends` → `friendships_addressee_idx` ; `dms` → `chat_messages_unread_idx` ; `achievements` → `user_achievements_pkey` ; lecture du profil → `profiles_pkey` ;
  - un index manquant est créé dans `2400` (`create index if not exists`, nom en `_idx`, et noté dans le rapport de la tâche pour la passe `CONCURRENTLY` du runbook, comme M16).
- [ ] **Step 4: Contrat** : `contract/spec/stripe.ts` ajoute `nav` au `z.strictObject` de `ShopState` ; un cas « une offre reçue → `nav.counts.trades` = 1 » ; `lib/shop.ts` : type.
- [ ] **Step 5: Contrôles rapides ; sous le verrou** `npm run test:db && npm run build:test && npm run test:contract` → vert.
- [ ] **Step 6: Commit** — `feat(db): lecture des compteurs de la coquille (paquets disponibles sans écriture, batailles à jouer non échues, offres reçues non échues, succès à réclamer, demandes d'ami, messages non lus) servie dans l'état de la boutique`

---

### Task 5b: Collection côté serveur — cartes nouvelles, `counts.collection`, progression vers le prochain succès (obligatoire : V3, V6)

Modèle : fort · deux relecteurs (dont un adverse) : redéfinition de `nav_state` le jour même, écriture joueur neuve. La revue vérifie U1 et U2 (pages de documentation lues et citées dans le rapport, aucun doublon).

Ancienne option O1, rendue obligatoire : sans elle, la décision V3 (compteur Collection) et la décision V6 (bandeau « parfait » avec « Nouvelles » et les anneaux « Vers le prochain succès ») ne seraient tenues qu'à moitié. **Effet sur les règles du jeu : aucun** (lecture des seuils de succès existants ; l'écriture ne pose qu'une date de visite).

**Files:**
- Create: `supabase/migrations/2410_wm_collection.sql`, `supabase/tests/42_collection.test.sql`, `app/api/my-collection/seen/route.ts`, `app/api/my-collection/new/route.ts`, `app/api/my-collection/progress/route.ts`
- Modify: `supabase/tests/41_nav.test.sql` (rejeu M5b-18 : `\ir ../migrations/2410_wm_collection.sql` après celui de `2400`, clé `collection` attendue), `supabase/tests/40_stripe.test.sql` (même rejeu après `2400`), `contract/spec/collection.ts`, `contract/spec/stripe.ts` (`nav.counts.collection`), `lib/shop.ts` (`collection` devient obligatoire dans le type), `docs/suivi.md` (section « Ajouts du M6c »)

**Interfaces:**
- Consumes : `wm.nav_state` (`2400`, corps entier), `wm.my_collection` (dernière définition `1700_wm_trade_core.sql:37`, forme des éléments), `wm.achievement_rules`, `wm.achievement_value` (`2050_wm_achievements.sql:95`), `public.user_achievements`, `route()` (`lib/route.ts`), index `user_cards_user_obtained_idx` (`1300:5`).
- Produces :
  - colonnes `public.profiles.collection_seen_at timestamptz` et `collection_seen_prev_at timestamptz` (nulles ; expand-only) ;
  - `wm.collection_seen(p_uid uuid, p_idem text default null) returns jsonb` : écriture joueur au chemin complet (`idem_claim` → `wm.actor` → `lock_timeout` 2 s → `wm.lock_user` → `update public.profiles set collection_seen_prev_at = collection_seen_at, collection_seen_at = clock_timestamp() where id = p_uid` → `idem_store`) ; réponse `{ "seen_at": …, "new_since": … }` ;
  - `wm.nav_state` redéfinie (« même signature, même corps et même réponse qu'en 2400 (non encore déployée, livrée avec elle), plus `counts.collection` ») : copies obtenues après `collection_seen_at` (toutes si nul), `count(*)` sur `limit 10` ;
  - `wm.my_collection_new(p_uid uuid, p_page int default 0, p_limit int default 50) returns jsonb` (`stable`) : même forme que `wm.my_collection` (mêmes clés de premier niveau et d'élément, relevées au début de la tâche), copies obtenues après `collection_seen_prev_at` (toutes si nul), tri `obtained_at desc, id` ; **aucune signature existante ne change** (`my_collection` n'est pas redéfinie : une fonction neuve évite la surcharge qu'un paramètre ajouté créerait) ;
  - `wm.collection_progress(p_uid uuid) returns jsonb` (`stable`) : `{ "cards": <copies>, "distinct": <cartes différentes>, "next": [{ "achievement_id", "title", "metric", "rarity", "value", "threshold" }] }` (`cards` = `wm.achievement_value(p_uid, 'cards_total')` (`sum(copies)`), `distinct` = `wm.achievement_value(p_uid, 'distinct_cards')` (`count(distinct card_id)`, `2050:106` ; `sum(rows)` de `wm.user_rarity_counts` compte une ligne par copie, pas les cartes différentes)) ; `next` = les **six** succès non débloqués les plus proches parmi les catégories « Cartes et rareté » et « Collection » (`achievement_rules` × `wm.achievement_value`, `value` borné à `threshold`, tri `value::numeric / threshold desc, threshold, title`) ; aucune valeur en dur, les seuils viennent des règles (`2050:12-34`) ;
  - routes `POST /api/my-collection/seen` (`route({ fn: 'collection_seen', idem: true })`), `GET /api/my-collection/new` (`page`, `limit`), `GET /api/my-collection/progress` ; contrats `contract/spec/collection.ts` (trois formes `z.strictObject`) et `stripe.ts` (`nav.counts.collection`).
- [ ] **Step 1: Tests qui échouent** (`42_collection.test.sql`, une transaction, aides de `34_guilds.test.sql:6-14`) : joueur neuf → `counts.collection` = nombre de copies (borne 10) ; `collection_seen` puis une copie obtenue → 1 ; deuxième `collection_seen` → `my_collection_new` rend exactement la copie obtenue entre les deux visites, `counts.collection` 0 ; même clé d'idempotence rejouée → même réponse, aucune écriture ; `lock_timeout` posé ; `collection_progress` : clés exactes, `cards` = `achievement_value(u, 'cards_total')`, `distinct` = `achievement_value(u, 'distinct_cards')`, testé avec deux copies d'une même carte (distinct 1, cards 2), 6 entrées au plus, aucune débloquée, `value <= threshold`, tri ; profil d'un autre joueur intouché ; `provolatile` = `s` pour les trois lectures, `v` pour l'écriture ; `check_invariants() = '[]'`. Dans `41_nav.test.sql`, après le rejeu de `2410` : le contrôle (b) de la Task 5, Step 3b, pour le compteur Collection (sous-requête sur `public.user_cards` filtrée par `user_id` et `obtained_at > collection_seen_at`) → `user_cards_user_obtained_idx`, et le contrôle (a) rejoué sur le même jeu de données (< 20 ms).
- [ ] **Step 2: `flock /tmp/wm-banc.lock npm run test:db`** → `FAIL 42_collection.test.sql`.
- [ ] **Step 3: Implémenter `2410`** (fin `revoke`/`grant`), les trois routes, les contrats, le type.
- [ ] **Step 4: Contrôles rapides ; sous le verrou** `npm run test:db && npm run build:test && npm run test:contract` → vert.
- [ ] **Step 5: Consigner** dans `docs/suivi.md`, section « Ajouts du M6c » : compteur Collection, filtre « Nouvelles », anneaux « Vers le prochain succès » (lecture des seuils existants).
- [ ] **Step 6: Commit** — `feat(db): cartes nouvelles depuis la dernière visite de la collection (compteur de la coquille, vue « Nouvelles ») et succès de collection les plus proches`

---

### Task 6: Coquille — grille, barre latérale en familles, pied de profil, barre basse à 5 onglets, menu d'avatar, compteurs, cloche ancrée (E1 à E6, E9)

Modèle : fort · deux relecteurs (dont un adverse) : contrat de la coquille et accessibilité. La revue vérifie U1 et U2 (pages de documentation lues et citées dans le rapport, aucun doublon).

**Files:**
- Create: `components/shell/AvatarMenu.tsx`, `components/shell/NavCount.tsx`, `components/shell/NavItem.tsx`, `components/shell/SideFoot.tsx`, `components/shell/AchievementsSync.tsx`, `lib/achievements-check.ts`, `lib/sign-out.ts`, `e2e/nav-counts.spec.ts`
- Modify: `app/(game)/layout.tsx`, `components/shell/{nav.ts,Sidebar.tsx,BottomBar.tsx,NavLink.tsx,Logo.tsx,Balance.tsx,Bell.tsx,NotificationPanel.tsx}`, `components/shop/ShopProvider.tsx:80-88`, `app/(game)/settings/settings-client.tsx:318-342`, `app/(game)/achievements/achievements-client.tsx:16`, `:23`, `:79-83` (horloge de vérification partagée), `app/globals.css`, `e2e/shell.spec.ts`, `e2e/a11y.spec.ts`, `e2e/collection.spec.ts`, `e2e/journey.spec.ts`, `e2e/market-journey.spec.ts`, `e2e/shop.spec.ts`, `e2e/shop-journey.spec.ts`, `e2e/trade-journey.spec.ts`, `e2e/pulls.spec.ts`, `e2e/notifications.spec.ts`, `e2e/achievements.spec.ts`, `docs/suivi.md`

**Interfaces:**
- Consumes : `useShop()` (`state.nav`, `state.me`, `failed`, `reload`, `openShop`), `NAV`, `navEntry`, `Modal placement="anchor-bell"`, `Avatar`, `ProBadge`, `Amount`, `useId`, `POST /api/achievements/check` (route existante, limitée en SQL par `check_interval_s`, `2050:123`).
- Produces :
  - **arbre** (`app/(game)/layout.tsx`) : `ShopProvider` > `div.flex.h-dvh.flex-col.md:grid.md:grid-cols-[16rem_minmax(0,1fr)].md:grid-rows-[auto_minmax(0,1fr)]` > lien d'évitement « Aller au contenu » (`sr-only focus:not-sr-only`, focus programmatique sur `main` rendu focalisable par `tabIndex={-1}`, sans id fixe) ; **un seul** `header` (`md:col-start-1 md:row-start-1 md:w-64 md:border-r md:bg-[var(--color-surface)]`) : `Logo`, `Balance` (`md:hidden`), `Bell`, `AvatarMenu` (`md:hidden`) ; `Sidebar` (`md:col-start-1 md:row-start-2`) ; `main.min-h-0.flex-1.overflow-y-auto` (`md:col-start-2 md:row-span-2`) avec la page et `Footer` ; `BottomBar` en dernier. La barre latérale précède la barre basse dans le DOM ;
  - `nav.ts` : `NAV` (13 entrées, libellés, icônes et titres **inchangés**) ; `NAV_GROUPS: readonly { label: 'Jouer' | 'Échanger' | 'Progresser' | 'Communauté'; hrefs: readonly string[] }[]` dans l'ordre de V1 ; `MOBILE_NAV` = liste explicite `['/pulls', '/collection', '/battle', '/trades', '/marketplace'].map(navEntry)` ; `MORE_NAV` = liste explicite `['/global-collection', '/achievements', '/leaderboard', '/friends', '/dms', '/guild'].map(navEntry)` (plus de `slice`) ; `navEntry` inchangé ;
  - `Sidebar` : **reste un composant serveur** (structure, familles, intertitres) ; ce qui lit le contexte est client : `NavItem` (`'use client'` : `div.relative > NavLink + NavCount`, lit `useShop()`) et `SideFoot` (`'use client'`). Classes du `nav` inchangées ; par famille un `div[role="group"][aria-labelledby]` (id par `useId`, que React permet dans un composant serveur ; jamais d'id fixe) avec un intertitre `p.nav-group` (un `p`, pas un titre) puis ses `NavItem` ; chaque lien `NavLink` garde ses classes (`group flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-colors`) plus `min-h-11` (J13) ; le lien actif garde ses classes du contrat et **ajoute le repère « • »** de la barre « parfaite » (`paquets-bureau.png`, `collection-bureau.png` : un `span[aria-hidden]` point accent en fin de lien, après le texte, sans changer le texte accessible ni `classList[1]` du svg) ; puis `SideFoot` = `div.side-foot.mt-auto` **dans le `nav`** : avatar `alt=""` et pseudo en frères d'un lien `a[href="/profile"]` au texte « Profil » avec `svg` `User` (lien étiré), `ProBadge` si Pro/VIP (**le seul visible dès `md`**), roue `a[href="/settings"]` (`svg` `Settings` + `span.sr-only` « Paramètres »), puis `Balance variant="foot" pro={false}` (bouton, « wikibidous » visible, sans sa propre pastille). Avatar, pseudo et PRO du pied masqués tant que `nav` n'est pas lu ou quand `failed` est vrai (jamais un pseudo périmé). `nav.hidden a` = 13 ;
  - `NavCount({ id, n, label, tone = 'lead' }: { id: string; n: number | undefined; label: (n: number) => string; tone?: 'lead' | 'gold' })` (`'use client'`) : rien si `n` est `undefined` ou 0, **ni quand `useShop().failed` est vrai** (`ShopProvider` garde l'ancien `state` sur un échec : un compteur périmé ne s'affiche jamais) ; sinon `span[aria-hidden].badge` (« 9+ » dès 10) et le texte sr-only `span.sr-only#id` ; l'id vient de `useId()` appelé dans `NavItem` (client ; jamais d'id fixe, le composant se répète), qui le passe à `NavCount` et à `NavLink` par `aria-describedby={shown ? id : undefined}`, avec `shown = !failed && n !== undefined && n > 0` (aucune référence vers un id absent quand le badge est masqué) ; même règle pour les liens de `BottomBar` et les entrées Succès, Amis et Messages de `AvatarMenu` ; libellés : Paquets « {n} paquet(s) disponible(s) » (nombre exact, jamais « 9+ »), Bataille « {n} bataille(s) où c'est à toi de jouer », Échanges « {n} offre(s) reçue(s) en attente », Succès « {n} succès à réclamer » (`tone="gold"`), Amis « {n} demande(s) d'ami reçue(s) », Messages « {n} message(s) non lu(s) », Collection « {n} nouvelle(s) carte(s) » (`counts.collection`, Task 5b) ;
  - `BottomBar` : classes du `nav` inchangées ; `grid grid-cols-5` ; 5 liens de `MOBILE_NAV`, chacun `span.pill` (52 × 30, icône) + libellé 11 px, `min-h-[54px]`, compteur en frère positionné sur la pastille ; plus de bouton « Plus » ni de `<dialog>` ici ;
  - `AvatarMenu` : `button.avatar-btn[type="button"][aria-haspopup="dialog"][aria-label="Menu"]` (44 px, `Avatar size="xs"` `alt=""`, repli `User` tant que `nav` n'est pas lu ou si `failed`) ; pastille `span[aria-hidden]` si `!failed` et `achievements + dms + friends > 0`, texte sr-only relié par `aria-describedby` listant les parts non nulles (« 2 succès à réclamer, 3 messages non lus ») ; ouvre le `<dialog>` repris de `BottomBar.tsx` (showModal, `aria-modal`, piège de Tab, Échap, focus rendu au bouton, clic sur le voile, « Fermer le menu », titre « Menu » par useId — `more-sheet-title` disparaît —, `rounded-t-[22px]`, `.sheet-grip`, `max-h-[88dvh]`) ; contenu : avatar, pseudo, lien « Voir mon profil » (`/profile`), `ProBadge` (**le seul visible sous `sm`**) ; montant du solde (`Amount`) et bouton « Boutique » : il pose un drapeau et ferme le menu ; **la boutique s'ouvre dans le gestionnaire `close` du `<dialog>`, après que le focus est revenu au bouton « Menu »** (l'événement `close` est asynchrone : ouverte plus tôt, la `Modal` de la boutique mémoriserait le mauvais déclencheur, `components/ui/Modal.tsx`, `opener.current ??= document.activeElement`) ; familles Échanger (Toutes les cartes), Progresser (Succès + compteur, Classement), Communauté (Amis + compteur, Messages + compteur, Guilde) ; pied : lien « Paramètres », bouton « Se déconnecter » (`signOut()`). Un lien suivi ferme le menu ;
  - `lib/sign-out.ts` : `signOut(): Promise<void>` extrait **sans changement de comportement** de `settings-client.tsx:318-342` (désabonnement push par `lib/push-browser.ts`, `supabase.auth.signOut()`, navigation de document vers `/login`) ; `settings-client.tsx` l'appelle ;
  - `Balance({ variant = 'head', pro = true }: { variant?: 'head' | 'foot'; pro?: boolean })` : même bouton, mêmes textes, mêmes états ; `foot` montre « wikibidous » en clair ; `pro={false}` ne rend pas la pastille (pied de la barre latérale) ; en tête, la pastille est `hidden sm:inline-flex` (sous `sm` elle n'est que dans le menu d'avatar) : **une seule pastille PRO visible par point de rupture** (J1) ;
  - en-tête à 360 px (A/fondation.md §2.4 : ≈ 332 px pour 328 disponibles avec logo `text-2xl`, solde 99 999, PRO, cloche `size-11` et avatar) : logo `text-xl` sous `sm` (`sm:text-2xl`, `truncate`, Q13), PRO hors de l'en-tête sous `sm` (ci-dessus), avatar `size-11` ; garde : `shop.spec.ts:249-262` **inchangée** dans les rejeux ciblés ;
  - `ShopProvider:86` : aujourd'hui, au retour nu de Checkout (`?checkout=…` sans boutique ouverte), le focus va à `document.querySelector<HTMLElement>('header button[title="Ouvrir la boutique"]')` ; ce bouton n'existe plus dans l'en-tête au bureau. Remplacé par le bouton de solde **visible** : `[...document.querySelectorAll<HTMLElement>('button[title="Ouvrir la boutique"]')].find((b) => b.checkVisibility())` (en-tête au téléphone, pied de la barre latérale au bureau) ; le retour de focus à la fermeture d'une boutique ouverte reste celui de `Modal` (déclencheur mémorisé) ;
  - vérification des succès depuis la coquille (J12) : `lib/achievements-check.ts` exporte `checkAchievements(): Promise<number | null>`, qui garde au niveau du module `lastCheck`, `CHECK_EVERY_MS` (5 min) et la promesse du dernier envoi (`let last: Promise<number | null> | null`), **sortis de `achievements-client.tsx:16`, `:23`, `:79-83`** (même module pour la page et la coquille : une seule vérification par 5 min et par onglet, quel que soit l'appelant) ; dans la fenêtre de 5 min, il rend cette même promesse sans nouvel envoi (un seul POST par onglet, mais chaque appelant connaît `unlocked`) ; la page `/achievements` (`achievements-client.tsx:79-83`) fait `const n = await checkAchievements(); if (n !== null && n > 0) await readMine()`, et relit donc ses lignes même quand le POST vient d'`AchievementsSync` ; `AchievementsSync` (client, sans rendu) l'appelle au montage de la coquille et à chaque `reload` de `ShopProvider`, mais ne relit (`reload()` si `unlocked > 0`) que sur un envoi **neuf** : il garde la dernière promesse vue (`useRef`) et ignore celle que `checkAchievements()` rend à nouveau dans la fenêtre de 5 min (même objet), sinon un succès débloqué ferait relire `GET /api/shop` en boucle pendant 5 min ; un échec, 429 compris, n'affiche rien ;
  - `NotificationPanel` : `Modal placement="anchor-bell"`, qui reçoit `anchor` = ref posée sur le `span.relative.inline-flex` de `BellButton` (`components/shell/Bell.tsx:12`), transmise par `Bell` ; `role=dialog` nommé « Notifications » gardé ; fermeture « Fermer les notifications » (corrige `:71`) ; sous-titre « {n} non lue(s) » ou « Tout est lu » ; une icône lucide par type (enchère `Gavel`, échange `Handshake`, bataille `Swords`, souhait `Bookmark`, succès `Trophy`, ami `UserPlus`, guilde `Castle`, repli `Bell`) ; ligne non lue marquée (point accent + fond) ; dates relatives par `formatAgo` (`time[datetime]` gardé) ; vignette de carte (`Card size="mini"`) sur les notifications d'enchère et de souhait **seulement quand la donnée de la carte est dans la notification** (sinon l'icône ; `notification_data` riche : Task 25, O10) ; gardés : liste de 50, « Tout marquer comme lu », « Marquer comme lu » par ligne, les trois états (chargement, échec + « Réessayer », vide), lien de chaque notification au texte exact du titre ;
  - `Bell` : **inchangé** (classes, badge frère, « 9+ », `aria-describedby`) ; seule une ref s'ajoute sur le span, sans changer ses classes ;
  - fraîcheur : comptes relus par `ShopProvider` à chaque navigation et au retour au premier plan (déjà le cas) ; chaque tâche d'écran appelle `useShop().reload()` après une action qui change un compte.
- **États de maquette** : coquille de toutes les captures ; `paquets--menu-tel` (menu d'avatar), `paquets--notifications-bureau`, `paquets--notifications-tel`, `succes--menu-*` ; barre latérale « parfaite » (V6) dans `paquets-bureau.png`, `collection-bureau.png` ; fenêtre basse : `M/jeu.css` (média `max-height: 760px`).
- **Fonctions à garder** : pied de page dans `main` avec `StaffLink` ; cloche, panneau, « Tout marquer comme lu » et « Marquer comme lu » ; solde, échec « — » ; pastille PRO ; boutique (et retour de Checkout) ; « Se déconnecter » de `/settings` ; vérification des succès de `/achievements` ; `html[lang=fr]` ; titres de page.
- **Tests à mettre à jour (légitimes : E1 à E5, E9 validés)** :
  - `e2e/shell.spec.ts:4-31` : constante `NAV` du test réordonnée (Paquets, Collection, Bataille, Échanges, Marché, Toutes les cartes, Succès, Classement, Amis, Messages, Guilde, Profil, Paramètres) ; comparaisons de textes, `href` et icônes gardées (E1, E2) ;
  - `e2e/shell.spec.ts:38-46` : titre « mobile : 5 onglets », 5 liens (Paquets, Collection, Bataille, Échanges, Marché), compte 5 (E3) ;
  - `e2e/shell.spec.ts:52-84` : ouvreur `page.getByRole('button', { name: 'Menu' })`, dialogue « Menu », liens `['Voir mon profil', 'Toutes les cartes', 'Succès', 'Classement', 'Amis', 'Messages', 'Guilde', 'Paramètres']` ; le reste (aria-modal, 12 Tab et Shift+Tab, Échap, focus rendu, `dispatchEvent`, « Fermer le menu », `[aria-label="Fermer"]` = 0, navigation par « Amis ») **inchangé** (E4) ;
  - `e2e/a11y.spec.ts:186-192` : même axe, menu d'avatar ouvert au lieu de « Plus » ;
  - `header button[title="Ouvrir la boutique"]` → `page.locator('button[title="Ouvrir la boutique"]').filter({ visible: true })` dans `collection.spec.ts:19`, `journey.spec.ts:36`, `market-journey.spec.ts:6`, `shop.spec.ts:9`, `shop-journey.spec.ts:8`, `trade-journey.spec.ts:17`, `pulls.spec.ts:631`, `:634`, `a11y.spec.ts:214`, `:234` ; textes attendus inchangés (E5, J1) ;
  - `shop.spec.ts:148`, `:209`, `:224`, `shop-journey.spec.ts:11` (aide `pro`) : `page.locator('header').getByText('PRO', …)` devient, au bureau (viewport par défaut 1280), `page.locator('nav.hidden .side-foot').getByText('PRO', { exact: true })` — portée explicite, une seule pastille visible, aucun conflit de mode strict (E5) ;
  - `collection.spec.ts:360-367` : l'assertion de position « en haut à droite » devient « dans le pied de la barre latérale, sous le lien Profil » au bureau ; « +1 » et le focus gardés (E5) ;
  - `shop.spec.ts:249-262` **ne doit pas changer** (360 px, Pro, solde 99 999, en-tête sans débordement, bord droit de la cloche ≤ 344) : si elle rougit, c'est l'en-tête qui est faux (logo, PRO, avatar ci-dessus).
  - `e2e/achievements.spec.ts` : une seule vérification par 5 min et par onglet, que la première vienne de la coquille ou de la page (compter les `POST /api/achievements/check`) ; `e2e/achievements.spec.ts:20-28` (`openWithCards`) vert sans changement : un seul `POST /api/achievements/check`, « Réclamer » de « Débutant » visible, que le POST vienne de la coquille ou de la page.
- [ ] **Step 1: Tests qui échouent**
  - `e2e/shell.spec.ts` mis à jour comme ci-dessus, plus : intertitres Jouer, Échanger, Progresser, Communauté visibles au bureau, chacun nommant son `role=group` ; roue « Paramètres » nommée ; lien d'évitement : Tab depuis le haut → « Aller au contenu » → Entrée → focus dans `main` ;
  - `e2e/nav-counts.spec.ts` : un joueur avec une offre reçue, une demande d'ami, un message non lu, un succès à réclamer, une bataille `pending` reçue, 3 paquets disponibles → au bureau, badges « 1 » (Échanges, Amis, Messages, Succès en or, Bataille), « 3 » (Paquets) et **Collection** (copies obtenues depuis la dernière visite : « 2 » après `giveCopies(u, 'C', 2)` sur un joueur qui a déjà ouvert `/collection` ; « 9+ » au-delà) en frères des liens, sr-only reliés (`aria-describedby` → texte exact, ids différents d'un lien à l'autre) ; ouvrir `/collection` puis naviguer → le badge Collection disparaît ; dans un test à part : `login()`, puis `giveCopies(me, 'C', 50)` (« Débutant ») **avant** le premier `page.goto('/pulls')` → badge Succès « 1 » sans visite de `/achievements`, puis, sans navigation, au plus une requête `**/api/shop*` sur les 3 s suivantes (aucune boucle de relecture) (le premier check de l'onglet part au montage de la coquille ; un check déjà envoyé bloque le suivant 5 min côté client et 300 s côté serveur, `achievements.check_interval_s`, `2000_wm_progress_core.sql:9`) ; au téléphone, mêmes badges sur la barre basse et pastille d'avatar dont la description dit « 1 succès à réclamer, 1 message non lu, 1 demande d'ami reçue » ; 12 offres reçues → « 9+ » ; accepter l'offre puis naviguer → le badge Échanges disparaît ; boucle `500` / `200 illisible` sur `**/api/shop*` → aucun badge, aucune pastille, solde « — » (aucun « 0 ») ; **une lecture réussie puis une en échec** (navigation) → les badges de la première lecture disparaissent (aucun compteur périmé) ; `axe` menu ouvert → 0 violation grave ; 360 px sans défilement, avatar compris ;
  - `e2e/notifications.spec.ts` : bouton « Fermer les notifications » ; « 2 non lues » ; « Tout marquer comme lu » toujours là ; panneau **ancré sous la cloche** au bureau (comme `paquets--notifications-bureau.png`, où il chevauche la barre latérale) : `|panneau.x - cloche.x| <= 24` et `panneau.y >= cloche.y + cloche.height` ;
  - au téléphone : boutique ouverte depuis le menu d'avatar puis fermée → focus sur le bouton « Menu » ; au bureau : retour nu de Checkout → focus sur le bouton de solde du pied (visible) ;
  - au bureau : lien actif porteur du point « • » (`aria-hidden`), texte accessible inchangé.
- [ ] **Step 2: `flock … npx playwright test e2e/shell.spec.ts e2e/nav-counts.spec.ts e2e/notifications.spec.ts`** → échec.
- [ ] **Step 3: Implémenter.**
- [ ] **Step 4: Consigner E1, E2, E3, E4, E5, E6, E9** dans `docs/suivi.md` (une ligne chacun, tests mis à jour en fichier:ligne) ; section « Ajouts du M6c » : compteurs (dont Collection), pastille d'avatar, « Se déconnecter » dans le menu, point du lien actif, icônes, dates relatives et vignettes des notifications.
- [ ] **Step 5: Contrôles rapides ; ciblés** `e2e/selectors.spec.ts e2e/shell.spec.ts e2e/nav-counts.spec.ts e2e/notifications.spec.ts e2e/shop.spec.ts e2e/shop-journey.spec.ts e2e/collection.spec.ts e2e/journey.spec.ts e2e/market-journey.spec.ts e2e/trade-journey.spec.ts e2e/pulls.spec.ts e2e/a11y.spec.ts e2e/admin.spec.ts e2e/settings.spec.ts e2e/achievements.spec.ts e2e/credits.spec.ts` (dont la garde `shop.spec.ts:249-262`) ; fouilles → vert.
- [ ] **Step 6: Captures** : `paquets-bureau`, `paquets-tel`, `paquets--menu-tel`, `paquets--notifications-bureau`, `paquets--notifications-tel`, `succes--menu-tel`, plus `/pulls` à 1280 × 720 (fenêtre basse) et à 360 px ; une capture avec `NEXT_PUBLIC_BRAND_NAME` long (24 caractères) au téléphone (Q13).
- [ ] **Step 7: Commit** — `feat(shell): barre latérale en quatre familles et pied de profil, barre basse à cinq onglets, menu d'avatar, compteurs, notifications ancrées à la cloche (Écarts E1, E2, E3, E4, E5, E6, E9 consignés dans docs/suivi.md)`

---

### Task 7: Aura brume — calcul, composant, styles, textures

Modèle : fort · un relecteur : mouvement et performance. La revue vérifie U1 et U2 (pages de documentation lues et citées dans le rapport, aucun doublon).

**Files:**
- Create: `lib/aura.ts`, `lib/aura.test.ts`, `components/fx/Aura.tsx`, `app/aura.css`, `public/textures/brume.webp`, `public/textures/grain.webp` (copies binaires de `M/textures/`)
- Modify: `app/globals.css` (`@import "./aura.css";`), `public/sw.js` (seulement si sa liste de précache ou ses règles de cache doivent connaître `/textures/`)

**Interfaces:**
- Consumes : `M/aura.css`, `M/aura.js` (paramètres des rayons et des éclats, classes de cérémonie : **ils sont dans le script, pas dans la feuille**), `M/textures.css`, `M/_aura-source/` (lus en place, réécrits).
- Produces :
  - `lib/aura.ts` (port de `M/aura.js:10-41`, mêmes formules, mêmes assertions) :
    - `type Rarity = 'c' | 'pc' | 'r' | 'sr' | 'ur' | 'l'` (celui de `lib/rarity.ts` s'il existe) ; `NIV = { c: 1, pc: 2, r: 3, sr: 4, ur: 5, l: 6 }` ;
    - `suite(depart: number): () => number` (Park-Miller : `e = e * 16807 % 2147483647`, valeur `e / 2147483647`) ;
    - `rayons(n: number, depart: number, largeur = 1): { css: string; angles: number[] }` : `n` rayons coniques symétriques, centre dans `[0,25 ; 0,75]` du pas, demi-largeur `pas × min(0,24, (0,06 + h × 0,14) × largeur)`, intensité `35 + h × 65` % ; `css` = `conic-gradient(in oklab, …)` sur `var(--rayon)` ; arrêts strictement croissants dans `]0, 360[` ;
    - `eclats(n: number, depart: number): { x: number; y: number; s: number; t: number; dl: number; i: number }[]` : positions **en largeurs de carte depuis son centre** (carte ±0,5 × ±0,7), rejet de tout point **sur la carte ou au-dessus de son bord haut** (`y < -0,62` ou `|x| < 0,58 && |y| < 0,78`), taille 9 à 18 px, période 2,6 à 6 s, retard ≤ 0, intensité 0,6 à 1 ;
    - `PALIERS: Record<Rarity, Palier>` — **la table de M, recopiée et testée** :

      | Palier | Classes de cérémonie | Couches (en plus du palier précédent) | Rayons | Éclats (`eclats(n, 23)`) | `--eclat` | `--t-carte` / `--d-carte` / `--t-impact` | `--ombres` (`M/aura.css:49-64`) |
      |---|---|---|---|---|---|---|---|
      | C | `lumiere` | `halo`, `grain` | — | 0 | — | 0 s / 0,55 s / 0,22 s | `0 0 0 1.5px rgb(184 242 213 / .72), 0 0 26px 2px rgb(184 242 213 / .36), 0 12px 44px -8px rgb(127 224 180 / .36)` |
      | PC | `lumiere souffle` (halo qui respire une fois, keyframe `respire`) | `brume > nappe.n1` | — | 0 | — | 0 s / 0,6 s / 0,28 s | `0 0 0 1.5px rgb(177 207 242 / .76), 0 0 30px 3px rgb(177 207 242 / .4), 0 14px 50px -8px rgb(111 163 236 / .42)` |
      | R | `lumiere iris` (liseré irisé de `div.card-line`) | `nappe.n2`, `scint` | — | 12 | — | 0,15 s / 0,75 s / 0,45 s | `0 0 0 1.5px rgb(198 167 242 / .8), 0 0 34px 4px rgb(198 167 242 / .44), 0 16px 56px -6px rgb(155 120 238 / .48)` |
      | SR | `lumiere iris` | `rayons.a` (courts), `eclat` (flash) | a : `rayons(8, 7, 0.75)`, `--tr: 120s`, `--fin: 70%`, `--flou: 10px` | 18 | 0,5 | 0,2 s / 0,9 s / 0,55 s | `0 0 0 1.5px #ffc2db, 0 0 38px 4px rgb(237 111 163 / .46), 0 16px 62px -6px rgb(224 80 142 / .52)` |
      | UR | `lumiere iris anticipe vignette` (la brume se rassemble avant le retournement, keyframe `rassemble`) | `coeur`, `onde` ; rayons longs | a : `rayons(10, 13, 1.2)`, `--tr: 100s` | 24 | 0,65 | 0,35 s / 0,95 s / 0,72 s | `0 0 0 1.5px #ffd2a0, 0 0 42px 5px rgb(250 153 49 / .48), 0 18px 66px -6px rgb(239 106 44 / .56)` |
      | L | `lumiere iris anticipe vignette` | `rayons.b`, `rais` (rayons dans la brume, masque de brume fixe, `rotate(70deg) scale(1.15)`, `--flou: 6px`, `--fin: 92%`) ; flash doré ; reflet (Task 8) | a : `rayons(12, 7, 1.1)`, `--tr: 60s` ; b : `rayons(9, 29)`, `--tr: 160s`, `--flou: 11px`, **sens inverse** ; rais : `rayons(10, 53, 1.2)`, rotation 60 s (`M/aura.css:154`) | 32 | 0,8 | 0,5 s / 1 s / 0,88 s | `0 0 0 1.5px #fff1a6, 0 0 46px 6px rgb(255 225 68 / 0.5), 0 18px 70px -6px rgb(250 153 49 / 0.6)` |

      `--ombres` = les trois ombres de la lumière collée à la carte, recopiées telles quelles ; plus, par palier, les teintes `--h`, `--h2`, `--b1`, `--b2`, `--coeur`, opacités `--halo`, `--brume`, `--ray`, tailles `--sh`, `--db`, `--dr` ;
    - `TIMING` = les `--t-impact` de la table (secondes), pour `playFlip`/`playLegendary` (Task 8) ;
  - `Aura({ rarity, variant = 'scene', children }: { rarity: Rarity; variant?: 'scene' | 'vedette' | 'vitrine'; children?: ReactNode })` : `div.aura[data-rarete][data-variant]` dont la partie décor est `aria-hidden` (les `children` hors de cette partie) ; couches dans l'ordre de M, du fond vers la carte (`M/aura.js:45-64`) : `rayons.b`, `rayons.a > .tourne > i[style=--conique]`, `brume > nappe… (+ rais)`, `halo`, `coeur`, `scint > i.eti[style=--x,--y,--s,--t,--dl,--i,--o0]`, `grain`, `eclat`, `onde` ; **un tiers des éclats** (`k % 3 === 0`) a `--o0 = i` (allumé, figé en mouvement réduit), les autres `--o0 = 0` ; les rayons et éclats sont **ceux de M, à départs fixes** (mêmes rayons et mêmes éclats pour toutes les cartes d'un palier, comme la maquette validée) ; classes de cérémonie de la table exposées par `ceremonyClass(rarity)` pour la Task 8 ;
  - `app/aura.css` : **toute** règle sous `.aura` (ou `.ceremony`, `.vignette`, `.lumiere`, `.souffle`, `.iris`, `.anticipe`, Task 8) ; variables par `[data-rarete]` (table ci-dessus) ; `@keyframes` et propriétés `animation` uniquement sous `@media (prefers-reduced-motion: no-preference)` ; keyframes en `transform` et `opacity` seulement ; textures par `url('/textures/brume.webp')`, `url('/textures/grain.webp')` ; téléphone et pointeur grossier (`(max-width: 767px), (pointer: coarse)`) : `--db-max: 2`, `--dr-max: 3`, ni `.rais` ni `.rayons.b` (`M/aura.css:219`), `--W: 282px` (300 px si `min-height: 820px`) ; bureau `--W: 336px`, 300 px en fenêtre basse ; le reste des valeurs recopié de `M/aura.css` ;
  - **effet sur les règles du jeu : aucun.**
- [ ] **Step 1: Tests qui échouent** (`lib/aura.test.ts`) :
  - `suite(42)` rend la même suite deux fois, dans `[0, 1)` ;
  - `rayons` : pour chaque `(n, départ, largeur)` de la table et la grille de M (`n ∈ {8, 9, 10, 12}`, `départ ∈ {7, 13, 29, 53}`, `largeur ∈ {0.75, 1, 1.1, 1.2}`), `3n` arrêts strictement croissants dans `]0, 360[` ;
  - `eclats(40, 23)` : aucun point sur la carte ni au-dessus de son bord haut (règle ci-dessus) ; `eclats(n, 23).length === n` pour 12, 18, 24, 32 ;
  - `PALIERS` : **chaque ligne de la table** (classes de cérémonie, couches rendues, paramètres des rayons a/b/rais, sens inverse de b, nombre d'éclats, `--eclat`, temps) ; rayons courts en SR (`largeur 0.75`, `--fin: 70%`) et longs dès UR ; `rayons.b` et `rais` seulement en L ; `souffle` seulement en PC ; `iris` dès R ; `anticipe` et `vignette` dès UR ; `PALIERS[r].ombres` égale la valeur de la table et `app/aura.css` pose la même chaîne `--ombres` sous `[data-rarete="<r>"]` (lecture du fichier, comme la garde du mouvement) ; `.rayons.b .tourne` porte `reverse` ;
  - **garde du mouvement** : le test lit `app/aura.css`, extrait chaque `@keyframes` et vérifie que ses propriétés ⊂ {`transform`, `opacity`}, que toute déclaration `animation` est sous `prefers-reduced-motion: no-preference`, que `.grain` n'a aucune animation, et que `.eti` hors de ce bloc a `opacity: var(--o0)`.
- [ ] **Step 2: `npm test`** → échec ; **Step 3: Implémenter** ; copier les deux WebP (`export WM_M6C=${WM_M6C:-/home/user/wm-m6c}; cp "$WM_M6C/maquettes-r5/textures/brume.webp" "$WM_M6C/maquettes-r5/textures/grain.webp" public/textures/`), rien d'autre de M.
- [ ] **Step 4: Contrôles rapides ; ciblés** `e2e/selectors.spec.ts` ; `git status` ne montre de M que les deux WebP.
- [ ] **Step 5: Captures** : aucune ici (aucune page de démonstration dans l'app) ; l'aura se compare à la Task 8 (scène), puis aux Tasks 9 et 16b (vitrine de l'aide, vedette de la vitrine du profil).
- [ ] **Step 6: Commit** — `feat(fx): aura brume graduée par rareté (halo, nappes, rayons, éclats, cœur, onde) aux paramètres de la maquette, textures cuites, mouvement réduit respecté`

---

### Task 8: Révélation — carte de dos, retournement 3D, cérémonie (E7)

Modèle : fort · deux relecteurs (dont un adverse) : contrat de la révélation, mouvement réduit. La revue vérifie U1 et U2 (pages de documentation lues et citées dans le rapport, aucun doublon).

**Files:**
- Modify: `components/packs/PackOpening.tsx`, `app/globals.css` (règles de `.reveal-glow*`, `.legendary-cinematic`, ajout `.ceremony`, `.retourne`, `.dos`), `app/aura.css` (`.lumiere`, ellipse d'ombre, `voile-l`), `e2e/pulls.spec.ts`, `docs/suivi.md`
- Create: `e2e/reveal-motion.spec.ts`

**Interfaces:**
- Consumes : `Aura`, `ceremonyClass`, `TIMING`, `CardBack`, `Card`, `playFlip`, `playLegendary` (`lib/sounds.ts`).
- Produces (structure, de l'extérieur vers la carte ; `PackOpening.tsx:166-193` aujourd'hui) :
  - `section.ceremony[data-rarete=<r>]` + classes de `ceremonyClass(r)` (`lumiere`, `souffle`, `iris`, `anticipe`, `vignette`, Task 7) autour du **cadre extérieur existant** `div.relative.inline-flex…touch-none` : **les gestionnaires de pointeur restent sur ce cadre** (`onPointerDown`/`Move`/`Up`/`Cancel`, `:170-178`, commentaire « Gestes sur ce cadre fixe ») ; aucun cadre neuf ne les reçoit ;
  - dans ce cadre, **en frères** du contenant de la carte : `[data-cinematic]` (gardé, L), `div.reveal-glow.reveal-glow-<tier>` (gardé, C4), puis `Aura variant="scene"` (**hors de l'élément qui tourne** : l'aura ne pivote pas avec la carte et n'est pas écrasée par `backface-visibility`) ; l'ellipse d'ombre sous le nom de rareté et les vues (`M/aura.css:94-97` : `::after` de la scène, `radial-gradient(closest-side, rgb(13 13 13 / .72) 40%, rgb(13 13 13 / 0) 100%)`, largeur 2,1 W, hauteur 200 px, `top: -172px`, -160 px en fenêtre basse, -150 px et 180 px de haut au téléphone), statique ;
  - le contenant **gardé** `div.animate-card-flip.relative.touch-none.cursor-grab` (+ `active:cursor-grabbing select-none`, `key={index}`, `translate`/`rotate` du glissement en style inline, `:183-188`) ; son animation propre est neutralisée sous `.ceremony` (`.ceremony .animate-card-flip { animation: none }` : la classe reste, le contrat la lit) ;
  - dedans, `div.retourne` (`transform-style: preserve-3d`, **seul élément qui tourne**, animation `card-flip` — nom gardé — de `rotateY(180deg)` à `rotateY(0)`, durée `--d-carte`, retard `--t-carte`, plus 0,35 s en L pour l'éclair comme aujourd'hui) avec la face (`Card size="lg"`, `div.glow-l` en L) et `div.dos` (`CardBack size="lg"`, `rotateY(180deg)`, `backface-visibility: hidden` des deux côtés) ;
  - L : reflet = le voile `legendary-shimmer-sheen` de la carte balayé par `voile-l` (`translate`, 7 s, retard `--t-impact + 0,5 s`, `M/aura.css:143`, `:182`) ; flash doré (`eclat` doré + `[data-cinematic]`) ;
  - `.vignette` dès UR ; `playFlip` à l'impact (`TIMING[r]`), `playLegendary` à l'impact de L ;
  - gardés : `data-motion`, `div.glow-l`, `[data-cinematic]` (flash doré de L), classes `reveal-glow-sr|ur|l` posées au palier (C4), aria-live (texte inchangé), balayage de 80 px, flèches du clavier, « Encore N cartes » (`disabled={left > 0}` tant qu'une carte reste à voir, `:222`) puis « Continuer », boutons ronds, points, ordre des cartes de l'app ; nom de rareté ajouté **sous** la carte (`p` visible, « Légendaire »…) sans toucher l'aria-live ;
  - mouvement réduit : `--card-flip-turn: 0deg` (face visible, aucune rotation, aucune animation sur `.retourne`), fondu de 0,3 s seulement, pas de `data-cinematic`, aura figée (un tiers des éclats allumés, Task 7), voile L et ellipse d'ombre figés.
- **États de maquette** : `M/revelation.html?rarete=c|pc|r|sr|ur|l` (vivant, seul L est capturé : `revelation-bureau.png`, `revelation-tel.png`) ; `M/_aura-source/revelation.html`.
- **Tests à mettre à jour** : aucun texte ni sélecteur du contrat (`pulls.spec.ts:79-141`, `:315-341`) ; si un test attendait la carte lisible dès l'apparition, il attend la fin du retournement (`animationend` de `.retourne`, ou `[data-motion]` posé) : mise à jour légitime (E7).
- [ ] **Step 1: Tests qui échouent** (`e2e/reveal-motion.spec.ts` ; le palier L dans `e2e/pulls.spec.ts`) :
  - mouvement normal : à l'apparition, l'animation de `div.retourne` est figée avant lecture (`page.evaluate` : `const a = el.getAnimations()[0]; a.pause(); a.currentTime = 0`), puis `new DOMMatrix(getComputedStyle(el).transform).m11 < -0.9`, puis `a.play()` ; sans ce gel, le résultat dépend de la vitesse de la machine (courbe `--ease-out-expo`) ; après `animationend` sur `.retourne` (promesse posée avant le clic), `m11 > 0.999` (face) — jamais `toBeVisible` pour distinguer le dos de la face (`backface-visibility` laisse l'élément « visible » pour Playwright) ; `section.ceremony` porte `data-rarete` du palier ; `Aura` n'est pas descendante de `.animate-card-flip` ; **propriétés animées** : `document.getAnimations()` sur la scène, chaque `(a.effect as KeyframeEffect).getKeyframes()` n'a, hors `offset`, `easing`, `composite` et propriétés personnalisées (`--*`), que des propriétés de {`transform`, `translate`, `rotate`, `scale`, `opacity`} (les images-clés gardées par C4 animent `translate`, `rotate`, `scale` : `fade-in-up`, `reveal-glow`, `pack-shake`, `reveal-sweep`, `legendary-flash`, `legendary-sheen`) ;
  - `page.emulateMedia({ reducedMotion: 'reduce' })` : `.retourne` sans animation (`el.getAnimations().length === 0`) et `m11 > 0.999` dès l'apparition ; aucune animation infinie dans la scène (`getTiming().iterations !== Infinity`) ; aucun `[data-cinematic]` ; l'aria-live annonce la carte ;
  - **dans `e2e/pulls.spec.ts`**, à côté des tests `:310-331` qui appellent déjà `onlyLegendariesForPro` (`pulls.spec.ts:20-21` : toute ouverture de paquet en Pro reste dans ce fichier, sinon elle tirerait des L pendant la surcharge) : un paquet dont la dernière carte est L, obtenu par `onlyLegendariesForPro` (`e2e/pulls.spec.ts:22`, `wm.config` en `try`/`finally`) → `div.glow-l`, `section.ceremony[data-rarete="l"]`, `.rais` **présent et visible** au bureau, **`toBeHidden()`** au téléphone (`hasTouch`, `isMobile` : rendu mais `display: none`) ; voile `legendary-shimmer-sheen` animé par `voile-l` en mouvement normal, sans animation en mouvement réduit ; `e2e/reveal-motion.spec.ts`, lui, n'ouvre que des paquets de joueurs non Pro (`login()` sans `pro`).
- [ ] **Step 2: `flock … npx playwright test e2e/reveal-motion.spec.ts e2e/pulls.spec.ts`** → échec.
- [ ] **Step 3: Implémenter** ; **Step 4: Consigner E7** dans `docs/suivi.md` ; section « Ajouts du M6c » : nom de rareté sous la carte, carte de dos, aura.
- [ ] **Step 5: Point de contrôle complet** (fin de la fondation) : contrôles complets sous le verrou → vert (dont `e2e/a11y.spec.ts`, dont `settled` ignore les boucles, `:63-65`) ; fouilles → vides.
- [ ] **Step 6: Captures** : une par palier en `reducedMotion: 'reduce'` (`revelation--c-bureau` … `revelation--l-tel`) et une à mi-retournement ; comparer L à `revelation-bureau.png`/`-tel.png`, les autres à `M/revelation.html?rarete=<r>` capturé dans S au même instant (`animations: 'disabled'`).
- [ ] **Step 7: Commit** — `feat(packs): carte révélée de dos puis retournée en 3D, aura de sa rareté hors de l'élément qui tourne, cérémonie et vignette, contrat de la révélation gardé (Écart E7 consigné dans docs/suivi.md)`

---

### Task 9: Paquets — page `/pulls` et récapitulatif

Modèle : courant · un relecteur. La revue vérifie U1 et U2 (pages de documentation lues et citées dans le rapport, aucun doublon).

**Files:**
- Modify: `app/(game)/pulls/{page,pulls-client}.tsx`, `components/packs/{PackStock,ProDailyBlock,HowItWorks,BonusPacks,PackOpening}.tsx`, `e2e/pulls.spec.ts`, `docs/suivi.md`
- Hors dépôt : `S/amorcage.ts` (`amorceJouer`, Task 1, étendu si un état listé manque)

**Interfaces:**
- Consumes : `useShop()` (`rules.pack_size`, `pack_period_s`, `me.pack_cap`, `nav.packs`), `PackArt`, `Card size="mini"` et `size="vedette"`, `Aura variant="vitrine"`, `HelpDialog`, `button.play`, `GET /api/cards` (une carte réelle par palier pour l'aide, lecture existante).
- Produces (mise en page de `paquets-bureau.png`, `paquets-tel.png`) :
  - **scène** : en haut à droite de la scène, la chip « Paquet standard · {pack_size} cartes » (`pack_size` lu de `rules`) et « Comment ça marche ? » (`HelpDialog`) ; paquet `PackArt` ; bouton « Ouvrir » en `play` (nom exact, `aria-disabled` pendant l'envoi, `disabled` à stock vide comme aujourd'hui) ; **sous « Ouvrir », dans la scène**, le stock : `div.card-frame` gardé, « {n} / {cap} paquets disponibles · Prochain dans {m:ss} » (`span.font-mono`), `[data-stock-bar]` à 10 segments avec segment partiel (temps de régénération) ;
  - **colonne de 372 px dès `lg`** (sous la scène au téléphone) : « Paquet PRO du jour », « Paquets offerts », et les panneaux à venir (« Objectifs du jour », Task 20 ; « Ton dernier paquet », Task 18) — **ni le stock ni l'aide** ;
  - aide (`paquets--aide`) : échelle des raretés avec une vraie carte par palier (`Card size="mini"` sur `Aura variant="vitrine"`), seuils lus de la config, textes existants gardés (J4 : `pulls.spec.ts:61-65`, `:465-479`), « Brillante », « Les règles n'ont pas pu être lues. », bouton « Compris » ;
  - vide (`paquets--vide`) : bannière Pro à stock vide gardée (« Avec Pro, un paquet revient toutes les 3 minutes. » + « Voir l'abonnement », `a11y.spec.ts:250-256`) ; **variante E18** (J9, Q26) : le bandeau « Plus de paquets disponibles » de la maquette est rendu **sans** le bouton « Recharger » (texte : « Attends le prochain paquet gratuit. », sans mention de recharge) ;
  - vérification humaine : état restylé au dessin de `paquets--verification` (panneau), comportement inchangé (`journey.spec.ts:21-22`) ;
  - limite (429) : toast restylé, texte de l'app ;
  - **récapitulatif** (`revelation--recap`, `M/COMPOSANTS.md:118`) : région « Récapitulatif » gardée (titre focalisé) ; les cartes en **taille vedette** (`Card size="vedette"`, une seule classe `glow-*` par carte : `pulls.spec.ts:90` compte 5 `div[class*="glow-"]`, aucune enveloppe ni aura ne doit en ajouter), sans arrêt de tabulation (comme aujourd'hui, `Card` sans `onClick`), légende « Carte {k} » ou « Carte {k} · doublon » (de `is_new`), « Nouvelle » gardé ; bloc « Bilan » : chips par rareté (code et nombre, sr-only « {n} commune(s) »…), « {n} nouvelle(s) · {m} doublon(s) » ; puis, **dans cet ordre du DOM** : « Retour aux paquets » (gardé, premier arrêt de tabulation après le titre : `pulls.spec.ts:156-157`), « Ouvrir un autre paquet » (`playSm`, relance l'ouverture si le stock le permet, sinon `aria-disabled` + garde) avec **la ligne de stock dessous** (« {n} / {cap} paquets disponibles · prochain dans {m:ss} »), « Voir dans la collection » (lien `/collection`) ; repli à 15 cartes du paquet Pro (trois rangées, cartes en taille grille au téléphone) ;
  - `useShop().reload()` après une ouverture et après « Récupérer » (compteur Paquets).
- **États de maquette** : `paquets` (défaut), `paquets--aide`, `paquets--vide`, `paquets--verification`, `paquets--limite`, `paquets--boutique` (la modale elle-même : Task 16d), `revelation--recap` ; « Objectifs du jour » : rendu à la Task 20 (O2) ; « Ton dernier paquet » : Task 18 (O3).
- **Fonctions à garder** : `BonusPacks` (paquets spéciaux, grâce), « Paquet PRO du jour » et « Récupérer », lecture en échec + « Réessayer » de chaque panneau, `HowItWorks` lu de `useShop`, sons, bannière Pro à stock vide.
- **Tests à mettre à jour** : aucun texte (J4, J5) ; seulement les positions si un test mesurait la mise en page ; nouveaux : stock sous « Ouvrir » dans la scène, « Ouvrir un autre paquet » (ouvre un 2ᵉ paquet, `aria-disabled` à stock vide), « Voir dans la collection », bilan par rareté et nouvelles/doublons, ordre de tabulation titre → « Retour aux paquets » → « Ouvrir un autre paquet » → « Voir dans la collection », 5 `recap div[class*="glow-"]` exactement, `paquets--vide` sans aucun bouton « Recharger », boucle `500`/`200 illisible` sur `**/api/cards*` dans l'aide (l'échelle tombe sur « Les règles n'ont pas pu être lues. » sans casser le reste).
- [ ] **Step 1: Tests qui échouent** (`e2e/pulls.spec.ts`) ; **Step 2:** `flock … npx playwright test e2e/pulls.spec.ts e2e/journey.spec.ts e2e/market-journey.spec.ts` → échec ; **Step 3: Implémenter.**
- [ ] **Step 4: Contrôles rapides ; ciblés** `e2e/selectors.spec.ts e2e/pulls.spec.ts e2e/journey.spec.ts e2e/market-journey.spec.ts e2e/reveal-motion.spec.ts e2e/a11y.spec.ts e2e/nav-counts.spec.ts` → vert.
- [ ] **Step 5: Consigner** : E18 (variante sans « Recharger ») dans les écarts ; section « Ajouts du M6c » : une vraie carte par palier dans l'aide, chip du paquet, bilan et légendes du récapitulatif, « Ouvrir un autre paquet », « Voir dans la collection », ligne de stock du récapitulatif.
- [ ] **Step 6: Captures** (amorçage `amorceJouer`, Recette point 3, qui couvre chaque état listé ici ; un état de dialogue, d'aide ou d'onglet s'obtient par un clic) des six états de `paquets` et de `revelation--recap`, bureau, téléphone, pleine page ; « Paquets offerts » capturé à part (non comparable).
- [ ] **Step 7: Commit** — `feat(pulls): page Paquets au dessin « jeu » (scène avec stock et aide, colonne Pro et paquets offerts, aide illustrée), récapitulatif en cartes vedette avec bilan, « Ouvrir un autre paquet » et « Voir dans la collection » (Écart E18 consigné dans docs/suivi.md)`

---

### Task 10: Collection et fiche de carte

Modèle : fort · un relecteur : reprise de tests de la défausse. La revue vérifie U1 et U2 (pages de documentation lues et citées dans le rapport, aucun doublon).

**Files:**
- Modify: `app/(game)/collection/collection-client.tsx`, `components/collection/*`, `components/card/{CardModal,SellBox,TagPicker}.tsx`, `components/card/{CardModal,SellBox}.test.tsx` (si une classe s'ajoute à un nœud comparé en chaîne exacte), `e2e/collection.spec.ts`, `e2e/journey.spec.ts`, `e2e/a11y.spec.ts`, `docs/suivi.md`
- Hors dépôt : `S/amorcage.ts` (`amorceJouer`, Task 1, étendu si un état listé manque)

**Interfaces:**
- Consumes : `Card` (`mini`), `CardBack`, `Tabs`, `Amount`, `Empty`, `useShop()`, `GET /api/my-collection/progress` et `/new`, `POST /api/my-collection/seen` (Task 5b), `GET /api/my-collection?sort=obtained_at&limit=5&page=0` (tri existant « Date d'ajout », `CollectionToolbar.tsx:8`), `GET /api/marketplace/mine` (quota), lectures existantes de la Collection (`pendingTradeCardIds`).
- Produces :
  - **bandeau bilan « parfait »** (V6, `collection-bureau.png`, `collection-tel.png`, `M/ecran-collection.js:75-82`), trois blocs dans l'ordre de la maquette :
    - « {cards} cartes » et « {distinct} différentes » (`formatInt`, de `collection_progress`) ;
    - « Vers le prochain succès » : six anneaux (`span.dial` en `conic-gradient` sur `--p = value / threshold`, couleur de la rareté pour un succès `first_rarity`, accent sinon), « {value} / {threshold} » visible `aria-hidden`, nom du succès et « {value} sur {threshold} » en sr-only ; lecture avec son `data-ready`, échec : le bloc dit « Progression indisponible. » + « Réessayer » sans casser le reste ; la maquette montre un anneau par rareté avec des seuils inventés (`M/ecran-collection.js:76-77`) : faute de règle par rareté dans `2050`, on rend les six succès les plus proches (adaptation écrite dans `docs/suivi.md`, section « Ajouts du M6c », à la ligne des anneaux) ;
    - « Dernières obtenues · {formatAgo(obtained_at)} » : les cinq dernières copies en mini-cartes (tri par date d'obtention existant) ; rien si la collection est vide ;
    - **aucune carte vedette ni aura** dans ce bandeau (la maquette n'en a pas ; J15) ; le bandeau « cartes au total » / « Recherche active » est celui de `/global-collection` (Task 13c), pas celui-ci ;
  - barre de filtres : `RarityChips` gardées (style `var(--color-rarity-x)30`, ordre, `opacity-80` : contrat) au dessin des pastilles de la maquette ; **« Nouvelles · {n} »** (`button[aria-pressed]`, `n` = `counts.collection` lu **avant** la visite, Task 5b) : pressée, la grille lit `GET /api/my-collection/new` (vue exclusive : recherche, raretés et étiquette remises à zéro) ; à l'ouverture de `/collection`, `POST /api/my-collection/seen` (clé `apiOnce`) puis `useShop().reload()` (le badge Collection retombe) ;
  - barre d'outils : placeholder et select « Trier les cartes » gardés (options inchangées, « Nom » compris : J4), « Filtrer par étiquette », pagination du haut en texte (J17), pagination du bas inchangée ;
  - grille : `div.flex.flex-wrap.justify-center.gap-3` dont chaque enfant reste `div.relative.isolate.group` (`collection-client.tsx:337`, `:342`) ; « Nouvelle » posé **dans** l'enveloppe existante, jamais une enveloppe de plus ;
  - sélection : « N cartes sélectionnées », « Tout sélectionner », « Appliquer une étiquette », « Retirer l'étiquette » et « Défausser » exacts ; copies engagées dans un échange en attente verrouillées « En échange » (de `pendingTradeCardIds`, `aria-disabled` + garde) ; état `ralentir` : toast de l'app sur 429, sélection gardée ;
  - vide : éventail de trois `CardBack`, lien « Ouvrir des paquets » gardé (`collection.spec.ts:529`, `main a[href="/pulls"]` = READY) et **lien « Voir toutes les cartes »** (`/global-collection`, ajout de `collection--vide`) ;
  - `CardModal` : feuille au téléphone par variantes `max-sm:` (racine et chaînes de `CardModal.test.tsx:38-41`, `:49-50` inchangées) ; sous-libellés « longueur de l'article » sous ATK et « qualité de l'article » sous DEF ; Q-Score avec son point ; onglet Marché : tableau par rareté (données existantes de l'onglet) ; ordre « Mettre aux enchères » puis « Défausser » gardé (`CardModal.test.tsx:104`) ;
  - `SellBox` : `type=number`, `min=1`, `value=10` gardés (J6) ; heure de fin prévue (de la durée choisie) ; mention de l'anti-snipe en texte générique (le nombre de minutes vient de la Task 18, O3) ; rappel « {n} / {max} ventes » (`/api/marketplace/mine`) ; « Annuler » ; toast « lancée » existant ;
  - **défausse confirmée** (ajout), **sur le patron du recyclage en masse** (`SelectionBar.tsx:219-228` : titre « Défausser {…} ? », « Tu gagneras … Action irréversible. », « Annuler » puis « Défausser » + `WCoin`) mais **dans la modale de carte, sans second dialogue** (un `role=dialog` de plus rendrait ambigus les `page.getByRole('dialog')` des tests, et `alertdialog` ferait concurrence au dialogue du recyclage en masse) : le clic sur « Défausser » remplace la zone d'actions de la modale par un panneau `div[role="group"][aria-labelledby]` (titre « Défausser {titre} ? » par `useId`, « Tu gagneras 1 wikibidou. Action irréversible. », « Annuler » qui reçoit le focus, « Défausser » + `WCoin` + chip « +1 W ») ; le bouton d'origine disparaît pendant la confirmation (un seul `/^Défausser/` dans la modale à la fois) ; « Annuler » rend le focus au bouton « Défausser » ; `useShop().setBalance` après succès comme aujourd'hui ;
  - **clé d'idempotence** : la clé `apiOnce` naît au clic confirmé et survit à un nouvel essai après `UNSURE` (le nouvel essai ne repasse pas par la confirmation : la modale reste sur le panneau de confirmation tant que l'issue est incertaine) ; oubliée une fois l'issue connue.
- **États de maquette** : `collection` (défaut), `collection--selection`, `collection--ralentir`, `collection--vide` ; `carte` (défaut), `carte--marche`, `carte--vente`, `carte--lancee`, `carte--defausse`.
- **Fonctions à garder** : favoris, étiquettes (`TagPicker`, « Filtrer par étiquette », « Appliquer une étiquette », « Retirer l'étiquette »), « Tout sélectionner », recyclage en masse, « Signaler l'image », `ImageCredit`, lien Wikipédia, licence, Q-Score, Exemplaires, Vues (30j), solde mis à jour sans navigation, PRO de l'onglet Marché (`ProBadge active`).
- **Tests à mettre à jour (légitimes : ajout V7 « confirmation de la défausse »)**, adaptation attendue pour chacun : après le clic `/^Défausser/` dans la modale, un **second** `dialog.getByRole('button', { name: /^Défausser/ }).click()` (le bouton du panneau de confirmation) :
  - `collection.spec.ts:162` (`openThenLeave` : copie sortie de la page) ; `:373` (Idempotency-Key envoyée : lue sur la requête qui suit le clic confirmé) ; `:549` ; `:569` (504 de la plateforme → `UNSURE` → nouvel essai **avec la même clé** : le nouvel essai se fait depuis le panneau de confirmation resté ouvert, sans re-confirmer ; `keys` contient deux fois la même clé) ; `:662` (deux modales successives, `seen` compté une fois) ; `:722` ; `:756` ;
  - `journey.spec.ts:53` ;
  - aucun autre test de la défausse en masse (`:301`, `:400`, `:413-418`, `:443-444`, `:603-614`) ne change.
  Nouveaux : « Annuler » de la confirmation ne défausse rien et rend le focus au bouton « Défausser » ; un seul bouton `/^Défausser/` visible dans la modale pendant la confirmation ; verrou « En échange » ; « Nouvelles » (vue, compte, retombée du badge) ; anneaux et « Dernières obtenues » (`data-ready`, échec) ; « Voir toutes les cartes » à vide ; axe sur la confirmation (`a11y.spec.ts`).
- [ ] **Step 1: Tests qui échouent** ; **Step 2:** `flock … npx playwright test e2e/collection.spec.ts e2e/journey.spec.ts` → échec ; **Step 3: Implémenter.**
- [ ] **Step 4: Contrôles rapides ; ciblés** `e2e/selectors.spec.ts e2e/collection.spec.ts e2e/journey.spec.ts e2e/global-collection.spec.ts e2e/marketplace.spec.ts e2e/a11y.spec.ts e2e/nav-counts.spec.ts` → vert.
- [ ] **Step 5: Consigner** (section « Ajouts du M6c ») : bandeau (totaux, anneaux avec leur adaptation « six succès les plus proches », dernières obtenues), « Nouvelles », verrou « En échange », éventail et « Voir toutes les cartes », sous-libellés ATK/DEF, boîte de vente détaillée, défausse confirmée.
- [ ] **Step 6: Captures** (amorçage `amorceJouer`, Recette point 3, qui couvre chaque état listé ici ; un état de dialogue, d'aide ou d'onglet s'obtient par un clic) des 4 états de `collection` et 5 de `carte`, bureau, téléphone, pleine page.
- [ ] **Step 7: Commit** — `feat(collection): bandeau bilan au dessin validé (totaux, anneaux du prochain succès, dernières obtenues), vue « Nouvelles », verrou « En échange », collection vide en éventail, fiche en feuille au téléphone, boîte de vente détaillée, défausse confirmée`

---

### Task 11a: Bataille — lobby

Modèle : fort · un relecteur. La revue vérifie U1 et U2 (pages de documentation lues et citées dans le rapport, aucun doublon).

Découpage (revue du 2026-12-06) : la bataille (≈ 1 000 lignes d'interface, `battle.spec.ts` de 1 323 lignes) ne tient pas en une passe ; 11a fait le lobby (`/battle`), 11b l'arène (`/battle/[id]`, choix des cartes compris, `DeckSlots` y vivant). Un test qui traverse les deux écrans est repris par la sous-tâche qui le casse et rejoué par les deux.

**Files:**
- Modify: `app/(game)/battle/{page,battle-client}.tsx`, `components/battle/{BattleRules.tsx,types.ts}` (lobby), `components/battle/types.test.ts` (si `battleLine` change de forme), `e2e/battle.spec.ts`, `e2e/a11y.spec.ts` (partie lobby de `:492-556`), `e2e/profile.spec.ts:247`, `docs/suivi.md`
- Hors dépôt : `S/amorcage.ts` (`amorceBataille`, créé : défis reçu et envoyé, quota plein, parties en cours et terminées)

**Interfaces:**
- Consumes : `GET/POST /api/battles`, `PATCH /api/battles/[id]` (accepter, refuser), `GET /api/friends`, `Tabs`, `Avatar`, `formatAgo`, `HelpDialog`, `Modal`, `useShop()`, règles lues de la config (`invite_ttl_h`, nombre de questions, quota).
- Produces :
  - deux colonnes ; duel mis en scène ; panneau « Défis du jour » avec **un seul nœud de texte** « N / M défis aujourd'hui » (`battle.spec.ts:74` et suivants) et « Nouveaux défis à HH:MM » gardé ; lien Pro « Voir l'abonnement » gardé ; panneau Récompenses ; lignes des parties avec `formatAgo` ; listes « En cours » / « Terminées » gardées en onglets ARIA (J8), couleurs `text-green-400`, `text-[var(--color-foreground)]/60` gardées ; `battleLine` garde ses textes ;
  - modale « Défier un ami » (`role=radiogroup` des amis, « Voir la bataille » pour une paire déjà en jeu, « Envoyer le défi », fermeture « Fermer le défi ») ; textes « Aucun ami à défier. » et « Ajoute des amis depuis la page Amis. » gardés dans la modale ; **bloc « Ensuite »** (ajout : « {ami} a {invite_ttl_h} h pour accepter, sinon le défi expire. », puis le déroulé de la partie, chiffres lus des règles, jamais en dur) ;
  - défi reçu : dialogue « Défi de {pseudo} » avec Refuser / « Accepter le défi » et **bloc « Si tu acceptes »** (même déroulé) ;
  - `useShop().reload()` après accepter, refuser, envoyer (compteur Bataille) ;
  - variante sans donnée : pas d'avatar adverse (initiale), pas de présence (Tasks 19, 26).
- **États de maquette** : `bataille` (défaut), `bataille--aide`, `bataille--defi`, `bataille--defi--<ami>`, `bataille--quota`, `bataille--recu`.
- **Fonctions à garder** : « Défier un ami » (et le lien « Défier » des profils, `profile.spec.ts:247`), accepter / refuser, quota et « Nouveaux défis à HH:MM », « Voir la bataille », listes En cours / Terminées, lien Pro, lecture des amis en échec + « Réessayer » dans la modale, `UNSURE`.
- **Tests à mettre à jour (légitimes : structure des ajouts V7 et J4)** : `battle.spec.ts:54` et ses usages (`friendRow` passe dans la modale : aide `challenge(page, ami)` = ouvrir « Défier un ami », cocher la radio, « Envoyer le défi ») ; `:449` (titre du dialogue focalisé après « Réessayer ») ; `:466-473` (recompter les cibles à 360 px, boucle des 44 px gardée) ; `profile.spec.ts:247` ; partie lobby de `a11y.spec.ts:492-533`. Liste complète : A/jouer-bataille.md §8. Aucune autre phrase ne change.
- [ ] **Step 1: Tests** (mis à jour + nouveaux : modale de défi, ami déjà en bataille, quota plein, 429, `UNSURE`, blocs « Ensuite » et « Si tu acceptes » avec les chiffres de la config) ; **Step 2:** `flock … npx playwright test e2e/battle.spec.ts` → échec ; **Step 3: Implémenter.**
- [ ] **Step 4: Contrôles rapides ; ciblés** `e2e/selectors.spec.ts e2e/battle.spec.ts e2e/battle-journey.spec.ts e2e/profile.spec.ts e2e/a11y.spec.ts e2e/nav-counts.spec.ts` → vert.
- [ ] **Step 5: Consigner** (« Ajouts du M6c ») : défi en modale, blocs « Ensuite » et « Si tu acceptes », panneau Récompenses, duel mis en scène.
- [ ] **Step 6: Captures** (amorçage `amorceBataille`, Recette point 3, qui couvre chaque état listé ici ; un état de dialogue, d'aide ou d'onglet s'obtient par un clic) des 6 états du lobby, bureau, téléphone, pleine page.
- [ ] **Step 7: Commit** — `feat(battle): lobby au dessin « jeu » (défi en modale avec « Ensuite », défi reçu avec « Si tu acceptes », duel, défis du jour, récompenses)`

---

### Task 11b: Bataille — arène et choix des cartes (E13, E14)

Modèle : fort · deux relecteurs : la plus grosse reprise de tests. La revue vérifie U1 et U2 (pages de documentation lues et citées dans le rapport, aucun doublon).

**Files:**
- Modify: `app/(game)/battle/[id]/*`, `components/battle/{DeckSlots.tsx,QuizForm.tsx,BattleRules.tsx,types.ts}` (arène), `e2e/battle.spec.ts`, `e2e/battle-journey.spec.ts`, `e2e/a11y.spec.ts:534-556`, `docs/suivi.md`
- Hors dépôt : `S/amorcage.ts` (`amorceBataille`, étendu : `deck_selection`, question, réponse, attaque, attente, victoire, défaite, par `wm.battle_create` + `wm.battle_action`)

**Interfaces:**
- Consumes : `GET/PATCH /api/battles/[id]`, `POST /api/battles` (Revanche), `Card` (`mini`, grille, `lg`), `Avatar`, `Countdown` (Task 3), `BackLink`, `HelpDialog`, `useShop()`.
- Produces :
  - `BackLink` « Batailles » ; h1 « Contre {pseudo} » (J4, **E14**) ; h2 « moi contre lui » gardé (cible du focus) ; « Comment ça marche ? » dans l'en-tête ; « Abandonner » (drapeau, dialogue « Abandonner la bataille ? », `bg-red-700` gardé) ; face-à-face avec `role="meter"` nommé « PV de {pseudo} » et texte sr-only « PV x / y » gardé ; dernier coup en rouge sur la barre ;
  - quiz : tuiles qui **enveloppent** les radios, groupe nommé par l'énoncé, h3 « Question k / 3 » gardé, « Valider ma réponse » ; retour « Bonne réponse ! » / « Mauvaise réponse. La bonne réponse était : X » gardés ; « Continuer » gardé ;
  - attaque : radios + « Attaquer avec {titre} » (ajout), « Déjà utilisée » gardé ; attente : « La page se met à jour toute seule » (ajout, le sondage existe) ;
  - fin : ratio, deck gagnant, **« Revanche »** (POST direct, compte dans le quota, 409 et 429 traités ; **E13**, remplace le lien « Nouveau défi ») ; « +50 wikibidous » gardé ; `role=log` du déroulé avec ses phrases ;
  - choix des cartes : grille à cases (une case par carte), recherche et tri (ajout ; **pas** le placeholder de la Collection, règle 9), PV du deck en direct (somme des DEF), « Valider mon deck » gardé ; avertissement d'inactivité, attribution CC BY-SA, « Ouvrir des paquets » gardés ;
  - `useShop().reload()` après valider un deck, répondre, attaquer, abandonner (compteur Bataille) ;
  - variante sans donnée : pas d'avatar adverse (initiale), pas de source de la bonne réponse, pas de vues dans le choix d'attaque (Task 19, O4).
- **États de maquette** : `bataille--deck`, `bataille--deck--<ami>--<cartes>` (choix des cartes, rendu dans l'arène de l'app) ; `arene` (question), `arene--reponse`, `arene--attaque`, `arene--attente`, `arene--fin`, `arene--defaite`, `arene--aide`.
- **Fonctions à garder** : « Abandonner », sondage et relecture à chaque affichage (`battle.spec.ts:1036`), « Retour aux batailles », avertissement d'inactivité, attribution CC BY-SA, « Ouvrir des paquets », « Déjà utilisée », copie du deck défaussée gardée au panneau (`:994`).
- **Tests à mettre à jour (légitimes : E13, E14, structure des ajouts V7)** : `battle.spec.ts:544-563`, `:613`, `:642-667`, `:692-693`, `:727-728`, `:822-825`, `:1036`, `a11y.spec.ts:545-548`, `battle-journey.spec.ts:16`, `:33-35`, `:96-100` (grille à cases au lieu des emplacements) ; `:675`, `:709-711`, `:748-754`, `:853`, `:994-1000`, `battle-journey.spec.ts:15`, `:111` (aide `attackWith(page, titre)` : cocher puis « Attaquer avec … ») ; `:606` (h1 « Contre {pseudo} », E14) ; `:930` (« Revanche » au lieu de « Nouveau défi », E13) ; `:1088-1095` (recompter les cibles à 360 px) ; `a11y.spec.ts:534-556` (chemin du deck). Liste complète : A/jouer-bataille.md §8.
- [ ] **Step 1: Tests** (mis à jour + nouveaux : Revanche succès, 409, 429 ; mini-carte du face-à-face à 360 px ; PV du deck en direct) ; **Step 2:** `flock … npx playwright test e2e/battle.spec.ts e2e/battle-journey.spec.ts` → échec ; **Step 3: Implémenter.**
- [ ] **Step 4: Consigner E13 et E14** dans `docs/suivi.md` ; « Ajouts du M6c » : attaque par carte nommée, dernier coup en rouge, recherche et tri du choix des cartes, PV en direct, « La page se met à jour toute seule ».
- [ ] **Step 5: Point de contrôle complet** sous le verrou → vert.
- [ ] **Step 6: Captures** (amorçage `amorceBataille`, Recette point 3, qui couvre chaque état listé ici ; un état de dialogue, d'aide ou d'onglet s'obtient par un clic) des 2 états du choix des cartes et des 7 de l'arène, bureau, téléphone, pleine page.
- [ ] **Step 7: Commit** — `feat(battle): arène au dessin « jeu » (quiz en tuiles, attaque par carte choisie, PV en jauge, revanche, choix des cartes en grille) (Écarts E13, E14 consignés dans docs/suivi.md)`

---

### Task 12a: Échanges — liste (E17)

Modèle : fort · un relecteur. La revue vérifie U1 et U2 (pages de documentation lues et citées dans le rapport, aucun doublon).

Découpage (revue du 2026-12-06) : liste (12a), détail (12b), composition (12c), chacune avec ses rejeux ; `trades.spec.ts` fait 953 lignes.

**Files:**
- Modify: `app/(game)/trades/{page,trades-client}.tsx`, `components/trades/{TradeCard,ItemChips}.tsx`, `components/trades/TradeCard.test.tsx`, `e2e/trades.spec.ts`, `e2e/a11y.spec.ts` (partie liste de `:563-615`), `docs/suivi.md`
- Hors dépôt : `S/amorcage.ts` (`amorceEchanges`, créé : Reçues, Envoyées, Historique, vides)

**Interfaces:**
- Consumes : `/api/trades`, `/api/friends`, `Tabs` (actif `border-b-2 border-[var(--color-accent)] text-[var(--color-accent)]`), `Card size="mini"`, `formatAgo`, `HelpDialog`.
- Produces : en-tête avec aide et « Proposer un échange » ; onglets Reçues / Envoyées / Historique avec compteurs (Reçues en rouge) ; offre : contrat `div.card-frame.p-4 > button[aria-label="Voir le détail de l'échange"]` gardé, `time[datetime]` avec `formatAgo` en texte (`datetime` inchangé), statut avec « · » et ses classes de couleur gardées (`.text-amber-600`, `.text-red-400`, `.text-green-400`, `.text-[var(--color-foreground)]/60`, `.text-sky-400`), `svg.lucide-arrow-left-right`, pastilles de cartes au fond inline `var(--color-rarity-x)22` (`ItemChips.tsx:13`) gardées, pastilles En attente / Contre-offre / Expiré, mini-cartes (catégorie et stats : Task 21, O5), actions en ligne dans un `div` voisin du bouton (logique extraite de `act()` en un crochet partagé avec le détail) ; « Message à X » sur l'offre (**E17**, revient sur M4b-24) ; vides par onglet focalisables (`tabIndex=-1`) ; colonne « Proposer à un ami » ; `useShop().reload()` après accepter, refuser, annuler (compteur Échanges).
- **États de maquette** : `echanges` (Reçues), `echanges--envoyees`, `echanges--historique`, `echanges--1` (vide Reçues), `echanges--historique--1`, `echanges--vide`, `echanges--aide`.
- **Fonctions à garder** : accepter, refuser, annuler depuis la liste ; « Voir le détail de l'échange » ; `UNSURE` ; « Charger la suite » de la liste (s'il existe) ; lecture en échec + « Réessayer ».
- **Tests à mettre à jour (légitimes : E17, ajouts V7)** : `TradeCard.test.tsx:40-46` (« Message » présent : M4b-24 inversé), `:48-51` (texte relatif, `datetime` inchangé) ; `trades.spec.ts:507`, `:512` (actions en ligne dans le contrôle des 44 px). Textes gardés (J4 : `De X`, « X offre », « En échange de »…). Liste complète : A/echanges.md §7.
- [ ] **Step 1-3:** tests, échec (`flock … npx playwright test e2e/trades.spec.ts`), implémentation.
- [ ] **Step 4: Consigner E17** dans `docs/suivi.md` (remplace la ligne de S:112) ; « Ajouts du M6c » : compteurs des onglets, pastilles de statut, dates relatives, colonne « Proposer à un ami », actions en ligne.
- [ ] **Step 5: Contrôles rapides ; ciblés** `e2e/selectors.spec.ts e2e/trades.spec.ts e2e/trade-journey.spec.ts e2e/notifications.spec.ts e2e/a11y.spec.ts e2e/nav-counts.spec.ts` → vert.
- [ ] **Step 6: Captures** (amorçage `amorceEchanges`, Recette point 3, qui couvre chaque état listé ici ; un état de dialogue, d'aide ou d'onglet s'obtient par un clic) des 7 états.
- [ ] **Step 7: Commit** — `feat(trades): liste à onglets comptés, actions en ligne et « Message à X » (Écart E17 consigné dans docs/suivi.md)`

---

### Task 12b: Échanges — détail

Modèle : courant · un relecteur. La revue vérifie U1 et U2 (pages de documentation lues et citées dans le rapport, aucun doublon).

**Files:**
- Modify: `app/(game)/trades/[id]/{page,trade-client}.tsx`, `components/trades/{ItemChips,types}.ts*` (si le détail les partage), `e2e/trades.spec.ts`, `docs/suivi.md`
- Hors dépôt : `S/amorcage.ts` (`amorceEchanges`, étendu : e1 à e10 par `wm.create_trade` puis acceptation, refus, annulation, contre-offre, `expires_at` reculé pour e10)

**Interfaces:**
- Consumes : `/api/trades/[id]`, `/api/chat/[peerId]` (résumé du fil), `Card` (grille, 140 px dès que plusieurs), `Amount`, `Countdown` (Task 3), `BackLink`, `HelpDialog`.
- Produces : `BackLink` ; sous-titre `main p[tabindex="-1"]` gardé ; **un seul** `time` d'expiration ciblable (`time.text-amber-600`) ; face-à-face « tu reçois / tu donnes » (liseré émeraude côté reçu ; « tu as reçu / tu as donné » sur un échange accepté ; ni mention ni liseré sur un échange refusé, annulé, contre-offert ou expiré) ; avertissements calculés : verrou (ambre), vente (rouge, `role=alert`), « W seuls » (info) ; aparté « Avec X » (résumé du fil) ; lien contre-offre ↔ offre d'origine (`parent_trade_id` : « Voir sa contre-offre », « Contre-offre de X à ton offre ») ; phrases de fin ; « Proposer un autre échange » ; « Accepter l'échange » ; aide de l'en-tête titrée **« Avant de répondre »** sur une offre reçue et **« Bon à savoir »** sur une offre envoyée (trois règles : tout s'échange d'un coup ; vérifié à l'acceptation, avec la phrase d'échec exacte « Vous ne possédez pas cette carte » ; contre-offre) ; `useShop().reload()` après accepter, refuser, annuler.
- **États de maquette** (correspondance relevée dans `M/rapports/echanges-fabrication.md:40-47`, `:118-137` et `M/social.js:69-76`, `M/ecran-echanges.js:14-15`) : `echange` (défaut) et `echange--detail` = **e1**, offre reçue en attente (une carte de chaque côté, verrou) ; `echange--e2` = **contre-offre reçue** en attente, réponse à ton offre e9 (plusieurs cartes : 140 px) ; `--e3` = offre **envoyée** en attente (plusieurs cartes, verrou) ; `--e4` = offre envoyée en attente, **« W seuls »** (« Tes {n} W ne sont pas mis de côté ») ; `--e5` = envoyée **acceptée** ; `--e6` = **refusée** ; `--e7` = **annulée** ; `--e8` = reçue **acceptée** (« Tu as accepté cette offre ») ; `--e9` = **« Contre-offre »** (ton offre, à laquelle e2 répond : « Voir sa contre-offre ») ; `--e10` = **« Expiré »** (ton offre, badge neutre, aucun délai) ; `echange--aide`. L'alerte de vente n'a aucune capture (aucune donnée de M ne la déclenche) : test seulement.
- **Fonctions à garder** : accepter, refuser, contre-offre, annuler, « Message », lecture en échec + « Réessayer », introuvable.
- **Tests à mettre à jour (légitimes)** : `trades.spec.ts:206-207`, `:138` (cibler `time.text-amber-600`, un seul). Textes gardés (J4). Liste complète : A/echanges.md §7.
- [ ] **Step 1-3:** tests (dont : titre de l'aide selon le sens, avertissement de vente sur une seule copie en vente, lien contre-offre ↔ origine), échec, implémentation.
- [ ] **Step 4: Consigner** (« Ajouts du M6c ») : face-à-face, avertissements, aparté du fil, lien contre-offre ↔ origine, « Avant de répondre » / « Bon à savoir », « Proposer un autre échange ».
- [ ] **Step 5: Contrôles rapides ; ciblés** `e2e/selectors.spec.ts e2e/trades.spec.ts e2e/trade-journey.spec.ts e2e/a11y.spec.ts` → vert.
- [ ] **Step 6: Captures** (amorçage `amorceEchanges`, Recette point 3, qui couvre chaque état listé ici ; un état de dialogue, d'aide ou d'onglet s'obtient par un clic) des 12 états (`echange`, `--detail`, `--e2` à `--e10`, `--aide`).
- [ ] **Step 7: Commit** — `feat(trades): détail en face-à-face avec avertissements, aparté du fil et lien vers la contre-offre`

---

### Task 12c: Échanges — composition (E15)

Modèle : fort · un relecteur. La revue vérifie U1 et U2 (pages de documentation lues et citées dans le rapport, aucun doublon).

**Files:**
- Modify: `app/(game)/trades/new/page.tsx`, `components/trades/{TradeComposer.tsx,compose.ts}`, `e2e/trades.spec.ts`, `e2e/trade-journey.spec.ts`, `e2e/a11y.spec.ts` (partie composition de `:563-615`), `docs/suivi.md`
- Hors dépôt : `S/amorcage.ts` (`amorceEchanges`, étendu : ami pour `?with`, contre-offres e1 et e3)

**Interfaces:**
- Consumes : `/api/trades` (POST), `/api/friends`, lecture de composition existante (`wishlisted_by`), `Card`, `Amount`, `Pagination`, `useShop()` (solde).
- Produces : choix de l'ami par liste quand `?with` manque ; bandeau de contre-offre préremplie ; côtés en onglets au téléphone ; tuiles à case à cocher (`label` qui enveloppe la tuile), pas à pas pour plusieurs exemplaires ; `Pagination` (**E15**, au lieu de « Charger la suite ») ; résumé collant ; champ W en texte `inputMode="numeric"` (inchangé) ; au moins une carte (règle du serveur) ; **rappel du solde** (`useShop().state.me` : « {solde} W disponibles » près du champ W ; absent de l'app aujourd'hui, `TradeComposer.tsx` n'affiche aucun solde : ajout visuel) ; marqueur « Dans ta liste de souhaits » (`wishlisted_by`) ; « Tu en as N » et cartes complètes : Task 21 (O5) ; `useShop().reload()` après envoi.
- **États de maquette** : `echange--proposer`, `echange--proposer--<ami>` (×3), `echange--proposer--aide`, `echange--proposer--e1`, `echange--proposer--e3`.
- **Fonctions à garder** : contre-offre, « Filtrer mes cartes » (recherche, **pas** le placeholder de la Collection), plafond « Tu offres (n/100) », « Wikibidous offerts », « Envoyer la contre-offre », « Tes choix », `UNSURE`.
- **Tests à mettre à jour (légitimes : E15, structure)** : `trades.spec.ts:697-733` (`Pagination` au lieu de « Charger la suite ») ; `trade-journey.spec.ts:92-93`, `:115-118` (cases à cocher et pas à pas au lieu des spinbuttons). Textes de l'app gardés (J4).
- [ ] **Step 1-3:** tests (dont : rappel du solde mis à jour après un achat à la boutique), échec (`flock … npx playwright test e2e/trades.spec.ts e2e/trade-journey.spec.ts`), implémentation.
- [ ] **Step 4: Consigner E15** dans `docs/suivi.md` ; « Ajouts du M6c » : choix de l'ami par liste, contre-offre préremplie, cases et pas à pas, résumé collant, rappel du solde, marqueur de liste de souhaits.
- [ ] **Step 5: Point de contrôle complet** sous le verrou → vert.
- [ ] **Step 6: Captures** (amorçage `amorceEchanges`, Recette point 3, qui couvre chaque état listé ici ; un état de dialogue, d'aide ou d'onglet s'obtient par un clic) des 7 états.
- [ ] **Step 7: Commit** — `feat(trades): composition à cases et pas à pas, contre-offre préremplie, rappel du solde, pagination (Écart E15 consigné dans docs/suivi.md)`

---

### Task 13a: Marché — liste

Modèle : courant · un relecteur. La revue vérifie U1 et U2 (pages de documentation lues et citées dans le rapport, aucun doublon).

Découpage (revue du 2026-12-06) : marché (13a), enchère (13b), toutes les cartes (13c) ; `marketplace.spec.ts` fait 999 lignes.

**Files:**
- Modify: `app/(game)/marketplace/{page,market-client}.tsx`, `components/market/{AuctionTile,MarketPanel}.tsx`, `components/market/AuctionTile.test.tsx` (inclusion de classes si une classe s'ajoute), `e2e/marketplace.spec.ts`, `e2e/market-journey.spec.ts`, `docs/suivi.md`
- Hors dépôt : `S/amorcage.ts` (`amorceMarche`, créé)

**Interfaces:**
- Consumes : `/api/marketplace*`, `Tabs` (actif `border-b-2 border-amber-500 text-amber-600`), `Amount`, `Countdown`, `Card`.
- Produces : solde « disponibles · réservés » (somme de mes mises en tête lue dans « Mes enchères » ; si la lecture ne la donne pas : Task 22, O6) ; « Vendre une carte » (lien vers `/collection`) ; onglets ARIA avec badges ; tri `aria-label="Trier les enchères"` ; quota en 5 segments + « Voir l'abonnement » (J4) ; emplacements libres ; grille `div.flex.flex-wrap.justify-center.gap-3 > div[id^="marketplace-auction-"]` (`market-client.tsx:250`, aucune enveloppe neuve) ; tuile : contrat `div#marketplace-auction-<id> > a.card-frame.block.p-3`, `time[datetime].text-amber-600.tabular-nums`, `p.truncate` « Vendu par … » gardés, En tête / Surenchéri, « ta mise » ; **historique en lignes dont chaque ligne garde `id="marketplace-auction-<id>"`** (ancres et tests du marché ; la ligne reste un `div`, la règle 8 le permet : id du contrat) ; « Possédée », « Retirée », « Terminée », « Charger la suite » gardés ; `useShop().reload()` après une action.
- **États de maquette** : `marche` (défaut), `marche--ventes`, `marche--ventes-vide`, `marche--encheres`, `marche--encheres-vide`, `marche--gagnees`, `marche--gagnees-vide`, `marche--historique`, `marche--historique-vide`, `marche--vide`, `marche--quota`.
- **Fonctions à garder** : tri, « Charger la suite », onglets Mes ventes / Mes enchères / Gagnées / Historique, quota et lien Pro, lecture en échec + « Réessayer ».
- **Tests à mettre à jour (légitimes)** : `marketplace.spec.ts:72-76` (badge dans le nom des onglets ; le texte « Mes ventes (0/5) » reste contenu), `:255-260` (historique en lignes ; `#marketplace-auction-<id>` toujours trouvé). Tous les textes vides et messages gardés (J4). Liste complète : A/marche.md §7.
- [ ] **Step 1-3:** tests, échec (`flock … npx playwright test e2e/marketplace.spec.ts e2e/market-journey.spec.ts`), implémentation.
- [ ] **Step 4: Consigner** (« Ajouts du M6c ») : « Vendre une carte », emplacements libres, En tête / Surenchéri, quota en segments, disponibles · réservés.
- [ ] **Step 5: Contrôles rapides ; ciblés** `e2e/selectors.spec.ts e2e/marketplace.spec.ts e2e/market-journey.spec.ts e2e/a11y.spec.ts` → vert.
- [ ] **Step 6: Captures** (amorçage `amorceMarche`, Recette point 3, qui couvre chaque état listé ici ; un état de dialogue, d'aide ou d'onglet s'obtient par un clic) des 11 états.
- [ ] **Step 7: Commit** — `feat(market): marché à quota segmenté et emplacements libres, tuiles En tête/Surenchéri, historique en lignes`

---

### Task 13b: Marché — enchère

Modèle : courant · un relecteur. La revue vérifie U1 et U2 (pages de documentation lues et citées dans le rapport, aucun doublon).

**Files:**
- Modify: `app/(game)/marketplace/[auctionId]/*`, `components/market/BidBox.tsx`, `e2e/marketplace.spec.ts`, `docs/suivi.md`
- Hors dépôt : `S/amorcage.ts` (`amorceMarche`, étendu : en tête, surenchéri, vendeur, mise trop basse)

**Interfaces:**
- Consumes : `/api/marketplace/[auctionId]*`, `Amount`, `Countdown`, `Card`, `Modal placement="sheet"`, `useShop()`.
- Produces : KPI ; « il te restera X W » ; note d'anti-snipe ; bandeaux « Tu es en tête » / « Surenchéri » ; « Miser » `aria-disabled` + garde quand je suis en tête ; « départ N W » ; feuille de la carte au téléphone ; analyse du marché (dialogue gardé, fermeture « Fermer l'analyse du marché », corrige `auction-client.tsx:350`) ; `type=number` de la mise (J6) ; « Auction not found » (J7) ; `useShop().reload()` après une mise.
- **États de maquette** : `enchere` (défaut), `enchere--entete`, `enchere--surencheri`, `enchere--vendeur`, `enchere--v1`, `enchere--a5`, `enchere--introuvable`, `enchere--trop-bas`, `enchere--verification`, `enchere--creee`, `enchere--carte`.
- **Fonctions à garder** (côté vendeur, absentes ou partielles dans la maquette) : « Retirer », « Baisser le prix » / « Nouveau prix » / « Valider », **« Finaliser la vente »** (absent de la maquette : gardé, au dessin des boutons de la page) ; bascule « Liste de souhaits » de la page d'enchère (`auction-client.tsx:251`) ; vérification humaine ; analyse du marché ; focus jamais sur `body` après une action (`auction-client.tsx:136`, `:193`).
- **Tests à mettre à jour (légitimes)** : `marketplace.spec.ts:339-346` (« Miser » `aria-disabled` en tête). Textes gardés (J4).
- [ ] **Step 1-3:** tests (dont « Finaliser la vente » et la bascule « Liste de souhaits » toujours là), échec, implémentation.
- [ ] **Step 4: Consigner** (« Ajouts du M6c ») : KPI, « il te restera », bandeaux En tête / Surenchéri, « départ N W », feuille de la carte.
- [ ] **Step 5: Contrôles rapides ; ciblés** `e2e/selectors.spec.ts e2e/marketplace.spec.ts e2e/market-journey.spec.ts e2e/a11y.spec.ts` ; `grep -rn 'aria-label="Fermer"' app components` → seulement `CardModal` → vert.
- [ ] **Step 6: Captures** (amorçage `amorceMarche`, Recette point 3, qui couvre chaque état listé ici ; un état de dialogue, d'aide ou d'onglet s'obtient par un clic) des 11 états.
- [ ] **Step 7: Commit** — `feat(market): enchère détaillée avec « il te restera », bandeaux de position et feuille de carte au téléphone`

---

### Task 13c: Toutes les cartes

Modèle : courant · un relecteur. La revue vérifie U1 et U2 (pages de documentation lues et citées dans le rapport, aucun doublon).

**Files:**
- Modify: `app/(game)/global-collection/*`, `e2e/global-collection.spec.ts`, `docs/suivi.md`
- Hors dépôt : `S/amorcage.ts` (`amorceBase` + `wishlist_items`)

**Interfaces:**
- Consumes : `/api/cards` (`wishlist`, `missing`), `/api/my-collection/stats` (« n à toi »), `Card`, `Countdown`.
- Produces : « n à toi » par rareté ; bascule « Liste de souhaits » (nom exact gardé, `global-collection.spec.ts:133-135`, `svg.lucide-bookmark`) ; **signet par carte (`wishlistCardIds`) ajouté comme dernier enfant de la carte** (ou hors de la grille), **jamais d'enveloppe autour de la carte** : la grille `div.flex.flex-wrap.justify-center.gap-3` (`global-client.tsx:239`) garde ses cartes en **enfants directs** (`div[class*="glow-"]`, « sans wrapper », R§6.8), sans `li`, sans `div.relative.isolate.group` ni `div.absolute.top-2.right-2` (`global-collection.spec.ts:38-40`) ; bandeau `main .card-frame` « cartes au total » / « Recherche active : pas de décompte par rareté ni de total exact » gardé (`global-client.tsx:175-193`, `global-collection.spec.ts:31-33`) ; pastille ami `span.rounded-full.bg-sky-300/65` gardée ; « Pas encore à moi » (`missing=1`) ; « Effacer » dans le champ ; rappel de l'alerte ; pagination du haut en texte (J17) ; fiche sans vente ni défausse ; `gc-search-error` passe en `useId`.
- **États de maquette** : `toutes-les-cartes` (défaut), `--souhaits`, `--recherche`, `--manquantes`, `--fiche`.
- **Fonctions à garder** : recherche, raretés, bascule « Liste de souhaits », pagination, fiche de carte (lecture seule), pastille ami, crédits d'image.
- **Tests à mettre à jour (légitimes)** : `global-collection.spec.ts:31-33` (regex des raretés avec « n à toi »). **Aucun changement** de `global-collection.spec.ts:9-11`, `profile.spec.ts:616`, `a11y.spec.ts:321` (`main div.flex.flex-wrap.justify-center.gap-3 > div[class*="glow-"]`) : ils sont rejoués. Liste complète : A/marche.md §7.
- [ ] **Step 1-3:** tests, échec (`flock … npx playwright test e2e/global-collection.spec.ts`), implémentation.
- [ ] **Step 4: Consigner** (« Ajouts du M6c ») : « n à toi », signet, « Pas encore à moi », « Effacer », rappel de l'alerte.
- [ ] **Step 5: Point de contrôle complet** sous le verrou (rejeux de `global-collection.spec.ts:9-11`, `profile.spec.ts:616`, `a11y.spec.ts:321` compris) → vert.
- [ ] **Step 6: Captures** (amorçage `amorceBase` + `wishlist_items`, Recette point 3, qui couvre chaque état listé ici ; un état de dialogue, d'aide ou d'onglet s'obtient par un clic) des 5 états.
- [ ] **Step 7: Commit** — `feat(catalog): toutes les cartes avec « n à toi », signets en enfant de carte, « Pas encore à moi »`

---

### Task 14: Succès et classement (E12)

Modèle : courant · un relecteur. La revue vérifie U1 et U2 (pages de documentation lues et citées dans le rapport, aucun doublon).

**Files:**
- Modify: `app/(game)/achievements/*`, `app/(game)/leaderboard/*`, `components/ui/DataTable.tsx` (variante, sans casser l'admin), `components/guild/*` (variante du tableau des guildes partagé avec `/guild`), `e2e/achievements.spec.ts`, `e2e/leaderboard.spec.ts`, `e2e/guild.spec.ts:688-723`, `e2e/a11y.spec.ts:719-752`, `docs/suivi.md`
- Hors dépôt : `S/amorcage.ts` (`amorceProgresser`, créé)

**Interfaces:**
- Consumes : `/api/achievements*`, `/api/leaderboard`, `/api/guilds/leaderboard`, `Badge`, `button.claim`, `ordinal`, `SeasonBadge`, `GuildCrest`, `HelpDialog`, `checkAchievements` (Task 6).
- Produces :
  - **succès** : bandeau bilan (« {n} / {total} succès débloqués » et « {k} à réclamer », textes de l'app gardés par J4, `achievements-client.tsx:146-147` ; W gagnés, raccourci vers le prochain succès atteint) **sans `h2`** ; un panneau par catégorie en colonnes CSS, **DOM dans l'ordre des catégories** (`achievements.spec.ts:35`) ; nom du succès en `h3` ; badge « Réclamé le {date} » ; « Réclamer » en `claim` 44 px ; **« Pas encore atteint » remplace « Verrouillé »** (E12) ; `aria-describedby` du bouton vers le `h3` ; `useShop().reload()` après une réclamation (compteur Succès) ; barres de progression : Task 23 (O7), variante sans barre ici ;
  - **classement** : bascules critères × périodes gardées (`min-h-11`) ; tablist « Vues du classement » gardé ; podium avec égalités (places par `ordinal` : « 1er », « 2e »…, « 1re » pour une guilde) ; **table complète** (rangs 1 à 100) sous le podium ; « Ta position » avec « Défier un ami », texte de l'app gardé (J4 : « Ton rang : {rang} ({valeur}) », `leaderboard-client.tsx:127`) ; aide ; pastille de saison ; podium des guildes ; « Ta guilde » (écart avec la guilde de devant, calculé sur la table) ; textes vides gardés.
- **États de maquette** : `succes` (défaut), `succes--menu` ; `classement` (défaut), `classement--aide`, `classement--guildes`, `classement--guildes--aide`.
- **Fonctions à garder** : réclamation et son `UNSURE`, vérification des succès (même horloge que la coquille), critères et périodes, onglet des guildes, classement de la guilde de `/guild` (tableau partagé), lecture en échec + « Réessayer ».
- **Tests à mettre à jour (légitimes)** : `achievements.spec.ts:37`, `a11y.spec.ts:737` (« Pas encore atteint » au lieu de « Verrouillé », E12) ; textes du bilan (`achievements.spec.ts:38`, `:68`) et de « Ta position » (`leaderboard.spec.ts:50`, `:86`) gardés (J4) : rejoués sans changement ; `guild.spec.ts:689` (« fin dans » ; « Jusqu'au {date} » gardé en sr-only), `:691` (« Membres » en sous-titre), `:694` (« (ta guilde) » gardé en sr-only à côté du badge). Liste complète : A/progresser.md §8.
- [ ] **Step 1-3:** tests, échec (`flock … npx playwright test e2e/achievements.spec.ts e2e/leaderboard.spec.ts e2e/guild.spec.ts`), implémentation.
- [ ] **Step 4: Consigner E12** dans `docs/suivi.md` ; « Ajouts du M6c » : bandeau bilan des succès, podium, « Ta position » avec « Défier un ami », aide du classement, écart avec la guilde de devant.
- [ ] **Step 5: Contrôles rapides ; ciblés** les trois specs + `e2e/guild-journey.spec.ts e2e/selectors.spec.ts e2e/admin.spec.ts e2e/a11y.spec.ts e2e/nav-counts.spec.ts` → vert.
- [ ] **Step 6: Captures** (amorçage `amorceProgresser`, Recette point 3, qui couvre chaque état listé ici ; un état de dialogue, d'aide ou d'onglet s'obtient par un clic) des 6 états.
- [ ] **Step 7: Commit** — `feat(progress): succès par catégorie avec bandeau bilan, classement avec podium, « Ta position » et part de ta guilde (Écart E12 consigné dans docs/suivi.md)`

---

### Task 15a: Communauté — amis (E16)

Modèle : courant · un relecteur. La revue vérifie U1 et U2 (pages de documentation lues et citées dans le rapport, aucun doublon).

Découpage (revue du 2026-12-06) : amis (15a), messages (15b), guilde (15c).

**Files:**
- Modify: `app/(game)/friends/*`, `e2e/friends.spec.ts`, `e2e/social-journey.spec.ts`, `e2e/a11y.spec.ts:397-411`, `docs/suivi.md`
- Hors dépôt : `S/amorcage.ts` (`amorceCommunaute`, créé : amis, demandes)

**Interfaces:**
- Consumes : `/api/friends*`, `/api/friends/search`, `/api/friends/accept-all`, `/api/battles` (pastille de contexte, quota), `Tabs`, `Avatar`, `formatAgo`, `Empty`.
- Produces : onglets « Mes amis » / « Demandes » (sections `h2` gardées **dans** les panneaux, `friends.spec.ts:29`, `:76-86`) ; colonne « Ajouter un ami » avec `#friend-list-search` (id du contrat) ; statut de relation dans les résultats (Déjà ami, Demande envoyée, Accepter) ; menu « … » (`Autres actions pour {pseudo}` : Voir le profil, Défier, Retirer de mes amis ; **E16**) avec confirmation qui garde la phrase « Les échanges en attente entre vous seront annulés. » ; panneau « Défis du jour » (`challenge_quota`) ; « Tout accepter » ; `useShop().reload()` après accepter / refuser (compteur Amis) ; variante sans présence (Task 26, O8).
- **États de maquette** : `amis` (défaut), `amis--demandes`, `amis--recherche`, `amis--recherche--mar` (recherche courte), `amis--menu`, `amis--retirer`, `amis--aide`.
- **Fonctions à garder** : envoyer, accepter, refuser, « Retirer » des demandes envoyées, retirer un ami (et l'annulation des échanges en attente), « Tout accepter », recherche, lien vers le profil, « Défier ».
- **Tests à mettre à jour (légitimes : onglets et menu « … », E16)** : `friends.spec.ts:147-162`, `:255-272`, `:316-329`, `:387-410`, `:504-548`, `a11y.spec.ts:397-411`, `social-journey.spec.ts:66-70` (ouvrir l'onglet avant ; actions par le menu « … » ; recompter les cibles à 360 px). Liste complète : A/communaute.md §7.
- [ ] **Step 1-3:** tests, échec (`flock … npx playwright test e2e/friends.spec.ts e2e/social-journey.spec.ts`), implémentation.
- [ ] **Step 4: Consigner E16** dans `docs/suivi.md` ; « Ajouts du M6c » : menu « … » avec confirmation, « Défier » dans la liste, « Défis du jour », statut de relation dans la recherche.
- [ ] **Step 5: Contrôles rapides ; ciblés** `e2e/friends.spec.ts e2e/social-journey.spec.ts e2e/selectors.spec.ts e2e/a11y.spec.ts e2e/nav-counts.spec.ts` → vert.
- [ ] **Step 6: Captures** (amorçage `amorceCommunaute`, Recette point 3, qui couvre chaque état listé ici ; un état de dialogue, d'aide ou d'onglet s'obtient par un clic) des 7 états.
- [ ] **Step 7: Commit** — `feat(social): amis en onglets avec menu d'actions, statut dans la recherche et défis du jour (Écart E16 consigné dans docs/suivi.md)`

---

### Task 15b: Communauté — messages

Modèle : courant · un relecteur. La revue vérifie U1 et U2 (pages de documentation lues et citées dans le rapport, aucun doublon).

**Files:**
- Modify: `app/(game)/dms/*`, `e2e/dms.spec.ts`, `e2e/a11y.spec.ts:457-489`, `docs/suivi.md`
- Hors dépôt : `S/amorcage.ts` (`amorceCommunaute`, étendu : fils, non lus, demande reçue, demande envoyée, non-ami)

**Interfaces:**
- Consumes : `/api/chat*`, `/api/trades`, `/api/battles` (pastilles de contexte), `Avatar`, `formatAgo`, `Empty`.
- Produces : panneau à la hauteur de la fenêtre (le fil défile, pas `main`) ; `aria-current` sur la conversation ouverte ; en-tête riche (h2 du pseudo gardé, « Échanger », « Défier ») ; pastilles de contexte (échange, bataille en cours) ; séparateurs de jour et « Nouveau message » **hors** des `li` du `log` (`a11y.spec.ts:457-489`) ; trois états hors amis (demande reçue : Accepter / Refuser ; envoyée : « Voir mes demandes » ; aucun lien : phrase gardée + « Ajouter en ami ») ; « Ton message », « Messages avec X », `?with=` gardés ; `useShop().reload()` à l'ouverture d'un fil (compteur Messages) ; « dernier message de X » : Task 24 (O9).
- **États de maquette** : `messages` (fil), `messages--<pseudo>` (×3 : demande reçue, demande envoyée, non-ami), `messages--liste`, `messages--vide`.
- **Fonctions à garder** : envoi, marquage lu, « Aucune conversation. », lien vers le profil, lecture en échec + « Réessayer ».
- **Tests à mettre à jour** : aucun texte ; positions seulement si un test mesurait la mise en page. Liste complète : A/communaute.md §7.
- [ ] **Step 1-3:** tests, échec (`flock … npx playwright test e2e/dms.spec.ts`), implémentation.
- [ ] **Step 4: Consigner** (« Ajouts du M6c ») : pastilles de contexte, séparateurs de jour, « Échanger » et « Défier » dans le fil, trois états hors amis.
- [ ] **Step 5: Contrôles rapides ; ciblés** `e2e/dms.spec.ts e2e/selectors.spec.ts e2e/a11y.spec.ts e2e/nav-counts.spec.ts` → vert (le flake connu de `dms.spec.ts:364` : relancer une fois).
- [ ] **Step 6: Captures** (amorçage `amorceCommunaute`, Recette point 3, qui couvre chaque état listé ici ; un état de dialogue, d'aide ou d'onglet s'obtient par un clic) des 6 états.
- [ ] **Step 7: Commit** — `feat(social): messages à hauteur de fenêtre avec contexte de l'échange et de la bataille`

---

### Task 15c: Communauté — guilde

Modèle : courant · un relecteur. La revue vérifie U1 et U2 (pages de documentation lues et citées dans le rapport, aucun doublon).

**Files:**
- Modify: `app/(game)/guild/*`, `components/guild/{GuildBoard,GuildHelp,GuildMembers,NoGuild,CatalogPicker}.tsx`, `e2e/guild.spec.ts`, `e2e/guild-journey.spec.ts`, `e2e/a11y.spec.ts`, `docs/suivi.md`
- Hors dépôt : `S/amorcage.ts` (`amorceCommunaute`, étendu : guilde avec chef, entraide, invitation, joueur sans guilde)

**Interfaces:**
- Consumes : `/api/guilds*`, `Tabs`, `Avatar`, `GuildCrest`, `SeasonBadge`, `formatAgo`, `Empty`.
- Produces : onglet « Chat » restylé en accueil (nom gardé, J4) avec résumé d'entraide et invitation, **le fil de discussion de la guilde gardé dans cet onglet** (`Thread` `kind: 'guild'`, `guild-client.tsx:178`) ; héros (blason, rang, points) ; membres en tableau (`role=row`) avec « Nommer chef » et « Exclure » pour le chef (libellés gardés, J4) ; « Quitter » dans l'onglet Membres ; Entraide : demandes et « Donner », ma demande (`PUT`/`DELETE /api/guilds/wishlist`) ; vue sans guilde avec le classement de la semaine (`/api/guilds/leaderboard`), le paragraphe « Tu n'as pas encore de guilde. » gardé, « Créer une guilde » et les invitations reçues (« Rejoindre » / « Refuser », `NoGuild.tsx`) ; onglet Classement gardé (J8) ; « Inviter un ami » en dialogue gardé ; variante sans présence, sans statistiques par membre, sans avatar absent de l'API (Tasks 24, 26 : O9, O8).
- **États de maquette** : `guilde` (accueil), `guilde--entraide`, `guilde--entraide--aide`, `guilde--membres`, `guilde--membres--chef`, `guilde--sans-guilde`, `guilde--sans-guilde--aide`, `guilde--aide`.
- **Fonctions à garder** : fil de l'onglet « Chat », « Créer une guilde », « Rejoindre » / « Refuser » une invitation, « Exclure », **« Nommer chef »** (pas « Transmettre »), « Donner » de l'Entraide, ma demande (poser, retirer), « Quitter », « Inviter un ami », onglet Classement, focus jamais sur `body` (`GuildMembers.tsx:46`, `:88`, `:97`).
- **Tests à mettre à jour (légitimes)** : `guild.spec.ts:51`, `:172-205`, `guild-journey.spec.ts:163-172` (`getByRole('row')`) ; `guild.spec.ts:244-291` (ouvrir l'onglet Membres avant « Quitter »). Textes gardés (J4) : « Chat », « Nommer chef », « Exclure ». Liste complète : A/communaute.md §7.
- [ ] **Step 1-3:** tests, échec (`flock … npx playwright test e2e/guild.spec.ts e2e/guild-journey.spec.ts`), implémentation.
- [ ] **Step 4: Consigner** (« Ajouts du M6c ») : héros de guilde et blason, classement de la semaine sans guilde, résumé d'entraide de l'accueil.
- [ ] **Step 5: Point de contrôle complet** sous le verrou → vert.
- [ ] **Step 6: Captures** (amorçage `amorceCommunaute`, Recette point 3, qui couvre chaque état listé ici ; un état de dialogue, d'aide ou d'onglet s'obtient par un clic) des 8 états.
- [ ] **Step 7: Commit** — `feat(social): guilde avec héros, tableau des membres, entraide et classement de la semaine`

---

### Task 16a: Compte — paramètres (E11, partie édition)

Modèle : fort · un relecteur : ~20 tests déplacés de `/profile` vers `/settings`. La revue vérifie U1 et U2 (pages de documentation lues et citées dans le rapport, aucun doublon).

Découpage (revue du 2026-12-06) : paramètres (16a), profil de soi (16b), profil d'un autre (16c), boutique (16d) ; `profile.spec.ts` fait 1 028 lignes. 16a d'abord : la Task 16b y renvoie l'édition.

**Files:**
- Modify: `app/(game)/settings/{page,settings-client,push-section}.tsx`, `app/(game)/profile/profile-editor.tsx` (déplacé dans `/settings`), `components/settings/*`, `e2e/settings.spec.ts`, `e2e/profile.spec.ts` (tests d'édition), `e2e/a11y.spec.ts`, `docs/suivi.md`
- Hors dépôt : `S/amorcage.ts` (`amorceCompte`, créé)

**Interfaces:**
- Consumes : routes de profil (édition), avatar, préférences, push, abonnement, export, suppression ; `Tabs`, `Modal`, `Avatar`, `signOut`.
- Produces : sommaire `nav` sur les ids de section existants (liste blanche de la règle 8 ; READY `a11y.spec.ts:36` inchangé : `#settings-username`, `input[name="sounds"]`, `section[aria-labelledby="settings-subscription"][data-ready]`, `section[aria-labelledby="settings-notifications"][data-ready]`) ; section profil (avatar par la modale « Choisir un avatar » existante, pseudo, bio, « Profil public ») ; bloc « Compte » : adresse courriel et « Vérifiée » (lecture existante de la session), **sans « Modifier »** tant que la Task 25 (O10, changement d'e-mail) n'est pas faite ; « Changer le mot de passe » ; note « Un seul compte par personne, réservé aux 18 ans et plus. » (texte de la maquette, J4) (règles déjà écrites dans `app/(public)/terms/page.tsx:19` et `rules/page.tsx:14`, avec lien vers elles) ; cases stylées en interrupteurs sans changer de rôle (J8) ; push (sujets existants) ; Pro (existant) ; contact (`mailto:` tant que la Task 25 n'est pas faite) ; export ; « Se déconnecter » (`signOut`) ; suppression (saisie du pseudo existante).
- **États de maquette** : `parametres` (défaut), `parametres--pro`, `parametres--avatar`, `parametres--supprimer`.
- **Fonctions à garder** : « Changer le mot de passe », « Profil public », sons (`input[name="sounds"]`), « Masquer les images sensibles », push et `PUSH_FAMILIES`, abonnement et Portail Stripe, export des données, suppression de compte, choix de l'avatar, « Se déconnecter ».
- **Tests à mettre à jour (légitimes : J16, E11)** : `profile.spec.ts:633-1028`, partie édition (régions Avatar, À propos, Visibilité → `/settings`) ; `settings.spec.ts:21-22` (sommaire, titres ajoutés), `:138-147`, `:193-202` (cliquer « Changer » si le formulaire se replie). Liste complète : A/compte.md §4.
- [ ] **Step 1-3:** tests, échec (`flock … npx playwright test e2e/settings.spec.ts e2e/profile.spec.ts`), implémentation.
- [ ] **Step 4: Consigner E11** (partie édition) dans `docs/suivi.md` ; « Ajouts du M6c » : sommaire, bloc « Compte », note d'un compte par personne.
- [ ] **Step 5: Contrôles rapides ; ciblés** `e2e/settings.spec.ts e2e/profile.spec.ts e2e/selectors.spec.ts e2e/a11y.spec.ts e2e/legal.spec.ts` ; fouille des ids (règle 8) → vert.
- [ ] **Step 6: Captures** (amorçage `amorceCompte`, Recette point 3, qui couvre chaque état listé ici ; un état de dialogue, d'aide ou d'onglet s'obtient par un clic) des 4 états.
- [ ] **Step 7: Commit** — `feat(account): paramètres avec sommaire, édition du profil regroupée, bloc Compte (Écart E11 consigné dans docs/suivi.md)`

---

### Task 16b: Compte — profil de soi (E11, partie vue)

Modèle : fort · un relecteur. La revue vérifie U1 et U2 (pages de documentation lues et citées dans le rapport, aucun doublon).

**Files:**
- Modify: `app/(game)/profile/page.tsx`, `components/profile/CardPicker.tsx` (modale « Ma vitrine »), `e2e/profile.spec.ts`, `e2e/social-journey.spec.ts`, `e2e/a11y.spec.ts:436-455`, `docs/suivi.md`
- Hors dépôt : `S/amorcage.ts` (`amorceCompte`, étendu : vitrine)

**Interfaces:**
- Consumes : routes de profil, vitrine, `leaderboard_me`, succès (les miens), `Aura variant="vedette"`, `Card size="vedette"`, `Modal`, `Avatar`, `useShop()`.
- Produces : `main h1` **« Profil » gardé** (contrat : titre de `navEntry` ; `shell.spec.ts:87-96`, `profile.spec.ts:649-657` inchangés), en `sr-only` puisque la maquette n'en montre pas ; héros : avatar, **pseudo en `h2`**, rang de `leaderboard_me` existant et lien « Voir le classement », PRO ; vitrine sur `Aura variant="vedette"` ; succès récents (les miens, lecture existante) avec « Réclamer » sur un succès atteint non réclamé (route existante, `useShop().reload()`) ; actions « Modifier le profil » (`/settings#<section profil>`) et « Modifier la vitrine » (modale « Ma vitrine » : écritures par emplacement gardées, recherche « Filtrer mes cartes » — **pas** le placeholder de la Collection —, fermeture « Fermer la vitrine ») ; READY `main [data-ready]`.
- **États de maquette** : `profil` (soi), `profil--vitrine`, `profil--collection`.
- **Fonctions à garder** : vitrine (poser, retirer, par emplacement), collection de soi, rang, `main .card-frame > img` (vitrine, avatar).
- **Tests à mettre à jour (légitimes : J16, E11)** : `profile.spec.ts:649-657` (« Modifier le profil », « Modifier la vitrine » ; **h1 « Profil » inchangé**) ; `:63` (`href` vers la section profil de `/settings`) ; `:49`, `:231` (conteneur d'actions du héros) ; `:570-572` (recompter) ; `a11y.spec.ts:436-455`, `social-journey.spec.ts:121-131` (vitrine par la modale). `shell.spec.ts:87-96` rejoué sans changement.
- [ ] **Step 1-3:** tests, échec (`flock … npx playwright test e2e/profile.spec.ts e2e/social-journey.spec.ts e2e/shell.spec.ts`), implémentation.
- [ ] **Step 4: Consigner E11** (partie vue) ; « Ajouts du M6c » : aura de la vitrine, succès récents avec « Réclamer », « Voir le classement », modale « Ma vitrine ».
- [ ] **Step 5: Contrôles rapides ; ciblés** `e2e/profile.spec.ts e2e/social-journey.spec.ts e2e/shell.spec.ts e2e/selectors.spec.ts e2e/a11y.spec.ts` → vert.
- [ ] **Step 6: Captures** (amorçage `amorceCompte`, Recette point 3, qui couvre chaque état listé ici ; un état de dialogue, d'aide ou d'onglet s'obtient par un clic) des 3 états.
- [ ] **Step 7: Commit** — `feat(account): profil en vue avec vitrine en aura, succès récents et modale « Ma vitrine » (Écart E11 consigné dans docs/suivi.md)`

---

### Task 16c: Compte — profil d'un autre

Modèle : courant · un relecteur. La revue vérifie U1 et U2 (pages de documentation lues et citées dans le rapport, aucun doublon).

**Files:**
- Modify: `app/(game)/profile/[username]/{page,profile-view}.tsx`, `components/profile/ReportModal.tsx`, `e2e/profile.spec.ts`, `docs/suivi.md`
- Hors dépôt : `S/amorcage.ts` (`amorceCompte`, étendu : profil privé, signalement, demandes reçue et envoyée, joueur du haut du classement)

**Interfaces:**
- Consumes : `/api/profile/{username}*`, `/api/friends*`, `Card`, `Tabs`, `Avatar`.
- Produces : actions (Message, Proposer un échange, Défier, Signaler) ; « Refuser » / « Annuler la demande » (routes existantes) ; profil privé réduit ; « Joueur introuvable » avec « Chercher un joueur » ; collection de l'autre (grille du contrat, `profile.spec.ts:616` rejoué sans changement) ; modales de signalement ; variante sans présence, sans statistiques, sans succès ni rang des autres (Tasks 24, 25, 26 : O9, O10, O8).
- **États de maquette** : `profil--public`, `profil--prive`, `profil--Inconnu` (introuvable), `profil--<pseudo>` (×4 : demande reçue, demande envoyée, non-ami, haut du classement), `profil--<pseudo>--collection`, `profil--signaler`, `profil--signale`.
- **Fonctions à garder** : « Signaler », **« Modifier le signalement »** (`ReportModal.tsx`), demande d'ami (envoyer, accepter, refuser, annuler), profil privé ouvert aux amis (P21 c), collection d'un autre.
- **Tests à mettre à jour (légitimes)** : `profile.spec.ts:480` (« Chercher un joueur ») ; conteneur d'actions du héros s'il est mesuré. Liste complète : A/compte.md §4.
- [ ] **Step 1-3:** tests, échec, implémentation.
- [ ] **Step 4: Consigner** (« Ajouts du M6c ») : « Défier » sur le profil, « Chercher un joueur ».
- [ ] **Step 5: Contrôles rapides ; ciblés** `e2e/profile.spec.ts e2e/selectors.spec.ts e2e/a11y.spec.ts` → vert.
- [ ] **Step 6: Captures** (amorçage `amorceCompte`, Recette point 3, qui couvre chaque état listé ici ; un état de dialogue, d'aide ou d'onglet s'obtient par un clic) des 10 états.
- [ ] **Step 7: Commit** — `feat(account): profils des autres au dessin « jeu » (actions, profil privé, introuvable, signalement)`

---

### Task 16d: Compte — boutique (E18)

Modèle : courant · un relecteur. La revue vérifie U1 et U2 (pages de documentation lues et citées dans le rapport, aucun doublon).

**Files:**
- Modify: `components/shop/{ShopDialog,ShopOffers}.tsx`, `e2e/shop.spec.ts`, `e2e/shop-journey.spec.ts`, `docs/suivi.md`
- Hors dépôt : `S/amorcage.ts` (`amorceBase`)

**Interfaces:**
- Consumes : `useShop()` (`rules`, `me`, `purchase`), `Modal`, `Amount`, `button.proCta`.
- Produces : `ShopDialog`/`ShopOffers` au dessin `paquets--boutique` ; textes, prix, avantages lus de `rules` et `ShopOffers.test.tsx` inchangés (`:46-48` : aucune « cote », « réserve », « chance ») ; fermeture « Fermer la boutique » ; **variante E18** (J9, Q26) : ni tuile « Recharge de paquets », ni avantage « De meilleures chances de rareté ».
- **États de maquette** : `paquets--boutique`.
- **Fonctions à garder** : achat de wikibidous, abonnement Pro, Portail Stripe, retour de Checkout et ses toasts, maintenance, `UNSURE`.
- [ ] **Step 1-3:** tests (dont : aucune tuile de recharge, aucun texte de « chances »), échec (`flock … npx playwright test e2e/shop.spec.ts e2e/shop-journey.spec.ts`), implémentation.
- [ ] **Step 4: Consigner E18** (boutique) dans `docs/suivi.md`.
- [ ] **Step 5: Point de contrôle complet** sous le verrou → vert.
- [ ] **Step 6: Captures** (amorçage `amorceBase`, Recette point 3, qui couvre chaque état listé ici ; un état de dialogue, d'aide ou d'onglet s'obtient par un clic) de l'état (bureau, téléphone).
- [ ] **Step 7: Commit** — `feat(shop): boutique au dessin « jeu », sans recharge ni « meilleures chances » (Écart E18 consigné dans docs/suivi.md)`

---

### Task 17: Pages publiques — gabarit, accueil, authentification, mentions, crédits, porte

Modèle : courant · un relecteur. La revue vérifie U1 et U2 (pages de documentation lues et citées dans le rapport, aucun doublon).

**Files:**
- Create: `app/(public)/(site)/layout.tsx` (sous-groupe ; `/gate` reste dehors)
- Modify: `app/(public)/**`, `app/not-found.tsx` (restyle seulement), `components/auth/*`, `components/legal/*`, `e2e/selectors.spec.ts` (`.wm-belt-card`), `e2e/shell.spec.ts:99-111`, `e2e/auth.spec.ts`, `e2e/auth-navigation.spec.ts`, `e2e/gate.spec.ts`, `e2e/legal.spec.ts`, `e2e/credits.spec.ts`, `e2e/a11y.spec.ts:67`
- Hors dépôt : `S/amorcage.ts` (`amorcePublic`, créé)

**Interfaces:**
- Consumes : `sharedCardsPage` (`lib/catalog-cache.ts`), une lecture serveur en cache d'une liste blanche de clés de `wm.config` (même modèle, `'use cache: remote'`, `cacheTag('config')` ; aucune SQL neuve), `Card`, `CardBack`, `Aura`, `brand`.
- Produces :
  - gabarit : en-tête et pied **hors** de `main` ; logo `as="span"` **sans h1** (un seul h1 par page), `href=/pulls` gardé (`auth-navigation.spec.ts:15-22`) ; `nav[aria-label="Compte"]` ; pied public avec Crédits, sans point final, sans `nav`, sans liens CC ni la phrase exacte de `credits.spec.ts:10-16` ; `© {année} {brand.name}` ;
  - accueil : un seul h1 ; tapis de cartes `.wm-belt-card` (cartes de `sharedCardsPage`, sans `nsfw_image` ni `hide_image`) avec bouton de pause (masqué en mouvement réduit) ; échelle des raretés (`MIN_VIEWS`) ; sections dont Bataille ; démonstrations inertes aux pseudos inventés neutres ; « J'ai déjà un compte » (appel final, pas un 2ᵉ « Se connecter ») ; barre collante « Créer un compte » au téléphone ; `Suspense` ; aucune lecture authentifiée (pas de `usePrefs`) ; `data-ready` ;
  - authentification : chaînes et ids exacts ; bouton « Afficher le mot de passe » (`aria-pressed`) ; indicateur d'étapes ; aide du pseudo par `useId` (sans rôle) ; OTP `pattern="\d{6,12}"` ; vue « Lien envoyé » (phrase gardée dans le statut) ; alerte de réinitialisation réduite au seul « Lien invalide ou expiré » ; focus après l'étape OTP ; « Changer d'adresse » = retour à l'étape 1 (front seul ; la libération du pseudo côté serveur est la Task 27, O11) ; vue « Vérifie ta boîte » (`inscription--verifier`) avec **« Renvoyer le courriel »** (ajout visuel : `/verify-email` n'a aujourd'hui que « Renvoyer le code » d'`OtpForm.tsx:61` ; le nouveau bouton appelle la même action `resend`, captcha compris ; « Renvoyer le code » reste) ;
  - mentions : les trois routes et leur structure gardées, restyle seulement ; `/credits` et `/gate` restylés ; page 404 (`app/not-found.tsx`) restylée, `<title>Page introuvable</title>` sans la marque et titre « Page introuvable » gardés (`contract/spec/gate.ts:64`, `admin.spec.ts:24`).
- **Fonctions à garder** : porte de démo `/gate` (hors du sous-groupe), page 404, « Renvoyer le code », réinitialisation du mot de passe, Turnstile, pied public avec Crédits, `/credits` et ses crédits d'image, `/rules`, `/terms`, `/privacy`.
- **États de maquette** : `accueil` ; `connexion` (défaut), `connexion--erreur` ; `inscription` (défaut), `inscription--code`, `inscription--verifier`, `inscription--verifier-sans-adresse` ; `mot-de-passe` (défaut), `mot-de-passe--envoye`, `mot-de-passe--nouveau`, `mot-de-passe--expire` ; `mentions`.
- **Tests à mettre à jour (légitimes)** : `shell.spec.ts:102`, `:108`, `auth-navigation.spec.ts:29` (`page.getByRole('banner').getByRole('link', { name: 'Créer un compte' })`) ; `auth.spec.ts:140` (« tu », C3) ; `selectors.spec.ts` : `.wm-belt-card` présent sur `/`. Gardés : `auth.spec.ts:53`, `:123`, `:149-150`, `:162-170`, `:185-192`, `auth-navigation.spec.ts:67`, `:73-77`, `e2e/fixtures.ts:94-96` (l'œil s'appelle « Afficher le mot de passe »), `legal.spec.ts` en entier, `gate.spec.ts` (porte hors du sous-groupe). Liste complète : A/public.md §6.
- [ ] **Step 1-3:** tests, échec (`flock … npx playwright test e2e/shell.spec.ts e2e/auth.spec.ts e2e/auth-navigation.spec.ts e2e/gate.spec.ts e2e/legal.spec.ts e2e/credits.spec.ts`), implémentation.
- [ ] **Step 4: Point de contrôle complet** (fin des écrans) : contrôles complets sous le verrou ; fouilles → vides, sauf les ids de la liste blanche (règle 8) ; « Ajouts du M6c » : œil, étapes, aide du pseudo, pause du tapis, barre collante, section Bataille, démonstrations, vue « Lien envoyé », « Renvoyer le courriel », règles chiffrées de l'accueil.
- [ ] **Step 5: Captures** (amorçage `amorcePublic`, Recette point 3, qui couvre chaque état listé ici ; un état de dialogue, d'aide ou d'onglet s'obtient par un clic) des 12 états, plus `/gate`, `/credits`, `/terms`, `/privacy`, une route inexistante (404) (contrôle).
- [ ] **Step 6: Commit** — `feat(public): gabarit public, accueil avec tapis de cartes et pause, authentification avec œil et étapes, mentions et crédits restylés`

---

## Ajouts backend

Les ajouts des maquettes qui demandent des données neuves sont **acceptés (V7) et à faire**, après la Task 17, **dans l'ordre fixé des Tasks 18 à 27** (O3, O4, O2, O5, O6, O7, O9, O10, O8, O11 ; l'ancienne O1 est devenue la Task 5b, obligatoire). Aucune n'est requise par les Tasks 1 à 17, dont les écrans rendent la variante sans donnée ; chacune branche ensuite l'interface. Chaque tâche : sa migration (numéro : règle R-num), son fichier de test SQL (une transaction, aides de `34_guilds.test.sql:6-14`, rejeux M5b-18 dans **chaque** test qui `\ir` une migration dont elle redéfinit une fonction), ses clés ajoutées au contrat (`z.strictObject` étendus, « clés en plus permises »), le branchement de l'interface, ses tests E2E, un point de contrôle complet, **une ligne par ajout dans `docs/suivi.md`, section « Ajouts du M6c (développement en plus, validé le 2026-12-06) »**, et un commit. **Modèle : fort** pour toutes (SQL et contrat), deux relecteurs (dont un adverse) pour O2, O8, O10 (changement d'e-mail) et O11 ; la revue de chacune vérifie U1 et U2 (documentation lue et citée, aucune fonction SQL, route, schéma zod ni composant en double). Seules restent ouvertes les règles qu'aucune maquette ne fixe : Q8 (fuseau, réserve pleine), Q20 (réglage de vie privée de la présence), Q22 (course sur le pseudo) ; chaque tâche les construit avec le défaut de la question, qu'une réponse contraire rouvre ; Q26 (recharge, « meilleures chances ») reste hors de ces tâches, non construite par défaut (J9).

**Règle R-num (numéros de migration, C14).** Les numéros réservés (2420 à 2510) suivent l'ordre fixé ; ils ne valent que dans cet ordre. Toute tâche backend qui redéfinit une fonction : (1) relève, au début de la tâche, la **dernière** définition de chaque fonction qu'elle touche par `grep -n "function wm.<nom>(" supabase/migrations/*.sql | tail -1` et repart de **ce corps entier** ; (2) prend **le prochain numéro libre au moment où elle est faite** (strictement supérieur au plus grand numéro sous 9000 présent dans `supabase/migrations/`, relevé par `ls supabase/migrations | grep -v '^9' | tail -1`, par pas de 10 ; les `9xxx` sont les jobs pg_cron et restent les derniers), jamais un numéro réservé plus petit si l'ordre a changé ou si une migration a été intercalée ; (3) rejoue dans ses tests toutes les migrations qui ont redéfini la fonction avant elle, dans l'ordre. Ainsi l'ordre lexical (base neuve, CI) et l'ordre chronologique (production, `deploy-m6c.sql`) donnent les mêmes corps ; la Task 28 le vérifie (`md5` des fonctions `wm`).

| Tâche | Ajout | Migration (réservée) | Test SQL | Fonctions redéfinies (corps de départ) | Conflits |
|---|---|---|---|---|---|
| 18 | O3 | `2420_wm_pack_extras.sql` | `43_pack_extras.test.sql` | `open_pack` (dernière déf.), `shop_state` (`2400`) | `open_pack` avec 20 (O2, après) |
| 19 | O4 | `2430_wm_battle_extras.sql` | `44_battle_extras.test.sql` | `battle_json`, lecture de détail, fonction de réponse et fonction de fin de partie (dernières déf., `1920`, `1930`, `1940`) | fin de partie avec 20 (O2, après) |
| 20 | O2 | `2440_wm_daily_quests.sql` | `45_quests.test.sql` | `open_pack` (`2420`), fin de partie (`2430` si redéfinie), `grace_status` (`2300`, clé `reason`), `check_invariants` si un motif s'ajoute | 18, 19 (avant) |
| 21 | O5 | `2450_wm_trade_extras.sql` | `46_trade_extras.test.sql` | `trade_json` (`1700` ou dernière déf.) | aucun relevé |
| 22 | O6 | `2460_wm_market_extras.sql` | `47_market_extras.test.sql` | lecture des enchères, `cards_page` (dernières déf.) | aucun relevé |
| 23 | O7 | `2470_wm_progress_extras.sql` | `48_progress_extras.test.sql` | `leaderboard_values`, `leaderboard_top`, `leaderboard_me`, `guild_leaderboard` (`2060`), `guild_get`, `guild_members` (`2010`), `achievements_check` (`2050`, notification « succès atteint ») (dernières déf.) | `leaderboard_top`, `guild_get`, `guild_members` avec 24 (O9, après) |
| 24 | O9 | `2480_wm_social_extras.sql` | `49_social_extras.test.sql` | `profile_json` (`1810`), `friendship_json`, `guild_members`, `guild_get` (`2470` si O7 les a redéfinies), `leaderboard_top` (`2470`), liste des conversations | 23 (avant) ; 25, 26 (après) |
| 25 | O10 | `2490_wm_profile_extras.sql` | `50_profile_extras.test.sql` | `profile_get` (`1810`), `profile_json` (`2480`), fonction(s) de notification, `get_prefs` (`1100`, clé `reduce_motion`) ; `set_prefs` (`1100`) gardée telle quelle : sa signature ne peut pas changer (Global Constraints), la clé neuve passe par une fonction neuve `wm.set_pref(p_uid uuid, p_key text, p_value boolean)` (liste blanche des clés), jamais par un paramètre ajouté | 24 (avant) ; 26 (après) |
| 26 | O8 | `2500_wm_presence.sql` | `51_presence.test.sql` | `profile_json` (`2490`), `friendship_json` (`2480`), `guild_members` (`2480`), `get_prefs` et `set_pref` (`2490` : préférence « Masquer ma présence », colonne de `wm.user_prefs`, même voie que « Réduire les animations ») | 24, 25 (avant) |
| 27 | O11 | `2510_wm_signup_extras.sql` | `52_signup_extras.test.sql` | aucune (fonctions neuves) | aucun |

### Task 18: O3 — Révélation et vente enrichies

**Effet sur les règles du jeu : aucun.**
- Migration (R-num, réservée `2420_wm_pack_extras.sql`) : vues (`pageviews`) dans la réponse de l'ouverture (`open_pack`, corps entier + clé) ; `owned_copies` par carte tirée (« ×N ») ; `wm.pack_log` (derniers paquets ouverts, lecture `wm.last_pack(p_uid)`) pour « Ton dernier paquet » ; durée de l'anti-snipe ajoutée à `rules` de `wm.shop_state` (corps de `2400` + clé).
- Interface : ligne des vues sous la carte révélée, « ×N » au récapitulatif, panneau « Ton dernier paquet » dans la colonne de `/pulls`, minutes d'anti-snipe dans `SellBox` et la note de l'enchère.
- Tests : `43_pack_extras.test.sql` (rejeu de `2400` et `2410` dans `40_stripe`, `41_nav`), contrat (`contract/spec/packs.ts`, `stripe.ts`), E2E `pulls.spec.ts`, `collection.spec.ts` (boîte de vente).
- Commit — `feat(packs): vues et exemplaires possédés à la révélation, dernier paquet, durée de l'anti-snipe lisible`

### Task 19: O4 — Bataille enrichie (B1 à B5, B7)

**Effet sur les règles du jeu : aucun** (B4 garde la phrase source des questions déjà générées ; aucune règle de dégâts ne change).
- Migration (R-num, réservée `2430_wm_battle_extras.sql`) : B1 `avatar_url` des joueurs dans `battle_json` ; B2 résumé des parties closes et `end_reason` ; B3 `rules` dans la lecture de détail (formule des dégâts affichée au bilan) ; B4 colonne `evidence` dans `battle_secrets`, rendue après la réponse ; B5 `my_answers` ; vues des cartes dans le choix d'attaque (B7). Redéfinitions au corps entier ; rejeux dans `31_battles.test.sql` et suivants.
- Interface : avatars, source de la bonne réponse, coût d'une erreur et formule au bilan, mes réponses dans le déroulé, vues dans le choix d'attaque.
- Tests : `44_battle_extras.test.sql` (dont : `evidence` jamais lisible avant la réponse), contrat `contract/spec/battles.ts`, E2E `battle.spec.ts`.
- Commit — `feat(battle): avatars, issue des parties closes, règles, source des réponses et vues lisibles`

### Task 20: O2 — Objectifs du jour (E8)

**Effet sur les règles du jeu : OUI — change l'économie** (wikibidous et un paquet gagnés en plus chaque jour). Construite avec **les valeurs de la maquette validée** (`paquets-bureau.png`, `paquets--vide-bureau.png`) et les défauts de Q8, qu'une réponse contraire rouvre :
- objectifs : « Ouvre 3 paquets » **+20 W** ; « Trouve une SR » (une carte SR ou mieux tirée d'un paquet) **+50 W** ; « Gagne une bataille » **+30 W** ; chacun avec sa jauge et « Réclamer » quand il est atteint ;
- bonus : « Termine les 3 objectifs : +1 paquet », jauge « {n} / 3 » des objectifs **atteints**, réclamés ou non (`paquets-bureau.png` : 1 / 3 avec « Réclamer 30 » encore affiché ; `paquets--vide` : 2 / 3) ; le « +1 paquet » se crédite quand les trois sont atteints ;
- remise à zéro : compte à rebours affiché (« 14 h 12 ») ; **défaut Q8** : à minuit dans le fuseau du joueur, **la même borne de jour que le « Paquet PRO du jour »** (`wm.safe_tz(p_tz)`, repli Europe/Paris, `1200_wm_packs.sql:153-162`) ;
- « +1 paquet » : **défaut Q8** : dotation par joueur, une ligne `wm.grace_grants` (`user_id`, `size` = `rules.pack_size`, `reason` = `'quest:' || <jour>`, index unique partiel `(user_id, reason) where reason like 'quest:%'`), récupérée par `wm.claim_grace` (`1200_wm_packs.sql:307-330`) dans « Paquets offerts » (`wm.special_packs`, `1200:36-44`, est une offre globale sans `user_id` : il ne convient pas) ; `BonusPacks.tsx:118` affiche, pour une dotation `quest:%`, « Paquet bonus des objectifs du jour : {n} cartes » au lieu de « Paquet offert par l'équipe » (`reason` ajouté à la lecture de grâce `wm.grace_status`, `2300_wm_stripe_core.sql:181-186`, clé en plus) ; jamais ajoutée à `packs_remaining` : la réserve (`pack_cap`) n'est jamais dépassée et `check_invariants` ne change pas pour elle ;
- valeurs en clé `wm.config.daily_quests` (jamais en dur), lues par l'interface.
- Migration (R-num, réservée `2440_wm_daily_quests.sql`) : `wm.quest_progress (user_id, day, quest_id, progress, claimed_at)` ; index unique partiel `wm.grace_grants (user_id, reason) where reason like 'quest:%'` (dotation du bonus) ; `wm.grace_status` redéfinie (corps de `2300`, plus la clé `reason` de la dotation la plus ancienne) ; crochets de progression dans `open_pack` (corps de `2420`) et dans la fin de partie (corps de `2430`) ; `wm.quest_state(p_uid, p_tz)` (lecture) ; `wm.quest_claim(p_uid, p_quest, p_tz, p_idem)` (écriture joueur au chemin complet, récompense par `wm.wallet_apply` motif `quest`, réf. `quest:<jour>:<id>`, unique) ; `wm.check_invariants` redéfinie si le motif `quest` doit y entrer.
- Routes `GET /api/quests`, `POST /api/quests/claim` ; panneau « Objectifs du jour » dans la colonne de `/pulls` (au-dessus de « Paquet PRO du jour »), lecture avec `data-ready`, échec + « Réessayer », état terminé ; jamais de « Série de 5 jours » (V4).
- Tests : `45_quests.test.sql` (progression par ouverture, par SR tirée, par victoire ; remise à zéro à la borne du jour ; réclamation unique ; rejeu sans effet ; bonus en dotation `quest:<jour>` unique (`wm.grace_grants`), réserve pleine intacte ; `check_invariants() = '[]'` ; concurrence de deux réclamations) ; contrat (`contract/spec/quests.ts`, créé) ; **E2E des états** « en cours » (jauge 1/3), « à réclamer » (« Réclamer » 20, puis solde +20), « bonus » (2/3 puis 3/3 atteints → dotation `quest:<jour>` unique dans « Paquets offerts », récupérée sans toucher `packs_remaining` ni `pack_cap`), échec de lecture ; **consigner E8** dans `docs/suivi.md`.
- Commit — `feat(quests): objectifs du jour aux valeurs de la maquette, récompenses et paquet bonus (Écart E8 consigné dans docs/suivi.md)`

### Task 21: O5 — Échanges enrichis

**Effet sur les règles du jeu : aucun.**
- Migration (R-num, réservée `2450_wm_trade_extras.sql`) : `trade_json` ajoute pour chaque carte `category`, `atk`, `def`, `hide_image`, `nsfw_image`, et `avatar_url` des deux joueurs ; `my_count` (« Tu en as N », « dont 1 en vente », « Ta seule copie ») sur mes cartes.
- Interface : vraies cartes au face-à-face et en mini-cartes de la liste, avatars, « Tu en as N ».
- Tests : `46_trade_extras.test.sql`, contrat `contract/spec/trades.ts`, E2E `trades.spec.ts`.
- Commit — `feat(trades): cartes complètes, avatars et exemplaires possédés dans les échanges`

### Task 22: O6 — Marché et catalogue enrichis

**Effet sur les règles du jeu : aucun.**
- Migration (R-num, réservée `2460_wm_market_extras.sql`) : avatars des vendeurs et enchérisseurs ; `rarityCounts` en mode liste de souhaits ; total réservé dans « Mes enchères » si absent ; fenêtre des ventes (`sales_summary_window`) et nombre de ventes par rareté pour la fiche ; clés de config lues par l'interface (pas de valeur en dur).
- Interface : avatars des tuiles et de l'historique, en-tête « Pas encore à moi » compté, « disponibles · réservés », nombre de ventes de « Marché · rareté ».
- Tests : `47_market_extras.test.sql`, contrat `contract/spec/market.ts`, `catalog.ts`, E2E `marketplace.spec.ts`, `global-collection.spec.ts` (grille du contrat rejouée).
- Commit — `feat(market): avatars, comptes de la liste de souhaits, montant réservé et ventes par rareté`

### Task 23: O7 — Progression enrichie

**Effet sur les règles du jeu : aucun** ; revient sur G16 (« aucune barre de progression ») par V7 : décision consignée dans `docs/decisions-graphify.md`. (La vérification des succès depuis la coquille est faite à la Task 6, les anneaux de la Collection à la Task 5b : ils ne sont plus ici.)
- Migration (R-num, réservée `2470_wm_progress_extras.sql`) : `wm.achievements_progress(p_uid)` (progression vers chaque seuil, lecture `stable`, mêmes règles que `collection_progress`) ; notification « succès atteint » (type ajouté à la cloche, pas au push sauf décision) ; « ta part » hebdomadaire dans la guilde ; ta guilde hors du top 100 ; défaites dans « Ta position ».
- Interface : barres de progression des succès, « ta part », ligne de ta guilde hors du top.
- Tests : `48_progress_extras.test.sql`, contrat `contract/spec/achievements.ts`, `leaderboard.ts`, `notifications.ts`, E2E `achievements.spec.ts`, `leaderboard.spec.ts`.
- Commit — `feat(progress): progression des succès, notification de succès atteint, part de ta guilde`

### Task 24: O9 — Guilde et profils des autres

**Effet sur les règles du jeu : aucun** ; expose le statut PRO et la guilde d'un joueur à ses pairs.
- Migration (R-num, réservée `2480_wm_social_extras.sql`) : PRO et guilde des autres dans `profile_json`, `friendship_json`, membres de guilde, `leaderboard_top` (corps de `2470`) ; table de statistiques par membre (victoires, W gagnés aux enchères, points de la semaine) alimentée par les fonctions existantes ; karma par membre ; `member_count` ; avatars des membres ; `last_sender_id` des conversations ; rang de la guilde.
- Interface : pastille PRO et guilde à côté des pseudos, tableau des membres complet, « dernier message de X ».
- Tests : `49_social_extras.test.sql`, contrat (`guilds.ts`, `friends.ts`, `profile.ts`, `leaderboard.ts`, `chat.ts`), E2E `guild.spec.ts`, `friends.spec.ts`, `dms.spec.ts`.
- Commit — `feat(social): statut et guilde des autres joueurs, statistiques des membres de guilde`

### Task 25: O10 — Profil, paramètres et notifications enrichis

**Effet sur les règles du jeu : aucun** ; le changement d'adresse touche l'authentification (deux relecteurs, dont un adverse).
- Migration (R-num, réservée `2490_wm_profile_extras.sql`) : rang des autres ; compteurs de statistiques (batailles gagnées / jouées, ventes, échanges, enchères remportées, paquets ouverts) ; succès récents des autres ; sujets push ajoutés (batailles, succès, guilde ; `wm.config.push_types` et `PUSH_FAMILIES` étendus ensemble, `lib/notifications.test.ts:192-195` recalé) ; « Pro depuis » ; formulaire de contact (table `wm.contact_messages`, file staff, limite de débit) ; **`notification_data`** pour les liens riches et les **vignettes de carte** des notifications d'enchère et de souhait (id, titre et rareté de la carte ; Task 6 les affiche dès que la clé existe) ; `showcase_set_all` (vitrine en une écriture) ; préférence « Réduire les animations » (clé de `/api/settings/preferences` ; colonne de `wm.user_prefs` lue par `get_prefs` redéfinie et écrite par la fonction neuve `wm.set_pref` : la signature de `set_prefs` ne change pas ; appliquée par une classe sur `html` en plus de la préférence système).
- **Changement d'adresse courriel** (bloc « Compte » de `/settings`, « Modifier ») : route `POST /api/account/email` qui demande le changement à GoTrue (confirmation par lien envoyé à la nouvelle adresse, réglage d'origine de GoTrue gardé), l'adresse affichée ne change qu'après confirmation (synchronisation existante du profil sur `auth.users`) ; limite de débit ; tests avec Mailpit (lien reçu, adresse changée après le clic, ancienne adresse refusée à la connexion) ; aucune adresse ne part vers un service externe autre que GoTrue.
- Tests : `50_profile_extras.test.sql`, contrat (`profile.ts`, `account.ts`, `push.ts`, `notifications.ts`), E2E `profile.spec.ts`, `settings.spec.ts`, `notifications.spec.ts`.
- Commit — `feat(account): statistiques et rang des joueurs, sujets push en plus, contact, vignettes des notifications, changement d'adresse, réduction des animations`

### Task 26: O8 — Présence en ligne

**Effet sur les règles du jeu : aucun** ; **vie privée** (expose l'activité aux amis et à la guilde) et **charge d'écriture** (une mise à jour par joueur actif). Deux relecteurs, dont un adverse. **Défaut Q20** : visible des amis et de la guilde seulement, jamais des inconnus, jamais sur un profil privé, et un réglage « Masquer ma présence » dans `/settings` (désactivé par défaut) ; une réponse contraire rouvre la tâche.
- Migration (R-num, réservée `2500_wm_presence.sql`) : écriture bornée de `profiles.last_seen_at` (au plus une fois par 5 min, sans `idem_claim` : écriture idempotente par nature, `WHERE` gardé) ; exposition aux amis seulement (`profile_json` de `2490`, `friendship_json` et membres de guilde de `2480`), jamais aux inconnus ; respect du profil privé et du réglage (« Masquer ma présence » : colonne de `wm.user_prefs`, `get_prefs` et `set_pref` redéfinies, corps de `2490`) ; écart M4b-5 (« `lastSeenAt` jamais rendu ») revu et consigné.
- Interface : « En ligne » / « Vu il y a … » (amis, fil, profil), « N en ligne » de la guilde, tri En ligne / Hors ligne, réglage.
- Tests : `51_presence.test.sql` (borne de fréquence, visibilité, réglage), contrat, E2E `friends.spec.ts`, `profile.spec.ts`, `settings.spec.ts`.
- Commit — `feat(social): présence en ligne visible des amis et de la guilde, masquable`

### Task 27: O11 — Inscription : « Changer d'adresse » côté serveur, réserve par défaut lisible

**Effet sur les règles du jeu : aucun**, sauf le risque d'une course sur l'unicité du pseudo (un compte non confirmé libéré pendant qu'un autre le réserve). Deux relecteurs, dont un adverse. **Défaut Q22** : libération sous verrou du pseudo, le second inscrit gagne seulement après la libération complète.
- Migration (R-num, réservée `2510_wm_signup_extras.sql`) : clé `wm.config.pack_cap_default` (vaut 10, ne change rien) lue par l'accueil ; libération d'un compte **non confirmé** par son propriétaire (suppression GoTrue douce, pseudo rendu) sous verrou du pseudo.
- Tests : `52_signup_extras.test.sql` (course de deux inscriptions sur le même pseudo), contrat `contract/spec/auth.ts`, E2E `auth.spec.ts`.
- Commit — `feat(auth): changer d'adresse pendant l'inscription sans perdre son pseudo`

---

### Task 28 (contrôleur): Livraison — `deploy-m6c.sql`

Modèle : fort · un relecteur. La revue vérifie U1 et U2 (pages de documentation lues et citées dans le rapport, aucun doublon). Convention du M6b (G26, Task 15 de `docs/superpowers/plans/2026-11-02-m6b-pro-stripe.md`) : une tâche du contrôleur génère le script de déploiement et le répète sur base fraîche.

**Files:**
- Create (non versionnés : avant de les créer, `git check-ignore -q .superpowers/sdd/x || echo '.superpowers/' >> .git/info/exclude`, jamais dans `.gitignore`) : `.superpowers/sdd/2026-12-06-m6c-interface-jeu/make-deploy-m6c.sh`, `.superpowers/sdd/2026-12-06-m6c-interface-jeu/deploy-m6c.sql`
- Modify: `docs/verifications.md` (M6c — livraison)

- [ ] **Step 1: Relevé de la démo en lecture seule** (comme le Step 2 du M6b) : dernière ligne de `supabase_migrations.schema_migrations` = celle de `deploy-m6b.sql` (`20261102010003`, `docs/superpowers/HANDOFF.md:322`) ; `md5` de `wm.shop_state` = celui de `2300` sur une base du banc montée depuis `develop` ; un écart se consigne avant d'aller plus loin.
- [ ] **Step 2: `deploy-m6c.sql`** par `make-deploy-m6c.sh`, écrit d'après la description de `deploy-m6b.sql` dans `docs/superpowers/HANDOFF.md:322` (« Exploitation de Stripe ») ; `make-deploy-m6b.sh` n'est pas sur le disque et `docs/verifications.md` n'a pas de section « M6b — livraison » : liste explicite `2400`, `2410` puis les migrations des Tasks 18 à 27 **dans l'ordre où elles ont été faites** (= ordre lexical si la règle R-num a été tenue : le script refuse sinon), refus si une migration diffère de `HEAD`, en-tête « généré depuis <tête> ; tout ou rien, relançable tel quel », `begin`, `set local lock_timeout = '5s'`, `cat` de chaque fichier entre `-- ===== nom.sql =====`, une ligne d'historique par migration, versions `20261206010001`, `…002`… dans l'ordre (`created_by = 'sql-editor'`, `on conflict (version) do nothing`), `notify pgrst, 'reload schema'`, `commit`.
  - `grep` : aucune migration postérieure ne ramène un corps plus ancien des fonctions redéfinies (`shop_state`, `nav_state`, `open_pack`, `profile_json`…) ; liste, pour la passation, des fichiers qui ramènent une ancienne version s'ils sont rejoués seuls (`2300` ramène `shop_state` sans `nav` ; `2400` ramène `nav_state` sans `counts.collection` ; chaque redéfinition des Tasks 18 à 27 et la précédente).
  - **Répétition** : base de `origin/develop` sans le catalogue d'essai (2 000 cartes synthétiques que charge `db-test.sh --setup-only`), deux passes de `psql -X -v ON_ERROR_STOP=1 -f deploy-m6c.sql` → `COMMIT` ; historique inscrit ; `helpers.sql` puis les tests SQL de la branche (`40_stripe`, `41_nav`, `42_collection`, `43` à `52`), chacun entre `begin` et `rollback` → verts ; `md5` de `pg_get_functiondef` de chaque fonction `wm` = celui d'une base neuve montée par `supabase/migrations/*.sql` dans l'ordre lexical ; `check_invariants()` = `[]` ; `md5` du fichier livré consigné.
- [ ] **Step 3 (humain).** `deploy-m6c.sql` lancé dans le SQL Editor du projet de la démo (« Run without RLS »), sans sélection ; en cas d'erreur rien n'est appliqué, relire l'historique avant de relancer le fichier entier ; **avant** la fusion de la branche (ses routes lisent `nav` et `counts.collection`). Seuls des « fait » reviennent dans la conversation.
- [ ] **Step 4: Consigner** la répétition et la livraison dans `docs/verifications.md` ; commit par chemin explicite (`git add docs/verifications.md`) — `docs: répétition et livraison de deploy-m6c.sql`

---

### Task 29: Harmonisation, `docs/DESIGN.md`, passation, contrôle complet

Modèle : fort · deux relecteurs (dont un adverse) : inventaire des fonctions et du contrat. La revue vérifie U1 et U2 (pages de documentation lues et citées dans le rapport, aucun doublon).

**Files:**
- Modify: `docs/DESIGN.md`, `docs/suivi.md`, `docs/decisions-graphify.md`, `docs/superpowers/HANDOFF.md`, tout fichier d'interface qui demande une retouche d'harmonisation (sans changement de comportement)

- [ ] **Step 1: Harmonisation** (modèle : `M/rapports/harmonisation.md`, `revue-finition.md`, `revue-gout.md`) : mêmes en-têtes de panneau, mêmes rayons, mêmes espacements, mêmes boutons d'aide et de retour, mêmes vides, mêmes compteurs sur tous les écrans ; aucune classe retirée.
- [ ] **Step 2: Inventaire « aucune fonction ne disparaît »** : pour **chaque** point de la liste des Global Constraints et de chaque rubrique « Fonctions à garder » des Tasks 6 à 17, un test E2E existant ou une capture qui le montre vivant : paquets offerts et grâce, « Paquet PRO du jour », « Comment ça marche ? », bannière Pro à stock vide ; étiquettes (« Filtrer par étiquette », « Appliquer une étiquette », « Retirer l'étiquette »), « Tout sélectionner », recyclage en masse ; côté vendeur « Retirer », « Baisser le prix » / « Nouveau prix » / « Valider », « Finaliser la vente », bascule « Liste de souhaits » de l'enchère ; fil de guilde (« Chat »), « Créer une guilde », « Rejoindre » / « Refuser », « Exclure », « Nommer chef », « Donner », ma demande ; « Tout marquer comme lu » ; « Changer le mot de passe », « Profil public » ; « Modifier le signalement » ; page 404 ; sons, « Masquer les images sensibles », push ; `StaffLink`, admin, `/gate` ; `/credits`, crédits d'image, « Signaler l'image », pied ; boutique, abonnement, Portail, retour de Checkout, export, avatar, suppression, « Se déconnecter » ; tout manque est corrigé ici.
- [ ] **Step 3: `docs/DESIGN.md` réécrit** : sections Navigation (familles, pied, barre basse à 5, menu d'avatar, compteurs), Révélation (dos, retournement, aura par palier, mouvement réduit), Composants (primitives et boutons de la Task 2-3), Do's/Don'ts (retirer « jamais une gloire de rayons » et « Mobile : quatre entrées et Plus », garder « pas de halo sur le chrome »), provenance des textures (bruit procédural cuit hors dépôt, aucune image source) ; les parties qui décrivent le contrat restent.
- [ ] **Step 4: `docs/suivi.md`** : E1 à E18 présents, chacun avec ses tests en fichier:ligne (E17 remplace la ligne de S:112 ; E18 tant que Q26 n'a pas de réponse contraire) ; section « Ajouts du M6c » relue **ligne par ligne contre le tableau « Ajouts des maquettes »** : chaque ajout construit y a sa ligne (tâche, fichier), tout manque est ajouté ou expliqué ; **`docs/rea-recap.md` intact** (`git diff --stat docs/rea-recap.md` vide).
- [ ] **Step 5: `docs/decisions-graphify.md`** : une entrée « M6c — interface « jeu » » (V1 à V7, J1 à J17, E1 à E18, G16 revu par V7, règle R-num) ; `docs/superpowers/HANDOFF.md` : état, prochaines étapes, questions ouvertes restantes, **`deploy-m6c.sql`** (Task 28) ajouté à la règle de relance, et la liste des rejeux qui ramènent une ancienne version, à côté de celle de H:270-279 : **`2300` rejouée seule ramène `shop_state` sans `nav`** (relancer `2400` puis `2410` après) ; `2400` rejouée seule ramène `nav_state` sans `counts.collection` (relancer `2410`) ; chaque migration des Tasks 18 à 27 rejouée seule, selon le tableau de la section « Ajouts backend ».
- [ ] **Step 6: Contrôles complets** sous le verrou → vert ; fouilles → vides (sauf les ids de la liste blanche, règle 8) ; `e2e/selectors.spec.ts` vert ; `npm run coverage:recap` 90/90.
- [ ] **Step 7: Comparaison finale** : recapturer **tous** les états des Tasks 6 à 27, bureau, téléphone ; pleine page pour l'état par défaut de chaque écran ; une planche `montage` par famille dans `S/cmp/` ; lire chaque planche ; consigner dans le rapport de la tâche les écarts visuels restants et leur raison (donnée absente, écart E, choix J).
- [ ] **Step 8: Commit** — `docs: interface « jeu » — DESIGN.md réécrit, écarts et ajouts consignés, passation du M6c`

---

## Ajouts des maquettes (V7 : acceptés, développement en plus)

Classement de chaque ajout de `M/rapports/controle-final.md` §6 et des rapports de fabrication : **déjà dans l'app** (restyle seulement), **visuel** (aucune SQL, données existantes), **backend** (tâche à faire, V7 : Tasks 5b et 18 à 27).

| Ajout | Écran | Classement | Tâche |
|---|---|---|---|
| Familles de la barre latérale, pied de profil, barre basse à 5, menu d'avatar, cloche ancrée | coquille | visuel (écarts E1 à E5, E9) | 6 |
| Icônes par type, ligne non lue marquée, dates relatives des notifications | coquille (notifications) | visuel | 6 |
| Vignettes de carte (mini-cartes) des notifications d'enchère et de souhait | coquille (notifications) | backend (`notification_data`) ; affichées par la Task 6 dès que la clé existe | 25 (O10), 6 |
| Compteurs Paquets, Bataille, Échanges, Succès, Amis, Messages ; pastille d'avatar | coquille | backend requis par V3 (lecture seule, pas une option) | 5, 6 |
| Compteur et filtre « Nouvelles » de la Collection | coquille, collection | backend obligatoire (V3, lecture et date de visite) | 5b, 6, 10 |
| Objectifs du jour | paquets | backend, **change l'économie** | 20 (O2) |
| Une vraie carte par palier dans l'aide | paquets | visuel (catalogue existant) | 9 |
| Nom de rareté à la révélation, carte de dos, aura | révélation | visuel (E7) | 7, 8 |
| Ligne des vues à la révélation ; « ×N » ; « Ton dernier paquet » | révélation, paquets | backend | 18 (O3) |
| « {n} nouvelles · {m} doublons », « Ouvrir un autre paquet », « Voir dans la collection » ; chips « Bilan » par rareté ; ligne de stock sous « Ouvrir un autre paquet » | récapitulatif | visuel | 9 |
| Crédit de l'image Commons | fiche | déjà dans l'app (`ImageCredit`) | 10 |
| Sous-libellés ATK et DEF | fiche | visuel | 10 |
| Heure de fin dans la boîte de vente ; mention de l'anti-snipe | fiche | visuel ; durée chiffrée : backend | 10 ; 18 (O3) |
| « Marché · rareté » ; rappel du quota de ventes | fiche | visuel (données existantes) ; nombre de ventes par rareté : backend | 10 ; 22 (O6) |
| Confirmation de la défausse | fiche | visuel | 10 |
| Bandeau bilan (« {cards} cartes », « {distinct} différentes », anneaux « Vers le prochain succès », « Dernières obtenues ») | collection | backend obligatoire (lecture des seuils, Task 5b) puis visuel (V6) | 5b, 10 |
| Éventail de dos de carte (vide) | collection | visuel | 10 |
| Lien « Voir toutes les cartes » à la collection vide | collection | visuel | 10 |
| Compteur de sélection vivant | collection | déjà dans l'app (« N cartes sélectionnées ») | 10 |
| Verrou « En échange » | collection | visuel (`pendingTradeCardIds`) | 10 |
| « Dernières obtenues » | collection | visuel (tri `obtained_at` existant, `CollectionToolbar.tsx:8`) | 10 |
| Anneaux « Vers le prochain succès » | collection | backend obligatoire (`wm.collection_progress`) ; six succès les plus proches au lieu d'un anneau par rareté (adaptation consignée) | 5b, 10 |
| Revanche ; dernier coup en rouge ; recherche et tri du choix des cartes ; PV du deck en direct ; blocs « Ensuite » et « Si tu acceptes » ; « La page se met à jour toute seule » ; défi en modale ; panneau Récompenses | bataille | visuel | 11a, 11b |
| Avatars, issue des parties closes, formule au bilan, source de la bonne réponse, mes réponses | bataille | backend | 19 (O4) |
| Vues dans le choix de l'attaque | arène | backend | 19 (O4) |
| Colonne « Proposer à un ami » ; marqueur de liste de souhaits ; résumé du fil ; contre-offre préremplie ; choix de l'ami par liste ; détail et composition reconstitués ; compteurs des onglets ; pastilles En attente, Contre-offre, Expiré ; « tu reçois / tu donnes » ; panneaux de règles ; dates relatives ; lien contre-offre ↔ origine | échanges | visuel | 12a à 12c |
| Rappel du solde dans la composition | échanges | visuel (solde de `useShop().state.me` ; `TradeComposer.tsx` n'en affiche aucun aujourd'hui) | 12c |
| « Tu en as N », cartes complètes au face-à-face, avatars | échanges | backend | 21 (O5) |
| « 1 en vente », verrou d'offre | échanges | visuel si la lecture de composition le donne ; sinon backend | 12b, 12c ; 21 (O5) |
| « Vendre une carte » et emplacements libres ; En tête / Surenchéri ; 5 segments du quota ; « Miser » inactif en tête ; « départ N W » ; feuille de la carte au téléphone | marché, enchère | visuel | 13a, 13b |
| W réservés et « il te restera » | marché, enchère | visuel (mes mises en tête) ; sinon backend | 13a, 13b ; 22 (O6) |
| « n à toi » par rareté ; signet ; rappel de l'alerte ; « Effacer » ; « Pas encore à moi » ; fiche sans vente ni défausse | catalogue | visuel (lectures existantes) | 13c |
| Comptes de raretés en mode liste de souhaits | catalogue | backend | 22 (O6) |
| Bandeau bilan des succès | succès | visuel | 14 |
| Barres de progression des succès | succès | backend (revient sur G16) | 23 (O7) |
| Podium ; « Ta position » avec « Défier un ami » ; aide ; écart avec la guilde de devant | classement | visuel | 14 |
| « Ta part » dans la guilde ; ta guilde hors du top 100 ; défaites | classement | backend | 23 (O7) |
| « Défier » dans la liste et le fil ; pastilles de contexte ; « Défis du jour » ; statut de relation dans la recherche ; séparateurs de jour ; classement de la semaine sans guilde ; blason ; « Échanger » dans le fil ; menu « … » avec confirmation | communauté | visuel | 15a à 15c |
| Présence en ligne ; « N en ligne » | communauté, profil | backend (vie privée) | 26 (O8) |
| Statistiques par membre ; PRO et guilde des autres | guilde, profils | backend | 24 (O9) |
| Modales de signalement ; joueur introuvable ; profil privé ; collection d'un autre ; section Pro ; export des données ; gestion de l'abonnement Stripe ; choix de l'avatar ; suppression confirmée par le pseudo ; sujets de notification existants | compte | déjà dans l'app | 16a à 16d |
| Aura sur la vitrine ; « Défier » ; succès récents (les miens) avec « Réclamer » (route existante) ; rang (le mien) et « Voir le classement » | profil | visuel | 16b, 16c |
| Bloc « Compte » (adresse courriel, « Vérifiée ») ; note « Un seul compte par personne, réservé aux 18 ans et plus. » avec liens vers /terms et /rules | paramètres | visuel (session, textes existants) | 16a |
| Rang et succès des autres ; statistiques ; sujets push en plus ; « Pro depuis » ; formulaire de contact ; « Réduire les animations » ; « Modifier » l'adresse courriel (changement d'adresse par GoTrue, `POST /api/account/email`) | profil, paramètres | backend | 25 (O10) |
| Boutique, Pro, sons, push | coquille, paramètres | déjà dans l'app | 6, 16a, 16d |
| Œil « Afficher le mot de passe » ; étapes ; aide du pseudo ; pause du tapis ; barre collante ; section Bataille ; démonstrations ; vue « Lien envoyé » ; textes rédigés au « tu » | public | visuel | 17 |
| « Renvoyer le code » ; mentions du pied | public | déjà dans l'app | 17 |
| « Renvoyer le courriel » (vue « Vérifie ta boîte », `inscription--verifier`) | public | visuel (même action `resend` qu'`OtpForm.tsx:61`, captcha compris ; « Renvoyer le code » reste) | 17 |
| « Changer d'adresse » | public | visuel (retour à l'étape 1) ; libération du pseudo : backend | 17 ; 27 (O11) |
| Règles chiffrées de l'accueil | public | visuel (lecture serveur en cache de `wm.config`, aucune SQL) ; réserve par défaut : backend | 17 ; 27 (O11) |
| Recharge de paquets ; « De meilleures chances de rareté » | paquets, boutique | non construits par défaut (J9, Q26), écart E18 | 9, 16d (variante) |
| « Série de 5 jours » | paquets | retirée (V4) | — |

## Questions ouvertes

Chaque question a un défaut appliqué par le plan ; une réponse contraire de l'utilisateur rouvre la tâche citée.

1. **Compteur Collection** : qu'est-ce qu'une carte « nouvelle » et quand le compteur retombe-t-il ? Défaut : obtenue après la dernière visite de `/collection`, remis à zéro à l'ouverture de la page (Tasks 5b et 10).
2. **Compteur Paquets** : paquets disponibles maintenant (régénération comprise) ? Défaut : oui, nombre exact (Tasks 5, 6).
3. **Plafond d'affichage** : « 9+ » dès 10 (comme la cloche) ou « 99+ » ? Défaut « 9+ » (J12).
4. **Transport des compteurs** : clé `nav` de la boutique (A) ou route `GET /api/nav` (B) ? Défaut A (J12, C7).
5. **Menu d'avatar au bureau** ? Défaut non (J2).
6. **Hauteur des liens de la barre latérale** : 44 px partout, ou 40 px en fenêtre basse ? Défaut 44 / 40 (J13).
7. **Ordre des liens** : les extensions tierces qui lisaient l'ordre de R§2.2 suivent-elles l'ordre des familles (E1) ? Défaut : ordre des familles ; risque signalé.
8. **Objectifs du jour** (Task 20) : objectifs et récompenses pris de la maquette. Restent : fuseau et heure de la remise à zéro (défaut : minuit dans le fuseau du joueur, borne du « Paquet PRO du jour ») ; « +1 paquet » à réserve pleine (défaut : dotation hors réserve dans « Paquets offerts », `wm.grace_grants`) ; « Trouve une SR » (défaut : SR ou mieux). Une réponse contraire rouvre la Task 20.
9. **Textes des maquettes qui reformulent ceux de l'app** (« Passer Pro », « Suivante », « Titre », « Conversation avec X », « Annuler la vente »…) : les prendre ? Défaut non (J4).
10. **Libellés de la révélation** de la maquette à la place de ceux du contrat ? Défaut non (J5).
11. **Typographie française sur les textes existants** (espaces fines avant ; ! ? et insécable avant :) : l'étendre aux chaînes vérifiées, en mettant les tests à jour ? Défaut non, textes neufs seulement (C2).
12. **Police `fine.woff2`** de M (sous-ensemble U+202F d'Inter, OFL) : l'entrer dans `app/fonts/` ? Défaut non (J10).
13. **Marque longue à 360 px** : couper, réduire ou passer le logo en pictogramme au téléphone ? Défaut : `truncate` du `h1` du logo, capture de contrôle à 24 caractères (Task 6).
14. **« Auction not found »** ou « Enchère introuvable » ? Défaut : la chaîne du contrat (J7).
15. **Onglets ARIA ou liens** (marché, échanges, classement, profil, guilde) ? Défaut : ARIA gardés (J8).
16. **Couleurs descriptives** des onglets et statuts (ambre du marché, accent des échanges, couleurs de statut) : intouchables, ou remplaçables en consignant l'écart ? Défaut : gardées, le style « jeu » s'ajoute.
17. **Profil de soi en vue**, édition dans `/settings` ? Défaut oui (J16).
18. **Bataille** : réponse en un clic au lieu des radios + « Valider ma réponse » ; h1 de l'arène « Contre X » ? Défaut : radios gardées ; h1 « Contre X ».
19. **Guilde** : « Inviter un ami » en encart au lieu du dialogue ; onglet « Chat » renommé « Accueil » ? Défaut : dialogue et nom gardés.
20. **Présence en ligne** (O8) : acceptable pour la vie privée ? avec un réglage pour la masquer ? Défaut (Task 26) : visible des amis et de la guilde seulement, jamais d'un inconnu ni sur un profil privé, réglage « Masquer ma présence » désactivé par défaut.
21. **Barres de progression des succès** (O7) : tranchée par V7 : barres construites (Task 23), G16 revu dans `docs/decisions-graphify.md`.
22. **Course sur le pseudo** (Task 27, O11) : défaut : libération sous verrou du pseudo ; le second inscrit ne gagne qu'après la libération complète.
23. **« Se déconnecter » dans le menu d'avatar** ? Défaut oui (J14).
24. **Aura** hors révélation (vitrine du profil, échelle de l'aide) ? Défaut oui ; jamais sur une grille ni dans le bandeau de la Collection (J15).
25. **Ajouts backend** : tranché par V7, les Tasks 5b et 18 à 27 sont à faire dans l'ordre fixé (section « Ajouts backend ») ; il n'y a plus d'option ; un autre ordre applique la règle R-num.
26. **Recharge de paquets et « De meilleures chances de rareté »** (maquettes validées `paquets--boutique`, `paquets--vide`) : les construire ? Effets : la recharge vend des paquets (contre W ou argent) ; elle demande de dire si elle peut dépasser `pack_cap`, avec un motif de `wm.wallet_apply` et `check_invariants`. Les meilleures chances changent les poids Pro de `draw_weights` (`wm.draw_cards`), et elles contredisent G1 et G7 du M6b et `ShopOffers.test.tsx:46-50`. Défaut : non construites (J9), écart E18 consigné, variantes des Tasks 9 et 16d. Une réponse « oui » ouvre une tâche backend après la Task 27 (règle R-num), qui rend le bouton « Recharger », la tuile et l'avantage, et retire E18.

## Auto-revue

- **Couverture de la demande** : contraintes UI des plans précédents, contrat DOM, E1 à E18 et leur lieu de consignation, « aucune fonction ne disparaît », marque par `lib/brand.ts`, aucun asset ni image générée, typographie française, mouvement réduit, 44 px, 360 px (Global Constraints) ; source visuelle M hors dépôt, seules les deux textures dans `public/` (Sources visuelles, Task 7) ; fondation, une tâche par famille d'écrans, ajouts backend à faire (5b, 18 à 27) avec leur effet sur les règles, tâche finale (Tasks 1 à 29) ; recette de vérification visuelle ; ajouts classés ; questions ouvertes ; V1 à V7 repris tels quels.
- **Pièges** : ajouts déjà dans l'app (boutique, Pro, export, avatar, abonnement Stripe, sons, push) marqués « déjà dans l'app » ; fonctions absentes des maquettes listées et logées ; marque jamais en dur, jamais d'origine, aucun monogramme ; sélecteurs R§6.3, R§6.4, R§6.8, D§8.5-8.6 et règles P6a:42 gardés et vérifiés par `e2e/selectors.spec.ts`.
- **Consignes de l'utilisateur** : U1 (documentation à jour) et U2 (jamais deux fois le même code) en tête des Global Constraints, vérifiées par la revue de chaque tâche (Tasks 1 à 29, et 18 à 27 par la section « Ajouts backend »).
- **Dépôt public** : aucun nom de modèle d'IA ; nom du fichier de spec non recopié ; pseudos des maquettes non repris dans le dépôt ; marque d'origine jamais écrite (les fouilles la lisent dans `lib/brand.ts`).
