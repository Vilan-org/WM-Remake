import { cacheLife } from 'next/cache'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { LEGAL_LINKS } from '@/components/legal/LegalPage'
import { Logo } from '@/components/shell/Logo'
import { SkipLink } from '@/components/shell/SkipLink'
import { pubIn } from '@/components/ui/panel'
import { brand } from '@/lib/brand'
import { PublicNav } from './public-nav'

// Année du © : prise dans le rendu statique, renouvelée chaque jour (io.md : une date hors cache ne se prérend pas).
async function year(): Promise<number> {
  'use cache'
  cacheLife('days')
  return new Date().getFullYear()
}

// Gabarit des pages publiques (M ecran-public.js : tete(), pied()), sauf /gate, hors de ce sous-groupe : le document défile, en-tête collé
// en haut, pied en bas. En-tête et pied hors de main : les locators main.getByRole(…) ne voient pas leurs liens. Logo sans h1 (le h1 est
// celui de la page), lien vers /pulls gardé (R§6.2). Pied : liens légaux et Crédits, hors de toute nav (A/contraintes.md:46), mention
// sans point final (la phrase exacte de /credits y reste unique).
export default async function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <div className="pub-shell flex min-h-dvh flex-col">
      <SkipLink />
      <header className="sticky top-0 z-50 border-b border-[var(--color-border)] bg-[var(--color-background)]/84 backdrop-blur-[10px]">
        <div className={`${pubIn} flex h-[72px] items-center justify-between gap-4 max-md:h-14 max-md:gap-2`}>
          <Logo as="span" />
          <PublicNav />
        </div>
      </header>
      {children}
      <footer className="border-t border-[var(--color-border)] bg-[var(--color-surface)]">
        <div className={`${pubIn} flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3.5 max-md:justify-start max-md:pt-2`}>
          <div className="-ml-2.5 flex flex-wrap gap-x-1">
            {LEGAL_LINKS.map(([href, label]) => (
              <Link
                key={href}
                href={href}
                className="inline-flex min-h-11 items-center rounded-[10px] px-2.5 text-[13px] font-medium text-[var(--color-foreground)]/70 hover:bg-[var(--color-surface-light)] hover:text-[var(--color-foreground)]"
              >
                {label}
              </Link>
            ))}
          </div>
          <p className="grid gap-0.5 text-[12.5px] text-[var(--color-foreground)]/60 md:text-right">
            <span>Réservé aux 18 ans et plus · Un compte par personne · Projet indépendant de la Fondation Wikimedia</span>
            <span>{`© ${await year()} ${brand.name}`}</span>
          </p>
        </div>
      </footer>
    </div>
  )
}
