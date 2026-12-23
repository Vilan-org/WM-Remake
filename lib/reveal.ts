import { useEffect, useRef } from 'react'

// Un échec posé sous son bouton, parfois au bas d'une zone qui défile (« Se déconnecter » : feuille du menu d'avatar, main de /settings) :
// ramené à l'écran. À appeler après l'effet qui ouvre la zone (showModal de la feuille), qui doit l'avoir rendue visible ; ref : l'alerte
// (FormError), ou son enveloppe quand une marge doit la suivre (sans elle, un arrondi de défilement en rogne une fraction de pixel).
export function useRevealAlert<T extends HTMLElement = HTMLParagraphElement>(error: string | null) {
  const ref = useRef<T>(null)
  useEffect(() => {
    if (error) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [error])
  return ref
}
