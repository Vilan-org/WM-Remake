import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { befriend, expect, giveCopies, hydrated, makePlayer, noSideScroll, proposeTrade, sql, test, tradeAction } from './fixtures'

// Compteurs de la coquille (E6, J12) : lus dans la clé nav de GET /api/shop (wm.nav_state), relus à chaque navigation.
// Les workers partagent la base du banc : chaque test a ses joueurs, supprimés à la fin (échanges, batailles, messages suivent en cascade).
const trash: string[] = []
test.afterEach(() => void sql(`delete from auth.users where id = any(string_to_array(:'uids', ',')::uuid[])`, { uids: trash.splice(0).join(',') }))

type Player = { uid: string; username: string }
// Badge visible (aria-hidden), frère du lien ; la description du lien en dit le texte.
const side = (page: Page, href: string) => page.locator(`nav.hidden a[href="${href}"]`)
const bar = (page: Page, href: string) => page.locator(`nav.order-last a[href="${href}"]`)
const badge = (page: Page, nav: 'nav.hidden' | 'nav.order-last', href: string) => page.locator(`${nav} a[href="${href}"] + span[aria-hidden="true"]`)
const menu = (page: Page) => page.getByRole('button', { name: 'Menu' })
const balance = (page: Page) => page.locator('button[title="Ouvrir la boutique"]').filter({ visible: true })

// Une offre reçue (de bob), une demande d'ami (de carol), un message non lu, un succès à réclamer (Première commune, posé sans le
// check), un défi reçu, 3 paquets disponibles et 2 copies obtenues depuis la dernière visite de la collection.
function busy(me: Player) {
  const bob = makePlayer()
  const carol = makePlayer()
  trash.push(bob.uid, carol.uid)
  befriend(bob, me)
  const trade = proposeTrade(bob, me, giveCopies(bob, 'C', 1))
  sql(`insert into public.friendships (requester_id, addressee_id) values (:'c', :'u');
insert into public.chat_messages (sender_id, recipient_id, content) values (:'b', :'u', 'bonjour');
insert into public.user_achievements (user_id, achievement_id) values (:'u', md5('wm-ach:first_c')::uuid);
update public.profiles set packs_remaining = 3, packs_last_regen_at = now(), collection_seen_at = now() - interval '1 minute' where id = :'u'`,
  { u: me.uid, b: bob.uid, c: carol.uid })
  sql(`select wm.battle_create(:'b', :'u')`, { b: bob.uid, u: me.uid })
  giveCopies(me, 'C', 2)
  return { bob, trade }
}

const EXPECTED = [
  ['/pulls', '3', '3 paquets disponibles'],
  ['/collection', '2', '2 nouvelles cartes'],
  ['/battle', '1', '1 bataille où c\'est à toi de jouer'],
  ['/trades', '1', '1 offre reçue en attente'],
  ['/achievements', '1', '1 succès à réclamer'],
  ['/friends', '1', '1 demande d\'ami reçue'],
  ['/dms', '1', '1 message non lu'],
] as const

test('bureau : badges frères des liens, textes reliés, ids distincts ; visite de la collection et offre acceptée → badges retirés', async ({ page, login }) => {
  const me = await login()
  trash.push(me.uid)
  const { trade } = busy(me)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/pulls')
  for (const [href, n, said] of EXPECTED) {
    await expect(badge(page, 'nav.hidden', href), href).toHaveText(n)
    await expect(side(page, href), href).toHaveAccessibleDescription(said)
  }
  // Libellé inchangé : le badge est hors du lien.
  await expect(side(page, '/trades')).toHaveText('Échanges')
  await expect(badge(page, 'nav.hidden', '/marketplace')).toHaveCount(0)
  await expect(side(page, '/marketplace')).not.toHaveAttribute('aria-describedby')
  const ids = await page.locator('nav.hidden a[aria-describedby]').evaluateAll((as) => as.map((a) => a.getAttribute('aria-describedby')))
  expect(ids).toHaveLength(EXPECTED.length)
  expect(new Set(ids).size).toBe(EXPECTED.length)
  // Succès en or (pièce), les autres en émeraude.
  const tone = (href: string) => badge(page, 'nav.hidden', href).evaluate((b) => getComputedStyle(b.firstElementChild ?? b).color)
  expect(await tone('/achievements')).not.toBe(await tone('/trades'))
  // Pied de la barre latérale : pseudo du joueur lu avec les compteurs.
  await expect(page.locator('nav.hidden .side-foot')).toContainText(me.username)

  // Visite de la collection (POST /api/my-collection/seen, que la page enverra à son ouverture : Task 10), puis navigation.
  const seen = await page.request.post('/api/my-collection/seen', { headers: { 'Idempotency-Key': randomUUID() } })
  expect(seen.status()).toBe(200)
  const link = side(page, '/battle')
  await hydrated(link)
  await link.click()
  await expect(page).toHaveURL('/battle')
  await expect(badge(page, 'nav.hidden', '/collection')).toHaveCount(0)
  await expect(side(page, '/collection')).not.toHaveAttribute('aria-describedby')
  await expect(badge(page, 'nav.hidden', '/trades')).toHaveText('1')

  // Offre acceptée ailleurs, puis navigation : le badge Échanges tombe.
  expect(tradeAction(me, trade, 'accept')).toBe('accepted')
  await side(page, '/leaderboard').click()
  await expect(page).toHaveURL('/leaderboard')
  await expect(badge(page, 'nav.hidden', '/trades')).toHaveCount(0)
  await expect(badge(page, 'nav.hidden', '/dms')).toHaveText('1')
})

test('douze offres reçues : « 9+ », et la description ne dit pas un nombre faux', async ({ page, login }) => {
  const me = await login()
  const bob = makePlayer()
  trash.push(me.uid, bob.uid)
  befriend(bob, me)
  for (const copy of giveCopies(bob, 'C', 12)) proposeTrade(bob, me, [copy])
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/pulls')
  await expect(badge(page, 'nav.hidden', '/trades')).toHaveText('9+')
  await expect(side(page, '/trades')).toHaveAccessibleDescription('plus de 9 offres reçues en attente')
})

test('succès débloqué par la coquille sans visite de /achievements : badge « 1 », aucune relecture en boucle', async ({ page, login }) => {
  const me = await login()
  trash.push(me.uid)
  // 50 copies C : « Débutant » ; « Première commune » et « Curieux » déjà réclamés, seul « Débutant » reste à réclamer.
  sql(`insert into public.user_achievements (user_id, achievement_id, claimed_at) values
  (:'u', md5('wm-ach:first_c')::uuid, now()), (:'u', md5('wm-ach:distinct_25')::uuid, now())`, { u: me.uid })
  giveCopies(me, 'C', 50)
  await page.setViewportSize({ width: 1280, height: 800 })
  let checks = 0
  let reads = 0
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname
    if (path === '/api/achievements/check' && r.method() === 'POST') checks++
    if (path === '/api/shop') reads++
  })
  await page.goto('/pulls')
  await expect(badge(page, 'nav.hidden', '/achievements')).toHaveText('1')
  await expect(side(page, '/achievements')).toHaveAccessibleDescription('1 succès à réclamer')
  const before = reads
  await page.evaluate(() => new Promise((r) => setTimeout(r, 3000)))
  expect(reads - before).toBeLessThanOrEqual(1)
  expect(checks).toBe(1)
})

test('téléphone : badges de la barre basse, pastille d\'avatar décrite, 360 px sans défilement', async ({ page, login }) => {
  const me = await login()
  trash.push(me.uid)
  busy(me)
  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto('/pulls')
  for (const [href, n, said] of EXPECTED.filter(([href]) => ['/pulls', '/collection', '/battle', '/trades'].includes(href))) {
    await expect(badge(page, 'nav.order-last', href), href).toHaveText(n)
    await expect(bar(page, href), href).toHaveAccessibleDescription(said)
  }
  await expect(badge(page, 'nav.order-last', '/marketplace')).toHaveCount(0)
  await expect(menu(page)).toHaveAccessibleName('Menu')
  await expect(menu(page)).toHaveAccessibleDescription('1 succès à réclamer, 1 message non lu, 1 demande d\'ami reçue')
  await expect(menu(page).locator('.avatar-dot')).toBeVisible()
  await noSideScroll(page, 'header', 'nav.order-last')
  const box = (await menu(page).boundingBox())!
  expect(box.x + box.width).toBeLessThanOrEqual(360)

  // Menu : compteurs Succès, Amis et Messages, frères de leurs liens.
  await menu(page).click()
  const sheet = page.getByRole('dialog', { name: 'Menu' })
  for (const [name, said] of [['Succès', '1 succès à réclamer'], ['Amis', '1 demande d\'ami reçue'], ['Messages', '1 message non lu']]) {
    await expect(sheet.getByRole('link', { name, exact: true })).toHaveAccessibleDescription(said)
  }
  await expect(sheet.getByRole('link', { name: 'Classement' })).not.toHaveAttribute('aria-describedby')
  await expect(sheet).toContainText(me.username)
})

// Toutes les lectures en échec (page.route, pas routeOnce : une relecture réussie montrerait les comptes, que ce test interdit).
for (const [label, reply] of [['500', { status: 500 }], ['200 illisible', { status: 200, body: 'x' }]] as const) {
  test(`lectures en échec (${label}) : aucun badge, aucune pastille, solde « — », jamais « 0 »`, async ({ page, login }) => {
    const me = await login()
    trash.push(me.uid)
    busy(me)
    let served = 0
    await page.route('**/api/shop*', (r) => { served++; return r.fulfill(reply) })
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/pulls')
    await expect(balance(page)).toHaveText('—Solde indisponible')
    await expect(page.locator('nav.hidden a + span[aria-hidden="true"]')).toHaveCount(0)
    await expect(page.locator('nav a[aria-describedby]')).toHaveCount(0)
    await expect(page.locator('nav.hidden .side-foot')).not.toContainText(me.username)
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(balance(page)).toHaveText('—Solde indisponible')
    await expect(page.locator('nav.order-last a + span[aria-hidden="true"]')).toHaveCount(0)
    await expect(menu(page)).toHaveAccessibleDescription('')
    await expect(menu(page).locator('.avatar-dot')).toHaveCount(0)
    expect(served).toBeGreaterThan(0)
  })
}

test('une lecture réussie puis une en échec : les badges de la première disparaissent', async ({ page, login }) => {
  const me = await login()
  trash.push(me.uid)
  busy(me)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/pulls')
  await expect(badge(page, 'nav.hidden', '/trades')).toHaveText('1')
  await page.route('**/api/shop*', (r) => r.fulfill({ status: 500 }))
  const link = side(page, '/leaderboard')
  await hydrated(link)
  await link.click()
  await expect(page).toHaveURL('/leaderboard')
  await expect(balance(page)).toHaveText('—Solde indisponible')
  await expect(page.locator('nav.hidden a + span[aria-hidden="true"]')).toHaveCount(0)
  await expect(page.locator('nav a[aria-describedby]')).toHaveCount(0)
  await expect(page.locator('nav.hidden .side-foot')).not.toContainText(me.username)
})
