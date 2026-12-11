'use client'

import Link from 'next/link'
import { useId, type ReactNode } from 'react'
import { TONES } from '@/components/ui/Badge'
import { tabKey } from '@/components/ui/tabs'
import { formatInt } from '@/lib/format'

// Dessin d'un onglet (M .tabs, .tab) : une ligne qui défile dans son propre conteneur sur téléphone (jamais la page), où chaque onglet
// n'a plus que 12 px de côté comme M, pour que trois onglets comptés tiennent ; anneau de focus intérieur, overflow le couperait.
// Actif par défaut : l'accent des échanges (R§6.8) ; le marché passe ses classes ambre. Exportés : le sommaire de /settings (onglets au
// téléphone, liste dès lg).
export const ROW = 'flex flex-nowrap gap-x-0.5 overflow-x-auto border-b border-[var(--color-border)]'
export const TAB = 'inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap px-4 text-sm font-semibold transition-colors focus-visible:-outline-offset-2 max-md:px-3'
export const IDLE = 'border-b-2 border-transparent text-[var(--color-foreground)]/70 hover:text-[var(--color-foreground)]'
export const ACTIVE = 'border-b-2 border-[var(--color-accent)] text-[var(--color-accent)]'

// Compteur dans l'onglet (M .tab .n) ; l'espace devant sépare les mots du nom accessible (« Mes ventes 2 »), la flexbox ne la rend pas.
// Un texte tout fait (« 2 / 5 » des ventes du marché) est rendu tel quel, jamais en alerte.
// alert : un compteur à traiter (M .tab .n.alert, « Reçues » des échanges), en rouge comme la cloche au-dessus de 0, son sens lu après le
// nombre (« Reçues 2 à traiter ») : la couleur seule ne le dit pas (WCAG 1.4.1).
function Count({ n, on, alert }: { n: number | string | undefined; on: boolean; alert?: string }) {
  if (n === undefined) return null
  const red = alert !== undefined && typeof n === 'number' && n > 0
  const look = red ? 'bg-red-600 text-white' : on ? TONES.accent : TONES.neutral
  return (
    <>
      {' '}
      <span className={`min-w-[22px] rounded-full px-1.5 text-center font-[family-name:var(--font-heading)] text-[11.5px] leading-5 font-bold tabular-nums ${look}`}>{typeof n === 'number' ? formatInt(n) : n}</span>
      {red && <span className="sr-only">{` ${alert}`}</span>}
    </>
  )
}

type Props<T extends string> = {
  label: string
  tabs: readonly { id: T; label: string }[]
  value: T
  onChange(t: T): void
  counts?: Partial<Record<T, number | string>>
  // Compteurs à traiter, par onglet : le texte lu après le nombre (Count).
  alert?: Partial<Record<T, string>>
  // Classes de l'onglet choisi, ajoutées au dessin commun : le contrat du marché (border-amber-500 text-amber-600) les lit.
  classNameActive?: string
  // Contenus montés ailleurs par l'appelant, tous gardés dans le DOM (côtés d'un échange) : l'id de chacun ; seule la liste d'onglets
  // est rendue. `className` s'ajoute à la liste (lg:hidden : onglets du téléphone seulement).
  controls?: Record<T, string>
  className?: string
  // Le contenu de l'onglet choisi : rendu dans le role=tabpanel relié à son onglet.
  children?: ReactNode
}

// Onglets ARIA (tablist, tab, tabpanel) : flèches, Début et Fin par tabKey, ids tirés d'un useId ; l'appelant retrouve l'onglet
// choisi par [role=tab][aria-selected=true] (guild-client.tsx) et le contenu par un ref posé dans children.
export function Tabs<T extends string>({ label, tabs, value, onChange, counts, alert, classNameActive = ACTIVE, controls, className, children }: Props<T>) {
  const id = useId()
  const ids = tabs.map((t) => t.id)
  return (
    <>
      <div role="tablist" aria-label={label} className={className ? `${ROW} ${className}` : ROW}>
        {tabs.map((t) => (
          <button
            key={t.id}
            id={`${id}-tab-${t.id}`}
            type="button"
            role="tab"
            aria-selected={t.id === value}
            aria-controls={controls?.[t.id] ?? `${id}-panel`}
            tabIndex={t.id === value ? 0 : -1}
            onClick={() => onChange(t.id)}
            onKeyDown={(e) => tabKey(e, ids, value, id, onChange)}
            className={`${TAB} ${t.id === value ? classNameActive : IDLE}`}
          >
            {t.label}
            <Count n={counts?.[t.id]} on={t.id === value} alert={alert?.[t.id]} />
          </button>
        ))}
      </div>
      {!controls && (
        <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${value}`}>
          {children}
        </div>
      )}
    </>
  )
}

// Les mêmes onglets en liens (aria-current="page"), seulement là où l'app navigue déjà par des liens.
export function TabLinks({ label, links, current, counts }: {
  label: string
  links: readonly { href: string; label: string }[]
  current: string
  counts?: Partial<Record<string, number>>
}) {
  return (
    <nav aria-label={label} className={ROW}>
      {links.map((l) => (
        <Link key={l.href} href={l.href} aria-current={l.href === current ? 'page' : undefined} className={`${TAB} ${l.href === current ? ACTIVE : IDLE}`}>
          {l.label}
          <Count n={counts?.[l.href]} on={l.href === current} />
        </Link>
      ))}
    </nav>
  )
}
