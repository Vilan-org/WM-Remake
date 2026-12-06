'use client'

import type { MouseEvent } from 'react'

// Lien d'évitement (WCAG 2.4.1), premier arrêt de Tab : focalise main sans toucher à l'adresse, pas d'ancre à id fixe.
// tabindex=-1 le temps du saut seulement : permanent, un clic dans main y poserait le focus (MDN, tabindex), et sous Safari, où un
// bouton cliqué ne prend pas le focus, main remplacerait body dans les gardes « activeElement === body » des pages.
export function SkipLink() {
  const skip = (e: MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault()
    const main = document.querySelector<HTMLElement>('main')
    if (!main) return
    main.tabIndex = -1
    main.addEventListener('blur', () => main.removeAttribute('tabindex'), { once: true })
    main.focus()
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
