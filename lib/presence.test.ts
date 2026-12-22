import { expect, test } from 'vitest'
import { byPresence, seenText } from '@/lib/presence'

const now = Date.parse('2026-12-22T15:00:00')
const ago = (min: number) => new Date(now - min * 60_000).toISOString()

test('seenText : en ligne, minutes, heures, hier, puis la date ; rien sans présence ni date', () => {
  expect(seenText({ online: true, last_seen_at: ago(3) }, now)).toBe('En ligne')
  expect(seenText({ online: false, last_seen_at: ago(12) }, now)).toBe('Vu il y a 12\u00a0min')
  expect(seenText({ online: false, last_seen_at: ago(130) }, now)).toBe('Vu il y a 2\u00a0h')
  expect(seenText({ online: false, last_seen_at: ago(26 * 60) }, now)).toBe('Vu hier')
  expect(seenText({ online: false, last_seen_at: '2026-12-12T15:00:00' }, now)).toBe('Vu le 12 déc.')
  expect(seenText({ online: false, last_seen_at: null }, now)).toBeNull()
  expect(seenText({}, now)).toBeNull()
})

test('byPresence : en ligne puis les autres, l\'ordre reçu gardé dans chaque groupe', () => {
  const rows = [{ n: 'a' }, { n: 'b', online: true }, { n: 'c', online: false }, { n: 'd', online: true }]
  expect(byPresence(rows, (r) => r).map((g) => g.map((r) => r.n))).toEqual([['b', 'd'], ['a', 'c']])
})
