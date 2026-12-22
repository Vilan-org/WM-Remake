'use client'

import { useSyncExternalStore } from 'react'
import { api } from './api'

export type Prefs = { sounds: boolean; hideSensitive: boolean; reduceMotion: boolean; ready: boolean }

// Tant que la lecture n'est pas finie : images sensibles masquées, aucun son, la préférence de mouvement du système seule.
const LOADING: Prefs = { sounds: false, hideSensitive: true, reduceMotion: false, ready: false }
let state = LOADING
let loading = false
// Génération : une lecture partie avant un enregistrement (setPrefs) n'écrase pas la valeur enregistrée.
let gen = 0
const listeners = new Set<() => void>()

// Cache de module : une seule lecture par chargement de page, partagée par toutes les cartes.
export function subscribePrefs(listener: () => void) {
  listeners.add(listener)
  if (!state.ready && !loading) {
    loading = true
    const g = gen
    api<{ sounds?: unknown; hide_sensitive?: unknown; reduce_motion?: unknown } | null>('/api/settings/preferences')
      .then((p) => {
        if (typeof p?.sounds !== 'boolean' || typeof p.hide_sensitive !== 'boolean' || typeof p.reduce_motion !== 'boolean') {
          throw new Error('préférences illisibles')
        }
        if (g === gen) setPrefs({ sounds: p.sounds, hideSensitive: p.hide_sensitive, reduceMotion: p.reduce_motion })
      })
      // Échec ou corps inattendu : on reste en mode prudent, le prochain montage réessaie.
      .catch(() => { loading = false })
  }
  return () => { listeners.delete(listener) }
}

// Après un enregistrement réussi (/settings) : cartes, sons et mouvement suivent sans rechargement. « Réduire les animations » (O10) : la
// classe reduce-motion de html, que lisent les variantes motion-safe et motion-reduce et la règle qui fige le mouvement (app/globals.css).
// shortcut: la classe arrive avec la lecture des préférences (premier montage de la coquille, PrefsSync) ; le premier rendu d'une page
// chargée en entier suit la seule préférence du système jusque-là ; la poser au rendu du serveur (cookie) si cet instant gêne.
export function setPrefs(p: Omit<Prefs, 'ready'>) {
  gen++
  state = { ...p, ready: true }
  if (typeof document !== 'undefined') document.documentElement.classList.toggle('reduce-motion', p.reduceMotion)
  listeners.forEach((l) => l())
}

// Hors React (lib/sounds.ts) : l'état courant, prudent tant que la lecture n'est pas finie.
export const currentPrefs = (): Prefs => state

export function usePrefs(): Prefs {
  return useSyncExternalStore(subscribePrefs, () => state, () => LOADING)
}

const REDUCE = '(prefers-reduced-motion: reduce)'
// Mouvement réduit pour le code (révélation, défilement d'un fil) : la préférence du système ou « Réduire les animations » (O10).
export const reducedMotion = (): boolean => state.reduceMotion || matchMedia(REDUCE).matches
function onMotionChange(cb: () => void) {
  const query = matchMedia(REDUCE)
  query.addEventListener('change', cb)
  const off = subscribePrefs(cb)
  return () => {
    query.removeEventListener('change', cb)
    off()
  }
}
export const useReducedMotion = (): boolean => useSyncExternalStore(onMotionChange, reducedMotion, () => false)
