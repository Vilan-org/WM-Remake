// Case à cocher posée sur une tuile de carte (M .pick) : toute la tuile la coche, l'anneau émeraude marque une carte retenue. `off` :
// aria-disabled et garde (jamais disabled) ; `dim` : la tuile s'éteint aussi. Sélection de la Collection, choix des cartes d'une bataille.
export function PickBox({ label, checked, off, dim, describedBy, onToggle }: {
  label: string
  checked: boolean
  off: boolean
  dim: boolean
  describedBy?: string
  onToggle: () => void
}) {
  return (
    <label className={`absolute inset-0 z-50 rounded-2xl ${dim ? 'cursor-not-allowed bg-[var(--color-background)]/55' : 'cursor-pointer'} ${checked ? 'ring-2 ring-[var(--color-accent)] ring-offset-2 ring-offset-[var(--color-background)]' : ''}`}>
      <span className="absolute top-2 left-1/2 inline-flex -translate-x-1/2 rounded-lg bg-black/65 p-1.5">
        <input
          type="checkbox"
          checked={checked}
          aria-disabled={off}
          onChange={() => { if (!off) onToggle() }}
          aria-label={label}
          aria-describedby={describedBy}
          className="size-5 cursor-pointer accent-[var(--color-accent)]"
        />
      </span>
    </label>
  )
}
