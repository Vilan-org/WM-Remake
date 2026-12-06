'use client'

import type { MouseEvent } from 'react'

// Lien d'évitement (WCAG 2.4.1), premier arrêt de Tab : focalise main (tabIndex -1) sans toucher à l'adresse, pas d'ancre à id fixe.
export function SkipLink() {
  const skip = (e: MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault()
    document.querySelector<HTMLElement>('main')?.focus()
  }
  return (
    <a
      href="#"
      onClick={skip}
      className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[70] focus:rounded-xl focus:bg-[var(--color-accent)] focus:px-4 focus:py-3 focus:text-sm focus:font-semibold focus:text-[var(--color-accent-foreground)]"
    >
      Aller au contenu
    </a>
  )
}
