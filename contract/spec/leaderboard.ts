import assert from 'node:assert/strict'
import { z } from 'zod'
import type { ContractEnv, RouteSpec } from '../../lib/contract.ts'
import { api, giveCards, Iso, makeUser, noSession, ok, psql, refused, Tags } from '../users.ts'
import { befriend } from './friends.ts'
import { guildWith } from './guilds.ts'

const Board = z.enum(['battles', 'collection', 'legendary'])
const GuildEntry = {
  rank: z.int().min(1), guild_id: z.uuid(), guild_name: z.string(), member_count: z.int().min(0), score_battles: z.int().min(0),
  score_wb: z.int().min(0), total_score: z.int().min(1),
}
// mine (2470, hors cache) : sa ligne, rang réel même au-delà du top, « ta part » (ses victoires, ses W de ventes) et la guilde de devant ;
// nulle sans guilde ou sans point.
const GuildBoard = z.strictObject({
  entries: z.array(z.strictObject(GuildEntry)),
  week_start: Iso, week_end: Iso, season: z.string().regex(/^S\d{2}$/), reset_in_ms: z.int().min(0), user_guild_id: z.uuid().nullable(),
  mine: z.strictObject({ ...GuildEntry, my_score: z.int().min(0), my_wins: z.int().min(0), my_wb: z.int().min(0),
    ahead: z.strictObject({ guild_name: z.string(), total_score: z.int().min(1) }).nullable() }).nullable(),
})
// me.losses (2470) : au classement des victoires seulement. pro et guild (2480, O9) : profils publics seulement.
const PlayerBoard = z.strictObject({
  board: Board, period: z.enum(['week', 'all']), week_start: Iso.nullable(),
  entries: z.array(z.strictObject({
    rank: z.int().min(1), user_id: z.uuid(), username: z.string(), avatar_url: z.string().nullable(), value: z.int().min(1),
    pro: Tags.pro.optional(), guild: Tags.guild.optional(),
  })),
  me: z.strictObject({ rank: z.int().min(1), value: z.int().min(1), losses: z.int().min(0).optional() }).nullable(),
})

const sql = (env: ContractEnv, query: string, vars: Record<string, string> = {}) => psql(env.backend.databaseUrl, query, vars)
const json = (env: ContractEnv, query: string, vars: Record<string, string> = {}): unknown => JSON.parse(sql(env, query, vars))
const get = (env: ContractEnv, path: string, uid: string) => api(env, path, { uid })

// Une bataille gagnée par `winner` : défi, acceptation, deux decks (3 C chacun), abandon de `loser`.
function won(env: ContractEnv, winner: string, loser: string): void {
  befriend(env, winner, loser)
  const id = sql(env, `select wm.battle_create(:'a', :'b') ->> 'id'`, { a: winner, b: loser })
  sql(env, `select wm.battle_action(:'b', :'id', 'accept')`, { b: loser, id })
  for (const u of [winner, loser]) {
    const cards = giveCards(env.backend.databaseUrl, u, 'C', 3)
    sql(env, `select wm.battle_action(:'u', :'id', 'submit_deck', jsonb_build_object('card_ids', string_to_array(:'c', ',')))`, { u, id, c: cards.join(',') })
  }
  sql(env, `select wm.battle_action(:'l', :'id', 'forfeit', '{"expect": "lose"}')`, { l: loser, id })
}

export const leaderboards: RouteSpec[] = [
  {
    method: 'GET',
    path: '/api/guilds/leaderboard',
    source: 'R§3.10',
    confidence: 'prob.',
    cases: [
      noSession('GET', '/api/guilds/leaderboard'),
      {
        name: 'GuildBoard : entries, season et week_end = ceux de psql ; user_guild_id = G pour un membre, nul sans guilde ; reset_in_ms à 5 s près ; '
          + 'mine = wm.guild_board_me en psql, ta part du membre (une victoire, aucune vente : 500), nulle sans guilde',
        run: async (env) => {
          const [leader, member, loner, rival] = [1, 2, 3, 4].map(() => makeUser(env.backend.databaseUrl))
          const g = guildWith(env, leader.uid, [member.uid])
          sql(env, `select wm.guild_score_add(:'u', 'wb', 700, now())`, { u: leader.uid })
          won(env, member.uid, rival.uid)
          const body = await ok(await get(env, '/api/guilds/leaderboard', member.uid), GuildBoard)
          const db = json(env, `select wm.guild_leaderboard()`) as { entries: unknown; season: string; week_end: string }
          assert.deepEqual(body.entries, db.entries)
          assert.ok(body.entries.some((e) => e.guild_id === g && e.total_score === 1_200 && e.member_count === 2))
          assert.deepEqual(body.mine, json(env, `select wm.guild_board_me(:'u') -> 'mine'`, { u: member.uid }))
          assert.deepEqual([body.mine?.guild_id, body.mine?.total_score, body.mine?.my_wins, body.mine?.my_wb, body.mine?.my_score], [g, 1_200, 1, 0, 500])
          assert.equal(body.season, db.season)
          assert.equal(Date.parse(body.week_end), Date.parse(db.week_end))
          assert.equal(body.user_guild_id, g)
          assert.ok(Math.abs(body.reset_in_ms - (Date.parse(db.week_end) - Date.now())) < 5_000)
          const alone = await ok(await get(env, '/api/guilds/leaderboard', loner.uid), GuildBoard)
          assert.deepEqual([alone.user_guild_id, alone.mine], [null, null])
        },
      },
    ],
  },
  {
    method: 'GET',
    path: '/api/leaderboard',
    source: 'D:613',
    confidence: 'ajouté',
    cases: [
      noSession('GET', '/api/leaderboard'),
      {
        name: 'premier appel du contrat, legendary/all : entries = leaderboard_top en psql, week_start nul ; me nul à 0',
        run: async (env) => {
          const db = json(env, `select wm.leaderboard_top('legendary', 'all') -> 'entries'`)
          const body = await ok(await get(env, '/api/leaderboard?board=legendary&period=all', makeUser(env.backend.databaseUrl).uid), PlayerBoard)
          assert.deepEqual(body.entries, db)
          assert.deepEqual([body.board, body.period, body.week_start, body.me], ['legendary', 'all', null, null])
        },
      },
      {
        name: 'sans paramètre → battles/week ; ?board=x → 400 « Classement inconnu » ; ?period=y → 400 « Période inconnue » ; '
          + 'deux victoires et une défaite cette semaine → me = leaderboard_me, losses 1 (2470) ; deux joueurs, mêmes entries, me différents ; '
          + 'collection : sans losses',
        run: async (env) => {
          const [a, b, c, d] = [1, 2, 3, 4].map(() => makeUser(env.backend.databaseUrl))
          won(env, a.uid, b.uid)
          won(env, a.uid, c.uid)
          won(env, d.uid, a.uid)
          const mine = await ok(await get(env, '/api/leaderboard', a.uid), PlayerBoard)
          assert.deepEqual([mine.board, mine.period], ['battles', 'week'])
          assert.ok(mine.week_start)
          assert.deepEqual(mine.me, json(env, `select wm.leaderboard_me(:'u', 'battles', 'week')`, { u: a.uid }))
          assert.deepEqual([mine.me?.value, mine.me?.losses], [2, 1])
          giveCards(env.backend.databaseUrl, a.uid, 'C', 1)
          const cards = await ok(await get(env, '/api/leaderboard?board=collection&period=all', a.uid), PlayerBoard)
          assert.ok(cards.me && !('losses' in cards.me), JSON.stringify(cards.me))
          const other = await ok(await get(env, '/api/leaderboard?board=battles&period=week', b.uid), PlayerBoard)
          assert.deepEqual(other.entries, mine.entries)
          assert.equal(other.me, null)
          await refused(await get(env, '/api/leaderboard?board=x', a.uid), 400, 'Classement inconnu', 'invalid_request')
          await refused(await get(env, '/api/leaderboard?period=y', a.uid), 400, 'Période inconnue', 'invalid_request')
        },
      },
      {
        name: 'pro et guild des entrées (2480, O9) : un joueur public PRO dans une guilde → pro vrai, guild { id, name } ; un joueur privé → ni l\'un '
          + 'ni l\'autre ; entries = leaderboard_top en psql',
        run: async (env) => {
          const [open, shy, loser] = [1, 2, 3].map(() => makeUser(env.backend.databaseUrl))
          sql(env, `update public.profiles set is_pro = true where id = :'u'`, { u: open.uid })
          sql(env, `update public.profiles set is_public = false where id = :'u'`, { u: shy.uid })
          const g = guildWith(env, open.uid)
          won(env, open.uid, loser.uid)
          won(env, shy.uid, loser.uid)
          // Victoires de toujours : un tableau qu'aucun cas précédent ne lit (le top est en cache).
          const body = await ok(await get(env, '/api/leaderboard?board=battles&period=all', loser.uid), PlayerBoard)
          assert.deepEqual(body.entries, json(env, `select wm.leaderboard_top('battles', 'all') -> 'entries'`))
          const row = (uid: string) => body.entries.find((e) => e.user_id === uid)!
          assert.deepEqual([row(open.uid).pro, row(open.uid).guild?.id], [true, g])
          assert.ok(!('pro' in row(shy.uid)) && !('guild' in row(shy.uid)), JSON.stringify(row(shy.uid)))
        },
      },
    ],
  },
]
