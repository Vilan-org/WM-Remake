import type { ComponentProps } from 'react'
import { Amount } from '@/components/ui/Amount'
import { claim } from '@/components/ui/button'

// « Réclamer » une récompense (M .btn-claim) : accent doux de 44 px, le montant en pièce (« Réclamer 20 wikibidous » à l'oreille) ;
// inactif en aria-disabled pendant une réclamation, la garde est chez l'appelant. Le reste des attributs va au bouton (aria-describedby
// vers le titre de sa ligne, data-claim). Succès (/achievements, /profile), objectifs du jour (/pulls).
export function ClaimButton({ n, busy, ...rest }: { n: number; busy: boolean } & Omit<ComponentProps<'button'>, 'className' | 'type' | 'children'>) {
  return (
    <button type="button" aria-disabled={busy || undefined} {...rest} className={`${claim} justify-center`}>
      Réclamer{' '}
      <Amount n={n} size="sm" />
    </button>
  )
}
