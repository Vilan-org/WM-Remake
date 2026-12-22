import type { RarityCode } from '@/lib/rarity'

// Objet Trade de wm.trade_json (P7, contract/spec/trades.ts) ; un pending échu arrive déjà en expired (P3).
export type TradeStatus = 'pending' | 'accepted' | 'declined' | 'cancelled' | 'expired' | 'countered'

// Plafonds par côté de wm.config trade_limits (1700_wm_trade_core.sql), vérifiés par wm.create_trade : l'aide et la composition les disent.
export const MAX_CARDS = 100
export const MAX_WB = 10_000

// card : la carte du catalogue, complète depuis 2450 (O5). my_count, my_on_sale : mes exemplaires de la carte, dont ceux en vente, sur mes
// éléments seulement et dans le détail seulement (wm.trade_detail, 2450).
export type TradeItem = {
  offered_by: string
  card_id: string
  user_card_id: string
  snapshot_rarity: RarityCode
  is_shiny: boolean
  card: {
    id: string; wikipedia_title: string; image_url: string | null; rarity: RarityCode; category: string | null; atk: number; def: number
    hide_image: boolean; nsfw_image: boolean
  }
  my_count?: number
  my_on_sale?: number
}
type Player = { id: string; username: string; avatar_url: string | null }

export type Trade = {
  id: string
  status: TradeStatus
  initiator_id: string
  recipient_id: string
  initiator_wikibidous: number
  recipient_wikibidous: number
  parent_trade_id: string | null
  created_at: string
  updated_at: string
  accepted_at: string | null
  completed_at: string | null
  closed_at: string | null
  expires_at: string
  initiator: Player
  recipient: Player
  items: TradeItem[]
  counter_trade_id: string | null
}

// Statuts affichés (P17) : la carte de la liste les préfixe de « · », le détail non.
export const STATUS_LABEL: Record<TradeStatus, { text: string; className: string }> = {
  pending: { text: 'En attente', className: 'text-amber-600' },
  accepted: { text: 'Accepté', className: 'text-green-400' },
  declined: { text: 'Refusé', className: 'text-red-400' },
  cancelled: { text: 'Annulé', className: 'text-[var(--color-foreground)]/60' },
  expired: { text: 'Expiré', className: 'text-[var(--color-foreground)]/60' },
  countered: { text: 'Contre-offre', className: 'text-sky-400' },
}

// Sens pour le joueur `me` (M ECH.sens) : au présent tant que l'offre attend, au passé une fois acceptée, rien sinon (rien n'a changé de
// main) ; `gets` : le côté de `who` est celui que `me` reçoit (en émeraude clair). Liste et détail.
const SENS: Partial<Record<TradeStatus, [string, string]>> = { pending: ['tu reçois', 'tu donnes'], accepted: ['tu as reçu', 'tu as donné'] }
export function sensOf(t: Pick<Trade, 'status'>, who: string, me: string | undefined): { text: string; gets: boolean } | null {
  const s = me && SENS[t.status]
  return s ? { text: s[who === me ? 1 : 0], gets: who !== me } : null
}

// Puce (P15) : « SR · <titre tronqué à 20 caractères>… », rareté figée à la création (P2).
export function chipText(item: TradeItem): string {
  const t = item.card.wikipedia_title
  return `${item.snapshot_rarity} · ${t.length > 20 ? `${t.slice(0, 20)}…` : t}`
}

// L'autre participant d'après le joueur `me` (P16) : « Message à » mène à son fil ; null si `me` n'est ni l'un ni l'autre.
export function peerOf(t: Pick<Trade, 'initiator_id' | 'recipient_id' | 'initiator' | 'recipient'>, me: string): Trade['initiator'] | null {
  return me === t.initiator_id ? t.recipient : me === t.recipient_id ? t.initiator : null
}

// « Contre-offre » : la composition préremplie, vers l'initiateur de l'offre (M4-15).
export const counterHref = (t: Pick<Trade, 'id' | 'initiator_id'>): string => `/trades/new?with=${t.initiator_id}&parent=${t.id}`
