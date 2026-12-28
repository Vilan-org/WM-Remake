import { cacheLife, cacheTag } from 'next/cache'
import { busy, sharedRpc } from '@/lib/market-cache'
import type { BoardRow } from '@/lib/reads'
import type { RpcResult } from '@/lib/route'
import { createAdminClient } from '@/lib/supabase/admin'

type GuildBoard = { week_end: string }
// steps : l'échelle [valeur, rang] décroissante, finie par [0, nombre de classés + 1] (wm.leaderboard_top, 2550).
type PlayerBoard = { board: string; period: string; entries: BoardRow[]; week_start: string | null; steps: [number, number][] }

// Classement des guildes de la semaine, le même pour tous (G11) ; la guilde du lecteur et reset_in_ms sont ajoutés par guildBoardCall,
// hors cache.
export async function sharedGuildBoard(): Promise<RpcResult> {
  'use cache: remote'
  cacheTag('leaderboard')
  const out = await sharedRpc('guild_leaderboard', {})
  if (busy(out)) cacheLife('auction')
  else cacheLife('guilds')
  return out
}

// board et period sont validés par zod avant d'arriver ici (une valeur libre remplirait le cache, G11).
export async function sharedPlayerBoard(board: string, period: string): Promise<RpcResult> {
  'use cache: remote'
  cacheTag('leaderboard')
  const out = await sharedRpc('leaderboard_top', { p_board: board, p_period: period })
  if (busy(out)) cacheLife('auction')
  else cacheLife('players')
  return out
}

const wm = () => createAdminClient().schema('wm')

// À la bascule du lundi le cache peut rendre l'ancienne semaine (week_end passé) : le classement est alors relu hors cache pour cette
// requête (G11).
async function thisWeek(shared: RpcResult, fn: string, args: Record<string, unknown>): Promise<RpcResult> {
  const end = (shared.data as { week_end: string | null } | null)?.week_end
  return end && Date.parse(end) <= Date.now() ? await wm().rpc(fn, args) : shared
}

// GET /api/guilds/leaderboard : partagé + guilde du lecteur (user_guild_id, et mine : sa ligne, rang réel au-delà du top et « ta part »,
// wm.guild_board_me, 2470) + compte à rebours, hors cache.
export async function guildBoardCall(args: Record<string, unknown>): Promise<RpcResult> {
  const shared = await thisWeek(await sharedGuildBoard(), 'guild_leaderboard', {})
  if (shared.error) return shared
  const board = shared.data as GuildBoard
  const mine = await wm().rpc('guild_board_me', { p_uid: args.p_uid })
  if (mine.error) return mine
  return { data: { ...board, reset_in_ms: Math.max(0, Date.parse(board.week_end) - Date.now()), ...(mine.data as object) }, error: null }
}

// GET /api/leaderboard : partagé + valeur du lecteur lue hors cache (nulle à 0, D-C14) ; son rang est celui du plus grand palier qu'elle
// atteint, donc aussi daté que le classement affiché au-dessus. steps et week_end restent ici : la réponse publique ne les porte pas.
// shortcut: hors du tableau, l'ancienne valeur du lecteur est inconnue : baissée, son rang garde une place de trop jusqu'au prochain
// classement (120 s au plus) ; lire son rang exact (wm.leaderboard_me) si cela gêne.
export async function playerBoardCall(args: Record<string, unknown>): Promise<RpcResult> {
  const which = { p_board: args.p_board, p_period: args.p_period }
  const shared = await thisWeek(await sharedPlayerBoard(args.p_board as string, args.p_period as string), 'leaderboard_top', which)
  if (shared.error) return shared
  const mine = await wm().rpc('leaderboard_value', { p_uid: args.p_uid, ...which })
  if (mine.error) return mine
  const { steps, board, period, entries, week_start } = shared.data as PlayerBoard
  const me = mine.data as { value: number; losses?: number } | null
  // L'échelle le compte encore avec ce qu'il avait (carte défaussée, vendue ou échangée depuis) : il ne se dépasse pas lui-même.
  const counted = me && entries.some((e) => e.user_id === args.p_uid && e.value > me.value) ? 1 : 0
  return { data: { board, period, entries, week_start, me: me && { rank: steps.find(([value]) => value <= me.value)![1] - counted, ...me } }, error: null }
}
