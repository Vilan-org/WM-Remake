import { ArrowLeftRight, CircleAlert, Info, Lock, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

// Avertissements d'un échange (M .avis) : verrou (ambre), information, vente (rouge, role=alert). Icône décorative, celle du genre sauf
// `icon` (contre-offre : les flèches) ; `small` : le bandeau serré du récapitulatif (M .recap-t .avis) ; `action` : un lien au bout.
// Détail d'un échange et composition.
const NOTICE: Record<'lock' | 'info' | 'sale', [LucideIcon, string, string]> = {
  lock: [Lock, 'bg-amber-400/7 shadow-[inset_0_0_0_1px_rgb(251_191_36/0.28)]', 'text-amber-400'],
  info: [Info, 'bg-[var(--color-surface-light)]', 'text-[var(--color-accent-light)]'],
  sale: [CircleAlert, 'bg-red-400/8 shadow-[inset_0_0_0_1px_rgb(248_113_113/0.35)]', 'text-red-400'],
}
export function Notice({ kind, icon, small, action, children }: {
  kind: keyof typeof NOTICE
  icon?: LucideIcon
  small?: boolean
  action?: ReactNode
  children: ReactNode
}) {
  const [Base, box, tone] = NOTICE[kind]
  const Icon = icon ?? Base
  return (
    <div role={kind === 'sale' ? 'alert' : undefined} className={`flex gap-2.5 text-[var(--color-foreground)]/80 [&_b]:font-semibold [&_b]:text-[var(--color-foreground)] ${small ? 'rounded-xl px-2.5 py-1.5 text-[12.5px] leading-snug' : 'rounded-[14px] px-3.5 py-3 text-[13.5px] leading-[1.45]'} ${box}`}>
      <Icon aria-hidden="true" className={`mt-px size-[19px] shrink-0 ${tone}`} />
      <p className="min-w-0 flex-1 wrap-anywhere">{children}</p>
      {action}
    </div>
  )
}

// Flèches d'échange de l'original (lucide arrow-left-right, R§6.8) dans leur rond émeraude (M .swap), décoratives ; taille et icône
// posées par l'appelant. Face-à-face du détail, entre les côtés de la composition et dans son récapitulatif.
export function Swap({ className, icon }: { className: string; icon: string }) {
  return (
    <span aria-hidden="true" className={`grid place-items-center rounded-full bg-[var(--color-background)] text-[var(--color-accent-light)] shadow-[inset_0_0_0_2px_rgb(52_211_153/0.45),0_0_24px_-6px_rgb(52_211_153/0.5)] ${className}`}>
      <ArrowLeftRight className={icon} />
    </span>
  )
}
