import { MOBILE_NAV } from './nav'
import { NavItem } from './NavItem'

// Barre basse du téléphone (E3) : cinq onglets, le reste de l'appli est dans le menu d'avatar de l'en-tête (E4).
export function BottomBar() {
  return (
    // Classes de la barre basse d'origine (R§6.3) : contrat, ne pas renommer.
    <nav
      aria-label="Navigation principale"
      className="md:hidden order-last z-50 bg-[var(--color-surface)]/95 backdrop-blur-md border-t border-[var(--color-border)] pb-[calc(6px+env(safe-area-inset-bottom,0px))]"
    >
      <div className="grid grid-cols-5 gap-0.5 px-1 pt-1.5">
        {MOBILE_NAV.map(({ href }) => <NavItem key={href} href={href} look="bar" />)}
      </div>
    </nav>
  )
}
