import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({})) // lib/route.ts charge le client admin
const { fullAt, readLimited } = await import('@/lib/read-limit')

const T = Date.parse('2026-12-27T12:00:00Z')
const MARKET = '/api/marketplace'
const OTHER = '/api/my-collection'
const SLOW = 'Le site demande de ralentir'
// n lectures au même instant : combien sont admises.
const admitted = (n: number, uid: string, path: string, now: number) =>
  Array.from({ length: n }, () => readLimited(uid, path, now)).filter((r) => r === null).length

beforeEach(() => fullAt.clear())

describe('readLimited', () => {
  it('marché : 60 lectures d\'avance, la 61e refusée au format D§8.2, une de plus toutes les 500 ms', () => {
    expect(admitted(60, 'a', MARKET, T)).toBe(60)
    expect(readLimited('a', MARKET, T)).toStrictEqual({ status: 429, body: { error: SLOW, message: SLOW, retry_after: 1 }, retryAfter: 1 })
    expect(admitted(2, 'a', MARKET, T + 499)).toBe(0)
    // Les refus n'ont rien coûté : le jeton de 500 ms est là, et un seul.
    expect(admitted(2, 'a', MARKET, T + 500)).toBe(1)
  })

  it('reste : 150 lectures d\'avance, la 151e refusée, une de plus toutes les 100 ms', () => {
    expect(admitted(151, 'a', OTHER, T)).toBe(150)
    expect(admitted(2, 'a', OTHER, T + 99)).toBe(0)
    expect(admitted(2, 'a', OTHER, T + 100)).toBe(1)
  })

  it('moyenne tenue sur une minute : 120 au marché et 600 ailleurs, en plus de la réserve', () => {
    let market = 0
    let other = 0
    for (let ms = 0; ms < 60_000; ms += 50) {
      market += admitted(1, 'a', MARKET, T + ms)
      other += admitted(1, 'a', OTHER, T + ms)
    }
    expect(market).toBe(60 + 119)
    expect(other).toBe(150 + 599)
  })

  it('toutes les routes du marché partagent un seau ; le reste a le sien ; deux joueurs sont indépendants', () => {
    expect(admitted(59, 'a', `${MARKET}/mine`, T)).toBe(59)
    expect(admitted(2, 'a', `${MARKET}/cards/x/sales`, T)).toBe(1)
    expect(admitted(1, 'a', OTHER, T)).toBe(1)
    expect(admitted(1, 'b', MARKET, T)).toBe(1)
  })

  it('la réserve se refait entière, jamais au-delà', () => {
    admitted(60, 'a', MARKET, T)
    expect(admitted(90, 'a', MARKET, T + 3_600_000)).toBe(60)
    // Seau plein depuis longtemps, pas encore oublié : celui de a, entamé, est devant lui.
    admitted(60, 'a', MARKET, T)
    admitted(1, 'b', MARKET, T)
    expect(admitted(90, 'b', MARKET, T + 20_000)).toBe(60)
  })

  it.each([20_000, 60_000, 3_600_000])('horloge du serveur reculée de %i ms : le joueur est servi tout de suite, et la limite tient toujours', (back) => {
    admitted(1, 'b', MARKET, T) // en tête : après 20 s de recul, il retient encore celui de a
    admitted(60, 'a', MARKET, T)
    expect(admitted(90, 'a', MARKET, T - back)).toBe(60)
    expect(admitted(2, 'a', MARKET, T - back + 500)).toBe(1)
  })

  it('10 000 joueurs, une heure après : la première lecture rend leur mémoire', () => {
    for (let i = 0; i < 10_000; i++) readLimited(`u${i}`, OTHER, T + i)
    expect(fullAt.size).toBeLessThan(10_000)
    readLimited('a', OTHER, T + 3_600_000)
    expect([...fullAt.keys()]).toHaveLength(1)
  })

  it('ni un robot sans relâche, ni un seau d\'avant un recul de 31 s, ne retient la mémoire des joueurs de passage', () => {
    readLimited('avant', MARKET, T + 31_000)
    let most = 0
    for (let i = 0; i < 1_200; i++) { // deux minutes
      readLimited('robot', MARKET, T + i * 100)
      readLimited(`u${i}`, OTHER, T + i * 100)
      most = Math.max(most, fullAt.size)
    }
    expect(most).toBeLessThan(20)
  })
})
