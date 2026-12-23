import type { CardFace } from '@/components/card/Card'
import { ApiError } from '@/lib/api'
import { formatInt } from '@/lib/format'
import type { PlayerTags } from '@/lib/friends'
import type { Presence } from '@/lib/presence'

// Formes des réponses de /api/guilds/** (contract/spec/guilds.ts, leaderboard.ts) ; ids en chaînes simples, jamais z.uuid().
export type Guild = { id: string; name: string; description: string | null; leader_id: string | null; created_at: string }
export type Membership = { guild_id: string; user_id: string; role: 'leader' | 'member'; joined_at: string }
// Avatar de l'invitant, membres et rang de la semaine de la guilde (nul sans point) : 2480 (O9).
export type GuildInvite = {
  guild_id: string; guild_name: string; inviter_username: string; created_at: string; inviter_avatar_url: string | null; member_count: number
  rank: number | null
}
// Semaine d'un membre dans sa guilde (wm.guild_week_members, 2480) : rang par points, victoires, W des ventes, points.
export type MemberWeek = { rank: number; wins: number; wb: number; points: number }
// week_members : les cinq meilleurs de la semaine (points > 0) et soi (2480) ; absent d'un état posé par la page (départ).
export type WeekMember = { user_id: string; username: string; avatar_url: string | null; role: 'leader' | 'member' } & MemberWeek & PlayerTags
// online_count : membres en ligne qui ne masquent pas leur présence, soi compris (2500, O8).
export type GuildState = {
  guild: Guild | null; membership: Membership | null; member_count: number; invites: GuildInvite[]; week_members?: WeekMember[]; online_count?: number
}
export type Member = {
  user_id: string; id: string; username: string; role: 'leader' | 'member'; joined_at: string; avatar_url: string | null; karma: number
} & MemberWeek & PlayerTags & Presence
export type MemberPage = { members: Member[]; hasMore: boolean }
type Who = { id: string; username: string }
export type Wish = {
  id: string; user_id: string; card: CardFace & { id: string }; created_at: string; can_donate: boolean
  recipient_received_today: boolean; user: Who; recipient: Who; my_copies: { id: string; count: number; is_shiny: boolean }[]
}
export type GuildHome = {
  my_wishlist: Wish | null; wishlists: Wish[]; received_donation_today: boolean
  weekly_karma_donors: { user_id: string; username: string; karma: number; karma_this_week: number; donations_this_week: number }[]
}
export type ChatMessage = { id: string; user_id: string; content: string; created_at: string; username: string }
export type GuildEntry = {
  rank: number; guild_id: string; guild_name: string; member_count: number; score_battles: number; score_wb: number; total_score: number
}
export type GuildBoardData = {
  entries: GuildEntry[]
  week_start: string; week_end: string; season: string; reset_in_ms: number; user_guild_id: string | null
  // Sa guilde classée cette semaine, rang réel même au-delà du top, « ta part » (my_score, faite de my_wins victoires et de my_wb W de
  // ventes) et la guilde de devant (nulle en tête) ; null sans guilde ou sans point cette semaine (wm.guild_board_me, 2470, hors cache).
  mine: (GuildEntry & { my_score: number; my_wins: number; my_wb: number; ahead: { guild_name: string; total_score: number } | null }) | null
}

export const membersLabel = (n: number): string => (n === 1 ? '1 membre' : `${formatInt(n)} membres`)

// Avant chaque écriture : seule la clé de l'intention courante reste. Une clé gardée par une issue incertaine rejouerait, plus tard, la
// réponse stockée d'une action déjà faite (quitter, rejoindre, quitter) au lieu d'agir (motif de Thread).
export function keepOnly(keys: Map<string, string>, intent: string): void {
  for (const k of keys.keys()) if (k !== intent) keys.delete(k)
}

export const NO_GUILD = 'Tu n\'es dans aucune guilde'
// Refus d'une lecture ou d'une écriture d'onglet par un joueur qui n'est plus membre (exclu, guilde dissoute).
export const isNoGuild = (e: unknown): boolean => e instanceof ApiError && e.status === 404 && e.message === NO_GUILD

// Corps lisible de GET /api/guilds et des écritures qui rendent l'état (join, create) ; un 2xx illisible (null) ne l'est pas.
export const isGuildState = (r: unknown): r is GuildState => typeof r === 'object' && r !== null && 'guild' in r && Array.isArray((r as GuildState).invites)
