import { execFile } from 'node:child_process'
import type { Browser } from '@playwright/test'
import { describe, expect, it } from 'vitest'
import { ORIGINAL } from '@/lib/brand'
import { capture, permis } from './compare'

// Hôtes d'origine tirés de la constante, sous .invalid : jamais résolus (RFC 2606), quoi que fasse la garde.
const ORIGINE = `https://www.${ORIGINAL.slice(0, 4)}-${ORIGINAL.slice(4)}.invalid`
const NOUS = 'https://demo.invalid'
const PUBLIQUES = ['/', '/login', '/signup', '/rules', '/terms', '/privacy']

describe('garde C34', () => {
  it('site d\'origine : les six pages publiques, rien d\'autre ; tout avec l\'accord', () => {
    for (const base of [ORIGINE, `http://${ORIGINAL.toUpperCase()}.invalid:8080/collection`, `https://api.${ORIGINAL}.invalid`]) {
      for (const chemin of PUBLIQUES) expect(permis(base, chemin, false), chemin).toBe(true)
      for (const chemin of ['/collection', '/pulls', '/trades/{id}', '/forgot-password', '/login/', '/login?next=/pulls', '//login', '/LOGIN', ''])
        expect(permis(base, chemin, false), chemin).toBe(false)
      expect(permis(base, '/collection', true)).toBe(true)
    }
  })

  it('un hôte à nous : tout', () => {
    for (const base of [NOUS, 'http://127.0.0.1:3100']) expect(permis(base, '/collection', false)).toBe(true)
  })

  it('capture() refuse une page connectée, ou une session sur une page publique, sans ouvrir de contexte', async () => {
    const browser = { newContext: () => { throw new Error('contexte ouvert') } } as unknown as Browser
    const refus = (o: { chemins: string[]; session?: string }) => capture({ browser, base: ORIGINE, accord: false, ...o })
    await expect(refus({ chemins: ['/', '/collection'] })).rejects.toThrow('Site d\'origine : /collection refusé sans --accord (C34)')
    await expect(refus({ chemins: ['/'], session: 'a.json' })).rejects.toThrow('Site d\'origine : session refusé sans --accord (C34)')
    await expect(refus({ chemins: ['/'] })).rejects.toThrow('contexte ouvert')
  })

  // Aucun navigateur à ce chemin : une garde passée échoue au lancement, avec un autre message, et aucune requête ne part.
  const lancer = (...args: string[]) => new Promise<{ code: unknown; err: string }>((resolve) => {
    execFile('node', ['parity/compare.ts', ...args], { env: { ...process.env, PW_CHROMIUM_PATH: '/absent/chromium' } }, (e, _, err) => resolve({ code: e?.code, err }))
  })
  const CONNECTE = ['--connecte', '--session-a', 'a.json', '--session-b', 'b.json']

  it('en ligne de commande : --connecte refusé avant le navigateur, de chaque côté ; --accord lève le refus', async () => {
    const [enA, enB, session, accord, publiques, nous, usage] = await Promise.all([
      lancer(ORIGINE, NOUS, ...CONNECTE), lancer(NOUS, ORIGINE, ...CONNECTE), lancer(ORIGINE, NOUS, '--session-a', 'a.json'),
      lancer(ORIGINE, NOUS, ...CONNECTE, '--accord'), lancer(ORIGINE, NOUS), lancer(NOUS, NOUS, ...CONNECTE), lancer(NOUS, NOUS, '--connecte'),
    ])
    for (const { code, err } of [enA, enB]) {
      expect(code).toBe(1)
      expect(err).toContain('Site d\'origine : /pulls, /pull, /collection, ')
      expect(err).toContain(', /settings, session refusé sans --accord (C34)')
    }
    expect(session).toMatchObject({ code: 1, err: expect.stringContaining('Site d\'origine : session refusé sans --accord (C34)') })
    for (const { code, err } of [accord, publiques, nous]) {
      expect(code).toBe(1)
      expect(err).toContain('/absent/chromium')
      expect(err).not.toContain('C34')
    }
    expect(usage).toEqual({ code: 1, err: expect.stringContaining('npm run parity -- <base A> <base B> [--connecte --session-a f --session-b f] [--accord]') })
  }, 60_000)
})
