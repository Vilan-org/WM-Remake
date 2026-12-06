'use client'

import Link from 'next/link'
import { useId, type ReactNode } from 'react'
import { tabKey } from '@/components/ui/tabs'
import { formatInt } from '@/lib/format'

// Dessin d'un onglet (M .tab) : une ligne qui défile dans son propre conteneur sur téléphone (jamais la page) ; anneau de focus
// intérieur, overflow le couperait. Actif par défaut : l'accent des échanges (R§6.8) ; le marché passe ses classes ambre.
const ROW = 'flex flex-nowrap gap-x-1 overflow-x-auto border-b border-[var(--color-border)]'
const TAB = 'inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap px-4 text-sm font-semibold transition-colors focus-visible:-outline-offset-2'
const IDLE = 'border-b-2 border-transparent text-[var(--color-foreground)]/70 hover:text-[var(--color-foreground)]'
const ACTIVE = 'border-b-2 border-[var(--color-accent)] text-[var(--color-accent)]'

// Compteur dans l'onglet (M .tab .n) ; l'espace devant sépare les mots du nom accessible (« Mes ventes 2 »), la flexbox ne la rend pas.
function Count({ n, on }: { n: number | undefined; on: boolean }) {
  if (n === undefined) return null
  const look = on ? 'bg-[var(--color-accent)]/15 text-[var(--color-accent-light)]' : 'bg-[var(--color-surface-light)] text-[var(--color-foreground)]/80'
  return <> <span className={`min-w-[22px] rounded-full px-1.5 text-center font-[family-name:var(--font-heading)] text-[11.5px] leading-5 font-bold tabular-nums ${look}`}>{formatInt(n)}</span></>
}

type Props<T extends string> = {
  label: string
  tabs: readonly { id: T; label: string }[]
  value: T
  onChange(t: T): void
  counts?: Partial<Record<T, number>>
  // Classes de l'onglet choisi, ajoutées au dessin commun : le contrat du marché (border-amber-500 text-amber-600) les lit.
  classNameActive?: string
  // Le contenu de l'onglet choisi : rendu dans le role=tabpanel relié à son onglet.
  children: ReactNode
}

// Onglets ARIA (tablist, tab, tabpanel) : flèches, Début et Fin par tabKey, ids tirés d'un useId ; l'appelant retrouve l'onglet
// choisi par [role=tab][aria-selected=true] (guild-client.tsx) et le contenu par un ref posé dans children.
export function Tabs<T extends string>({ label, tabs, value, onChange, counts, classNameActive = ACTIVE, children }: Props<T>) {
  const id = useId()
  const ids = tabs.map((t) => t.id)
  return (
    <>
      <div role="tablist" aria-label={label} className={ROW}>
        {tabs.map((t) => (
          <button
            key={t.id}
            id={`${id}-tab-${t.id}`}
            type="button"
            role="tab"
            aria-selected={t.id === value}
            aria-controls={`${id}-panel`}
            tabIndex={t.id === value ? 0 : -1}
            onClick={() => onChange(t.id)}
            onKeyDown={(e) => tabKey(e, ids, value, id, onChange)}
            className={`${TAB} ${t.id === value ? classNameActive : IDLE}`}
          >
            {t.label}
            <Count n={counts?.[t.id]} on={t.id === value} />
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${value}`}>
        {children}
      </div>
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
