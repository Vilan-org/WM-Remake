import type { z } from 'zod'
import type { RarityCode } from '@/lib/rarity'
import type { ContactSubject } from '@/lib/schemas'

export type StaffRole = 'admin' | 'moderator'

export type Health = {
  settle_lag_s: number | null
  overdue_s: number | null
  push_lag_s: number | null
  quiz: { queued: number | null; oldest_s: number | null } | null
}

// wm.staff_health (2560). jobs nul : pg_cron illisible ; last_at et last_status nuls : aucun passage gardé (24 h d'historique) ; last_at seul nul :
// passage sans heure, sa connexion n'a pas abouti ; invariants nul : calcul coupé par le délai de la base.
export type CronJob = { name: string; active: boolean; last_at: string | null; last_status: string | null }
export type StaffHealth = Health & {
  jobs: CronJob[] | null
  catalog_at: string | null
  db_bytes: number
  invariants: ({ check: string } & Record<string, unknown>)[] | null
}

export type Dashboard = {
  open_reports: number
  image_reports: number
  auto_hidden_cards: number
  active_sanctions: number
  removed_cards: number
  auth_pending: number
  health: Health
  // Stripe (2320) : litiges ouverts (les 20 plus récents listés), résiliations en attente (comptes supprimés), achats reçus après la suppression.
  stripe_disputes_open: number
  stripe_disputes: StripeDispute[]
  stripe_pending: number
  stripe_pending_users: { user_id: string; username: string; deleted_at: string }[]
  purchases_on_deleted: number
  purchases_on_deleted_list: { session_id: string; user_id: string; item: 'pro_monthly' | 'wb_2500'; amount: number; currency: string; created_at: string }[]
  // Messages du formulaire de contact (2490, O10) : les ouverts, les 20 plus anciens listés avec l'adresse de l'auteur pour lui répondre.
  contact_open: number
  contact_messages: ContactMessage[]
}

export type ContactMessage = {
  id: string; subject: z.infer<typeof ContactSubject>; body: string; created_at: string; user_id: string; username: string; email: string | null
}

export type StripeDispute = { id: string; amount: number; currency: string; reason: string | null; status: string; created_at: string }

export type AuditRow = {
  id: number
  staff_id: string | null
  staff_username: string | null
  action: string
  target_type: string
  target_id: string
  reason: string
  created_at: string
}

export type AuditPage = { actions: AuditRow[]; hasMore: boolean }

export const TARGET_TYPES = [
  ['user', 'Joueur'], ['card', 'Carte'], ['guild', 'Guilde'], ['guild_message', 'Message de guilde'], ['guild_wish', 'Souhait'],
  ['dm', 'Message privé'], ['dm_pair', 'Paire de joueurs'], ['report', 'Signalement'], ['sanction', 'Sanction'],
] as const

export const ACTION_LABELS: Record<string, string> = {
  sanction: 'Sanction', sanction_revoke: 'Sanction levée', auth_sync: 'Session resynchronisée', achievements_recheck: 'Check rouvert',
  report_review: 'Signalement traité', dm_read: 'Messages lus', dm_delete: 'Message supprimé', card_flags: 'Drapeaux d\'image',
  image_auto_hide: 'Image masquée d\'office', card_remove: 'Carte retirée', card_restore: 'Carte remise', quiz_clear: 'Banque effacée',
  guild_dissolve: 'Guilde dissoute', guild_message_delete: 'Message de guilde supprimé', guild_wish_remove: 'Souhait retiré',
  ban_carryover: 'Bannissement reporté', contact_done: 'Message de contact traité',
}

export type SanctionKind = 'warning' | 'restriction' | 'suspension' | 'ban'
export type Sanction = {
  id: number
  kind: SanctionKind
  reason: string | null
  starts_at: string
  ends_at: string | null
  revoked_at: string | null
  active: boolean
}
export type Sanctioned = { sanction: Sanction; auth_synced: boolean }
export type SearchUser = { id: string; username: string; created_at: string; deleted: boolean }
export type UserDetail = {
  user: { id: string; username: string; is_pro: boolean; is_vip: boolean; balance: number; is_public: boolean; deleted_at: string | null; auth_pending: boolean }
  staff_role: StaffRole | null
  sanctions: Sanction[]
  reports_received: number
  reports_filed: number
  guild: { id: string; name: string } | null
}

export type Who = { id: string; username: string | null }
export type ReportRow = {
  id: string
  reason: string
  details: string | null
  created_at: string
  reporter: Who
  reported: Who
  review: { status: 'resolved' | 'dismissed'; reviewed_at: string; reviewed_by_username: string | null } | null
  active_sanctions: number
}
export type ImageRow = {
  card_id: string
  wikipedia_title: string
  image_url: string | null
  hide_image: boolean
  nsfw_image: boolean
  reports: number
}
export type DmMessage = { id: string; sender_username: string | null; content: string; created_at: string }

export type CardDetail = {
  card: { id: string; wikipedia_title: string; rarity: RarityCode; image_url: string | null; hide_image: boolean; nsfw_image: boolean; in_pool: boolean }
  removal: { reason: string; removed_at: string; removed_by_username: string | null } | null
  image_reports: number
  quiz_bank: boolean
  engagements: { active_auctions: number; pending_trades: number; open_wishes: number; showcase: number; avatars: number }
}
export type RemovalRow = { card_id: string; wikipedia_title: string; reason: string; removed_at: string; removed_by_username: string | null }

export type GuildHit = { id: string; name: string; member_count: number; leader_username: string | null }
export type GuildDetail = {
  guild: { id: string; name: string; description: string | null; leader_id: string | null; created_at: string }
  members: { user_id: string; username: string; role: string; joined_at: string }[]
  messages: { id: string; user_id: string; username: string; content: string; created_at: string }[]
  wishes: { id: string; user_id: string; username: string; card_id: string; wikipedia_title: string; created_at: string }[]
}
