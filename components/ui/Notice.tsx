import { CircleAlert, Crown, Info, Lock, TriangleAlert, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

// Bandeau d'avertissement (M .avis des échanges, .ench-alerte de l'enchère) : verrou (ambre), information, vente (rouge, role=alert),
// en tête (émeraude), surenchéri (rouge, sans rôle : sa date relative change chaque minute). Icône décorative, celle du genre sauf
// `icon` (contre-offre : les flèches ; vente de l'enchère : le marteau) ; `small` : le bandeau serré du récapitulatif (M .recap-t .avis) ;
// `action` : un lien au bout. Détail et composition d'un échange, détail d'une enchère.
const NOTICE: Record<'lock' | 'info' | 'sale' | 'lead' | 'outbid', [LucideIcon, string, string]> = {
  lock: [Lock, 'bg-amber-400/7 shadow-[inset_0_0_0_1px_rgb(251_191_36/0.28)]', 'text-amber-400'],
  info: [Info, 'bg-[var(--color-surface-light)]', 'text-[var(--color-accent-light)]'],
  sale: [CircleAlert, 'bg-red-400/8 shadow-[inset_0_0_0_1px_rgb(248_113_113/0.35)]', 'text-red-400'],
  lead: [Crown, 'bg-[var(--color-accent)]/10 shadow-[inset_0_0_0_1px_rgb(52_211_153/0.4)]', 'text-[var(--color-accent)]'],
  outbid: [TriangleAlert, 'bg-red-400/10 shadow-[inset_0_0_0_1px_rgb(248_113_113/0.45)]', 'text-red-400'],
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
