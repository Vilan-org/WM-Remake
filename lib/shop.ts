// Relatif, extension comprise : contract/stripe-events.ts et les scripts l'importent sous Node, sans l'alias @/ (allowImportingTsExtensions).
import { formatInt } from './format.ts'

// Catalogue d'affichage (G6), sans server-only : la boutique l'importe côté client. Les montants facturés sont ceux des Prices Stripe.
export const SHOP = {
  pro_monthly: { label: 'Abonnement Pro', mode: 'subscription', cents: 999, currency: 'CAD', interval: 'month', priceEnv: 'STRIPE_PRICE_PRO_MONTHLY' },
  wb_2500: { label: `${formatInt(2500)} wikibidous`, mode: 'payment', cents: 499, currency: 'CAD', wb: 2500, priceEnv: 'STRIPE_PRICE_WB_2500' },
} as const

export type ShopItem = keyof typeof SHOP

export function formatPrice(cents: number): string {
  return new Intl.NumberFormat('fr-CA', { style: 'currency', currency: 'CAD', currencyDisplay: 'code' }).format(cents / 100)
}

// Seules les pages hébergées de Stripe reçoivent le navigateur : une URL venue du serveur n'est jamais suivie telle quelle (Checkout et Portail).
// Si le compte Stripe adopte un jour un domaine personnalisé pour Checkout ou le portail, l'ajouter ici.
const STRIPE_HOSTS = ['checkout.stripe.com', 'billing.stripe.com']
export function stripeUrl(r: { url?: unknown } | null): string | null {
  try {
    const u = new URL(String(r?.url))
    return u.protocol === 'https:' && STRIPE_HOSTS.includes(u.hostname) ? u.href : null
  } catch {
    return null
  }
}

export const PORTAL_FAILED = 'Le portail de gestion n\'a pas pu s\'ouvrir.'

// Abonnement non terminal (liste de G9, sans les deux statuts finaux) : il bloque un second Checkout et se résilie à la suppression du compte.
export const liveSubscription = (s: { status?: unknown } | null | undefined): boolean =>
  typeof s?.status === 'string' && s.status !== 'canceled' && s.status !== 'incomplete_expired'

type FreePro = { free: number; pro: number }

// Réponse de wm.shop_state (G34, G46).
export type ShopState = {
  rules: {
    pack_size: number
    pack_period_s: FreePro
    pro_daily_size: number
    max_concurrent_auctions: FreePro
    battle_quota: FreePro
    sales_detail_days: number
    wb_2500: number
    // Anti-snipe (wm.config antisnipe, Task 18) : fenêtre et prolongation, en secondes.
    antisnipe: { window_s: number; extend_s: number }
  }
  me: {
    balance: number
    is_pro: boolean
    is_vip: boolean
    pack_cap: number
    has_customer: boolean
    // started_at : « Pro depuis » (2490, O10), nul pour un abonnement d'avant sans date connue.
    subscription: {
      status: string; current_period_end: string | null; cancel_at_period_end: boolean; cancel_at: string | null; started_at?: string | null
    } | null
  }
  purchase: { item: ShopItem; created_at: string } | null
  maintenance: boolean
  // Coquille (wm.nav_state, M6c) : comptes bornés à 10 ; collection : copies obtenues depuis la dernière visite de /collection.
  nav: {
    username: string
    avatar_url: string | null
    packs: { available: number; cap: number }
    counts: { battle: number; trades: number; achievements: number; friends: number; dms: number; collection: number }
  }
}

// Avantages Pro : abonné ou accordés par l'équipe (VIP). Badge PRO de la coquille et du profil, offre Pro de la barre des paquets.
export const isPro = (me: ShopState['me']): boolean => me.is_pro || me.is_vip
