import type { LucideIcon } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { AnchorLink } from '@/components/ui/AnchorLink'
import { link, softTone } from '@/components/ui/button'
import { pubIn } from '@/components/ui/panel'

export type LegalSection = { id: string; heading: string; body: ReactNode }

// Textes légaux et crédits : pied de chaque texte, et pied des pages publiques (app/(public)/(site)/layout.tsx).
export const LEGAL_LINKS = [['/terms', 'Conditions d\'utilisation'], ['/rules', 'Règles de la communauté'], ['/privacy', 'Confidentialité'], ['/credits', 'Crédits']] as const

// Colonne d'un texte, panneau d'une section et son titre (M .legal, .legal-s) : textes légaux et /credits.
export const legalColumn = `${pubIn} grid max-w-[760px] gap-5 pt-12 pb-14 max-md:gap-4 max-md:pt-6 max-md:pb-8 motion-safe:animate-fade-in-up`
export const legalPanel = 'card-frame grid scroll-mt-20 gap-2 px-[26px] py-6 text-[14.5px] leading-[1.55] text-[var(--color-foreground)]/80 wrap-anywhere focus:outline-none max-md:px-4 max-md:py-[18px] [&_li::marker]:text-[var(--color-accent)]'
export const legalH2 = 'flex items-center gap-2.5 text-[21px] leading-tight font-extrabold text-[var(--color-foreground)]'
export const legalH1 = 'text-[34px] leading-[1.1] font-extrabold max-md:text-[27px]'

// Texte légal au dessin de M mentions.html (restyle seulement ; les trois routes et leur structure restent) : en-tête et sommaire en
// pastilles de 44 px, une section par panneau, icône du texte devant chaque h2 (son texte reste celui du lien du sommaire).
export function LegalPage({ title, updated, sections, icon: Icon }: { title: string; updated: string; sections: LegalSection[]; icon: LucideIcon }) {
  return (
    <main className="flex-1">
      <article className={legalColumn}>
        <header className="grid gap-2.5">
          <h1 className={legalH1}>{title}</h1>
          <p className="text-[15px] text-[var(--color-foreground)]/70">{`Dernière mise à jour\u00a0: ${updated}`}</p>
          <nav aria-label="Sommaire" className="mt-1.5">
            <ul className="flex flex-wrap gap-2">
              {sections.map((s) => (
                <li key={s.id}>
                  <AnchorLink
                    href={`#${s.id}`}
                    className={`inline-flex min-h-11 items-center rounded-full border ${softTone} px-4 py-1.5 text-[13px] font-semibold transition-colors hover:bg-[var(--color-accent)]/20`}
                  >
                    {s.heading}
                  </AnchorLink>
                </li>
              ))}
            </ul>
          </nav>
        </header>
        {sections.map((s) => (
          <section
            key={s.id}
            id={s.id}
            tabIndex={-1}
            aria-labelledby={`${s.id}-h`}
            className={legalPanel}
          >
            <h2 id={`${s.id}-h`} className={legalH2}>
              <Icon aria-hidden="true" className="size-5 shrink-0 text-[var(--color-accent)]" />
              {s.heading}
            </h2>
            {s.body}
          </section>
        ))}
        <footer className="flex flex-wrap gap-x-4 border-t border-[var(--color-border)] pt-2">
          {LEGAL_LINKS.map(([href, label]) => (
            <Link key={href} href={href} className={link}>{label}</Link>
          ))}
        </footer>
      </article>
    </main>
  )
}
