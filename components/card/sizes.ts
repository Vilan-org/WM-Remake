// Dimensions de la carte par taille (lg et grid : contrat D§8.5 ; vedette et mini : M6c). Module sans 'use client' : le dos de carte
// le lit aussi depuis un composant serveur. root sert encore à un emplacement vide de la taille d'une carte : grid (emplacement libre de
// /marketplace), mini (emplacements de « Ma vitrine », de l'échange et du deck de bataille, vignette de « Comment ça marche ? »).
const grid = {
  root: 'w-[clamp(8.4rem,43vw,10rem)] h-[clamp(11.8rem,60vw,14rem)]',
  h3: 'text-xs', p: 'text-[9px] line-clamp-3', stats: 'text-[10px]', icon: 'size-3', star: 'size-[1.375rem]',
}

export const SIZES = {
  lg: { root: 'w-72 h-[420px]', h3: 'text-base', p: 'text-[11px] line-clamp-3', stats: 'text-sm', icon: 'size-4', star: 'size-7' },
  grid,
  vedette: { root: 'w-[196px] h-[286px]', h3: 'text-[13px]', p: 'text-[10px] line-clamp-3', stats: 'text-[11px]', icon: 'size-3', star: 'size-[1.375rem]' },
  // Récapitulatif d'un paquet (E19) : une seule carte par copie, grille par défaut, vedette dès que son conteneur (la rangée, @container)
  // a la place de cinq vedettes côte à côte (5 × 196 + 4 × 20 px = 66,25rem). Les classes @min-[…] restent écrites en entier : Tailwind
  // ne génère que ce qu'il lit.
  recap: {
    ...grid,
    root: `${grid.root} @min-[66.25rem]:w-[196px] @min-[66.25rem]:h-[286px]`,
    h3: `${grid.h3} @min-[66.25rem]:text-[13px]`, p: `${grid.p} @min-[66.25rem]:text-[10px]`, stats: `${grid.stats} @min-[66.25rem]:text-[11px]`,
  },
  // Face-à-face d'un échange (M .gcarte) : largeur donnée par son conteneur (@container), aux proportions de la vedette ; le texte de la
  // vedette dès 180 px de large, celui de la grille en dessous (deux cartes par côté, téléphone).
  scene: {
    root: 'w-full aspect-[196/286]',
    h3: 'text-xs @min-[180px]:text-[13px]', p: 'text-[9px] line-clamp-3 @min-[180px]:text-[10px]', stats: 'text-[10px] @min-[180px]:text-[11px]',
    icon: 'size-3', star: 'size-[1.375rem]',
  },
  // Vignette de 56 × 78 (rangées, lignes, notifications) : rendue à part, hors du contrat R§6.4, d'où son rayon dans root.
  mini: { root: 'w-14 h-[78px] rounded-[9px]' },
}

// Vignette étirée à la largeur de sa case, aux proportions de 56 × 78 (classes de son parent : `*:` passe après les classes propres de la
// vignette, docs Tailwind « Styling direct children ») : rangée de la révélation, « Ton dernier paquet ».
export const MINI_FILL = '*:w-full *:h-auto *:aspect-[56/78]'

// Liseré intérieur à 3 px du bord d'une carte rounded-2xl (16 px), commun à la face (card-line, Card.tsx) et au dos (CardBack.tsx).
export const LINE = 'inset-[3px] rounded-[13px]'
