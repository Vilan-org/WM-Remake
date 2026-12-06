'use client'

import { useEffect, useRef } from 'react'
import { useShop } from '@/components/shop/ShopProvider'
import { checkAchievements } from '@/lib/achievements-check'

// Succès atteints sans visite de /achievements (J12) : vérifiés au montage de la coquille et à chaque relecture de la boutique, au plus une
// fois par 5 min. Les compteurs ne sont relus que sur un envoi neuf qui débloque : la promesse déjà vue, rendue à nouveau dans la fenêtre,
// est ignorée (sinon chaque relecture en relancerait une, en boucle pendant 5 min).
export function AchievementsSync() {
  const { state, reload } = useShop()
  const seen = useRef<Promise<number | null> | null>(null)
  useEffect(() => {
    const sent = checkAchievements()
    if (sent === seen.current) return
    seen.current = sent
    void sent.then((n) => { if (n !== null && n > 0) void reload() })
  }, [state, reload])
  return null
}
