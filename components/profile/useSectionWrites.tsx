'use client'

import { useEffect, useRef, useState } from 'react'
import { apiOnce, UNSURE, unsure, userMessage } from '@/lib/api'

// Échec d'une écriture (role=alert) et l'état affiché de sa section à son départ : l'alerte tombe dès que cet état change.
type Fail = { text: string; at: string }

// Écritures par section d'un éditeur de son profil (M4b-24, Task 12) : la section « Profil » de /settings (avatar, bio) et la vitrine de
// /profile (modale « Ma vitrine »). Une écriture par section à la fois (busy : aria-disabled et garde, jamais disabled) ; une clé apiOnce
// par intention ; des générations par section : une lecture les avance toutes (bump), une écriture la sienne à son départ et à son
// arrivée, et une lecture n'applique que les sections dont la génération n'a pas bougé depuis son départ (gen) ; l'alerte d'un échec,
// attachée à l'état affiché au départ ; la cible du focus quand le contrôle focalisé disparaît (refocusTo).
export function useSectionWrites<P extends string>() {
  const [fails, setFails] = useState<Partial<Record<P, Fail>>>({})
  const [busy, setBusy] = useState<Partial<Record<P, boolean>>>({})
  const inflight = useRef(new Set<P>())
  // Clés apiOnce par section, et les sections dont une requête est en vol (sa clé reste tant que son issue est inconnue).
  const keys = useRef(new Map<P, Map<string, string>>())
  const writing = useRef(new Set<P>())
  const gens = useRef(new Map<P, number>())
  // Prise après le rendu, si le focus est tombé sur body ou sur la modale qui l'a repris (Modal) : croix d'un emplacement de « Ma vitrine ».
  const refocus = useRef<(() => HTMLElement | null | undefined) | null>(null)

  useEffect(() => {
    const el = refocus.current?.()
    if (!el) return
    refocus.current = null
    const a = document.activeElement
    if (a === document.body || a?.matches('[role="dialog"]')) el.focus()
  })

  const keysOf = (p: P) => keys.current.get(p) ?? keys.current.set(p, new Map()).get(p)!
  const gen = (p: P) => gens.current.get(p) ?? 0
  const bump = (p: P) => {
    gens.current.set(p, gen(p) + 1)
    return gen(p)
  }
  // Section relue : une relance est une nouvelle intention, qu'une clé gardée rejouerait avec une réponse ancienne (modifiée ailleurs
  // entre-temps). Jamais pendant une requête de la section, dont l'issue n'est pas encore connue.
  const forget = (p: P) => {
    if (!writing.current.has(p)) keysOf(p).clear()
  }

  // Écriture d'une section par apiOnce. Lève le texte de l'échec, avec l'erreur en cause : refus du serveur, ou issue incertaine (5xx, réseau,
  // 2xx au corps illisible ou sans sa clé, `valid`) dont apiOnce garde la clé.
  async function send<T>(p: P, intent: string, path: string, init: RequestInit, valid: (r: T) => boolean): Promise<T> {
    // Seule la clé de cette intention vaut encore : une autre, gardée, rejouerait sa réponse stockée (X incertain, puis Y, puis X : le X
    // stocké, la base à Y). Chaque écriture pose une valeur : la refaire sous une clé neuve est sans danger.
    const kept = keysOf(p)
    for (const k of kept.keys()) if (k !== intent) kept.delete(k)
    bump(p)
    writing.current.add(p)
    try {
      const r = await apiOnce<T | null>(kept, intent, path, init)
      if (!r || !valid(r)) throw new Error('Réponse illisible')
      return r
    } catch (e) {
      throw new Error(userMessage(e, unsure(e) ? UNSURE : 'L\'action n\'a pas abouti.'), { cause: e })
    } finally {
      writing.current.delete(p)
      bump(p)
    }
  }
  async function guard(p: P, fn: () => Promise<void>) {
    if (inflight.current.has(p)) return
    inflight.current.add(p)
    setBusy((b) => ({ ...b, [p]: true }))
    try {
      await fn()
    } finally {
      inflight.current.delete(p)
      setBusy((b) => ({ ...b, [p]: false }))
    }
  }
  const fail = (p: P, text: string | null, at = '') => setFails((f) => ({ ...f, [p]: text === null ? undefined : { text, at } }))
  // Section seule : son échec en alerte, attaché à son état affiché au départ (shown).
  const act = (p: P, shown: string, fn: () => Promise<void>) => guard(p, () => {
    fail(p, null)
    return fn().catch((e: Error) => fail(p, e.message, shown))
  })
  // L'alerte de la section, tant que son état affiché (shown) est celui du départ de l'écriture.
  const alert = (p: P, shown: string) => {
    const f = fails[p]
    return f && f.at === shown && <p role="alert" className="text-sm font-medium text-red-400">{f.text}</p>
  }
  const refocusTo = (target: () => HTMLElement | null | undefined) => {
    refocus.current = target
  }
  return { busy, gen, bump, forget, send, guard, fail, act, alert, refocusTo }
}
