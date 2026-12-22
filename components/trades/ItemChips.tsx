import { Card } from '@/components/card/Card'
import { copyFace } from '@/components/profile/types'
import { rarityOf } from '@/lib/rarity'
import { chipText, type TradeItem } from './types'

// Éléments d'un côté (M .its) : la vignette de la carte (M .it-card), puis sa puce ; la puce dessous au téléphone, la colonne étant
// étroite. Une puce span[title] par élément (P15, R§6.8) ; fond inline de la même forme littérale que RarityChips.tsx. Des span
// seulement (phrasé, MDN) : la carte de la liste rend les éléments dans son bouton.
export function ItemChips({ items }: { items: TradeItem[] }) {
  return (
    <span className="grid gap-2">
      {items.map((i, n) => (
        // Une unité par élément : la même copie peut revenir, l'ordre de la réponse (P7) est la seule clé stable.
        <span key={n} className="flex min-w-0 items-center gap-2.5 max-md:flex-col max-md:items-start max-md:gap-1.5">
          <Card card={copyFace(i)} size="mini" />
          <Chip item={i} />
        </span>
      ))}
    </span>
  )
}

// Puce d'un élément (P15, R§6.8) : span[title] au titre complet, fond inline de la même forme littérale que RarityChips.tsx. Liste et
// détail (sous la carte du face-à-face). `className` s'ajoute.
export function Chip({ item: i, className = '' }: { item: TradeItem; className?: string }) {
  return (
    <span
      title={i.card.wikipedia_title}
      style={{ backgroundColor: `var(--color-rarity-${rarityOf(i.snapshot_rarity).css})22` }}
      className={`max-w-full rounded-lg border border-[var(--color-border)] px-2 py-0.5 text-xs font-medium wrap-anywhere${className && ` ${className}`}`}
    >
      {chipText(i)}
    </span>
  )
}
