'use client'

import { useShop } from '@/components/shop/ShopProvider'
import { Badge } from '@/components/ui/Badge'
import { formatInt } from '@/lib/format'
import { NAV_COUNTS } from './nav'

export type Count = { text: string; said: string; gold: boolean }

// Compte d'une entrée, ou null : pas de compteur, nav pas encore lu, zéro, ou dernière lecture en échec (ShopProvider garde l'ancien état :
// un compte périmé ne s'affiche jamais, J12). Une seule règle pour le badge, l'aria-describedby du lien et la pastille d'avatar.
export function useNavCount(href: string): Count | null {
  const { state, failed } = useShop()
  const def = NAV_COUNTS[href]
  const n = def && state?.nav ? def.n(state.nav) : 0
  if (failed || !def || !(n > 0)) return null
  return { text: countText(href, n), said: def.label(n), gold: !!def.gold }
}

// Texte d'un compte : « 9+ » dès 10, sauf compte exact. Aussi celui de « Nouvelles · n » de la Collection.
export const countText = (href: string, n: number): string => (NAV_COUNTS[href]?.exact || n < 10 ? formatInt(n) : '9+')

// Badge frère du lien (aria-hidden) et son texte lu (sr-only, cible de l'aria-describedby du lien : id de useId, jamais fixe).
// side : pastille M .badge à droite du lien, avant le point du lien actif (peer) ; bar : M .bbar .nb, plein, au coin de la pastille de l'onglet.
export function NavCount({ id, count, look }: { id: string; count: Count; look: 'side' | 'bar' }) {
  return (
    <>
      {look === 'bar' ? (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute top-0 right-[calc(50%-24px)] h-[18px] min-w-[18px] rounded-full px-[5px] text-center font-[family-name:var(--font-heading)] text-[11px] leading-[18px] font-extrabold text-[var(--color-accent-foreground)] tabular-nums ring-2 ring-[var(--color-surface)] ${count.gold ? 'bg-[var(--color-coin)]' : 'bg-[var(--color-accent)]'}`}
        >
          {count.text}
        </span>
      ) : (
        <span aria-hidden="true" className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 peer-aria-[current=page]:right-[30px]">
          <Badge tone={count.gold ? 'gold' : 'accent'}>{count.text}</Badge>
        </span>
      )}
      <span id={id} className="sr-only">{count.said}</span>
    </>
  )
}
