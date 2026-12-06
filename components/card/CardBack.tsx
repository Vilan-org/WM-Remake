import { BrandText, PUZZLE } from '@/components/ui/brand-art'
import { SIZES } from './sizes'

// Graphite teinté d'émeraude et pièces de puzzle au trait (M .card-back) ; le trait est l'accent #34d399 en dur : une image en data: ne lit pas les variables CSS.
const MOTIF = `url("data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><path d='${PUZZLE}' fill='none' stroke='#34d399' stroke-opacity='.16' stroke-width='5'/></svg>`,
)}") center / 28px 28px, radial-gradient(circle at 50% 42%, #1f3a2f, #111614 70%)`

// Dos d'une carte encore cachée (révélation, rangée du paquet, Collection vide) : la marque configurée, jamais un monogramme.
export function CardBack({ size }: { size: keyof typeof SIZES }) {
  const mini = size === 'mini'
  return (
    <div
      className={`${SIZES[size].root} relative grid place-items-center overflow-hidden ${mini ? 'rounded-[9px]' : 'rounded-2xl'} shadow-[0_0_0_1px_rgb(52_211_153/0.45),0_6px_16px_-8px_rgb(0_0_0/0.9)]`}
      role="img"
      aria-label="Carte encore cachée"
      style={{ background: MOTIF }}
    >
      {/* Filet intérieur, à la place du liseré de rareté de la face (Card.tsx). */}
      <div className={`pointer-events-none absolute border border-[var(--color-accent-light)]/40 ${mini ? 'inset-[2px] rounded-[7px]' : 'inset-[3px] rounded-[13px]'}`} />
      <svg viewBox="0 0 120 90" className="relative w-[78%] drop-shadow-[0_2px_4px_rgb(0_0_0/0.6)]">
        <BrandText x={60} y={45} max={28} width={170} prefixFill="var(--color-accent)" fill="var(--color-foreground)" />
      </svg>
    </div>
  )
}
