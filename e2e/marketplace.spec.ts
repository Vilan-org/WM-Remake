import { randomUUID } from 'node:crypto'
import type { Locator, Page, Request, Route } from '@playwright/test'
import { formatInt, formatW } from '../lib/format.ts'
import {
  balance, comeBack, expect, FAILS, makeCard, makePlayer, noSideScroll, routeOnce, searchAuctions, sellCopy,
  settle as rendered, shop, sql, test,
} from './fixtures'

// Les workers partagent la base du banc : chaque test a sa carte au titre unique, filtre par ce titre et nettoie à la fin (Global Constraints).
const title = () => `Zz marché e2e ${randomUUID().slice(-12)}`
// Tuiles de l'onglet visible (Activity : une page gardée resterait dans le DOM, preserving-ui-state.md:355-389).
const tiles = (page: Page) => page.locator('[id^="marketplace-auction-"]').filter({ visible: true })
const tile = (page: Page, id: string) => page.locator(`[id="marketplace-auction-${id}"]`).filter({ visible: true })
const ACTIVE = /border-b-2 border-amber-500 text-amber-600/
const order = (page: Page) => tiles(page).evaluateAll((els) => els.map((e) => e.id.replace('marketplace-auction-', '')))
// Relecture de la page sans attendre son polling : un retour en visible lance tout de suite un passage (lib/poll.ts), répété tant que le
// cache partagé (liste servie jusqu'à 3 s, détail jusqu'à 2 s) sert l'état d'avant ; 10 s : marge sur un runner chargé.
async function rereadUntil(page: Page, read: () => Promise<unknown>, expected: number | RegExp) {
  await expect.poll(async () => {
    await comeBack(page)
    return read()
  }, { timeout: 10_000 }).toEqual(typeof expected === 'number' ? expected : expect.stringMatching(expected))
}

// Comptes et cartes du test : auth.users d'abord (cascade vers profils, enchères, copies), puis la carte (clés sans cascade).
const trash = { uids: [] as string[], cards: [] as string[] }
test.afterEach(() => {
  sql(`delete from auth.users where id = any(string_to_array(:'uids', ',')::uuid[]);
delete from public.cards where id = any(string_to_array(:'cards', ',')::uuid[])`, { uids: trash.uids.join(','), cards: trash.cards.join(',') })
  trash.uids = []
  trash.cards = []
})

function cardOf(t: string, rarity = 'C'): string {
  const card = makeCard(t, rarity)
  trash.cards.push(card)
  return card
}

// n enchères actives d'une carte neuve (100 wikibidous, 1 h), d'un vendeur Pro par lot de 10 (plafond Pro, M3-10). Le compteur de rafale
// est remis à zéro après chaque mise en vente : sinon la 5e de la fenêtre retirerait la vérification humaine (P3).
function listAuctions(n: number, t: string, rarity = 'C'): { card: string; ids: string[] } {
  const card = cardOf(t, rarity)
  const [ids, sellers] = sql(`\\o /dev/null
create temp table s as select i, tests.make_user('zz_' || left(md5(random()::text), 12)) uid from generate_series(0, (:'n'::int - 1) / 10) i;
update public.profiles set is_pro = true where id in (select uid from s);
select wm.set_human_verified(uid) from s;
create temp table k as select g, (wm.grant_copy(s.uid, :'card', false)).id from generate_series(0, :'n'::int - 1) g join s on s.i = g / 10;
select format('select wm.create_auction(%L, %L, 100, 60)', s.uid, k.id),
  format('update wm.user_state set list_window_count = 0 where user_id = %L', s.uid)
from k join s on s.i = k.g / 10 order by k.g \\gexec
\\o
select string_agg(id::text, ',' order by created_at, id) from public.auctions where card_id = :'card';
select string_agg(uid::text, ',') from s`, { card, n: String(n) }).split('\n')
  trash.uids.push(...sellers.split(','))
  return { card, ids: ids.split(',') }
}

// /marketplace filtrée par le titre unique du test.
async function search(page: Page, t: string) {
  await page.goto('/marketplace')
  await searchAuctions(page, t)
}
// Échue puis réglée, comme par le cron (absent du banc).
const settle = (id: string) => sql(`update public.auctions set end_at = now() - interval '1 second' where id = :'id';
select from wm.settle_auction(:'id') \\g /dev/null`, { id })

test('en-tête, sous-titre, cinq onglets comptés (Parcourir actif), « Vendre une carte » ; une recherche d\'un caractère est refusée sans requête', async ({ page, login }) => {
  trash.uids.push((await login()).uid)
  await page.goto('/marketplace')
  await expect(page.locator('main h1')).toHaveText('Marché')
  await expect(page.getByText('Enchérissez sur des cartes ou vendez les vôtres contre des wikis.', { exact: true })).toBeVisible()
  const tablist = page.getByRole('tablist', { name: 'Vues du marché' })
  // Compteurs en pastille (M6c, components/ui/Tabs.tsx) : « Mes ventes 0 / 5 » (espaces fines), « Gagnées » sans compteur.
  await expect(tablist.getByRole('tab')).toHaveText(['Parcourir', 'Mes ventes 0 / 5', 'Mes enchères 0', 'Gagnées', 'Historique 0'])
  await expect(tablist.getByRole('tab', { name: 'Parcourir' })).toHaveClass(ACTIVE)
  await expect(tablist.getByRole('tab', { name: 'Parcourir' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('combobox', { name: 'Trier les enchères' }).locator('option')).toHaveText(['Récentes', 'Prix croissant', 'Prix décroissant', 'Fin proche'])
  // « Vendre une carte » (M6c) : vers la collection, d'où part la mise en vente ; actif sous le quota. Solde « disponibles », rien de réservé.
  const sell = page.getByRole('link', { name: 'Vendre une carte' })
  await expect(sell).toHaveAttribute('href', '/collection')
  await expect(sell).not.toHaveAttribute('aria-disabled')
  await expect(page.locator('main').getByText('disponibles', { exact: true })).toBeVisible()

  const asked: string[] = []
  page.on('request', (r) => {
    const u = new URL(r.url())
    if (u.pathname === '/api/marketplace' && u.searchParams.has('q')) asked.push(u.search)
  })
  const field = page.getByRole('searchbox', { name: 'Rechercher une enchère' })
  await field.fill('a')
  await field.press('Enter')
  await expect(page.locator('main').getByRole('alert')).toHaveText('La recherche demande au moins 2 caractères')
  expect(asked).toEqual([])

  // Clavier des onglets (CardModal.tsx:175-192) : flèches et Fin, l'onglet suit le focus.
  await tablist.getByRole('tab', { name: 'Parcourir' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(tablist.getByRole('tab', { name: 'Mes ventes 0 / 5' })).toBeFocused()
  await expect(tablist.getByRole('tab', { name: 'Mes ventes 0 / 5' })).toHaveClass(ACTIVE)
  await expect(page.getByText('Tu n\'as aucune vente en cours.', { exact: true })).toBeVisible()
  // Quota (M6c) : « 0 / 5 ventes en cours », cinq segments ; sans vente, l'état vide et son appel, aucun emplacement libre.
  const quota = page.getByRole('region', { name: 'Ventes simultanées' })
  await expect(quota).toContainText('0 / 5 ventes en cours')
  await expect(quota.locator('[data-quota-bar] > *')).toHaveCount(5)
  await expect(quota).toContainText('10 ventes à la fois')
  await expect(page.locator('main').getByRole('link', { name: 'Choisir une carte', exact: true })).toHaveAttribute('href', '/collection')
  await expect(page.getByRole('link', { name: /emplacements? libres?/i })).toHaveCount(0)
  await page.keyboard.press('End')
  await expect(tablist.getByRole('tab', { name: 'Historique 0' })).toBeFocused()
  await expect(page.getByText('Aucune vente terminée.', { exact: true })).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await expect(tablist.getByRole('tab', { name: 'Parcourir' })).toBeFocused()

  // 360 px : les onglets restent sur une ligne et défilent dans leur conteneur ; ni la page ni main ne défilent en largeur.
  await page.setViewportSize({ width: 360, height: 800 })
  expect(await tablist.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
  await noSideScroll(page)
  const sides = await tablist.getByRole('tab').evaluateAll((els) => els.map((e) => Math.min(e.getBoundingClientRect().width, e.getBoundingClientRect().height)))
  expect(Math.min(...sides)).toBeGreaterThanOrEqual(44)
  await page.keyboard.press('End')
  await expect(tablist.getByRole('tab', { name: 'Historique 0' })).toBeFocused()
  await expect(tablist.getByRole('tab', { name: 'Historique 0' })).toBeInViewport()
})

test('51 enchères d\'une carte : 50 tuiles du contrat, puis 51 après « Charger la suite » ; cibles ≥ 44 px', async ({ page, login }) => {
  trash.uids.push((await login()).uid)
  const t = title()
  const { ids } = listAuctions(51, t)
  await page.goto('/marketplace')
  await searchAuctions(page, t)
  await expect(tiles(page)).toHaveCount(50)
  // Tri « Récentes » par défaut : la plus ancienne attend la page 2.
  await expect(tile(page, ids[0])).toHaveCount(0)
  await tiles(page).evaluateAll((els) => els.forEach((e) => e.setAttribute('data-e2e-first', '')))

  const more = page.getByRole('button', { name: 'Charger la suite' })
  const sides = await page.locator('[role=tab]').filter({ visible: true }).or(more)
    .evaluateAll((els) => els.map((e) => Math.min(e.getBoundingClientRect().width, e.getBoundingClientRect().height)))
  expect(sides).toHaveLength(6)
  expect(Math.min(...sides)).toBeGreaterThanOrEqual(44)

  await more.click()
  await expect(tiles(page)).toHaveCount(51)
  await expect(tile(page, ids[0])).toBeVisible()
  // Ajoutées au DOM : les 50 premières tuiles sont les mêmes nœuds.
  await expect(page.locator('[data-e2e-first]')).toHaveCount(50)
  await expect(more).toHaveCount(0)
  // Le bouton parti avec la dernière page : le focus sur la première enchère ajoutée, jamais sur body.
  await expect(tile(page, ids[0]).locator(':scope > a')).toBeFocused()
  await expect(tiles(page).locator(':scope > a.card-frame.block.p-3[href^="/marketplace/"]')).toHaveCount(51)
  await expect(tiles(page).locator('time[datetime].text-amber-600.tabular-nums')).toHaveCount(51)
  await expect(tiles(page).locator('p.truncate')).toHaveText(Array(51).fill(/^Vendu par zz_/))
  await expect(tile(page, ids[0]).locator('a')).toHaveAttribute('href', `/marketplace/${ids[0]}`)
})

test('relecture de « Parcourir » : la tuile focalisée est réglée, puis « Charger la suite » disparaît ; le focus reste sur la liste, jamais sur body', async ({ page, login }) => {
  trash.uids.push((await login()).uid)
  const t = title()
  // « Récentes » : ids[51] en tête ; la page 1 en a 50, la 2 les deux plus anciennes.
  const { ids } = listAuctions(52, t)
  await search(page, t)
  await expect(tiles(page)).toHaveCount(50)

  await tile(page, ids[51]).locator('a').focus()
  settle(ids[51])
  await rereadUntil(page, () => tile(page, ids[51]).count(), 0)
  // Même rang : la suivante.
  await expect(tile(page, ids[50]).locator('a')).toBeFocused()

  const more = page.getByRole('button', { name: 'Charger la suite' })
  await more.focus()
  settle(ids[50])
  await rereadUntil(page, () => more.count(), 0)
  await expect(tiles(page)).toHaveCount(50)
  // Rang du bouton, après la dernière tuile : la dernière.
  await expect(tile(page, ids[0]).locator('a')).toBeFocused()
})

test('trois pages chargées : relues ensemble, puis plus rien pendant 2 s, retours sur l\'onglet compris (limite des lectures, M8) ; ensuite la liste se remet à jour', async ({ page, login }) => {
  trash.uids.push((await login()).uid)
  const t = title()
  const { ids } = listAuctions(101, t)
  await page.clock.install()
  await search(page, t)
  await expect(tiles(page)).toHaveCount(50)
  const more = page.getByRole('button', { name: 'Charger la suite' })
  for (const n of [100, 101]) {
    await more.click()
    await expect(tiles(page)).toHaveCount(n)
  }
  // Horloge de la page arrêtée : le délai ne dépend pas de la vitesse du banc. Les lectures parties sont comptées, pas seulement les finies.
  await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 1_000)
  let asked = 0
  let read = 0
  const mine = (r: Request) => new URL(r.url()).searchParams.get('q') === t
  page.on('request', (r) => { if (mine(r)) asked++ })
  page.on('requestfinished', (r) => { if (mine(r)) read++ })
  await page.clock.runFor(15_000)
  await expect.poll(() => read).toBe(3)
  const back = async () => {
    await comeBack(page)
    return read
  }
  await page.clock.runFor(2_100)
  await expect.poll(back).toBe(6)
  for (let i = 0; i < 3; i++) {
    await page.clock.runFor(600)
    await comeBack(page)
    await new Promise((r) => setTimeout(r, 200))
  }
  expect(asked).toBe(6)
  await page.clock.runFor(300)
  await expect.poll(back).toBe(9)

  await page.clock.resume()
  settle(ids[100])
  await rereadUntil(page, () => tile(page, ids[100]).count(), 0)
  await expect(tiles(page)).toHaveCount(100)
})

test('relecture de « Parcourir » : la seule tuile, focalisée, est réglée → l\'état vide prend le focus', async ({ page, login }) => {
  trash.uids.push((await login()).uid)
  const t = title()
  const { ids: [id] } = listAuctions(1, t)
  await search(page, t)
  await tile(page, id).locator('a').focus()
  settle(id)
  await rereadUntil(page, () => tiles(page).count(), 0)
  await expect(page.getByText('Aucune enchère ne correspond à ta recherche.', { exact: true })).toBeFocused()
})

test('tri « Prix croissant » sur coalesce(current_bid, base_amount) ; pastille UR : aucune tuile pour une carte R', async ({ page, login }) => {
  trash.uids.push((await login()).uid)
  const t = title()
  const { ids } = listAuctions(3, t, 'R')
  const bidder = makePlayer({ balance: 1000, humanVerified: true })
  trash.uids.push(bidder.uid)
  // Mises sur les plus récentes : « Prix croissant » donne l'inverse de « Récentes », un tri ignoré ne passerait pas.
  sql(`\\o /dev/null
select wm.place_bid(:'b', :'a2', 300);
select wm.place_bid(:'b', :'a1', 200)`, { b: bidder.uid, a1: ids[1], a2: ids[2] })
  await page.goto('/marketplace')
  await searchAuctions(page, t)
  await expect.poll(() => order(page)).toEqual([ids[2], ids[1], ids[0]])
  const sorted = page.waitForResponse((r) => {
    const u = new URL(r.url())
    return u.pathname === '/api/marketplace' && u.searchParams.get('sort') === 'price_asc' && u.searchParams.get('q') === t
  })
  await page.getByRole('combobox', { name: 'Trier les enchères' }).selectOption({ label: 'Prix croissant' })
  expect((await sorted).ok()).toBe(true)
  await expect.poll(() => order(page)).toEqual([ids[0], ids[1], ids[2]])
  await expect(tiles(page).nth(0)).toContainText('Mise de départ')
  await expect(tiles(page).nth(2)).toContainText('Mise actuelle')

  await page.getByRole('button', { name: 'UR', exact: true }).click()
  await expect(page.getByText('Aucune enchère ne correspond à ta recherche.', { exact: true })).toBeVisible()
  await expect(tiles(page)).toHaveCount(0)
  // « Effacer la recherche » (M6c, M marche--vide) : champ, recherche et raretés remis à zéro ; le focus revient au champ.
  await page.getByRole('button', { name: 'Effacer la recherche' }).click()
  await expect(page.getByRole('searchbox', { name: 'Rechercher une enchère' })).toHaveValue('')
  await expect(page.getByRole('searchbox', { name: 'Rechercher une enchère' })).toBeFocused()
  await expect(page.getByRole('button', { name: 'UR', exact: true })).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByText('Aucune enchère ne correspond à ta recherche.', { exact: true })).toHaveCount(0)
})

test('touche tenue sur une pastille de rareté ou sur les onglets : un seul changement, une seule lecture (limite des lectures, M8) ; un appui neuf agit', async ({ page, login }) => {
  trash.uids.push((await login()).uid)
  const t = title()
  listAuctions(1, t)
  await search(page, t)
  await expect(tiles(page)).toHaveCount(1)
  let asked = 0
  page.on('request', (r) => { if (new URL(r.url()).pathname === '/api/marketplace') asked++ })
  // Le navigateur répète une touche tenue une trentaine de fois par seconde.
  const hold = async (key: string) => {
    asked = 0
    for (let i = 0; i < 10; i++) {
      await page.keyboard.down(key)
      await page.waitForTimeout(33)
    }
    await page.keyboard.up(key)
  }
  const common = page.getByRole('group', { name: 'Filtrer par rareté' }).getByRole('button', { name: 'C', exact: true })
  await common.focus()
  await hold('Enter')
  await expect(common).toHaveAttribute('aria-pressed', 'true')
  await expect(tiles(page)).toHaveCount(1)
  expect(asked).toBe(1)
  await page.keyboard.press('Enter')
  await expect(common).toHaveAttribute('aria-pressed', 'false')

  const tab = (name: RegExp) => page.getByRole('tab', { name })
  await tab(/^Parcourir/).focus()
  await hold('ArrowRight')
  await expect(tab(/^Mes ventes/)).toBeFocused()
  await expect(page.getByText('Tu n\'as aucune vente en cours.', { exact: true })).toBeVisible()
  expect(asked).toBe(1)
  await page.keyboard.press('ArrowRight')
  await expect(tab(/^Mes enchères/)).toBeFocused()
})

test('« Mes ventes 1 / 5 », sa tuile et quatre emplacements libres ; « Mes enchères » : « En tête », « Surenchéri » en alerte, « Ta mise » ; solde réservé ; Parcourir marque mes mises', async ({ page, login }) => {
  const me = await login({ humanVerified: true, balance: 1000 })
  const rival = makePlayer({ balance: 1000, humanVerified: true })
  trash.uids.push(me.uid, rival.uid)
  const t = title()
  const { card, ids: [other, beaten] } = listAuctions(2, t)
  const own = sellCopy(me, card, 50)
  // En tête sur `other` (100) ; surenchéri sur `beaten` (100, puis 110 du rival : remboursé). 1000 − 100 − 100 + 100 = 900 disponibles.
  sql(`update wm.user_state set list_window_count = 0 where user_id = :'me';
select from wm.place_bid(:'me', :'other', 100) \\g /dev/null
select from wm.place_bid(:'me', :'beaten', 100) \\g /dev/null
select from wm.place_bid(:'rival', :'beaten', 110) \\g /dev/null`, { me: me.uid, rival: rival.uid, other, beaten })
  await page.goto('/marketplace')
  const tablist = page.getByRole('tablist', { name: 'Vues du marché' })
  // Solde (M6c) : disponibles · réservés (somme des mises en tête, lue dans « Mes enchères »).
  await expect(page.locator('main').getByText('900 W', { exact: true })).toBeVisible()
  await expect(page.locator('main').getByText('disponibles · 100 W réservés', { exact: true })).toBeVisible()
  // « Mes enchères » en alerte : un surenchéri, lu après le nombre.
  await expect(tablist.getByRole('tab', { name: 'Mes enchères 2 dont 1 où tu es surenchéri' })).toBeVisible()

  await tablist.getByRole('tab', { name: 'Mes ventes 1 / 5' }).click()
  await expect(tile(page, own)).toBeVisible()
  await expect(tiles(page)).toHaveCount(1)
  await expect(tile(page, own)).toContainText('Mise de départ')
  await expect(page.getByRole('region', { name: 'Ventes simultanées' })).toContainText('1 / 5 ventes en cours')
  // Emplacements libres (M6c) : quatre, vers /collection, hors des tuiles du contrat.
  const slots = page.getByRole('link', { name: /^Emplacement libre/ }).filter({ visible: true })
  await expect(slots).toHaveCount(4)
  await expect(slots.first()).toHaveAttribute('href', '/collection')

  await tablist.getByRole('tab', { name: 'Mes enchères 2' }).click()
  await expect(tablist.getByRole('tab', { name: 'Mes enchères 2' })).toHaveClass(ACTIVE)
  await expect(tiles(page)).toHaveCount(2)
  await expect(tile(page, other)).toContainText('En tête')
  await expect(tile(page, other)).toContainText('Ta mise : 100 wikibidous')
  await expect(tile(page, beaten)).toContainText('Surenchéri')
  await expect(tile(page, beaten)).toContainText('Ta mise : 100 wikibidous')
  // Contrat gardé sur les tuiles en cours (R§6.8).
  await expect(tiles(page).locator(':scope > a.card-frame.block.p-3')).toHaveCount(2)
  await expect(tiles(page).locator('a p.truncate')).toHaveText(Array(2).fill(/^Vendu par zz_/))

  // Parcourir : mes mises marquées sur les tuiles (fusion avec « Mes enchères »), pas ma propre vente.
  await tablist.getByRole('tab', { name: 'Parcourir' }).click()
  await searchAuctions(page, t)
  await expect(tiles(page)).toHaveCount(3)
  await expect(tile(page, other)).toContainText('En tête')
  await expect(tile(page, beaten)).toContainText('Surenchéri')
  await expect(tile(page, own)).not.toContainText(/En tête|Surenchéri/)
  await expect(tile(page, other)).not.toContainText('Ta mise')

  // Aucun prix n'a bougé : la relecture de Parcourir ne relit pas ?mine=1, lecture par joueur non cachée (M3-R14). Un passage attend sa
  // relecture de mes mises et lib/poll.ts n'en lance qu'un à la fois : la deuxième lecture de la liste prouve que la première est finie.
  const reads = { list: 0, mine: 0 }
  page.on('request', (r) => {
    const u = new URL(r.url())
    if (u.pathname !== '/api/marketplace') return
    if (u.searchParams.has('mine')) reads.mine++
    else if (u.searchParams.get('q') === t) reads.list++
  })
  await expect.poll(async () => {
    await comeBack(page)
    return reads.list
  }).toBeGreaterThanOrEqual(2)
  expect(reads.mine).toBe(0)

  // Surenchéri pendant la visite : le prix relu d'une de mes mises est monté, mes mises sont relues ; ruban, réservés et alerte suivent.
  sql(`select from wm.place_bid(:'rival', :'other', 120) \\g /dev/null`, { rival: rival.uid, other })
  // Liste en cache jusqu'à 3 s : relue jusqu'à ce que ruban et prix aient suivi.
  await rereadUntil(page, () => tile(page, other).innerText(), /Surenchéri[\s\S]*Mise actuelle\s+120/)
  expect(reads.mine).toBeGreaterThan(0)
  await expect(tile(page, other)).not.toContainText('En tête')
  await expect(tablist.getByRole('tab', { name: 'Mes enchères 2 dont 2 où tu es surenchéri' })).toBeVisible()
  await expect(page.locator('main').getByText('disponibles', { exact: true })).toBeVisible()

  // Ma mise plus fraîche que la liste en cache (M3-R11) : « Mes enchères » relit mes mises, puis Parcourir sert encore l'ancien prix (la
  // route tient lieu de cache). La tuile prend le prix de mes mises, « En tête » comme l'onglet, et la liste plus vieille ne les relit pas.
  sql(`select from wm.place_bid(:'me', :'other', 140) \\g /dev/null`, { me: me.uid, other })
  let stale = 0
  await page.route((u) => u.pathname === '/api/marketplace' && u.searchParams.get('q') === t, async (r) => {
    const res = await r.fetch()
    const body: { auctions: { id: string }[] } = await res.json()
    stale++
    await r.fulfill({ response: res, json: { ...body, auctions: body.auctions.map((a) => (a.id === other ? { ...a, current_bid: 120 } : a)) } })
  })
  await tablist.getByRole('tab', { name: /^Mes enchères 2/ }).click()
  await expect(tablist.getByRole('tab', { name: 'Mes enchères 2 dont 1 où tu es surenchéri' })).toBeVisible()
  const seen = { ...reads }
  await tablist.getByRole('tab', { name: 'Parcourir' }).click()
  await expect(tiles(page)).toHaveCount(3)
  expect(stale).toBeGreaterThan(0)
  await expect(tile(page, other)).toContainText(/En tête[\s\S]*Mise actuelle\s+140/, { useInnerText: true })
  await expect(tile(page, other)).not.toContainText('Surenchéri')
  await expect.poll(async () => {
    await comeBack(page)
    return reads.list
  }).toBeGreaterThanOrEqual(seen.list + 2)
  expect(reads.mine).toBe(seen.mine)
  await expect(tablist.getByRole('tab', { name: 'Mes enchères 2 dont 1 où tu es surenchéri' })).toBeVisible()
})

// Lecture de la liste en échec (règle 12) : Parcourir, puis un onglet du joueur. data-ready posé en échec ; « Réessayer » de nouveau en échec
// rend le focus au bouton revenu, puis réussi à la première enchère ou à l'état vide ; un 200 illisible de « ?mine=1 » ne vide pas les
// compteurs ni le quota.
for (const [label, reply] of FAILS) {
  test(`liste en échec (${label}) : message en alerte et « Réessayer », le focus au bouton revenu puis à l'enchère ; « Mes ventes » de même, compteurs gardés`, async ({ page, login }) => {
    trash.uids.push((await login()).uid)
    const t = title()
    const { ids: [id] } = listAuctions(1, t)
    // Deux échecs de suite sur la recherche du test : le dernier routeOnce posé répond le premier, puis l'autre.
    let fails = 0
    const fail = (r: Route) => {
      fails++
      return r.fulfill(reply)
    }
    const browse = (u: URL) => u.pathname === '/api/marketplace' && u.searchParams.get('q') === t
    await routeOnce(page, browse, fail)
    await routeOnce(page, browse, fail)
    await search(page, t)
    const list = page.locator('main [data-ready]').filter({ visible: true })
    await expect(list.getByRole('alert')).toHaveText('Les enchères n\'ont pas pu être chargées.')
    await expect(tiles(page)).toHaveCount(0)
    const retry = list.getByRole('button', { name: 'Réessayer' })
    await retry.click()
    await expect.poll(() => fails).toBe(2)
    await expect(list.getByRole('alert')).toHaveText('Les enchères n\'ont pas pu être chargées.')
    await expect(retry).toBeFocused()
    await retry.click()
    await expect(tile(page, id).locator(':scope > a')).toBeFocused()
    await expect(list.getByRole('alert')).toHaveCount(0)

    await routeOnce(page, (u) => u.pathname === '/api/marketplace' && u.searchParams.has('mine'), fail)
    const tablist = page.getByRole('tablist', { name: 'Vues du marché' })
    await tablist.getByRole('tab', { name: 'Mes ventes 0 / 5' }).click()
    await expect.poll(() => fails).toBe(3)
    await expect(list.getByRole('alert')).toHaveText('Les enchères n\'ont pas pu être chargées.')
    await expect(tablist.getByRole('tab', { name: 'Mes ventes 0 / 5' })).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('region', { name: 'Ventes simultanées' })).toContainText('0 / 5 ventes en cours')
    await list.getByRole('button', { name: 'Réessayer' }).click()
    await expect(page.getByText('Tu n\'as aucune vente en cours.', { exact: true })).toBeFocused()
    await expect(page.locator('body')).not.toBeFocused()
  })
}

test('O6 : « réservés » compte toutes mes mises en tête, au-delà des 50 dernières que « Mes enchères » lit (somme du serveur)', async ({ page, login }) => {
  const me = await login({ humanVerified: true, balance: 6000 })
  trash.uids.push(me.uid)
  const { ids } = listAuctions(51, title())
  // 100 sur chacune, dans l'ordre : la page 1 de « Mes enchères » (les 50 dernières mises) laisse la première de côté.
  sql(`\\o /dev/null
select format('select from wm.place_bid(%L, %L, 100)', :'me', id), format('update wm.user_state set bid_window_count = 0 where user_id = %L', :'me')
from unnest(string_to_array(:'ids', ',')::uuid[]) with ordinality x (id, o) order by o \\gexec
\\o`, { me: me.uid, ids: ids.join(',') })
  await page.goto('/marketplace')
  await expect(page.locator('main').getByText(formatW(900), { exact: true })).toBeVisible()
  await expect(page.locator('main').getByText(`disponibles · ${formatW(5100)} réservés`, { exact: true })).toBeVisible()
})

test('« Gagnées » : 50 tuiles puis 51, « Vendue pour 20 wikibidous », ruban « Gagnée » ; « Mes enchères 0 » : 50 lignes terminées puis 51 ; « Historique » en lignes : « Vendue » et l\'acheteur, « Retirée », « Invendue »', async ({ page, login }) => {
  const me = await login()
  const seller = makePlayer()
  trash.uids.push(me.uid, seller.uid)
  const card = cardOf(title())
  // Lignes réglées posées à la main : ni séquestre (enchères active seulement) ni mouvement d'argent (M3-26).
  const [cancelled, unsold, sold] = sql(`insert into public.auctions (seller_id, card_id, user_card_id, snapshot_rarity, base_amount, listing_base_amount,
  current_bid, current_bidder_id, bids_count, final_price, status, end_at, created_at, settled_at, winner_id)
select :'seller', :'card', gen_random_uuid(), 'C', 10, 10, 20, :'me', 1, 20, 'settled_sold', now() - make_interval(mins => g),
  now() - make_interval(mins => g + 60), now() - make_interval(mins => g), :'me'
from generate_series(1, 51) g;
insert into public.auction_bids (auction_id, bidder_id, amount, placed_at) select id, winner_id, 20, created_at from public.auctions where winner_id = :'me';
insert into public.auctions (seller_id, card_id, user_card_id, snapshot_rarity, base_amount, listing_base_amount, current_bid, current_bidder_id,
  bids_count, final_price, status, end_at, created_at, settled_at, winner_id)
values (:'me', :'card', gen_random_uuid(), 'C', 10, 10, null, null, 0, null, 'cancelled', now() + interval '1 hour', now() - interval '5 minutes', null, null),
  (:'me', :'card', gen_random_uuid(), 'C', 10, 10, null, null, 0, null, 'settled_unsold', now() - interval '10 minutes', now() - interval '70 minutes',
    now() - interval '10 minutes', null),
  (:'me', :'card', gen_random_uuid(), 'C', 10, 10, 30, :'seller', 1, 30, 'settled_sold', now() - interval '20 minutes', now() - interval '80 minutes',
    now() - interval '20 minutes', :'seller')
returning id`, { me: me.uid, seller: seller.uid, card }).split('\n')
  await page.goto('/marketplace')
  const tablist = page.getByRole('tablist', { name: 'Vues du marché' })
  await tablist.getByRole('tab', { name: 'Gagnées' }).click()
  await expect(tiles(page)).toHaveCount(50)
  await page.getByRole('button', { name: 'Charger la suite' }).click()
  await expect(tiles(page)).toHaveCount(51)
  await expect(page.getByRole('button', { name: 'Charger la suite' })).toHaveCount(0)
  await expect(tiles(page).first()).toContainText('Vendue pour 20 wikibidous')
  await expect(tiles(page).first()).toContainText('Gagnée')
  await expect(tiles(page).locator(':scope > a.card-frame.block.p-3')).toHaveCount(51)

  // « Mes enchères » ne compte que les en cours (aucune), et charge pourtant la suite des terminées.
  await tablist.getByRole('tab', { name: 'Mes enchères 0' }).click()
  await expect(tiles(page)).toHaveCount(50)
  await page.getByRole('button', { name: 'Charger la suite' }).click()
  await expect(tiles(page)).toHaveCount(51)
  await expect(page.getByRole('button', { name: 'Charger la suite' })).toHaveCount(0)

  // Historique en lignes (M6c) : chaque ligne garde son id et son a.card-frame du contrat (R§6.8), sans tuile ni compte à rebours.
  await tablist.getByRole('tab', { name: 'Historique 3' }).click()
  await expect(tiles(page)).toHaveCount(3)
  await expect(tiles(page).locator(':scope > a.card-frame.block.p-3')).toHaveCount(0)
  await expect(tiles(page).locator('time.text-amber-600')).toHaveCount(0)
  await expect(tile(page, sold).locator(':scope > a.card-frame')).toHaveAttribute('href', `/marketplace/${sold}`)
  await expect(page.getByRole('region', { name: 'Tes ventes terminées' })).toBeVisible()
  // Issue de chaque vente : une retirée ne ressemble plus à une invendue.
  await expect(tile(page, cancelled)).toContainText('Retirée')
  await expect(tile(page, cancelled)).not.toContainText('Invendue')
  await expect(tile(page, unsold)).toContainText('Invendue')
  await expect(tile(page, unsold)).toContainText('Personne n\'a misé : revenue dans ta collection')
  await expect(tile(page, sold)).toContainText('Vendue')
  await expect(tile(page, sold)).toContainText('30 wikibidous')
  await expect(tile(page, sold)).toContainText(`Achetée par ${seller.username}`)
})

test('quota atteint (5 / 5) : jauge pleine, « Limite de 5 enchères actives atteinte. », « Voir l\'abonnement » ouvre la boutique ; « Vendre une carte » inactif ; 360 px', async ({ page, login }) => {
  const me = await login({ humanVerified: true })
  trash.uids.push(me.uid)
  const card = cardOf(title())
  // Compteur de rafale remis à zéro après chaque mise en vente (listAuctions).
  for (let i = 0; i < 5; i++) {
    sellCopy(me, card)
    sql('update wm.user_state set list_window_count = 0 where user_id = :\'me\'', { me: me.uid })
  }
  await page.goto('/marketplace')
  const tablist = page.getByRole('tablist', { name: 'Vues du marché' })
  // Inactif (aria-disabled, règle 10) et décrit par la limite ; Entrée ne quitte pas la page.
  const sell = page.getByRole('link', { name: 'Vendre une carte' })
  await expect(sell).toHaveAttribute('aria-disabled', 'true')
  await expect(sell).toHaveAccessibleDescription('Limite de 5 enchères actives atteinte.')
  await sell.focus()
  await page.keyboard.press('Enter')
  await expect(sell).toBeFocused()
  await expect(page).toHaveURL(/\/marketplace$/)

  await tablist.getByRole('tab', { name: 'Mes ventes 5 / 5' }).click()
  await expect(tiles(page)).toHaveCount(5)
  const quota = page.getByRole('region', { name: 'Ventes simultanées' })
  await expect(quota).toContainText('5 / 5 ventes en cours')
  await expect(quota.locator('[data-quota-bar] > *')).toHaveCount(5)
  await expect(quota).toContainText('Limite de 5 enchères actives atteinte. Pour en lancer une autre, attends qu\'une vente se termine ou annule une vente sans mise.')
  await expect(page.getByRole('link', { name: /emplacements? libres?/i })).toHaveCount(0)
  const pro = quota.getByRole('button', { name: 'Voir l\'abonnement' })
  await pro.click()
  await expect(page.getByRole('dialog', { name: 'Boutique' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Boutique' })).toHaveCount(0)
  await expect(pro).toBeFocused()

  await page.setViewportSize({ width: 360, height: 800 })
  await noSideScroll(page)
  // Au téléphone, « Vendre » seul à l'écran, même nom.
  await expect(sell).toHaveText('Vendre une carte')
  expect(await sell.evaluate((e) => Math.min(e.getBoundingClientRect().width, e.getBoundingClientRect().height))).toBeGreaterThanOrEqual(44)
})

// Détail (Task 12) : une enchère d'une carte neuve, base 10, 1 h, mise en vente par `seller` (vérifié : M3-13).
function sellOne(seller: string, t = title()): { card: string; id: string } {
  const card = cardOf(t)
  return { card, id: sellCopy({ uid: seller }, card) }
}
const toastOf = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text })
const amountField = (page: Page) => page.getByRole('spinbutton', { name: 'Montant de la mise' })
const priceRow = (page: Page) => page.locator('main p').filter({ hasText: /^(Mise actuelle|Mise de départ)/ })
const side = (l: ReturnType<Page['locator']>) => l.evaluate((e) => Math.min(e.getBoundingClientRect().width, e.getBoundingClientRect().height))

test('détail : h1, mise préremplie à 10, « Miser » → toast, « Mise actuelle » 10, « En tête », pseudo dans l\'historique ; liste de souhaits ; cibles', async ({ page, login }) => {
  const me = await login({ balance: 100, humanVerified: true })
  const seller = makePlayer({ humanVerified: true })
  trash.uids.push(me.uid, seller.uid)
  const t = title()
  const { id } = sellOne(seller.uid, t)
  await page.goto(`/marketplace/${id}`)
  await expect(page.locator('main h1')).toHaveText(t)
  // M3-2 : la page de détail ne rend aucune tuile du contrat (une page /marketplace gardée par Activity resterait dans le document),
  // ni aucun id d'élément (aria-label et data-* seulement).
  await expect(page.locator('main').filter({ visible: true }).locator('[id^="marketplace-auction-"]')).toHaveCount(0)
  await expect(page.locator('main [id]')).toHaveCount(0)
  await expect(page.getByText(`Vendu par ${seller.username}`, { exact: true })).toBeVisible()
  // M6c (Task 13b) : pseudo du vendeur en lien vers son profil, rareté nommée ; KPI (« Aucune mise », échéance) ; solde et anti-snipe.
  await expect(page.getByRole('link', { name: seller.username, exact: true })).toHaveAttribute('href', `/profile/${encodeURIComponent(seller.username)}`)
  await expect(page.locator('main').getByText('Commune', { exact: true })).toBeVisible()
  await expect(priceRow(page)).toHaveText(/^Mise de départ\s*10\b/)
  await expect(priceRow(page).locator('xpath=following-sibling::p')).toHaveText('Aucune mise')
  await expect(page.locator('main p').filter({ hasText: /^fin à \d\d:\d\d$/ })).toBeVisible()
  // Durées de l'anti-snipe lues des règles de la boutique (Task 18, O3), valeurs de wm.config.
  await expect(page.locator('main').getByText('Une mise dans les 10 dernières secondes repousse la fin d\'une minute.', { exact: true })).toBeVisible()
  await expect(page.getByText('Ton solde\u00a0: 100\u202fW. 10\u202fW y seront réservés (il te restera 90\u202fW), puis rendus si quelqu\'un te surenchérit.', { exact: true })).toBeVisible()
  await expect(page.getByText('Minimum 10\u202fW\u00a0: la mise de départ.', { exact: true })).toBeVisible()
  // Le montant saisi change la réserve annoncée.
  await amountField(page).fill('25')
  await expect(page.getByText(/il te restera 75\sW/)).toBeVisible()
  await amountField(page).fill('10')
  const history = page.getByRole('region', { name: 'Historique des mises' })
  await expect(history.getByText('Aucune mise pour l\'instant', { exact: true })).toBeVisible()
  await expect(history.getByText('La première mise doit atteindre 10\u202fW.', { exact: true })).toBeVisible()
  await expect(amountField(page)).toHaveValue('10')
  const bid = page.getByRole('button', { name: 'Miser' })
  expect(await side(bid)).toBeGreaterThanOrEqual(44)
  expect(await side(amountField(page))).toBeGreaterThanOrEqual(44)

  await bid.click()
  await expect(toastOf(page, 'Mise de 10 wikibidous placée.')).toBeVisible()
  // « 1 mise » tout de suite : l'historique ne dit plus « Aucune mise » en attendant sa relecture (lectures jetées 2 s), ni ne montre une
  // liste vide (revue 1 de la Task 13b).
  await expect(history.getByText('Aucune mise pour l\'instant', { exact: true })).toHaveCount(0, { timeout: 1_000 })
  await expect(page.getByRole('list', { name: 'Historique des mises' })).toHaveCount(0, { timeout: 1_000 })
  await expect(priceRow(page)).toHaveText(/^Mise actuelle\s*10\b/)
  await expect(priceRow(page).locator('xpath=following-sibling::p')).toHaveText(/^1 mise\s*·\sdépart 10\sW$/)
  // Bandeau « Tu es en tête », « Miser » inactif (aria-disabled, règle 10), solde relu après la mise (useShop().reload()).
  await expect(page.getByText('Tu es en tête avec 10\u202fW, réservés sur ton solde. Ils te reviennent si quelqu\'un te surenchérit.', { exact: true })).toBeVisible()
  await expect(bid).toHaveAttribute('aria-disabled', 'true')
  await expect(page.getByText('Ton solde\u00a0: 90\u202fW. Une mise y est réservée, et rendue si quelqu\'un te surenchérit.', { exact: true })).toBeVisible()
  await expect(page.locator('main').getByText('En tête', { exact: true })).toBeVisible()
  // Le champ reprend le minimum suivant de la réponse : max(ceil(10 × 1,1), 11).
  await expect(amountField(page)).toHaveValue('11')
  // Lignes de l'historique : initiale, pseudo et « toi », date relative, « En tête » sur la plus haute, montant ; lien vers le profil.
  const rows = page.getByRole('list', { name: 'Historique des mises' }).getByRole('listitem')
  await expect(rows).toHaveText([new RegExp(`^.${me.username}toià l'instantEn tête10 wikibidous$`)])
  await expect(rows.getByRole('link')).toHaveAttribute('href', '/profile')
  await expect(history.locator('.panel-h small')).toHaveText('1 mise')
  expect(await side(rows.getByRole('link'))).toBeGreaterThanOrEqual(44)

  // Bouton bascule (APG) : le libellé reste « Liste de souhaits », l'état est dans aria-pressed.
  const wish = page.getByRole('button', { name: 'Liste de souhaits', exact: true })
  await expect(wish).toHaveAttribute('aria-pressed', 'false')
  expect(await side(wish)).toBeGreaterThanOrEqual(44)
  await wish.click()
  await expect(wish).toHaveAttribute('aria-pressed', 'true')
  await page.reload()
  await expect(wish).toHaveAttribute('aria-pressed', 'true')
})

test('mise trop basse : un autre joueur a misé 10 entre-temps → « Mise trop basse (minimum 11 wikibidous) », le champ prend 11', async ({ page, login }) => {
  const me = await login({ balance: 100, humanVerified: true })
  const seller = makePlayer({ humanVerified: true })
  const other = makePlayer({ balance: 100, humanVerified: true })
  trash.uids.push(me.uid, seller.uid, other.uid)
  const { id } = sellOne(seller.uid)
  await page.goto(`/marketplace/${id}`)
  await amountField(page).fill('10')
  sql(`select from wm.place_bid(:'o', :'id', 10) \\g /dev/null`, { o: other.uid, id })
  await page.getByRole('button', { name: 'Miser' }).click()
  await expect(page.locator('main').getByRole('alert')).toHaveText('Mise trop basse (minimum 11 wikibidous)')
  await expect(amountField(page)).toHaveValue('11')
  // M6c (Task 13b, état trop-bas) : le champ en erreur tant que le refus tient.
  await expect(amountField(page)).toHaveAttribute('aria-invalid', 'true')
  // Relu une fois le cache périmé : la mise de l'autre s'affiche, et le refus qu'elle explique reste (même minimum).
  await expect(priceRow(page)).toHaveText(/^Mise actuelle\s*10\b/)
  await expect(page.locator('main').getByRole('alert')).toHaveText('Mise trop basse (minimum 11 wikibidous)')
})

// M6c (Task 13b) : « Miser » inactif en tête (aria-disabled et garde, règle 10) au lieu du refus 409 « Tu es déjà en tête » du serveur.
// Mise forte (60 sur 100) : surenchéri, la mise m'est rendue ; le solde est relu avant de bloquer sur un manque (revue 0 de la Task 13b,
// Important 1), donc « Miser » est rendu et la surenchère part.
test('en tête : « Miser » inactif, ni clic ni Entrée n\'envoient ; la surenchère d\'un autre arrive par le polling → bandeau « Surenchéri », solde relu, « Miser » rendu et la re-mise part', async ({ page, login }) => {
  // Jusqu'à 12 s d'attente du polling (plus bas).
  test.setTimeout(60_000)
  const me = await login({ balance: 100, humanVerified: true })
  const seller = makePlayer({ humanVerified: true })
  const other = makePlayer({ balance: 100, humanVerified: true })
  trash.uids.push(me.uid, seller.uid, other.uid)
  const { id } = sellOne(seller.uid)
  sql(`select from wm.place_bid(:'me', :'id', 60) \\g /dev/null`, { me: me.uid, id })
  const bids: string[] = []
  page.on('request', (r) => { if (new URL(r.url()).pathname === `/api/marketplace/${id}/bid`) bids.push(r.method()) })
  await page.goto(`/marketplace/${id}`)
  const lead = page.getByText('Tu es en tête avec 60\u202fW, réservés sur ton solde. Ils te reviennent si quelqu\'un te surenchérit.', { exact: true })
  await expect(lead).toBeVisible()
  const bid = page.getByRole('button', { name: 'Miser' })
  await expect(bid).toHaveAttribute('aria-disabled', 'true')
  await expect(page.getByText('Tu es déjà en tête\u00a0: inutile de surenchérir sur ta propre mise. Les autres doivent miser 66\u202fW au moins.', { exact: true })).toBeVisible()
  // En tête, le minimum (66) au-delà du solde (40) n'est pas un manque : ni « Il te manque », ni champ en erreur.
  await expect(page.getByText('Ton solde\u00a0: 40\u202fW. Une mise y est réservée, et rendue si quelqu\'un te surenchérit.', { exact: true })).toBeVisible()
  await expect(page.getByText(/^Il te manque/)).toHaveCount(0)
  await expect(amountField(page)).not.toHaveAttribute('aria-invalid')
  // force : Playwright attend qu'un bouton aria-disabled redevienne actif ; le clic part quand même, la garde le retient.
  await bid.click({ force: true })
  await amountField(page).press('Enter')
  const alert = page.locator('main').getByRole('alert')
  await expect(alert).toHaveCount(0)

  sql(`select from wm.place_bid(:'o', :'id', 66) \\g /dev/null`, { o: other.uid, id })
  // Le polling seul (premier passage à 2 s, puis 10 s : fin à 1 h ; détail servi périmé jusqu'à 2 s), jamais rereadUntil : son
  // visibilitychange relirait aussi la boutique (ShopProvider, retour au premier plan) et masquerait la relecture du solde sur un manque
  // (revue 1 de la Task 13b).
  await expect(priceRow(page)).toHaveText(/^Mise actuelle\s*66\b/, { timeout: 20_000 })
  await expect(lead).toHaveCount(0)
  await expect(page.locator('main p').filter({ hasText: new RegExp(`^Tu as été surenchéri\\. ${other.username} a misé 66\\sW à l'instant\\. Tes 60\\sW te sont rendus\\.$`) })).toBeVisible()
  // Mes 60 W rendus : le solde relu (100) couvre le nouveau minimum (73), rien ne bloque.
  await expect(amountField(page)).toHaveValue('73')
  await expect(page.getByText('Ton solde\u00a0: 100\u202fW. 73\u202fW y seront réservés (il te restera 27\u202fW), puis rendus si quelqu\'un te surenchérit.', { exact: true })).toBeVisible()
  await expect(page.getByText(/^Il te manque/)).toHaveCount(0)
  await expect(amountField(page)).not.toHaveAttribute('aria-invalid')
  await expect(bid).not.toHaveAttribute('aria-disabled')
  // La plus haute mise, celle de l'autre, porte « En tête » ; la mienne non.
  const rows = page.getByRole('list', { name: 'Historique des mises' }).getByRole('listitem')
  await expect(rows).toHaveText([new RegExp(`^.${other.username}à l'instantEn tête66 wikibidous$`), new RegExp(`^.${me.username}toià l'instant60 wikibidous$`)])
  await expect(alert).toHaveCount(0)
  // Aucune mise partie du clic ni d'Entrée en tête (relevé après le passage du polling).
  expect(bids).toEqual([])
  // La surenchère part.
  await bid.click()
  await expect(toastOf(page, 'Mise de 73 wikibidous placée.')).toBeVisible()
  expect(bids).toEqual(['POST'])
  // « En tête » suit la mise actuelle (73) : sur aucune ligne tant que l'historique n'est pas relu (lectures jetées 2 s), puis sur la mienne.
  await expect(rows.filter({ hasText: 'En tête' })).toHaveCount(0, { timeout: 1_000 })
  await expect(rows.first()).toHaveText(new RegExp(`^.${me.username}toià l'instantEn tête73 wikibidous$`))
})

test('surenchéri avec un solde large : ma mise rendue, le solde de la note et de la coquille est relu sans que rien ne manque', async ({ page, login }) => {
  // Jusqu'à 12 s d'attente du polling, seul (rereadUntil relirait aussi la boutique).
  test.setTimeout(60_000)
  const me = await login({ balance: 1000, humanVerified: true })
  const seller = makePlayer({ humanVerified: true })
  const other = makePlayer({ balance: 100, humanVerified: true })
  trash.uids.push(me.uid, seller.uid, other.uid)
  const { id } = sellOne(seller.uid)
  sql(`select from wm.place_bid(:'me', :'id', 60) \\g /dev/null`, { me: me.uid, id })
  await page.goto(`/marketplace/${id}`)
  await expect(page.getByText(/^Ton solde\s: 940\sW\./)).toBeVisible()
  sql(`select from wm.place_bid(:'o', :'id', 66) \\g /dev/null`, { o: other.uid, id })
  await expect(page.getByText(/^Ton solde\s: 1\s000\sW\. 73\sW y seront réservés/)).toBeVisible({ timeout: 25_000 })
  await expect(balance(page)).toContainText(formatInt(1000))
})

test('surenchéri vu de « Parcourir » : les réservés et le solde de l\'en-tête changent ensemble', async ({ page, login }) => {
  test.setTimeout(60_000)
  const me = await login({ balance: 1000, humanVerified: true })
  const rival = makePlayer({ balance: 1000, humanVerified: true })
  trash.uids.push(me.uid, rival.uid)
  const t = title()
  const { ids: [id] } = listAuctions(1, t)
  sql(`select from wm.place_bid(:'me', :'id', 600) \\g /dev/null`, { me: me.uid, id })
  await search(page, t)
  await expect(page.getByText('disponibles · 600 W réservés', { exact: true })).toBeVisible()
  await expect(page.locator('main').getByText('400 W', { exact: true })).toBeVisible()
  sql(`select from wm.place_bid(:'rival', :'id', 700) \\g /dev/null`, { rival: rival.uid, id })
  await expect(page.locator('main').getByText(formatW(1000), { exact: true })).toBeVisible({ timeout: 40_000 })
  await expect(page.getByText('disponibles', { exact: true })).toBeVisible()
})

for (const [label, reply] of FAILS) {
  test(`détail : une relecture en échec (${label}) garde l'enchère, le montant tapé et le focus ; la première en échec se dit et se relit`, async ({ page, login }) => {
    const me = await login({ balance: 1000, humanVerified: true })
    const seller = makePlayer({ humanVerified: true })
    trash.uids.push(me.uid, seller.uid)
    const { id } = sellOne(seller.uid)
    const isDetail = (u: URL) => u.pathname === `/api/marketplace/${id}`
    await routeOnce(page, isDetail, (r) => r.fulfill(reply))
    await page.goto(`/marketplace/${id}`)
    await expect(page.locator('main').getByRole('alert')).toHaveText('L\'enchère n\'a pas pu être chargée.')
    await amountField(page).fill('77')
    let failed = 0
    await page.route(isDetail, (r) => { failed++; return r.fulfill(reply) })
    await comeBack(page)
    await expect.poll(() => failed).toBeGreaterThan(0)
    await rendered(page)
    await expect(amountField(page)).toHaveValue('77')
    await expect(amountField(page)).toBeFocused()
  })
}

test('solde insuffisant : « Il te manque n W pour miser m W. », « Boutique » ouvre la boutique, « Miser » inactif ; un montant à portée le rend ; ma mise rendue ailleurs, « Miser » relit le solde', async ({ page, login }) => {
  // 64 W, dont 60 misés sur une autre enchère : 4 W de solde ici.
  const me = await login({ balance: 64, humanVerified: true })
  const seller = makePlayer({ humanVerified: true })
  const other = makePlayer({ balance: 100, humanVerified: true })
  trash.uids.push(me.uid, seller.uid, other.uid)
  const { id } = sellOne(seller.uid)
  const elsewhere = sellOne(seller.uid).id
  sql(`select from wm.place_bid(:'me', :'id', 60) \\g /dev/null`, { me: me.uid, id: elsewhere })
  const bids: string[] = []
  page.on('request', (r) => { if (new URL(r.url()).pathname === `/api/marketplace/${id}/bid`) bids.push(r.method()) })
  await page.goto(`/marketplace/${id}`)
  await expect(page.getByText('Il te manque 6\u202fW pour miser 10\u202fW.', { exact: true })).toBeVisible()
  await expect(amountField(page)).toHaveAttribute('aria-invalid', 'true')
  const bid = page.getByRole('button', { name: 'Miser' })
  await expect(bid).toHaveAttribute('aria-disabled', 'true')
  await bid.click({ force: true })
  await expect(page.getByText('Ton solde\u00a0: 4\u202fW. Une mise y est réservée, et rendue si quelqu\'un te surenchérit.', { exact: true })).toBeVisible()
  const opener = page.getByRole('button', { name: 'Boutique', exact: true })
  expect(await side(opener)).toBeGreaterThanOrEqual(44)
  await opener.click()
  await expect(shop(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(opener).toBeFocused()
  // Sous le solde, le montant ne bloque plus rien : le serveur reste juge (bid_too_low).
  await amountField(page).fill('3')
  await expect(page.getByText(/^Il te manque/)).toHaveCount(0)
  await expect(bid).not.toHaveAttribute('aria-disabled')
  await expect(page.getByText(/il te restera 1\sW/)).toBeVisible()
  expect(bids).toEqual([])

  // Revue 1 de la Task 13b : le manque revient (une relecture, toujours 4 W), puis je suis surenchéri ailleurs (mes 60 W rendus). Le manque
  // déjà affiché ne relit plus rien seul ; un appui sur « Miser » relit le solde, sans rien envoyer, et le rend.
  const shopRead = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/shop')
  await amountField(page).fill('10')
  await shopRead
  await expect(page.getByText('Il te manque 6\u202fW pour miser 10\u202fW.', { exact: true })).toBeVisible()
  sql(`select from wm.place_bid(:'o', :'id', 66) \\g /dev/null`, { o: other.uid, id: elsewhere })
  await bid.click({ force: true })
  await expect(page.getByText('Ton solde\u00a0: 64\u202fW. 10\u202fW y seront réservés (il te restera 54\u202fW), puis rendus si quelqu\'un te surenchérit.', { exact: true })).toBeVisible()
  await expect(page.getByText(/^Il te manque/)).toHaveCount(0)
  await expect(bid).not.toHaveAttribute('aria-disabled')
  expect(bids).toEqual([])
})

test('réponse d\'une mise perdue, puis un autre montant : clé neuve, le nouveau montant est placé (aucune réponse rejouée)', async ({ page, login }) => {
  const me = await login({ balance: 100, humanVerified: true })
  const seller = makePlayer({ humanVerified: true })
  const other = makePlayer({ balance: 100, humanVerified: true })
  trash.uids.push(me.uid, seller.uid, other.uid)
  const { id } = sellOne(seller.uid)
  const keys: string[] = []
  await page.route(`**/api/marketplace/${id}/bid`, async (route) => {
    keys.push(route.request().headers()['idempotency-key'])
    if (keys.length > 1) return route.continue()
    // La première mise atteint le serveur et y est validée ; sa réponse est perdue.
    await route.fetch()
    await route.abort()
  })
  await page.goto(`/marketplace/${id}`)
  await page.getByRole('button', { name: 'Miser' }).click()
  await expect(page.locator('main').getByRole('alert'))
    .toHaveText('La mise n\'a pas été confirmée : elle a peut-être été placée. L\'enchère se met à jour.')
  // Surenchère d'un autre joueur (11) : le minimum suivant passe à 13.
  sql(`select from wm.place_bid(:'o', :'id', 11) \\g /dev/null`, { o: other.uid, id })
  await amountField(page).fill('13')
  await page.getByRole('button', { name: 'Miser' }).click()
  await expect(toastOf(page, 'Mise de 13 wikibidous placée.')).toBeVisible()
  expect(keys).toHaveLength(2)
  expect(keys[1]).not.toBe(keys[0])
  expect(sql(`select current_bid || ' ' || (current_bidder_id = :'me') from public.auctions where id = :'id'`, { me: me.uid, id })).toBe('13 true')
})

test('clavier : focus sur « Montant de la mise », saisie, Entrée → mise placée, sans souris', async ({ page, login }) => {
  const me = await login({ balance: 100, humanVerified: true })
  const seller = makePlayer({ humanVerified: true })
  trash.uids.push(me.uid, seller.uid)
  const { id } = sellOne(seller.uid)
  await page.goto(`/marketplace/${id}`)
  await amountField(page).focus()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type('12')
  await page.keyboard.press('Enter')
  await expect(toastOf(page, 'Mise de 12 wikibidous placée.')).toBeVisible()
  await expect(priceRow(page)).toHaveText(/^Mise actuelle\s*12\b/)
})

test('joueur non vérifié : « Miser » → 403 → /api/human-check → une seule relance, clé neuve (P27) → toast', async ({ page, login }) => {
  const me = await login({ balance: 100 })
  const seller = makePlayer({ humanVerified: true })
  trash.uids.push(me.uid, seller.uid)
  const { id } = sellOne(seller.uid)
  await page.goto(`/marketplace/${id}`)
  const seen: string[] = []
  const keys: string[] = []
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname
    if (path !== `/api/marketplace/${id}/bid` && path !== '/api/human-check') return
    seen.push(`${r.method()} ${path}`)
    if (path.endsWith('/bid')) keys.push(r.headers()['idempotency-key'])
  })
  // M6c (Task 13b, état verification) : /api/human-check retenu le temps de lire le bandeau et « Miser » inactif.
  let release!: () => void
  const held = new Promise<void>((r) => { release = r })
  await routeOnce(page, '**/api/human-check', async (route) => {
    await held
    await route.fallback()
  })
  // Région du bandeau dans l'arbre d'accessibilité avant lui (jamais display: none) : son arrivée est annoncée (MDN, régions live). Comptée
  // une fois « Miser » rendu : le chargement de la page est lui aussi une région status.
  const bid = page.getByRole('button', { name: 'Miser' })
  await expect(bid).toBeVisible()
  const region = page.locator('main').getByRole('status')
  await expect(region).toHaveCount(1)
  await bid.click()
  await expect(region).toHaveText('Vérification anti-bot requise. Tes mises, tes mises en vente et tes paquets sont en pause le temps du contrôle.')
  await expect(page.getByText('Vérification anti-bot requise. Tes mises, tes mises en vente et tes paquets sont en pause le temps du contrôle.', { exact: true })).toBeVisible()
  await expect(page.getByText('Les mises reprennent dès que la vérification est passée.', { exact: true })).toBeVisible()
  await expect(bid).toHaveAttribute('aria-disabled', 'true')
  release()
  await expect(toastOf(page, 'Mise de 10 wikibidous placée.')).toBeVisible()
  await expect(page.getByText(/^Vérification anti-bot requise/)).toHaveCount(0)
  expect(seen).toEqual([`POST /api/marketplace/${id}/bid`, 'POST /api/human-check', `POST /api/marketplace/${id}/bid`])
  expect(keys[0]).toBeTruthy()
  expect(keys[1]).not.toBe(keys[0])
})

test('vendeur sans mise : pas de champ de mise ni de baisse avant la moitié ; « Retirer » → toast, puis /marketplace', async ({ page, login }) => {
  const me = await login({ balance: 100, humanVerified: true })
  trash.uids.push(me.uid)
  const { id } = sellOne(me.uid)
  await page.goto(`/marketplace/${id}`)
  const cancel = page.getByRole('button', { name: 'Retirer', exact: true })
  await expect(cancel).toBeVisible()
  await expect(amountField(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Miser' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Baisser le prix' })).toHaveCount(0)
  // M6c (Task 13b) : bandeau du vendeur, « Mise en vente par toi », heure de la baisse possible (mi-durée), règle du retrait ; la bascule
  // « Liste de souhaits » reste (aucune fonction ne disparaît).
  await expect(page.getByText('C\'est ta vente. Tu ne peux pas miser dessus.', { exact: true })).toBeVisible()
  await expect(page.getByText('Mise en vente par toi', { exact: true })).toBeVisible()
  await expect(page.locator('main p').filter({ hasText: /^Possible à partir de \d\d:\d\d, à la moitié de la durée\.$/ })).toBeVisible()
  await expect(page.locator('main p').filter({ hasText: /^Possible tant que personne n'a misé\s: Zz marché e2e .+ revient dans ta collection\.$/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Liste de souhaits', exact: true })).toBeVisible()
  await cancel.click()
  await expect(toastOf(page, 'Enchère retirée : la carte est revenue dans ta collection.')).toBeVisible()
  await expect(page).toHaveURL(/\/marketplace$/)
})

test('vendeur, une mise arrivée entre-temps : « Retirer » → refus affiché tout de suite et bouton libéré, même si la relecture ne répond pas', async ({ page, login }) => {
  const me = await login({ balance: 100, humanVerified: true })
  const bidder = makePlayer({ balance: 100, humanVerified: true })
  trash.uids.push(me.uid, bidder.uid)
  const { id } = sellOne(me.uid)
  // Première lecture servie ; les suivantes (relecture du refus, polling) restent sans réponse, comme un serveur saturé.
  let served = false
  await page.route(`**/api/marketplace/${id}`, (route) => {
    if (route.request().method() !== 'GET') return route.fallback()
    if (served) return
    served = true
    return route.fallback()
  })
  await page.goto(`/marketplace/${id}`)
  const cancel = page.getByRole('button', { name: 'Retirer', exact: true })
  await expect(cancel).toBeVisible()
  sql(`select from wm.place_bid(:'b', :'id', 10) \\g /dev/null`, { b: bidder.uid, id })
  await cancel.click()
  await expect(page.locator('main').getByRole('alert')).toHaveText('Une enchère en cours ne peut pas être retirée')
  await expect(cancel).not.toHaveAttribute('aria-disabled')
})

test('vendeur, une mise arrivée entre-temps : « Retirer » au clavier → refus relu, le bouton disparaît, le focus passe au prix (jamais sur body)', async ({ page, login }) => {
  const me = await login({ balance: 100, humanVerified: true })
  const bidder = makePlayer({ balance: 100, humanVerified: true })
  trash.uids.push(me.uid, bidder.uid)
  const { id } = sellOne(me.uid)
  await page.goto(`/marketplace/${id}`)
  const cancel = page.getByRole('button', { name: 'Retirer', exact: true })
  await cancel.focus()
  sql(`select from wm.place_bid(:'b', :'id', 10) \\g /dev/null`, { b: bidder.uid, id })
  // Détail partagé en cache (1 s, servi 2 s au plus) : attendu frais, pour que la relecture qui suit le refus voie la mise.
  await expect.poll(async () => (await (await page.request.get(`/api/marketplace/${id}`)).json()).auction.current_bid).toBe(10)
  await page.keyboard.press('Enter')
  await expect(page.locator('main').getByRole('alert')).toHaveText('Une enchère en cours ne peut pas être retirée')
  await expect(cancel).toHaveCount(0)
  await expect(priceRow(page).locator('..')).toBeFocused()
  // M6c (Task 13b, état v1) : la gestion dit pourquoi, sans bouton (P25).
  await expect(page.getByText('Une enchère en cours ne peut pas être retirée\u00a0: quelqu\'un a déjà misé.', { exact: true })).toBeVisible()
  await expect(page.getByText('Impossible\u00a0: il y a déjà des mises.', { exact: true })).toBeVisible()
})

test('vendeur, moitié de la durée passée : « Baisser le prix », « Nouveau prix » 5 proposé, 1 saisi, « Valider » → « Prix baissé à 1 wikibidou »', async ({ page, login }) => {
  const me = await login({ balance: 100, humanVerified: true })
  trash.uids.push(me.uid)
  const { id } = sellOne(me.uid)
  // L'UI compte la moitié sur end_at − created_at ; le serveur sur la durée du séquestre (60 min) : 31 min passées pour les deux.
  sql(`update public.auctions set created_at = created_at - interval '31 minutes', end_at = end_at - interval '31 minutes' where id = :'id'`, { id })
  await page.goto(`/marketplace/${id}`)
  await page.getByRole('button', { name: 'Baisser le prix' }).click()
  const price = page.getByRole('spinbutton', { name: 'Nouveau prix' })
  await expect(price).toHaveValue('5')
  await price.fill('1')
  await page.getByRole('button', { name: 'Valider' }).click()
  await expect(toastText(page, 'Prix baissé à 1 wikibidou')).toBeVisible()
  await expect(priceRow(page)).toHaveText(/^Mise de départ\s*1 wikibidou\b/)
  await expect(page.getByRole('button', { name: 'Baisser le prix' })).toHaveCount(0)
  // Le bouton pressé disparaît : le focus passe à « Retirer », jamais sur body.
  await expect(page.getByRole('button', { name: 'Retirer', exact: true })).toBeFocused()
})

test('« Finaliser la vente » à l\'échéance, par l\'horloge et sans règlement paresseux : POST /settle → « Remportée »', async ({ page, login }) => {
  const me = await login({ balance: 100, humanVerified: true })
  const seller = makePlayer({ humanVerified: true })
  trash.uids.push(me.uid, seller.uid)
  const { id } = sellOne(seller.uid)
  sql(`select from wm.place_bid(:'me', :'id', 10) \\g /dev/null`, { me: me.uid, id })
  // Première lecture : la vraie, échéance posée à 4 s dans son corps et dans la base (corps seul : sa Date ferait reculer serverNow()).
  // Les suivantes restent sans réponse : aucune ne règle l'enchère ni ne rend la page, « Finaliser » ne peut venir que de l'horloge.
  let end: string | undefined
  await page.route(`**/api/marketplace/${id}`, async (route) => {
    if (end) return
    end = new Date(Date.now() + 4_000).toISOString()
    const body = await (await route.fetch()).json()
    sql(`update public.auctions set end_at = :'end' where id = :'id'`, { end, id })
    body.auction.end_at = end
    await route.fulfill({ json: body })
  })
  await page.goto(`/marketplace/${id}`)
  await expect(page.locator('main').getByText('En tête', { exact: true })).toBeVisible()
  const settle = page.getByRole('button', { name: 'Finaliser la vente' })
  await expect(settle).toBeVisible({ timeout: 10_000 })
  expect(sql(`select status from public.auctions where id = :'id'`, { id })).toBe('active')
  const settled = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/marketplace/${id}/settle`)
  await settle.click()
  expect((await settled).status()).toBe(200)
  await expect(page.locator('main').getByText('Remportée', { exact: true })).toBeVisible()
  await expect(page.getByText('Vendue pour 10 wikibidous', { exact: true })).toBeVisible()
  await expect(settle).toHaveCount(0)
})

test('vendeur à 360 px : un titre d\'un seul mot de 46 lettres ne déborde ni dans « Retirer la vente », ni dans la fiche', async ({ page, login }) => {
  const me = await login({ humanVerified: true })
  trash.uids.push(me.uid)
  const t = `Zz${'anticonstitutionnelle'.repeat(2)}${randomUUID().slice(-2)}`
  const { card, id } = sellOne(me.uid, t)
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto(`/marketplace/${id}`)
  await expect(page.getByText(`Possible tant que personne n'a misé : ${t} revient dans ta collection.`)).toBeVisible()
  await noSideScroll(page)
  sql(`select from wm.grant_copy(:'u', :'card', false) \\g /dev/null`, { u: me.uid, card })
  const dialog = await openCopy(page, t)
  await expect(dialog.getByRole('heading', { level: 2, name: t })).toBeVisible()
  expect(await dialog.evaluate((e) => [e, ...e.querySelectorAll('*')].filter((x) => x.scrollWidth > x.clientWidth && /auto|scroll/.test(getComputedStyle(x).overflowX)
    && x.getAttribute('role') !== 'tablist').length)).toBe(0)
})

test('détail à 360 px : un titre d\'un seul long mot passe à la ligne, ni la page ni main ne défilent en largeur', async ({ page, login }) => {
  trash.uids.push((await login()).uid)
  const seller = makePlayer({ humanVerified: true })
  trash.uids.push(seller.uid)
  // Un mot de 31 caractères en Rubik gras de 24 px, bien plus large que les ≈ 184 px laissés au titre à côté des deux boutons ronds.
  const t = `Zzélectromagnétisme${randomUUID().slice(-12)}`
  const { id } = sellOne(seller.uid, t)
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto(`/marketplace/${id}`)
  await expect(page.locator('main h1')).toHaveText(t)
  await noSideScroll(page)
  // M6c (Task 13b) : au téléphone, la carte réduite s'ouvre en grand dans une feuille ; fermeture nommée, focus rendu.
  const zoom = page.getByRole('button', { name: `Voir ${t} en grand` })
  expect(await side(zoom)).toBeGreaterThanOrEqual(44)
  await zoom.click()
  const sheet = page.getByRole('dialog', { name: t })
  await expect(sheet.locator('div[class*="glow-"] h3')).toHaveText(t)
  await expect(sheet.locator('div[class*="glow-"]')).toHaveClass(/\bw-72 h-\[420px\]/)
  await noSideScroll(page)
  await sheet.getByRole('button', { name: 'Fermer la carte' }).click()
  await expect(sheet).toHaveCount(0)
  await expect(zoom).toBeFocused()
  // Au bureau, la grande carte est dans la page : pas de bouton d'agrandissement.
  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(zoom).toBeHidden()
  await expect(page.locator('main div[class*="glow-"]').filter({ visible: true })).toHaveClass(/\bw-72 h-\[420px\]/)
})

test('enchère inconnue → « Auction not found » et « Retour au marché »', async ({ page, login }) => {
  trash.uids.push((await login()).uid)
  await page.goto(`/marketplace/${randomUUID()}`)
  await expect(page.getByText('Auction not found', { exact: true })).toBeVisible()
  await expect(page.getByText('Elle a peut-être été retirée par son vendeur.', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Retour au marché' }).click()
  await expect(page).toHaveURL(/\/marketplace$/)
})

test('« Analyse du marché » : résumé pour tous ; joueur gratuit → « Fonction réservée aux membres Pro » ; un Pro voit les ventes', async ({ page, login }) => {
  const free = await login()
  const seller = makePlayer({ humanVerified: true })
  trash.uids.push(free.uid, seller.uid)
  const { card, id } = sellOne(seller.uid)
  // Une vente réglée posée à la main avant toute lecture du résumé (caché 60 s) : ni séquestre ni argent (M3-26).
  sql(`insert into public.auctions (seller_id, card_id, user_card_id, snapshot_rarity, base_amount, listing_base_amount, current_bid,
  current_bidder_id, bids_count, final_price, status, end_at, created_at, settled_at, winner_id)
values (:'s', :'card', gen_random_uuid(), 'C', 10, 10, 12, :'w', 1, 12, 'settled_sold', now() - interval '1 hour', now() - interval '2 hours',
  now() - interval '1 hour', :'w')`, { s: seller.uid, card, w: free.uid })
  const open = async () => {
    await page.goto(`/marketplace/${id}`)
    await page.getByRole('button', { name: 'Analyse du marché' }).click()
    return page.getByRole('dialog', { name: 'Analyse du marché' })
  }
  let dialog = await open()
  await expect(dialog.getByText('Marché · Commune : 12 wikibidous (1 vente)', { exact: true })).toBeVisible()
  await expect(dialog.getByText('Fonction réservée aux membres Pro', { exact: true })).toBeVisible()

  trash.uids.push((await login({ pro: true })).uid)
  dialog = await open()
  await expect(dialog.getByRole('list', { name: 'Ventes récentes' }).getByRole('listitem')).toHaveText([/^Commune · 12 wikibidous · /])
  await expect(dialog.getByText('Fonction réservée aux membres Pro', { exact: true })).toHaveCount(0)
  // Règle 3 : fermeture nommée « Fermer l'analyse du marché » (plus de « Fermer » nu), focus rendu au bouton d'ouverture.
  await expect(dialog.getByRole('button', { name: 'Fermer', exact: true })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Fermer l\'analyse du marché' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Analyse du marché' })).toBeFocused()
})

test('O6 : avatars du vendeur (tuile, détail) et des miseurs (historique des mises), décoratifs ; l\'initiale sans image', async ({ page, login }) => {
  const me = await login({ balance: 100, humanVerified: true })
  const seller = makePlayer({ humanVerified: true })
  const rival = makePlayer({ balance: 100, humanVerified: true })
  trash.uids.push(me.uid, seller.uid, rival.uid)
  // Images en data: (aucune requête vers Commons) ; une par joueur, distinctes ; moi sans avatar.
  const avatar = (n: string) => `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' id='${n}'/%3E`
  sql(`update public.profiles set avatar_url = case when id = :'s' then :'a' else :'b' end where id in (:'s', :'r')`,
    { s: seller.uid, r: rival.uid, a: avatar('vendeur'), b: avatar('rival') })
  const t = title()
  const { id } = sellOne(seller.uid, t)
  sql(`select from wm.place_bid(:'me', :'id', 10) \\g /dev/null
select from wm.place_bid(:'r', :'id', 11) \\g /dev/null`, { me: me.uid, r: rival.uid, id })
  await search(page, t)
  await expect(tile(page, id).locator(`img[src="${avatar('vendeur')}"][alt=""]`)).toHaveCount(1)
  await expect(tile(page, id).locator('a p.truncate')).toHaveText(/^Vendu par /)

  await page.goto(`/marketplace/${id}`)
  await expect(page.locator(`main img[src="${avatar('vendeur')}"][alt=""]`).filter({ visible: true })).toHaveCount(1)
  const bids = page.getByRole('list', { name: 'Historique des mises' }).getByRole('listitem')
  await expect(bids).toHaveCount(2)
  await expect(bids.nth(0).locator(`img[src="${avatar('rival')}"][alt=""]`)).toHaveCount(1)
  await expect(bids.nth(1)).toContainText(me.username)
  await expect(bids.nth(1).locator('img')).toHaveCount(0)
})

test('liste affichée : le prefetch des tuiles ne lit ni ne règle aucune enchère, même échue ; après le clic, une seule lecture', async ({ page, login }) => {
  trash.uids.push((await login()).uid)
  const seller = makePlayer({ humanVerified: true })
  const bidder = makePlayer({ balance: 100, humanVerified: true })
  trash.uids.push(seller.uid, bidder.uid)
  const t = title()
  const { card, id } = sellOne(seller.uid, t)
  // Échue avec une mise, pas encore réglée (aucun cron au banc) : un auction_detail côté serveur pendant un prefetch la réglerait.
  const due = sellCopy(seller, card)
  sql(`select from wm.place_bid(:'b', :'id', 10) \\g /dev/null
update public.auctions set end_at = now() - interval '1 minute' where id = :'id'`, { b: bidder.uid, id: due })
  // Lectures du détail de toute enchère, et adresses prefetchées.
  const reads: string[] = []
  const prefetched: string[] = []
  const pending = new Set<Request>()
  let last = 0
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname
    if (/^\/api\/marketplace\/[0-9a-f-]{36}$/.test(path)) reads.push(`${r.method()} ${path}`)
    if (!path.startsWith('/marketplace/') || !r.headers()['next-router-prefetch']) return
    prefetched.push(path)
    pending.add(r)
    last = Date.now()
  })
  // Next apprend la route d'une seule adresse, puis ne prefetch plus forcément les suivantes, survol compris (1 fois sur 12 mesurée) :
  // les prefetchs des tuiles des autres workers sont coupés, pour que l'adresse de l'enchère échue soit toujours demandée.
  await page.route('**/marketplace/*', (route) => {
    const path = new URL(route.request().url()).pathname
    const ours = path === `/marketplace/${due}` || path === `/marketplace/${id}`
    return route.request().headers()['next-router-prefetch'] && !ours ? route.abort() : route.fallback()
  })
  const done = (r: Request) => { if (pending.delete(r)) last = Date.now() }
  page.on('requestfinished', done)
  page.on('requestfailed', done)
  await page.goto('/marketplace')
  await searchAuctions(page, t)
  await page.getByRole('combobox', { name: 'Trier les enchères' }).selectOption({ label: 'Fin proche' })
  await expect.poll(() => order(page)).toEqual([due, id])
  // Prefetch de l'enchère échue parti (production seulement), tous finis, et plus aucun depuis 500 ms.
  await expect.poll(() => prefetched.includes(`/marketplace/${due}`) && pending.size === 0 && Date.now() - last > 500).toBe(true)
  expect(reads).toEqual([])
  expect(sql(`select status from public.auctions where id = :'due'`, { due })).toBe('active')
  await tile(page, id).locator('a').click()
  // Activity garde /marketplace cachée, avec son h1 : seul le visible compte.
  await expect(page.locator('main h1').filter({ visible: true })).toHaveText(t)
  expect(reads).toEqual([`GET /api/marketplace/${id}`])
  // /marketplace gardée par Activity reste dans le document, cachée : aucune tuile visible dans main (M3-2).
  await expect(page.locator('main [id^="marketplace-auction-"]').filter({ visible: true })).toHaveCount(0)
})

// Modale de carte (Task 13) : une copie d'une carte neuve chez `uid` ; la modale s'ouvre depuis /collection.
function copyOf(uid: string, rarity = 'C'): { t: string; card: string } {
  const t = title()
  const card = cardOf(t, rarity)
  sql(`select from wm.grant_copy(:'u', :'card', false) \\g /dev/null`, { u: uid, card })
  return { t, card }
}
async function openCopy(page: Page, t: string) {
  await page.goto('/collection')
  await page.getByRole('button', { name: t, exact: true }).click()
  const dialog = page.getByRole('dialog', { name: t })
  await expect(dialog).toBeVisible()
  return dialog
}
// Ventes réglées posées à la main avant toute lecture du résumé de la carte (caché 60 s) : ni séquestre ni argent (M3-26).
function sold(card: string, rarity: string, prices: number[], seller: string, winner: string) {
  sql(`insert into public.auctions (seller_id, card_id, user_card_id, snapshot_rarity, base_amount, listing_base_amount, current_bid,
  current_bidder_id, bids_count, final_price, status, end_at, created_at, settled_at, winner_id)
select :'s', :'card', gen_random_uuid(), :'r', 10, 10, p, :'w', 1, p, 'settled_sold', now() - interval '1 hour', now() - interval '2 hours',
  now() - interval '1 hour', :'w'
from unnest(string_to_array(:'p', ',')::int[]) p`, { s: seller, w: winner, card, r: rarity, p: prices.join(',') })
}
const UNSURE_SALE = 'La mise aux enchères n\'a pas été confirmée : la carte est peut-être déjà en vente. Relance-la telle quelle pour le savoir.'
const BUSY = 'Le site est très sollicité, réessaie dans un instant.'
const busyReply = { status: 503, headers: { 'Retry-After': '1' }, json: { status: 503, code: 'BUSY', error: BUSY, message: BUSY } }
// Tuiles de /collection (sans le rôle : la modale ouverte peut sortir la page de l'arbre d'accessibilité) et leur bouton d'ouverture.
const gridTiles = (page: Page) => page.locator('div.flex.flex-wrap.justify-center.gap-3 > div.relative.isolate.group')
const openerOf = (page: Page, t: string) => page.locator(`h3 > button[aria-label="${t}"]`)
// Première vente retenue jusqu'à release(), puis passée au serveur, remplacée par `reply`, ou validée avec sa réponse perdue ('lost').
async function holdSale(page: Page, reply?: Parameters<Route['fulfill']>[0] | 'lost') {
  let release!: () => void
  const held = new Promise<void>((r) => { release = r })
  await routeOnce(page, '**/api/marketplace', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    await held
    if (reply !== 'lost') return reply ? route.fulfill(reply) : route.fallback()
    await route.fetch()
    return route.abort()
  })
  return () => release()
}
const toastText = (page: Page, text: string) => page.getByRole('status').getByText(text, { exact: true })
const AUCTION_URL = /\/marketplace\/[0-9a-f-]{36}$/
// Mise de départ et durée en minutes de l'enchère affichée, lues en base.
const listed = (page: Page, seller: string) => sql(`select base_amount || ' ' || round(extract(epoch from end_at - created_at) / 60)
from public.auctions where id = :'id' and seller_id = :'s'`, { id: new URL(page.url()).pathname.split('/').pop()!, s: seller })
async function tabTo(page: Page, target: Locator) {
  for (let i = 0; i < 30 && !(await target.evaluate((e) => e === document.activeElement)); i++) await page.keyboard.press('Tab')
  await expect(target).toBeFocused()
}

test('« Mettre aux enchères » : 1 234 et « 30 min » → toast exact, /marketplace/<id> ; de retour, la copie n\'est plus dans /collection ; cibles', async ({ page, login }) => {
  const me = await login({ humanVerified: true })
  trash.uids.push(me.uid)
  const { t } = copyOf(me.uid)
  const dialog = await openCopy(page, t)
  const sell = dialog.getByRole('button', { name: 'Mettre aux enchères' })
  await expect(sell).toHaveAttribute('aria-expanded', 'false')
  await sell.click()
  await expect(sell).toHaveAttribute('aria-expanded', 'true')
  await expect(dialog.getByText('Marché · Commune : aucune vente récente', { exact: true })).toBeVisible()
  const amount = dialog.getByRole('spinbutton', { name: 'Mise de départ' })
  await expect(amount).toHaveValue('10')
  const durations = dialog.getByRole('button', { name: /^\d+ (min|h)$/ })
  await expect(durations).toHaveText(['10 min', '30 min', '1 h', '3 h', '6 h', '12 h'])
  await expect(dialog.getByRole('button', { name: '1 h' })).toHaveAttribute('aria-pressed', 'true')
  const launch = dialog.getByRole('button', { name: 'Lancer l\'enchère' })
  const sides = await durations.or(launch).evaluateAll((els) => els.map((e) => Math.min(e.getBoundingClientRect().width, e.getBoundingClientRect().height)))
  expect(sides).toHaveLength(7)
  expect(Math.min(...sides)).toBeGreaterThanOrEqual(44)

  await amount.fill('1234')
  await dialog.getByRole('button', { name: '30 min' }).click()
  await expect(dialog.getByRole('button', { name: '30 min' })).toHaveAttribute('aria-pressed', 'true')
  await expect(dialog.getByRole('button', { name: '1 h' })).toHaveAttribute('aria-pressed', 'false')
  await launch.click()
  await expect(toastText(page, `${t} a bien été mise aux enchères pour ${formatInt(1234)} wikibidous`)).toBeVisible()
  await expect(page).toHaveURL(AUCTION_URL)
  expect(listed(page, me.uid)).toBe('1234 30')
  // /collection gardée par Activity : fermée et relue avant la navigation (P20), elle ne montre plus la copie partie au séquestre.
  await page.goBack()
  await expect(page.getByText('Ta collection est vide', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: t, exact: true }).filter({ visible: true })).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('joueur non vérifié : « Lancer l\'enchère » → 403 → /api/human-check → une seule relance, clé neuve (P27) → toast', async ({ page, login }) => {
  const me = await login()
  trash.uids.push(me.uid)
  const { t } = copyOf(me.uid)
  const dialog = await openCopy(page, t)
  const seen: string[] = []
  const keys: string[] = []
  page.on('response', (r) => {
    const path = new URL(r.url()).pathname
    if (r.request().method() !== 'POST' || (path !== '/api/marketplace' && path !== '/api/human-check')) return
    seen.push(`${path} ${r.status()}`)
    if (path === '/api/marketplace') keys.push(r.request().headers()['idempotency-key'])
  })
  await dialog.getByRole('button', { name: 'Mettre aux enchères' }).click()
  await dialog.getByRole('button', { name: 'Lancer l\'enchère' }).click()
  await expect(toastText(page, `${t} a bien été mise aux enchères pour 10 wikibidous`)).toBeVisible()
  await expect(page).toHaveURL(AUCTION_URL)
  expect(seen).toEqual(['/api/marketplace 403', '/api/human-check 200', '/api/marketplace 201'])
  expect(keys[0]).toBeTruthy()
  expect(keys[1]).not.toBe(keys[0])
  expect(listed(page, me.uid)).toBe('10 60')
})

test('vente à la réponse perdue : un autre montant part avec une clé neuve (refusé, copie au séquestre) ; relancée telle quelle, elle est rejouée', async ({ page, login }) => {
  const me = await login({ humanVerified: true })
  trash.uids.push(me.uid)
  const { t, card } = copyOf(me.uid)
  const keys: string[] = []
  await page.route('**/api/marketplace', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    keys.push(route.request().headers()['idempotency-key'])
    if (keys.length > 1) return route.fallback()
    // La première vente atteint le serveur et y est validée ; sa réponse est perdue.
    await route.fetch()
    await route.abort()
  })
  const dialog = await openCopy(page, t)
  await dialog.getByRole('button', { name: 'Mettre aux enchères' }).click()
  const launch = dialog.getByRole('button', { name: 'Lancer l\'enchère' })
  await launch.click()
  await expect(dialog.getByRole('alert'))
    .toHaveText('La mise aux enchères n\'a pas été confirmée : la carte est peut-être déjà en vente. Relance-la telle quelle pour le savoir.')
  const amount = dialog.getByRole('spinbutton', { name: 'Mise de départ' })
  await amount.fill('20')
  await launch.click()
  await expect(dialog.getByRole('alert')).toHaveText('Vous ne possédez pas cette carte')
  await amount.fill('10')
  await launch.click()
  await expect(toastText(page, `${t} a bien été mise aux enchères pour 10 wikibidous`)).toBeVisible()
  await expect(page).toHaveURL(AUCTION_URL)
  expect(keys).toHaveLength(3)
  expect(keys[1]).not.toBe(keys[0])
  expect(keys[2]).toBe(keys[0])
  expect(sql(`select count(*) from public.auctions where card_id = :'card'`, { card })).toBe('1')
  expect(listed(page, me.uid)).toBe('10 60')
})

test('pile de 2, réponse de la vente perdue : grille relue derrière la modale ; rouverte sur ×1, la même vente part avec une clé neuve', async ({ page, login }) => {
  const me = await login({ humanVerified: true })
  trash.uids.push(me.uid)
  const { t, card } = copyOf(me.uid)
  sql(`update public.user_cards set count = 2 where user_id = :'u' and card_id = :'card'`, { u: me.uid, card })
  const keys: string[] = []
  await page.route('**/api/marketplace', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    keys.push(route.request().headers()['idempotency-key'])
    if (keys.length > 1) return route.fallback()
    // La vente du premier exemplaire atteint le serveur et y est validée ; sa réponse est perdue.
    await route.fetch()
    await route.abort()
  })
  let dialog = await openCopy(page, t)
  await expect(dialog.getByText('Exemplaires : 2', { exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: 'Mettre aux enchères' }).click()
  const reread = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/my-collection')
  await dialog.getByRole('button', { name: 'Lancer l\'enchère' }).click()
  await expect(dialog.getByRole('alert')).toHaveText(UNSURE_SALE)
  // Grille relue derrière la modale, qui reste ouverte : la tuile n'a plus que l'exemplaire restant.
  expect((await reread).ok()).toBe(true)
  await expect(gridTiles(page).getByText('x2', { exact: true })).toHaveCount(0)
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('alert')).toHaveText(UNSURE_SALE)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await page.getByRole('button', { name: t, exact: true }).click()
  dialog = page.getByRole('dialog', { name: t })
  await expect(dialog.getByText('Exemplaires : 1', { exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: 'Mettre aux enchères' }).click()
  await dialog.getByRole('button', { name: 'Lancer l\'enchère' }).click()
  await expect(toastText(page, `${t} a bien été mise aux enchères pour 10 wikibidous`)).toBeVisible()
  await expect(page).toHaveURL(AUCTION_URL)
  expect(keys).toHaveLength(2)
  expect(keys[1]).not.toBe(keys[0])
  expect(sql(`select count(*) from public.auctions where card_id = :'card' and status = 'active'`, { card })).toBe('2')
})

test('vente en cours : « Mettre aux enchères » inactif, la boîte reste ouverte ; le refus BUSY s\'y affiche', async ({ page, login }) => {
  const me = await login({ humanVerified: true })
  trash.uids.push(me.uid)
  const { t } = copyOf(me.uid)
  const release = await holdSale(page, busyReply)
  const dialog = await openCopy(page, t)
  const toggle = dialog.getByRole('button', { name: 'Mettre aux enchères' })
  await toggle.click()
  await dialog.getByRole('button', { name: 'Lancer l\'enchère' }).click()
  await expect(toggle).toHaveAttribute('aria-disabled', 'true')
  // Inactif mais focalisable : Entrée ne replie pas la boîte.
  await toggle.focus()
  await page.keyboard.press('Enter')
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  // « Annuler » et « Défausser » aussi inactifs : ni l'un ni l'autre ne replie la boîte avant l'issue.
  const cancel = dialog.getByRole('button', { name: 'Annuler' })
  const discard = dialog.getByRole('button', { name: /^Défausser/ })
  await expect(cancel).toHaveAttribute('aria-disabled', 'true')
  await expect(discard).toHaveAttribute('aria-disabled', 'true')
  // force : Playwright attend qu'un élément aria-disabled redevienne actif ; le clic doit ici buter sur la garde.
  await cancel.click({ force: true })
  await discard.click({ force: true })
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(dialog.getByRole('group', { name: /^Défausser/ })).toHaveCount(0)
  await toggle.focus()
  release()
  await expect(dialog.getByRole('alert')).toHaveText(BUSY)
  await expect(toggle).not.toHaveAttribute('aria-disabled')
  await expect(cancel).not.toHaveAttribute('aria-disabled')
  await expect(discard).not.toHaveAttribute('aria-disabled')
  await expect(toggle).toBeFocused()
})

test('modale fermée pendant la vente : le refus BUSY passe par un toast, sans navigation', async ({ page, login }) => {
  const me = await login({ humanVerified: true })
  trash.uids.push(me.uid)
  const { t } = copyOf(me.uid)
  const release = await holdSale(page, busyReply)
  const dialog = await openCopy(page, t)
  await dialog.getByRole('button', { name: 'Mettre aux enchères' }).click()
  const sent = page.waitForRequest((r) => r.method() === 'POST' && new URL(r.url()).pathname === '/api/marketplace')
  await dialog.getByRole('button', { name: 'Lancer l\'enchère' }).click()
  await sent
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  release()
  await expect(toastText(page, BUSY)).toBeVisible()
  await expect(page).toHaveURL(/\/collection$/)
  await expect(openerOf(page, t)).toHaveCount(1)
})

test('modale fermée pendant la vente, une autre ouverte depuis : succès → toast, l\'autre modale reste, aucune navigation ; la copie quitte la grille', async ({ page, login }) => {
  const me = await login({ humanVerified: true })
  trash.uids.push(me.uid)
  const a = copyOf(me.uid)
  const b = copyOf(me.uid)
  const release = await holdSale(page)
  const dialog = await openCopy(page, a.t)
  await dialog.getByRole('button', { name: 'Mettre aux enchères' }).click()
  const sent = page.waitForRequest((r) => r.method() === 'POST' && new URL(r.url()).pathname === '/api/marketplace')
  await dialog.getByRole('button', { name: 'Lancer l\'enchère' }).click()
  await sent
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await openerOf(page, b.t).click()
  const other = page.getByRole('dialog', { name: b.t })
  await expect(other).toBeVisible()
  release()
  await expect(toastText(page, `${a.t} a bien été mise aux enchères pour 10 wikibidous`)).toBeVisible()
  // Grille relue (P20) derrière la modale ouverte depuis, qui reste ouverte ; la page ne quitte pas /collection.
  await expect(openerOf(page, a.t)).toHaveCount(0)
  await expect(openerOf(page, b.t)).toHaveCount(1)
  await expect(other).toBeVisible()
  expect(new URL(page.url()).pathname).toBe('/collection')
  expect(sql(`select count(*) from public.auctions where card_id = :'card' and status = 'active'`, { card: a.card })).toBe('1')
})

test('issue inconnue de la vente d\'une copie unique : grille relue sous la modale ; Échap rend le focus à sa voisine, pas à la première tuile', async ({ page, login }) => {
  const me = await login({ humanVerified: true })
  trash.uids.push(me.uid)
  for (let i = 0; i < 3; i++) copyOf(me.uid)
  await routeOnce(page, '**/api/marketplace', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    await route.fetch()
    await route.abort()
  })
  await page.goto('/collection')
  const openers = page.locator('h3 > button[aria-label]')
  await expect(openers).toHaveCount(3)
  const names = await openers.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')!))
  await openers.nth(1).click()
  const dialog = page.getByRole('dialog', { name: names[1] })
  await dialog.getByRole('button', { name: 'Mettre aux enchères' }).click()
  await dialog.getByRole('button', { name: 'Lancer l\'enchère' }).click()
  await expect(dialog.getByRole('alert')).toHaveText(UNSURE_SALE)
  await expect(openers).toHaveCount(2)
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(openerOf(page, names[2])).toBeFocused()
})

test('modale fermée pendant une vente d\'issue inconnue (copie unique) : toast, grille relue, le focus va à la voisine, jamais à body', async ({ page, login }) => {
  const me = await login({ humanVerified: true })
  trash.uids.push(me.uid)
  for (let i = 0; i < 3; i++) copyOf(me.uid)
  const release = await holdSale(page, 'lost')
  await page.goto('/collection')
  const openers = page.locator('h3 > button[aria-label]')
  await expect(openers).toHaveCount(3)
  const names = await openers.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')!))
  await openers.nth(1).click()
  const dialog = page.getByRole('dialog', { name: names[1] })
  await dialog.getByRole('button', { name: 'Mettre aux enchères' }).click()
  const sent = page.waitForRequest((r) => r.method() === 'POST' && new URL(r.url()).pathname === '/api/marketplace')
  await dialog.getByRole('button', { name: 'Lancer l\'enchère' }).click()
  await sent
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(openerOf(page, names[1])).toBeFocused()
  const reread = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/my-collection')
  release()
  await expect(toastText(page, UNSURE_SALE)).toBeVisible()
  expect((await reread).ok()).toBe(true)
  await expect(openers).toHaveCount(2)
  await expect(openerOf(page, names[2])).toBeFocused()
})

test('/collection cachée par Activity pendant la vente : refus BUSY en toast, et au retour la boîte le montre encore', async ({ page, login }) => {
  const me = await login({ humanVerified: true })
  trash.uids.push(me.uid)
  const { t } = copyOf(me.uid)
  const release = await holdSale(page, busyReply)
  const dialog = await openCopy(page, t)
  await dialog.getByRole('button', { name: 'Mettre aux enchères' }).click()
  const sent = page.waitForRequest((r) => r.method() === 'POST' && new URL(r.url()).pathname === '/api/marketplace')
  await dialog.getByRole('button', { name: 'Lancer l\'enchère' }).click()
  await sent
  // Le voile de la modale couvre la barre latérale : le clic est remis au lien lui-même (navigation du routeur, page gardée par Activity).
  await page.locator('nav a[href="/pulls"]').first().dispatchEvent('click')
  await expect(page).toHaveURL('/pulls')
  release()
  await expect(toastText(page, BUSY)).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL('/collection')
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('alert')).toHaveText(BUSY)
})

test('boîte de vente : « Marché · Rare : 12 wikibidous (2 ventes) », moyenne arrondie et nombre des ventes de la carte en R (11 et 12)', async ({ page, login }) => {
  const me = await login({ humanVerified: true })
  const seller = makePlayer()
  trash.uids.push(me.uid, seller.uid)
  const { t, card } = copyOf(me.uid, 'R')
  sold(card, 'R', [11, 12], seller.uid, me.uid)
  const dialog = await openCopy(page, t)
  await dialog.getByRole('button', { name: 'Mettre aux enchères' }).click()
  await expect(dialog.getByText('Marché · Rare : 12 wikibidous (2 ventes)', { exact: true })).toBeVisible()
})

test('clavier : Tab jusqu\'à « Mettre aux enchères », Entrée, mise, Tab vers « 3 h », Entrée, Tab vers « Lancer l\'enchère », Entrée → l\'enchère', async ({ page, login }) => {
  const me = await login({ humanVerified: true })
  trash.uids.push(me.uid)
  const { t } = copyOf(me.uid)
  await page.goto('/collection')
  await page.getByRole('button', { name: t, exact: true }).focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: t })
  await tabTo(page, dialog.getByRole('button', { name: 'Mettre aux enchères' }))
  await page.keyboard.press('Enter')
  // La boîte s'ouvre sur sa mise de départ.
  await expect(dialog.getByRole('spinbutton', { name: 'Mise de départ' })).toBeFocused()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type('77')
  await tabTo(page, dialog.getByRole('button', { name: '3 h' }))
  await page.keyboard.press('Enter')
  await expect(dialog.getByRole('button', { name: '3 h' })).toHaveAttribute('aria-pressed', 'true')
  await tabTo(page, dialog.getByRole('button', { name: 'Lancer l\'enchère' }))
  await page.keyboard.press('Enter')
  await expect(toastText(page, `${t} a bien été mise aux enchères pour 77 wikibidous`)).toBeVisible()
  await expect(page).toHaveURL(AUCTION_URL)
  expect(listed(page, me.uid)).toBe('77 180')
})

for (const [label, reply] of FAILS) {
  test(`onglet « Marché » de la modale en échec (${label}) : les deux lectures le disent, jamais un panneau vide`, async ({ page, login }) => {
    const { uid } = await login()
    trash.uids.push(uid)
    const { t } = copyOf(uid)
    await page.route('**/api/marketplace/cards/*/sales*', (r) => r.fulfill(reply))
    const dialog = await openCopy(page, t)
    await dialog.getByRole('tab', { name: /^Marché/ }).click()
    await expect(dialog.getByText('Le résumé du marché n\'a pas pu être lu.', { exact: true })).toBeVisible()
    await expect(dialog.getByText('Les ventes n\'ont pas pu être lues.', { exact: true })).toBeVisible()
  })
}

test('onglet « Marché » de la modale : pastille PRO, résumé pour tous ; joueur gratuit → « Fonction réservée aux membres Pro » ; un Pro voit les ventes', async ({ page, login }) => {
  const free = await login()
  const seller = makePlayer()
  trash.uids.push(free.uid, seller.uid)
  const { t, card } = copyOf(free.uid)
  sold(card, 'C', [12], seller.uid, free.uid)
  const market = async () => {
    const dialog = await openCopy(page, t)
    const tab = dialog.getByRole('tab', { name: /^Marché/ })
    await expect(tab).toContainText('PRO')
    await tab.click()
    return dialog
  }
  let dialog = await market()
  await expect(dialog.getByText('Marché · Commune : 12 wikibidous (1 vente)', { exact: true })).toBeVisible()
  // Fenêtre de la moyenne lue du serveur (sales_summary_window, 2460 ; M carte--marche), jamais écrite dans l'interface.
  await expect(dialog.getByText('Moyenne des 200 dernières ventes de chaque rareté', { exact: true })).toBeVisible()
  await expect(dialog.getByText('Fonction réservée aux membres Pro', { exact: true })).toBeVisible()
  await expect(dialog.getByText('Arrive bientôt')).toHaveCount(0)
  // Le lien ouvre la boutique par-dessus la modale de la carte ; Échap ne ferme que la boutique.
  await dialog.getByRole('button', { name: 'Voir l\'abonnement' }).click()
  await expect(shop(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(shop(page)).toBeHidden()
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Voir l\'abonnement' })).toBeFocused()

  const pro = await login({ pro: true })
  trash.uids.push(pro.uid)
  sql(`select from wm.grant_copy(:'u', :'card', false) \\g /dev/null`, { u: pro.uid, card })
  dialog = await market()
  await expect(dialog.getByText('Marché · Commune : 12 wikibidous (1 vente)', { exact: true })).toBeVisible()
  await expect(dialog.getByRole('list', { name: 'Ventes récentes' }).getByRole('listitem')).toHaveText([/^Commune · 12 wikibidous · /])
  await expect(dialog.getByText('Fonction réservée aux membres Pro', { exact: true })).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Voir l\'abonnement' })).toHaveCount(0)
})
