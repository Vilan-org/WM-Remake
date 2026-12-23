import { ArrowLeft } from 'lucide-react'
import Link from 'next/link'
import { lineIcon } from './button'

// Retour vers la page parente (M .retour), au-dessus de l'en-tête d'une sous-page ; cible de 44 px.
export function BackLink({ href, children }: { href: string; children: string }) {
  return (
    <Link
      href={href}
      className="-ml-2 inline-flex min-h-11 items-center gap-1.5 self-start rounded-[10px] px-2 text-sm font-semibold whitespace-nowrap text-[var(--color-foreground)]/70 transition-colors hover:bg-[var(--color-surface-light)] hover:text-[var(--color-foreground)]"
    >
      <ArrowLeft className={lineIcon} />
      {children}
    </Link>
  )
}
