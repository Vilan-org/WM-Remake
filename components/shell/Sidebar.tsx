import { useId } from 'react'
import { NAV_GROUPS } from './nav'
import { NavItem } from './NavItem'
import { SideFoot } from './SideFoot'

// Famille de liens (E1) : groupe nommé par son intitulé (pas un titre : la nav n'ajoute aucun niveau au plan de la page).
// Partagé par la barre latérale et le menu d'avatar.
export function NavGroup({ label, hrefs }: { label: string; hrefs: readonly string[] }) {
  const id = useId()
  return (
    <div role="group" aria-labelledby={id} className="flex flex-col gap-1 short:gap-0">
      <p id={id} className="nav-group">{label}</p>
      {hrefs.map((href) => <NavItem key={href} href={href} />)}
    </div>
  )
}

// Classes de la nav et des liens relevées sur l'original (R§6.3) : contrat des extensions, ne pas renommer (ajouts seulement).
// Au bureau, la nav occupe la 2e rangée de la colonne de gauche, sous l'en-tête (logo et cloche) ; le pied (joueur, solde) ferme la colonne.
export function Sidebar() {
  return (
    <nav
      aria-label="Navigation principale"
      className="hidden w-64 shrink-0 flex-col gap-2 overflow-y-auto border-r border-[var(--color-border)] bg-[var(--color-surface)] p-6 md:flex md:col-start-1 md:row-start-2 md:gap-1 md:px-4 md:pt-0 md:pb-4 short:gap-0 short:pb-2"
    >
      {NAV_GROUPS.map((g) => <NavGroup key={g.label} {...g} />)}
      <SideFoot />
    </nav>
  )
}
