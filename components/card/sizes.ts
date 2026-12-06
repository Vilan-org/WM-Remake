// Dimensions de la carte par taille (lg et grid : contrat D§8.5 ; vedette et mini : M6c). Module sans 'use client' : le dos de carte
// le lit aussi depuis un composant serveur. root sert encore à un emplacement vide de la taille d'une carte (vitrine de /profile).
export const SIZES = {
  lg: { root: 'w-72 h-[420px]', h3: 'text-base', p: 'text-[11px] line-clamp-3', stats: 'text-sm', icon: 'size-4', star: 'size-7' },
  grid: {
    root: 'w-[clamp(8.4rem,43vw,10rem)] h-[clamp(11.8rem,60vw,14rem)]',
    h3: 'text-xs', p: 'text-[9px] line-clamp-3', stats: 'text-[10px]', icon: 'size-3', star: 'size-[1.375rem]',
  },
  vedette: { root: 'w-[196px] h-[286px]', h3: 'text-[13px]', p: 'text-[10px] line-clamp-3', stats: 'text-[11px]', icon: 'size-3', star: 'size-[1.375rem]' },
  // Vignette de 56 × 78 (rangées, lignes, notifications) : rendue à part, hors du contrat R§6.4, d'où son rayon dans root.
  mini: { root: 'w-14 h-[78px] rounded-[9px]' },
}

// Liseré intérieur à 3 px du bord d'une carte rounded-2xl (16 px), commun à la face (card-line, Card.tsx) et au dos (CardBack.tsx).
export const LINE = 'inset-[3px] rounded-[13px]'
