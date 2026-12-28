import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { api } from '@/lib/api'
import { acceptedFriends, type Friendship, type Player, type PlayerTags } from '@/lib/friends'
import type { RarityCode } from '@/lib/rarity'
import { createBrowserSupabase } from '@/lib/supabase/browser'

// Lectures du navigateur partagées par plusieurs écrans. Chacune rend null sur un échec, une ligne absente ou un 2xx illisible (règle 12).

// Id du joueur de la session du navigateur (P16).
export const ownId = (): Promise<string | null> =>
  createBrowserSupabase().auth.getSession().then(({ data }) => data.session?.user.id ?? null, () => null)

// GET /api/friends : ses amitiés et ses demandes.
export const readFriendships = <F extends Friendship<unknown> = Friendship<Player>>(): Promise<F[] | null> =>
  api<{ friendships?: unknown } | null>('/api/friends').then((r) => (Array.isArray(r?.friendships) ? r.friendships : null), () => null)

// Son id et ses amis (/battle, /trades) : friends null sans session ou sans amitiés lisibles.
export const readFriends = (): Promise<{ me: string | null; friends: Player[] | null }> =>
  Promise.all([readFriendships(), ownId()]).then(([rows, me]) => ({ me, friends: rows && me ? acceptedFriends(rows, me) : null }))

// Sa ligne profiles, lue en direct sous RLS (`columns` : la liste du select) : section « Profil » de /settings, héros de /profile.
export const ownRow = <T>(columns: string): Promise<T | null> =>
  ownId()
    .then((id) => createBrowserSupabase().from('profiles').select(columns).eq('id', id ?? '').maybeSingle())
    .then(({ data, error }) => (error || !data ? null : (data as T)), () => null)

// GET /api/my-collection/progress (wm.collection_progress, 2410) : copies, cartes différentes, les six succès de collection les plus proches.
// Bandeau de la Collection, statistiques de /profile.
export type ProgressNext = { achievement_id: string; title: string; metric: string; rarity: RarityCode | null; value: number; threshold: number }
export type Progress = { cards: number; distinct: number; next: ProgressNext[] }
export const readProgress = (): Promise<Progress | null> =>
  api<Progress | null>('/api/my-collection/progress')
    .then((p) => (typeof p?.cards === 'number' && typeof p.distinct === 'number' && Array.isArray(p.next) ? p : null), () => null)

// Cartes différentes possédées par rareté (rarityCounts d'une collection, 1300) : « n à toi » de /global-collection, statistiques de /profile
// et du profil d'un autre. rarityCountsOf : un objet de nombres, sinon null (corps illisible).
export type RarityCounts = Partial<Record<RarityCode, number>>
export const rarityCountsOf = (c: unknown): RarityCounts | null =>
  c && typeof c === 'object' && !Array.isArray(c) && Object.values(c).every((n) => typeof n === 'number') ? c as RarityCounts : null
export const profileApi = (username: string): string => `/api/profile/${encodeURIComponent(username)}`
export const ownRarityCounts = (username: string): Promise<RarityCounts | null> =>
  api<{ rarityCounts?: unknown } | null>(`${profileApi(username)}/collection?page=0&stats=1`)
    .then((r) => rarityCountsOf(r?.rarityCounts), () => null)

// Compteurs d'un profil (wm.profile_get, 2490, O10) : /profile et /profile/[username]. profileStatsOf : les huit nombres, sinon null.
const STAT_KEYS = ['cards', 'distinct', 'packs_opened', 'battles_won', 'battles_played', 'sales', 'trades', 'auctions_won'] as const
export type ProfileStats = Record<(typeof STAT_KEYS)[number], number>
export const profileStatsOf = (s: unknown): ProfileStats | null =>
  s && typeof s === 'object' && STAT_KEYS.every((k) => typeof (s as Record<string, unknown>)[k] === 'number') ? s as ProfileStats : null

// Classement des joueurs (critère × période) : la valeur de `me` est exacte, son rang et les entrées peuvent venir du cache. /leaderboard,
// et le rang du héros de /profile.
export type BoardRow = { rank: number; user_id: string; username: string; avatar_url: string | null; value: number } & PlayerTags
// me.losses : au classement des victoires seulement, les défaites de la même période (wm.leaderboard_value, 2550).
export type PlayerBoard = { entries: BoardRow[]; me: { rank: number; value: number; losses?: number } | null }
export const readBoard = (board: string, period: string): Promise<PlayerBoard | null> =>
  api<PlayerBoard | null>(`/api/leaderboard?board=${board}&period=${period}`)
    .then((r) => (Array.isArray(r?.entries) && r && 'me' in r ? r : null), () => null)

// Lecture d'un panneau, relue à chaque montage (Activity relance les effets au retour sur la page ; PullsClient remonte sa vue de repos au
// retour d'une révélation) et par `retry` (« Réessayer ») ; `read` rend null sur un échec ou un 2xx illisible (règle 12). onRetried : la
// lecture demandée par « Réessayer » a réussi, le bouton est parti avec le message et le parent reprend le focus ; jamais pour une relecture
// de retour sur la page, ni pour `reload` (relecture après une écriture refusée). setData : la réponse d'une écriture qui rend l'état relu.
// « Ton dernier paquet » et « Objectifs du jour » de /pulls.
export function useRead<T>(read: () => Promise<T | null>, onRetried: () => void) {
  const [data, setData] = useState<T | null>(null)
  const [failed, setFailed] = useState(false)
  // Lectures demandées (0 : celle du montage).
  const [n, setN] = useState(0)
  // « Réessayer » cliqué, pas encore servi : pris par la lecture suivante, perdu avec elle si la page est quittée avant la réponse.
  const asked = useRef(false)
  const fetchData = useEffectEvent(read)
  const retried = useEffectEvent(onRetried)

  useEffect(() => {
    let live = true
    const clicked = asked.current
    asked.current = false
    void fetchData().then((r) => {
      if (!live) return
      setFailed(!r)
      if (r) setData(r)
      if (r && clicked) retried()
    })
    return () => { live = false }
  }, [n])

  const retry = () => { asked.current = true; setN((k) => k + 1) }
  const reload = () => setN((k) => k + 1)
  return { data, failed, retry, reload, setData }
}
