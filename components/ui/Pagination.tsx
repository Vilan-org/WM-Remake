import { formatInt } from '@/lib/format'
import { ghost } from './button'

type Props = { page: number; totalPages: number | null; more?: boolean; onPage: (page: number) => void; label?: string }

const button = `${ghost} gap-1.5`

// Pagination du haut en texte (J17) : « Page x sur y », sans boutons (ceux du bas restent les seuls) ; Collection et catalogue.
export function PageOf({ page, total }: { page: number; total: number }) {
  return (
    <p className="ml-auto text-sm text-[var(--color-foreground)]/80 tabular-nums">
      Page <b className="font-bold text-[var(--color-foreground)]">{formatInt(page + 1)}</b> sur {formatInt(total)}
    </p>
  )
}

// « ← Précédent / Page n / m / Suivant → » (R§2.2) ; `page` en base 0 comme l'API. aria-disabled et non disabled :
// le bouton qu'on vient de presser pour atteindre la dernière page garde le focus.
// totalPages null : total inconnu (recherche du catalogue), « Page n » seul et « Suivant » selon `more` (searchHasMore).
// tabIndex explicite : Safari focalise alors le bouton au clic ; sans lui, la page rendait le focus ailleurs, comme après un contrôle disparu.
// label : le nom du repère quand la page en a deux (composition d'un échange, un par côté).
export function Pagination({ page, totalPages, more, onPage, label = 'Pagination' }: Props) {
  const first = page <= 0
  const last = totalPages === null ? !more : page >= totalPages - 1
  if (first && last) return null
  return (
    <nav aria-label={label} className="flex flex-wrap items-center justify-center gap-3">
      <button type="button" tabIndex={0} aria-disabled={first} onClick={() => { if (!first) onPage(page - 1) }} className={button}>
        <span aria-hidden="true">←</span> Précédent
      </button>
      <span className="text-sm tabular-nums">Page {formatInt(page + 1)}{totalPages !== null && ` / ${formatInt(totalPages)}`}</span>
      <button type="button" tabIndex={0} aria-disabled={last} onClick={() => { if (!last) onPage(page + 1) }} className={button}>
        Suivant <span aria-hidden="true">→</span>
      </button>
    </nav>
  )
}
