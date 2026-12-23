'use client'

import { useSyncExternalStore, type ComponentProps } from 'react'

// Ancre vers une section de la page (sommaire de /settings, des pages légales), passée par l'historique de Next. Un <a href="#id"> natif
// pose une entrée d'historique sans état, que le routeur ignore au Retour (next/dist/client/components/app-router.js, handlePopState :
// « if (!state) return ») : l'adresse revenait, la page quittée restait. history.pushState, que Next intègre à son routeur (docs
// 01-app/01-getting-started/04-linking-and-navigating.md, « Native History API »), recopie son état dans l'entrée.
const listeners = new Set<() => void>()
function subscribe(cb: () => void) {
  listeners.add(cb)
  // popstate : Retour d'ancre en ancre ; hashchange : ancre tapée dans l'adresse.
  window.addEventListener('popstate', cb)
  window.addEventListener('hashchange', cb)
  return () => {
    listeners.delete(cb)
    window.removeEventListener('popstate', cb)
    window.removeEventListener('hashchange', cb)
  }
}

// Ancre de l'adresse (« #id », « » sans ancre et au prérendu).
export const useHash = () => useSyncExternalStore(subscribe, () => location.hash, () => '')

export function AnchorLink({ href, ...rest }: Omit<ComponentProps<'a'>, 'href' | 'onClick'> & { href: `#${string}` }) {
  return (
    <a
      {...rest}
      href={href}
      onClick={(e) => {
        // Nouvel onglet, nouvelle fenêtre : laissé au navigateur.
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
        e.preventDefault()
        // La même ancre ne pose pas d'entrée, comme la navigation native.
        if (location.hash !== href) history.pushState(null, '', href)
        // Ce que fait l'ancre native (HTML, « scroll to the fragment ») : la cible à l'écran (sa scroll-margin comprise), puis le focus si elle
        // le prend (tabIndex -1).
        const target = document.getElementById(href.slice(1))
        target?.scrollIntoView()
        target?.focus({ preventScroll: true })
        listeners.forEach((cb) => cb())
      }}
    />
  )
}
