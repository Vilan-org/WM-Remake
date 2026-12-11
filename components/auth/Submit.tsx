'use client'

import { useSyncExternalStore } from 'react'
import { playBlock, playBlockOff } from '@/components/ui/button'

// false au rendu serveur et à l'hydratation, true ensuite : un envoi natif du HTML statique (GET, mot de passe dans l'adresse) est impossible.
const noop = () => () => {}
export const useHydrated = () => useSyncExternalStore(noop, () => true, () => false)

// disabled natif jusqu'à l'hydratation seulement (aucun focus possible avant) ; ensuite aria-disabled et la garde du submit
// de l'appelant : un bouton pressé n'est jamais disabled sous le focus (le navigateur le poserait sur body). busy : la requête est en
// cours (curseur d'attente) ; off sans elle, rien à envoyer (surface grise, curseur interdit).
export function Submit({ children, off, busy = off }: { children: string; off: boolean; busy?: boolean }) {
  return (
    <button type="submit" disabled={!useHydrated()} aria-disabled={off} className={`${busy ? playBlock : playBlockOff} mt-1`}>
      {children}
    </button>
  )
}
