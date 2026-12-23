import { describe, it, expect, vi, beforeEach } from 'vitest'

const rpc = vi.fn()
const cacheTag = vi.fn()
const cacheLife = vi.fn()
vi.mock('next/cache', () => ({ cacheTag, cacheLife }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ schema: () => ({ rpc }) }) }))

const { publicRules, recharge } = await import('@/lib/public-rules')

const demo = { title: 'Combattant', description: 'Gagne 5 batailles.', reward: 50, threshold: 5 }
// Réponse de wm.public_rules (52_signup_extras.test.sql), clés en plus comprises : elles passent sans gêner.
const RULES = {
  config: { pack_size: 5, pack_period_s: { free: 600, pro: 180 }, pack_cap_default: 10, battle: { quota_free: 3, quota_pro: 10 },
    guild: { donations_per_day: 1, max_members: 200 } },
  achievements: 51,
  demo: { first_l: demo, wins_5: demo, cards_250: demo },
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('publicRules', () => {
  it('lecture en cache (tag config, profil hours) → règles lues', async () => {
    rpc.mockResolvedValueOnce({ data: RULES, error: null })
    expect(await publicRules()).toMatchObject({ config: { pack_size: 5, pack_cap_default: 10 }, achievements: 51 })
    expect(rpc).toHaveBeenCalledWith('public_rules', {})
    expect(cacheTag.mock.calls).toEqual([['config']])
    expect(cacheLife.mock.calls).toEqual([['hours']])
  })

  it('code occupé (gardé une seconde), erreur levée, corps illisible ou clé manquante → null, jamais une exception', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: '55P03' } })
    expect(await publicRules()).toBeNull()
    expect(cacheLife.mock.calls).toEqual([['auction']])
    rpc.mockResolvedValueOnce({ data: null, error: { code: '42883' } })
    expect(await publicRules()).toBeNull()
    for (const data of ['x', { ...RULES, achievements: 0 }, { ...RULES, config: { ...RULES.config, pack_cap_default: undefined } }]) {
      rpc.mockResolvedValueOnce({ data, error: null })
      expect(await publicRules()).toBeNull()
    }
  })

  it('succès de la démonstration absent ou illisible → les autres règles lues, demo null', async () => {
    rpc.mockResolvedValueOnce({ data: { ...RULES, demo: { first_l: demo, wins_5: demo } }, error: null })
    expect(await publicRules()).toMatchObject({ config: { pack_size: 5, pack_cap_default: 10 }, achievements: 51, demo: null })
  })
})

describe('recharge', () => {
  it('période des paquets gratuits, ou « régulièrement » sans les règles', async () => {
    rpc.mockResolvedValueOnce({ data: RULES, error: null })
    expect(recharge(await publicRules())).toBe('toutes les 10 minutes')
    expect(recharge(null)).toBe('régulièrement')
  })
})
