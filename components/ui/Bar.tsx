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
