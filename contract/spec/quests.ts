import assert from 'node:assert/strict'
import { z } from 'zod'
import type { ContractEnv, RouteSpec } from '../../lib/contract.ts'
import { api, failed, idem, Iso, makeUser, noSession, ok, psql, send } from '../users.ts'

// Objectifs du jour (M6c, Task 20, O2) : wm.quest_state, réponse de GET /api/quests et de POST /api/quests/claim.
const QuestState = z.strictObject({
  day: z.iso.date(),
  resets_at: Iso,
  quests: z.array(z.strictObject({ id: z.string(), target: z.int().min(1), reward: z.int().min(0), progress: z.int().min(0), claimed_at: Iso.nullable() })),
  bonus: z.strictObject({ reached: z.int().min(0), total: z.int().min(0), granted: z.boolean(), claimed: z.boolean() }),
})
const CLAIM = '/api/quests/claim'
const TZ = { 'x-wiki-calendar-tz': 'Europe/Paris' }

const sql = (env: ContractEnv, query: string, uid: string) => psql(env.backend.databaseUrl, query, { uid })
const today = `(now() at time zone 'Europe/Paris')::date`
const state = async (env: ContractEnv, uid: string) => ok(await api(env, '/api/quests', { uid, headers: TZ }), QuestState)
const claim = (env: ContractEnv, uid: string | undefined, body: unknown, headers: Record<string, string> = idem()) =>
  send(env, 'POST', CLAIM, uid, body, { ...TZ, ...headers })

export const questsRead: RouteSpec = {
  method: 'GET',
  path: '/api/quests',
  source: 'M6c 20 (O2)',
  confidence: 'ajouté',
  cases: [
    noSession('GET', '/api/quests'),
    {
      name: 'joueur neuf → trois objectifs à 0 (Ouvre 3 paquets +20, Trouve une SR +50, Gagne une bataille +30), jour et minuit du fuseau ; un paquet ouvert → 1 / 3',
      run: async (env) => {
        const { uid } = makeUser(env.backend.databaseUrl, { humanVerified: true })
        const s = await state(env, uid)
        assert.equal(s.day, sql(env, `select ${today}`, uid))
        assert.equal(Date.parse(s.resets_at), Date.parse(sql(env, `select to_json((${today} + 1)::timestamp at time zone 'Europe/Paris') #>> '{}'`, uid)))
        assert.deepEqual(s.quests, [
          { id: 'open', target: 3, reward: 20, progress: 0, claimed_at: null },
          { id: 'sr', target: 1, reward: 50, progress: 0, claimed_at: null },
          { id: 'win', target: 1, reward: 30, progress: 0, claimed_at: null },
        ])
        assert.deepEqual(s.bonus, { reached: 0, total: 3, granted: false, claimed: false })
        assert.equal((await send(env, 'POST', '/api/packs/open', uid, undefined, TZ)).status, 200)
        assert.equal((await state(env, uid)).quests[0].progress, 1)
      },
    },
  ],
}

export const questsClaim: RouteSpec = {
  method: 'POST',
  path: CLAIM,
  source: 'M6c 20 (O2)',
  confidence: 'ajouté',
  cases: [
    noSession('POST', CLAIM),
    {
      name: 'corps sans objectif → 400 invalid_request ; objectif inconnu → 404 ; pas atteint → 409 quest_not_reached',
      run: async (env) => {
        const { uid } = makeUser(env.backend.databaseUrl)
        await failed(await claim(env, uid, { quest: 1 }), 400, 'invalid_request')
        assert.equal((await failed(await claim(env, uid, { quest: 'nope' }), 404)).error, 'Objectif introuvable')
        assert.equal((await failed(await claim(env, uid, { quest: 'open' }), 409, 'quest_not_reached')).error, 'Cet objectif n\'est pas encore atteint')
      },
    },
    {
      name: 'atteint → 200, l\'état relu (claimed_at posé), +20 au solde ; même Idempotency-Key → même corps, sans second crédit ; nouvelle clé → 409 already_claimed',
      run: async (env) => {
        const { uid } = makeUser(env.backend.databaseUrl)
        sql(env, `insert into wm.quest_progress (user_id, day, quest_id, progress) values (:'uid', ${today}, 'open', 3)`, uid)
        const key = idem()
        const s = await ok(await claim(env, uid, { quest: 'open' }, key), QuestState)
        Iso.parse(s.quests[0].claimed_at)
        assert.deepEqual(s, await state(env, uid))
        assert.equal(sql(env, `select wikibidous_balance from public.profiles where id = :'uid'`, uid), '20')
        assert.deepEqual(await ok(await claim(env, uid, { quest: 'open' }, key), QuestState), s)
        assert.equal((await failed(await claim(env, uid, { quest: 'open' }), 409, 'already_claimed')).error, 'Cet objectif a déjà été réclamé')
        assert.equal(sql(env, `select format('%s %s', count(*), sum(delta)) from wm.wb_ledger where user_id = :'uid' and reason = 'quest'`, uid), '1 20')
      },
    },
    {
      name: 'saut de fuseau : deux réclamations de l\'objectif dans l\'heure (deux autres jours) → 429 quest_hop, Retry-After de 23 h, sans crédit',
      run: async (env) => {
        const { uid } = makeUser(env.backend.databaseUrl)
        // Deux autres jours du même instant, réclamés par la fonction (fuseaux POSIX lointains : la route ne les accepte pas, le SQL si).
        sql(env, `insert into wm.quest_progress (user_id, day, quest_id, progress)
          select :'uid', (now() at time zone t)::date, 'win', 1 from unnest(array['Europe/Paris', 'XYZ-75', 'XYZ-99']) t;
          select wm.quest_claim(:'uid', 'win', t) from unnest(array['XYZ-75', 'XYZ-99']) t`, uid)
        const res = await claim(env, uid, { quest: 'win' })
        const body = await failed(res, 429, 'quest_hop')
        assert.deepEqual(Object.keys(body).toSorted(), ['code', 'error', 'message', 'retry_after'])
        const after = Number(res.headers.get('retry-after'))
        assert.ok(after > 23 * 3600 - 60 && after <= 23 * 3600, `Retry-After: ${after}`)
        assert.equal(sql(env, `select count(*) from wm.wb_ledger where user_id = :'uid' and reason = 'quest'`, uid), '2')
      },
    },
  ],
}

export const quests: RouteSpec[] = [questsRead, questsClaim]
