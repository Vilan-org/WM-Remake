import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { formatInt } from '../lib/format.ts'
import { befriend, expect, expectTargets, FAILS, hydrated, makePlayer, noSideScroll, routeOnce, sql, test } from './fixtures'

// Catalogue d'essai (supabase/seed.sql) : 2 000 cartes, L 6 · UR 24 · SR 90 · R 280 · PC 600 · C 1 000.
const COUNTS = [['L', 6], ['UR', 24], ['SR', 90], ['R', 280], ['PC', 600], ['C', 1000]] as const
const title = (n: number) => `Article d'essai n° ${String(n).padStart(4, '0')}`
// Grille du R§2.2, cartes posées directement dedans (sans wrapper).
const grid = (page: Page) => page.locator('main div.flex.flex-wrap.justify-center.gap-3')
const cards = (page: Page) => grid(page).locator('> div[class*="glow-"]')
const opener = (page: Page, name: string) => cards(page).getByRole('button', { name, exact: true })
const isCardsApi = (u: string) => new URL(u).pathname === '/api/cards'
// « n à toi » : cartes différentes possédées par rareté, lues dans la collection du joueur (rarityCounts de ?stats=1).
const isMineApi = (u: URL) => /^\/api\/profile\/[^/]+\/collection$/.test(u.pathname)
const header = (page: Page) => page.locator('main .card-frame').filter({ hasText: 'cartes au total' })
// Signet d'une carte (M .pastille.souhait) : bouton bascule nommé par le titre.
const mark = (page: Page, name: string) => cards(page).getByRole('button', { name: `${name} dans ta liste de souhaits`, exact: true })
// Retient les lectures de /api/cards jusqu'à release() ; la route reste ensuite (fallback) : un unroute enverrait Fetch.disable (routeOnce).
async function hold(page: Page): Promise<() => Promise<void>> {
  let release!: () => void
  const gate = new Promise<void>((r) => { release = r })
  await page.route((u) => isCardsApi(u.href), async (route) => { await gate; await route.fallback() })
  return async () => release()
}

test('catalogue : en-tête, totaux par rareté, grille sans marqueur de possession, tri, recherche', async ({ page, login }) => {
  const { uid } = await login()
  // Une copie de n° 0001 (L, en tête du catalogue) : la grille ne la marque pas pour autant.
  sql(`insert into public.user_cards (user_id, card_id, snapshot_title, snapshot_rarity, snapshot_category, snapshot_atk, snapshot_def)
select :'uid', id, wikipedia_title, rarity, category, atk, def from public.cards where wikipedia_title = 'Article d''essai n° 0001'`, { uid })
  await page.goto('/global-collection')
  await expect(page.locator('main h1')).toHaveText('Collection Globale')
  await expect(page.getByText('Toutes les cartes existantes dans le jeu', { exact: true })).toBeVisible()

  await expect(header(page)).toContainText(`${formatInt(2000)} cartes au total`)
  // Par rareté : code, nom, nombre du catalogue, puis « n à toi » (cartes différentes possédées : la copie de n° 0001, une L).
  await expect(header(page).locator('li')).toHaveText(COUNTS.map(([code, n]) => new RegExp(`^${code} .* ${formatInt(n)} ${code === 'L' ? 1 : 0} à toi$`)))

  await expect(cards(page)).toHaveCount(50)
  await expect(grid(page)).toHaveClass(/sm:gap-\[22px\] md:gap-\[26px\]/)
  await expect(cards(page).locator('div.absolute.top-2.left-2')).toHaveText([...Array(6).fill('L'), ...Array(24).fill('UR'), ...Array(20).fill('SR')])
  await expect(grid(page).locator('button[aria-label$="des favoris"]')).toHaveCount(0)
  await expect(grid(page).locator('div.absolute.top-2.right-2')).toHaveCount(0)
  await expect(grid(page).locator('div.relative.isolate.group')).toHaveCount(0)
  await expect(page.getByText('Page 1 / 40', { exact: true })).toBeVisible()
  // Pagination du haut en texte (J17), sans boutons : ceux du bas restent les seuls « Précédent » et « Suivant ».
  await expect(page.getByText('Page 1 sur 40', { exact: true })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Pagination' })).toHaveCount(1)

  const sort = page.locator('[aria-label="Trier les cartes"]')
  await expect(sort).toHaveText('Rareté')

  const field = page.getByRole('searchbox', { name: 'Rechercher une carte' })
  const search = page.getByRole('button', { name: 'Rechercher', exact: true })
  await expect(search).toBeDisabled()
  // Un caractère : refusé sur place, sans requête (le serveur exige 2 caractères).
  const asked: string[] = []
  page.on('request', (r) => { if (isCardsApi(r.url())) asked.push(new URL(r.url()).search) })
  await field.fill('a')
  await expect(search).toBeEnabled()
  await search.click()
  const alert = page.locator('main').getByRole('alert')
  await expect(alert).toHaveText('La recherche demande au moins 2 caractères')
  // Erreur reliée au champ par un id de useId (règle 8), plus par l'id fixe gc-search-error.
  await expect(field).toHaveAttribute('aria-describedby', (await alert.getAttribute('id'))!)
  await expect(page.locator('#gc-search-error')).toHaveCount(0)
  expect(asked).toEqual([])

  await field.fill('0002')
  await field.press('Enter')
  await expect(page.getByText('Recherche active : pas de décompte par rareté ni de total exact', { exact: true })).toBeVisible()
  await expect(cards(page)).toHaveCount(1)
  await expect(cards(page).locator('h3')).toHaveText(title(2))
  await expect(page.getByText('cartes au total')).toHaveCount(0)
  expect(asked).toEqual(['?page=0&sort=rarity&q=0002'])

  // Préfixe de 2 caractères : tout le catalogue correspond, total inconnu, la pagination suit searchHasMore.
  await field.fill('Ar')
  await search.click()
  await expect(page.getByText('Page 1', { exact: true })).toBeVisible()
  await expect(grid(page)).toHaveAttribute('aria-busy', 'false')
  const firstOfPage1 = (await cards(page).first().locator('h3').textContent())!
  await page.getByRole('button', { name: 'Suivant' }).click()
  await expect(page.getByText('Page 2', { exact: true })).toBeVisible()
  // Les données de la page 2, pas l'ancienne grille gardée pendant la relecture.
  await expect(grid(page)).toHaveAttribute('aria-busy', 'false')
  await expect(cards(page).first().locator('h3')).not.toHaveText(firstOfPage1)
  await expect(cards(page)).toHaveCount(50)

  // Champ vidé : retour au catalogue entier.
  await field.fill('')
  await expect(header(page)).toContainText(`${formatInt(2000)} cartes au total`)
  await expect(page.getByText('Page 1 / 40', { exact: true })).toBeVisible()
  await expect(search).toBeDisabled()
})

test('raretés du catalogue : L, puis L et SR → les deux dans la requête, ces cartes seulement ; L retirée → les SR', async ({ page, login }) => {
  await login()
  await page.goto('/global-collection')
  await expect(cards(page)).toHaveCount(50)
  const asked: string[] = []
  page.on('request', (r) => { if (isCardsApi(r.url())) asked.push(new URL(r.url()).search) })
  const badges = cards(page).locator('div.absolute.top-2.left-2')
  const chip = (code: string) => page.getByRole('group', { name: 'Filtrer par rareté' }).getByRole('button', { name: code, exact: true })
  await chip('L').click()
  await expect(chip('L')).toHaveAttribute('aria-pressed', 'true')
  await expect(badges).toHaveText(Array(6).fill('L'))
  await chip('SR').click()
  await expect(badges).toHaveText([...Array(6).fill('L'), ...Array(44).fill('SR')])
  await chip('L').click()
  await expect(badges).toHaveText(Array(50).fill('SR'))
  expect(asked).toEqual(['?page=0&sort=rarity&rarity=L', '?page=0&sort=rarity&rarity=L&rarity=SR', '?page=0&sort=rarity&rarity=SR'])
})

test('pastille « ami possède » : lien vers le profil de l\'ami au pseudo encodé, cible de 44 px, clic qui mène au profil', async ({ page, login }) => {
  const me = await login()
  const friend = makePlayer()
  // Pseudo hérité aux caractères spéciaux (C28 ne vaut pas pour les pseudos existants, l'inscription le refuserait) : le lien l'encode.
  const name = `Élise Ü ${randomUUID().slice(-8)}`
  try {
    sql(`update public.profiles set username = :'name' where id = :'id'`, { name, id: friend.uid })
    befriend(me, friend)
    // La première carte de la page 0, dans l'ordre du catalogue (rareté, puis seq du pool).
    sql(`insert into public.user_cards (user_id, card_id, snapshot_title, snapshot_rarity, snapshot_category, snapshot_atk, snapshot_def)
select :'uid', id, wikipedia_title, rarity, category, atk, def from public.cards where id = (wm.cards_page_shared() -> 'cards' -> 0 ->> 'id')::uuid`,
    { uid: friend.uid })
    await page.goto('/global-collection')
    const chip = cards(page).first().getByRole('link', { name: `Profil de ${name}`, exact: true })
    const href = `/profile/${encodeURIComponent(name)}`
    await expect(chip).toHaveAttribute('href', href)
    await expect(chip.locator('span.rounded-full.bg-sky-300\\/65')).toHaveText(name)
    await expect(cards(page).getByRole('link')).toHaveCount(1)
    // Cible d'au moins 44 px dans les deux sens (D:751), comme les liens de la barre (e2e/shell.spec.ts).
    expect(await chip.evaluate((a) => Math.min(a.getBoundingClientRect().width, a.getBoundingClientRect().height))).toBeGreaterThanOrEqual(44)
    // Sans hydratation, le clic recharge la page sans gestionnaire : Link ne serait pas éprouvé. Le stopPropagation de la pastille l'est
    // dans e2e/profile.spec.ts (goBack(), puis aucune modale : PF2).
    await hydrated(chip)
    await chip.click()
    await expect(page).toHaveURL(href)
    // goBack() puis toujours aucun role="dialog" : dans e2e/profile.spec.ts, où la page du profil existe (PF2).
  } finally {
    sql(`delete from auth.users where id in (:'me', :'f')`, { me: me.uid, f: friend.uid })
  }
})

test('liste de souhaits : ajout depuis la modale, bascule, retrait, focus jamais sur body', async ({ page, login }) => {
  await login()
  await page.goto('/global-collection')
  await expect(cards(page)).toHaveCount(50)
  const name = (await cards(page).nth(7).locator('h3').textContent())!
  await opener(page, name).click()
  const dialog = page.getByRole('dialog', { name })
  const writes: string[] = []
  page.on('request', (r) => { if (new URL(r.url()).pathname === '/rest/v1/wishlist_items' && r.method() !== 'GET') writes.push(r.method()) })
  await dialog.getByRole('button', { name: 'Ajouter à ma liste de souhaits' }).click()
  await expect(dialog.getByRole('button', { name: 'Retirer de ma liste de souhaits' })).toBeVisible()
  expect(writes).toEqual(['POST'])
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(opener(page, name)).toBeFocused()
  // Le signet de la carte suit la fiche.
  await expect(mark(page, name)).toHaveAttribute('aria-pressed', 'true')

  const toggle = page.getByRole('button', { name: 'Liste de souhaits', exact: true })
  const reminder = page.getByText('Tu es prévenu quand une carte de ta liste est mise en vente.', { exact: true })
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await expect(toggle.locator('svg')).toHaveClass(/lucide-bookmark/)
  await expect(reminder).toHaveCount(0)
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await expect(cards(page)).toHaveCount(1)
  await expect(cards(page).locator('h3')).toHaveText(name)
  await expect(page.getByText('1 carte dans ta liste de souhaits', { exact: true })).toBeVisible()
  // Raretés de la liste (O6) : la carte comptée dans la sienne, les autres à 0 ; sans « à toi ».
  const code = (await cards(page).locator('div.absolute.top-2.left-2').textContent())!
  await expect(page.locator('main .card-frame').filter({ hasText: 'dans ta liste de souhaits' }).locator('li'))
    .toHaveText(COUNTS.map(([c]) => new RegExp(`^${c} [^\\d]* ${c === code ? 1 : 0}$`)))
  // Rappel de l'alerte (M toutes-les-cartes--souhaits), sans enchère inventée.
  await expect(reminder).toBeVisible()

  // Retirée depuis la vue liste : la grille relue est vide, le focus ne tombe pas sur body.
  await opener(page, name).click()
  await dialog.getByRole('button', { name: 'Retirer de ma liste de souhaits' }).click()
  await expect(dialog.getByRole('button', { name: 'Ajouter à ma liste de souhaits' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Fermer' }).click()
  await expect(page.getByText('Ta liste de souhaits est vide', { exact: true })).toBeVisible()
  await expect(cards(page)).toHaveCount(0)
  await expect(page.locator('main .card-frame', { hasText: 'Ta liste de souhaits est vide' })).toBeFocused()

  // Grille vide et périmée pendant la relecture du catalogue : le chargement, jamais un état vide qui ne vaut plus.
  const release = await hold(page)
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByRole('status').filter({ hasText: 'Chargement des cartes' })).toBeAttached()
  await expect(page.getByText('Ta liste de souhaits est vide', { exact: true })).toHaveCount(0)
  await expect(page.getByText('Le catalogue est vide pour l\'instant.', { exact: true })).toHaveCount(0)
  await release()
  await expect(cards(page)).toHaveCount(50)
})

test('liste de souhaits : une écriture sans ligne renvoyée (RLS) n\'est pas un succès', async ({ page, login }) => {
  const { uid } = await login()
  sql(`insert into public.wishlist_items (user_id, card_id) select :'uid', id from public.cards where wikipedia_title = 'Article d''essai n° 0003'`, { uid })
  await page.goto('/global-collection')
  await page.getByRole('button', { name: 'Liste de souhaits', exact: true }).click()
  await expect(cards(page)).toHaveCount(1)
  await opener(page, title(3)).click()
  const dialog = page.getByRole('dialog', { name: title(3) })
  const remove = dialog.getByRole('button', { name: 'Retirer de ma liste de souhaits' })
  await page.route('**/rest/v1/wishlist_items**', (route) =>
    route.request().method() === 'DELETE' ? route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }) : route.fallback())
  await remove.click()
  await expect(dialog.getByRole('alert')).toHaveText('La liste de souhaits n\'a pas pu être mise à jour.')
  await expect(remove).toBeVisible()
  await expect(remove).toBeFocused()
  expect(sql(`select count(*) from public.wishlist_items where user_id = :'uid'`, { uid })).toBe('1')
})

test('liste de souhaits : un état illisible dans la modale est dit, l\'ajout reste possible', async ({ page, login }) => {
  await login()
  // 500 et non abort : postgrest-js relance un GET sur erreur réseau.
  await page.route('**/rest/v1/wishlist_items**', (route) =>
    route.request().method() === 'GET' ? route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }) : route.fallback())
  await page.goto('/global-collection')
  await expect(cards(page)).toHaveCount(50)
  await opener(page, title(4)).click()
  const dialog = page.getByRole('dialog', { name: title(4) })
  await expect(dialog.getByRole('alert')).toHaveText('Ta liste de souhaits n\'a pas pu être lue.')
  await dialog.getByRole('button', { name: 'Ajouter à ma liste de souhaits' }).click()
  await expect(dialog.getByRole('button', { name: 'Retirer de ma liste de souhaits' })).toBeVisible()
  await expect(dialog.getByRole('alert')).toHaveCount(0)
})

test('recherche sur deux pages : « Précédent » garde le focus pendant la relecture', async ({ page, login }) => {
  await login()
  await page.goto('/global-collection')
  await expect(cards(page)).toHaveCount(50)
  // « n° 00 » : les n° 0001 à 0099, soit 50 puis 49 cartes, total inconnu (recherche).
  await page.getByRole('searchbox', { name: 'Rechercher une carte' }).fill('n° 00')
  await page.getByRole('button', { name: 'Rechercher', exact: true }).click()
  await expect(page.getByText('Page 1', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Suivant' }).click()
  await expect(page.getByText('Page 2', { exact: true })).toBeVisible()
  await expect(grid(page)).toHaveAttribute('aria-busy', 'false')
  await expect(cards(page)).toHaveCount(49)

  const prev = page.getByRole('button', { name: 'Précédent' })
  const release = await hold(page)
  await prev.click()
  await expect(grid(page)).toHaveAttribute('aria-busy', 'true')
  await expect(prev).toBeFocused()
  await release()
  await expect(grid(page)).toHaveAttribute('aria-busy', 'false')
  await expect(cards(page)).toHaveCount(50)
  await expect(prev).toBeFocused()
})

test('« Suivant » au clavier : chaque appui tourne une page ; Entrée tenue, dix pages par seconde au plus (limite des lectures, M8)', async ({ page, login }) => {
  await login()
  await page.goto('/global-collection')
  await expect(cards(page)).toHaveCount(50)
  const next = page.getByRole('button', { name: 'Suivant' })
  for (let i = 0; i < 3; i++) await next.press('Enter')
  await expect(page.getByText('Page 4 / 40', { exact: true })).toBeVisible()

  let asked = 0
  page.on('request', (r) => { if (isCardsApi(r.url())) asked++ })
  const t0 = Date.now()
  // Le navigateur répète une touche tenue une trentaine de fois par seconde.
  for (let i = 0; i < 30; i++) {
    await page.keyboard.down('Enter')
    await page.waitForTimeout(33)
  }
  await page.keyboard.up('Enter')
  const ms = Date.now() - t0
  expect(asked).toBeGreaterThan(3)
  expect(asked).toBeLessThanOrEqual(2 + ms / 100)
  await expect(page.getByText(`Page ${4 + asked} / 40`, { exact: true })).toBeVisible()
  await expect(next).toBeFocused()
})

test('erreur de chargement : message, « Réessayer », focus jamais sur body', async ({ page, login }) => {
  await login()
  let fail = 1
  await page.route((u) => isCardsApi(u.href), (route) => (fail-- > 0 ? route.abort() : route.fallback()))
  await page.goto('/global-collection')
  await expect(page.locator('main').getByRole('alert')).toHaveText('Les cartes n\'ont pas pu être chargées.')
  await page.getByRole('button', { name: 'Réessayer' }).click()
  await expect(cards(page)).toHaveCount(50)
  await expect(page.locator('body')).not.toBeFocused()
  await expect(page.locator('main')).toContainText('cartes au total')

  // Page suivante en échec : le panneau d'erreur remplace la grille et sa pagination, le focus va à « Réessayer ».
  fail = 1
  await page.getByRole('button', { name: 'Suivant' }).click()
  const retry = page.getByRole('button', { name: 'Réessayer' })
  await expect(retry).toBeFocused()
  await retry.click()
  await expect(page.getByText('Page 2 / 40', { exact: true })).toBeVisible()
  // Pendant la relecture, l'ancienne grille reste affichée (aria-busy) : attendre la page 2.
  await expect(grid(page)).toHaveAttribute('aria-busy', 'false')
  await expect(opener(page, (await cards(page).first().locator('h3').textContent())!)).toBeFocused()
})

test('recherche d\'une seule page relue : la pagination n\'apparaît pas pendant la relecture', async ({ page, login }) => {
  await login()
  await page.goto('/global-collection')
  await expect(cards(page)).toHaveCount(50)
  await page.getByRole('searchbox', { name: 'Rechercher une carte' }).fill('0002')
  await page.getByRole('button', { name: 'Rechercher', exact: true }).click()
  await expect(cards(page)).toHaveCount(1)
  const nav = page.getByRole('navigation', { name: 'Pagination' })
  await expect(nav).toHaveCount(0)
  const release = await hold(page)
  await page.getByRole('button', { name: 'L', exact: true }).click()
  await expect(grid(page)).toHaveAttribute('aria-busy', 'true')
  await expect(nav).toHaveCount(0)
  await release()
  await expect(grid(page)).toHaveAttribute('aria-busy', 'false')
  await expect(nav).toHaveCount(0)
})

test('signet par carte : dernier enfant de la carte, 44 px, bascule sans ouvrir la fiche ; retiré depuis la liste, la carte sort', async ({ page, login }) => {
  const { uid } = await login()
  await page.goto('/global-collection')
  await expect(cards(page)).toHaveCount(50)
  const card = cards(page).nth(7)
  const name = (await card.locator('h3').textContent())!
  const signet = mark(page, name)
  const wished = () => sql(`select count(*) from public.wishlist_items w join public.cards c on c.id = w.card_id
where w.user_id = :'uid' and c.wikipedia_title = :'name'`, { uid, name })
  // Ajouté en fin de carte, jamais une enveloppe autour d'elle (R§6.8) ; hors des boîtes du contrat (favori, ×N, « Brillante »).
  await expect(card.locator('> :last-child')).toHaveAttribute('aria-label', `${name} dans ta liste de souhaits`)
  await expect(signet).toHaveAttribute('aria-pressed', 'false')
  await expect(signet.locator('svg')).toHaveClass(/lucide-bookmark/)
  await expectTargets(signet)

  await signet.click()
  await expect(signet).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(wished()).toBe('1')
  // La fiche le dit aussi.
  await opener(page, name).click()
  await expect(page.getByRole('dialog', { name }).getByRole('button', { name: 'Retirer de ma liste de souhaits' })).toBeVisible()
  await page.keyboard.press('Escape')

  // Vue liste : la carte retirée par son signet sort à la relecture ; le focus va à l'état vide, jamais sur body.
  await page.getByRole('button', { name: 'Liste de souhaits', exact: true }).click()
  await expect(cards(page)).toHaveCount(1)
  await expect(signet).toHaveAttribute('aria-pressed', 'true')
  await signet.click()
  await expect(page.getByText('Ta liste de souhaits est vide', { exact: true })).toBeVisible()
  await expect(page.locator('main .card-frame', { hasText: 'Ta liste de souhaits est vide' })).toBeFocused()
  expect(wished()).toBe('0')
})

test('signet : une écriture refusée (RLS, aucune ligne renvoyée) est dite, le signet ne change pas', async ({ page, login }) => {
  const { uid } = await login()
  await page.goto('/global-collection')
  await expect(cards(page)).toHaveCount(50)
  const name = (await cards(page).nth(3).locator('h3').textContent())!
  await page.route('**/rest/v1/wishlist_items**', (route) =>
    route.request().method() === 'POST' ? route.fulfill({ status: 201, contentType: 'application/json', body: '[]' }) : route.fallback())
  await mark(page, name).click()
  await expect(page.getByRole('status').filter({ hasText: 'La liste de souhaits n\'a pas pu être mise à jour.' })).toBeVisible()
  await expect(mark(page, name)).toHaveAttribute('aria-pressed', 'false')
  await expect(mark(page, name)).toBeFocused()
  expect(sql(`select count(*) from public.wishlist_items where user_id = :'uid'`, { uid })).toBe('0')
})

test('« Pas encore à moi » : les cartes possédées sortent, en-tête compté ; rien à montrer, « Voir les cartes » rend la recherche', async ({ page, login }) => {
  const { uid } = await login()
  sql(`select from wm.grant_copy(:'uid', (select id from public.cards where wikipedia_title = 'Article d''essai n° 0001'), false)`, { uid })
  const asked: string[] = []
  page.on('request', (r) => { if (isCardsApi(r.url())) asked.push(new URL(r.url()).search) })
  await page.goto('/global-collection')
  await expect(cards(page)).toHaveCount(50)
  await expect(opener(page, title(1))).toHaveCount(1)
  const missing = page.getByRole('button', { name: 'Pas encore à moi', exact: true })
  await expect(missing).toHaveAttribute('aria-pressed', 'false')
  await expect(missing.locator('svg')).toHaveClass(/lucide-circle-dashed/)

  await missing.click()
  await expect(missing).toHaveAttribute('aria-pressed', 'true')
  await expect(grid(page)).toHaveAttribute('aria-busy', 'false')
  await expect(opener(page, title(1))).toHaveCount(0)
  await expect(cards(page).locator('div.absolute.top-2.left-2')).toHaveText([...Array(5).fill('L'), ...Array(24).fill('UR'), ...Array(21).fill('SR')])
  // En-tête du mode compté (O6, wm.cards_list) : le catalogue moins mes cartes différentes (n° 0001, une L), par rareté, sans « à toi » ; il ne
  // parle pas d'une recherche absente.
  const banner = page.locator('main .card-frame').filter({ hasText: 'cartes pas encore à toi' })
  await expect(banner).toContainText(`${formatInt(1999)} cartes pas encore à toi`)
  await expect(banner.locator('li')).toHaveText(COUNTS.map(([code, n]) => new RegExp(`^${code} [^\\d]* ${formatInt(code === 'L' ? n - 1 : n)}$`)))
  await expect(page.getByText(/^Recherche active/)).toHaveCount(0)
  expect(asked.at(-1)).toBe('?page=0&sort=rarity&missing=1')

  // Recherche dont toutes les cartes sont à moi : rien à montrer ; « Voir les cartes » lève « Pas encore à moi » et garde la recherche.
  await page.getByRole('searchbox', { name: 'Rechercher une carte' }).fill('0001')
  await page.getByRole('button', { name: 'Rechercher', exact: true }).click()
  await expect(page.getByText('Pas de carte à montrer ici', { exact: true })).toBeVisible()
  await expect(page.getByText('Recherche active : pas de décompte par rareté ni de total exact', { exact: true })).toBeVisible()
  await expect(page.getByText('Aucune carte qui te manque ne correspond à ces filtres.', { exact: true })).toBeVisible()
  await expect(cards(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Voir les cartes', exact: true }).click()
  await expect(missing).toHaveAttribute('aria-pressed', 'false')
  await expect(cards(page)).toHaveCount(1)
  await expect(opener(page, title(1))).toBeFocused()
  expect(asked.at(-1)).toBe('?page=0&sort=rarity&q=0001')
})

test('« Effacer la recherche » dans le champ : champ vidé et focalisé, catalogue entier', async ({ page, login }) => {
  await login()
  await page.goto('/global-collection')
  await expect(cards(page)).toHaveCount(50)
  const field = page.getByRole('searchbox', { name: 'Rechercher une carte' })
  const clear = page.getByRole('button', { name: 'Effacer la recherche', exact: true })
  await expect(clear).toHaveCount(0)
  await field.fill('0002')
  await field.press('Enter')
  await expect(cards(page)).toHaveCount(1)
  await expectTargets(clear)
  await clear.click()
  await expect(field).toHaveValue('')
  await expect(field).toBeFocused()
  await expect(clear).toHaveCount(0)
  await expect(header(page)).toContainText(`${formatInt(2000)} cartes au total`)
  await expect(cards(page)).toHaveCount(50)
})

for (const [label, reply] of FAILS) {
  test(`catalogue en échec (${label}) : « Réessayer » dans la page, la coquille reste ; relu au clic`, async ({ page, login }) => {
    await login()
    await routeOnce(page, (u) => u.pathname === '/api/cards', (route) => route.fulfill(reply))
    await page.goto('/global-collection')
    await expect(page.getByRole('button', { name: 'Réessayer' })).toBeVisible()
    await expect(page.locator('nav.hidden a')).toHaveCount(13)
    await page.getByRole('button', { name: 'Réessayer' }).click()
    await expect(cards(page)).toHaveCount(50)
  })
}

for (const [label, reply] of FAILS) {
  test(`« n à toi » illisible (${label}) : le bandeau du catalogue reste, sans « à toi »`, async ({ page, login }) => {
    await login()
    await routeOnce(page, isMineApi, (route) => route.fulfill(reply))
    await page.goto('/global-collection')
    const rarities = header(page).getByRole('list', { name: 'Cartes par rareté' })
    await expect(rarities).toHaveAttribute('data-ready', '')
    await expect(rarities.locator('li')).toHaveText(COUNTS.map(([code, n]) => new RegExp(`^${code} .* ${formatInt(n)}$`)))
    await expect(header(page)).not.toContainText('à toi')
  })
}

test('360 px : sans défilement horizontal, outils et signets de 44 px', async ({ page, login }) => {
  await login()
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/global-collection')
  await expect(cards(page)).toHaveCount(50)
  await expect(header(page).locator('li').first()).toContainText('à toi')
  // Les six raretés entières à l'écran : aucune rangée à faire défiler sans élément focalisable (axe à 360 px : a11y.spec.ts).
  for (const li of await header(page).locator('li').all()) await expect(li).toBeInViewport({ ratio: 1 })
  await noSideScroll(page)
  // Rangée des filtres défilée jusqu'au bout : la dernière pastille sort de la zone estompée par le masque (les 15 % de droite).
  const row = page.getByRole('button', { name: 'Pas encore à moi', exact: true }).locator('..')
  await row.evaluate((el) => { el.scrollLeft = el.scrollWidth })
  const [r, last] = [(await row.boundingBox())!, (await page.getByRole('button', { name: 'C', exact: true }).boundingBox())!]
  expect(last.x + last.width).toBeLessThanOrEqual(r.x + r.width * 0.85)
  const name = (await cards(page).first().locator('h3').textContent())!
  for (const b of [
    page.getByRole('button', { name: 'Rechercher', exact: true }), page.getByRole('combobox', { name: 'Trier les cartes' }),
    page.getByRole('button', { name: 'Liste de souhaits', exact: true }), page.getByRole('button', { name: 'Pas encore à moi', exact: true }),
    page.getByRole('button', { name: 'L', exact: true }), mark(page, name),
  ]) {
    await expect(b).toBeVisible()
    await expectTargets(b)
  }
})

test('décomptes du catalogue complet (rea-recap §1.2) : aucun nombre ne déborde de sa rareté, du téléphone au bureau', async ({ page, login }) => {
  await login()
  const full = { L: 1761, UR: 12368, SR: 66788, R: 179657, PC: 516762, C: 1996125 }
  await page.route((u) => isCardsApi(u.href), async (r) => {
    const res = await r.fetch()
    const body = await res.json()
    await r.fulfill({ response: res, json: body.rarityCounts ? { ...body, total: 2773461, rarityCounts: full } : body })
  })
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/global-collection')
  const list = header(page).getByRole('list', { name: 'Cartes par rareté' })
  await expect(list.locator('li').last()).toContainText(`${formatInt(full.C)} 0 à toi`)
  // Plus petite largeur de chaque gabarit du bandeau : téléphone, trois par ligne (md), six sous le total, tout sur une ligne.
  for (const width of [360, 768, 1180, 1440]) {
    await page.setViewportSize({ width, height: 800 })
    for (const el of [...await list.locator('li').all(), list]) {
      expect(await el.evaluate((e) => e.scrollWidth <= e.clientWidth), `${width} px : ${await el.textContent()}`).toBe(true)
    }
    await noSideScroll(page)
  }
})
