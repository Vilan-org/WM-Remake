import { createECDH } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fromBase64Url, pushState, subscribePush } from '@/lib/push-browser'

describe('fromBase64Url', () => {
  it('« BAEC » → [4, 1, 2]', () => expect(fromBase64Url('BAEC')).toEqual(new Uint8Array([4, 1, 2])))
  it('« - » et « _ » décodés comme « + » et « / »', () => expect([...fromBase64Url('-_-_')]).toEqual([...Buffer.from('+/+/', 'base64')]))
  it('clé VAPID publique sans « = » (87 caractères) → ses 65 octets', () => {
    const key = createECDH('prime256v1')
    expect(Buffer.from(fromBase64Url(key.generateKeys('base64url')))).toEqual(key.getPublicKey())
  })
})

afterEach(() => vi.unstubAllGlobals())

const SUB = { endpoint: 'https://push.example/x' }
// Abonnement du navigateur, lié à la clé `key` (base64url ; null : à aucune).
const bound = (key: string | null) =>
  ({ options: { applicationServerKey: key && fromBase64Url(key).buffer }, toJSON: () => SUB, unsubscribe: vi.fn(async () => true) })

describe('pushState', () => {
  const stub = (sub: ReturnType<typeof bound> | null) => {
    vi.stubGlobal('Notification', { permission: 'granted' })
    vi.stubGlobal('window', { PushManager: {}, Notification: {} })
    vi.stubGlobal('navigator', { serviceWorker: { getRegistration: async () => ({ pushManager: { getSubscription: async () => sub } }) } })
  }

  it.each([['une autre clé', 'BAED'], ['aucune clé', null]])('pushState(clé) : abonnement lié à %s → off, sans abonnement', async (_, key) => {
    stub(bound(key))
    expect(await pushState('BAEC')).toEqual({ state: 'off', sub: null })
  })

  it('pushState(clé) : abonnement lié à la même clé → on', async () => {
    stub(bound('BAEC'))
    expect(await pushState('BAEC')).toEqual({ state: 'on', sub: SUB })
  })

  it('pushState() sans clé : l\'abonnement est rendu, quelle que soit la sienne ; sans abonnement → off', async () => {
    stub(bound('BAED'))
    expect(await pushState()).toEqual({ state: 'on', sub: SUB })
    stub(null)
    expect(await pushState()).toEqual({ state: 'off', sub: null })
  })
})

describe('subscribePush', () => {
  it('permission d\'abord, puis register ; subscribe une seule fois, sur la registration de ready, une fois ready résolu', async () => {
    const calls: string[] = []
    // Registration de register() : son worker est encore « installing » au premier enregistrement (Chromium refuserait subscribe).
    const early = { pushManager: { subscribe: vi.fn() } }
    const reg = { pushManager: { getSubscription: async () => null, subscribe: vi.fn(async () => bound('BAEC')) } }
    let resolve!: (r: typeof reg) => void
    const ready = new Promise<typeof reg>((r) => { resolve = r })
    vi.stubGlobal('Notification', { requestPermission: vi.fn(async () => { calls.push('permission'); return 'granted' }) })
    const register = vi.fn(async () => { calls.push('register'); return early })
    vi.stubGlobal('navigator', { serviceWorker: { register, ready } })

    const sub = subscribePush('BAEC')
    await new Promise((r) => setTimeout(r, 0))
    expect(calls).toEqual(['permission', 'register'])
    expect(register).toHaveBeenCalledWith('/sw.js', { scope: '/', updateViaCache: 'none' })
    expect(reg.pushManager.subscribe).not.toHaveBeenCalled()

    resolve(reg)
    expect(await sub).toEqual(SUB)
    expect(reg.pushManager.subscribe).toHaveBeenCalledTimes(1)
    expect(reg.pushManager.subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: new Uint8Array([4, 1, 2]) })
    expect(early.pushManager.subscribe).not.toHaveBeenCalled()
  })

  it('« Bloquer » à l\'invite (requestPermission → denied) : null, ni register ni subscribe', async () => {
    vi.stubGlobal('Notification', { requestPermission: vi.fn(async () => 'denied') })
    const register = vi.fn()
    vi.stubGlobal('navigator', { serviceWorker: { register, ready: new Promise(() => {}) } })
    expect(await subscribePush('BAEC')).toBeNull()
    expect(register).not.toHaveBeenCalled()
  })

  it.each([
    ['une autre clé : retiré avant subscribe', 'BAED', ['unsubscribe', 'subscribe']],
    ['la même clé : gardé, aucun unsubscribe', 'BAEC', ['subscribe']],
  ])('ancien abonnement lié à %s', async (_, key, calls) => {
    const seen: string[] = []
    const old = bound(key)
    old.unsubscribe.mockImplementation(async () => { seen.push('unsubscribe'); return true })
    const reg = { pushManager: { getSubscription: async () => old, subscribe: async () => { seen.push('subscribe'); return bound('BAEC') } } }
    vi.stubGlobal('Notification', { requestPermission: async () => 'granted' })
    vi.stubGlobal('navigator', { serviceWorker: { register: async () => reg, ready: Promise.resolve(reg) } })
    expect(await subscribePush('BAEC')).toEqual(SUB)
    expect(seen).toEqual(calls)
  })
})
