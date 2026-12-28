import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createClient } from './server'
import { sessionUid, verified } from './session'

const getAll = vi.fn()
vi.mock('next/headers', () => ({ cookies: async () => ({ getAll, set: vi.fn() }) }))
const getClaims = vi.fn()
// Client du joueur ; `rafraichi` : getClaims() a renouvelé la session, donc réécrit le cookie.
const client = (rafraichi = false) => (changed: () => void) => ({ auth: { getClaims: async () => { if (rafraichi) changed(); return getClaims() } } })
const T0 = Date.parse('2026-12-28T12:00:00Z')
const jeton = (sub: string, reste_s = 3600) => getClaims.mockResolvedValue({ data: { claims: { sub, exp: Date.now() / 1000 + reste_s } }, error: null })

beforeEach(() => { vi.useFakeTimers({ now: T0 }); getClaims.mockReset(); verified.clear() })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs() })

it('le même en-tête Cookie n’est vérifié qu’une fois par minute', async () => {
  jeton('a')
  expect([await sessionUid('s=1', client()), await sessionUid('s=1', client())]).toEqual(['a', 'a'])
  expect(getClaims).toHaveBeenCalledTimes(1)
  vi.setSystemTime(T0 + 59_999)
  await sessionUid('s=1', client())
  expect(getClaims).toHaveBeenCalledTimes(1)
  vi.setSystemTime(T0 + 60_000)
  getClaims.mockResolvedValue({ data: null, error: null })
  expect(await sessionUid('s=1', client())).toBeNull()
})

it('un autre cookie est un autre joueur ; un caractère de différence suffit', async () => {
  jeton('a')
  await sessionUid('s=1', client())
  getClaims.mockResolvedValue({ data: null, error: null })
  expect([await sessionUid('s=2', client()), await sessionUid('s=1 ', client()), await sessionUid(null, client())]).toEqual([null, null, null])
  expect(getClaims).toHaveBeenCalledTimes(4)
})

it('un refus n’est jamais gardé', async () => {
  getClaims.mockResolvedValue({ data: null, error: { message: 'Invalid JWT signature' } })
  expect(await sessionUid('s=1', client())).toBeNull()
  jeton('a')
  expect(await sessionUid('s=1', client())).toBe('a')
})

it('jamais gardé au-delà du moment où supabase-js renouvelle la session (90 s avant l’échéance)', async () => {
  jeton('a', 100)
  await sessionUid('s=1', client())
  vi.setSystemTime(T0 + 9_999)
  await sessionUid('s=1', client())
  expect(getClaims).toHaveBeenCalledTimes(1)
  vi.setSystemTime(T0 + 10_000)
  await sessionUid('s=1', client())
  expect(getClaims).toHaveBeenCalledTimes(2)
})

it('session renouvelée pendant la vérification : l’ancien cookie n’est pas gardé', async () => {
  jeton('a')
  expect([await sessionUid('s=vieux', client(true)), await sessionUid('s=vieux', client(true))]).toEqual(['a', 'a'])
  expect(getClaims).toHaveBeenCalledTimes(2)
})

// proxy.ts, l'autre client : contract/spec/auth.ts, sur une vraie session.
it('le client des routes appelle `changed` quand il renouvelle la session', async () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://s.test')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'cle')
  const session = { access_token: 'vieux', refresh_token: 'r1', token_type: 'bearer', expires_in: 3600, user: { id: 'a' } }
  getAll.mockReturnValue([{ name: 'sb-s-auth-token', value: JSON.stringify({ ...session, expires_at: T0 / 1000 + 60 }) }])
  const fetch = vi.fn(async () => Response.json({ ...session, access_token: 'neuf', refresh_token: 'r2' }))
  vi.stubGlobal('fetch', fetch)
  const changed = vi.fn()
  const { data } = await (await createClient(changed)).auth.getSession()
  expect(data.session?.access_token).toBe('neuf')
  expect(changed).toHaveBeenCalledTimes(1)
})

it('mémoire bornée, sans aucun cookie en clair', async () => {
  jeton('a')
  for (let i = 0; i < 10_050; i++) await sessionUid(`s=${i}`, client())
  expect(verified.size).toBe(10_000)
  expect([...verified.keys()].some((k) => k.startsWith('s='))).toBe(false)
  getClaims.mockClear()
  await sessionUid('s=10049', client()) // le dernier est gardé, le premier est sorti
  expect(getClaims).not.toHaveBeenCalled()
  await sessionUid('s=0', client())
  expect(getClaims).toHaveBeenCalledTimes(1)
})
