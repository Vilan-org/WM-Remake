'use client'

import { Check, CircleHelp, X } from 'lucide-react'
import { useId, useLayoutEffect, useState, type ReactNode } from 'react'
import { iconBtn, line } from '@/components/ui/button'
import { Modal } from '@/components/ui/Modal'

// Nom du déclencheur, quel que soit le titre de la modale (V11 : espace fine insécable avant « ? »).
const HELP = 'Comment ça marche\u202f?'

// Bouton « Comment ça marche ? » (M .help) et sa modale (C17) : /pulls (HowItWorks) et /battle y posent leurs règles. Au téléphone,
// icône seule de 44 px, libellé gardé pour les lecteurs d'écran ; la modale y devient une feuille du bas (M, panneau « aide »).
export function HelpDialog({ children, title = HELP }: { children: ReactNode; title?: string }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  // Page quittée puis gardée par Activity (Cache Components) : on ne la retrouve pas avec l'aide ouverte.
  useLayoutEffect(() => () => setOpen(false), [])

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-3 text-sm font-medium whitespace-nowrap text-[var(--color-foreground)]/80 transition-colors hover:bg-[var(--color-surface-light)] hover:text-[var(--color-foreground)] max-sm:w-11 max-sm:justify-center max-sm:px-0"
      >
        <CircleHelp className="size-5 shrink-0" />
        <span className="max-sm:sr-only">{HELP}</span>
      </button>
      {open && (
        <Modal
          onClose={() => setOpen(false)}
          labelledBy={id}
          placement="sheet"
          className="card-frame relative flex w-full max-w-[680px] max-h-[calc(100dvh-48px)] flex-col overflow-hidden animate-fade-in-up"
        >
          <div className="flex shrink-0 items-center gap-2.5 border-b border-[var(--color-border)] py-3 pr-2.5 pl-5 max-md:pt-1.5 max-md:pr-2 max-md:pb-2.5 max-md:pl-[18px]">
            <h2 id={id} className="inline-flex min-w-0 flex-1 items-center gap-2 text-xl font-bold">
              <CircleHelp className="size-[22px] shrink-0 text-[var(--color-accent)]" />
              {title}
            </h2>
            <button
              type="button"
              // Pas « Fermer » seul : c'est le sélecteur d'extension du bouton de la modale de carte (R§6.8).
              aria-label="Fermer l'aide"
              onClick={() => setOpen(false)}
              className={`${iconBtn} shrink-0 transition-colors`}
            >
              <X className="size-6" />
            </button>
          </div>
          {/* Seule partie qui défile ; focalisable pour défiler au clavier quand les règles dépassent (feuille du téléphone). */}
          <div tabIndex={0} className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-5 pt-4 pb-5 max-md:px-4 max-md:pt-3.5 max-md:pb-[18px] text-sm leading-relaxed text-[var(--color-foreground)]/80 focus-visible:-outline-offset-2">
            {children}
          </div>
          <div className="flex shrink-0 justify-end border-t border-[var(--color-border)] px-5 py-3.5">
            <button type="button" onClick={() => setOpen(false)} className={`${line} max-sm:w-full`}>
              <Check className="size-5 shrink-0" />
              Compris
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
