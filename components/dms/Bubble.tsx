import type { ReactNode } from 'react'
import { formatTime } from '@/lib/format'

// Bulle d'un message (M .msg, .bulle) : fil de /dms, chat de la guilde, aparté « Avec X » du détail d'un échange. Texte libre en
// pre-wrap et wrap-anywhere, auteur lu avant le texte (sr-only), heure du message ; `children` au-dessus du texte (pseudo d'un membre).
export function Bubble({ mine, name, content, at, children }: { mine: boolean; name: string; content: string; at: string; children?: ReactNode }) {
  return (
    <li className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
      <div className={`min-w-0 max-w-[85%] rounded-2xl px-3 py-2 ${mine ? 'bg-[var(--color-accent)]/15' : 'bg-[var(--color-surface-light)]'}`}>
        {children}
        <p className="whitespace-pre-wrap wrap-anywhere text-sm">
          <span className="sr-only">{mine ? 'Toi\u00a0: ' : `${name}\u00a0: `}</span>
          {content}
        </p>
        <time dateTime={at} className="mt-1 block text-right text-xs text-[var(--color-foreground)]/70">{formatTime(at)}</time>
      </div>
    </li>
  )
}
