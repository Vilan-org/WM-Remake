import type { CatalogCard } from '@/components/card/CardModal'
import type { PlayerTags } from '@/lib/friends'
import type { Presence } from '@/lib/presence'
import type { RarityCode } from '@/lib/rarity'

// Profil de wm.profile_json (B2) : sans bio ni PlayerTags quand il est privé et lu par un non-ami (M4b-5, O9) ; sa présence pour un ami
// ou un membre de sa guilde qui le voit en entier (wm.profile_get, 2500, O8).
export type Profile = {
  id: string; username: string; avatar_url: string | null; bio?: string | null; is_public: boolean; created_at: string
} & PlayerTags & Presence

// Succès atteint d'un joueur (recent_achievements de wm.profile_get, 2490) : à l'instant pour soi, au jour (« AAAA-MM-JJ ») pour un autre (2530).
export type RecentAchievement = { id: string; title: string; description: string; category: string; unlocked_at: string }

// GET /api/profile/{username} ; friendship : la ligne de la paire, quel qu'en soit le statut. stats (compteurs bruts, lus par profileStatsOf),
// rank (classement des victoires de la semaine) et recent_achievements (2490, O10) : nuls pour une vue réduite.
export type ProfileView = {
  profile: Profile
  isOwn: boolean
  isFriend: boolean
  friendship: { id: string; status: 'pending' | 'accepted'; requester_id: string; created_at: string } | null
  stats?: unknown
  rank?: number | null
  recent_achievements?: RecentAchievement[] | null
}

// Copie d'un autre joueur (B2), dans sa vitrine ou sa collection : card est l'objet card de wm.my_collection.
export type CopyFace = { id: string; card: CatalogCard; count: number; is_shiny: boolean; snapshot_rarity: RarityCode }

// Emplacement de vitrine (B2) ; un emplacement vide n'a pas d'entrée.
export type ShowcaseItem = { position: number; user_card_id: string; user_card: CopyFace }
