'use client'

import { ShoppingBag } from 'lucide-react'
import { useRef } from 'react'
import { ShopOffers } from '@/components/shop/ShopOffers'
import { useShop } from '@/components/shop/ShopProvider'
import { useStripeRedirect } from '@/components/shop/useStripeRedirect'
import { Amount } from '@/components/ui/Amount'
import { LoadError } from '@/components/ui/LoadError'
import { Loading } from '@/components/ui/Loading'
import { SheetDialog } from '@/components/ui/SheetDialog'
import { apiOnce } from '@/lib/api'
import type { ShopItem } from '@/lib/shop'

const CHECKOUT_FAILED = 'Le paiement n\'a pas pu démarrer.'

// Modale boutique (G21) : enveloppe de ShopOffers, qui lit la boutique partagée et porte les envois vers Stripe. Boîte « jeu » de M
// (paquets--boutique) : sac et titre, solde à côté (lu, jamais « 0 » sur une lecture en échec), 680 px au bureau, feuille au téléphone.
export function ShopDialog({ onClose, notice = null }: { onClose: () => void; notice?: string | null }) {
  const { state, failed, reload } = useShop()
  const { busy, error, go, portal } = useStripeRedirect<ShopItem>()
  // Une clé par intention d'achat, gardée tant que l'issue est inconnue (relance = même Checkout côté serveur).
  const keys = useRef(new Map<string, string>())

  const buy = (item: ShopItem) =>
    go(item, CHECKOUT_FAILED, () => apiOnce(keys.current, item, '/api/stripe/checkout', { method: 'POST', body: JSON.stringify({ item }) }))

  return (
    <SheetDialog
      onClose={onClose}
      icon={ShoppingBag}
      title="Boutique"
      sub={state && !failed ? <Amount n={state.me.balance} /> : undefined}
      closeLabel="Fermer la boutique"
      body="grid gap-3.5"
    >
      {notice && <p role="status" className="text-sm font-medium">{notice}</p>}
      {failed ? (
        <LoadError onRetry={() => void reload()} text="Impossible de charger la boutique." />
      ) : state === null ? (
        <Loading label="Chargement de la boutique…" />
      ) : (
        <ShopOffers state={state} busy={busy} error={error} onBuy={(item) => void buy(item)} onPortal={() => void portal()} />
      )}
    </SheetDialog>
  )
}
