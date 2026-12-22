import type { Page, Request } from '@playwright/test'
import { expect, giveCopies, hydrated, MIN_TARGET, routeOnce, sql, test } from './fixtures'

const UNSURE = 'L\'action n\'a pas été confirmée : elle a peut-être eu lieu.'
const CATEGORIES = ['Cartes et rareté', 'Collection', 'Combat', 'Échanges', 'Enchères']
const h1 = (page: Page) => page.locator('main h1').filter({ visible: true })
const toasts = (page: Page) => page.locator('#wm-toasts')
const checks = (r: Request) => r.method() === 'POST' && new URL(r.url()).pathname === '/api/achievements/check'
// Le succès « Débutant » (50 cartes, 10 wikibidous) : l'id est md5('wm-ach:cards_50')::uuid.
const DEBUTANT = `md5('wm-ach:cards_50')::uuid`
const item = (page: Page, title: string) => page.getByRole('listitem').filter({ has: page.getByRole('heading', { level: 3, name: title, exact: true }) })

async function open(page: Page) {
  await page.goto('/achievements')
  await page.locator('main [data-ready]').waitFor()
}
// Joueur qui a 50 cartes : « Débutant » est débloqué par le check de l'ouverture.
async function openWithCards(page: Page, login: () => Promise<{ uid: string; username: string }>) {
  const me = await login()
  giveCopies(me, 'C', 50)
  const sent = page.waitForRequest(checks)
  await page.goto('/achievements')
  await sent
  await expect(item(page, 'Débutant').getByRole('button', { name: 'Réclamer' })).toBeVisible()
  return me
}

test('h1, titre, cinq catégories dans l\'ordre, 51 succès, « Légendaire ! » pas encore atteint (E12), bandeau bilan sans h2', async ({ page, login }) => {
  await login()
  await open(page)
  await expect(h1(page)).toHaveText('Succès')
  await expect(page).toHaveTitle(/^Succès — /)
  await expect(page.locator('main h2')).toHaveText(CATEGORIES)
  await expect(page.locator('main h3')).toHaveCount(51)
  await expect(item(page, 'Légendaire !')).toContainText('Pas encore atteint')
  await expect(page.locator('main')).toContainText('0 / 51 succès débloqués')
  // Bandeau bilan (M .bilan), nommé sans titre : les h2 restent les cinq catégories ; un panneau par catégorie, « n / m réclamés ».
  const bilan = page.getByRole('region', { name: 'Ton bilan' })
  await expect(bilan).toContainText('0 / 51 succès débloqués')
  await expect(bilan).toContainText('gagnés avec tes succès')
  await expect(bilan.getByRole('button', { name: 'Voir le succès' })).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Combat' })).toContainText('0 / 13 réclamés')
  await expect(page.locator('main')).not.toContainText('Cette section arrive bientôt.')
})

test('bandeau bilan : « Voir le succès » mène au premier succès atteint ; réclamé, ses W s\'ajoutent et le compteur Succès de la coquille tombe', async ({ page, login }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  const me = await login()
  // « Première commune » (10 W) et « Curieux » (15 W) déjà réclamés : avec 50 cartes, « Débutant » (10 W) reste seul à réclamer.
  sql(`insert into public.user_achievements (user_id, achievement_id, claimed_at) values
  (:'u', md5('wm-ach:first_c')::uuid, now()), (:'u', md5('wm-ach:distinct_25')::uuid, now())`, { u: me.uid })
  giveCopies(me, 'C', 50)
  await page.goto('/achievements')
  const bilan = page.getByRole('region', { name: 'Ton bilan' })
  await expect(bilan).toContainText('Débutant est atteint')
  await expect(bilan).toContainText('1 à réclamer')
  await expect(bilan).toContainText('25 wikibidous')
  await expect(page.getByRole('region', { name: 'Collection' })).toContainText('1 / 12 réclamés')
  const badge = page.locator('nav.hidden a[href="/achievements"] + span[aria-hidden="true"]')
  await expect(badge).toHaveText('1')
  await bilan.getByRole('button', { name: 'Voir le succès' }).click()
  await expect(item(page, 'Débutant').getByRole('button', { name: 'Réclamer' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(item(page, 'Débutant').getByText(/^Réclamé le /)).toBeFocused()
  await expect(bilan).toContainText('35 wikibidous')
  await expect(bilan).not.toContainText('à réclamer')
  await expect(page.getByRole('region', { name: 'Collection' })).toContainText('2 / 12 réclamés')
  // useShop().reload() après la réclamation : le badge tombe sans navigation.
  await expect(badge).toHaveCount(0)
})

test('le check part une fois ; revenir dans les 5 min n\'en envoie pas un second ; un 429 n\'affiche rien', async ({ page, login }) => {
  await login()
  await page.setViewportSize({ width: 1280, height: 800 })
  let sent = 0
  page.on('request', (r) => { if (checks(r)) sent++ })
  await routeOnce(page, '**/api/achievements/check', (r) => r.fulfill({ status: 429, json: { error: 'Trop de demandes', message: 'Trop de demandes', retry_after: 300 } }))
  const first = page.waitForRequest(checks)
  await open(page)
  await first
  await page.evaluate(() => new Promise((r) => setTimeout(r, 300)))
  await expect(page.locator('main').getByRole('alert')).toHaveCount(0)
  await expect(toasts(page)).toHaveCount(0)
  // Navigation client vers une autre page puis retour : Activity remonte la page, la fenêtre de 5 min tient.
  const link = page.locator('nav.hidden a[href="/battle"]')
  await hydrated(link)
  await link.click()
  await expect(page).toHaveURL(/\/battle/)
  await page.locator('nav.hidden a[href="/achievements"]').click()
  await expect(page).toHaveURL('/achievements')
  await expect(h1(page)).toHaveText('Succès')
  await page.evaluate(() => new Promise((r) => setTimeout(r, 500)))
  expect(sent).toBe(1)
})

test('le check de la coquille vaut pour la page : un seul POST par onglet, « Réclamer » de « Débutant » sur /achievements', async ({ page, login }) => {
  const me = await login()
  giveCopies(me, 'C', 50)
  await page.setViewportSize({ width: 1280, height: 800 })
  let sent = 0
  page.on('request', (r) => { if (checks(r)) sent++ })
  const done = page.waitForResponse((r) => checks(r.request()))
  await page.goto('/pulls')
  await done
  const link = page.locator('nav.hidden a[href="/achievements"]')
  await hydrated(link)
  await link.click()
  await expect(page).toHaveURL('/achievements')
  await expect(item(page, 'Débutant').getByRole('button', { name: 'Réclamer' })).toBeVisible()
  await page.evaluate(() => new Promise((r) => setTimeout(r, 500)))
  expect(sent).toBe(1)
})

test('Review Focus, réclamation : clavier, toast, « Réclamé le … » focalisé, solde + 10 et une seule ligne ach:<id>', async ({ page, login }) => {
  const me = await openWithCards(page, login)
  await expect(page.locator('main')).toContainText('à réclamer')
  const before = Number(sql(`select wikibidous_balance from public.profiles where id = :'u'`, { u: me.uid }))
  const btn = item(page, 'Débutant').getByRole('button', { name: 'Réclamer' })
  await expect(btn).toHaveAccessibleDescription('Débutant')
  await btn.focus()
  await page.keyboard.press('Enter')
  await expect(toasts(page)).toContainText('Débutant : +10 wikibidous')
  const done = item(page, 'Débutant').getByText(/^Réclamé le /)
  await expect(done).toBeVisible()
  await expect(done).toBeFocused()
  expect(Number(sql(`select wikibidous_balance from public.profiles where id = :'u'`, { u: me.uid }))).toBe(before + 10)
  expect(sql(`select count(*) from wm.wb_ledger where user_id = :'u' and ref = 'ach:' || ${DEBUTANT}`, { u: me.uid })).toBe('1')
})

test('issue incertaine : UNSURE, la relecture montre « Réclamé le … » ; la même clé rejouée → { ok: true }, une seule ligne', async ({ page, login }) => {
  const me = await openWithCards(page, login)
  let key = ''
  await routeOnce(page, '**/api/achievements/claim', async (r) => {
    key = r.request().headers()['idempotency-key']
    await r.fetch()
    await r.fulfill({ status: 500 })
  })
  await item(page, 'Débutant').getByRole('button', { name: 'Réclamer' }).click()
  await expect(item(page, 'Débutant').getByRole('alert')).toHaveText(UNSURE)
  await expect(item(page, 'Débutant').getByText(/^Réclamé le /)).toBeVisible()
  expect(key).not.toBe('')
  const id = sql(`select ${DEBUTANT}`)
  const res = await page.request.post('/api/achievements/claim', { headers: { 'Idempotency-Key': key }, data: { achievement_id: id } })
  expect(await res.json()).toEqual({ ok: true })
  expect(sql(`select count(*) from wm.wb_ledger where user_id = :'u' and ref = 'ach:' || :'id'`, { u: me.uid, id })).toBe('1')
})

test('refus forcé 409 : l\'alerte est sur la ligne, avec le texte du serveur', async ({ page, login }) => {
  await openWithCards(page, login)
  await routeOnce(page, '**/api/achievements/claim', (r) => r.fulfill({ status: 409, json: { error: 'Ce succès a déjà été réclamé', message: 'Ce succès a déjà été réclamé' } }))
  await item(page, 'Débutant').getByRole('button', { name: 'Réclamer' }).click()
  await expect(item(page, 'Débutant').getByRole('alert')).toHaveText('Ce succès a déjà été réclamé')
  await expect(item(page, 'Débutant').getByRole('button', { name: 'Réclamer' })).toBeVisible()
})

for (const url of ['**/rest/v1/achievements*', '**/rest/v1/user_achievements*']) {
  test(`lecture en échec (${url}) : LoadError, data-ready ; « Réessayer » → la liste, h1 focalisé`, async ({ page, login }) => {
    await login()
    await routeOnce(page, url, (r) => r.fulfill({ status: 500, json: { message: 'boom' } }))
    await page.goto('/achievements')
    await page.locator('main [data-ready]').waitFor()
    await expect(page.locator('main').getByRole('alert')).toContainText('Impossible de charger cette page.')
    await page.getByRole('button', { name: 'Réessayer' }).click()
    await expect(page.locator('main h3')).toHaveCount(51)
    await expect(h1(page)).toBeFocused()
  })
}

test('O7 : jauge « valeur / seuil » sous le but des succès pas encore atteints (lecture réelle) ; aucune sur un succès atteint', async ({ page, login }) => {
  const me = await login()
  giveCopies(me, 'C', 3)
  const sent = page.waitForRequest(checks)
  await open(page)
  await sent
  // Atteint au check de l'ouverture : « Réclamer », sans jauge.
  await expect(item(page, 'Première commune').getByRole('button', { name: 'Réclamer' })).toBeVisible()
  await expect(item(page, 'Première commune')).not.toContainText('1 / 1')
  await expect(item(page, 'Débutant')).toContainText('Pas encore atteint')
  await expect(item(page, 'Débutant')).toContainText('3 / 50')
  await expect(item(page, 'Collectionneur')).toContainText('3 / 250')
  await expect(item(page, 'Première rare')).toContainText('0 / 1')
})

for (const [label, reply] of [['500', { status: 500 }], ['200 illisible', { status: 200, body: 'x' }]] as const) {
  test(`O7 : progression en échec (${label}) : « Progression indisponible. » et « Réessayer », lignes sans jauge ; « Réessayer » → les jauges, h1 focalisé`, async ({ page, login }) => {
    const me = await login()
    giveCopies(me, 'C', 3)
    await routeOnce(page, (u) => u.pathname === '/api/achievements/progress', (r) => r.fulfill(reply))
    await open(page)
    await expect(page.locator('main').getByRole('alert')).toHaveText('Progression indisponible.')
    await expect(page.locator('main h3')).toHaveCount(51)
    await expect(item(page, 'Débutant')).toContainText('Pas encore atteint')
    await expect(item(page, 'Débutant')).not.toContainText('3 / 50')
    await page.getByRole('button', { name: 'Réessayer' }).click()
    await expect(item(page, 'Débutant')).toContainText('3 / 50')
    await expect(page.locator('main').getByRole('alert')).toHaveCount(0)
    await expect(h1(page)).toBeFocused()
  })
}

test('O7 : la relecture de la progression au retour sur la page (Activity) échoue → « Progression indisponible. », plus aucune jauge de la lecture d\'avant', async ({ page, login }) => {
  const me = await login()
  await page.setViewportSize({ width: 1280, height: 800 })
  giveCopies(me, 'C', 3)
  await open(page)
  await expect(item(page, 'Débutant')).toContainText('3 / 50')
  await routeOnce(page, (u) => u.pathname === '/api/achievements/progress', (r) => r.fulfill({ status: 500 }))
  const link = page.locator('nav.hidden a[href="/battle"]')
  await hydrated(link)
  await link.click()
  await expect(page).toHaveURL(/\/battle/)
  await page.locator('nav.hidden a[href="/achievements"]').click()
  await expect(page.locator('main').getByRole('alert')).toHaveText('Progression indisponible.')
  await expect(item(page, 'Débutant')).toContainText('Pas encore atteint')
  await expect(item(page, 'Débutant')).not.toContainText('3 / 50')
})

test('O7 : un succès débloqué par le check → « Succès atteint : Première commune » dans la cloche, lien vers /achievements', async ({ page, login }) => {
  const me = await login()
  giveCopies(me, 'C', 1)
  const done = page.waitForResponse((r) => checks(r.request()))
  await open(page)
  await done
  await page.locator('button[aria-label="Notifications"]').click()
  const link = page.getByRole('dialog', { name: 'Notifications' }).getByRole('link', { name: 'Succès atteint : Première commune', exact: true })
  await expect(link).toHaveAttribute('href', '/achievements')
  await expect(link).toHaveText('Succès atteint\u00a0: Première commune')
})

test('360 px : aucun défilement horizontal ; « Réclamer » de 44 px', async ({ page, login }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await openWithCards(page, login)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
  const box = await item(page, 'Débutant').getByRole('button', { name: 'Réclamer' }).boundingBox()
  expect(box!.height).toBeGreaterThanOrEqual(MIN_TARGET)
  expect(box!.width).toBeGreaterThanOrEqual(MIN_TARGET)
})
