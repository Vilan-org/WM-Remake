'use client'

import { LogIn, UserPlus } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { quiet } from '@/components/ui/button'

// Les deux accès de l'en-tête public (M .pub-nav) ; aria-current sur la page où l'on est. Au téléphone, une seule action : « Créer un
// compte » sur /login, « Se connecter » ailleurs (l'autre en display:none, hors de l'arbre d'accessibilité).
export function PublicNav() {
  const path = usePathname()
  const atLogin = path === '/login'
  const cur = (href: string) => (path === href ? 'page' : undefined)
  return (
    <nav aria-label="Compte" className="flex shrink-0 items-center gap-2">
      <Link
        href="/login"
        aria-current={cur('/login')}
        className={`${quiet} aria-[current=page]:bg-[var(--color-accent)]/8 aria-[current=page]:text-[var(--color-accent-light)] max-md:border max-md:border-[var(--color-foreground)]/40 ${atLogin ? 'max-md:hidden' : ''}`}
      >
        <LogIn aria-hidden="true" className="size-[18px] shrink-0 max-md:hidden" />
        Se connecter
      </Link>
      <Link
        href="/signup"
        aria-current={cur('/signup')}
        className={`inline-flex h-11 items-center gap-2 rounded-xl border border-[var(--color-accent)]/45 bg-[var(--color-accent)]/12 px-4 font-[family-name:var(--font-heading)] text-[14.5px] font-bold whitespace-nowrap text-[var(--color-accent-light)] transition-colors hover:bg-[var(--color-accent)]/20 aria-[current=page]:border-[var(--color-accent)] aria-[current=page]:bg-[var(--color-accent)]/20 max-md:px-3.5 max-md:text-sm ${atLogin ? '' : 'max-md:hidden'}`}
      >
        <UserPlus aria-hidden="true" className="size-[18px] shrink-0 max-md:hidden" />
        Créer un compte
      </Link>
    </nav>
  )
}
