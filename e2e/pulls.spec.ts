import { randomUUID } from 'node:crypto'
import type { Locator, Page } from '@playwright/test'
import { TIMING } from '../lib/aura.ts'
import { formatInt } from '../lib/format.ts'
import {
  balance, comeBack, expect, expectTargets, FAILS, hydrated, MIN_TARGET, noSideScroll, rewriteJson, rewriteShop, routeOnce, settle, sql,
  test,
} from './fixtures'

const RARITY_LABEL = '(Légendaire|Ultra rare|Super rare|Rare|Peu commune|Commune)'

// Compteur visible « Carte n / N » (texte exact : la région aria-live dit « Carte n / N : … »).
const counter = (page: Page, n: number, total = 5) => page.getByText(`Carte ${n} / ${total}`, { exact: true })
const openButton = (page: Page) => page.getByRole('button', { name: 'Ouvrir', exact: true })
const stockFrame = (page: Page) => page.locator('div.card-frame').filter({ hasText: 'paquets disponibles' })
// Un seul paquet, posé : la dotation de départ est de 10 (1870). Sans date, la première synchro démarre l'horloge.
const onePack = (uid: string) => sql(`update public.profiles set packs_remaining = 1 where id = :'uid'`, { uid })

async function openPack(page: Page) {
  await openButton(page).click()
  await expect(counter(page, 1)).toBeVisible()
}

// Tirage des joueurs Pro réduit aux L le temps de `run` : le catalogue partagé n'est pas touché, les poids sont rendus dans tous les cas.
// Ces tests se suivent dans un seul worker (pas de fullyParallel) ; deux copies en parallèle (--repeat-each) se gêneraient.
// ⚠ Toute ouverture de paquet en Pro doit rester dans ce fichier : ailleurs, elle tirerait des L pendant la surcharge.
async function onlyLegendariesForPro(run: () => Promise<void>) {
  const before = sql(`select value::text from wm.config where key = 'draw_weights'`)
  // Une surcharge restée d'un run interrompu ne doit jamais devenir la valeur « d'origine » rendue en fin de test.
  expect(JSON.parse(before).pro, 'draw_weights.pro est déjà surchargé à {"L": 1}').not.toEqual({ L: 1 })
  sql(`update wm.config set value = jsonb_set(value, '{pro}', '{"L": 1}') where key = 'draw_weights'`)
  try {
    await run()
  } finally {
    sql(`update wm.config set value = :'before'::jsonb where key = 'draw_weights' and value -> 'pro' = '{"L": 1}'::jsonb`, { before })
  }
}

// Réponse réelle de /api/packs/open, réécrite (paquet d'une carte, paquet vide).
const rewriteOpen = (page: Page, edit: (body: { cards: unknown[] }) => void) => rewriteJson(page, '**/api/packs/open', edit)

test('repos : stock, compte à rebours, barre de 10, Ouvrir, Pro du jour, aide', async ({ page, login }) => {
  onePack((await login()).uid)
  await page.goto('/pulls')
  const frame = stockFrame(page)
  await expect(frame).toContainText('1 / 10')
  await expect(frame).toContainText('Prochain dans')
  const timer = frame.locator('span.font-mono')
  await expect(timer).toHaveText(/^\d+:\d\d$/)
  const first = await timer.textContent()
  await expect(timer).not.toHaveText(first!, { timeout: 2_000 })
  await expect(page.locator('[data-stock-bar] > *')).toHaveCount(10)
  await expect(openButton(page)).toBeEnabled()

  const pro = page.getByRole('region', { name: 'Paquet PRO du jour' })
  await expect(pro).toContainText('Réservé aux membres Pro')
  await expect(pro.getByRole('button', { name: 'Récupérer' })).toHaveCount(0)

  await page.getByRole('button', { name: 'Comment ça marche ?' }).click()
  const help = page.getByRole('dialog', { name: 'Comment ça marche ?' })
  await expect(help).toContainText('L ≥ 20 000')
  await expect(help).toContainText('C < 50')
  await expect(help).toContainText('vues par mois')
  // Une vraie carte du catalogue par palier, vignette sans h3 (role=img), lue à l'ouverture de l'aide.
  await expect(help.locator('ol[data-ready]').getByRole('img', { name: new RegExp(`, ${RARITY_LABEL}$`) })).toHaveCount(6)
  await expect(help).toContainText('Brillante')
  await page.keyboard.press('Escape')
  await expect(help).toBeHidden()
})

test('première ouverture → vérification anti-bot → révélation', async ({ page, login }) => {
  onePack((await login()).uid)
  await page.goto('/pulls')
  const checks: string[] = []
  page.on('request', (r) => { if (r.url().endsWith('/api/human-check')) checks.push(r.postData() ?? '') })
  await openPack(page)
  // Sans clé de site (banc), le widget rend 'dev-bypass' tout seul et l'ouverture est relancée une fois.
  expect(checks).toEqual([JSON.stringify({ token: 'dev-bypass' })])

  await expect(page.locator('div.animate-card-flip.relative.touch-none.cursor-grab')).toBeVisible()
  // « Encore N cartes » est un texte sous le grand bouton (E19), plus un bouton désactivé ; \s : texte non normalisé.
  const more = page.getByText(/^Encore\s\d+\scartes?$/)
  await expect(more).toHaveText('Encore 4 cartes')
  await expect(page.getByRole('button', { name: /^Encore/ })).toHaveCount(0)
  for (let k = 0; k < 4; k++) await page.keyboard.press('ArrowRight')
  await expect(counter(page, 5)).toBeVisible()
  await expect(more).toHaveCount(0)
  const done = page.getByRole('button', { name: 'Continuer' })
  await expect(done).toBeEnabled()
  await expect(page.locator('main [aria-live="polite"]')).toHaveText(new RegExp(`^Carte 5 / 5 : .+, ${RARITY_LABEL}`))

  await done.click()
  const recap = page.getByRole('region', { name: 'Récapitulatif' })
  await expect(recap.locator('div[class*="glow-"]')).toHaveCount(5)
  // Premier paquet d'un compte neuf : au moins une première copie.
  await expect(recap.getByText('Nouvelle').first()).toBeVisible()
  await recap.getByRole('button', { name: 'Retour aux paquets' }).click()
  await expect(stockFrame(page)).toContainText('0 / 10')
  await expect(openButton(page)).toBeDisabled()
})

test('balayage de 80 px → carte suivante, puis précédente', async ({ page, login }) => {
  await login({ humanVerified: true })
  await page.goto('/pulls')
  await openPack(page)
  const box = (await page.locator('div.animate-card-flip').boundingBox())!
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  const swipe = async (dx: number) => {
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + dx, y, { steps: 6 })
    await page.mouse.up()
  }
  await swipe(-40)
  await expect(counter(page, 1)).toBeVisible()
  await swipe(-80)
  await expect(counter(page, 2)).toBeVisible()
  await swipe(80)
  await expect(counter(page, 1)).toBeVisible()
})

test('bouton rond, grand bouton et rangée', async ({ page, login }) => {
  await login({ humanVerified: true })
  await page.goto('/pulls')
  await openPack(page)
  const prev = page.getByRole('button', { name: 'Carte précédente' })
  const next = page.getByRole('button', { name: 'Carte suivante' })
  await expect(prev).toBeDisabled()
  await expect(prev).toHaveClass(/\bw-12\b.*\bh-12\b.*disabled:opacity-20/)
  const row = page.getByRole('list', { name: 'Les 5 cartes du paquet' })
  const dots = row.getByRole('button', { name: /^Aller à la carte \d$/ })
  await expect(dots).toHaveCount(5)
  await expect(dots.first()).toHaveAttribute('aria-current', 'step')
  for (let k = 1; k < 5; k++) await expect(dots.nth(k)).toBeDisabled()
  await next.click()
  await expect(counter(page, 2)).toBeVisible()
  await expect(prev).toBeEnabled()
  await expect(dots.nth(1)).toHaveAttribute('aria-current', 'step')
  await expect(page.getByText('Encore 3 cartes', { exact: true })).toBeVisible()
  await dots.first().click()
  await expect(counter(page, 1)).toBeVisible()
  // Clavier : sur la dernière carte, le grand bouton (le même élément, focus gardé) perd son nom « Carte suivante » et devient « Continuer ».
  await next.focus()
  await next.evaluate((el) => void Object.assign(window, { __big: el }))
  for (let k = 0; k < 4; k++) await page.keyboard.press('Enter')
  await expect(counter(page, 5)).toBeVisible()
  await expect(next).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Continuer' })).toBeFocused()
  expect(await page.evaluate(() => document.activeElement === (window as unknown as { __big: Element }).__big)).toBe(true)
})

test('commandes de la maquette (E19) : « Suivante », « Encore N cartes » en texte, en-tête au-dessus de la carte, rangée sans glow-', async ({ page, login }) => {
  await login({ humanVerified: true })
  await page.goto('/pulls')
  await openPack(page)
  const ceremony = page.locator('section.ceremony')
  await expect(page.getByRole('button', { name: 'Carte suivante' })).toHaveText('Suivante')
  await expect(page.getByText('Encore 4 cartes', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Encore/ })).toHaveCount(0)
  await expect(ceremony.locator('p.cer-rarity')).toHaveText(new RegExp(`^${RARITY_LABEL}`))
  // Vues de la carte (Task 18), puis le seuil de sa rareté.
  await expect(ceremony.locator('p.cer-views')).toHaveText(/^\d[\d\s]* vues? en 30\sjours · une (C sous|PC dès|R dès|SR dès|UR dès|L dès) \d/)
  const cardTop = (await page.locator('div.animate-card-flip').boundingBox())!.y
  for (const above of [counter(page, 1), ceremony.locator('p.cer-rarity'), ceremony.locator('p.cer-views')]) {
    expect((await above.boundingBox())!.y).toBeLessThan(cardTop)
  }
  // Mini-cartes sans h3 : aucune classe glow- (un div[class*="glow-"] porte toujours un h3, R§6.4).
  await expect(page.getByRole('list', { name: 'Les 5 cartes du paquet' }).locator('[class*="glow-"]')).toHaveCount(0)
})

// À l'arrivée, toute la cérémonie tient dans main, comme M : l'en-tête de la page sort de la vue (h1 « Paquets » gardé, sr-only) et son
// aide se retire jusqu'au retour au repos ; le focus initial sur le grand bouton ne fait pas défiler main.
async function fitsOnArrival(page: Page) {
  await openPack(page)
  const next = page.getByRole('button', { name: 'Carte suivante' })
  await expect(next).toBeFocused()
  const help = page.getByRole('button', { name: 'Comment ça marche ?' })
  await expect(page.locator('main h1')).toHaveText('Paquets')
  await expect(help).toBeHidden()
  for (const l of [counter(page, 1), page.locator('section.ceremony p.cer-rarity'), page.locator('section.ceremony p.cer-views'), next, page.getByText('Encore 4 cartes', { exact: true })]) {
    await expect(l).toBeInViewport({ ratio: 1 })
  }
  await expect(page.getByRole('list', { name: 'Les 5 cartes du paquet' })).toBeInViewport({ ratio: 1 })
  expect(await page.locator('main').evaluate((el) => el.scrollTop)).toBe(0)
  for (let k = 0; k < 4; k++) await page.keyboard.press('ArrowRight')
  await page.getByRole('button', { name: 'Continuer' }).click()
  await page.getByRole('button', { name: 'Retour aux paquets' }).click()
  await expect(help).toBeVisible()
}

test.describe('bureau bas', () => {
  // Épinglé : la taille par défaut du projet peut changer, ce test porte sur 1280 × 720.
  test.use({ viewport: { width: 1280, height: 720 } })
  test('la cérémonie tient dans main à 1280 × 720, sans défiler, en-tête de la page hors de la vue', async ({ page, login }) => {
    await login({ humanVerified: true })
    await page.goto('/pulls')
    await fitsOnArrival(page)
  })
})

test.describe('commandes au téléphone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  test('la cérémonie tient dans main à 390 × 844, sans défiler, en-tête de la page hors de la vue', async ({ page, login }) => {
    await login({ humanVerified: true })
    await page.goto('/pulls')
    await fitsOnArrival(page)
  })
  test('rangée et « Carte précédente » à 44 px, sans défilement en largeur à 390 puis 360 px', async ({ page, login }) => {
    await login({ humanVerified: true })
    await page.goto('/pulls')
    await openPack(page)
    const targets = [page.getByRole('button', { name: 'Carte précédente' }), ...await page.getByRole('list', { name: 'Les 5 cartes du paquet' }).getByRole('button').all()]
    expect(targets).toHaveLength(6)
    for (const size of [{ width: 390, height: 844 }, { width: 360, height: 740 }]) {
      await page.setViewportSize(size)
      await expectTargets(...targets)
      await noSideScroll(page)
    }
  })
})

test('flèche frappée dès que la première carte est là : prise en compte', async ({ page, login }) => {
  await login({ humanVerified: true })
  await page.goto('/pulls')
  await hydrated(openButton(page))
  await page.evaluate(() => {
    const seen = new MutationObserver(() => {
      if (!document.querySelector('section.ceremony')) return
      seen.disconnect()
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    })
    seen.observe(document.body, { childList: true, subtree: true })
  })
  await openButton(page).click()
  await expect(counter(page, 2)).toBeVisible()
})

test('parcours au clavier : ouvrir, révéler, récapitulatif, retour sur « Ouvrir »', async ({ page, login }) => {
  const { uid } = await login({ humanVerified: true })
  sql(`update public.profiles set packs_remaining = 2 where id = :'uid'`, { uid })
  await page.goto('/pulls')
  await expect(stockFrame(page)).toContainText('2 / 10')
  await openButton(page).focus()
  await page.keyboard.press('Enter')
  await expect(counter(page, 1)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Carte suivante' })).toBeFocused()
  for (let k = 0; k < 4; k++) await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Continuer' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Ton paquet' })).toBeFocused()
  // Les cartes du récapitulatif ne sont pas des arrêts de tabulation.
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Ouvrir un autre paquet' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Voir dans la collection' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Retour aux paquets' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(openButton(page)).toBeFocused()
  await expect(stockFrame(page)).toContainText('1 / 10')
})

test('paquet d\'une carte : le focus va sur « Continuer », pas sur body', async ({ page, login }) => {
  await login({ humanVerified: true })
  await rewriteOpen(page, (body) => { body.cards = body.cards.slice(-1) })
  await page.goto('/pulls')
  await openButton(page).focus()
  await page.keyboard.press('Enter')
  await expect(counter(page, 1, 1)).toBeVisible()
  // Le grand bouton s'écrit « Continuer » dès la seule carte.
  await expect(page.getByRole('button', { name: 'Carte suivante' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Continuer' })).toBeFocused()
})

test('paquet vide (cards: []) : pas de révélation, retour au repos', async ({ page, login }) => {
  onePack((await login({ humanVerified: true })).uid)
  await rewriteOpen(page, (body) => { body.cards = [] })
  await page.goto('/pulls')
  await openButton(page).click()
  await expect(stockFrame(page)).toContainText('0 / 10')
  await expect(page.getByText(/^Carte \d/)).toHaveCount(0)
})

test('une relecture du stock partie avant l\'ouverture n\'écrase pas le stock qu\'elle a rendu', async ({ page, login }) => {
  onePack((await login({ humanVerified: true })).uid)
  await page.goto('/pulls')
  await expect(stockFrame(page)).toContainText('1 / 10')
  // La relecture suivante (retour sur la page gardée par Activity) lit le stock tout de suite (1), mais sa réponse est retenue.
  let release = () => {}
  const held = new Promise<void>((r) => { release = r })
  let fetched = () => {}
  const read = new Promise<void>((r) => { fetched = r })
  let delivered = () => {}
  const served = new Promise<void>((r) => { delivered = r })
  await routeOnce(page, '**/rest/v1/rpc/sync_profile_packs', async (route) => {
    const res = await route.fetch()
    fetched()
    await held
    await route.fulfill({ response: res })
    delivered()
  })
  const nav = page.locator('nav a[href="/collection"]').first()
  await hydrated(nav)
  // Marqueur du document : un rechargement complet l'efface. Sans lui, un retour par rechargement attendait 30 s (stock retenu, release() après openPack).
  await page.evaluate(() => void Object.assign(window, { __spa: true }))
  await nav.click()
  await expect(page).toHaveURL('/collection')
  await page.locator('nav a[href="/pulls"]').first().click()
  await expect(page).toHaveURL('/pulls')
  expect(await page.evaluate(() => '__spa' in window), 'rechargement complet : la page n\'est plus celle gardée par Activity').toBe(true)
  await read
  await openPack(page)
  release()
  for (let k = 0; k < 4; k++) await page.keyboard.press('ArrowRight')
  await page.getByRole('button', { name: 'Continuer' }).click()
  await page.getByRole('button', { name: 'Retour aux paquets' }).click()
  await served
  await expect(stockFrame(page)).toContainText('0 / 10')
  await expect(openButton(page)).toBeDisabled()
})

// Le retour sur la page gardée par Activity relit le stock ; cette relecture-là échoue (une fois).
async function failNextRead(page: Page) {
  await expect(stockFrame(page)).toContainText('1 / 10')
  await routeOnce(page, '**/rest/v1/rpc/sync_profile_packs', (route) => route.abort())
  await page.locator('nav a[href="/collection"]').first().click()
  await expect(page).toHaveURL('/collection')
  await page.locator('nav a[href="/pulls"]').first().click()
}
const readFailed = (page: Page) => page.getByRole('status').filter({ hasText: 'Ton stock de paquets n\'a pas pu être lu.' })

test('relecture du stock en échec : message et « Réessayer » à côté du stock ; réussite → focus sur « Ouvrir »', async ({ page, login }) => {
  onePack((await login()).uid)
  await page.goto('/pulls')
  await failNextRead(page)
  await expect(readFailed(page)).toBeVisible()
  // Le bouton vit hors de la région polie.
  await expect(readFailed(page).getByRole('button')).toHaveCount(0)
  await expect(stockFrame(page)).toContainText('1 / 10')
  await page.getByRole('button', { name: 'Réessayer' }).click()
  await expect(readFailed(page)).toHaveCount(0)
  await expect(openButton(page)).toBeFocused()
})

test('relecture en échec puis ouverture réussie : le stock frais efface le message', async ({ page, login }) => {
  onePack((await login({ humanVerified: true })).uid)
  await page.goto('/pulls')
  await failNextRead(page)
  await expect(readFailed(page)).toBeVisible()
  await openPack(page)
  for (let k = 0; k < 4; k++) await page.keyboard.press('ArrowRight')
  await page.getByRole('button', { name: 'Continuer' }).click()
  await page.getByRole('button', { name: 'Retour aux paquets' }).click()
  await expect(stockFrame(page)).toContainText('0 / 10')
  await expect(readFailed(page)).toHaveCount(0)
})

test('Pro du jour récupéré avant la toute première lecture du stock : le stock s\'affiche quand même', async ({ page, login }) => {
  onePack((await login({ pro: true, humanVerified: true })).uid)
  let release = () => {}
  const held = new Promise<void>((r) => { release = r })
  let delivered = () => {}
  const served = new Promise<void>((r) => { delivered = r })
  await routeOnce(page, '**/rest/v1/rpc/sync_profile_packs', async (route) => {
    const res = await route.fetch()
    await held
    await route.fulfill({ response: res })
    delivered()
  })
  await page.goto('/pulls')
  await page.getByRole('region', { name: 'Paquet PRO du jour' }).getByRole('button', { name: 'Récupérer' }).click()
  await expect(counter(page, 1, 15)).toBeVisible()
  release()
  await served
  for (let k = 0; k < 14; k++) await page.keyboard.press('ArrowRight')
  await page.getByRole('button', { name: 'Continuer' }).click()
  await page.getByRole('button', { name: 'Retour aux paquets' }).click()
  await expect(stockFrame(page)).toContainText('1 / 10')
})

test.describe('en cours, sans mouvement', () => {
  test.use({ reducedMotion: 'reduce' })
  test('« Ouverture… » visible et annoncé pendant la requête', async ({ page, login }) => {
    await login({ humanVerified: true })
    let release = () => {}
    const held = new Promise<void>((r) => { release = r })
    await page.route('**/api/packs/open', async (route) => { await held; await route.continue() })
    await page.goto('/pulls')
    await openButton(page).click()
    await expect(page.getByRole('button', { name: 'Ouverture…' })).toHaveAttribute('aria-disabled', 'true')
    await expect(page.getByRole('status').filter({ hasText: 'Ouverture du paquet…' })).toBeAttached()
    release()
    await expect(counter(page, 1)).toBeVisible()
  })
})

test('stock vide : Ouvrir désactivé, message et compte à rebours', async ({ page, login }) => {
  const { uid } = await login({ humanVerified: true })
  sql(`update public.profiles set packs_remaining = 0, packs_last_regen_at = now() where id = :'uid'`, { uid })
  await page.goto('/pulls')
  await expect(stockFrame(page)).toContainText('0 / 10')
  await expect(openButton(page)).toBeDisabled()
  await expect(page.getByText('Plus de paquets disponibles')).toBeVisible()
  await expect(stockFrame(page).locator('span.font-mono')).toHaveText(/^\d+:\d\d$/)
})

test.describe('animation réduite', () => {
  test.use({ reducedMotion: 'reduce' })
  test('simple fondu, aucune cinématique même pour une L', async ({ page, login }) => {
    await onlyLegendariesForPro(async () => {
      await login({ pro: true, humanVerified: true })
      await page.goto('/pulls')
      await openPack(page)
    })
    await expect(page.locator('div.glow-l').first()).toBeVisible()
    await expect(page.locator('[data-motion="reduced"]')).toBeVisible()
    await expect(page.locator('[data-cinematic]')).toHaveCount(0)
    await expect(page.locator('section.ceremony[data-rarete="l"]')).toBeVisible()
    // Voile L figé, rangée et grand bouton sans animation.
    const still = (l: ReturnType<Page['locator']>) => l.evaluate((el) => el.getAnimations({ subtree: true }).length)
    expect(await still(page.locator('.retourne .legendary-shimmer-sheen'))).toBe(0)
    expect(await still(page.getByRole('list', { name: 'Les 5 cartes du paquet' }))).toBe(0)
    expect(await still(page.getByRole('button', { name: 'Carte suivante' }))).toBe(0)
  })
})

test.describe('animation complète', () => {
  test.use({ reducedMotion: 'no-preference' })
  test('une L déclenche la cinématique', async ({ page, login }) => {
    await onlyLegendariesForPro(async () => {
      await login({ pro: true, humanVerified: true })
      await page.goto('/pulls')
      await openPack(page)
    })
    await expect(page.locator('div.glow-l').first()).toBeVisible()
    await expect(page.locator('[data-motion="full"]')).toBeVisible()
    await expect(page.locator('[data-cinematic]').first()).toBeAttached()
    await expect(page.locator('section.ceremony[data-rarete="l"]')).toBeVisible()
    // Rayons à travers la brume au bureau ; reflet de la L : son voile balayé par voile-l.
    await expect(page.locator('section.ceremony .rais')).toBeVisible()
    expect(await page.locator('.retourne .legendary-shimmer-sheen').evaluate((el) => el.getAnimations().map((a) => (a as CSSAnimation).animationName))).toContain('voile-l')
  })
})

test.describe('animation complète au téléphone', () => {
  test.use({ reducedMotion: 'no-preference', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  test('une L : aura allégée, sans rayons dans la brume (rendus, masqués)', async ({ page, login }) => {
    await onlyLegendariesForPro(async () => {
      await login({ pro: true, humanVerified: true })
      await page.goto('/pulls')
      await openPack(page)
    })
    await expect(page.locator('section.ceremony[data-rarete="l"]')).toBeVisible()
    const rais = page.locator('section.ceremony .rais')
    await expect(rais).toHaveCount(1)
    await expect(rais).toBeHidden()
  })
})

test('Pro du jour : Récupérer → révélation de 15 cartes', async ({ page, login }) => {
  await login({ pro: true, humanVerified: true })
  await page.goto('/pulls')
  const pro = page.getByRole('region', { name: 'Paquet PRO du jour' })
  await pro.getByRole('button', { name: 'Récupérer' }).click()
  await expect(counter(page, 1, 15)).toBeVisible()
  await expect(page.getByRole('button', { name: /^Aller à la carte \d+$/ })).toHaveCount(15)
})

test.describe('Pro du jour au téléphone', () => {
  test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true })
  test('rangée de 15 cartes qui défile seule : la carte montrée y reste visible, la page ne défile jamais en largeur', async ({ page, login }) => {
    await login({ pro: true, humanVerified: true })
    await page.goto('/pulls')
    await page.getByRole('region', { name: 'Paquet PRO du jour' }).getByRole('button', { name: 'Récupérer' }).click()
    await expect(counter(page, 1, 15)).toBeVisible()
    // « Récupérer », plus bas, a fait défiler main : la cérémonie s'ouvre pourtant en haut. Écran trop bas pour toute la cérémonie : le focus
    // initial (grand bouton sous le pli) ne fait pas défiler main, le compteur reste en vue.
    await expect(page.getByRole('button', { name: 'Carte suivante' })).toBeFocused()
    await expect(counter(page, 1, 15)).toBeInViewport({ ratio: 1 })
    expect(await page.locator('main').evaluate((el) => el.scrollTop)).toBe(0)
    const row = page.getByRole('list', { name: 'Les 15 cartes du paquet' })
    expect(await row.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
    await noSideScroll(page)
    for (let k = 0; k < 14; k++) await page.keyboard.press('ArrowRight')
    await expect(counter(page, 15, 15)).toBeVisible()
    const last = row.getByRole('button', { name: 'Aller à la carte 15' })
    await expect(last).toHaveAttribute('aria-current', 'step')
    const [r, b] = [(await row.boundingBox())!, (await last.boundingBox())!]
    // Cerclage compris (2 px à 3 px du bord, plus la bordure de la rangée) : le défilement ne rogne rien.
    const ring = 6
    expect(b.x - ring).toBeGreaterThanOrEqual(r.x)
    expect(b.x + b.width + ring).toBeLessThanOrEqual(r.x + r.width)
    // La rangée a défilé seule : main est resté en haut.
    await expect(counter(page, 15, 15)).toBeInViewport({ ratio: 1 })
    expect(await page.locator('main').evaluate((el) => el.scrollTop)).toBe(0)
    await noSideScroll(page)
  })
})

// Page d'erreur de la plateforme (délai de la fonction dépassé) : texte brut, aucun JSON.
const PLATFORM_504 = { status: 504, contentType: 'text/plain', body: 'An error occurred with your deployment\n\nFUNCTION_INVOCATION_TIMEOUT' }
const OPEN_UNSURE = 'L\'ouverture n\'a pas été confirmée : le paquet a peut-être été ouvert, ses cartes sont alors déjà dans ta collection. Ton stock se met à jour.'
// Zone de repos (tabindex=-1) : elle reprend le focus quand « Ouvrir » se désactive.
const idleZone = (page: Page) => page.locator('div[tabindex="-1"]').filter({ has: openButton(page) })

test('réponse perdue après l\'ouverture (504) : message français, stock relu, la relance garde la clé et rejoue le même paquet', async ({ page, login }) => {
  const { uid } = await login({ humanVerified: true })
  sql(`update public.profiles set packs_remaining = 3 where id = :'uid'`, { uid })
  const keys: string[] = []
  page.on('request', (r) => { if (r.url().endsWith('/api/packs/open')) keys.push(r.headers()['idempotency-key'] ?? '') })
  // L'ouverture atteint le serveur et s'y fait ; sa réponse est remplacée par la page d'erreur de la plateforme.
  await routeOnce(page, '**/api/packs/open', async (route) => {
    await route.fetch()
    await route.fulfill(PLATFORM_504)
  })
  await page.goto('/pulls')
  await expect(stockFrame(page)).toContainText('3 / 10')
  await openButton(page).click()
  // Le stock est relu : le paquet ouvert là-bas est décompté.
  await expect(stockFrame(page)).toContainText('2 / 10')
  await expect(page.getByText(OPEN_UNSURE)).toBeVisible()
  await expect(page.getByText('Erreur 504')).toHaveCount(0)
  await openButton(page).click()
  await expect(counter(page, 1)).toBeVisible()
  expect(keys).toHaveLength(2)
  expect(keys[1]).toBe(keys[0])
  // Un seul paquet consommé : la relance a rejoué la réponse stockée.
  expect(sql(`select packs_remaining from public.profiles where id = :'uid'`, { uid })).toBe('2')
})

for (const [label, reply] of FAILS) {
  test(`« Paquet PRO du jour » en échec (${label}) : dit dans son bloc, plus en chargement`, async ({ page, login }) => {
    await login()
    await page.route('**/api/packs/pro-daily', (r) => r.fulfill(reply))
    await page.goto('/pulls')
    const block = page.getByRole('region', { name: 'Paquet PRO du jour' })
    await expect(block).toContainText('Le paquet du jour n\'a pas pu être lu.')
    await expect(block).toHaveAttribute('aria-busy', 'false')
  })
}

test('stock vidé ailleurs : « Ouvrir » refusé (0 paquet) garde le focus dans la page et annonce le stock vide', async ({ page, login }) => {
  const { uid } = await login({ humanVerified: true })
  onePack(uid)
  await page.goto('/pulls')
  await expect(stockFrame(page)).toContainText('1 / 10')
  // La pastille vient d'une autre lecture (/api/shop) que le stock : arrivée avant de vider la base.
  const badge = page.locator('nav.hidden a[href="/pulls"] + span[aria-hidden="true"]')
  await expect(badge).toHaveText('1')
  // Un autre onglet vient d'ouvrir le dernier paquet : la base dit 0, la page montre encore 1.
  sql(`update public.profiles set packs_remaining = 0, packs_last_regen_at = now() where id = :'uid'`, { uid })
  await openButton(page).focus()
  await page.keyboard.press('Enter')
  await expect(stockFrame(page)).toContainText('0 / 10')
  await expect(badge).toHaveCount(0)
  await expect(openButton(page)).toBeDisabled()
  await expect(page.getByRole('status').filter({ hasText: 'Plus de paquets disponibles' })).toBeVisible()
  await expect(page.locator('body')).not.toBeFocused()
  await expect(page.locator('main :focus')).toHaveCount(1)
})

test('dernier paquet ouvert, réponse perdue (504) : stock relu à 0, le focus passe à la zone de repos, le message est annoncé', async ({ page, login }) => {
  onePack((await login({ humanVerified: true })).uid)
  // L'ouverture du dernier paquet se fait côté serveur ; sa réponse est remplacée par la page d'erreur de la plateforme.
  await routeOnce(page, '**/api/packs/open', async (route) => {
    await route.fetch()
    await route.fulfill(PLATFORM_504)
  })
  await page.goto('/pulls')
  await expect(stockFrame(page)).toContainText('1 / 10')
  await openButton(page).focus()
  await page.keyboard.press('Enter')
  // La relecture voit 0 : « Ouvrir » se désactive, le focus ne doit pas tomber sur body.
  await expect(stockFrame(page)).toContainText('0 / 10')
  await expect(openButton(page)).toBeDisabled()
  await expect(page.locator('body')).not.toBeFocused()
  await expect(idleZone(page)).toBeFocused()
  await expect(page.getByRole('main').getByRole('alert')).toHaveText(OPEN_UNSURE)
})

// --- M6b Task 10 : bannière à stock vide, liens vers l'abonnement, « Comment ça marche ? » lu de la config, paquets offerts ---

const SUBSCRIBE = 'Voir l\'abonnement'
const BANNER = 'Avec Pro, un paquet revient toutes les 3 minutes.'
const shopDialog = (page: Page) => page.getByRole('dialog', { name: 'Boutique' })
const empty = (uid: string) => sql(`update public.profiles set packs_remaining = 0, packs_last_regen_at = now() where id = :'uid'`, { uid })
const proBlock = (page: Page) => page.getByRole('region', { name: 'Paquet PRO du jour' })

// Révélation de n cartes jusqu'au retour aux paquets.
async function finishReveal(page: Page, n: number) {
  for (let k = 1; k < n; k++) await page.getByRole('button', { name: 'Carte suivante' }).click()
  await page.getByRole('button', { name: 'Continuer' }).click()
  await page.getByRole('button', { name: 'Retour aux paquets' }).click()
}

test('stock vide d\'un joueur gratuit : la bannière exacte, « Voir l\'abonnement » ouvre la boutique', async ({ page, login }) => {
  empty((await login({ humanVerified: true })).uid)
  await page.goto('/pulls')
  await expect(page.getByText('Plus de paquets disponibles')).toBeVisible()
  await expect(page.getByText(BANNER, { exact: true })).toBeVisible()
  await page.getByRole('button', { name: SUBSCRIBE }).first().click()
  await expect(shopDialog(page)).toBeVisible()
})

test('stock vide d\'un joueur Pro : aucune bannière, aucun lien vers l\'abonnement', async ({ page, login }) => {
  empty((await login({ pro: true, humanVerified: true })).uid)
  await page.goto('/pulls')
  await expect(page.getByText('Plus de paquets disponibles')).toBeVisible()
  await expect(proBlock(page).getByRole('button', { name: 'Récupérer' })).toBeVisible()
  await expect(page.getByText(/^Avec Pro/)).toHaveCount(0)
  await expect(page.getByRole('button', { name: SUBSCRIBE })).toHaveCount(0)
})

test('stock non vide d\'un joueur gratuit : pas de bannière ; le bloc Pro du jour garde son lien', async ({ page, login }) => {
  onePack((await login()).uid)
  await page.goto('/pulls')
  await expect(proBlock(page)).toContainText('Réservé aux membres Pro')
  await expect(page.getByText(/^Avec Pro/)).toHaveCount(0)
  await proBlock(page).getByRole('button', { name: SUBSCRIBE }).click()
  await expect(shopDialog(page)).toBeVisible()
})

test('« Comment ça marche ? » : périodes, tailles et réserve lues de la boutique (réponse réécrite), aucune valeur en dur', async ({ page, login }) => {
  await login()
  await rewriteShop(page, (b) => {
    b.rules.pack_period_s = { free: 1200, pro: 180 }
    b.rules.pack_size = 7
    b.rules.pro_daily_size = 9
    b.me.pack_cap = 12
  })
  await page.goto('/pulls')
  await page.getByRole('button', { name: 'Comment ça marche ?' }).click()
  const help = page.getByRole('dialog', { name: 'Comment ça marche ?' })
  await expect(help).toContainText('Tu gagnes un paquet toutes les 20 minutes (toutes les 3 minutes avec Pro)')
  await expect(help).toContainText('Un paquet contient 7 cartes')
  await expect(help).toContainText('Ta réserve monte jusqu\'à 12 paquets')
  await expect(help).toContainText('un paquet de 9 cartes chaque jour')
  await expect(help).toContainText('L ≥ 20 000')
})

test('« Comment ça marche ? » avec les valeurs de la config : 5 cartes, toutes les 10 minutes, réserve de 10, Pro du jour de 15', async ({ page, login }) => {
  await login()
  await page.goto('/pulls')
  await page.getByRole('button', { name: 'Comment ça marche ?' }).click()
  const help = page.getByRole('dialog', { name: 'Comment ça marche ?' })
  await expect(help).toContainText('Un paquet contient 5 cartes')
  await expect(help).toContainText('toutes les 10 minutes (toutes les 3 minutes avec Pro)')
  await expect(help).toContainText('Ta réserve monte jusqu\'à 10 paquets')
  await expect(help).toContainText('un paquet de 15 cartes chaque jour')
})

test('« Comment ça marche ? » : lecture de la boutique en échec → « Les règles n\'ont pas pu être lues. », les seuils de rareté restent', async ({ page, login }) => {
  await login()
  await page.route('**/api/shop*', (r) => r.fulfill({ status: 500 }))
  await page.goto('/pulls')
  await page.getByRole('button', { name: 'Comment ça marche ?' }).click()
  const help = page.getByRole('dialog', { name: 'Comment ça marche ?' })
  await expect(help.getByText('Les règles n\'ont pas pu être lues.', { exact: true })).toBeVisible()
  await expect(help).not.toContainText('Un paquet contient')
  await expect(help).toContainText('L ≥ 20 000')
})

test('« Comment ça marche ? » : lecture de la boutique en cours → « Chargement… »', async ({ page, login }) => {
  await login()
  let release!: () => void
  const held = new Promise<void>((r) => { release = r })
  await page.route('**/api/shop*', async (r) => { await held; await r.continue() })
  await page.goto('/pulls')
  await page.getByRole('button', { name: 'Comment ça marche ?' }).click()
  const help = page.getByRole('dialog', { name: 'Comment ça marche ?' })
  await expect(help.getByRole('status')).toBeAttached()
  release()
  await expect(help).toContainText('Un paquet contient 5 cartes')
})

// Paquet spécial posé par sql, retiré en finally (cascade sur ses réclamations). Il est actif pour tous les joueurs le temps du test.
async function withSpecial(run: (pack: { id: string; name: string }) => Promise<void>, size = 3) {
  const name = `Cadeau e2e ${randomUUID().slice(-8)}`
  const id = sql(`insert into wm.special_packs (name, description, size) values (:'name', 'Un cadeau de test.', :'size') returning id`, { name, size: String(size) })
  try {
    await run({ id, name })
  } finally {
    sql(`delete from wm.special_packs where id = :'id'`, { id })
  }
}
const offered = (page: Page) => page.getByRole('region', { name: 'Paquets offerts' })

test('paquet spécial : « Récupérer » → révélation de ses cartes, puis la section disparaît (un seul POST au double clic)', async ({ page, login }) => {
  await login({ humanVerified: true })
  await withSpecial(async ({ id, name }) => {
    const posts: string[] = []
    page.on('request', (r) => { if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/packs/special') posts.push(r.postData() ?? '') })
    await page.goto('/pulls')
    await expect(offered(page)).toContainText(`${name} : 3 cartes`)
    await expect(offered(page)).toContainText('Un cadeau de test.')
    await offered(page).getByRole('button', { name: `Récupérer ${name}` }).dblclick()
    await expect(counter(page, 1, 3)).toBeVisible()
    expect(posts).toEqual([JSON.stringify({ packId: id })])
    await finishReveal(page, 3)
    await expect(openButton(page)).toBeVisible()
    // Le paquet du test seulement : celui d'une autre copie du spec (actif pour tous les joueurs du banc partagé) garderait la section.
    await expect(page.getByRole('button', { name: `Récupérer ${name}` })).toHaveCount(0)
    await expect(page.getByText(name)).toHaveCount(0)
  })
})

// Réponse perdue d'un paquet offert : l'issue incertaine ; la relance garde sa clé et montre les cartes déjà données, une fois.
async function lostThenReplayed(page: Page, uid: string, path: string, claim: Locator, unsure: string, size: number) {
  const keys: string[] = []
  page.on('request', (r) => { if (r.method() === 'POST' && new URL(r.url()).pathname === path) keys.push(r.headers()['idempotency-key'] ?? '') })
  await routeOnce(page, `**${path}`, async (route) => {
    await route.fetch()
    await route.fulfill(PLATFORM_504)
  }, (route) => route.request().method() === 'POST')
  await claim.click()
  await expect(page.locator('main').getByRole('alert')).toHaveText(unsure)
  await claim.click()
  await expect(counter(page, 1, size)).toBeVisible()
  expect(keys).toEqual([keys[0], keys[0]])
  expect(sql(`select sum(count) from public.user_cards where user_id = :'uid'`, { uid })).toBe(String(size))
}

test('paquet spécial à la réponse perdue (504) : l\'issue incertaine ; la relance garde sa clé, le paquet donné une seule fois', async ({ page, login }) => {
  const { uid } = await login({ humanVerified: true })
  await withSpecial(async ({ name }) => {
    await page.goto('/pulls')
    await lostThenReplayed(page, uid, '/api/packs/special', offered(page).getByRole('button', { name: `Récupérer ${name}` }),
      'La récupération n\'a pas été confirmée : le paquet a peut-être été reçu, ses cartes sont alors déjà dans ta collection. Réessaie pour le voir, il ne sera pas donné deux fois.', 3)
  })
})

test('Pro du jour à la réponse perdue (504) : l\'issue incertaine ; la relance garde sa clé, le paquet donné une seule fois', async ({ page, login }) => {
  const { uid } = await login({ pro: true, humanVerified: true })
  await page.goto('/pulls')
  await lostThenReplayed(page, uid, '/api/packs/pro-daily', proBlock(page).getByRole('button', { name: 'Récupérer' }),
    'La récupération n\'a pas été confirmée : le paquet Pro a peut-être été reçu. Réessaie pour le voir, il ne sera pas donné deux fois.', 15)
})

test('paquet spécial d\'un joueur jamais vérifié : la vérification anti-bot passe, puis la révélation', async ({ page, login }) => {
  await login()
  await withSpecial(async ({ name }) => {
    await page.goto('/pulls')
    await offered(page).getByRole('button', { name: `Récupérer ${name}` }).click()
    await expect(counter(page, 1, 3)).toBeVisible()
  })
})

test('paquet spécial : 409 « déjà récupéré » → son message en alerte, la section reste utilisable', async ({ page, login }) => {
  await login({ humanVerified: true })
  await withSpecial(async ({ name }) => {
    await routeOnce(page, '**/api/packs/special', (r) => r.fulfill({ status: 409, json: { code: 'already_claimed', error: 'Paquet déjà récupéré' } }), (r) => r.request().method() === 'POST')
    await page.goto('/pulls')
    const button = offered(page).getByRole('button', { name: `Récupérer ${name}` })
    await button.click()
    await expect(page.getByRole('alert').filter({ hasText: 'Paquet déjà récupéré' })).toBeVisible()
    await expect(button).not.toHaveAttribute('aria-disabled', 'true')
  })
})

test('dotation de grâce : « Récupérer le paquet offert » → révélation, puis la section disparaît', async ({ page, login }) => {
  const { uid } = await login({ humanVerified: true })
  sql(`insert into wm.grace_grants (user_id, size, reason) values (:'uid', 3, 'e2e')`, { uid })
  try {
    // Aucun paquet spécial : celui d'une autre copie du spec (actif pour tous les joueurs) garderait la section.
    await page.route('**/api/packs/special', (r) => (r.request().method() === 'GET' ? r.fulfill({ json: { packs: [], available: false } }) : r.fallback()))
    await page.goto('/pulls')
    await expect(offered(page)).toContainText('Paquet offert par l\'équipe : 3 cartes')
    await offered(page).getByRole('button', { name: 'Récupérer le paquet offert' }).click()
    await expect(counter(page, 1, 3)).toBeVisible()
    await finishReveal(page, 3)
    await expect(openButton(page)).toBeVisible()
    await expect(offered(page)).toHaveCount(0)
  } finally {
    sql(`delete from wm.grace_grants where user_id = :'uid'`, { uid })
  }
})

test('rien à récupérer : aucune section « Paquets offerts »', async ({ page, login }) => {
  await login({ humanVerified: true })
  // Réponses vides posées : un paquet spécial d'un autre test (actif pour tous les joueurs) ne doit pas compter.
  await page.route('**/api/packs/special', (r) => (r.request().method() === 'GET' ? r.fulfill({ json: { packs: [], available: false } }) : r.fallback()))
  await page.route('**/api/packs/grace', (r) => (r.request().method() === 'GET' ? r.fulfill({ json: { available: 0, size: null } }) : r.fallback()))
  await page.goto('/pulls')
  await expect(proBlock(page)).toBeVisible()
  await expect(page.getByText('Paquets offerts')).toHaveCount(0)
})

test('paquet de 1 carte : « {name} : 1 carte » au singulier', async ({ page, login }) => {
  await login({ humanVerified: true })
  await withSpecial(async ({ name }) => {
    await page.goto('/pulls')
    await expect(offered(page)).toContainText(`${name} : 1 carte`)
    await expect(offered(page)).not.toContainText(`${name} : 1 cartes`)
  }, 1)
})

test('paquet spécial retiré côté serveur avant le clic : 404 « Paquet introuvable » en alerte, la section part et le focus ne tombe pas sur body', async ({ page, login }) => {
  await login({ humanVerified: true })
  await withSpecial(async ({ id, name }) => {
    await page.goto('/pulls')
    const button = offered(page).getByRole('button', { name: `Récupérer ${name}` })
    await expect(button).toBeVisible()
    sql(`delete from wm.special_packs where id = :'id'`, { id })
    // Machine lente : la liste relue n'est rendue qu'après l'image suivante, le focus doit l'attendre.
    await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: 8 })
    await button.click()
    await expect(page.getByRole('alert').filter({ hasText: 'Paquet introuvable' })).toBeVisible()
    await expect(button).toHaveCount(0)
    await expect(page.locator('body')).not.toBeFocused()
    await expect(openButton(page)).toBeFocused()
  })
})

test('stock vide d\'un VIP (pas Pro) : aucune bannière', async ({ page, login }) => {
  const { uid } = await login({ humanVerified: true })
  empty(uid)
  sql(`update public.profiles set is_vip = true where id = :'uid'`, { uid })
  await page.goto('/pulls')
  await expect(page.getByText('Plus de paquets disponibles')).toBeVisible()
  await expect(page.getByText(/^Avec Pro/)).toHaveCount(0)
})

test('« Comment ça marche ? » : une règle déjà lue reste affichée si une relecture échoue ensuite', async ({ page, login }) => {
  await login()
  await page.goto('/pulls')
  await expect(balance(page)).toHaveText(/wikibidou/)
  await page.route('**/api/shop*', (r) => r.fulfill({ status: 500 }))
  await comeBack(page)
  await expect(balance(page)).toHaveText('—Solde indisponible')
  await page.getByRole('button', { name: 'Comment ça marche ?' }).click()
  const help = page.getByRole('dialog', { name: 'Comment ça marche ?' })
  await expect(help).toContainText('Un paquet contient 5 cartes')
  await expect(help.getByText('Les règles n\'ont pas pu être lues.')).toHaveCount(0)
})

for (const path of ['special', 'grace']) {
  for (const [label, reply] of FAILS) {
    test(`lecture de /api/packs/${path} en échec (${label}) : alerte et « Réessayer », puis tout rentre dans l'ordre`, async ({ page, login }) => {
      const { uid } = await login({ humanVerified: true })
      sql(`insert into wm.grace_grants (user_id, size, reason) values (:'uid', 3, 'e2e')`, { uid })
      try {
        await routeOnce(page, `**/api/packs/${path}`, (r) => r.fulfill(reply), (r) => r.request().method() === 'GET')
        await page.goto('/pulls')
        const alert = page.getByRole('alert').filter({ hasText: 'Tes paquets offerts n\'ont pas pu être lus.' })
        await expect(alert).toBeVisible()
        // Ce qui a pu être lu reste réclamable.
        if (path === 'special') await expect(offered(page)).toContainText('Paquet offert par l\'équipe : 3 cartes')
        await page.getByRole('button', { name: 'Réessayer' }).click()
        await expect(alert).toHaveCount(0)
        // Le bouton disparu ne laisse pas le focus sur body.
        await expect(openButton(page)).toBeFocused()
        await expect(offered(page)).toContainText('Paquet offert par l\'équipe : 3 cartes')
      } finally {
        sql(`delete from wm.grace_grants where user_id = :'uid'`, { uid })
      }
    })
  }
}

// --- M6c Task 9 : scène de repos (chip, aide, stock sous « Ouvrir »), récapitulatif « Ton paquet » (E19), bandeau à stock vide (E18) ---

const recapOf = (page: Page) => page.getByRole('region', { name: 'Récapitulatif' })
const another = (page: Page) => page.getByRole('button', { name: 'Ouvrir un autre paquet' })
const RULES_FAILED = 'Les règles n\'ont pas pu être lues.'

// Révélation de n cartes jusqu'au récapitulatif.
async function toRecap(page: Page, n = 5) {
  for (let k = 1; k < n; k++) await page.keyboard.press('ArrowRight')
  await page.getByRole('button', { name: 'Continuer' }).click()
  await expect(page.getByRole('heading', { name: 'Ton paquet' })).toBeFocused()
}

test('scène : chip du paquet et aide en haut, stock et barre sous « Ouvrir »', async ({ page, login }) => {
  onePack((await login()).uid)
  await page.goto('/pulls')
  const stage = page.locator('section.pack-stage')
  await expect(stage.getByText('Paquet standard · 5 cartes', { exact: true })).toBeVisible()
  await expect(stage.getByRole('button', { name: 'Comment ça marche ?' })).toBeVisible()
  // Le stock vit dans la scène, sous « Ouvrir » ; ni lui ni l'aide dans la colonne.
  const open = (await stage.getByRole('button', { name: 'Ouvrir', exact: true }).boundingBox())!
  const frame = stage.locator('div.card-frame').filter({ hasText: 'paquets disponibles' })
  await expect(frame).toHaveCount(1)
  await expect(frame).toContainText('1 / 10 paquets disponibles')
  expect((await frame.boundingBox())!.y).toBeGreaterThanOrEqual(open.y + open.height)
  await expect(stage.locator('[data-stock-bar] > *')).toHaveCount(10)
  await expect(page.getByRole('region', { name: 'Paquet PRO du jour' }).locator('[data-stock-bar]')).toHaveCount(0)
})

test('récapitulatif : sur-titre, « Ton paquet », cartes avec légendes, bilan, actions ; h1 « Paquets » gardé', async ({ page, login }) => {
  const { uid } = await login({ humanVerified: true })
  sql(`update public.profiles set packs_remaining = 2 where id = :'uid'`, { uid })
  // Nouvelles et doublons posés (les deux premières sont nouvelles) ; les raretés restent celles du tirage, comptées ici.
  const drawn: { rarity: string; is_new: boolean }[] = []
  await rewriteOpen(page, (body) => {
    for (const [k, c] of (body.cards as { rarity: string; is_new: boolean }[]).entries()) {
      c.is_new = k < 2
      drawn.push(c)
    }
  })
  await page.goto('/pulls')
  await openPack(page)
  await toRecap(page)
  const recap = recapOf(page)
  await expect(page.locator('main h1')).toHaveText('Paquets')
  await expect(recap.locator('p.cer-count')).toHaveText('Paquet standard · 5 cartes vues')
  // Une seule carte (un seul glow) par copie, aucune n'est un arrêt de tabulation.
  await expect(recap.locator('div[class*="glow-"]')).toHaveCount(5)
  const cards = recap.getByRole('list', { name: 'Les 5 cartes du paquet, dans l\'ordre de l\'ouverture' })
  await expect(cards.locator('button, a, [tabindex]')).toHaveCount(0)
  await expect(cards.locator('.ribbon')).toHaveText(['Nouvelle', 'Nouvelle'])
  await expect(cards.locator('small')).toHaveText(['Carte 1', 'Carte 2', 'Carte 3 · doublon', 'Carte 4 · doublon', 'Carte 5 · doublon'])
  // Bilan : une pastille par rareté tirée (code visible, nom pour les lecteurs d'écran), puis nouvelles et doublons.
  const labels: Record<string, string> = { L: 'légendaire', UR: 'ultra rare', SR: 'super rare', R: 'rare', PC: 'peu commune', C: 'commune' }
  const chips = Object.keys(labels).map((code) => [code, drawn.filter((c) => c.rarity === code).length] as const).filter(([, n]) => n > 0)
  await expect(recap.getByRole('list', { name: 'Cartes par rareté' }).getByRole('listitem'))
    .toHaveText(chips.map(([code, n]) => `${code}${n} ${labels[code]}${n > 1 ? 's' : ''}`))
  await expect(recap.locator('.recap-bilan')).toContainText('2 nouvelles')
  await expect(recap.locator('.recap-bilan')).toContainText('3 doublons')
  // Ligne de stock sous « Ouvrir un autre paquet » : le paquet ouvert est décompté.
  await expect(recap).toContainText('1 / 10 paquets disponibles · prochain dans')
  await expect(recap.getByRole('link', { name: 'Voir dans la collection' })).toHaveAttribute('href', '/collection')
})

test('« Ouvrir un autre paquet » ouvre un deuxième paquet ; à stock vide, il reste focalisable et sans effet', async ({ page, login }) => {
  const { uid } = await login({ humanVerified: true })
  sql(`update public.profiles set packs_remaining = 2 where id = :'uid'`, { uid })
  const opens: string[] = []
  page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/api/packs/open')) opens.push(r.url()) })
  await page.goto('/pulls')
  await openPack(page)
  await toRecap(page)
  await expect(another(page)).not.toHaveAttribute('aria-disabled', 'true')
  // Une seconde au moins entre deux ouvertures (open_min_interval_s) : le clavier va plus vite, la dernière ouverture est reculée.
  sql(`update wm.user_state set last_open_at = now() - interval '2 seconds' where user_id = :'uid'`, { uid })
  await another(page).click()
  await expect(counter(page, 1)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Carte suivante' })).toBeFocused()
  await toRecap(page)
  expect(opens).toHaveLength(2)
  await expect(recapOf(page)).toContainText('0 / 10 paquets disponibles')
  await expect(another(page)).toHaveAttribute('aria-disabled', 'true')
  // Focalisable (aria-disabled), sa garde ne relance rien.
  await another(page).focus()
  await page.keyboard.press('Enter')
  await expect(another(page)).toBeFocused()
  await expect(recapOf(page)).toBeVisible()
  expect(opens).toHaveLength(2)
  await recapOf(page).getByRole('button', { name: 'Retour aux paquets' }).click()
  await expect(openButton(page)).toBeDisabled()
})

test('« Ouvrir un autre paquet » sous vérification requise : la vérification s\'affiche dans la vue de repos, puis la révélation', async ({ page, login }) => {
  const { uid } = await login({ humanVerified: true })
  sql(`update public.profiles set packs_remaining = 2 where id = :'uid'`, { uid })
  await page.goto('/pulls')
  await openPack(page)
  await toRecap(page)
  // Vérification échue entre deux paquets (wm.pack_guard), dernière ouverture reculée (open_min_interval_s) ; le contrôle est retenu pour voir le panneau.
  sql(`update wm.user_state set human_verified_until = now(), last_open_at = now() - interval '2 seconds' where user_id = :'uid'`, { uid })
  let release = () => {}
  const held = new Promise<void>((r) => { release = r })
  await routeOnce(page, '**/api/human-check', async (route) => { await held; await route.continue() })
  await another(page).click()
  const check = page.getByRole('region', { name: 'Vérification humaine' })
  await expect(check).toBeVisible()
  // Annoncée (comme l'alerte d'avant la Task 9) : le focus reste sur « Ouverture… », le panneau peut être sous le pli.
  await expect(check.getByRole('alert')).toHaveText('Vérification anti-bot requise pour continuer à ouvrir des paquets.')
  await expect(recapOf(page)).toHaveCount(0)
  // Vue de repos, l'envoi en cours : « Ouvrir » devenu « Ouverture… » garde le focus.
  await expect(page.getByRole('button', { name: 'Ouverture…' })).toBeFocused()
  release()
  await expect(counter(page, 1)).toBeVisible()
})

test('« Voir dans la collection » mène à /collection', async ({ page, login }) => {
  await login({ humanVerified: true })
  await page.goto('/pulls')
  await openPack(page)
  await toRecap(page)
  await recapOf(page).getByRole('link', { name: 'Voir dans la collection' }).click()
  await expect(page).toHaveURL('/collection')
})

test('limite quotidienne (429) : un toast dit le message de l\'API, aucune alerte dans la page', async ({ page, login }) => {
  await login({ humanVerified: true })
  await routeOnce(page, '**/api/packs/open', (r) => r.fulfill({ status: 429, json: { error: 'Limite quotidienne de paquets atteinte' } }))
  await page.goto('/pulls')
  await openButton(page).click()
  await expect(page.locator('#wm-toasts')).toContainText('Limite quotidienne de paquets atteinte')
  await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0)
  await expect(openButton(page)).toBeEnabled()
})

test('stock vide (E18) : bandeau « Plus de paquets disponibles », aucun « Recharger »', async ({ page, login }) => {
  empty((await login({ humanVerified: true })).uid)
  await page.goto('/pulls')
  await expect(page.getByRole('status').filter({ hasText: 'Plus de paquets disponibles' })).toBeVisible()
  await expect(page.getByText('Attends le prochain paquet gratuit.', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /Recharger/ })).toHaveCount(0)
  await expect(page.getByText(/Recharger/)).toHaveCount(0)
})

for (const [label, reply] of FAILS) {
  test(`« Comment ça marche ? » : carte d'un palier en échec (${label}) → « ${RULES_FAILED} », les seuils restent`, async ({ page, login }) => {
    await login()
    await page.goto('/pulls')
    await expect(stockFrame(page)).toBeVisible()
    // Un seul palier (L) en échec, le cas le plus probable : l'échelle entière passe au message, aucune carte.
    await routeOnce(page, '**/api/cards*', (r) => r.fulfill(reply), (r) => new URL(r.request().url()).searchParams.get('rarity') === 'L')
    await page.getByRole('button', { name: 'Comment ça marche ?' }).click()
    const help = page.getByRole('dialog', { name: 'Comment ça marche ?' })
    await expect(help.locator('ol[data-ready]')).toBeAttached()
    await expect(help.getByText(RULES_FAILED, { exact: true })).toBeVisible()
    await expect(help.locator('[role="img"]')).toHaveCount(0)
    await expect(help).toContainText('L ≥ 20 000')
    await expect(help).toContainText('Un paquet contient 5 cartes')
    await help.getByRole('button', { name: 'Compris' }).click()
    await expect(help).toBeHidden()
  })
}

test.describe('récapitulatif au téléphone', () => {
  test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true })
  test('Pro du jour de 15 cartes : deux cartes par rangée, cibles de 44 px, aucun défilement en largeur', async ({ page, login }) => {
    await login({ pro: true, humanVerified: true })
    await page.goto('/pulls')
    await proBlock(page).getByRole('button', { name: 'Récupérer' }).click()
    await expect(counter(page, 1, 15)).toBeVisible()
    await toRecap(page, 15)
    const recap = recapOf(page)
    await expect(recap.locator('p.cer-count')).toHaveText('Paquet PRO du jour · 15 cartes vues')
    await expect(recap.locator('div[class*="glow-"]')).toHaveCount(15)
    const items = recap.getByRole('list', { name: /^Les 15 cartes du paquet/ }).getByRole('listitem')
    const [a, b, c] = await Promise.all([0, 1, 2].map(async (k) => (await items.nth(k).boundingBox())!))
    expect(Math.abs(a.y - b.y)).toBeLessThan(1)
    expect(c.y).toBeGreaterThan(a.y + a.height)
    for (const t of [another(page), recap.getByRole('link', { name: 'Voir dans la collection' }), recap.getByRole('button', { name: 'Retour aux paquets' })]) {
      expect((await t.boundingBox())!.height).toBeGreaterThanOrEqual(MIN_TARGET)
    }
    await noSideScroll(page)
  })
})

test('« Comment ça marche ? » : palier sans carte au catalogue (liste vide) → emplacement neutre, les autres cartes restent, aucun échec', async ({ page, login }) => {
  await login()
  await page.goto('/pulls')
  await expect(stockFrame(page)).toBeVisible()
  await routeOnce(page, '**/api/cards*', (r) => r.fulfill({ json: { cards: [] } }), (r) => new URL(r.request().url()).searchParams.get('rarity') === 'L')
  await page.getByRole('button', { name: 'Comment ça marche ?' }).click()
  const help = page.getByRole('dialog', { name: 'Comment ça marche ?' })
  await expect(help.locator('ol[data-ready]').getByRole('img', { name: new RegExp(`, ${RARITY_LABEL}$`) })).toHaveCount(5)
  await expect(help.getByText(RULES_FAILED, { exact: true })).toHaveCount(0)
  await expect(help).toContainText('L ≥ 20 000')
})

test('stock en cours de lecture, puis illisible : la scène garde sa chip et « Comment ça marche ? », qui s\'ouvre', async ({ page, login }) => {
  await login()
  let fail = () => {}
  const held = new Promise<void>((r) => { fail = r })
  await routeOnce(page, '**/rest/v1/rpc/sync_profile_packs', async (route) => { await held; await route.abort() })
  await page.goto('/pulls')
  const stage = page.locator('section.pack-stage')
  const help = stage.getByRole('button', { name: 'Comment ça marche ?' })
  await expect(stage.getByRole('status').filter({ hasText: 'Chargement du stock de paquets' })).toBeAttached()
  await expect(help).toBeVisible()
  await expect(stage.getByText('Paquet standard · 5 cartes', { exact: true })).toBeVisible()
  fail()
  await expect(readFailed(page)).toBeVisible()
  await expect(stockFrame(page)).toHaveCount(0)
  await help.click()
  const dialog = page.getByRole('dialog', { name: 'Comment ça marche ?' })
  await expect(dialog).toContainText('Un paquet contient 5 cartes')
  await dialog.getByRole('button', { name: 'Compris' }).click()
  await expect(dialog).toBeHidden()
  await expect(help).toBeFocused()
})

test.describe('récapitulatif au bureau large', () => {
  test.use({ viewport: { width: 1440, height: 900 } })
  test('cartes en vedette (196 × 286) quand la rangée a la place des cinq, ruban « Nouvelle » au-dessus de la carte', async ({ page, login }) => {
    await login({ humanVerified: true })
    await rewriteOpen(page, (body) => { for (const c of body.cards as { is_new: boolean }[]) c.is_new = true })
    await page.goto('/pulls')
    await openPack(page)
    await toRecap(page)
    const cards = recapOf(page).locator('div[class*="glow-"]')
    await expect(cards).toHaveCount(5)
    // Taille de mise en page (offsetWidth/Height) : ni le survol (scale-105) ni le fondu ne la changent.
    expect(await cards.evaluateAll((els) => els.map((e) => [(e as HTMLElement).offsetWidth, (e as HTMLElement).offsetHeight]))).toEqual(Array(5).fill([196, 286]))
    // Chaque ruban est le premier élément sous son centre : au-dessus des calques de la carte (jusqu'à z-40).
    const ribbons = recapOf(page).locator('.ribbon')
    await expect(ribbons).toHaveCount(5)
    expect(await ribbons.evaluateAll((els) => els.every((el) => {
      const b = el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))
    }))).toBe(true)
  })
})

// Aucun fichier audio : les sons sortent de sources WebAudio (lib/sounds.ts), comptées dans la page, [souffles, notes] : paquet déchiré [2, 0],
// carte retournée [1, 1], légendaire [0, 5]. Les raretés sont posées (C, C, L) et chaque son est attendu avant le geste suivant : une carte
// quittée avant l'impact ne joue pas (PackOpening, clearTimeout).
for (const on of [true, false]) {
  test(`sons ${on ? 'actifs : le paquet, chaque carte retournée et la légendaire jouent' : 'coupés (« Sons » décochée) : rien ne joue'}`, async ({ page, login }) => {
    const { uid } = await login({ humanVerified: true })
    if (!on) sql(`update wm.user_prefs set sounds = false where user_id = :'uid'`, { uid })
    await page.addInitScript(() => {
      const counts = Object.assign(window, { __sounds: [0, 0] }).__sounds
      const proto = AudioContext.prototype
      const { createBufferSource, createOscillator } = proto
      proto.createBufferSource = function (this: AudioContext) { counts[0]++; return createBufferSource.call(this) }
      proto.createOscillator = function (this: AudioContext) { counts[1]++; return createOscillator.call(this) }
    })
    const played = () => page.evaluate(() => (window as unknown as { __sounds: number[] }).__sounds)
    await rewriteOpen(page, (body) => {
      const cards = body.cards as { rarity: string }[]
      for (const [i, r] of ['C', 'C', 'L'].entries()) cards[i].rarity = r
    })
    const prefs = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/settings/preferences')
    await page.goto('/pulls')
    await (await prefs).finished()
    const next = page.getByRole('button', { name: 'Carte suivante' })
    await openPack(page)
    if (on) await expect.poll(played).toEqual([3, 1])
    await next.click()
    await expect(counter(page, 2)).toBeVisible()
    if (on) await expect.poll(played).toEqual([4, 2])
    await next.click()
    await expect(counter(page, 3)).toBeVisible()
    if (on) return expect.poll(played).toEqual([4, 7])
    // Rien à attendre : on laisse passer l'impact de la légendaire, le plus tardif.
    await page.waitForTimeout(TIMING.l * 1000 + 500)
    expect(await played()).toEqual([0, 0])
  })
}

// --- M6c Task 18 (O3) : vues de la carte au-dessus d'elle, « ×N » du récapitulatif, « Ton dernier paquet » ---

const SEUIL = '(C sous|PC dès|R dès|SR dès|UR dès|L dès) \\d'
const lastPack = (page: Page) => page.getByRole('region', { name: 'Ton dernier paquet' })
const LAST_FAILED = 'Ton dernier paquet n\'a pas pu être lu.'
const isLast = (u: URL) => u.pathname === '/api/packs/last'

test('vues de la carte en tête de la ligne des seuils (nombre en gras, accord), seuil seul sans la donnée', async ({ page, login }) => {
  await login({ humanVerified: true })
  let real = 0
  await rewriteOpen(page, (body) => {
    const cards = body.cards as { pageviews?: number }[]
    real = cards[3].pageviews!
    cards[0].pageviews = 25610
    cards[1].pageviews = 1
    delete cards[2].pageviews
  })
  await page.goto('/pulls')
  await openPack(page)
  const views = page.locator('section.ceremony p.cer-views')
  await expect(views).toHaveText(new RegExp(`^25\\s610 vues en 30\\sjours · une ${SEUIL}`))
  await expect(views.locator('b')).toHaveText('25 610')
  await page.keyboard.press('ArrowRight')
  await expect(views).toHaveText(new RegExp(`^1 vue en 30\\sjours · une ${SEUIL}`))
  await page.keyboard.press('ArrowRight')
  await expect(views).toHaveText(new RegExp(`^une ${SEUIL}`))
  await expect(views.locator('b')).toHaveCount(0)
  // Une vraie valeur, par formatInt (milliers en espace fine).
  await page.keyboard.press('ArrowRight')
  await expect(views.locator('b')).toHaveText(formatInt(real))
})

test('récapitulatif : « xN » sur la carte dont plusieurs exemplaires sont possédés après le paquet, rien sur les autres', async ({ page, login }) => {
  await login({ humanVerified: true })
  await rewriteOpen(page, (body) => {
    for (const [k, c] of (body.cards as { owned_copies?: number }[]).entries()) c.owned_copies = k === 3 ? 3 : 1
  })
  await page.goto('/pulls')
  await openPack(page)
  await toRecap(page)
  const items = recapOf(page).getByRole('list', { name: 'Les 5 cartes du paquet, dans l\'ordre de l\'ouverture' }).getByRole('listitem')
  await expect(items.nth(3)).toContainText('x3')
  await expect(recapOf(page).getByText(/^x\d+$/)).toHaveCount(1)
})

test('« Ton dernier paquet » : absent avant tout paquet ; après une ouverture, ses cartes dans l\'ordre, « Nouvelle », bilan et lien ; gardé au rechargement', async ({ page, login }) => {
  await login({ humanVerified: true })
  const first = page.waitForResponse((r) => isLast(new URL(r.url())))
  await page.goto('/pulls')
  expect((await first).status()).toBe(200)
  // Réponse traitée et rendue avant de vérifier l'absence : un panneau vide rendu à tort serait vu.
  await settle(page)
  await expect(lastPack(page)).toHaveCount(0)
  const opened = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/packs/open')
  await openPack(page)
  const { cards } = await (await opened).json() as { cards: { wikipedia_title: string; rarity: string; is_new: boolean; is_shiny: boolean }[] }
  await toRecap(page)
  await page.getByRole('button', { name: 'Retour aux paquets' }).click()
  const labels: Record<string, string> = { L: 'Légendaire', UR: 'Ultra rare', SR: 'Super rare', R: 'Rare', PC: 'Peu commune', C: 'Commune' }
  const names: Record<string, string> = { L: 'légendaire', UR: 'ultra rare', SR: 'super rare', R: 'rare', PC: 'peu commune', C: 'commune' }
  const tally = Object.keys(labels).map((code) => [code, cards.filter((c) => c.rarity === code).length] as const).filter(([, n]) => n > 0)
  for (const reload of [false, true]) {
    if (reload) await page.reload()
    const panel = lastPack(page)
    await expect(panel).toHaveAttribute('data-ready', '')
    await expect(panel.locator('.panel-h small')).toHaveText(/^(à l'instant|il y a \d+\smin)$/)
    // Une vignette (role=img, nommée « titre, rareté ») par carte ; l'emblème d'une carte sans image est un img dans la vignette.
    const items = panel.getByRole('listitem')
    await expect(items).toHaveCount(5)
    for (const [k, c] of cards.entries()) await expect(items.nth(k).getByRole('img').first()).toHaveAccessibleName(`${c.wikipedia_title}, ${labels[c.rarity]}${c.is_shiny ? ', Brillante' : ''}`)
    await expect(panel.getByText('Nouvelle', { exact: true })).toHaveCount(cards.filter((c) => c.is_new).length)
    await expect(panel.getByText(tally.map(([code, n]) => `${n} ${code}`).join(' · '), { exact: true })).toBeVisible()
    await expect(panel.getByText(tally.map(([code, n]) => `${n} ${names[code]}${n > 1 ? 's' : ''}`).join(', '), { exact: true })).toBeAttached()
    await expect(panel.getByRole('link', { name: 'Voir dans la collection' })).toHaveAttribute('href', '/collection')
  }
})

for (const [label, reply] of FAILS) {
  test(`« Ton dernier paquet » en échec (${label}) : message et « Réessayer », puis le paquet ; le focus ne tombe pas sur body`, async ({ page, login }) => {
    const { uid } = await login({ humanVerified: true })
    sql(`select wm.draw_cards(:'uid', 5)`, { uid })
    await routeOnce(page, (u) => isLast(u), (r) => r.fulfill(reply))
    await page.goto('/pulls')
    const panel = lastPack(page)
    await expect(panel.getByRole('alert')).toHaveText(LAST_FAILED)
    await expect(panel).toHaveAttribute('data-ready', '')
    await panel.getByRole('button', { name: 'Réessayer' }).click()
    await expect(panel.getByRole('listitem')).toHaveCount(5)
    await expect(panel.getByRole('alert')).toHaveCount(0)
    // focusIdle attend une image : relu jusqu'à ce qu'il ait pu passer.
    await expect.poll(() => page.evaluate(() => document.activeElement !== document.body)).toBe(true)
  })
}

test('« Ton dernier paquet » : après un « Réessayer » réussi, le retour sur /pulls (page gardée par Activity, relue) ne déplace pas le focus', async ({ page, login }) => {
  const { uid } = await login({ humanVerified: true })
  sql(`select wm.draw_cards(:'uid', 5)`, { uid })
  await routeOnce(page, (u) => isLast(u), (r) => r.fulfill({ status: 500 }))
  await page.goto('/pulls')
  const panel = lastPack(page)
  await panel.getByRole('button', { name: 'Réessayer' }).click()
  await expect(panel.getByRole('listitem')).toHaveCount(5)
  await expect.poll(() => page.evaluate(() => document.activeElement !== document.body)).toBe(true)
  const away = page.locator('nav.hidden a[href="/collection"]')
  await hydrated(away)
  await away.click()
  await expect(page).toHaveURL('/collection')
  const back = page.locator('nav.hidden a[href="/pulls"]')
  const reread = page.waitForResponse((r) => isLast(new URL(r.url())))
  await back.click()
  await expect(page).toHaveURL('/pulls')
  expect((await reread).status()).toBe(200)
  await settle(page)
  // Le joueur n'a rien demandé : le focus reste sur le lien qu'il a suivi.
  await expect(back).toBeFocused()
})

test.describe('« Ton dernier paquet » au téléphone', () => {
  test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true })
  test('paquet de 15 cartes : trois rangées de cinq, aucun défilement en largeur, lien à 44 px', async ({ page, login }) => {
    const { uid } = await login({ humanVerified: true })
    sql(`select wm.draw_cards(:'uid', 15)`, { uid })
    await page.goto('/pulls')
    const panel = lastPack(page)
    await expect(panel.getByRole('listitem')).toHaveCount(15)
    const rows = await panel.getByRole('listitem').evaluateAll((els) => new Set(els.map((e) => Math.round(e.getBoundingClientRect().top))).size)
    expect(rows).toBe(3)
    await noSideScroll(page)
    expect((await panel.getByRole('link', { name: 'Voir dans la collection' }).boundingBox())!.height).toBeGreaterThanOrEqual(MIN_TARGET)
  })
})

