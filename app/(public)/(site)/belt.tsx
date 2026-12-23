'use client'

import { Pause, Play } from 'lucide-react'
import { useState, type ReactNode } from 'react'

// Tapis de cartes de l'accueil (M .belt-w) : le décor défile plus de 5 s, d'où ce bouton qui l'arrête et le relance (WCAG 2.2.2), de
// 44 px, nom fixe et état dans aria-pressed ; caché en mouvement réduit, où rien ne défile. ready : la lecture des cartes est finie
// (réussie ou non) ; le chargement rend le même tapis, en dos de carte, sans le drapeau.
export function Belt({ children, ready }: { children: ReactNode; ready: boolean }) {
  const [paused, setPaused] = useState(false)
  return (
    <div className="relative" data-paused={paused || undefined} data-ready={ready ? '' : undefined}>
      {children}
      <button
        type="button"
        aria-label="Mettre en pause le défilement"
        aria-pressed={paused}
        onClick={() => setPaused((p) => !p)}
        className="absolute right-[max(16px,calc((100%_-_1200px)/2))] bottom-0 grid size-11 place-items-center rounded-full border border-[var(--color-foreground)]/40 bg-[var(--color-surface)] text-[var(--color-foreground)]/70 hover:bg-[var(--color-surface-light)] hover:text-[var(--color-foreground)] motion-reduce:hidden"
      >
        {paused ? <Play aria-hidden="true" className="size-4 fill-current" /> : <Pause aria-hidden="true" className="size-4 fill-current" />}
      </button>
    </div>
  )
}
