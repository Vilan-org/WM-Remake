import type { ReactNode } from 'react'

// Teintes de M .badge, couples mesurés dans lib/contrast.test.ts : accent (En tête, Accepté), or (À réclamer), alerte (Surenchéri,
// Refusé), neutre (Annulé), PRO (le violet de ProBadge). Exportées : le compteur d'onglet (Tabs) et ProBadge reprennent ces teintes.
export const TONES = {
  accent: 'bg-[var(--color-accent)]/15 text-[var(--color-accent-light)]',
  gold: 'bg-[var(--color-coin)]/15 text-[var(--color-coin)]',
  alert: 'bg-red-400/15 text-red-300',
  neutral: 'bg-[var(--color-surface-light)] text-[var(--color-foreground)]/80',
  pro: 'bg-violet-500/20 text-violet-300',
}

// Pastille d'état en ligne (M .badge) : 22 px, une icône lucide facultative de 13 px dans children.
export function Badge({ tone, children }: { tone: keyof typeof TONES; children: ReactNode }) {
  return (
    <span className={`inline-flex h-[22px] shrink-0 items-center gap-1 rounded-full px-2 text-[11.5px] leading-none font-bold whitespace-nowrap tabular-nums [&_svg]:size-[13px] ${TONES[tone]}`}>
      {children}
    </span>
  )
}
