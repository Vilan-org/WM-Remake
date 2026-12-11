import { Mail, type LucideIcon } from 'lucide-react'
import type { ReactNode, Ref } from 'react'
import { EmptyIcon } from '@/components/ui/Empty'
import { picAccent, pubIn } from '@/components/ui/panel'

// Grille des pages d'accès (M .auth) : la carte à gauche, l'aparté à droite, 480 px chacune, alignées en haut ; une colonne au téléphone,
// carte sans cadre. socle : l'aparté passe au-dessus de la carte au téléphone, en petit (M .avec-socle, connexion et première étape de
// l'inscription : app/globals.css, .auth-grid:has(.avec-socle)) ; sans lui, il y est caché.
export function AuthPage({ children, aside, socle }: { children: ReactNode; aside?: ReactNode; socle?: boolean }) {
  return (
    <main className="flex-1">
      <div className={`${pubIn} auth-grid grid items-start justify-center gap-12 pt-12 pb-14 max-md:gap-0 max-md:pt-5 max-md:pb-7 ${aside ? 'md:grid-cols-[minmax(0,480px)_minmax(0,480px)]' : 'md:grid-cols-[minmax(0,480px)]'}`}>
        <div className={`card-frame grid min-w-0 gap-[18px] px-7 pt-[26px] pb-5 max-md:border-0 max-md:bg-transparent max-md:p-0${socle ? ' avec-socle' : ''}`}>
          {children}
        </div>
        {aside}
      </div>
    </main>
  )
}

// En-tête d'une carte d'accès (M .auth-h, .auth-ic) : pictogramme facultatif, h1 (focalisable : la vue qui change d'étape y pose le focus,
// règle 11), phrase.
export function AuthHead({ title, icon, danger, h1, children }: {
  title: ReactNode
  icon?: LucideIcon
  danger?: boolean
  h1?: Ref<HTMLHeadingElement>
  children?: ReactNode
}) {
  return (
    <>
      {icon && <EmptyIcon icon={icon} danger={danger} />}
      <header className="grid gap-1.5">
        <h1 ref={h1} tabIndex={h1 ? -1 : undefined} className="text-[30px] leading-[1.12] font-extrabold tracking-[-0.01em] outline-none max-md:text-[26px]">
          {title}
        </h1>
        {children && <p className="text-[15px] leading-[1.45] text-[var(--color-foreground)]/70 max-md:text-[14.5px]">{children}</p>}
      </header>
    </>
  )
}

// Pied d'une carte d'accès (M .auth-alt) : l'autre parcours, sous un filet.
export function AuthAlt({ children }: { children: ReactNode }) {
  return (
    <p className="flex flex-wrap items-center justify-center gap-x-1.5 border-t border-[var(--color-border)] pt-3 text-sm text-[var(--color-foreground)]/70">
      {children}
    </p>
  )
}

// Adresse à laquelle part le courriel (M .adresse) : coupée par des points de suspension si elle est trop longue.
export function AddressChip({ email }: { email: string }) {
  return (
    <p>
      <span className="inline-flex h-9 max-w-full items-center gap-2 rounded-full bg-[var(--color-surface-light)] px-3 text-sm font-semibold">
        <Mail aria-hidden="true" className="size-4 shrink-0 text-[var(--color-accent-light)]" />
        <span className="truncate">{email}</span>
      </span>
    </p>
  )
}

export type Fact = [icon: LucideIcon, lead: string, rest: string]

// Aparté illustré (M .stage .auth-aside) : une scène décorative (socle et paquet, cartes en éventail ou dos), un titre et des faits.
// Au téléphone, il est caché, sauf au-dessus d'une carte « avec socle » où seule la scène reste, en petit (texte aux lecteurs d'écran).
export function AuthAside({ title, facts, scene }: { title: string; facts: Fact[]; scene: ReactNode }) {
  return (
    <aside className="auth-aside pack-stage justify-start rounded-2xl px-8 pt-9 pb-[30px]">
      {scene}
      <div className="aside-t mt-[26px] grid w-full max-w-[400px] gap-3.5">
        <h2 className="text-center text-[22px] leading-tight font-extrabold text-balance">{title}</h2>
        <ul className="grid gap-2.5">
          {facts.map(([Icon, lead, rest]) => (
            <li key={lead} className="flex items-start gap-3 text-sm leading-snug text-[var(--color-foreground)]/80">
              <span aria-hidden="true" className={`${picAccent} size-9 rounded-[11px]`}>
                <Icon className="size-[18px]" />
              </span>
              <span className="pt-[7px]">
                <b className="font-semibold text-[var(--color-foreground)]">{lead}</b>
                {rest}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </aside>
  )
}
