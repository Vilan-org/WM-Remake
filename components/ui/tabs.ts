import type { KeyboardEvent } from 'react'

// Rang visé par une touche dans une liste de `n` éléments (rang courant `i`, -1 hors de la liste : précédent mène au dernier, suivant au
// premier) : précédent et suivant en boucle, Début, Fin ; undefined pour une autre touche. Onglets : flèches gauche et droite ; menu
// (« … » de /friends) : flèches haut et bas.
export function keyIndex(key: string, i: number, n: number, [prev, next]: readonly [string, string] = ['ArrowLeft', 'ArrowRight']): number | undefined {
  const j = ({ [prev]: (i < 0 ? n : i) - 1, [next]: i + 1, Home: 0, End: n - 1 } as Record<string, number>)[key]
  return j === undefined ? undefined : (j + n) % n
}

// Clavier d'une liste d'onglets (celui de CardModal.tsx) : flèches (en boucle), Début et Fin ; l'onglet suit le focus. Ids : `${id}-tab-${t}`.
// Touche tenue : un seul onglet ; répétée par le navigateur, elle relirait chaque onglet trente fois par seconde (lib/read-limit.ts).
export function tabKey<T extends string>(e: KeyboardEvent, tabs: readonly T[], tab: T, id: string, set: (t: T) => void) {
  const j = keyIndex(e.key, tabs.indexOf(tab), tabs.length)
  if (j === undefined) return
  e.preventDefault()
  if (e.repeat) return
  const next = tabs[j]
  set(next)
  document.getElementById(`${id}-tab-${next}`)?.focus()
}
