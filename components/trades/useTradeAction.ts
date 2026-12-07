'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { useShop } from '@/components/shop/ShopProvider'
import { toast } from '@/components/ui/toast'
import { apiOnce, calendarTz, UNSURE as UNCONFIRMED, unsure, userMessage } from '@/lib/api'
import type { Trade, TradeStatus } from './types'

// Toasts (P19).
const DONE = { accept: 'Échange accepté.', decline: 'Échange refusé.', cancel: 'Échange annulé.' } as const
export type TradeAction = keyof typeof DONE
// Réponse perdue ou 5xx : l'action a pu avoir lieu ; relancée, elle garde sa clé (apiOnce) et le serveur rejoue sa réponse.
const UNSURE = `${UNCONFIRMED} L'échange se met à jour.`

// Accepter, refuser ou annuler un échange, depuis son détail ou la liste (M4-15, M6c). Une action à la fois : busy pour aria-disabled,
// et une garde. applied reçoit l'échange rendu par le serveur ; refused relit après un refus (l'échange a changé ailleurs).
// error : échec de la dernière action (role=alert chez l'appelant). Un refus reste jusqu'à l'action suivante (status null) ; une issue
// inconnue, tant que l'échange `id` garde le statut qu'il avait au clic.
export function useTradeAction({ applied, refused }: { applied(t: Trade): void; refused(): Promise<unknown> }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ id: string; text: string; status: TradeStatus | null } | null>(null)
  const inflight = useRef(false)
  const keys = useRef(new Map<string, string>())
  const { reload } = useShop()
  // Page quittée puis gardée par Activity : on ne la retrouve pas avec l'alerte d'une action d'avant.
  useLayoutEffect(() => () => setError(null), [])

  async function act(t: Pick<Trade, 'id' | 'status'>, action: TradeAction) {
    if (inflight.current) return
    // Avant tout await : un poll appliqué pendant la requête (l'action faite, réponse lente) ne doit pas recevoir son incertitude.
    const at = t.status
    inflight.current = true
    setBusy(true)
    setError(null)
    try {
      const r = await apiOnce<{ status: string; trade: Trade } | null>(keys.current, `${action}:${t.id}`, `/api/trades/${t.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ action }),
        headers: calendarTz(),
      })
      // 2xx au corps illisible : la clé reste (apiOnce), une issue inconnue.
      if (!r?.trade) throw new Error('réponse illisible')
      applied(r.trade)
      toast(DONE[action])
    } catch (e) {
      // Issue inconnue (5xx, réseau) : la clé reste, la relance rejoue ; le message tombe dès qu'une lecture change le statut.
      if (unsure(e)) setError({ id: t.id, text: userMessage(e, UNSURE), status: at })
      else {
        setError({ id: t.id, text: userMessage(e, 'L\'action n\'a pas abouti.'), status: null })
        await refused()
      }
    } finally {
      inflight.current = false
      setBusy(false)
      // Solde et compteurs de la barre (échanges en attente) : un échange accepté déplace des wikibidous.
      void reload()
    }
  }

  return { act, busy, error }
}
