'use client'

import { useId } from 'react'
import { NavCount, useNavCount } from './NavCount'
import { NavLink } from './NavLink'
import { navEntry } from './nav'

// Liens de la barre latérale d'origine (R§6.3) : contrat des extensions, ne pas renommer. Ajouts : 44 px (J13), 40 en fenêtre basse ;
// peer : le badge frère s'écarte du point du lien actif.
const SIDE = 'group flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-colors peer min-h-11 short:min-h-10 short:py-2.5'
// Onglet de la barre basse (M .bbar a) : pastille de 52 × 30 autour de l'icône, libellé de 11 px ; actif en accent gras, pastille teintée.
const BAR = 'group flex min-h-[54px] min-w-0 flex-col items-center justify-center gap-[3px] rounded-xl px-0.5 text-[11px] font-medium text-[var(--color-foreground)]/70 transition-colors aria-[current=page]:bg-transparent aria-[current=page]:font-bold aria-[current=page]:text-[var(--color-accent)]'

// Lien de navigation et son compteur frère (E6) : barre latérale et menu d'avatar (side), barre basse (bar). Le lien n'est décrit que si le
// badge est là : aucune référence vers un id absent.
export function NavItem({ href, look = 'side' }: { href: string; look?: 'side' | 'bar' }) {
  const { label, icon: Icon } = navEntry(href)
  const count = useNavCount(href)
  const id = useId()
  return (
    <div className="relative">
      <NavLink href={href} className={look === 'side' ? SIDE : BAR} aria-describedby={count ? id : undefined}>
        {look === 'side' ? (
          <>
            <Icon className="size-5 shrink-0" />
            <span className="flex-1">{label}</span>
            {/* Repère du lien actif (barre « parfaite », V6) : décoratif, hors du texte accessible. */}
            <span aria-hidden="true" className="size-1.5 rounded-full bg-[var(--color-accent)] invisible group-aria-[current=page]:visible" />
          </>
        ) : (
          <>
            <span className="pill grid h-[30px] w-[52px] place-items-center rounded-[15px] transition-colors group-aria-[current=page]:bg-[var(--color-accent)]/15">
              <Icon className="size-[23px] shrink-0" />
            </span>
            <span className="max-w-full truncate">{label}</span>
          </>
        )}
      </NavLink>
      {count && <NavCount id={id} count={count} look={look} />}
    </div>
  )
}
