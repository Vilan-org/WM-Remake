import { WCoin } from '@/components/ui/WCoin'
import { formatInt, wikibidous } from '@/lib/format'

// Texte et pièce par taille (M .w : 14 px et pièce de 18 ; .w.lg : 24 px et pièce de 28).
const SIZES = {
  sm: ['text-[13px]', 'size-4'],
  md: ['text-sm', 'size-[18px]'],
  lg: ['text-2xl', 'size-7'],
}

// Montant en wikibidous : pièce décorative, nombre à la française, unité pour les lecteurs d'écran (comme le solde, Balance.tsx).
// plus : un gain, « +50 » (récompenses de /battle).
export function Amount({ n, size = 'md', plus }: { n: number; size?: keyof typeof SIZES; plus?: boolean }) {
  const [text, coin] = SIZES[size]
  return (
    <span className={`inline-flex items-center gap-1.5 font-[family-name:var(--font-heading)] font-bold whitespace-nowrap tabular-nums ${text}`}>
      <WCoin className={`${coin} shrink-0 text-[var(--color-coin)]`} />
      {plus && '+'}
      {formatInt(n)}
      <span className="sr-only">{` ${wikibidous(n)}`}</span>
    </span>
  )
}
