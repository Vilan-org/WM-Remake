import { every, formatHm, formatInt, frenchSpaces, plural } from '../lib/format.ts'
import { expect, hydrated, noSideScroll, shop, sql, test } from './fixtures'

// [href, libellé, icône lucide, h1] dans l'ordre du DOM de la barre latérale : familles de V1 (E1, E2), puis le pied (Profil, roue).
const NAV = [
  ['/pulls', 'Paquets', 'puzzle', 'Paquets'],
  ['/collection', 'Collection', 'book-open', 'Collection'],
  ['/battle', 'Bataille', 'swords', 'Bataille'],
  ['/trades', 'Échanges', 'handshake', 'Échanges'],
  ['/marketplace', 'Marché', 'gavel', 'Marché'],
  ['/global-collection', 'Toutes les cartes', 'globe', 'Collection Globale'],
  ['/achievements', 'Succès', 'trophy', 'Succès'],
  ['/leaderboard', 'Classement', 'medal', 'Classement'],
  ['/friends', 'Amis', 'users', 'Amis'],
  ['/dms', 'Messages', 'message-circle', 'Messages'],
  ['/guild', 'Guilde', 'castle', 'Guilde'],
  ['/profile', 'Profil', 'user', 'Profil'],
  ['/settings', 'Paramètres', 'settings', 'Paramètres'],
] as const
const GROUPS = [
  ['Jouer', ['Paquets', 'Collection', 'Bataille']],
  ['Échanger', ['Échanges', 'Marché', 'Toutes les cartes']],
  ['Progresser', ['Succès', 'Classement']],
  ['Communauté', ['Amis', 'Messages', 'Guilde']],
] as const

test('barre latérale : 13 entrées dans l\'ordre', async ({ page, login }) => {
  await login(); await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/pulls')
  const links = page.locator('nav.hidden a[href^="/"]').filter({ hasNotText: /^$/ })
  await expect(links).toHaveText(NAV.map(([, label]) => label))
  await expect(page.locator('nav.hidden a[aria-current="page"]')).toHaveText('Paquets')
  await expect(page.locator('button[aria-label="Notifications"]').first()).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr')

  expect(await links.evaluateAll((as) => as.map((a) => a.getAttribute('href')))).toEqual(NAV.map(([href]) => href))
  expect(await links.evaluateAll((as) => as.map((a) => a.querySelector('svg')?.classList[1]))).toEqual(NAV.map(([, , icon]) => `lucide-${icon}`))
  await expect(page.locator('nav.hidden a[aria-current="page"]')).toHaveClass(/bg-\[var\(--color-accent\)\]\/10 text-\[var\(--color-accent\)\]/)
  // Contrat DOM R§6.3 : c'est main qui défile, pas body.
  await expect(page.locator('body > div.flex.h-dvh nav.hidden.w-64.md\\:flex')).toBeVisible()
  await expect(page.locator('body > div.flex.h-dvh main.min-h-0.flex-1.overflow-y-auto')).toBeVisible()
  await expect(page.locator('button.relative.p-2.rounded-xl[aria-label="Notifications"]')).toBeVisible()
  await expect(page.locator('a[href="/pulls"] > h1')).toHaveText(/\S/)

  // Familles : un intertitre visible (un p, pas un titre) nomme chaque groupe.
  const side = page.locator('nav.hidden')
  for (const [name, labels] of GROUPS) {
    await expect(side.locator('p.nav-group').getByText(name, { exact: true })).toBeVisible()
    await expect(side.getByRole('group', { name, exact: true }).getByRole('link')).toHaveText([...labels])
  }
  await expect(side.getByRole('heading')).toHaveCount(0)
  // Roue du pied nommée ; lien actif : point accent aria-hidden en fin de lien, texte accessible inchangé.
  await expect(side.locator('.side-foot a[href="/settings"]')).toHaveAccessibleName('Paramètres')
  const active = side.locator('a[aria-current="page"]')
  await expect(active).toHaveAccessibleName('Paquets')
  await expect(active.locator('> span[aria-hidden="true"]:last-child')).toBeVisible()
  await expect(side.locator('a:not([aria-current]) > span[aria-hidden="true"]:last-child').first()).toBeHidden()
})

test('lien d\'évitement : premier Tab, « Aller au contenu », Entrée → focus dans main', async ({ page, login }) => {
  await login(); await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/pulls')
  const skip = page.getByRole('link', { name: 'Aller au contenu' })
  await hydrated(skip)
  await page.keyboard.press('Tab')
  await expect(skip).toBeFocused()
  await expect(skip).toBeInViewport()
  // main n'est focalisable que le temps du saut : sinon un clic dans main y mettrait le focus (Safari : à la place du bouton cliqué).
  await expect(page.locator('main')).not.toHaveAttribute('tabindex')
  await page.keyboard.press('Enter')
  expect(await page.evaluate(() => document.querySelector('main')!.contains(document.activeElement))).toBe(true)
  await expect(page.locator('body')).not.toBeFocused()
  await expect(page).toHaveURL('/pulls')
  // Tab suivant : premier élément de main, et main redevient non focalisable.
  await page.keyboard.press('Tab')
  expect(await page.evaluate(() => { const m = document.querySelector('main')!; return m !== document.activeElement && m.contains(document.activeElement) })).toBe(true)
  await expect(page.locator('main')).not.toHaveAttribute('tabindex')
})

test('mobile : 5 onglets + menu d\'avatar', async ({ page, login }) => {
  await login(); await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/pulls')
  const bar = page.locator('nav.order-last')
  await expect(bar).toHaveClass(/pb-\[calc\(6px\+env\(safe-area-inset-bottom,0px\)\)\]/)
  await expect(page.locator('nav.hidden')).toBeHidden()
  for (const label of ['Paquets', 'Collection', 'Bataille', 'Échanges', 'Marché']) await expect(bar.getByRole('link', { name: label })).toBeVisible()
  await expect(bar.getByRole('link')).toHaveCount(5)
  await expect(bar.getByRole('button')).toHaveCount(0)
  // Cibles tactiles d'au moins 44 px (D§8.6).
  const sides = await page.locator('header a, header button, nav.order-last a, nav.order-last button')
    .evaluateAll((els) => els.map((e) => Math.min(e.getBoundingClientRect().width, e.getBoundingClientRect().height)))
  expect(Math.min(...sides)).toBeGreaterThanOrEqual(44)

  const more = page.getByRole('button', { name: 'Menu' })
  await more.click()
  const sheet = page.getByRole('dialog', { name: 'Menu' })
  await expect(sheet).toBeVisible()
  await expect(sheet).toHaveAttribute('aria-modal', 'true')
  await expect(sheet.getByRole('link')).toHaveText(['Voir mon profil', 'Toutes les cartes', 'Succès', 'Classement', 'Amis', 'Messages', 'Guilde', 'Paramètres'])
  // Piège de focus : Tab ne sort jamais de la feuille.
  for (const key of ['Tab', 'Shift+Tab']) {
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press(key)
      expect(await sheet.evaluate((d) => d.contains(document.activeElement)), `${key} n° ${i + 1}`).toBe(true)
    }
  }
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
  await expect(more).toBeFocused()

  // Ouverte et fermée à la souris : le focus revient à « Menu » sans compter sur le navigateur.
  // dispatchEvent ne focalise pas le bouton, comme un clic sous Safari : le focus natif irait sur body.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await more.dispatchEvent('click')
  await sheet.getByRole('button', { name: 'Fermer le menu' }).click()
  await expect(sheet).toBeHidden()
  await expect(more).toBeFocused()
  await expect(page.locator('[aria-label="Fermer"]')).toHaveCount(0)

  // Un lien de la feuille navigue et la referme.
  await more.click()
  await sheet.getByRole('link', { name: 'Amis' }).click()
  await expect(page).toHaveURL('/friends')
  // Cache Components garde jusqu'à 3 pages quittées dans le DOM (display: none) : seul le h1 visible compte.
  await expect(page.locator('main h1').filter({ visible: true })).toHaveText('Amis')
  await expect(sheet).toBeHidden()
})

test('mobile : la boutique ouverte depuis le menu d\'avatar puis fermée rend le focus au bouton « Menu »', async ({ page, login }) => {
  await login({ balance: 120 }); await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/pulls')
  const more = page.getByRole('button', { name: 'Menu' })
  await hydrated(more)
  await more.click()
  const sheet = page.getByRole('dialog', { name: 'Menu' })
  await expect(sheet).toContainText('120 wikibidous')
  await sheet.getByRole('button', { name: 'Boutique' }).click()
  await expect(shop(page)).toBeVisible()
  await expect(sheet).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(shop(page)).toBeHidden()
  await expect(more).toBeFocused()
})

// Ancrage du défilement (Chromium) ou pas (Safari avant 2026, overflow-anchor: none) : alerte et bouton entiers à l'écran dans les deux cas.
for (const anchor of ['auto', 'none'] as const) {
  test(`mobile : « Se déconnecter » du menu en échec : message et bouton entiers à l'écran, feuille défilée en bas (overflow-anchor: ${anchor}), bouton de nouveau actif`, async ({ page, login }) => {
    // Hauteur d'un téléphone dans son navigateur, barres affichées (Safari sur iPhone 14) : la feuille défile.
    await login(); await page.setViewportSize({ width: 390, height: 664 })
    // Supabase Auth refuse la déconnexion (POST /auth/v1/logout en 500) : signOut() rejette, la page reste.
    await page.route('**/auth/v1/logout*', (r) => r.fulfill({ status: 500, json: { code: 500, msg: 'Erreur du serveur' } }))
    await page.goto('/pulls')
    const more = page.getByRole('button', { name: 'Menu' })
    await hydrated(more)
    await more.click()
    const sheet = page.getByRole('dialog', { name: 'Menu' })
    // Défilée tout en bas, comme un joueur qui va chercher « Se déconnecter », sa dernière rangée.
    const body = sheet.locator('div.overflow-y-auto')
    expect(await body.evaluate((el, a) => {
      el.style.overflowAnchor = a
      el.scrollTop = el.scrollHeight
      return el.scrollHeight > el.clientHeight
    }, anchor)).toBe(true)
    const leave = sheet.getByRole('button', { name: 'Se déconnecter' })
    await leave.click()
    await expect(sheet.getByRole('alert')).toHaveText('La déconnexion a échoué, réessaie.')
    await expect(sheet.getByRole('alert')).toBeInViewport({ ratio: 1 })
    await expect(leave).toBeInViewport({ ratio: 1 })
    await expect(leave).not.toHaveAttribute('aria-disabled')
    await expect(page).toHaveURL('/pulls')
  })
}

test('mobile : « Se déconnecter » en échec après la fermeture du menu : le message attend à la réouverture, à l\'écran', async ({ page, login }) => {
  await login(); await page.setViewportSize({ width: 390, height: 664 })
  let release!: () => void
  const gate = new Promise<void>((r) => { release = r })
  await page.route('**/auth/v1/logout*', async (r) => { await gate; await r.fulfill({ status: 500, json: { code: 500, msg: 'Erreur du serveur' } }) })
  await page.goto('/pulls')
  const more = page.getByRole('button', { name: 'Menu' })
  await hydrated(more)
  await more.click()
  const sheet = page.getByRole('dialog', { name: 'Menu' })
  await sheet.getByRole('button', { name: 'Se déconnecter' }).click()
  // Fermée pendant que la déconnexion est en vol, qui échoue ensuite.
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
  const failed = page.waitForResponse('**/auth/v1/logout*')
  release()
  await failed
  await more.click()
  await expect(sheet.getByRole('alert')).toHaveText('La déconnexion a échoué, réessaie.')
  await expect(sheet.getByRole('alert')).toBeInViewport({ ratio: 1 })
  await expect(sheet.getByRole('button', { name: 'Se déconnecter' })).not.toHaveAttribute('aria-disabled')
})

test('mobile : un échec de « Se déconnecter » déjà vu n\'est plus redit à la réouverture du menu', async ({ page, login }) => {
  await login(); await page.setViewportSize({ width: 390, height: 664 })
  await page.route('**/auth/v1/logout*', (r) => r.fulfill({ status: 500, json: { code: 500, msg: 'Erreur du serveur' } }))
  await page.goto('/pulls')
  const more = page.getByRole('button', { name: 'Menu' })
  await hydrated(more)
  await more.click()
  const sheet = page.getByRole('dialog', { name: 'Menu' })
  await sheet.getByRole('button', { name: 'Se déconnecter' }).click()
  await expect(sheet.getByRole('alert')).toHaveText('La déconnexion a échoué, réessaie.')
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
  await more.click()
  await expect(sheet.getByRole('button', { name: 'Se déconnecter' })).toBeVisible()
  await expect(sheet.getByRole('alert')).toHaveCount(0)
})

test.describe('chaque page a son h1', () => {
  for (const [href, , , title] of NAV) {
    test(href, async ({ page, login }) => {
      await login()
      await page.goto(href)
      await expect(page.locator('main h1')).toHaveText(title)
      await expect(page).toHaveTitle(new RegExp(`^${title} — `))
    })
  }
})

test('accueil et connexion, sans session', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('h1')).toHaveText(/\S/)
  await expect(page.getByRole('link', { name: 'Se connecter' })).toHaveAttribute('href', '/login')
  // L'accueil appelle aussi à « Créer un compte » dans son héros et son appel final : celui de l'en-tête (Task 17).
  await expect(page.getByRole('banner').getByRole('link', { name: 'Créer un compte' })).toHaveAttribute('href', '/signup')
  await expect(page.getByRole('contentinfo').getByRole('link', { name: 'Crédits', exact: true })).toHaveAttribute('href', '/credits')
  await page.getByRole('link', { name: 'Se connecter' }).click()
  await expect(page).toHaveURL('/login')
  await expect(page).toHaveTitle(/^Connexion — /)
  await expect(page.locator('h1').filter({ visible: true })).toHaveText('Connexion')
  await page.goto('/')
  await page.getByRole('banner').getByRole('link', { name: 'Créer un compte' }).click()
  await expect(page).toHaveURL('/signup')
  await expect(page).toHaveTitle(/^Inscription — /)
  await expect(page.locator('h1').filter({ visible: true })).toHaveText('Inscription')
})

// Accueil (Task 17) : tapis de cartes réelles et sa pause (WCAG 2.2.2), échelle des raretés (MIN_VIEWS), sections dont Bataille, démonstrations
// inertes, appel final « J'ai déjà un compte » ; au téléphone, l'appel reste dans une barre collée en bas, et rien ne déborde à 360 px.
test('accueil : tapis et pause, échelle des raretés, sections, appel final ; barre collante au téléphone', async ({ page }) => {
  await page.goto('/')
  await page.locator('main [data-ready]').waitFor()
  // De vraies cartes du catalogue (div[class*="glow-"] h3, R§6.8), pas les dos du chargement ni ceux d'une lecture en échec : dans le
  // tapis, sur chaque marche de l'échelle, et la L du héros avec ses vues.
  await expect(page.locator('main .wm-belt-card div[class*="glow-"] h3').first()).toBeAttached()
  await expect(page.getByText(/consultée [\d\u202f]+ fois le mois dernier/)).toBeVisible()
  const pause = page.getByRole('button', { name: 'Mettre en pause le défilement' })
  await expect(pause).toHaveAttribute('aria-pressed', 'false')
  await pause.click()
  await expect(pause).toHaveAttribute('aria-pressed', 'true')
  await expect(pause).toBeFocused()
  expect(await page.locator('main .belt-track').first().evaluate((el) => el.getAnimations().map((a) => a.playState))).toEqual(['paused'])
  const ladder = page.getByRole('list', { name: 'Les six raretés, de la plus commune à la plus rare' })
  await expect(ladder.getByRole('listitem')).toHaveCount(6)
  await expect(ladder.locator('div[class*="glow-"] h3')).toHaveCount(6)
  await expect(ladder).toContainText(`moins de ${formatInt(50)} vues`)
  await expect(ladder).toContainText(`dès ${formatInt(20000)} vues`)
  for (const name of ['Sa fréquentation fixe sa rareté', 'Défie tes amis en bataille-quiz', 'Rejoins une guilde', 'Succès et classements']) {
    await expect(page.getByRole('heading', { level: 2, name })).toBeVisible()
  }
  // Démonstrations : décor sans commande joignable (inert, aria-hidden).
  expect(await page.locator('main [inert][aria-hidden="true"]').count()).toBeGreaterThanOrEqual(4)
  await expect(page.getByRole('link', { name: 'J\'ai déjà un compte' })).toHaveAttribute('href', '/login')

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(pause).toBeHidden()
  expect(await page.locator('main .belt-track').first().evaluate((el) => el.getAnimations().length)).toBe(0)

  await page.setViewportSize({ width: 390, height: 844 })
  const cta = page.getByRole('link', { name: 'Créer un compte' })
  await expect(cta).toHaveCount(1)
  const box = (await cta.boundingBox())!
  expect(box.y + box.height).toBeGreaterThan(844 - 24)
  await expect(page.getByRole('banner').getByRole('link', { name: 'Se connecter' })).toBeVisible()
  await page.setViewportSize({ width: 360, height: 740 })
  await noSideScroll(page)
})

// Règles chiffrées (Task 27, O11) : les nombres viennent de wm.public_rules, relue ici ; le quota de défis, que e2e/battle.spec.ts change le
// temps d'un test (et que le cache d'une heure peut garder), par sa forme seulement.
test('accueil et apartés : taille, recharge et réserve des paquets, défis, dons et succès lus de wm.public_rules', async ({ page }) => {
  type Ach = { title: string; description: string; reward: number; threshold: number }
  const r = JSON.parse(sql('select wm.public_rules()')) as {
    config: { pack_size: number; pack_period_s: { free: number }; pack_cap_default: number; guild: { donations_per_day: number } }
    achievements: number
    demo: Record<'first_l' | 'wins_5' | 'cards_250', Ach>
  }
  const { pack_size: size, pack_period_s: { free }, pack_cap_default: cap, guild: { donations_per_day: d } } = r.config
  await page.goto('/')
  await page.locator('main [data-ready]').waitFor()
  const fact = (text: string) => page.getByRole('list', { name: 'Le jeu en chiffres' }).getByRole('listitem').filter({ hasText: text }).locator('b')
  await expect(fact('cartes par paquet')).toHaveText(formatInt(size))
  await expect(fact('pour un paquet gratuit')).toHaveText(formatHm(free * 1000))
  await expect(page.getByText(/^\d+ défis? par jour, à lancer contre un ami\.$/)).toBeVisible()
  await expect(page.getByText(`un membre te la donne, jusqu'à ${formatInt(d)} ${plural(d, 'don')} par jour.`)).toBeVisible()
  await expect(page.getByText(`${formatInt(r.achievements)} succès à décrocher`)).toBeVisible()
  for (const a of Object.values(r.demo)) await expect(page.getByText(frenchSpaces(a.description), { exact: true })).toBeVisible()
  await expect(page.getByText(frenchSpaces(r.demo.first_l.title), { exact: true })).toBeVisible()
  await expect(page.getByText(`Ensuite, un paquet gratuit se recharge ${every(free)}, jusqu'à ${formatInt(cap)} en réserve, même quand`)).toBeVisible()

  await page.goto('/login')
  // Aparté de /signup sous Suspense : pendant le flux, sa version lue attend dans un div hidden à côté du repli ; seul le visible compte.
  const aside = page.locator('aside.auth-aside').visible()
  await expect(aside).toContainText(`Un paquet gratuit se recharge ${every(free)}, même quand tu n'es pas là.`)
  await expect(aside).toContainText(`Ta réserve en garde jusqu'à ${formatInt(cap)}, le temps que tu viennes les ouvrir.`)
  await page.goto('/signup')
  await expect(aside).toContainText(`Un paquet gratuit se recharge ${every(free)}, même quand tu n'es pas là.`)
  await page.goto('/forgot-password')
  await expect(aside).toContainText(`ta réserve en garde jusqu'à ${formatInt(cap)} pour ton retour.`)
})
