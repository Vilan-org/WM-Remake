'use client'

import { usePrefs } from '@/lib/prefs'

// « Réduire les animations » sur toute la coquille (O10) : la lecture des préférences, partagée avec les cartes (lib/prefs.ts), pose la
// classe reduce-motion de html dès la première page, sans attendre une carte.
export function PrefsSync() {
  usePrefs()
  return null
}
