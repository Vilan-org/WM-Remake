// Barre de progression décorative (M .bar) : p de 0 à 1, l'accent sur la surface claire ; le texte voisin dit le chiffre. Hauteur et
// largeur de l'appelant (h-1.5 par défaut, M .bar ; h-2 au bilan des succès).
export function Bar({ p, className = 'h-1.5' }: { p: number; className?: string }) {
  return (
    <span aria-hidden="true" className={`block overflow-hidden rounded-full bg-[var(--color-surface-light)] ${className}`}>
      <span className="block h-full rounded-full bg-[var(--color-accent)]" style={{ width: `${Math.min(100, Math.max(0, p) * 100)}%` }} />
    </span>
  )
}
