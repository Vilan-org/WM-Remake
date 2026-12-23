import type { Page } from '@playwright/test'
import { balance, expect, FAILS, MIN_TARGET, noSideScroll, routeOnce, settle, sql, test, toasts } from './fixtures'

// Objectifs du jour (M6c, Task 20, O2, écart E8) : panneau en tête de la colonne de /pulls. Le jour est celui du fuseau du joueur : le
// navigateur est à Paris, comme le jour des progressions posées ici (et le repli des crochets avant la première lecture).
test.use({ timezoneId: 'Europe/Paris' })

const TODAY = `(now() at time zone 'Europe/Paris')::date`
const panel = (page: Page) => page.getByRole('region', { name: 'Objectifs du jour' })
const row = (page: Page, title: string) => panel(page).getByRole('listitem').filter({ hasText: title })
const openButton = (page: Page) => page.getByRole('button', { name: 'Ouvrir', exact: true })
const FAILED = 'Tes objectifs du jour n\'ont pas pu être lus.'
const isQuests = (u: URL) => u.pathname === '/api/quests'
const progress = (uid: string, quest: string, n: number) =>
  sql(`insert into wm.quest_progress (user_id, day, quest_id, progress) values (:'uid', ${TODAY}, :'q', :'n'::int)`, { uid, q: quest, n: String(n) })
const MOCKUP = [['Ouvre 3 paquets', '3', 20], ['Trouve une SR', '1', 50], ['Gagne une bataille', '1', 30]] as const

test('« en cours » : les trois objectifs de la maquette au-dessus du Paquet PRO du jour, jauges et récompenses, remise à zéro ; un paquet ouvert → 1 / 3', async ({ page, login }) => {
  await login({ humanVerified: true })
  await page.goto('/pulls')
  const p = panel(page)
  await expect(p).toHaveAttribute('data-ready', '')
  // En tête de la colonne, avant le Paquet PRO du jour.
  const pro = await page.getByRole('region', { name: 'Paquet PRO du jour' }).elementHandle()
  expect(await p.evaluate((el, other) => !!(el.compareDocumentPosition(other!) & Node.DOCUMENT_POSITION_FOLLOWING), pro)).toBe(true)
  await expect(p.getByRole('listitem')).toHaveCount(3)
  for (const [title, target, reward] of MOCKUP) {
    const r = row(page, title)
    await expect(r).toContainText(`0 / ${target}`)
    await expect(r).toContainText(`+${reward}`)
    await expect(r.getByRole('button')).toHaveCount(0)
  }
  await expect(p).toContainText('Termine les 3 objectifs : +1 paquet')
  await expect(p.getByText('0 objectif atteint sur 3', { exact: true })).toBeAttached()
  await expect(p.locator('.panel-h small')).toHaveText(/^Nouveaux objectifs dans (\d+\sh\s\d\d|\d+\smin)$/)
  // V4 : jamais de « Série de 5 jours ».
  await expect(page.getByText(/Série/)).toHaveCount(0)

  const opened = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/packs/open')
  await openButton(page).click()
  // Tirage réel : une SR ou mieux dans le paquet atteint « Trouve une SR ».
  const { cards } = await (await opened).json() as { cards: { rarity: string }[] }
  const sr = cards.some((c) => ['SR', 'UR', 'L'].includes(c.rarity)) ? 1 : 0
  await expect(page.getByText('Carte 1 / 5', { exact: true })).toBeVisible()
  await page.goto('/pulls')
  const open = row(page, 'Ouvre 3 paquets')
  await expect(open).toContainText('1 / 3')
  await expect(open.locator('span[aria-hidden="true"] > span').first()).toHaveAttribute('style', /width: 33\.3/)
  await expect(row(page, 'Trouve une SR')).toContainText(`${sr} / 1`)
  await expect(panel(page).getByText(`${sr} objectif atteint sur 3`, { exact: true })).toBeAttached()
})

test('« à réclamer » : « Réclamer 20 », solde +20, toast, « Réclamé » et le focus gardé ; une seule ligne au grand livre', async ({ page, login }) => {
  const { uid } = await login({ balance: 100 })
  progress(uid, 'open', 3)
  await page.goto('/pulls')
  const r = row(page, 'Ouvre 3 paquets')
  await expect(r).toContainText('3 / 3')
  const claim = r.getByRole('button', { name: 'Réclamer 20 wikibidous' })
  await expect(claim).toHaveAccessibleDescription('Ouvre 3 paquets')
  expect((await claim.boundingBox())!.height).toBeGreaterThanOrEqual(MIN_TARGET)
  await expect(panel(page).getByText('1 objectif atteint sur 3', { exact: true })).toBeAttached()
  await expect(balance(page)).toContainText('100')
  await claim.click()
  await expect(r.getByText('Réclamé', { exact: true })).toBeVisible()
  await expect(claim).toHaveCount(0)
  await expect(balance(page)).toContainText('120')
  await expect(toasts(page)).toContainText('Ouvre 3 paquets : +20 wikibidous')
  await expect(r.locator('[data-claimed="open"]')).toBeFocused()
  // Atteint, réclamé ou non : la jauge du bonus ne change pas.
  await expect(panel(page).getByText('1 objectif atteint sur 3', { exact: true })).toBeAttached()
  expect(sql(`select string_agg(format('%s %s', ref, delta), ',') from wm.wb_ledger where user_id = :'uid' and reason = 'quest'`, { uid }))
    .toBe(`quest:${sql(`select to_char(${TODAY}, 'YYYY-MM-DD')`)}:open 20`)
  await page.reload()
  await expect(row(page, 'Ouvre 3 paquets').getByText('Réclamé', { exact: true })).toBeVisible()
})

test('réclamé ailleurs entre-temps : le refus du serveur s\'affiche et la ligne relue passe à « Réclamé »', async ({ page, login }) => {
  const { uid } = await login()
  progress(uid, 'win', 1)
  await page.goto('/pulls')
  const r = row(page, 'Gagne une bataille')
  const claim = r.getByRole('button', { name: 'Réclamer 30 wikibidous' })
  await expect(claim).toBeVisible()
  sql(`select wm.quest_claim(:'uid', 'win', 'Europe/Paris')`, { uid })
  await claim.click()
  await expect(panel(page).getByRole('alert')).toHaveText('Cet objectif a déjà été réclamé')
  await expect(r.getByText('Réclamé', { exact: true })).toBeVisible()
  await expect(r.locator('[data-claimed="win"]')).toBeFocused()
  expect(sql(`select count(*) from wm.wb_ledger where user_id = :'uid' and reason = 'quest'`, { uid })).toBe('1')
})

test('réclamation à la réponse perdue (504) : l\'issue incertaine ; la ligne relue passe à « Réclamé », une seule récompense', async ({ page, login }) => {
  const { uid } = await login()
  progress(uid, 'win', 1)
  await page.goto('/pulls')
  const r = row(page, 'Gagne une bataille')
  await routeOnce(page, (u) => u.pathname === '/api/quests/claim', async (route) => {
    await route.fetch()
    await route.fulfill({ status: 504, body: 'x' })
  })
  await r.getByRole('button', { name: 'Réclamer 30 wikibidous' }).click()
  await expect(panel(page).getByRole('alert')).toHaveText('L\'action n\'a pas été confirmée : elle a peut-être eu lieu.')
  await expect(r.getByText('Réclamé', { exact: true })).toBeVisible()
  expect(sql(`select count(*) from wm.wb_ledger where user_id = :'uid' and reason = 'quest'`, { uid })).toBe('1')
})

test('hors ligne au clic, puis relecture en échec : message, « Réessayer », et le focus sur le titre du panneau, jamais sur body', async ({ page, login }) => {
  const { uid } = await login()
  progress(uid, 'win', 1)
  await page.goto('/pulls')
  const p = panel(page)
  const claim = row(page, 'Gagne une bataille').getByRole('button', { name: 'Réclamer 30 wikibidous' })
  await expect(claim).toBeVisible()
  await routeOnce(page, (u) => u.pathname === '/api/quests/claim', (r) => r.abort('internetdisconnected'))
  await routeOnce(page, (u) => isQuests(u), (r) => r.fulfill({ status: 500 }))
  await claim.click()
  await expect(p.getByRole('button', { name: 'Réessayer' })).toBeVisible()
  await expect(p.getByRole('heading', { name: 'Objectifs du jour' })).toBeFocused()
  expect(sql(`select count(*) from wm.wb_ledger where user_id = :'uid' and reason = 'quest'`, { uid })).toBe('0')
})

test('« bonus » : 2 / 3, puis le troisième atteint par un paquet ouvert → 3 / 3 et un paquet bonus unique dans « Paquets offerts », récupéré hors réserve', async ({ page, login }) => {
  const { uid } = await login({ humanVerified: true })
  progress(uid, 'open', 2)
  progress(uid, 'sr', 1)
  progress(uid, 'win', 1)
  const grace = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/packs/grace')
  await page.goto('/pulls')
  await expect(panel(page).getByText('2 objectifs atteints sur 3', { exact: true })).toBeAttached()
  await expect(panel(page)).toContainText('Termine les 3 objectifs : +1 paquet')
  await grace
  await settle(page)
  await expect(page.getByRole('region', { name: 'Paquets offerts' })).toHaveCount(0)

  await openButton(page).click()
  await expect(page.getByText('Carte 1 / 5', { exact: true })).toBeVisible()
  const stock = () => sql(`select format('%s %s', packs_remaining, pack_cap) from public.profiles where id = :'uid'`, { uid })
  const before = stock()
  const key = `quest:${sql(`select to_char(${TODAY}, 'YYYY-MM-DD')`)}`
  expect(sql(`select string_agg(format('%s %s', size, claimed_at is null), ',') from wm.grace_grants where user_id = :'uid' and reason = :'key'`, { uid, key }))
    .toBe('5 t')
  await page.goto('/pulls')
  await expect(panel(page).getByText('3 objectifs atteints sur 3', { exact: true })).toBeAttached()
  await expect(panel(page)).toContainText('Paquet bonus gagné : récupère-le dans « Paquets offerts ».')
  const offered = page.getByRole('region', { name: 'Paquets offerts' })
  await expect(offered).toContainText('Paquet bonus des objectifs du jour : 5 cartes')
  await expect(offered).not.toContainText('Paquet offert par l\'équipe')
  await offered.getByRole('button', { name: 'Récupérer le paquet bonus des objectifs du jour' }).click()
  await expect(page.getByText('Carte 1 / 5', { exact: true })).toBeVisible()
  // Hors réserve : ni packs_remaining ni pack_cap ne bougent ; une seule dotation du jour, réclamée.
  expect(stock()).toBe(before)
  expect(sql(`select string_agg(format('%s %s', size, claimed_at is not null), ',') from wm.grace_grants where user_id = :'uid' and reason = :'key'`, { uid, key }))
    .toBe('5 t')
  await page.goto('/pulls')
  await expect(panel(page)).toContainText('Paquet bonus récupéré.')
  await expect(page.getByRole('region', { name: 'Paquets offerts' })).toHaveCount(0)
})

test('état terminé : les trois réclamés et le bonus récupéré', async ({ page, login }) => {
  const { uid } = await login()
  for (const [q, n] of [['open', 3], ['sr', 1], ['win', 1]] as const) progress(uid, q, n)
  sql(`insert into wm.grace_grants (user_id, size, reason, claimed_at) values (:'uid', 5, 'quest:' || to_char(${TODAY}, 'YYYY-MM-DD'), now());
    select wm.quest_claim(:'uid', q, 'Europe/Paris') from unnest(array['open', 'sr', 'win']) q`, { uid })
  await page.goto('/pulls')
  await expect(panel(page).getByText('Réclamé', { exact: true })).toHaveCount(3)
  await expect(panel(page).getByRole('button')).toHaveCount(0)
  await expect(panel(page)).toContainText('Objectifs du jour terminés : reviens demain pour les suivants.')
})

for (const [label, reply] of FAILS) {
  test(`objectifs en échec (${label}) : message et « Réessayer », puis les objectifs ; le focus ne tombe pas sur body`, async ({ page, login }) => {
    await login()
    await routeOnce(page, (u) => isQuests(u), (r) => r.fulfill(reply))
    await page.goto('/pulls')
    const p = panel(page)
    await expect(p.getByRole('alert')).toHaveText(FAILED)
    await expect(p).toHaveAttribute('data-ready', '')
    await p.getByRole('button', { name: 'Réessayer' }).click()
    await expect(p.getByRole('listitem')).toHaveCount(3)
    await expect(p.getByRole('alert')).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => document.activeElement !== document.body)).toBe(true)
  })
}

test('360 px : aucun défilement en largeur, « Réclamer » de 44 px', async ({ page, login }) => {
  const { uid } = await login()
  progress(uid, 'win', 1)
  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto('/pulls')
  const claim = row(page, 'Gagne une bataille').getByRole('button', { name: 'Réclamer 30 wikibidous' })
  await expect(claim).toBeVisible()
  await noSideScroll(page)
  expect((await claim.boundingBox())!.height).toBeGreaterThanOrEqual(MIN_TARGET)
})
