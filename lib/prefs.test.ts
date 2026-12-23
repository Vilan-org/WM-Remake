import { beforeEach, expect, test, vi } from 'vitest'

// Lecture paresseuse de /api/settings/preferences, tenue en suspens jusqu'à read.resolve().
const read = vi.hoisted(() => ({ resolve: (() => {}) as (body: unknown) => void }))
vi.mock('./api', () => ({ api: vi.fn(() => new Promise((r) => { read.resolve = r })) }))

// Module neuf par test : l'état du cache est global au module.
beforeEach(() => { vi.resetModules() })
const flush = () => new Promise((r) => setTimeout(r))

test('setPrefs : currentPrefs reflète aussitôt les préférences enregistrées et chaque abonné est prévenu', async () => {
  const { currentPrefs, setPrefs, subscribePrefs } = await import('./prefs')
  expect(currentPrefs()).toEqual({ sounds: false, hideSensitive: true, reduceMotion: false, ready: false })
  const listener = vi.fn()
  subscribePrefs(listener)
  setPrefs({ sounds: true, hideSensitive: false, reduceMotion: false })
  expect(currentPrefs()).toEqual({ sounds: true, hideSensitive: false, reduceMotion: false, ready: true })
  expect(listener).toHaveBeenCalledTimes(1)
  setPrefs({ sounds: false, hideSensitive: false, reduceMotion: false })
  expect(currentPrefs()).toEqual({ sounds: false, hideSensitive: false, reduceMotion: false, ready: true })
  expect(listener).toHaveBeenCalledTimes(2)
})

test('une lecture partie avant setPrefs n\'écrase pas, en revenant, la valeur enregistrée', async () => {
  const { currentPrefs, setPrefs, subscribePrefs } = await import('./prefs')
  const listener = vi.fn()
  subscribePrefs(listener) // lance la lecture
  setPrefs({ sounds: true, hideSensitive: false, reduceMotion: false })
  read.resolve({ sounds: false, hide_sensitive: true, reduce_motion: true })
  await flush()
  expect(currentPrefs()).toEqual({ sounds: true, hideSensitive: false, reduceMotion: false, ready: true })
  expect(listener).toHaveBeenCalledTimes(1)
})

test('témoin : sans enregistrement entre-temps, la lecture s\'applique et prévient les abonnés', async () => {
  const { currentPrefs, subscribePrefs } = await import('./prefs')
  const listener = vi.fn()
  subscribePrefs(listener)
  read.resolve({ sounds: true, hide_sensitive: false, reduce_motion: false })
  await flush()
  expect(currentPrefs()).toEqual({ sounds: true, hideSensitive: false, reduceMotion: false, ready: true })
  expect(listener).toHaveBeenCalledTimes(1)
})

// « Réduire les animations » (O10) : la classe de html suit la préférence, et reducedMotion() vaut elle ou celle du système.
test('setPrefs pose et retire la classe reduce-motion de html ; reducedMotion() = la préférence ou prefers-reduced-motion', async () => {
  const classes = new Set<string>()
  const system = { matches: false }
  vi.stubGlobal('document', { documentElement: { classList: { toggle: (c: string, on: boolean) => (on ? classes.add(c) : classes.delete(c)) } } })
  vi.stubGlobal('matchMedia', () => system)
  try {
    const { reducedMotion, setPrefs } = await import('./prefs')
    expect(reducedMotion()).toBe(false)
    setPrefs({ sounds: true, hideSensitive: true, reduceMotion: true })
    expect([...classes, reducedMotion()]).toEqual(['reduce-motion', true])
    setPrefs({ sounds: true, hideSensitive: true, reduceMotion: false })
    expect([...classes, reducedMotion()]).toEqual([false])
    system.matches = true
    expect(reducedMotion()).toBe(true)
  } finally {
    vi.unstubAllGlobals()
  }
})

test('réponse sans reduce_motion : illisible, l\'état prudent reste', async () => {
  const { currentPrefs, subscribePrefs } = await import('./prefs')
  subscribePrefs(vi.fn())
  read.resolve({ sounds: true, hide_sensitive: false })
  await flush()
  expect(currentPrefs().ready).toBe(false)
})
