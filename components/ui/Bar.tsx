import { formatInt } from '@/lib/format'

// Barre de progression décorative (M .bar) : p de 0 à 1, l'accent sur la surface claire ; le texte voisin dit le chiffre. Hauteur et
// largeur de l'appelant (h-1.5 par défaut, M .bar ; h-2 au bilan des succès). track : le fond, plus sombre sur une ligne déjà en surface
// claire (M .q-prog .bar : noir à 40 %, objectifs du jour).
export function Bar({ p, className = 'h-1.5', track = 'bg-[var(--color-surface-light)]' }: { p: number; className?: string; track?: string }) {
  return (
    <span aria-hidden="true" className={`block overflow-hidden rounded-full ${track} ${className}`}>
      <span className="block h-full rounded-full bg-[var(--color-accent)]" style={{ width: `${Math.min(100, Math.max(0, p) * 100)}%` }} />
    </span>
  )
}

// Compteur « n / cible » d'une jauge (M .q-n), aussi seul (bonus des objectifs du jour).
export const GAUGE_COUNT = 'font-[family-name:var(--font-heading)] text-xs font-bold whitespace-nowrap text-[var(--color-foreground)]/70 tabular-nums'

// Jauge (M .q-prog, .succ .prog) : la barre et « n / cible » à sa droite, lu tel quel ; objectifs du jour, succès pas encore atteints, démo
// de l'accueil. className : la ligne (marge, largeur) ; track : celui de Bar.
export function Gauge({ n, of, className = '', track }: { n: number; of: number; className?: string; track?: string }) {
  return (
    <span className={`flex items-center gap-2 ${className}`}>
      <Bar p={n / of} className="h-1.5 flex-1" track={track} />
      <span className={GAUGE_COUNT}>{`${formatInt(n)} / ${formatInt(of)}`}</span>
    </span>
  )
}
