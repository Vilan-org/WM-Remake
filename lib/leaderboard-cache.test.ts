import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const rpc = vi.fn()
const cacheTag = vi.fn()
const cacheLife = vi.fn()
vi.mock('next/cache', () => ({ cacheTag, cacheLife }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ schema: () => ({ rpc }) }) }))

const { guildBoardCall, playerBoardCall } = await import('@/lib/leaderboard-cache')

const NOW = Date.parse('2026-10-28T12:00:00Z')
const board = (weekEnd: string) => ({ entries: [], week_start: '2026-10-26T00:00:00Z', week_end: weekEnd, season: 'S44' })
// Neuf classés : deux premiers à 120, un à 90, trois à 50, trois à 20 (wm.leaderboard_top, steps, 2550).
const top = (weekEnd: string | null) => ({ board: 'battles', period: weekEnd ? 'week' : 'all', entries: [], week_start: null, week_end: weekEnd,
  steps: [[120, 1], [90, 3], [50, 4], [20, 7], [0, 10]] })
let guild: unknown
let mine: unknown

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  guild = board('2026-11-02T00:00:00Z')
  mine = null // leaderboard_value : SQL NULL à 0
  rpc.mockImplementation(async (fn: string) => {
    if (fn === 'guild_leaderboard') return { data: guild, error: null }
    if (fn === 'guild_board_me') return { data: { user_guild_id: 'g1', mine: { rank: 140, guild_id: 'g1', my_score: 500 } }, error: null }
    if (fn === 'leaderboard_top') return { data: top('2026-11-02T00:00:00Z'), error: null }
    return { data: mine, error: null }
  })
})
afterEach(() => vi.useRealTimers())

const calls = (fn: string) => rpc.mock.calls.filter((c) => c[0] === fn)

describe('guildBoardCall', () => {
  it('milieu de semaine : un seul guild_leaderboard (partagé), reset_in_ms = week_end - maintenant, guilde du lecteur et sa ligne lues hors cache', async () => {
    const out = await guildBoardCall({ p_uid: 'u' })
    expect(calls('guild_leaderboard')).toHaveLength(1)
    expect(calls('guild_board_me')).toStrictEqual([['guild_board_me', { p_uid: 'u' }]])
    expect(out.data).toStrictEqual({ ...board('2026-11-02T00:00:00Z'), reset_in_ms: Date.parse('2026-11-02T00:00:00Z') - NOW, user_guild_id: 'g1',
      mine: { rank: 140, guild_id: 'g1', my_score: 500 } })
    expect(cacheLife).toHaveBeenCalledExactlyOnceWith('guilds')
  })

  it('semaine qui bascule : week_end partagé passé → second guild_leaderboard hors cache, reset_in_ms > 0', async () => {
    rpc.mockImplementationOnce(async () => ({ data: board('2026-10-26T00:00:00Z'), error: null }))
    const out = await guildBoardCall({ p_uid: 'u' })
    expect(calls('guild_leaderboard')).toHaveLength(2)
    expect((out.data as { reset_in_ms: number }).reset_in_ms).toBeGreaterThan(0)
  })

  it('une erreur du partagé est rendue telle quelle', async () => {
    rpc.mockImplementationOnce(async () => ({ data: null, error: { code: '55P03', message: 'x', details: null } }))
    expect((await guildBoardCall({ p_uid: 'u' })).error?.code).toBe('55P03')
    expect(cacheLife).toHaveBeenCalledExactlyOnceWith('auction')
    expect(calls('guild_board_me')).toHaveLength(0)
  })
})

describe('playerBoardCall', () => {
  const args = { p_uid: 'u', p_board: 'battles', p_period: 'week' }
  const me = async () => ((await playerBoardCall(args)).data as { me: unknown }).me

  it('partagé sous le profil players, valeur lue hors cache ; nul à 0 ; steps et week_end retirés de la réponse', async () => {
    const out = await playerBoardCall(args)
    expect(calls('leaderboard_top')).toStrictEqual([['leaderboard_top', { p_board: 'battles', p_period: 'week' }]])
    expect(calls('leaderboard_value')).toStrictEqual([['leaderboard_value', args]])
    expect(out).toStrictEqual({ data: { board: 'battles', period: 'week', entries: [], week_start: null, me: null }, error: null })
    expect(cacheLife).toHaveBeenCalledExactlyOnceWith('players')
  })

  it.each([
    ['à égalité avec un palier', 50, 4],
    ['entre deux paliers', 89, 4],
    ['au premier palier', 120, 1],
    ['au-dessus du premier', 121, 1],
    ['au dernier palier', 20, 7],
    ['sous le dernier : derrière tous les classés', 19, 10],
  ])('rang d\'une valeur %s (%i) : %i', async (_, value, rank) => {
    mine = { value, losses: 2 }
    expect(await me()).toStrictEqual({ rank, value, losses: 2 })
  })

  it.each([
    ['baissée depuis le classement gardé (carte défaussée) : il ne se compte pas devant lui-même', 89, 3],
    ['montée depuis', 121, 1],
  ])('lecteur du tableau, valeur %s', async (_, value, rank) => {
    rpc.mockImplementationOnce(async () => ({ data: { ...top(null), entries: [{ user_id: 'u', value: 90 }] }, error: null }))
    mine = { value }
    expect(await me()).toStrictEqual({ rank, value })
  })

  it('sans losses hors du classement des victoires', async () => {
    mine = { value: 90 }
    expect(await me()).toStrictEqual({ rank: 3, value: 90 })
  })

  it('semaine qui bascule : le classement partagé de la semaine passée est relu hors cache, le rang vient de la relecture', async () => {
    mine = { value: 5 }
    rpc.mockImplementationOnce(async () => ({ data: { ...top('2026-10-26T00:00:00Z'), entries: ['vieux'] }, error: null }))
    rpc.mockImplementationOnce(async () => ({ data: { ...top('2026-11-02T00:00:00Z'), steps: [[5, 1], [0, 2]] }, error: null }))
    const out = await playerBoardCall(args)
    expect(calls('leaderboard_top')).toStrictEqual(Array(2).fill(['leaderboard_top', { p_board: 'battles', p_period: 'week' }]))
    expect(out.data).toMatchObject({ entries: [], me: { rank: 1, value: 5 } })
  })

  it('« toujours » (week_end nul) : jamais relu', async () => {
    rpc.mockImplementationOnce(async () => ({ data: top(null), error: null }))
    await playerBoardCall({ ...args, p_period: 'all' })
    expect(calls('leaderboard_top')).toHaveLength(1)
  })

  it.each([
    ['du partagé', 0, 'leaderboard_top'],
    ['de la relecture', 1, 'leaderboard_top'],
    ['de la valeur', 2, 'leaderboard_value'],
  ])('une erreur %s est rendue telle quelle', async (_, n, fn) => {
    const error = { code: '55P03', message: 'x', details: null }
    const old = { data: top('2026-10-26T00:00:00Z'), error: null }
    for (let i = 0; i < n; i++) rpc.mockImplementationOnce(async () => old)
    rpc.mockImplementationOnce(async () => ({ data: null, error }))
    expect((await playerBoardCall(args)).error?.code).toBe('55P03')
    expect(rpc).toHaveBeenCalledTimes(n + 1)
    expect(rpc).toHaveBeenLastCalledWith(fn, expect.anything())
  })
})
