---
name: WikiCartes
description: Jeu de cartes à collectionner tirées de Wikipédia ; vitrine sombre où seules les cartes éclairent.
colors:
  graphite: "#0d0d0d"
  surface: "#151917"
  surface-light: "#1e2421"
  border: "#2b322e"
  foreground: "#f2f4f3"
  accent: "#34d399"
  accent-light: "#6ee7b7"
  accent-foreground: "#062b1e"
  accent-edge: "#1a8a61"
  coin: "#fcd34d"
  alert-foreground: "#2b0606"
  badge-ink: "#0d1117"
  rarity-c: "#b8f2d5"
  rarity-pc: "#b1cff2"
  rarity-r: "#c6a7f2"
  rarity-sr: "#ed6fa3"
  rarity-ur: "#fa9931"
  rarity-l: "#ffe144"
  rarity-c-dark: "#2b7d58"
  rarity-pc-dark: "#2c5c99"
  rarity-r-dark: "#6439b8"
  rarity-sr-dark: "#a8235b"
  rarity-ur-dark: "#9a4f05"
  rarity-l-dark: "#fa9931"
typography:
  logo:
    fontFamily: "Rubik, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
  page-title:
    fontFamily: "Rubik, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    lineHeight: 1.25
  modal-title:
    fontFamily: "Rubik, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 700
    lineHeight: 1.4
  card-title:
    fontFamily: "Rubik, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 700
    lineHeight: 1.25
  card-title-grid:
    fontFamily: "Rubik, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 700
    lineHeight: 1.25
  body:
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.43
  label:
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 500
  card-text:
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 400
  card-text-grid:
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "9px"
    fontWeight: 400
  badge:
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 700
rounded:
  badge: "6px"
  control: "12px"
  panel: "16px"
  full: "9999px"
spacing:
  page-mobile: "16px"
  page-desktop: "24px"
  section: "24px"
  card-inner: "12px"
components:
  card-frame:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.panel}"
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-foreground}"
    rounded: "{rounded.control}"
    padding: "12px 16px"
  button-primary-hover:
    backgroundColor: "{colors.accent-light}"
  button-play:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-foreground}"
    typography: "{typography.modal-title}"
    rounded: "{rounded.panel}"
    height: "60px"
  button-accent-soft:
    backgroundColor: "rgb(52 211 153 / 0.1)"
    textColor: "{colors.accent}"
    rounded: "{rounded.control}"
    padding: "12px 16px"
  nav-link:
    textColor: "{colors.foreground}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "12px 16px"
  nav-link-active:
    backgroundColor: "rgb(52 211 153 / 0.1)"
    textColor: "{colors.accent}"
  rarity-badge:
    textColor: "{colors.badge-ink}"
    typography: "{typography.badge}"
    rounded: "{rounded.badge}"
    padding: "2px 8px"
  card-large:
    rounded: "{rounded.panel}"
    width: "288px"
    height: "420px"
  card-grid:
    rounded: "{rounded.panel}"
    width: "clamp(8.4rem, 43vw, 10rem)"
    height: "clamp(11.8rem, 60vw, 14rem)"
  card-vedette:
    rounded: "{rounded.panel}"
    width: "196px"
    height: "286px"
  card-mini:
    rounded: "9px"
    width: "56px"
    height: "78px"
---

# Design System: WikiCartes

> Source de vérité des jetons : le bloc `@theme` de `app/globals.css` (vérifié par `lib/contrast.test.ts`). Ce document l'explique. Références : recap §6.1 à §6.6 et §6.8 (« R§ »), design §8.5 et §8.6 (« D§ »). L'interface « jeu » décrite ici est celle du M6c ; ses écarts avec l'original (E1 à E19) sont dans `parity/allowed-diffs.ts`, ses ajouts, écran par écran, dans `docs/suivi.md` (« Ajouts du M6c »). Le nom affiché vient de `NEXT_PUBLIC_BRAND_NAME` (`lib/brand.ts`) : « WikiCartes » n'est que la valeur par défaut.

## Overview

**Creative North Star : « La vitrine nocturne »**

Une vitrine de collectionneur éteinte : le graphite (`#0d0d0d`) recule, les panneaux à peine plus clairs portent l'interface, et la seule vraie lumière vient des cartes. Chaque rareté a sa couleur, son halo et son fond ; plus la carte est rare, plus elle éclaire autour d'elle. L'émeraude de l'accent sert à agir et à se situer (lien actif, bouton principal, focus), jamais à décorer.

C'est une interface d'usage (Operate) : le joueur ouvre des paquets, trie, vend et échange, souvent et vite. La précision passe avant l'effet ; la personnalité vit dans la carte, dans la scène du paquet et dans un seul moment fort, la révélation. Le DOM de la carte et du shell reprend celui de l'original (R§6.3, R§6.4), car des extensions tierces s'en servent comme contrat : les noms de classes sont une API.

Le thème est sombre et rien d'autre (D§2.2) : pas de variante claire, pas de `prefers-color-scheme`. `<html class="dark">` et `color-scheme: dark` alignent les contrôles natifs et les barres de défilement.

**Key Characteristics:**
- Fond graphite, trois plans tonals (fond, surface, surface claire), bordures discrètes.
- Couleur réservée aux cartes (raretés) et à l'action (accent émeraude).
- Titres en Rubik gras, texte courant en Inter.
- Rayons généreux et constants : 16 px pour les cartes et panneaux, 12 px pour les contrôles.
- Grands chiffres en Rubik extra-gras, un seul bouton de jeu en relief par écran, montants toujours accompagnés de leur pièce.
- Mouvement sobre : fondu montant à l'entrée, survol des cartes, balayage des légendaires ; un simple fondu si le système, ou la préférence « Réduire les animations », demande moins de mouvement.

## Colors

Une palette quasi monochrome froide (graphite teinté de vert), un accent émeraude, et six couleurs de rareté pastel qui sont les seules zones claires de l'écran.

### Primary
- **Émeraude** (`--color-accent`) : lien actif de la navigation, bouton principal, anneau de focus, icône des en-têtes de page, contour du spinner. 10,1:1 sur le graphite.
- **Émeraude clair** (`--color-accent-light`) : survol du bouton principal ; c'est aussi le « texte accent » relevé sur l'original.
- **Encre d'émeraude** (`--color-accent-foreground`) : texte posé sur un fond émeraude (8:1 sur l'accent, 10:1 sur l'accent clair).
- **Tranche d'émeraude** (`--color-accent-edge`) : relief sous le bouton de jeu, jamais un texte.
- **Pièce** (`--color-coin`) : montants en wikibidous, récompense à réclamer, première place. Un seul or : `TONES.gold` de `components/ui/Badge.tsx`.
- **Encre d'alerte** (`--color-alert-foreground`) : texte posé sur `red-400` (lettre fausse du quiz, ruban « Surenchéri »).
- **Violet** (`violet-300`, `violet-400`, `violet-500` de Tailwind) : Pro, et rien d'autre.

### Secondary : les raretés
Couleurs du site d'origine (R§6.1, deux sources concordantes), à ne pas modifier :
- **Menthe** (`--color-rarity-c`), Commune.
- **Bleu pâle** (`--color-rarity-pc`), Peu commune.
- **Lavande** (`--color-rarity-r`), Rare.
- **Rose** (`--color-rarity-sr`), Super rare : fond à rayures diagonales.
- **Orange** (`--color-rarity-ur`), Ultra rare : fond à ondes.
- **Or** (`--color-rarity-l`), Légendaire : fond scintillant et voile `legendary-shimmer-sheen`.

Chaque rareté a une **teinte foncée** (`--color-rarity-{x}-dark`, celle de L est l'orange UR, comme dans l'original). Le texte du badge est l'**encre de badge** `rgb(13, 17, 23)` (≥ 6,6:1 sur toutes les raretés).

### Neutral
- **Graphite** (`--color-background`) : fond de page, sous le shell.
- **Surface** (`--color-surface`) : barre latérale, barre basse, panneaux `card-frame`, modales.
- **Surface claire** (`--color-surface-light`) : un cran au-dessus de la surface (champ, ligne survolée, bloc dans un panneau).
- **Bordure** (`--color-border`) : séparateurs et contour des panneaux ; purement décorative (1,2 à 1,5:1).
- **Blanc cassé** (`--color-foreground`) : texte courant (17,6:1 sur le graphite, 14,3:1 sur la surface claire).

### Named Rules
**La règle de la seule lumière.** La couleur saturée appartient aux cartes et à l'action. Le chrome (navigation, panneaux, en-têtes) reste graphite et blanc cassé ; une rareté n'en sort que pour qualifier une carte (badge, libellé, halo).

**La règle du plancher à 60 %.** Le texte secondaire s'obtient par opacité du blanc cassé, jamais en dessous de `/60` (≥ 6:1 sur les trois plans). L'original utilisait `/30` pour le bloc méta de la modale (2,5:1) : on le remonte à `/60` (D§8.6). Même logique pour deux autres couleurs relevées dans la modale d'origine : les valeurs ATK et DEF passent de `text-red-700` / `text-blue-700` (2,7 et 2,6:1 sur le panneau) à `text-red-400` / `text-blue-400` (6,1 et 6,7:1), et l'extrait de la grande carte passe de `text-neutral-800/88` (4,45:1 sur le rose SR) au `text-neutral-900/90` de la description (≥ 4,6:1 sur les six fonds).

**La règle de l'encre automatique.** Une étiquette a la couleur choisie par le joueur (`#rrggbb` quelconque) : sa puce prend en texte le noir ou le blanc, celui qui contraste le plus (`inkOn`, `TagPicker.tsx`). Le meilleur des deux dépasse toujours 4,58:1, quelle que soit la couleur. Une étiquette sans couleur prend la surface claire et le blanc cassé.

**La règle des teintes foncées.** Les teintes foncées de C, PC, R, SR et UR ne servent jamais de texte sur le graphite (2,6 à 3,9:1) ni de fond sous un texte noir (2,5 à 3,8:1). Elles servent de trait, de remplissage décoratif, ou de fond sous un texte blanc (5,0 à 7,5:1). **Exception L :** sa teinte foncée est l'orange UR (`#fa9931`), une couleur claire. Le texte blanc y échoue (2,2:1) : elle prend l'encre de badge (8,7:1) ou aucun texte. Ces couples sont vérifiés par `lib/contrast.test.ts`.

## Typography

**Police des titres :** Rubik variable 300–900 (`--font-heading`, repli Arial ajusté)
**Police du texte :** Inter variable 100–900 (`--font-body`, repli Arial ajusté)

**Character :** Rubik apporte des formes rondes et gourmandes, côté jeu ; Inter tient la lecture dense des descriptions et des chiffres. Les deux sont auto-hébergées (`app/fonts/`, sous-ensembles latin et latin-ext de @fontsource-variable 5.3.0, licence OFL) et chargées par `next/font/local` sur `<html>`. `h1`, `h2` et `h3` prennent Rubik par défaut ; le `h3` de la carte garde en plus son `style="font-family:var(--font-heading)"` d'origine.

### Hierarchy
- **Grand chiffre** (Rubik 800, 28 puis 40 px, classe `.big` ; 26 px, `.stat`) : bilan d'une page, chiffre clé d'un panneau.
- **Logo** (700, 1,5 rem) : préfixe « Wiki » en accent, le reste en blanc cassé, dans un `h1` lien vers `/pulls`.
- **Titre de page** (700, 1,5 rem puis 1,875 rem dès `md`) : `h1` de `PageHeader`, avec une icône lucide de 24 px en accent.
- **Titre de modale** (700, 1,25 rem) : `h2` d'une boîte.
- **Titre de panneau** (700, 17 px, `.panel-h h2`) : précédé d'une icône de 20 px en accent ; à droite, un `small` de 12 px à `/70` ou une action.
- **Sur-titre** (600, 11,5/16 px, 0,07 em, capitales, `/60`) : `.eyebrow` et `subTitle` (`components/ui/panel.ts`), mêmes valeurs.
- **Titre de carte** (700, 1 rem en grand, 0,75 rem en grille, `leading-tight`, 2 lignes max) : noir sur le fond de rareté.
- **Texte** (400, 0,875 rem, 1,43) : panneaux et modales, 65 à 75 caractères par ligne au plus.
- **Libellé** (500, 0,875 rem) : liens de navigation, boutons.
- **Texte de carte** (400 ; 11 px en grand, 9 px en grille, 10 px dans la modale) : extrait tronqué, la version longue vit dans la modale.
- **Badge** (700, 0,75 rem) : code de rareté.

### Named Rules
**La règle des chiffres français.** Les nombres suivent fr-FR avec une espace fine insécable comme séparateur (« 6 974 », « 1 234 wikibidous »), via `formatInt` (`lib/format.ts`), jamais un nombre écrit en dur. Ni Rubik ni Inter n'ont ce glyphe (U+202F) : le navigateur le prend dans la police de repli, et comme c'est une espace, seule sa largeur change.

**La règle de la ponctuation française (V11).** Dans tout texte visible, U+202F avant `;`, `!` et `?`, U+00A0 avant `:`, écrits en échappement (`\u202f`, `\u00a0`), jamais collés. Un texte venu du serveur passe par `frenchSpaces` à l'affichage, son JSON ne change pas ; un texte libre de joueur et un titre de carte affiché seul, jamais. Seule exception : les chaînes lues par les sélecteurs des extensions, dont la liste blanche est dans `parity/allowed-diffs.ts` (V11).

## Layout

Le shell suit R§6.3 : `body > div.flex.h-dvh`, dont `main.min-h-0.flex-1.overflow-y-auto` défile, jamais `body`. L'en-tête (logo et cloche) reste hors de la `nav` et de `main` : `nav.hidden a` compte 13 liens et `main h1` est le titre de la page.
- **Bureau** (dès `md`, 768 px) : une grille `16rem / 1fr`. Colonne de gauche sur la surface : l'en-tête, puis `nav.w-64` et son pied. `main` prend toute la hauteur à droite.
- **Téléphone** : une colonne. L'en-tête porte le logo, le solde, la cloche et l'avatar ; la barre basse la ferme (`order-last`, surface à 95 % avec flou d'arrière-plan, marge `env(safe-area-inset-bottom)`).

Le conteneur de page est `div.flex-1.p-4.md:p-6.space-y-6` : 16 px de marge sur mobile, 24 px dès `md`, 24 px entre sections. L'en-tête de page est une ligne `justify-between` (titre à gauche, actions à droite ; au téléphone, une action devient une icône de 44 px). Une page à deux colonnes les prend dès 1 180 px : le contenu, puis une colonne de 372 px (`components/ui/panel.ts`). Les grilles de cartes s'appuient sur la taille `clamp()` de la carte de grille : deux colonnes sur un téléphone de 390 px, puis autant que la largeur le permet. Un pied collé (`.dock`) déborde la marge de la page et reste sous les modales. Cibles tactiles d'au moins 44 px (D§8.6), aucun défilement horizontal de page à 360 px.

Les pages publiques ont leur propre gabarit (`app/(public)/(site)/layout.tsx`) : le document défile, l'en-tête est collé en haut, la colonne fait 1 200 px au plus.

## Elevation & Depth

La profondeur vient d'abord des plans tonals : graphite, surface, surface claire. Les ombres neutres sont absentes du chrome. La seule lumière portée est celle des cartes : le halo `glow-{rareté}` a trois couches, un filet net de 1 px, une lueur tout autour et une ombre portée vers le bas, dont l'intensité croît avec la rareté (28 % et 30 % pour C et PC, 36 % et 38 % pour R, 50 % et 48 % pour SR, 58 % et 55 % pour UR, 72 % et 66 % pour L). Les modales s'isolent par un voile noir à 70 % flouté (`backdrop-blur-sm`), pas par une ombre.

### Shadow Vocabulary
- **Halo de rareté** (`box-shadow: 0 0 0 1px <rareté 70 %>, 0 0 16px -2px <--glow-a>, 0 12px 30px -10px <--glow-b>`) : racine de la carte, classes `glow-c` à `glow-l`. Jamais sur une vignette ni un dos de carte : `div[class*="glow-"]` désigne une carte du contrat.
- **Aura « brume »** (`components/fx/Aura.tsx`, `lib/aura.ts`, `app/aura.css`) : la lumière d'une carte mise en scène ; paliers décrits à « Révélation ».
- **Relief du bouton de jeu** (`0 5px 0 var(--color-accent-edge)`) : une tranche pleine sans flou, qui s'enfonce de 3 px à l'appui. Ce n'est pas un halo.
- **Lueur du badge** (`box-shadow: 0 0 10px var(--color-rarity-x)99`) : chaîne d'origine (R§6.4), gardée telle quelle pour le contrat. Elle est **inerte**, sur l'original comme ici : une fois `var()` substitué, `#ffe14499` ne se reforme pas (deux jetons, `#ffe144` puis `99`), la déclaration devient invalide et le badge n'a pas de lueur.

### Named Rules
**La règle de la lumière méritée.** Seule une carte émet de la lumière, avec le paquet qui la contient et son socle. Un panneau, un bouton, une modale ou la navigation n'a jamais de halo coloré. Quatre exceptions : le bloc Pro (`proPanel`, halo violet dans son coin), le fond d'une scène (`.duel`, `.trade-scene`, héros et rareté de l'accueil), un voile à 10 % au plus, l'anneau d'un succès de collection (`.dial`, teinte de sa rareté) et le médaillon « VS » du face-à-face (`.vs-medal`, rouge). L'aura ne sert qu'à une carte mise en scène : la révélation, la vitrine d'un profil, l'échelle de « Comment ça marche ? », le héros de l'accueil ; jamais dans une grille.

## Shapes

Des coins généreux et constants, sans biseau ni découpe. Rayon panneau (16 px, `rounded-2xl`) pour les cartes, `card-frame` et les modales ; rayon contrôle (12 px, `rounded-xl`) pour les liens de navigation et les boutons ; rayon badge (6 px, `rounded-md`) pour le badge de rareté ; rond pour le spinner, les pastilles et les compteurs ; 9 px pour une vignette ; 22 px en haut d'une feuille du bas. Les bordures font 1 px. Le dos de carte et le paquet sont dessinés par nous : des pièces de puzzle au trait et le mot-marque configuré, jamais un monogramme.

Les **fonds de rareté** sont dessinés en CSS, sans image d'origine (D§8.5), et n'utilisent que des voiles blancs, ce qui ne peut qu'augmenter le contraste du texte noir :
- **C, PC, R** (`rarity-bg-c`, `-pc`, `-r`) : couleur pleine, éclairée par le haut.
- **SR** (`rarity-bg-sr`) : rayures diagonales à 135°, 6 px de blanc à 28 % tous les 14 px.
- **UR** (`rarity-bg-ur`) : ondes SVG inline, 40 × 16 px, trait blanc à 35 %.
- **L** (`rarity-bg-l`) : deux trames de points scintillants (22 px et 31 px) et deux reflets diagonaux.

## Components

### Carte (composant signature, R§6.4 et D§8.5)
Le DOM est un contrat. Il est repris tel quel, sauf le premier enfant, qui devient le fond CSS.
- **Racine** : `div.{taille}.glow-{c|pc|r|sr|ur|l}.relative.rounded-2xl.overflow-hidden.cursor-pointer.hover:z-10.transition-all.duration-300.hover:scale-105`. Sur le marché, elle est enveloppée dans `a.card-frame.block.p-3`.
- **Tailles** (`components/card/sizes.ts`) : au contrat, grande `lg` `w-72 h-[420px]` (révélation, modale, enchère) et grille `w-[clamp(8.4rem,43vw,10rem)] h-[clamp(11.8rem,60vw,14rem)]`. Ajoutées par le M6c : `vedette` 196 × 286 px ; `recap`, la grille qui devient vedette quand cinq tiennent de front ; `scene`, à la largeur de son conteneur et aux proportions de la vedette (échange, vitrine). La vignette `mini` de 56 × 78 px est rendue à part, sans `h3` ni classe `glow-` : `role="img"`, ou décorative à côté de son titre.
- **Enfants, dans l'ordre** :
  1. fond `div.absolute.inset-0.rarity-bg-{x}[aria-hidden]`, à la place de l'`img` d'origine ;
  2. dégradé `from-black/10` vers transparent, en `z-10` ;
  3. zone image `top-0 h-[45%] z-20 bg-black/20` : `img[alt=<titre>][loading=lazy][decoding=async]` en `object-cover`, miniature de 330 px d'upload.wikimedia.org ; sans image, l'emblème de **notre** marque à 70 % d'opacité ;
  4. badge `div.absolute.top-2.left-2.px-2.py-0.5.rounded-md.text-xs.font-bold.z-30`, avec `style="background-color: var(--color-rarity-x); color: rgb(13,17,23); box-shadow: 0 0 10px var(--color-rarity-x)99"` ;
  5. favori (copies possédées) : `button[aria-label="Ajouter aux favoris"|"Retirer des favoris"]`, étoile `text-amber-200` ;
  6. zone texte `top-[45%] … p-3 z-20` : `h3` (Rubik, noir), `p` de description, `div.mt-auto` avec la ligne de stats (épées `text-red-800`, bouclier `text-blue-800`) ;
  7. L seulement : `div.absolute.inset-0.z-40.overflow-hidden.pointer-events-none > div.legendary-shimmer-sheen[aria-hidden]`.
  Le liseré intérieur (`card-line`, à 3 px du bord) et le reflet diagonal des SR, UR et L (`card-sheen`) s'y ajoutent, décoratifs, sans déplacer un nœud du contrat.
- **Sélecteurs à préserver** (R§6.8) : `div[class*="glow-"]` contenant un `h3`, `[style*="--color-rarity"]`, `div.mt-auto`, `top-[N%]`, `.card-frame`.
- **Clavier** : une carte cliquable reçoit dans son `h3`, après le titre, un `button[aria-label=<titre>]` sans texte, étendu sur la zone texte (`h3.textContent` reste le titre). Son focus dessine l'anneau émeraude autour de toute la carte, sans fondu (règle hors calque de `globals.css`). Une carte non cliquable (modale, révélation) garde ses classes mais perd l'invitation au clic : curseur normal, pas d'agrandissement au survol.
- **Coin haut droit** (`flex flex-col items-end gap-1`) : favori, puis `xN` si la copie est en plusieurs exemplaires (encre blanche sur noir à 65 %), puis la pastille « Brillante » (`sparkles`, ✨ gardé en `sr-only`). Le favori garde son étoile de 22 px (28 px en grand) mais offre une cible d'au moins 44 px : un `::after` l'agrandit vers l'intérieur de la carte, que `overflow-hidden` ne coupe pas ; son anneau de focus est intérieur pour la même raison.
- **Signet** (catalogue) : pastille bascule en fin de carte, `aria-pressed`, « Liste de souhaits ».
- **Rubans** : « Nouvelle », « En tête », « Surenchéri », « Gagnée » se posent sur le bord haut, hors de la carte (`.ribbon`), toujours en texte (avec une icône au marché), jamais la couleur seule.
- **Dos** (`CardBack`) : graphite teinté d'émeraude, pièces de puzzle au trait, mot-marque ; carte pas encore vue d'un paquet, collection vide, mot de passe oublié.
- **Case de choix** (`PickBox`) : toute la tuile coche, un anneau émeraude marque la carte retenue ; sélection de la Collection, cartes d'une bataille, composition d'un échange.
- **Emblème** (sans image, image masquée, sensible masquée, ou miniature introuvable) : plaque 4:3 blanche à 45 % au filet noir, mot-marque Rubik 800 (préfixe « Wiki » en encre d'émeraude), le tout à 70 % d'opacité ; `role="img"` et le nom de la marque. Une miniature en erreur bascule sur l'emblème plutôt que sur l'icône d'image cassée.
- **Pastille « ami possède »** : `bg-sky-300/65`, encre noire, icône `users`, le pseudo du premier ami tronqué, dans `div.mt-auto` au-dessus des stats ; enveloppée dans un lien vers son profil, au nom « Profil de {pseudo} », dont la boîte d'au moins 44 × 44 px monte de 28 px sur la description et passe au-dessus du bouton du `h3` ; son clic n'ouvre pas la modale.

### Panneaux (`card-frame`, `.panel`)
- **Cadre** : `card-frame`, classe du contrat (rayon de 16 px, surface, bordure de 1 px), au padding fixé par l'appelant (`p-3` sur le marché, `p-4` pour une offre d'échange, `p-6` dans la modale de carte).
- **Panneau « jeu »** : `.panel` (18 px de marge) s'ajoute à `card-frame`, jamais à sa place ; `.panel-h` porte le titre à icône et, à droite, un `small` ou une action. `frameless` (`components/ui/panel.ts`) garde la classe du contrat et en efface le cadre, pour une liste posée dans un panneau.
- **Bandeau d'écran** : totaux en `.big`, puis le détail (raretés du catalogue, anneaux `.dial` de la Collection, bilan des succès).
- **Bloc Pro** : liseré et halo violets sur un dégradé sombre (`panel.ts`) ; la boutique et « Abonnement » de `/settings`.
- **Tuile de chiffre** (`Stat`, `components/ui/Podium.tsx`) et ligne à réclamer : surface claire ; émeraude à 8 % et liseré à 35 % pour une récompense qui attend.

### Boutons
Une seule source : `components/ui/button.ts`. Un écran n'écrit jamais ses propres classes de bouton. Tous font 44 px de haut au moins.
- **Bouton de jeu** (`play`, 60 px, Rubik 800 de 22 px ; `playSm` 48 px ; `playBlock` sur toute la largeur d'un formulaire d'accès) : fond émeraude sur sa tranche, enfoncé de 3 px à l'appui. Un seul à la fois sous les yeux, pour l'action qui résume l'écran : « Ouvrir », « Suivante », « Miser », « Accepter l'échange », « Envoyer le défi », « Se connecter ». `proCta` en est la version violette.
- **Principal** (`primary`) : fond émeraude, texte encre d'émeraude, graisse 600 ; survol en émeraude clair.
- **Bordés** : `ghost` et `line` (contour blanc cassé à 40 %, avec icône pour `line`), puis les teintes de `line` : `okLine` (accepter), `dangerLine` (refuser, exclure), `proLine` (voir l'abonnement). Au téléphone, `lineSm` ne garde que l'icône et son libellé en `sr-only`.
- **Accent doux** (`claim`, « Réclamer » ; `pill`, une bascule) : émeraude à 10 %, contour à 40 %.
- **Discrets** : `quiet` (« Annuler », « Message à X »), `headerAction` (« Comment ça marche ? »), `iconBtn` et `iconLine` (icône seule, `aria-label` obligatoire), `link`, `linkAccent` (toujours souligné dans une phrase).
- **Destructif** (`danger`) : `red-700` plein à texte blanc, pour la seule confirmation d'un acte irréversible.
- **Inactif** : `aria-disabled` et une garde, jamais `disabled`, sauf aux endroits du contrat (« Ouvrir » à stock vide, « Carte précédente », favori sans action) et avant l'hydratation d'un formulaire. En cours : curseur d'attente et 80 % d'opacité ; rien à faire : surface claire et texte `/60`.
- **Focus** : anneau émeraude de 2 px, décalé de 2 px, sur tout élément focalisable (`:focus-visible` global).

### Primitives de l'interface « jeu »
Chacune vit une fois dans `components/ui/` ; son usage est commenté dans son fichier.
- **Onglets** (`Tabs`) : `role="tablist"` nommé, une ligne soulignée de 44 px qui défile dans son propre conteneur au téléphone, flèches, Début et Fin (`tabKey`), un seul panneau monté. Compteur dans l'onglet, rouge et suivi de « à traiter » en `sr-only` quand il demande une action. L'actif porte `border-b-2` accent, et `border-amber-500 text-amber-600` au marché (contrat R§6.8).
- **Boîtes** (`Modal`, `SheetDialog`, `HelpDialog`) : 680 px centrée au bureau (460 px `narrow`, 940 px `wide`), feuille du bas au téléphone avec sa poignée ; en-tête (icône, titre, sous-titre, croix), corps qui défile seul, pied d'actions. La croix porte toujours un nom complet (« Fermer la vitrine »), car « Fermer » seul est le sélecteur de la modale de carte. Une petite confirmation reste une `Modal` centrée de 28 rem.
- **Badge** (`Badge`, `ProBadge`) : 22 px, une teinte par sens, icône facultative ; un état se dit toujours en texte. **Avertissement** (`Notice`) : verrou (ambre), en tête (émeraude), surenchéri ou vente (rouge).
- **Montants** (`Amount`, `AmountField`, `ClaimButton`, `formatW`) : pièce décorative, nombre à la française, unité lue par les lecteurs d'écran ; « 1 240 W » dans une phrase courte.
- **Joueur** (`PlayerName`, `Avatar`, `GuildCrest`) : pseudo en lien, « Chef », PRO, « Toi », présence, puis une ligne de détail à `/70`. Avatar rond, `alt=""` à côté du pseudo, initiale en émeraude sans image. Une guilde sans image a un blason dont la teinte vient de son nom.
- **Listes et tables** (`DataTable`) : légende cachée et focalisable, `scope="col"`, ligne du lecteur en `aria-current`. **Podium** : deuxième, premier, troisième à l'écran ; premier, deuxième, troisième dans le DOM.
- **Vides et échecs** (`Empty`, `ReadError`, `LoadError`) : une phrase en titre focalisable, une action. Une lecture en échec, ou un 2xx illisible, dit ce qui manque et propose « Réessayer » ; jamais « 0 ».
- **Jauges** (`Bar`, `.dial`) : décoratives, le texte voisin dit le chiffre.

### Navigation (R§2.2, R§6.3 ; écarts E1 à E6 et E9)
- **Barre latérale** (`Sidebar`, dès `md`) : `nav[aria-label="Navigation principale"].hidden.w-64.md:flex`, quatre groupes nommés par leur intertitre (`.nav-group`, qui n'est pas un titre) : « Jouer » (Paquets, Collection, Bataille), « Échanger » (Échanges, Marché, Toutes les cartes), « Progresser » (Succès, Classement), « Communauté » (Amis, Messages, Guilde). L'ordre et les titres viennent de `components/shell/nav.ts`.
- **Lien** (contrat) : `a.flex.items-center.gap-3.px-4.py-3.rounded-xl.text-sm.font-medium`, icône lucide puis texte exact ; actif : `aria-current="page"`, `bg-[var(--color-accent)]/10 text-[var(--color-accent)]` et un point accent. 44 px de haut, 40 px en fenêtre basse (`short`, 760 px au plus).
- **Pied** (`SideFoot`) : l'avatar et le pseudo, couverts par le lien « Profil », la roue « Paramètres », puis le solde, qui ouvre la boutique. Avec les onze liens des familles, 13 liens en tout.
- **Cloche et logo** : une seule instance, en haut de la barre latérale au bureau, dans l'en-tête au téléphone. La cloche garde le nom figé « Notifications », son badge est un frère du bouton (« 9+ » dès 10, rien à 0) et son compte passe par `aria-describedby`. Au bureau, le panneau s'ancre sous elle ; au téléphone, c'est une feuille.
- **Barre basse** (`BottomBar`, téléphone) : cinq onglets, « Paquets », « Collection », « Bataille », « Échanges », « Marché », icône dans une pastille de 52 × 30 px au-dessus d'un libellé de 11 px.
- **Menu d'avatar** (`AvatarMenu`, téléphone) : `<dialog>` natif en feuille basse, ouvert par l'avatar de l'en-tête : profil, solde et « Boutique », les six autres pages rangées par famille, « Paramètres », « Se déconnecter ». Échap, « Fermer le menu » ou un lien la ferment, le focus revient à l'avatar. Une pastille sur l'avatar dit qu'un succès, un message ou une demande d'ami attend ; sa description les compte.
- **Compteurs** (`NavCount`) : paquets disponibles (nombre exact), cartes nouvelles, batailles où c'est à moi de jouer, offres reçues, succès à réclamer (en or), demandes d'ami, messages non lus. Badge frère du lien, `aria-hidden`, doublé d'une phrase `sr-only` ; « 9+ » dès 10. Une lecture en échec n'en montre aucun.

### Modale de carte (R§6.5)
Feuille plein écran au téléphone, où la carte précède son texte ; deux colonnes dès `md`. Voile `fixed inset-0 z-50 bg-black/70 backdrop-blur-sm`, puis `div.card-frame.relative.w-full.animate-fade-in-up.p-6.pt-14.sm:pt-6.max-w-2xl.max-h-[90vh].overflow-y-auto`. Contrairement à l'original : `role="dialog"`, piège de focus, fermeture par Échap ou clic sur le voile, focus rendu à l'élément d'origine, bouton `aria-label="Fermer"` (D§8.6). Primitive : `components/ui/Modal.tsx` ; elle écoute Échap et Tab sur `document` (un enfant garde Échap par `preventDefault`) et ramène le focus dans le panneau s'il tombe sur `body`. Un bouton d'action en cours n'est jamais `disabled` (le navigateur poserait le focus sur `body`) : `aria-disabled` et une garde.
- **Titre** `h2` (Rubik, 1,25 rem) et libellé de rareté dans la couleur de la rareté (≥ 6,2:1 sur le panneau), suivi de « · Brillante » si besoin.
- **Onglets** `[role=tablist][aria-label="Vue de la carte"]` : contrôle segmenté sur la surface claire ; l'onglet actif est plein émeraude (encre d'émeraude). Flèches, Début et Fin changent d'onglet. Pastille PRO `bg-violet-500/20 text-violet-300` (`ProBadge`) ; sur l'onglet Marché actif, son fond devient l'encre d'émeraude (le violet sur émeraude ferait 1,2:1).
- **Étiquettes** : titre de section « ÉTIQUETTES » (`text-xs`, `/60`, espacé), puces « #nom » de 32 px (règle de l'encre automatique, tronquées à la largeur de la colonne) dont la croix de retrait est une cible de 44 px (`::after`, lignes espacées de 12 px pour que les cibles ne se chevauchent pas), puis le champ `combobox` de 44 px au contour blanc cassé à 40 % (≥ 3:1). Sa liste s'ouvre à la frappe, aux flèches ou au clic, jamais sur un simple focus ; elle se pose sous le champ, sur la surface claire, avec des options de 44 px hors tabulation (le clavier passe par `aria-activedescendant`), et l'option active prend l'émeraude à 15 % et le texte émeraude clair.
- **Stats** : deux `card-frame` `p-3`, icône, libellé `/60`, la valeur en `text-2xl` gras (`text-red-400` et `text-blue-400`), puis ce qu'elle mesure (« longueur de l'article », « qualité de l'article »).
- **Méta** `text-xs /60` : « Q-Score : 51.24 » (deux décimales et un point, comme l'original, R19), « Exemplaires : N » (copie possédée), « Vues (30j) : 6 974 », le lien Wikipédia en émeraude clair, la ligne de licence et le crédit de l'image Commons.
- **Actions**, dans un pied séparé par un filet : « Mettre aux enchères » (accent doux), qui ouvre la boîte de vente sous la fiche, et « Défausser » bordé, pièce et « +1 », qui demande confirmation dans la fiche (« Tu gagneras 1 wikibidou. Action irréversible. »), le focus sur « Annuler ». Carte du catalogue : « Ajouter à ma liste de souhaits » en accent doux, puis « Retirer de ma liste de souhaits » bordé, avec l'icône `bookmark-check` en émeraude.

### Paquets (/pulls, R§2.2 et D§8.5 ; écarts E8 et E18)
- **Scène du paquet** (`Pedestal` et `FloatingPack` de `components/packs/Pedestal.tsx`, dans `.pack-stage`) : notre paquet dessiné (`PackArt` : feuille nacrée, pièces de puzzle aux couleurs des raretés, mot-marque de la marque configurée), incliné, flottant au-dessus d'un socle lumineux. Reflet, flottement et tremblement (pendant l'ouverture) seulement avec mouvement. À stock vide, la scène s'assombrit. En haut, le nom du paquet et « Comment ça marche ? ».
- **« Ouvrir »** : le bouton de jeu. Stock vide : `disabled` (contrat), surface claire et texte `/60`. Pendant la requête : « Ouverture… », `aria-disabled`.
- **Stock** : `div.card-frame` « n / 10 », « paquets disponibles », « Prochain dans » et `span.font-mono`, une barre de 10 segments (`[data-stock-bar] > *`, cachée aux lecteurs d'écran) dont le segment en charge avance avec l'horloge du serveur (`lib/clock.ts`). Vide : un bandeau « Plus de paquets disponibles », avec « Voir l'abonnement » pour un joueur sans Pro, et aucun « Recharger » (E18).
- **Colonne** : « Objectifs du jour » (E8 : trois objectifs, leur jauge, « Réclamer », le bonus d'un paquet, la remise à zéro au minuit du joueur), « Paquet PRO du jour » (cadre violet), « Paquets offerts » (caché sans rien à récupérer), « Ton dernier paquet » (vignettes, bilan par rareté).
- **Vérification humaine** : un panneau sous la scène, annoncé en alerte, qui dit ce qui est en pause.

### Révélation et récapitulatif (/pulls, D§8.5 ; écarts E7 et E19)
- **Scène** (`PackOpening`) : le compteur « Carte **n** / N », le nom de la rareté dans sa couleur et les vues du mois **au-dessus** de la carte ; « Nouvelle » en ruban. Le texte lu, `Carte k / n : <titre>, <Rareté>[, Brillante][, Nouvelle]`, est un sélecteur : il ne change pas.
- **Retournement** : la carte `lg` arrive de dos et se retourne en 3D (`animate-card-flip`, 180°) ; retard et durée croissent avec le palier (0 et 0,55 s pour C ; 0,5 et 1 s pour L). `div.animate-card-flip.relative.touch-none.cursor-grab` se balaie au pointeur (80 px) et aux flèches.
- **Aura « brume »** (`PALIERS` de `lib/aura.ts`, mêmes valeurs dans `app/aura.css`, tenues égales par `lib/aura.test.ts`). Elle est derrière la carte, hors de l'élément qui tourne ; chaque palier ajoute à celui d'avant :

  | Palier | Ce qui s'ajoute |
  |---|---|
  | C | le halo seul |
  | PC | une nappe de brume |
  | R | une seconde nappe, des éclats fins, le bord irisé |
  | SR | des rayons courts sous la brume, un flash bref à l'impact |
  | UR | des rayons longs, un cœur chaud, la vignette, une onde |
  | L | une seconde couche de rayons, des rayons à travers la brume, un éclair doré sur tout l'écran (`data-cinematic`), le reflet de la carte |

  Au téléphone et au pointeur grossier, brume et rayons sont resserrés, sans la seconde couche ni les rayons dans la brume. Les classes `reveal-glow-{sr|ur|l}` restent posées pour le contrat, sans lumière propre. Seuls `transform` (ou `translate`, `rotate`, `scale`) et `opacity` s'animent ; le grain ne bouge jamais.
- **Variantes** : `scene`, complète, pour la révélation ; `vedette` et `vitrine`, nappes et halo seulement, pour la vitrine d'un profil, l'échelle de l'aide et le héros de l'accueil.
- **Mouvement réduit** : la carte se montre de face, sans rotation (`--card-flip-turn: 0deg`), l'aura est figée à sa pleine lumière ; ni flash, ni onde, ni éclair, ni rayons qui tournent.
- **Commandes** : « Suivante » (bouton de jeu, nom accessible « Carte suivante »), « Encore N cartes » en texte dessous ; sur la dernière carte, le même bouton devient « Continuer » et garde le focus. Bouton rond « Carte précédente » (48 px, `disabled` sur la première). Rangée des cartes du paquet, « Aller à la carte N », de dos tant qu'elles n'ont pas été vues.
- **Récapitulatif** (région « Récapitulatif », titre visible « Ton paquet », focalisé) : les cartes de front, « doublon » ou « Nouvelle », le bilan par rareté, puis « Ouvrir un autre paquet » et la ligne de stock, « Voir dans la collection », et « Retour aux paquets », discret.
- **Sons** (`lib/sounds.ts`) : les nôtres, synthétisés en WebAudio (déchirure, retournement calé sur l'impact, arpège d'une L) ; muets si le joueur les a coupés ou tant que ses préférences ne sont pas lues.
- **Textures** (`public/textures/brume.webp`, `grain.webp`) : bruit procédural calculé par nous et cuit hors du dépôt, sans image source ; aucune œuvre d'un tiers, aucune image générée par IA.

### Écrans du jeu : règles communes
Règles communes à tous les écrans : aucun `id` fixe neuf (`useId`), cibles de 44 px, `aria-disabled` et une garde, `data-ready` une fois les lectures faites, nombres par `formatInt`, texte libre en `wrap-anywhere`, pseudo encodé dans une URL. **Le focus ne tombe jamais sur `body`** : quand le contrôle focalisé disparaît, il passe au contrôle de même rôle qui prend sa place, sinon au titre ou à l'état vide ; la cible de chaque cas est commentée dans le composant et tenue par les E2E. Une lecture en échec dit ce qui manque et propose « Réessayer » ; une écriture sans verdict dit « L'action n'a pas été confirmée : elle a peut-être eu lieu. » et relit.

### Collection (/collection, R§2.2)
- **Bandeau bilan** (`CollectionProgress`) : nombre de cartes et de cartes différentes, « Vers le prochain succès » (six anneaux `.dial`, teinte de la rareté ou accent), « Dernières obtenues » (cinq vignettes). Le solde vit dans la coquille.
- **Barre d'outils** (sur le graphite, jamais dans un panneau) : recherche `input[placeholder="Rechercher par titre ou catégorie..."]` qui prend le focus au chargement (contrat), « Toutes les étiquettes », tri « Trier les cartes », « Sélectionner » (plein émeraude quand le mode est actif) ; puis la bascule « Nouvelles · n », les raretés et « Page x sur y ». Contours blanc cassé à 40 % (≥ 3:1).
- **Pastilles de rareté** (`RarityChips`) : codes L…C dans leur couleur, avec le style inline d'origine `background-color: var(--color-rarity-x)30; color: var(--color-rarity-x)` (inerte, comme la lueur du badge). Pressée, un contour et une teinte de 20 % de sa couleur. Un filtre posé, les autres passent à 80 % d'opacité et non à l'`opacity-50` d'origine : le rose SR y tomberait à 2,5:1.
- **Grille** `div.flex.flex-wrap.justify-center.gap-3`, chaque carte dans `div.relative.isolate.group` ; rubans « Nouvelle » et « En échange ». En mode sélection, toute la tuile coche ; une carte offerte dans un échange s'éteint.
- **Barre de sélection**, collée en bas : nombre retenu (annoncé poliment), « Tout sélectionner », « Appliquer une étiquette », « Retirer l'étiquette », « Défausser » et son gain. La sélection survit aux pages, pas aux filtres, au tri ni à la recherche. Chaque action passe par une modale ; les toasts montent au-dessus de la barre.
- **Pagination** : « ← Précédent », « Page n / m », « Suivant → » en bas ; en haut, un texte sans bouton.
- **Vides** : « Ta collection est vide » sous un éventail de dos de carte ; « Aucune carte ne correspond à ces filtres. » et « Effacer les filtres ».

### Catalogue (/global-collection, R§2.2)
- **En-tête** : h1 « Collection Globale », puis « Toutes les cartes existantes dans le jeu ».
- **Bandeau** `card-frame` : « N cartes au total », et par rareté son nombre et « n à toi ». En liste de souhaits et en « Pas encore à moi », ce que compte la vue ; pendant une recherche, le texte figé « Recherche active : pas de décompte par rareté ni de total exact ».
- **Barre d'outils** : « Rechercher une carte… » (2 caractères au moins) et « Rechercher », tri, raretés, bascules « Liste de souhaits » et « Pas encore à moi », page. Au téléphone, « Rechercher » et le tri deviennent des icônes.
- **Grille** : cartes en enfants directs, **sans enveloppe** (contrat) ; signet et pastille « ami possède » sont dans la carte. Pagination de la collection ; pendant une recherche, le total est inconnu : « Page n » seul.
- **Fiche** : la modale de carte, sans vente ni défausse, avec « Ajouter à ma liste de souhaits ».

### Paramètres (/settings, R§2.2, jamais capturée ; écart E11)
- **Sommaire** : liste collée à gauche dès `lg`, onglets soulignés qui défilent seuls dessous ; les ancres passent par l'historique de Next (`AnchorLink`), la section courante en `aria-current`.
- **Sections**, chacune un panneau avec sa lecture, son échec et ses enregistrements ; une section en échec ne bloque pas les autres :
  - **Profil** : avatar (« Choisir ton avatar »), pseudo (vérifié au départ du champ ; un changement par période), « À propos » (280 caractères), « Voir comme les autres » ;
  - **Compte** : adresse courriel, « Vérifiée », « Modifier » (liens de confirmation, l'adresse ne change qu'à leur ouverture) ; mot de passe ; « Un seul compte par personne » ;
  - **Notifications** : l'état de cet appareil en `role="status"` et « Activer sur cet appareil » ou « Désactiver sur cet appareil » ; sept familles en opt-in, valables pour tous les appareils ;
  - **Préférences** : « Masquer les images sensibles », « Sons », « Réduire les animations », « Profil public », « Masquer ma présence » ; des cases natives dessinées en interrupteurs, enregistrées une à une ; un refus remet la case comme avant ;
  - **Abonnement** (voir « Boutique et abonnement »), **Contact** (un message au staff) ;
  - **Déconnexion et compte** : « Se déconnecter », « Mes données », « Supprimer mon compte ».
- **« Réduire les animations »** pose `html.reduce-motion`, qui vaut `prefers-reduced-motion: reduce` partout.

### Marché (/marketplace, R§2.2)
- **En-tête** : h1 « Marché », sa phrase, les wikibidous disponibles et réservés, « Vendre une carte » (vers la Collection).
- **Onglets** `[role=tablist][aria-label="Vues du marché"]`, l'actif en `border-b-2 border-amber-500 text-amber-600` (contrat, ≥ 4,5:1) : « Parcourir », « Mes ventes » (n / max), « Mes enchères » (en alerte quand je suis surenchéri), « Gagnées », « Historique ». Un seul monté.
- **Tuile** (`AuctionTile`, contrat) : `div#marketplace-auction-<uuid> > a.card-frame.block.p-3`, aucun contrôle dans le lien. Carte en taille grille, face figée à la mise en vente ; ruban « En tête », « Surenchéri » ou « Gagnée » ; « Mise de départ » ou « Mise actuelle », « Durée », « Ta mise », « Vendu par X » (`p.truncate`). Une enchère terminée passe en ligne, avec le même id.
- **Compte à rebours** (`Countdown`) : `time[datetime].text-amber-600.tabular-nums`, « 3m 18s », « 1h 02m 05s », sur l'horloge du serveur ; « Terminée » une fois échue.
- **Mes ventes** : « 2 / 5 ventes en cours », un segment par vente possible, rouges au plafond avec le refus du serveur dit à l'avance ; les emplacements libres sont des liens vers la Collection.
- **Détail** (`/marketplace/[id]`, aucun `id` d'élément) : « Retour au marché », h1 au titre de la carte, « Liste de souhaits » et « Analyse du marché » en icônes ; la carte (en grand au bureau ; au téléphone, en petit, agrandie dans une feuille) ; vendeur ; bandeau d'état (`Notice`) ; mise et durée en chiffres clés ; « Montant de la mise » prérempli au minimum, « Miser », ce qui restera du solde et l'anti-snipe ; « Historique des mises ». Le vendeur y voit « Baisser le prix » et « Retirer la vente », avec leur condition.
- **Boîte de vente** (`SellBox`, modale de carte) : « Mise de départ », « Durée » en six boutons, l'heure de fin, « Marché · <rareté> », le quota de ventes, « Lancer l'enchère ».
- **Analyse du marché** (`MarketPanel`) : prix moyen par rareté ; « Ventes récentes » réservées à Pro.
- **Relecture** : toutes les 15 s, onglet visible. « Auction not found » reste en anglais : c'est la chaîne du contrat (D§8.2).

### Échanges (/trades, R§2.2 et M4-15 ; écarts E15 et E17)
- **Liste** : onglets `[role=tablist][aria-label="Vues des échanges"]` « Reçues » (en alerte), « Envoyées », « Historique » ; à droite, « Proposer à un ami ».
- **Offre** (`TradeCard`, contrat) : `div.card-frame.p-4 > button[aria-label="Voir le détail de l'échange"]` ; dedans, « De {pseudo} », le statut coloré (« · En attente » `amber-600`, « · Accepté » `green-400`, « · Refusé » `red-400`, « · Contre-offre » `sky-400`, « · Annulé » et « · Expiré » à `/60`), un `time[datetime]` à la date relative, puis « {pseudo} offre » et « En échange de », avec « tu reçois » ou « tu donnes », vignettes, puces et montant. Une description `sr-only` distingue les offres. « Accepter », « Refuser », « Contre-offre », « Annuler » et « Message à X » sont des voisins du bouton, jamais dedans.
- **Puces** (`ItemChips`) : `span[title=<titre complet>]` « SR · <20 premiers caractères>… » sur fond `var(--color-rarity-<r>)22`.
- **Détail** (`/trades/[id]`) : le face-à-face (`scene`, deux cartes par côté au plus de front), « Tu en as 1 : ta seule copie », l'avertissement de verrou, puis « Accepter l'échange » en bouton de jeu ; « Avec X » et les deux derniers messages à côté.
- **Composer** (`/trades/new?with=<id>`, `&parent=<id>` pour une contre-offre) : l'ami choisi dans une liste, « Tu demandes » et « Tu offres » côte à côte (en onglets au téléphone), filtre, 12 cartes par page (`Pagination`, E15), quantité d'une pile, wikibidous et reste du solde ; au pied collé, « Récapitulatif » et l'envoi.

### Amis (/friends, R§2.2 ; écart E16)
- Onglets « Mes amis » (« En ligne », puis « Hors ligne ») et « Demandes » (reçues, envoyées) ; à droite, « Ajouter un ami » (`input#friend-list-search`, contrat, 2 caractères au moins, chaque joueur trouvé avec sa relation) et « Défis du jour ».
- Sur une ligne, « Message » et « Échanger » ; « Voir le profil », « Défier », « Retirer de mes amis » dans un menu « … » (`role="menu"`). Le retrait demande confirmation et dit ce qu'il coupe.

### Profils (/profile, /profile/[username], R§2.2 ; écart E11)
Écrans jamais capturés (M4b-24) : aucun sélecteur du contrat ne les vise, sauf l'avatar enfant direct du cadre (`main .card-frame > img`).
- **Le sien** (`/profile`, h1 « Profil ») : une vue. Héros (avatar, pseudo, guilde, visibilité, bio, rang de la semaine), vitrine sur son aura, statistiques, succès récents avec « Réclamer ». « Modifier le profil » mène à `/settings`, « Voir comme les autres » à son profil public.
- **« Ma vitrine »** : quatre emplacements et ses cartes dans une boîte `wide` ; un brouillon, enregistré en une écriture. Une carte partie entre-temps est nommée et quitte le brouillon.
- **Celui d'un autre** (h1 au pseudo) : « Signaler » en tête, héros avec PRO, guilde et présence, actions selon la relation ; onglets « Vitrine » et « Collection » (en lecture, 50 par page). Les succès récents d'un autre sont datés au jour.
- **Profil privé** : avatar et pseudo, « Ce profil est réservé aux amis. », les actions d'amitié et « Signaler ». **Pseudo inconnu** : « Joueur introuvable », « Chercher un joueur ».
- **Signaler** (`ReportModal`) : trois motifs en tuiles radio, détails (500 caractères) ; un signalement déjà fait se modifie.
- **Avatar** : une carte illustrée de sa collection (`CardPicker`), miniature Commons en lien direct ; une copie sans image reste visible, « Sans image ». Ni auteur ni licence à côté (écart D§3.4, M7).

### Messages (/dms, R§2.2)
- Un panneau à la hauteur de la fenêtre : les conversations, puis le fil ; au téléphone, l'une ou l'autre, bord à bord. Non-lues en gras avec leur nombre, l'ouverte cerclée d'émeraude. Sans conversation, les amis à qui écrire.
- **Fil** (`Thread`, partagé avec le chat de guilde) : en-tête (pseudo, présence, « Échanger », « Défier »), pastilles de l'échange ou de la bataille en cours, `div[role="log"]`, séparateurs de jour et « nouveaux messages ». Le fil privé défile dans son conteneur ; au chat de guilde, c'est `main`.
- **Saisie** : Entrée envoie, Maj+Entrée va à la ligne, une composition IME n'envoie rien ; compteur « n / 2 000 ». Un refus garde le texte ; une issue incertaine rejoue la réponse stockée au lieu d'écrire deux fois. Hors amis, la saisie laisse place à la demande d'ami et l'historique reste lisible.

### Notifications (cloche et push)
- **Panneau** : les 50 dernières, icône et teinte par famille, vignette de la carte, non lues marquées d'un point et surlignées, « Marquer comme lu », « Tout marquer comme lu ». Une seule relecture partagée, toutes les 30 s.
- **Notification système** (`public/sw.js`, sans gestionnaire `fetch`) : la marque configurée en titre, le texte de la cloche, jamais le contenu d'un message. Le clic met au premier plan l'onglet déjà sur l'adresse, sinon en ouvre un ; une adresse d'une autre origine devient `/`.

### Batailles (/battle, /battle/[id], D§7.7 et R§3.9 ; écarts E13 et E14)
Écrans jamais capturés (R:736) : aucun sélecteur du contrat ne les vise. Chaque chiffre de règle vient de `wm.config`.
- **Lobby** : « En cours » et « Terminées ». La bataille où c'est à moi de jouer est mise en scène (`Versus` : deux camps en miroir, PV en `role="meter"`, médaillon VS, un point par tour) ; les autres en lignes. À droite, « Défis du jour » (quota, « Défier un ami ») et « Récompenses ».
- **Défi** : une boîte pour choisir l'ami et lire la suite ; un défi reçu ouvre la sienne, « Accepter le défi » ou « Refuser ».
- **Arène** : « Retour aux batailles », h1 « Contre {pseudo} », aide et « Abandonner » en tête, le face-à-face, puis l'écran du moment :
  - choix des cartes (`DeckSlots`) : la grille de sa collection à cocher, filtre et tri ; au pied collé, les trois cartes, les PV du deck, « Valider mon deck » ;
  - attaque : une radio par carte pas encore jouée, avec son ATK, le coût d'une erreur et ses vues ; « Attaquer avec {titre} » ;
  - quiz (`QuizForm`) : une question à la fois, sans minuteur, quatre tuiles A à D sur des radios natives, « Valider ma réponse », puis la bonne et la mauvaise tuile, la source de la réponse et le bilan du tour ; titre et licence de l'article en liens (C21), aucune modale de carte (M5a-10) ;
  - fin : « Victoire ! » ou « Défaite », la part de PV de chacun, les gains, « Revanche », « Retour aux batailles ».
- **Déroulé** : `div[role="log"]`, une phrase par tour.
- **Relecture** : l'arène toutes les 3 s, le lobby toutes les 15 s, onglet visible.

### Guilde (/guild, D§7.8 et R§3.10)
Écran jamais capturé (R:131, R:135, R:136) : tous les textes sont inférés, sauf « Entraide de la semaine » (R:627). Aucun sélecteur du contrat ne le vise (R:736).
- **Sans guilde** (`NoGuild`) : invitations reçues, « Créer une guilde », et à droite les guildes de la semaine.
- **Membre** : héros (blason, nom, chef, membres, rang et points de la semaine), saison et sa fin en tête (`SeasonBadge`), puis les onglets « Chat », « Entraide », « Membres », « Classement ».
  - « Chat » : le fil de la guilde (1 000 caractères, « n en ligne ») ; à côté, les points de la semaine et « Inviter un ami » ; dessous, l'entraide en bref ;
  - « Entraide » : ma demande (une à la fois, « Choisir une carte à demander »), celles des autres et ce que j'en possède, « Donner » avec sa raison quand il est inactif, les donneurs de la semaine ;
  - « Membres » : rang, présence, date d'entrée, victoires, wikibidous, karma, points ; le chef nomme son successeur ou exclut. Au téléphone, les chiffres passent sous le pseudo et les actions deviennent des icônes. « Quitter la guilde » dans le panneau « Rôles » ;
  - « Classement » : la table des guildes de la semaine.
- **Perte de la guilde** : le toast « Tu ne fais plus partie de cette guilde. » et la vue sans guilde.

### Succès (/achievements, D§7.10 et R§3.8 ; écart E12)
Écran jamais capturé (R:131, R:135, R:136) : les cinq catégories et les titres des 12 succès connus viennent de R:630 ; les 39 autres titres, les descriptions de seuils et les textes sont inférés (G8).
- **Bilan** : « n / 51 succès débloqués », les wikibidous gagnés, le succès à réclamer mis en avant.
- **Catégories** : un panneau chacune, en deux colonnes CSS (le DOM garde leur ordre), une ligne par succès : icône, titre, but, jauge « n / cible », récompense.
- **États, dits en texte** (jamais par la couleur seule) : « Pas encore atteint », « Réclamer » (la ligne en émeraude), « Réclamé le {date} ». Pas de « Tout réclamer ».
- **Vérification discrète** : un `POST /api/achievements/check` au plus toutes les 5 minutes et par onglet, lancé par la coquille.

### Classement (/leaderboard, D§7.10 et D§7.8)
Écran jamais capturé (R:131, R:135, R:136) : textes inférés.
- **Joueurs** : bascules « Classer par » (« Victoires », « Collection », « Légendaires ») et « Période » (« Cette semaine », dès le lundi 0 h UTC, et « Depuis toujours »), « Ta position », podium, puis la table entière.
- **Guildes** : saison et fin, podium de la semaine, table (batailles, enchères, total), « Ta guilde » (points, ta part, l'écart avec la guilde de devant). Relu à la bascule du lundi, au plus une fois par 5 s.
- « Ta position » et « Ta guilde » viennent d'abord dans le DOM, à droite dès 1 180 px.

### Administration (/admin, D§7.12, M6a)
Écrans jamais capturés (R:897 ; D:1099 laisse la mise en page de l'admin au builder) : tous les textes sont inférés (A15). Mêmes règles de la maison que « Guilde » (un `PageHeader` par page : `ShieldCheck` au tableau de bord, `Flag`, `Users`, `Layers`, `Shield`, `ScrollText`, `Activity` ensuite ; aucun id fixe hors ceux de `useId()`, cibles de 44 px, `aria-disabled` et une garde, jamais `disabled`, `data-ready`, nombres par `formatInt`, texte libre en `wrap-anywhere`, messages en `whitespace-pre-wrap`, pseudo encodé dans tout lien).
- **Garde** : `app/(game)/admin/**` sous la coquille de jeu (en-tête, pied, nav à 13 entrées, G13), sans le dessin « jeu » : tables et tuiles simples ; `layout.tsx` attend `staffRole()` (`lib/staff.ts` : cookie vérifié, puis `wm.staff_me` en SQL, en cache par requête) sous un `Suspense` « Chargement de l'administration », et rend `notFound()` sans session, sans rôle, ou pour un membre du staff suspendu ou banni (G4). Le titre de chaque page passe par `generateMetadata` (`adminTitle`) : posé seulement pour le staff, il ne fuit jamais à un non-staff. Les pages sont des composants client qui lisent `/api/admin/**`, où le rôle est revérifié en SQL.
- **Lien d'entrée** : « Administration » dans le pied de page, après les liens légaux, pour le staff seulement (`StaffLink`, une lecture de `/api/admin/me` par montage ; une erreur ne montre rien).
- **Sous-menu** : `nav[aria-label="Administration"]` sans la classe `hidden` (hors du compte des 13 liens) : « Tableau de bord », « Signalements », « Joueurs », « Cartes », « Guildes », « Journal », « Santé », des liens de 44 px bordés, l'actif bordé d'accent sur surface claire avec `aria-current="page"` ; dessous, « Rôle : administrateur » ou « Rôle : modérateur » à `/70`.
- **Tableau de bord** (`/admin`) : h1 « Administration », une grille de tuiles `card-frame` (un nombre en `text-3xl` gras, puis un lien) : « Signalements à traiter », « Images signalées », « Images masquées d'office », « Sanctions actives », « Cartes retirées », et « Suppressions GoTrue en attente » seulement s'il y en a (avec « Resynchroniser depuis la fiche du joueur ») ; puis la `section` « Santé » (`wm.health()`) : « Retard du règlement », « Ventes en retard », « Retard des notifications », « File de quiz », « aucune » et « aucun » sans vente ni notification en retard, « non mesuré » quand la valeur manque (dont les ventes, si le règlement n'a pas pu être lu), « à l'instant » pour un retard négatif (`HealthSection`, partagée avec `/admin/health`) ; enfin la file « Messages de contact ». Une lecture à l'affichage, aucun poll.
- **Tables** : `DataTable` (dessin `table`, celui d'origine) : `caption` cachée et focalisable, en-têtes `scope="col"`, ligne du lecteur en `aria-current`, aucun tri. Elle sert les sanctions de la fiche d'un joueur, les cartes retirées, le journal et le classement.
- **Signalements** (`/admin/reports`) : onglets `[role=tablist][aria-label="Files de signalements"]` « Joueurs » et « Images », comme aux échanges. Joueurs : « À traiter » et « Traités », chaque signalement avec « Marquer traité », « Classer sans suite », « Lire les messages » (modale « Messages entre {a} et {b} », « Cette lecture est enregistrée au journal avec ton motif. ») et « Sanctionner » ; un compte supprimé s'y lit « Joueur supprimé ». Images : la carte en taille grille, « {n} signalement(s) », « Visible » ou « Masquée » (« · Sensible »), et « Garder l'image », « Masquer l'image », « Marquer sensible ». Une image masquée d'office montre l'emblème (un « Voir l'image » pour le staff est à décider, `docs/suivi.md`). Vides : « Aucun signalement à traiter. », « Aucun signalement traité. », « Aucune image signalée. ».
- **Joueurs** (`/admin/users`) : « Rechercher un joueur » (2 caractères au moins : « Tape au moins 2 caractères. »), « Résultats », « Aucun joueur trouvé. » ; la fiche : inscription, « Profil public » ou « Profil privé », guilde, rôle staff, « Signalements déposés : {n} », « Signalements reçus : {n} », « Compte supprimé » pour une pierre tombale ; actions « Sanctionner », « Rouvrir le check » et, pour un administrateur, « Resynchroniser la session » (la phrase « La session GoTrue n'a pas pu être mise à jour : resynchronise-la. » seulement après un échec ou une suppression GoTrue en attente) ; table « Sanctions de {pseudo} » (« Type », « Motif », « Début », « Fin », « État » : « Active », « À venir », « Échue » ou « Levée le {date} », et « Action » : « Lever »), « Aucune sanction. ».
- **Cartes** (`/admin/cards` ; retrait, remise et banque effacée pour les administrateurs) : « Choisir une carte » (le `CatalogPicker` de `/guild`, titre en paramètre), la fiche avec « Image masquée », « Image sensible », « Engagements en cours » aux pluriels accordés (« 1 vente active », « 2 ventes actives », échanges en attente, demandes de guilde, vitrines, avatars), « Masquer l'image » ou « Afficher l'image », « Marquer sensible » ou « Retirer « sensible » », « Retirer la carte » ou « Remettre la carte », « Effacer la banque de quiz » ; section « Cartes retirées » (« Retirée le {date} : {motif} »), « Aucune carte retirée. ».
- **Guildes** (`/admin/guilds`) : « Rechercher une guilde », « Aucune guilde trouvée. » ; la fiche (« Chef : {pseudo} », « Créée le {date} », « Membres », « Membre depuis le {date} »), « Derniers messages » avec « Supprimer » par message, « Demandes ouvertes » avec « Retirer la demande », et, pour un administrateur, « Dissoudre la guilde ».
- **Journal** (`/admin/audit`) : filtres « Type de cible » (`select`, « Tous ») et « Identifiant de cible » (envoyé sur Entrée) ; table « Journal des actions » : « Date », « Membre du staff » (« Système » pour une action sans staff), « Action » (libellés « Sanction », « Sanction levée », « Drapeaux d'image »…), « Cible », « Motif » ; « Aucune action enregistrée. ».
- **Santé** (`/admin/health`, M8) : « Mesures » (celles du tableau de bord, puis « Âge du catalogue » : « {n} jours » depuis le dernier passage ou « aucun passage », et « Taille de la base » en Mo) ; « Argent et cartes » (`wm.check_invariants()`) : « Aucun écart. », ou « {n} écart(s) » en `red-400` et la liste, 50 au plus (nom du contrôle, puis ses valeurs telles quelles), ou « Non mesuré : le calcul a dépassé le délai de la base. » ; table « Tâches planifiées » : « Tâche » (« n° {numéro} » sans nom), « Dernier passage » (« aucun depuis 24 h », ou « heure inconnue » pour un passage dont la connexion n'a pas abouti) et « État », une pastille qui le dit par son texte : « Réussi », « En échec », « En cours », « Inactive », « Sans passage » ; « Aucune tâche planifiée. » ou « Non mesuré : les tâches n'ont pas pu être lues. ». Une lecture à l'affichage, aucun poll.
- **Modales à motif** (`ActionModal`) : h2 de la question (« Retirer cette carte ? », « Lever cette sanction ? »…), une ligne de conséquence (le texte des drapeaux vient de `components/admin/flags.ts`, partagé par `/admin/cards` et `/admin/reports` : « Les avatars qui montrent cette image sont retirés ; les signalements de cette carte sont effacés. » quand un drapeau passe à vrai, sinon « [L'image redevient visible. ]Les signalements de cette carte sont effacés : le compteur repart de zéro. »), le champ « Motif (obligatoire) » (3 à 500 caractères, compteur « {n} / 500 »), le bouton d'action (rouge plein pour une action destructrice) en `aria-disabled` tant que le motif manque, et « Annuler » bordé ; un envoi à la fois (ni Échap ni « Annuler » pendant la requête) ; un refus ou une issue incertaine en alerte `red-400` dans la modale. « Sanctionner {pseudo} » ajoute un `fieldset` « Type » (« Avertissement », « Restriction », et pour un administrateur « Suspension », « Bannissement ») et, pour une restriction ou une suspension, « Fin » (`datetime-local`, un an au plus) ; sa conséquence change avec le type. **Dissolution d'une guilde** : en plus du motif, « Cette action est irréversible. » et le champ « Tape le nom de la guilde pour confirmer » ; « Dissoudre la guilde » reste en `aria-disabled` tant que le nom tapé (rogné) n'est pas exactement celui de la guilde (ajout de l'implémenteur, ratifié par le contrôleur : action irréversible).
- **Toasts** : « Sanction enregistrée. », ou, si GoTrue n'a pas suivi, « Sanction enregistrée — la synchronisation du compte est à relancer depuis la fiche du joueur. » (administrateur) ou « … — un administrateur doit relancer la synchronisation du compte depuis la fiche du joueur. » (modérateur) ; « Sanction levée. », « Session resynchronisée. », « Check rouvert. », « Signalement mis à jour. », « Image mise à jour. », « Carte remise. », « Banque de quiz effacée. », « Guilde dissoute. », « Message supprimé. », « Demande retirée. ».
- **Côté joueur** : « Signaler l'image » (R:721) dans la modale d'une carte qui a une image non masquée, bouton à `aria-pressed` ; toasts « Image signalée. L'équipe va la vérifier. » et « Signalement retiré. ».

### Données et suppression du compte (/settings, D:364-366, M6a)
Section « Déconnexion et compte » ; textes inférés.
- **« Mes données »** : « Télécharger mes données », « Préparation de l'export… » dans un `role="status"`, puis le fichier JSON. Un second essai dans les 10 minutes reçoit le refus du serveur.
- **« Supprimer mon compte »** : un encart rouge qui liste les conséquences (accès, ventes, mises, échanges, batailles, guilde, messages gardés sous « Joueur supprimé », abonnement résilié sans remboursement).
- **« Supprimer ton compte ? »** : « Tape ton pseudo pour confirmer » (comparé sans la casse ; aucune réauthentification, G1 point d), « Supprimer définitivement » en `aria-disabled` tant qu'il ne correspond pas. Réussie, la page part vers `/login`.

### Boutique et abonnement (modale, en-tête, /settings, /admin, D§7.11 et M6b)
Écrans jamais capturés (R:897, D:741) : tous les textes sont inférés. Mêmes règles de la maison que « Batailles » (aucun id fixe hors ceux de `useId()`, cibles de 44 px, `aria-disabled` et une garde, jamais `disabled`, `data-ready`, nombres par `formatInt`, 360 px sans défilement horizontal, focus jamais sur `body`). Le paiement se fait sur la page hébergée de Stripe, en mode test : le jeu n'affiche jamais un numéro de carte.
- **Solde et pastille PRO** (`Balance`, `ProBadge`) : dans l'en-tête au téléphone, au pied de la barre latérale au bureau, une seule instance visible ; `WCoin` et nombre en chiffres tabulaires, « 0 wikibidou », « 1 wikibidou », « 2 wikibidous ». C'est un bouton (`title="Ouvrir la boutique"`, `aria-haspopup="dialog"`) qui ouvre la boutique. La pastille « PRO » (icône `sparkles`, violet 300 sur violet 500 à 20 %, `Badge` de ton `pro`) est hors du bouton, pour un joueur Pro ou VIP : à côté du pseudo au bureau, à côté du solde dès `sm`, dans le menu d'avatar au-dessous. Après une relecture ratée, le solde devient un tiret (« Solde indisponible » pour les lecteurs d'écran), relu à la navigation suivante.
- **Palette violette** : le violet est la couleur de Pro (pastille, « Paquet PRO du jour », carte de l'offre) ; le bloc de l'offre a un liseré et un halo violets sur un dégradé sombre, la pastille inactive est `bg-violet-500/20 text-violet-300` (active, dans l'onglet « Marché » de la modale de carte : fond d'encre d'accent, `violet-300`). « S'abonner » est le bouton de jeu en violet (`proCta`). Le bandeau de maintenance est bordé d'ambre (`amber-400/40`), les erreurs en `red-400`.
- **Modale « Boutique »** (`ShopDialog` : `SheetDialog`, solde à côté du titre, « Fermer la boutique ») : h2 « Boutique », puis `ShopOffers` :
  - maintenance : « La boutique est fermée pendant la maintenance. » dans un `role="status"` bordé d'ambre, et les boutons d'achat en `aria-disabled` ;
  - **Abonnement Pro** (carte bordée de violet) : h3 « Abonnement Pro » et la pastille, « 9,99 CAD par mois », puis les cinq avantages à coches de D:629 lus de `wm.config`, jamais écrits en dur (« Un paquet toutes les 3 minutes au lieu de toutes les 10 minutes », « Un paquet Pro de 15 cartes chaque jour, sans aucune commune », « 10 ventes en même temps au lieu de 5 », « L'historique détaillé des ventes sur 30 jours », « 10 défis de bataille par jour au lieu de 3 » ; valeurs du banc, lues de `wm.config`), puis « S'abonner » (nom accessible « S'abonner à Pro pour 9,99 CAD par mois ») ; avec un abonnement non terminal (même impayé), « Tu es membre Pro. » (si Pro) et « Gérer mon abonnement » (bordé) à la place ; pour un VIP sans abonnement : « Avantages Pro accordés par l'équipe. » ;
  - **2 500 wikibidous** (tuile à pièce, seule sur sa rangée : pas de recharge de paquets, E18) : h3 avec `WCoin`, « 4,99 CAD, paiement unique », « Acheter » (nom accessible « Acheter 2 500 wikibidous pour 4,99 CAD ») ; un Pro peut l'acheter aussi ;
  - pendant l'envoi : « Redirection vers le paiement… » (ou « Redirection vers Stripe… » pour le Portail) dans un `role="status"`, les deux boutons en `aria-disabled` ; une clé d'idempotence par intention d'achat, gardée tant que l'issue est inconnue ; refus ou échec en alerte `red-400` (« Le paiement n'a pas pu démarrer. », « Le portail de gestion n'a pas pu s'ouvrir. », ou le message du serveur : « Tu as déjà un abonnement Pro : gère-le depuis les paramètres. », « Le paiement est indisponible, réessaie dans un instant. ») ;
  - mentions : « Achat de contenu numérique fourni tout de suite : au paiement, tu renonces à ton droit de rétractation. », le lien « Voir les conditions » (nouvel onglet, `/terms`), « Paiement sécurisé par Stripe. Mode test : aucune carte réelle n'est débitée. » ; aucune promesse de meilleures cotes (D:102) ;
  - états : « Chargement de la boutique… » ; échec : « Impossible de charger la boutique. » et « Réessayer ».
  Le navigateur n'est envoyé que vers `checkout.stripe.com` et `billing.stripe.com` en https (`stripeUrl`) ; au retour par l'historique (page restaurée), l'envoi marqué en cours est remis à zéro.
- **Points d'entrée** (tous ouvrent la même modale) : le solde ; « Boutique » du menu d'avatar ; la bannière de `/pulls` quand le stock est à 0 pour un joueur ni Pro ni VIP (« Avec Pro, un paquet revient toutes les 3 minutes. » et le lien « Voir l'abonnement ») ; « Paquet PRO du jour » (« Réservé aux membres Pro » et « Voir l'abonnement ») ; la ligne « Ventes récentes » de l'analyse du marché quand le détail est réservé ; la ligne du quota de `/battle` quand il est atteint et inférieur au quota Pro ; la section « Abonnement » de `/settings` (« Voir l'abonnement »). Les fonctions verrouillées pour un non-Pro montrent leur lien ; il disparaît pour un Pro ou un VIP.
- **Retour de Checkout** (G33) : Stripe renvoie vers `/pulls?shop=success&session=…` ou `/pulls?shop=cancel`, que la coquille lit au montage. `success` : un toast qui dure, « Paiement reçu, confirmation en cours… », pendant que la coquille relit la boutique toutes les 2 s (30 s au plus) jusqu'à ce que le webhook ait inscrit l'achat (et Pro pour l'abonnement), puis un toast « 2 500 wikibidous crédités. » ou « Bienvenue chez les membres Pro ! » ; passé 30 s : « Ton paiement est en cours de confirmation : il apparaîtra d'ici quelques minutes. ». `cancel` : la boutique se rouvre avec « Paiement annulé : rien n'a été débité. », le focus revient au solde à la fermeture. L'adresse ne crédite rien et `shop` et `session` sont retirés de l'URL.
- **Section « Abonnement » de `/settings`** (`Section` à lecture propre, dans le bloc violet de la boutique, « Chargement de l'abonnement », « Ton abonnement n'a pas pu être chargé. » et « Réessayer ») : une phrase d'état — « Abonnement Pro actif. Prochain renouvellement le 2 décembre 2026. », « Abonnement Pro résilié : tu restes Pro jusqu'au 2 décembre 2026. » (résiliation en fin de période ou `cancel_at`), « Le dernier paiement a échoué : ton abonnement Pro est suspendu. Mets à jour ton moyen de paiement. » (`past_due`, `unpaid`), « Ton abonnement Pro n'est pas actif pour l'instant. » (`incomplete`, `paused`), « Avantages Pro accordés par l'équipe. » (VIP sans abonnement), « Tu n'as pas d'abonnement. » ; « Pro depuis le … » quand un abonnement est vivant ; puis « Voir l'abonnement » (sans abonnement vivant ni VIP) et « Gérer mon abonnement » (bordé, dès qu'un Customer existe) qui ouvre le Portail de Stripe ; « Redirection vers Stripe… » dans un `role="status"`. Relue au retour du Portail (retour au premier plan, page restaurée).
- **Suppression de compte** : la modale ajoute « Ton abonnement Pro sera résilié tout de suite, sans remboursement. » quand un abonnement vivant existe ; si la résiliation chez Stripe échoue, le compte est supprimé quand même et le toast dit « La résiliation de ton abonnement sera terminée par l'équipe. » (5 s avant la redirection vers `/login`).
- **Tuiles et listes de `/admin`** (comme les autres tuiles : un nombre en `text-3xl` gras puis un lien, montrées seulement s'il y en a) : « Litiges Stripe ouverts » → section « Litiges Stripe » (montant en CAD, motif ou « Motif non précisé », date, identifiant du litige et le lien « Voir dans Stripe », vers le Dashboard de test) ; « Résiliations Stripe en attente » → « Comptes supprimés à résilier » (pseudo de la pierre tombale, date, et « Résilier » pour un administrateur, modale à motif, toasts « Abonnement résilié. » / « La résiliation a échoué chez Stripe : réessaie plus tard. ») ; « Achats sur comptes supprimés » → « Paiements reçus après la suppression du compte » (« Ces achats n'ont crédité personne : à examiner dans Stripe. », libellé de l'article, montant, date et session raccourcie, aucun joueur ni bouton). Au-delà de 20 lignes, « Les N plus récents sur M. ».
- **Notifications** (cloche seulement) : « Tu es membre Pro : merci ! », « Ton abonnement Pro est terminé » ou « Ton abonnement Pro est suspendu : mets à jour ton moyen de paiement », « Le paiement de ton abonnement Pro a échoué » (vers `/settings`), « {n} wikibidous crédités » (vers `/collection`).
- **Paquets offerts** (`/pulls`, S:80) : section « Paquets offerts » (icône `gift`) masquée sans rien à récupérer, un bouton « Récupérer {nom} » par paquet spécial actif et « Récupérer le paquet offert » pour une dotation de grâce ; le premier cadeau d'un joueur jamais vérifié passe par la vérification anti-bot comme l'ouverture d'un paquet.

### Pages publiques (/, /login, /signup, /verify-email, /forgot-password, /reset-password, /credits, /gate)
Hors de la coquille de jeu, derrière la porte de démo ; textes en « tu ». Le logo n'y est pas un `h1` : c'est celui de la page qui l'est.
- **Gabarit** (`app/(public)/(site)/layout.tsx`) : en-tête collé (logo, « Se connecter », « Créer un compte » ; un seul des deux au téléphone), pied (liens légaux, crédits, « Un compte par personne »).
- **Accueil** : « Chaque article de Wikipédia est une carte. », trois vraies cartes du catalogue au-dessus du paquet, un tapis de seize cartes qu'un bouton arrête (WCAG 2.2.2), l'échelle des six raretés, les démonstrations du jeu (inertes), l'appel final et, au téléphone, une barre « Créer un compte » collée en bas. Ses chiffres viennent de `wm.public_rules` et du catalogue ; sans la lecture, la phrase se passe du nombre.
- **Accès** : un panneau de formulaire et, au bureau, un aparté illustré (le paquet, trois cartes ou trois dos). Contrat : `form#signup-form`, `#username`, `#email`, `#password`, `#signup-otp-code`. Deux étapes à l'inscription, le compte puis le code reçu ; « Renvoyer le code », « Changer d'adresse ». Le choix du mot de passe suit la confirmation de l'adresse. « Afficher le mot de passe » est une bascule de 44 px.
- **Porte** (`/gate`) et **404** (« Page introuvable », sans la marque dans son titre) : un panneau, une action.

### Pages légales (/terms, /rules, /privacy, D:97-104 et D:1095, M6a)
Prérendues au build ; textes rédigés par l'implémenteur, en « tu » (A11, écart à D:1095), à relire par un humain avant toute ouverture publique.
- **`LegalPage`** (`components/legal/LegalPage.tsx`) : h1 du titre, « Dernière mise à jour : {date} », un `nav[aria-label="Sommaire"]` en pastilles de 44 px, puis un panneau par section (h2 focalisable par l'ancre, `wrap-anywhere`). `/credits` prend le même panneau.
- **Identité de l'éditeur** : éditeur, adresse, directeur de la publication, contact et hébergeur viennent des variables `LEGAL_*` (`lib/legal.ts`, côté serveur seulement), avec le repli visible « à compléter » ; aucune valeur dans le dépôt. Lues au build : une valeur changée dans Vercel demande un redéploiement.
- **Pied de page du jeu** : « Projet indépendant de la Fondation Wikimedia · Crédits · Conditions · Règles · Confidentialité », puis « · Administration » pour le staff. La case des conditions de l'inscription ne change pas de libellé (`TERMS`, `e2e/fixtures.ts`).

### Message bref (toast)
`components/ui/toast.ts` : une pastille sombre à bord accent, pleine largeur au téléphone et 480 px au plus dès `md`, dans une région `role="status"` (`#wm-toasts`) fixée en bas de l'écran, au-dessus de la barre basse au téléphone, centrée sur la colonne de `main` au bureau ; il entre en `motion-safe:animate-fade-in-up` et disparaît après 4 s. Il vit hors de React pour survivre à la modale qui l'émet (« Carte défaussée : +1 wikibidou »).

### Chargement
Spinner `w-8 h-8 border-2 border-[var(--color-accent)] border-t-transparent rounded-full animate-spin`, centré dans `flex-1`.

### Mouvement (transversal)
- **`animate-fade-in-up`** : 450 ms, `--ease-out-expo` (`cubic-bezier(0.16, 1, 0.3, 1)`), montée de 0,5 rem et fondu. Sert aux en-têtes de page et aux boîtes ; `motion-safe:animate-fade-in-up` est disponible.
- **Survol de carte** : `hover:scale-105` en 300 ms.
- **`legendary-shimmer-sheen`** : bande blanche à 35 % qui balaie la carte en 3,6 s, en boucle.
- **`animate-card-flip`** : la carte, arrivée de dos, se retourne (`rotateY(180deg)` sous une perspective de 1 200 px) ; durée et retard du palier. C'est, avec l'aura, le seul moment fort de l'interface (voir « Révélation et récapitulatif »).
- **`animate-reveal-glow`** : 900 ms ; image-clé gardée par son nom pour le contrat.
- **Ce qui s'anime** : `transform`, `translate`, `rotate`, `scale` et `opacity`, rien d'autre ; `lib/aura.test.ts` relit la feuille.
- **`prefers-reduced-motion: reduce`**, ou « Réduire les animations » de `/settings` (`html.reduce-motion`, lu par les variantes `motion-safe` et `motion-reduce`) : `fade-in-up` et `reveal-glow` deviennent un simple fondu, la carte se montre de face (`--fade-in-up-shift: 0`, `--card-flip-turn: 0deg`, `--reveal-glow-from: 1`) ; ni rayons qui tournent, ni flash, ni éclair L, ni paquet qui flotte ou tremble ; aucune boucle infinie ; la carte ne grandit plus au survol (`motion-reduce:hover:scale-100`) ; le balayage des L ne joue pas et la bande reste hors de la carte, pour que rien de statique ne voile le texte.

### Actions réseau, focus et session (transversal)
- **Messages** (`lib/api.ts`) : `userMessage(e, repli)` donne le texte français de nos routes pour un 4xx à corps JSON, et le repli pour une erreur réseau, un ≥ 500 ou un corps non JSON (jamais « Erreur 504 »). Quand `unsure(e)` (aucun verdict du serveur), une action d'argent ou d'inventaire dit qu'elle a peut-être eu lieu et relit le solde, le stock ou la grille.
- **Idempotency-Key** : `apiOnce(keys, intention, …)` garde une clé par intention (la copie pour une défausse, le temps d'une ouverture de la modale ; le chemin sur `/pulls` ; les ids de chaque lot d'une défausse en masse). La clé survit à un échec sans verdict, pour que la relance rejoue la réponse stockée, et disparaît dès qu'une réponse du serveur est lue (2xx au corps lisible, ou 4xx). Les clés des lots ne valent que pour le reste que la dernière défausse a laissé sélectionné ; toute autre sélection repart de clés neuves. Sur `/pulls`, un stock vide oublie la clé d'ouverture.
- **Boutons d'envoi** (`components/auth/Submit.tsx`, vague A) : `disabled` natif seulement avant l'hydratation (le HTML statique ne peut pas envoyer le formulaire), puis `aria-disabled` et une garde au début du `submit`.
- **Modale** : l'élément d'origine est retenu une fois par montage (`opener.current ??= document.activeElement`) ; une modale réaffichée par Activity rend donc le focus à la tuile, pas au lien de navigation cliqué entre-temps.
- **Après un changement d'auth** (connexion, code d'inscription ou de vérification, réinitialisation, déconnexion) : navigation de document (`window.location.replace`), jamais `router.replace`, pour que les pages gardées par Activity et les caches de module (préférences) ne survivent pas à la session.

## Do's and Don'ts

### Do:
- **Do** prendre les couleurs dans les jetons (`var(--color-…)` ou les utilitaires `bg-surface`, `text-accent`…), jamais en hex dans un composant ; seul `app/icon.tsx` les écrit en dur, car Satori ne lit pas le CSS.
- **Do** garder le texte secondaire à `/60` au moins, et vérifier tout nouveau couple de couleurs de texte dans `lib/contrast.test.ts`.
- **Do** donner un contour d'au moins 3:1 aux champs et aux contrôles dont la bordure est le seul repère (WCAG 1.4.11) : `--color-border` est décoratif.
- **Do** reproduire à l'identique les classes et attributs de R§6.4 et R§6.8 ; une classe utilitaire en plus est permise, un renommage jamais.
- **Do** prendre un bouton dans `button.ts`, un champ dans `field.ts`, un cadre dans `panel.ts` ; une classe utile deux fois s'écrit une fois.
- **Do** garder un seul bouton de jeu par écran, et la lumière de l'aura à une carte mise en scène.
- **Do** dire un état en texte ou en icône, jamais par la couleur seule.
- **Do** écrire chaque nouvelle animation pour `prefers-reduced-motion` : un fondu, ou rien.

### Don't:
- **Don't** renommer ni supprimer `card-frame`, `glow-*`, `legendary-shimmer-sheen`, `animate-fade-in-up`, les `aria-label` et les `placeholder` du contrat.
- **Don't** copier les images de l'original (fonds `*.png`, `/logo.png`) ni sa marque : les fonds sont en CSS, l'emblème est le nôtre.
- **Don't** ajouter de thème clair ni de variante `prefers-color-scheme`.
- **Don't** poser un halo coloré ou une ombre portée sur le chrome, hors des quatre exceptions de « La règle de la lumière méritée » : la lumière appartient aux cartes. Le relief du bouton de jeu est une tranche pleine, pas une ombre.
- **Don't** nommer « Fermer » tout court une croix hors de la modale de carte, ni recopier le placeholder de recherche de la Collection : ce sont des sélecteurs d'extension.
- **Don't** envelopper une carte dans une grille du contrat ; un marqueur entre dans la carte ou reste hors de la grille.
- **Don't** ajouter d'image générée par IA ni d'œuvre sans licence : les illustrations viennent de Wikimedia Commons, les motifs sont écrits en CSS ou en SVG.
- **Don't** foncer un fond de rareté (voile noir, teinte foncée) sous le texte noir de la carte.
