import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'

// Révélation « jeu » (M6c, E7) : la carte arrive de dos et se retourne en 3D (seul div.retourne tourne), l'aura de sa rareté reste
// hors de l'élément qui tourne, seuls transform, translate, rotate, scale et opacity s'animent ; en mouvement réduit, rien ne tourne.
// Joueurs non Pro seulement : un tirage Pro hors de e2e/pulls.spec.ts tomberait sur sa surcharge des poids (pulls.spec.ts:19-21).

const MOVING = ['transform', 'translate', 'rotate', 'scale', 'opacity']
// Clés d'une image-clé qui ne sont pas des propriétés animées (KeyframeEffect.getKeyframes).
const META = ['offset', 'computedOffset', 'easing', 'composite']

async function open(page: Page) {
  await page.goto('/pulls')
  await page.getByRole('button', { name: 'Ouvrir', exact: true }).click()
}

test.describe('mouvement complet', () => {
  test.use({ reducedMotion: 'no-preference' })
  test('carte de dos puis retournée, cérémonie de sa rareté, aura hors de l\'élément qui tourne, propriétés animées', async ({ page, login }) => {
    await login({ humanVerified: true })
    await open(page)
    const turn = page.locator('section.ceremony .retourne')
    await turn.waitFor()
    // Animation figée et rembobinée avant lecture : sans ce gel, le résultat dépendrait de la vitesse de la machine (--ease-out-expo).
    // Toujours la matrice, jamais toBeVisible : backface-visibility laisse le dos « visible » pour Playwright.
    const [name, back, face] = await turn.evaluate(async (el) => {
      const a = el.getAnimations()[0] as CSSAnimation
      a.pause()
      a.currentTime = 0
      const m11 = () => new DOMMatrix(getComputedStyle(el).transform).m11
      const back = m11()
      // Écoute posée avant la reprise : la fin ne peut pas lui échapper.
      const ended = new Promise<void>((r) => el.addEventListener('animationend', (e) => { if (e.target === el) r() }))
      a.play()
      await ended
      return [a.animationName, back, m11()] as const
    })
    expect(name).toBe('card-flip')
    expect(back).toBeLessThan(-0.9)
    expect(face).toBeGreaterThan(0.999)

    const ceremony = page.locator('section.ceremony')
    const tier = await page.locator('.retourne > :not(.dos)').evaluate((el) => [...el.classList].find((c) => c.startsWith('glow-'))!.slice(5))
    await expect(ceremony).toHaveAttribute('data-rarete', tier)
    await expect(ceremony.locator('.aura')).toHaveCount(1)
    await expect(page.locator('.animate-card-flip .aura')).toHaveCount(0)

    // Aucune transition de survol dans le relevé : le pointeur quitte la scène.
    await page.mouse.move(0, 0)
    const animated = await ceremony.evaluate((root) => document.getAnimations()
      .filter((a): a is CSSAnimation => a instanceof CSSAnimation && root.contains((a.effect as KeyframeEffect).target))
      .flatMap((a) => (a.effect as KeyframeEffect).getKeyframes().flatMap((k) => Object.keys(k).map((p) => `${a.animationName} ${p}`))))
    expect(animated.map((s) => s.split(' ')[0])).toContain('card-flip')
    expect(animated.filter((s) => {
      const p = s.split(' ')[1]
      return !META.includes(p) && !p.startsWith('--') && !MOVING.includes(p)
    })).toEqual([])
  })
})

test.describe('mouvement réduit', () => {
  test.use({ reducedMotion: 'reduce' })
  test('face visible dès l\'apparition, sans rotation ; aucune boucle ; pas de cinématique ; la carte est annoncée', async ({ page, login }) => {
    await login({ humanVerified: true })
    await open(page)
    const turn = page.locator('section.ceremony .retourne')
    await turn.waitFor()
    expect(await turn.evaluate((el) => [el.getAnimations().length, new DOMMatrix(getComputedStyle(el).transform).m11])).toEqual([0, 1])
    await expect(page.locator('section.ceremony[data-motion="reduced"]')).toBeVisible()
    expect(await page.locator('section.ceremony').evaluate((root) => document.getAnimations()
      .filter((a) => root.contains((a.effect as KeyframeEffect).target) && a.effect!.getTiming().iterations === Infinity).length)).toBe(0)
    await expect(page.locator('[data-cinematic]')).toHaveCount(0)
    await expect(page.locator('main [aria-live="polite"]')).toHaveText(/^Carte 1 \/ 5 : .+, /)
  })
})
