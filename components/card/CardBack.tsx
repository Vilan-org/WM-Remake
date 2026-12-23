import { BrandText, PUZZLE } from '@/components/ui/brand-art'
import { LINE, SIZES } from './sizes'

// Graphite teinté d'émeraude, mêlé des jetons, et pièces de puzzle au trait (M .card-back). Seul le trait garde l'accent en dur :
// une image en data: ne lit pas les variables CSS (lib/contrast.test.ts vérifie qu'il suit --color-accent).
const MOTIF = `url("data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><path d='${PUZZLE}' fill='none' stroke='#34d399' stroke-opacity='.16' stroke-width='5'/></svg>`,
)}") center / 28px 28px, radial-gradient(circle at 50% 42%, color-mix(in srgb, var(--color-accent) 18%, var(--color-surface)), color-mix(in srgb, var(--color-accent) 5%, var(--color-background)) 70%)`

// Dos d'une carte encore cachée (révélation, rangée du paquet, Collection vide) : la marque configurée, jamais un monogramme.
export function CardBack({ size }: { size: keyof typeof SIZES }) {
  const mini = size === 'mini'
  return (
    <div
      className={`${SIZES[size].root}${mini ? '' : ' rounded-2xl'} relative grid place-items-center overflow-hidden ring-1 ring-[var(--color-accent)]/45 shadow-[0_6px_16px_-8px_rgb(0_0_0/0.9)]`}
      role="img"
      aria-label="Carte encore cachée"
      style={{ background: MOTIF }}
    >
      {/* Filet intérieur, à la place du liseré de rareté de la face (Card.tsx). */}
      <div className={`pointer-events-none absolute border border-[var(--color-accent-light)]/40 ${mini ? 'inset-[2px] rounded-[7px]' : LINE}`} />
      <svg viewBox="0 0 120 90" className="relative w-[78%] drop-shadow-[0_2px_4px_rgb(0_0_0/0.6)]">
        <BrandText x={60} y={45} max={28} width={170} prefixFill="var(--color-accent)" fill="var(--color-foreground)" />
      </svg>
    </div>
  )
}
