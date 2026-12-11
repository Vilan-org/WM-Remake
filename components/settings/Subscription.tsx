'use client'

import { Check, ExternalLink, Sparkles } from 'lucide-react'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { SECTIONS } from '@/components/settings/sections'
import { proPerks } from '@/components/shop/ShopOffers'
import { useShop } from '@/components/shop/ShopProvider'
import { line, proLine } from '@/components/ui/button'
import { Loading } from '@/components/ui/Loading'
import { ProBadge } from '@/components/ui/ProBadge'
import { ReadError, Section } from '@/components/ui/Section'
import { api, userMessage } from '@/lib/api'
import { formatPrice, liveSubscription, PORTAL_FAILED, SHOP, stripeUrl, type ShopState } from '@/lib/shop'

type Me = ShopState['me']

const PAST_DUE = 'Le dernier paiement a échoué\u00a0: ton abonnement Pro est suspendu. Mets à jour ton moyen de paiement.'

// 2xx sans `me` lisible : une lecture en échec.
const readMe = (r: ShopState | null): Me | null => {
  const me = r?.me
  const sub = me?.subscription
  return me && typeof me.has_customer === 'boolean' && typeof me.is_vip === 'boolean' && (sub == null || typeof sub.status === 'string') ? me : null
}
const dateFr = (iso: string | null | undefined): string | null => {
  const d = iso ? new Date(iso) : null
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : null
}

// Phrase d'état (G4, G20) : l'abonnement d'abord, les avantages de l'équipe ensuite.
export function statusText(me: Me): string {
  const s = me.subscription
  if (!s || !liveSubscription(s)) return me.is_vip ? 'Avantages Pro accordés par l\'équipe.' : 'Tu n\'as pas d\'abonnement.'
  if (s.status === 'past_due' || s.status === 'unpaid') return PAST_DUE
  if (s.status !== 'active' && s.status !== 'trialing') return 'Ton abonnement Pro n\'est pas actif pour l\'instant.'
  const end = dateFr(s.current_period_end)
  // cancel_at : fin fixée à une date (Portail, API), prioritaire ; sinon la fin de période (G20).
  if (s.cancel_at_period_end || s.cancel_at) {
    const until = dateFr(s.cancel_at) ?? end
    return `Abonnement Pro résilié\u00a0: tu restes Pro ${until ? `jusqu'au ${until}` : 'jusqu\'à la fin de la période'}.`
  }
  return `Abonnement Pro actif.${end ? ` Prochain renouvellement le ${end}.` : ''}`
}

// « Abonnement » de /settings : statut lu de /api/shop (lecture propre à la section, relue au retour du Portail), Portail de Stripe (G21).
// Bloc violet de la boutique (M .set-pro .shop-pro) : prix, statut, avantages lus des règles de la coquille (proPerks de la boutique), actions.
export function Subscription() {
  const { openShop, state } = useShop()
  // null : en lecture ; false : lecture en échec.
  const [me, setMe] = useState<Me | null | false>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Garde synchrone : deux clics dans le même tour de rendu ne partent pas deux fois.
  const sending = useRef(false)
  // Une réponse partie avant une lecture plus récente est périmée.
  const gen = useRef(0)

  // quiet : relecture en arrière-plan, un échec garde l'affichage.
  const read = (quiet: boolean) => {
    const g = ++gen.current
    api<ShopState | null>('/api/shop').then(readMe, () => null).then((m) => {
      if (g !== gen.current) return
      if (m) setMe(m)
      else if (!quiet) setMe(false)
    })
  }
  // À chaque affichage (Activity compris), au retour au premier plan et au retour par l'historique depuis le Portail (page restaurée).
  const onShow = useEffectEvent((quiet: boolean) => read(quiet))
  useEffect(() => {
    onShow(false)
    const visible = () => { if (document.visibilityState === 'visible') onShow(true) }
    const back = (e: PageTransitionEvent) => {
      if (!e.persisted) return
      sending.current = false
      setBusy(false)
      onShow(true)
    }
    document.addEventListener('visibilitychange', visible)
    window.addEventListener('pageshow', back)
    return () => {
      document.removeEventListener('visibilitychange', visible)
      window.removeEventListener('pageshow', back)
    }
  }, [])

  // « Réessayer » disparaît avec l'erreur : le focus attend sur le titre.
  const retry = () => {
    document.getElementById(SECTIONS.subscription.id)?.focus()
    setMe(null)
    read(false)
  }

  async function portal() {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    setError(null)
    try {
      const url = stripeUrl(await api<{ url?: unknown } | null>('/api/stripe/portal', { method: 'POST' }))
      if (!url) throw new Error('url')
      window.location.assign(url)
    } catch (e) {
      sending.current = false
      setBusy(false)
      setError(userMessage(e, PORTAL_FAILED))
    }
  }

  // Rien à gérer ni d'avantages de l'équipe : l'offre de la boutique.
  const offer = !!me && !liveSubscription(me.subscription) && !me.is_vip
  return (
    <Section {...SECTIONS.subscription} ready={me !== null}>
      {me === null ? (
        <Loading label="Chargement de l'abonnement" />
      ) : me === false ? (
        <ReadError onRetry={retry}>Ton abonnement n&apos;a pas pu être chargé.</ReadError>
      ) : (
        <div className="space-y-3.5 rounded-2xl border border-violet-400/40 bg-violet-500/10 p-4 max-md:p-3.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <ProBadge />
            <p className="text-sm font-semibold">{statusText(me)}</p>
            <p className="ml-auto text-sm text-[var(--color-foreground)]/70">
              <span className="font-[family-name:var(--font-heading)] text-lg font-extrabold text-[var(--color-foreground)]">{formatPrice(SHOP.pro_monthly.cents)}</span> par mois
            </p>
          </div>
          {state && (
            <ul className="grid gap-x-6 gap-y-1.5 text-sm md:grid-cols-2">
              {proPerks(state.rules).map((p) => (
                <li key={p} className="flex gap-2"><Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-violet-300" />{p}</li>
              ))}
            </ul>
          )}
          {(offer || me.has_customer) && (
            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2.5">
              {offer && (
                <button type="button" aria-haspopup="dialog" onClick={openShop} className={proLine}>
                  <Sparkles aria-hidden="true" className="size-[18px] shrink-0" />
                  Voir l&apos;abonnement
                </button>
              )}
              {me.has_customer && (
                <button type="button" aria-disabled={busy || undefined} onClick={() => void portal()} className={`${line} bg-black/30`}>
                  <ExternalLink aria-hidden="true" className="size-[18px] shrink-0" />
                  Gérer mon abonnement
                </button>
              )}
              <p className="flex-[1_1_260px] text-[13px] text-[var(--color-foreground)]/70">
                {me.has_customer ? 'Factures, moyen de paiement et résiliation\u00a0: sur la page sécurisée de Stripe.' : 'Paiement par carte, via Stripe.'}
              </p>
            </div>
          )}
          <p role="status" className="text-sm text-[var(--color-foreground)]/70 empty:absolute">{busy ? 'Redirection vers Stripe…' : ''}</p>
          {error && <p role="alert" className="text-sm font-medium text-red-400">{error}</p>}
        </div>
      )}
    </Section>
  )
}
