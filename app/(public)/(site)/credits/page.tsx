import type { Metadata } from 'next'
import { BarChart3, Scale } from 'lucide-react'
import { legalColumn, legalH1, legalH2, legalPanel } from '@/components/legal/LegalPage'
import { linkAccent } from '@/components/ui/button'
import { formatInt } from '@/lib/format'
import { RARITY, threshold } from '@/lib/rarity'

export const metadata: Metadata = { title: 'Crédits' }

// Sources, licences et méthode des statistiques (M2-16), au dessin des textes légaux ; pas de liste des images : chaque fiche de carte
// porte son crédit.
export default function CreditsPage() {
  return (
    <main className="flex-1">
      <article className={legalColumn}>
        <h1 className={legalH1}>Crédits et licences</h1>
        <section className={legalPanel}>
          <h2 className={legalH2}>
            <Scale aria-hidden="true" className="size-5 shrink-0 text-[var(--color-accent)]" />
            Sources
          </h2>
          <p>
            Les textes des cartes sont des extraits abrégés d&apos;articles de Wikipédia en français, sous licence{' '}
            <a href="https://creativecommons.org/licenses/by-sa/4.0/deed.fr" target="_blank" rel="noopener noreferrer" className={linkAccent}>
              CC BY-SA 4.0
            </a>
            .
          </p>
          <p>
            Les descriptions courtes viennent de Wikidata, sous licence{' '}
            <a href="https://creativecommons.org/publicdomain/zero/1.0/deed.fr" target="_blank" rel="noopener noreferrer" className={linkAccent}>
              CC0
            </a>
            .
          </p>
          <p>{'Les images viennent de Wikimedia Commons\u00a0: l\'auteur et la licence de chaque image sont indiqués dans la fiche de la carte.'}</p>
        </section>
        <section className={legalPanel}>
          <h2 className={legalH2}>
            <BarChart3 aria-hidden="true" className="size-5 shrink-0 text-[var(--color-accent)]" />
            Statistiques des cartes
          </h2>
          <p>{'La rareté dépend des vues humaines de l\'article sur Wikipédia pendant le mois civil précédent\u00a0:'}</p>
          <ul className="list-disc space-y-1 pl-5">
            {RARITY.map(({ code }) => ({ code, ...threshold(code) })).map(({ code, below, views }) => (
              <li key={code}>
                {below ? `${code}\u00a0: moins de ${formatInt(views)}` : `${code}\u00a0: ${formatInt(views)} vues ou plus`}
              </li>
            ))}
          </ul>
          <p>
            ATK, DEF et Q-Score suivent la méthode stats_v1. Chaque article est classé parmi tout le catalogue selon la longueur de son
            texte et selon ses liens entrants, les autres articles qui pointent vers lui.
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li>{`ATK\u00a0: de ${formatInt(1000)} pour le texte le plus court à ${formatInt(10000)} pour le plus long.`}</li>
            <li>
              {'Q-Score, sur 100\u00a0: 45 % pour le rang de la longueur du texte, 35 % pour celui des liens entrants et 20 % pour le label «\u00a0Article de qualité\u00a0» (20 points) ou «\u00a0Bon article\u00a0» (12 points).'}
            </li>
            <li>{`DEF\u00a0: de ${formatInt(1000)} pour le Q-Score le plus bas à ${formatInt(10000)} pour le plus haut.`}</li>
          </ul>
          <p>{'Sur la démo, le catalogue est un échantillon proportionnel de chaque rareté\u00a0: les totaux affichés sont ceux des cartes chargées.'}</p>
        </section>
        <p className="text-sm text-[var(--color-foreground)]/70">Projet indépendant de la Fondation Wikimedia.</p>
      </article>
    </main>
  )
}
