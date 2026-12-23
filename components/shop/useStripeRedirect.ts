'use client'

import { useEffect, useRef, useState } from 'react'
import { api, userMessage } from '@/lib/api'
import { PORTAL_FAILED, stripeUrl } from '@/lib/shop'

// Envoi vers Stripe (Checkout, Portail) de la boutique et de « Abonnement » de /settings : un envoi à la fois (garde synchrone : deux
// clics dans le même tour de rendu ne partent pas deux fois), seule une page de Stripe est suivie, l'échec est dit (error, role=alert
// chez l'appelant). busy : l'intention en cours. Retour par l'historique depuis Stripe (page restaurée avec l'envoi encore marqué en
// cours) : l'envoi est rendu.
export function useStripeRedirect<T extends string = never>() {
  const [busy, setBusy] = useState<T | 'portal' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const sending = useRef(false)

  useEffect(() => {
    const back = (e: PageTransitionEvent) => {
      if (e.persisted) { sending.current = false; setBusy(null) }
    }
    window.addEventListener('pageshow', back)
    return () => window.removeEventListener('pageshow', back)
  }, [])

  async function go(intent: T | 'portal', fallback: string, call: () => Promise<{ url?: unknown } | null>) {
    if (sending.current) return
    sending.current = true
    setBusy(intent)
    setError(null)
    try {
      const url = stripeUrl(await call())
      if (!url) throw new Error('url')
      window.location.assign(url)
    } catch (e) {
      sending.current = false
      setBusy(null)
      setError(userMessage(e, fallback))
    }
  }
  const portal = () => go('portal', PORTAL_FAILED, () => api('/api/stripe/portal', { method: 'POST' }))
  return { busy, error, go, portal }
}
