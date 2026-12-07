'use client'

import { Check, CircleHelp } from 'lucide-react'
import { useLayoutEffect, useState, type ReactNode } from 'react'
import { headerAction, line } from '@/components/ui/button'
import { SheetDialog } from '@/components/ui/SheetDialog'

// Nom du déclencheur, quel que soit le titre de la modale (V11 : espace fine insécable avant « ? »).
const HELP = 'Comment ça marche\u202f?'

// Bouton « Comment ça marche ? » (M .help) et sa modale (C17) : /pulls (HowItWorks) et /battle y posent leurs règles. Au téléphone,
// icône seule de 44 px, libellé gardé pour les lecteurs d'écran ; la modale y devient une feuille du bas (M, panneau « aide »).
export function HelpDialog({ children, title = HELP }: { children: ReactNode; title?: string }) {
  const [open, setOpen] = useState(false)
  // Page quittée puis gardée par Activity (Cache Components) : on ne la retrouve pas avec l'aide ouverte.
  useLayoutEffect(() => () => setOpen(false), [])
  const close = () => setOpen(false)

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className={headerAction}
      >
        <CircleHelp className="size-5 shrink-0" />
        <span className="max-sm:sr-only">{HELP}</span>
      </button>
      {open && (
        <SheetDialog
          onClose={close}
          icon={CircleHelp}
          title={title}
          closeLabel="Fermer l'aide"
          body="space-y-6 text-sm leading-relaxed text-[var(--color-foreground)]/80"
          footer={
            <button type="button" onClick={close} className={`${line} max-sm:w-full`}>
              <Check className="size-5 shrink-0" />
              Compris
            </button>
          }
        >
          {children}
        </SheetDialog>
      )}
    </>
  )
}
