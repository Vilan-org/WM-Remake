import { Check, CreditCard, ExternalLink, Lock, Sparkles } from 'lucide-react'
import Link from 'next/link'
import { Amount } from '@/components/ui/Amount'
import { TONES } from '@/components/ui/Badge'
import { line, link, proCta } from '@/components/ui/button'
import { pic, proPanel } from '@/components/ui/panel'
import { ProBadge } from '@/components/ui/ProBadge'
import { WCoin } from '@/components/ui/WCoin'
import { every, formatInt } from '@/lib/format'
import { formatPrice, SHOP, type ShopItem, type ShopState } from '@/lib/shop'

type Props = {
  state: ShopState
  busy: ShopItem | 'portal' | null
  error: string | null
  onBuy: (item: ShopItem) => void
  onPortal: () => void
}

// Avantages Pro, lus des seules règles de wm.config (D:629), jamais d'un texte en dur.
const proPerks = (rules: ShopState['rules']): string[] => [
  `Un paquet ${every(rules.pack_period_s.pro)} au lieu de ${every(rules.pack_period_s.free)}`,
  `Un paquet Pro de ${formatInt(rules.pro_daily_size)} cartes chaque jour, sans aucune commune`,
  `${formatInt(rules.max_concurrent_auctions.pro)} ventes en même temps au lieu de ${formatInt(rules.max_concurrent_auctions.free)}`,
  `L'historique détaillé des ventes sur ${formatInt(rules.sales_detail_days)} jours`,
  `${formatInt(rules.battle_quota.pro)} défis de bataille par jour au lieu de ${formatInt(rules.battle_quota.free)}`,
]

// Le bloc violet (M .shop-pro), partagé par la boutique et « Abonnement » de /settings (M .set-pro .shop-pro) : avantages à coches
// (M .shop-adv, deux colonnes dès md), prix (M .price), bouton du Portail de Stripe (M .set-pro .btn-line, sur un voile sombre).
export function ProPerks({ rules }: { rules: ShopState['rules'] }) {
  return (
    <ul className="grid gap-x-[18px] gap-y-2 text-sm leading-[1.35] text-[var(--color-foreground)]/80 md:grid-cols-2">
      {proPerks(rules).map((p) => (
        <li key={p} className="flex gap-2"><Check aria-hidden="true" strokeWidth={2.6} className="mt-px size-[18px] shrink-0 text-violet-300" />{p}</li>
      ))}
    </ul>
  )
}
export function ProPrice() {
  return (
    <p className="ml-auto text-sm text-[var(--color-foreground)]/70">
      <b className="font-[family-name:var(--font-heading)] text-[22px] font-extrabold text-[var(--color-foreground)]">{formatPrice(SHOP.pro_monthly.cents)}</b> par mois
    </p>
  )
}
export function PortalButton({ off, onClick }: { off: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-disabled={off || undefined} onClick={() => { if (!off) onClick() }} className={`${line} bg-black/30`}>
      <ExternalLink aria-hidden="true" className="size-[18px] shrink-0" />
      Gérer mon abonnement
    </button>
  )
}

// Les deux offres de la boutique (G21) au dessin de M (paquets--boutique), présentation pure. Sans la tuile « Recharge de paquets » ni
// l'avantage « De meilleures chances de rareté » de M (V8, « pas maintenant » : écart E18) : la tuile des wikibidous tient seule sa rangée.
export function ShopOffers({ state, busy, error, onBuy, onPortal }: Props) {
  const { rules, me, maintenance } = state
  const price = formatPrice(SHOP.pro_monthly.cents)
  const wbPrice = formatPrice(SHOP.wb_2500.cents)
  const wb = formatInt(rules.wb_2500)
  // Un abonnement non terminal (même impayé) se gère au Portail : un second Checkout serait refusé (G9).
  const managed = me.subscription !== null && !['canceled', 'incomplete_expired'].includes(me.subscription.status)
  const locked = busy !== null || maintenance
  const buy = (item: ShopItem) => () => { if (!locked) onBuy(item) }

  return (
    <div className="grid gap-3.5">
      {maintenance && <p role="status" className="rounded-xl border border-amber-400/40 px-3 py-2 text-sm">La boutique est fermée pendant la maintenance.</p>}
      <section className={proPanel}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <ProBadge />
          <h3 className="text-[22px] leading-[1.15] font-extrabold">Abonnement Pro</h3>
          <ProPrice />
        </div>
        <ProPerks rules={rules} />
        {managed ? (
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2.5">
            {me.is_pro && <p className="text-sm font-semibold">Tu es membre Pro.</p>}
            <PortalButton off={busy !== null} onClick={onPortal} />
          </div>
        ) : me.is_vip ? (
          <p className="text-sm font-semibold">Avantages Pro accordés par l&apos;équipe.</p>
        ) : (
          <button type="button" aria-label={`S'abonner à Pro pour ${price} par mois`} aria-disabled={locked || undefined} onClick={buy('pro_monthly')} className={`${proCta} justify-self-start max-md:justify-self-stretch`}>
            <Sparkles aria-hidden="true" className="size-5 shrink-0" />
            S&apos;abonner
          </button>
        )}
      </section>
      <section className="card-frame grid content-start gap-2 p-4">
        <div className={`${pic} ${TONES.gold}`}>
          <WCoin className="size-[26px]" />
        </div>
        <h3 className="text-[17px] leading-[1.2] font-bold">Wikibidous</h3>
        <p><Amount n={rules.wb_2500} size="lg" /></p>
        <p className="text-[13px] text-[var(--color-foreground)]/60">{wbPrice}, paiement unique</p>
        <button type="button" aria-label={`Acheter ${wb} wikibidous pour ${wbPrice}`} aria-disabled={locked || undefined} onClick={buy('wb_2500')} className={`${line} mt-1 w-full`}>
          <CreditCard aria-hidden="true" className="size-[18px] shrink-0" />
          Acheter
        </button>
      </section>
      {busy !== null && <p role="status" className="text-sm font-medium">{busy === 'portal' ? 'Redirection vers Stripe…' : 'Redirection vers le paiement…'}</p>}
      {error && <p role="alert" className="text-sm font-medium text-red-400">{error}</p>}
      {/* Mention de M (.shop-legal), aux mots des conditions (/terms : « Biens virtuels », « Achats »), puis celles de l'app. */}
      <div className="flex gap-2 text-[12.5px] leading-[1.4] text-[var(--color-foreground)]/60">
        <Lock aria-hidden="true" className="mt-px size-[15px] shrink-0" />
        <div className="min-w-0 space-y-1">
          <p>Les wikibidous et les cartes n&apos;ont aucune valeur monétaire. Un achat est définitif.</p>
          <p>{'Achat de contenu numérique fourni tout de suite\u00a0: au paiement, tu renonces à ton droit de rétractation.'}</p>
          {/* Nouvel onglet : la boutique et son achat en cours restent ouverts. */}
          <Link href="/terms" target="_blank" rel="noopener noreferrer" className={link}>
            Voir les conditions<span className="sr-only"> (nouvel onglet)</span>
          </Link>
          <p>{'Paiement sécurisé par Stripe. Mode test\u00a0: aucune carte réelle n\'est débitée.'}</p>
        </div>
      </div>
    </div>
  )
}
