import { randomUUID } from 'node:crypto'
import type { Locator, Page } from '@playwright/test'
import {
  befriend, expect, expectTargets, FAILS, giveCopies, hidePresence, hydrated, makeGuild, makePlayer, makePrivate, MIN_TARGET,
  noSideScroll, routeOnce, seenAgo, sql, test, toasts,
} from './fixtures'

// Les workers partagent la base du banc : chaque test a ses joueurs, supprimés à la fin (amitiés et échanges suivent en cascade).
const trash: string[] = []
test.afterEach(() => void sql(`delete from auth.users where id = any(string_to_array(:'uids', ',')::uuid[])`, { uids: trash.splice(0).join(',') }))

type User = { uid: string; username: string }
const player = (opts?: Parameters<typeof makePlayer>[0]): User => {
  const u = makePlayer(opts)
  trash.push(u.uid)
  return u
}
// Demande en attente de `from` vers `to`, posée par SQL ; renvoie son id.
const ask = (from: User, to: User) =>
  sql(`insert into public.friendships (requester_id, addressee_id) values (:'r', :'a') returning id`, { r: from.uid, a: to.uid })

// Page lue et hydratée : data-ready est posé par le client après la première lecture. À froid, une seconde lecture suit la première
// lecture de la cloche (version du store, double lecture admise) : attendue aussi, pour qu'aucune route posée ensuite ne la prenne.
async function open(page: Page) {
  let n = 0
  const both = page.waitForResponse((r) => r.request().method() === 'GET' && new URL(r.url()).pathname === '/api/friends' && ++n === 2)
  await page.goto('/friends')
  await page.locator('main [data-ready]').waitFor()
  await both
}
const section = (page: Page, title: string) =>
  page.locator('main section').filter({ has: page.getByRole('heading', { level: 2, name: title, exact: true }) })
const results = (page: Page) => page.getByRole('list', { name: 'Résultats de la recherche' }).getByRole('listitem')
const field = (page: Page) => page.locator('#friend-list-search')
const NO_FRIENDS = 'Tu n\'as pas encore d\'amis. Cherche un joueur par son pseudo.'
const badge = (page: Page) => page.locator('button[aria-label="Notifications"] + span')
const onBody = (page: Page) => page.evaluate(() => document.activeElement === document.body)
const SHORT = 'La recherche demande au moins 2 caractères'
// Onglets « Mes amis » (amis) et « Demandes » (reçues, envoyées) ; nom suivi du compteur (« Demandes 1 à traiter »).
const tab = (page: Page, name: 'Mes amis' | 'Demandes') => page.getByRole('tab', { name: new RegExp(`^${name}`) })
// Menu « … » d'un ami (E16) et ses éléments.
const more = (page: Page, u: User) => page.getByRole('button', { name: `Autres actions pour ${u.username}`, exact: true })
const item = (page: Page, name: string) => page.getByRole('menu').getByRole('menuitem', { name, exact: true })
// Badge Amis de la barre latérale (bureau) : demandes reçues, relu par la boutique (J12).
const navBadge = (page: Page) => page.locator('nav.hidden a[href="/friends"] + span[aria-hidden="true"]')
const quota = (page: Page) => page.getByRole('region', { name: 'Défis du jour' })
const LIMIT = 'Limite quotidienne de défis atteinte'

// Réponse retenue jusqu'à release() ; fetched se résout dès que la requête est interceptée.
function hold() {
  let release = () => {}
  const held = new Promise<void>((r) => { release = r })
  let seen = () => {}
  const fetched = new Promise<void>((r) => { seen = r })
  return { release, held, fetched, seen }
}

// Lignes dans l'ordre, chacune portant le pseudo (l'initiale de l'avatar le précède).
const names = (users: User[]) => users.map((u) => new RegExp(u.username))

// Retour sur /friends gardée par Activity (lien hydraté, document marqué) ; la relecture du réaffichage attend release().
async function reshowHeld(page: Page): Promise<() => void> {
  const { release, held, fetched, seen } = hold()
  await routeOnce(page, '**/api/friends', async (route) => {
    seen()
    await held
    await route.fallback()
  })
  const nav = page.locator('nav a[href="/collection"]').first()
  await hydrated(nav)
  // Marqueur du document : un rechargement complet l'efface, et la page gardée par Activity avec lui.
  await page.evaluate(() => void Object.assign(window, { __spa: true }))
  await nav.click()
  await expect(page).toHaveURL('/collection')
  await page.locator('nav a[href="/friends"]').first().click()
  await expect(page).toHaveURL('/friends')
  expect(await page.evaluate(() => '__spa' in window), 'rechargement complet : la page n\'est plus celle gardée par Activity').toBe(true)
  await fetched
  return release
}

// Clavier : focus puis Entrée.
async function press(page: Page, target: Locator) {
  await target.focus()
  await page.keyboard.press('Enter')
}

async function search(page: Page, q: string) {
  await field(page).fill(q)
  await field(page).press('Enter')
}

test('h1 « Amis », #friend-list-search rendu une seule fois, onglets « Mes amis » et « Demandes », trois sections vides, défis du jour, aide', async ({ page, login }) => {
  trash.push((await login()).uid)
  await open(page)
  await expect(page.locator('main h1')).toHaveText('Amis')
  await expect(page.locator('#friend-list-search')).toHaveCount(1)
  await expect(page.getByRole('searchbox', { name: 'Rechercher un joueur' })).toHaveAttribute('id', 'friend-list-search')
  // Colonne « Ajouter un ami » (M .ajout) : le champ, « Rechercher » et son aide.
  const add = page.getByRole('region', { name: 'Ajouter un ami' })
  await expect(add.locator('#friend-list-search')).toHaveCount(1)
  await expect(add.getByRole('button', { name: 'Rechercher', exact: true })).toBeVisible()
  await expect(page.getByRole('tablist', { name: 'Amis et demandes' }).getByRole('tab')).toHaveText([/^Mes amis\s*0$/, /^Demandes\s*0$/])
  await expect(tab(page, 'Mes amis')).toHaveAttribute('aria-selected', 'true')
  // Sections h2 gardées dans les panneaux : « Amis » sous « Mes amis », les deux autres sous « Demandes ».
  await expect(section(page, 'Amis')).toContainText(NO_FRIENDS)
  // Liste vide : le titre « Amis » visible (sur-titre), lu seul seulement au-dessus des groupes « En ligne » et « Hors ligne ».
  expect((await section(page, 'Amis').getByRole('heading', { level: 2 }).boundingBox())!.height).toBeGreaterThan(1)
  await expect(section(page, 'Demandes reçues')).toHaveCount(0)
  await tab(page, 'Demandes').click()
  await expect(section(page, 'Demandes reçues')).toContainText('Aucune demande reçue.')
  await expect(section(page, 'Demandes envoyées')).toContainText('Aucune demande envoyée.')
  await expect(section(page, 'Amis')).toHaveCount(0)
  // « Tout accepter » seulement s'il y a une demande reçue.
  await expect(page.getByRole('button', { name: 'Tout accepter' })).toHaveCount(0)
  // Défis du jour (GET /api/battles, challenge_quota) : aucun défi lancé, 3 par jour sans Pro.
  await expect(quota(page)).toContainText('0 / 3 défis aujourd\'hui')
  await expect(quota(page)).toContainText('Il t\'en reste 3.')
  // « Comment ça marche ? » : « Entre amis », cinq règles.
  await page.getByRole('button', { name: /^Comment ça marche/ }).click()
  const help = page.getByRole('dialog', { name: 'Entre amis' })
  await expect(help.getByRole('listitem')).toHaveCount(5)
  await expect(help.getByRole('listitem').nth(1)).toHaveText(/^Messages privés\. Réservés aux amis, 2\s000 caractères au plus\.$/)
  await help.getByRole('button', { name: 'Compris' }).click()
  await expect(help).toBeHidden()
})

test('PRO et guilde des joueurs (O9) : un ami PRO dans une guilde → la pastille PRO à côté du pseudo, sa guilde dessous ; une demande d\'un profil privé → ni l\'une ni l\'autre', async ({ page, login }) => {
  const me = await login()
  trash.push(me.uid)
  const [friend, shy] = [player({ pro: true }), player({ pro: true })]
  makePrivate(shy)
  befriend(friend, me)
  ask(shy, me)
  const [g, h] = [`Guilde ${randomUUID().slice(0, 8)}`, `Guilde ${randomUUID().slice(0, 8)}`]
  const guilds = [makeGuild(friend, [], g), makeGuild(shy, [], h)]
  try {
    await open(page)
    const row = section(page, 'Amis').getByRole('listitem').filter({ hasText: friend.username })
    await expect(row.getByText('PRO', { exact: true })).toBeVisible()
    await expect(row.getByText(g, { exact: true })).toBeVisible()
    await tab(page, 'Demandes').click()
    const asked = section(page, 'Demandes reçues').getByRole('listitem').filter({ hasText: shy.username })
    await expect(asked).toContainText('Demande reçue')
    await expect(asked).not.toContainText(h)
    await expect(asked.getByText('PRO', { exact: true })).toHaveCount(0)
  } finally {
    for (const id of guilds) sql(`delete from public.guilds where id = :'g'`, { g: id })
  }
})

// Les deux lectures de défis du jour en échec : le message et « Réessayer » dans le panneau, la liste d'amis lue quand même.
for (const [label, reply] of FAILS) {
  test(`défis du jour en échec (${label}) : « Réessayer » dans le panneau, qui rend le quota`, async ({ page, login }) => {
    trash.push((await login()).uid)
    await routeOnce(page, '**/api/battles', (r) => r.fulfill(reply))
    await open(page)
    await expect(section(page, 'Amis')).toContainText(NO_FRIENDS)
    await expect(quota(page).getByRole('alert')).toHaveText('Tes défis du jour n\'ont pas pu être chargés.')
    await quota(page).getByRole('button', { name: 'Réessayer' }).click()
    // « Réessayer » disparu : le focus au titre du panneau, jamais sur body.
    await expect(quota(page).getByRole('heading', { name: 'Défis du jour' })).toBeFocused()
    await expect(quota(page)).toContainText('0 / 3 défis aujourd\'hui')
    await expect(quota(page).getByRole('alert')).toHaveCount(0)
  })
}

test('recherche d\'un joueur neuf, « Ajouter » : toast, la ligne sous « Demandes envoyées » ; « Retirer » : l\'état vide', async ({ page, login }) => {
  trash.push((await login()).uid)
  const other = player()
  await open(page)
  await search(page, other.username)
  await expect(results(page)).toHaveCount(1)
  await expect(results(page)).toContainText(other.username)
  await results(page).getByRole('button', { name: 'Ajouter' }).click()
  await expect(toasts(page)).toContainText(`Demande envoyée à ${other.username}.`)
  // Statut de relation relu : « Demande envoyée », « En attente », plus de bouton ; le focus parti avec « Ajouter » va au champ.
  await expect(results(page)).toContainText('Demande envoyée')
  await expect(results(page)).toContainText('En attente')
  await expect(results(page).getByRole('button')).toHaveCount(0)
  await expect(field(page)).toBeFocused()
  await tab(page, 'Demandes').click()
  const sent = section(page, 'Demandes envoyées')
  await expect(sent.getByRole('listitem')).toHaveCount(1)
  await expect(sent.getByRole('listitem')).toContainText(other.username)
  await expect(sent.getByRole('listitem')).toContainText('en attente de sa réponse')
  await sent.getByRole('button', { name: 'Retirer' }).click()
  await expect(toasts(page)).toContainText('Demande retirée.')
  // La ligne disparue sous le focus : l'état vide de sa section le prend.
  await expect(sent.getByText('Aucune demande envoyée.', { exact: true })).toBeFocused()
  // La demande retirée : de nouveau « Pas encore ami » et « Ajouter ».
  await expect(results(page)).toContainText('Pas encore ami')
  await expect(results(page).getByRole('button', { name: 'Ajouter' })).toBeVisible()
})

test('statut de relation dans la recherche : déjà ami, demande envoyée, te demande en ami (« Accepter »), pas encore ami ; le compteur Amis retombe', async ({ page, login }) => {
  const me = await login()
  trash.push(me.uid)
  const prefix = `zq${randomUUID().replaceAll('-', '').slice(0, 8)}`
  const [friend, asked, asker, stranger] = ['a', 'b', 'c', 'd'].map((x) => player({ username: `${prefix}${x}` }))
  befriend(me, friend)
  ask(me, asked)
  ask(asker, me)
  await open(page)
  await expect(navBadge(page)).toHaveText('1')
  await search(page, prefix)
  await expect(results(page)).toHaveText(names([friend, asked, asker, stranger]))
  const hit = (u: User) => results(page).filter({ hasText: u.username })
  await expect(hit(friend)).toContainText('Déjà ami')
  await expect(hit(friend).getByRole('button')).toHaveCount(0)
  await expect(hit(asked)).toContainText('Demande envoyée')
  await expect(hit(asked)).toContainText('En attente')
  await expect(hit(asked).getByRole('button')).toHaveCount(0)
  await expect(hit(asker)).toContainText('Te demande en ami')
  await expect(hit(stranger)).toContainText('Pas encore ami')
  await expect(hit(stranger).getByRole('button', { name: 'Ajouter' })).toHaveAccessibleDescription(stranger.username)
  // « Accepter » dans la recherche : l'amitié, la ligne en « Déjà ami », le focus au champ ; la boutique relue, le badge Amis tombe.
  const accept = hit(asker).getByRole('button', { name: 'Accepter', exact: true })
  await expect(accept).toHaveAccessibleDescription(asker.username)
  await accept.click()
  await expect(toasts(page)).toContainText(`${asker.username} fait maintenant partie de tes amis.`)
  await expect(hit(asker)).toContainText('Déjà ami')
  await expect(field(page)).toBeFocused()
  await expect(navBadge(page)).toHaveCount(0)
  await expect(section(page, 'Amis').getByRole('listitem')).toHaveCount(2)
})

test('une recherche d\'un caractère : le message, sans requête, les résultats d\'avant effacés ; un préfixe inconnu : « Aucun joueur ne correspond. »', async ({ page, login }) => {
  trash.push((await login()).uid)
  const other = player()
  const asked: string[] = []
  page.on('request', (r) => {
    const u = new URL(r.url())
    if (u.pathname === '/api/friends/search') asked.push(u.searchParams.get('q') ?? '')
  })
  await open(page)
  await search(page, other.username)
  await expect(results(page)).toHaveCount(1)
  // Fin de la recherche annoncée par la région role=status.
  const count = page.locator('main [role=status] p')
  await expect(count).toHaveText('1 joueur trouvé.')
  // Même recherche, même compte : le texte est remonté (clé), donc annoncé de nouveau.
  await count.evaluate((p) => { p.dataset.seen = '' })
  const again = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/friends/search')
  await search(page, other.username)
  await again
  await expect(count).not.toHaveAttribute('data-seen')
  await expect(count).toHaveText('1 joueur trouvé.')
  await search(page, ' a ')
  await expect(page.locator('main').getByRole('alert')).toHaveText(SHORT)
  await expect(field(page)).toHaveAttribute('aria-invalid', 'true')
  await expect(results(page)).toHaveCount(0)
  // Une vraie recherche ensuite : la requête observée prouve que l'écoute marche, et qu'elle est la seule.
  const q = `zz${randomUUID().slice(-10)}`
  const sent = page.waitForRequest((r) => new URL(r.url()).pathname === '/api/friends/search')
  await search(page, q)
  await sent
  await expect(page.locator('main [role=status]').getByText('Aucun joueur ne correspond.', { exact: true })).toBeVisible()
  await expect(page.locator('main').getByRole('alert')).toHaveCount(0)
  expect(asked).toEqual([other.username, other.username, q])
  // Recherche en échec : le repli, sans aria-invalid (seul le message de longueur rend le champ invalide).
  await routeOnce(page, (u) => u.pathname === '/api/friends/search', (r) => r.fulfill({ status: 500 }))
  await search(page, q)
  await expect(page.locator('main').getByRole('alert')).toHaveText('La recherche n\'a pas abouti.')
  await expect(field(page)).not.toHaveAttribute('aria-invalid')
})

test('demande reçue → « Accepter » : toast, compteurs relus, la ligne sous « Amis », « Échanger » vers /trades/new?with=<id>', async ({ page, login }) => {
  const me = await login()
  trash.push(me.uid)
  const other = player()
  ask(other, me)
  await open(page)
  // « Demandes 1 », en rouge et dit « à traiter » ; la barre latérale compte la demande.
  await expect(tab(page, 'Demandes')).toHaveAccessibleName('Demandes 1 à traiter')
  await expect(navBadge(page)).toHaveText('1')
  await tab(page, 'Demandes').click()
  const received = section(page, 'Demandes reçues')
  await expect(received.getByRole('listitem')).toHaveCount(1)
  await expect(received.getByRole('listitem')).toContainText(other.username)
  await expect(received.getByRole('listitem')).toContainText('Demande reçue à l\'instant')
  await received.getByRole('button', { name: 'Accepter', exact: true }).click()
  await expect(toasts(page)).toContainText(`${other.username} fait maintenant partie de tes amis.`)
  await expect(received.getByText('Aucune demande reçue.', { exact: true })).toBeFocused()
  // useShop().reload() après la réponse : le badge Amis tombe sans navigation.
  await expect(navBadge(page)).toHaveCount(0)
  await expect(tab(page, 'Mes amis')).toHaveAccessibleName('Mes amis 1')
  await tab(page, 'Mes amis').click()
  const row = section(page, 'Amis').getByRole('listitem')
  await expect(row).toHaveCount(1)
  await expect(row).toContainText(other.username)
  await expect(row.getByRole('link', { name: 'Échanger' })).toHaveAttribute('href', `/trades/new?with=${other.uid}`)
})

test('demande arrivée sur /friends : le poll de 30 s de la cloche la signale, la page la relit sans navigation ; masquée par Activity, elle ne lit rien', async ({ page, login }) => {
  const me = await login()
  trash.push(me.uid)
  const [a, b] = [player(), player()]
  const friendsReads: string[] = []
  page.on('request', (r) => { if (new URL(r.url()).pathname === '/api/friends') friendsReads.push(r.method()) })
  await page.clock.install()
  // Badge lu une première fois (aucune non lue) avant la demande, la page relue derrière lui (open) : seul le poll suivant la voit.
  await open(page)
  await tab(page, 'Demandes').click()
  const received = section(page, 'Demandes reçues')
  await expect(received).toContainText('Aucune demande reçue.')
  // wm.friend_request écrit la demande et sa notification friend_request (M4-12).
  sql(`select wm.friend_request(:'a', :'me')`, { a: a.uid, me: me.uid })
  await page.clock.runFor(30_000)
  await expect(badge(page)).toHaveText('1')
  await expect(received.getByRole('listitem')).toHaveText(names([a]))
  await expect(page).toHaveURL('/friends')
  // Montage, première lecture de la cloche, poll de 30 s.
  expect(friendsReads).toEqual(['GET', 'GET', 'GET'])

  // Page cachée par Activity (lien hydraté, document marqué) : abonnement retiré, le badge change sans relecture de /api/friends.
  const nav = page.locator('nav a[href="/collection"]').first()
  await hydrated(nav)
  await page.evaluate(() => void Object.assign(window, { __spa: true }))
  await nav.click()
  await expect(page).toHaveURL('/collection')
  sql(`select wm.friend_request(:'b', :'me')`, { b: b.uid, me: me.uid })
  await page.clock.runFor(30_000)
  await expect(badge(page)).toHaveText('2')
  expect(friendsReads).toEqual(['GET', 'GET', 'GET'])
  await page.locator('nav a[href="/friends"]').first().click()
  await expect(page).toHaveURL('/friends')
  expect(await page.evaluate(() => '__spa' in window), 'rechargement complet : la page n\'est plus celle gardée par Activity').toBe(true)
  await expect(received.getByRole('listitem')).toHaveText(names([b, a]))
})

test('« 9+ » (douze non lues) : une demande arrivée sur /friends est relue au poll suivant, compte inchangé', async ({ page, login }) => {
  const me = await login()
  trash.push(me.uid)
  const a = player()
  sql(`insert into public.notifications (user_id, type, data) select :'uid', 'trade_received', jsonb_build_object('trade_id',
gen_random_uuid(), 'user_id', gen_random_uuid(), 'username', 'Alice') from generate_series(1, 12)`, { uid: me.uid })
  await page.clock.install()
  await open(page)
  await tab(page, 'Demandes').click()
  await expect(badge(page)).toHaveText('9+')
  sql(`select wm.friend_request(:'a', :'me')`, { a: a.uid, me: me.uid })
  await page.clock.runFor(30_000)
  await expect(section(page, 'Demandes reçues').getByRole('listitem')).toHaveText(names([a]))
  await expect(badge(page)).toHaveText('9+')
})

test('relecture de fond : « Retirer » focalisé sur une demande envoyée que l\'autre accepte → la ligne passe sous « Amis », le focus à l\'état vide des envoyées', async ({ page, login }) => {
  const me = await login()
  trash.push(me.uid)
  const b = player()
  const id = ask(me, b)
  await page.clock.install()
  await open(page)
  await tab(page, 'Demandes').click()
  const sent = section(page, 'Demandes envoyées')
  await sent.getByRole('button', { name: 'Retirer' }).focus()
  // B accepte ailleurs ; la cloche le voit au poll suivant (friend_accepted).
  sql(`select wm.friend_action(:'b', :'id', 'accept')`, { b: b.uid, id })
  await page.clock.runFor(30_000)
  await expect(sent.getByText('Aucune demande envoyée.', { exact: true })).toBeFocused()
  expect(await onBody(page)).toBe(false)
  await expect(tab(page, 'Mes amis')).toHaveAccessibleName('Mes amis 1')
  await tab(page, 'Mes amis').click()
  await expect(section(page, 'Amis').getByRole('listitem')).toHaveText(names([b]))
})

test('relecture de fond en échec : la liste reste, sans alerte ; la suivante la met à jour', async ({ page, login }) => {
  const me = await login()
  trash.push(me.uid)
  const [a, b] = [player(), player()]
  ask(a, me)
  await page.clock.install()
  await open(page)
  await tab(page, 'Demandes').click()
  const received = section(page, 'Demandes reçues')
  await expect(received.getByRole('listitem')).toHaveText(names([a]))
  sql(`select wm.friend_request(:'b', :'me')`, { b: b.uid, me: me.uid })
  await routeOnce(page, '**/api/friends', (r) => r.fulfill({ status: 500 }))
  const failed = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/friends' && r.status() === 500)
  await page.clock.runFor(30_000)
  await failed
  // Le temps que la page applique l'échec si elle ne le gardait pas pour elle.
  await page.evaluate(() => new Promise((r) => setTimeout(r, 300)))
  await expect(received.getByRole('listitem')).toHaveText(names([a]))
  await expect(page.locator('main').getByRole('alert')).toHaveCount(0)
  await page.clock.runFor(30_000)
  await expect(received.getByRole('listitem')).toHaveText(names([b, a]))
})

test('deux demandes reçues → « Tout accepter » au clavier : « 2 demandes acceptées. », focus sur l\'état vide des reçues, les deux amis sous « Mes amis »', async ({ page, login }) => {
  const me = await login()
  trash.push(me.uid)
  const [a, b, old] = [player(), player(), player()]
  ask(a, me)
  ask(b, me)
  // Ami posé après les demandes : la liste (plus récente d'abord) le met en tête, avant les deux amis ajoutés.
  befriend(old, me)
  await open(page)
  await tab(page, 'Demandes').click()
  const received = section(page, 'Demandes reçues')
  await expect(received.getByRole('listitem')).toHaveCount(2)
  await expect(navBadge(page)).toHaveText('2')
  await page.getByRole('button', { name: 'Tout accepter' }).focus()
  await page.keyboard.press('Enter')
  await expect(toasts(page)).toContainText('2 demandes acceptées.')
  // La boutique relue : le badge Amis de la barre latérale tombe.
  await expect(navBadge(page)).toHaveCount(0)
  // Les amis ajoutés sont sous l'autre onglet : le focus reste sous « Demandes », à l'état vide des reçues.
  await expect(received.getByText('Aucune demande reçue.', { exact: true })).toBeFocused()
  expect(await onBody(page)).toBe(false)
  await expect(page.getByRole('button', { name: 'Tout accepter' })).toHaveCount(0)
  await tab(page, 'Mes amis').click()
  await expect(section(page, 'Amis').getByRole('listitem')).toHaveText(names([old, b, a]))
})

test('retrait d\'un ami avec un échange en attente : modale, toast, focus sur l\'état vide, échange annulé, nouvelle demande possible', async ({ page, login }) => {
  const me = await login()
  trash.push(me.uid)
  const other = player()
  const fid = befriend(me, other)
  const [copy] = giveCopies(me, 'C')
  const trade = sql(`select wm.create_trade(:'me', :'other', jsonb_build_array(jsonb_build_object('user_card_id', id, 'card_id', card_id,
  'offered_by', user_id))) ->> 'id' from public.user_cards where id = :'copy'`, { me: me.uid, other: other.uid, copy })
  await open(page)
  const friends = section(page, 'Amis')
  // E16 : « Retirer de mes amis » dans le menu « … » de la ligne.
  await more(page, other).click()
  await item(page, 'Retirer de mes amis').click()
  const dialog = page.getByRole('dialog', { name: `Retirer ${other.username} de tes amis ?` })
  await expect(dialog.getByRole('heading')).toHaveText(`Retirer ${other.username} de tes amis ?`)
  await expect(dialog).toContainText(`${other.username} ne sera plus dans tes amis.`)
  await expect(dialog.getByText('Les échanges en attente entre vous seront annulés.', { exact: true })).toBeVisible()
  // La croix (jamais « Fermer » seul), puis « Annuler » et « Retirer ».
  await expect(dialog.getByRole('button')).toHaveText(['', 'Annuler', 'Retirer'])
  await expect(dialog.getByRole('button').first()).toHaveAccessibleName('Fermer la fenêtre de retrait')
  // DELETE retenu : ni Échap, ni le voile, ni « Annuler » ne ferment la modale pendant le retrait.
  const { release, held } = hold()
  await routeOnce(page, `**/api/friends/${fid}`, async (route) => {
    await held
    await route.fallback()
  })
  const sent = page.waitForRequest((r) => r.method() === 'DELETE')
  await dialog.getByRole('button', { name: 'Retirer' }).click()
  await sent
  await page.keyboard.press('Escape')
  await page.mouse.click(4, 4)
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Annuler' })).toHaveAttribute('aria-disabled', 'true')
  release()
  await expect(toasts(page)).toContainText(`${other.username} a été retiré de tes amis.`)
  await expect(dialog).toBeHidden()
  // Après le démontage de la modale (focus rendu au « Retirer » de la ligne, puis la ligne retirée) : l'état vide de « Amis ».
  await expect(friends.getByText(NO_FRIENDS, { exact: true })).toBeFocused()
  expect(sql(`select status from public.trades where id = :'t'`, { t: trade })).toBe('cancelled')
  // Une nouvelle demande passe ensuite.
  await search(page, other.username)
  await results(page).getByRole('button', { name: 'Ajouter' }).click()
  await expect(toasts(page)).toContainText(`Demande envoyée à ${other.username}.`)
  await tab(page, 'Demandes').click()
  await expect(section(page, 'Demandes envoyées').getByRole('listitem')).toContainText(other.username)
})

test('une ligne d\'ami : le profil, « Message » (vers /dms?with=<id>), « Échanger », et le menu « … » au clavier (Voir le profil, Défier, Retirer de mes amis)', async ({ page, login }) => {
  const me = await login()
  trash.push(me.uid)
  const other = player()
  befriend(other, me)
  await open(page)
  const row = section(page, 'Amis').getByRole('listitem')
  await expect(row).toHaveCount(1)
  const profile = `/profile/${encodeURIComponent(other.username)}`
  await expect(row.getByRole('link')).toHaveCount(3)
  await expect(row.getByRole('link', { name: other.username, exact: true })).toHaveAttribute('href', profile)
  await expect(row.getByRole('link', { name: 'Message', exact: true })).toHaveAttribute('href', `/dms?with=${other.uid}`)
  await expect(row.getByRole('link', { name: 'Échanger', exact: true })).toHaveAttribute('href', `/trades/new?with=${other.uid}`)
  // Nom = texte visible ; le pseudo du joueur en description.
  for (const name of ['Message', 'Échanger']) await expect(row.getByRole('link', { name, exact: true })).toHaveAccessibleDescription(other.username)
  // Un seul bouton : « … », qui ouvre un menu.
  const button = more(page, other)
  await expect(row.getByRole('button')).toHaveCount(1)
  await expect(button).toHaveAttribute('aria-haspopup', 'menu')
  await expect(button).toHaveAttribute('aria-expanded', 'false')
  await button.focus()
  await page.keyboard.press('Enter')
  await expect(button).toHaveAttribute('aria-expanded', 'true')
  const menu = page.getByRole('menu', { name: `Actions pour ${other.username}` })
  await expect(menu.getByRole('menuitem')).toHaveText(['Voir le profil', `Défier ${other.username}`, 'Retirer de mes amis'])
  await expect(item(page, 'Voir le profil')).toHaveAttribute('href', profile)
  // Flèches en boucle, Début, Fin ; Échap ferme et rend le focus au bouton.
  await expect(item(page, 'Voir le profil')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(item(page, `Défier ${other.username}`)).toBeFocused()
  await page.keyboard.press('End')
  await expect(item(page, 'Retirer de mes amis')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(item(page, 'Voir le profil')).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(item(page, 'Retirer de mes amis')).toBeFocused()
  await page.keyboard.press('Home')
  await expect(item(page, 'Voir le profil')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(button).toBeFocused()
  await expect(button).toHaveAttribute('aria-expanded', 'false')
  // Flèche vers le bas sur le bouton : ouvert sur le premier élément ; un clic ailleurs le ferme.
  await page.keyboard.press('ArrowDown')
  await expect(item(page, 'Voir le profil')).toBeFocused()
  await page.locator('main h1').click()
  await expect(menu).toHaveCount(0)
  // « Voir le profil » mène au profil.
  await button.click()
  await item(page, 'Voir le profil').click()
  await expect(page).toHaveURL(profile)
})

test('« Défier » du menu « … » : la bataille créée, l\'arène ouverte, « Défi envoyé à X. »', async ({ page, login }) => {
  const me = await login()
  trash.push(me.uid)
  const other = player()
  befriend(other, me)
  await open(page)
  await more(page, other).click()
  await item(page, `Défier ${other.username}`).click()
  await expect(page).toHaveURL(/\/battle\/[0-9a-f-]{36}$/)
  await expect(toasts(page)).toContainText(`Défi envoyé à ${other.username}.`)
  expect(sql(`select count(*) from public.battles where challenger_id = :'me' and opponent_id = :'o'`, { me: me.uid, o: other.uid })).toBe('1')
})

test('« Défier » refusé (429) : le message du serveur en toast, la page reste, aucune bataille, le focus au « … », le quota relu', async ({ page, login }) => {
  const me = await login()
  trash.push(me.uid)
  const [other, third] = [player(), player()]
  befriend(other, me)
  befriend(third, me)
  await open(page)
  await expect(quota(page)).toContainText('0 / 3 défis aujourd\'hui')
  // Un défi lancé ailleurs après la lecture : seule la relecture du quota le montre.
  sql(`select wm.battle_create(:'a', :'b')`, { a: me.uid, b: third.uid })
  await routeOnce(page, '**/api/battles', (r) => r.fulfill({ status: 429, json: { status: 429, error: LIMIT, message: LIMIT } }),
    (r) => r.request().method() === 'POST')
  await more(page, other).click()
  await item(page, `Défier ${other.username}`).click()
  await expect(toasts(page)).toContainText(LIMIT)
  await expect(quota(page)).toContainText('1 / 3 défis aujourd\'hui')
  await expect(more(page, other)).toBeFocused()
  await expect(page).toHaveURL('/friends')
  expect(sql(`select count(*) from public.battles where challenger_id = :'me' and opponent_id = :'o'`, { me: me.uid, o: other.uid })).toBe('0')
})

test('menu « … » ouvert, page quittée puis retrouvée par l\'historique (Activity) : le menu fermé, le « … » replié', async ({ page, login }) => {
  const me = await login()
  trash.push(me.uid)
  const other = player()
  befriend(other, me)
  await open(page)
  // Une entrée d'historique sans rechargement (lien hydraté, document marqué), puis retour sur /friends gardée par Activity.
  const nav = page.locator('nav a[href="/collection"]').first()
  await hydrated(nav)
  await page.evaluate(() => void Object.assign(window, { __spa: true }))
  await nav.click()
  await expect(page).toHaveURL('/collection')
  await page.goBack()
  await expect(page).toHaveURL('/friends')
  // Ouvert au clavier, le focus dans le menu : aucun clic ailleurs ne le ferme avant de quitter la page.
  await press(page, more(page, other))
  await expect(item(page, 'Voir le profil')).toBeFocused()
  await page.goForward()
  await expect(page).toHaveURL('/collection')
  await page.goBack()
  await expect(page).toHaveURL('/friends')
  expect(await page.evaluate(() => '__spa' in window), 'rechargement complet : la page n\'est plus celle gardée par Activity').toBe(true)
  await expect(page.getByRole('menu')).toHaveCount(0)
  await expect(more(page, other)).toHaveAttribute('aria-expanded', 'false')
})

test('amitiés non lues (lecture en échec) : un joueur trouvé, ami compris, sans statut et avec « Ajouter » ; relues, « Déjà ami »', async ({ page, login }) => {
  const me = await login()
  trash.push(me.uid)
  const other = player()
  befriend(other, me)
  for (let i = 0; i < 2; i++) await routeOnce(page, '**/api/friends', (r) => r.fulfill({ status: 500 }))
  await open(page)
  await expect(page.getByRole('button', { name: 'Réessayer' })).toBeVisible()
  await search(page, other.username)
  const hit = results(page)
  await expect(hit).toHaveCount(1)
  // Jamais « Pas encore ami » affirmé sans les amitiés lues.
  await expect(hit.locator('small')).toHaveCount(0)
  await expect(hit.getByRole('button', { name: 'Ajouter' })).toBeVisible()
  await page.getByRole('button', { name: 'Réessayer' }).click()
  await expect(hit).toContainText('Déjà ami')
  await expect(hit.getByRole('button')).toHaveCount(0)
})

// 500, ou 200 au corps illisible (api() rend null) : la page atteint son état d'échec, jamais un chargement sans fin.
for (const [label, reply] of FAILS) {
  test(`lecture en échec (${label}) : « Impossible de charger cette page. » et « Réessayer », qui rend les sections`, async ({ page, login }) => {
    trash.push((await login()).uid)
    // Les deux lectures de l'arrivée à froid (montage, première lecture de la cloche) : sinon la seconde rendrait la page seule.
    for (let i = 0; i < 2; i++) await routeOnce(page, '**/api/friends', (r) => r.fulfill(reply))
    await open(page)
    await expect(page.locator('main').getByRole('alert')).toHaveText('Impossible de charger cette page.')
    await expect(section(page, 'Demandes reçues')).toHaveCount(0)
    await expect(page.getByRole('tab')).toHaveCount(0)
    await page.getByRole('button', { name: 'Réessayer' }).click()
    await expect(page.getByRole('tab')).toHaveCount(2)
    // « Réessayer » disparu sous le focus : la section de l'onglet affiché le prend.
    await expect(section(page, 'Amis').getByText(NO_FRIENDS, { exact: true })).toBeFocused()
  })
}

test('clavier : Tab jusqu\'à la recherche, saisie, Entrée, Tab jusqu\'à « Ajouter », Entrée → toast ; « Refuser » : focus à la ligne suivante', async ({ page, login }) => {
  const me = await login()
  trash.push(me.uid)
  const [other, a, b] = [player(), player(), player()]
  ask(a, me)
  ask(b, me)
  await open(page)
  for (let i = 0; i < 40 && !(await field(page).evaluate((e) => e === document.activeElement)); i++) await page.keyboard.press('Tab')
  await expect(field(page)).toBeFocused()
  await page.keyboard.type(other.username)
  await page.keyboard.press('Enter')
  const add = results(page).getByRole('button', { name: 'Ajouter' })
  await expect(add).toBeVisible()
  for (let i = 0; i < 5 && !(await add.evaluate((e) => e === document.activeElement)); i++) await page.keyboard.press('Tab')
  await expect(add).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(toasts(page)).toContainText(`Demande envoyée à ${other.username}.`)
  // Le toast part avant la relecture, que act() attend en gardant sa garde : le statut relu « En attente » en est le signe.
  await expect(results(page)).toContainText('En attente')
  await press(page, tab(page, 'Demandes'))
  await expect(section(page, 'Demandes envoyées').getByRole('listitem')).toContainText(other.username)

  // Plus récente d'abord : b, puis a. « Refuser » sur b : la ligne de a prend sa place, et le focus va à son « Refuser » (même contrôle :
  // Entrée de nouveau refuse, jamais n'accepte).
  const received = section(page, 'Demandes reçues')
  const refuse = received.getByRole('button', { name: 'Refuser' })
  await expect(received.getByRole('listitem')).toHaveText(names([b, a]))
  await expect(refuse.first()).not.toHaveAttribute('aria-disabled')
  await expect(navBadge(page)).toHaveText('2')
  await refuse.first().focus()
  await page.keyboard.press('Enter')
  await expect(toasts(page)).toContainText('Demande refusée.')
  await expect(received.getByRole('listitem')).toHaveCount(1)
  // La boutique relue après « Refuser » : le badge Amis suit.
  await expect(navBadge(page)).toHaveText('1')
  await expect(refuse).toBeFocused()
  await expect(refuse).toHaveAccessibleDescription(a.username)
  await expect(refuse).not.toHaveAttribute('aria-disabled')
  await page.keyboard.press('Enter')
  await expect(received.getByText('Aucune demande reçue.', { exact: true })).toBeFocused()
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false)
  await expect(navBadge(page)).toHaveCount(0)
  expect(sql(`select count(*) from public.friendships where requester_id in (:'a', :'b')`, { a: a.uid, b: b.uid })).toBe('0')
})

test('360 px, un ami au pseudo de 24 caractères sans coupure : ni main ni la page ne défilent en largeur, onglets, menu et modale compris ; cibles ≥ 44 px', async ({ page, login }) => {
  const me = await login()
  trash.push(me.uid)
  const long = player({ username: `w${randomUUID().replaceAll('-', '').slice(0, 23)}` })
  expect(long.username).toHaveLength(24)
  befriend(me, long)
  ask(player(), me)
  ask(me, player())
  await page.setViewportSize({ width: 360, height: 800 })
  await open(page)
  await expect(section(page, 'Amis').getByRole('listitem')).toContainText(long.username)
  await noSideScroll(page)
  const main = page.locator('main')
  const targets = () => main.getByRole('button').or(main.getByRole('tab')).or(main.locator('section').getByRole('link'))
  const big = async (n: number) => {
    await expect(targets()).toHaveCount(n)
    await expectTargets(...await targets().all())
  }
  // Mes amis : « Comment ça marche ? », deux onglets, « Rechercher », profil, Message, Échanger (icônes au téléphone), « … ».
  await big(8)
  // Menu ouvert : trois éléments de 44 px, rien ne déborde.
  await more(page, long).click()
  const items = page.getByRole('menu').getByRole('menuitem')
  await expect(items).toHaveCount(3)
  for (const i of await items.all()) expect((await i.boundingBox())!.height).toBeGreaterThanOrEqual(MIN_TARGET)
  await noSideScroll(page)
  // Titre de la modale en text-xl : le pseudo sans coupure y passe à la ligne, la boîte ne déborde pas.
  await item(page, 'Retirer de mes amis').click()
  const dialog = page.getByRole('dialog', { name: `Retirer ${long.username} de tes amis ?` })
  await expect(dialog).toBeVisible()
  expect(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(true)
  await dialog.getByRole('button', { name: 'Annuler' }).click()
  await expect(dialog).toBeHidden()
  // Demandes : « Comment ça marche ? », deux onglets, « Rechercher », Tout accepter, Accepter, Refuser, Retirer (envoyée).
  await tab(page, 'Demandes').click()
  await noSideScroll(page)
  await big(8)
})

test('réponse perdue sur « Ajouter » : la relecture montre la demande ; retirée puis ajoutée de nouveau, une demande neuve part', async ({ page, login }) => {
  trash.push((await login()).uid)
  const other = player()
  const keys: string[] = []
  page.on('request', (r) => { if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/friends') keys.push(r.headers()['idempotency-key'] ?? '') })
  await open(page)
  // Le serveur crée la demande, la réponse se perd : issue inconnue, apiOnce garde la clé.
  await routeOnce(page, '**/api/friends', async (route) => {
    await route.fetch()
    await route.abort()
  })
  await search(page, other.username)
  await results(page).getByRole('button', { name: 'Ajouter' }).click()
  // Issue inconnue dite comme telle : la relecture montre ensuite la demande faite.
  await expect(toasts(page)).toContainText('L\'action n\'a pas été confirmée : elle a peut-être eu lieu.')
  await tab(page, 'Demandes').click()
  const sent = section(page, 'Demandes envoyées')
  await expect(sent.getByRole('listitem')).toContainText(other.username)
  await sent.getByRole('button', { name: 'Retirer' }).click()
  await expect(sent.getByText('Aucune demande envoyée.', { exact: true })).toBeVisible()
  // La relecture a vidé les clés gardées : la clé d'avant rejouerait le succès stocké, sans rien créer.
  await results(page).getByRole('button', { name: 'Ajouter' }).click()
  await expect(toasts(page)).toContainText(`Demande envoyée à ${other.username}.`)
  await expect(sent.getByRole('listitem')).toContainText(other.username)
  expect(sql(`select count(*) from public.friendships where addressee_id = :'o'`, { o: other.uid })).toBe('1')
  expect(keys).toHaveLength(2)
  expect(keys[0]).not.toBe(keys[1])
})

test('2xx au corps illisible sur « Ajouter » : l\'issue incertaine, jamais « Demande envoyée à … » ; la relecture montre la demande', async ({ page, login }) => {
  trash.push((await login()).uid)
  const other = player()
  await open(page)
  // Le serveur crée la demande, le corps de la réponse est coupé : apiOnce rend null et garde la clé.
  await routeOnce(page, '**/api/friends', async (route) => {
    await route.fetch()
    await route.fulfill({ status: 200, body: 'x' })
  }, (r) => r.request().method() === 'POST')
  await search(page, other.username)
  await results(page).getByRole('button', { name: 'Ajouter' }).click()
  await expect(toasts(page)).toContainText('L\'action n\'a pas été confirmée : elle a peut-être eu lieu.')
  await expect(toasts(page)).not.toContainText(`Demande envoyée à ${other.username}.`)
  await tab(page, 'Demandes').click()
  await expect(section(page, 'Demandes envoyées').getByRole('listitem')).toContainText(other.username)
})

test('première lecture lente, rendue après la relecture d\'un ajout : jetée, la demande reste affichée', async ({ page, login }) => {
  trash.push((await login()).uid)
  const other = player()
  // Lue tout de suite (aucune demande), rendue après l'ajout.
  const { release, held, fetched, seen } = hold()
  await routeOnce(page, '**/api/friends', async (route) => {
    const res = await route.fetch()
    seen()
    await held
    await route.fulfill({ response: res })
  })
  await page.goto('/friends')
  // Requête partie de l'effet : la page est hydratée.
  await fetched
  await search(page, other.username)
  await results(page).getByRole('button', { name: 'Ajouter' }).click()
  await tab(page, 'Demandes').click()
  const sent = section(page, 'Demandes envoyées')
  await expect(sent.getByRole('listitem')).toContainText(other.username)
  const stale = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/friends' && r.request().method() === 'GET')
  release()
  await stale
  // Le temps que la page l'applique si elle ne la jetait pas.
  await page.evaluate(() => new Promise((r) => setTimeout(r, 300)))
  await expect(sent.getByRole('listitem')).toContainText(other.username)
})

test('relecture en échec après « Refuser », puis « Réessayer » : le chargement jusqu\'à la relecture, jamais l\'ancienne liste', async ({ page, login }) => {
  const me = await login()
  trash.push(me.uid)
  ask(player(), me)
  await open(page)
  await tab(page, 'Demandes').click()
  await routeOnce(page, '**/api/friends', (r) => r.fulfill({ status: 500 }))
  await section(page, 'Demandes reçues').getByRole('button', { name: 'Refuser' }).click()
  await expect(page.locator('main').getByRole('alert')).toHaveText('Impossible de charger cette page.')
  const { release, held } = hold()
  await routeOnce(page, '**/api/friends', async (route) => {
    await held
    await route.fallback()
  })
  await page.getByRole('button', { name: 'Réessayer' }).click()
  await expect(page.locator('main [role=status]').filter({ hasText: 'Chargement des amis' })).toBeVisible()
  await expect(page.getByRole('tabpanel')).toHaveCount(0)
  release()
  await expect(section(page, 'Demandes reçues').getByText('Aucune demande reçue.', { exact: true })).toBeFocused()
})

test('ligne retirée par une relecture sous la modale (réaffichage par Activity) : Échap passe le focus au « … » suivant', async ({ page, login }) => {
  const me = await login()
  trash.push(me.uid)
  const [x, y] = [player(), player()]
  befriend(x, me)
  // y plus récent : en tête de « Amis ».
  const fy = befriend(y, me)
  await open(page)
  const friends = section(page, 'Amis')
  await expect(friends.getByRole('listitem')).toHaveText(names([y, x]))
  // La relecture du retour attend que l'amitié de y soit retirée ailleurs.
  const release = await reshowHeld(page)
  await more(page, y).click()
  await item(page, 'Retirer de mes amis').click()
  const dialog = page.getByRole('dialog', { name: `Retirer ${y.username} de tes amis ?` })
  await expect(dialog).toBeVisible()
  sql(`delete from public.friendships where id = :'f'`, { f: fy })
  release()
  await expect(friends.getByRole('listitem')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(more(page, x)).toBeFocused()
})

test('Échap sur la modale de retrait : le focus revient au « … » qui a ouvert le menu', async ({ page, login }) => {
  const me = await login()
  trash.push(me.uid)
  const x = player()
  befriend(x, me)
  await open(page)
  await more(page, x).click()
  await item(page, 'Retirer de mes amis').click()
  const dialog = page.getByRole('dialog', { name: `Retirer ${x.username} de tes amis ?` })
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(more(page, x)).toBeFocused()
  await expect(page.getByRole('menu')).toHaveCount(0)
})

test('lignes décalées par une relecture sous la modale : après le retrait confirmé, le focus va au « … » de la ligne qui prend sa place', async ({ page, login }) => {
  const me = await login()
  trash.push(me.uid)
  const [x, y, z] = [player(), player(), player()]
  befriend(x, me)
  befriend(y, me)
  await open(page)
  const friends = section(page, 'Amis')
  await expect(friends.getByRole('listitem')).toHaveText(names([y, x]))
  const release = await reshowHeld(page)
  // Modale ouverte sur y, au rang 0 ; la relecture ajoute z, plus récent, en tête : y passe au rang 1.
  await more(page, y).click()
  await item(page, 'Retirer de mes amis').click()
  const dialog = page.getByRole('dialog', { name: `Retirer ${y.username} de tes amis ?` })
  await expect(dialog).toBeVisible()
  befriend(z, me)
  release()
  await expect(friends.getByRole('listitem')).toHaveText(names([z, y, x]))
  await dialog.getByRole('button', { name: 'Retirer' }).click()
  await expect(toasts(page)).toContainText(`${y.username} a été retiré de tes amis.`)
  await expect(friends.getByRole('listitem')).toHaveText(names([z, x]))
  await expect(more(page, x)).toBeFocused()
})

test('ami en ligne retiré : le focus va à la ligne affichée qui prend sa place, pas à celle de l\'ordre du serveur', async ({ page, login }) => {
  const me = await login()
  trash.push(me.uid)
  // Ordre du serveur (la plus récente amitié d'abord) : c, a, b ; affiché : a et b, en ligne, puis c.
  const [b, a, c] = [player(), player(), player()]
  for (const f of [b, a, c]) befriend(f, me)
  seenAgo(a, '1 minute')
  seenAgo(b, '1 minute')
  seenAgo(c, '2 hours')
  await open(page)
  const friends = section(page, 'Amis')
  await expect(friends.getByRole('listitem')).toHaveText(names([a, b, c]))
  await more(page, a).click()
  await item(page, 'Retirer de mes amis').click()
  await page.getByRole('dialog', { name: `Retirer ${a.username} de tes amis ?` }).getByRole('button', { name: 'Retirer' }).click()
  await expect(friends.getByRole('listitem')).toHaveText(names([b, c]))
  await expect(more(page, b)).toBeFocused()
})

test('présence : amis en ligne d\'abord sous « En ligne · 2 », puis « Hors ligne · 2 » ; « En ligne », « Vu il y a 2 h », rien pour qui la masque ; '
  + 'mes lectures me relèvent', async ({ page, login }) => {
  const me = await login()
  const [a, b, c, hidden] = [player(), player(), player(), player()]
  // Dernières visites posées par SQL ; celle du lecteur, par ses propres lectures (access_seen). Ordre du serveur : la plus récente amitié
  // d'abord (hidden, c, b, a).
  for (const f of [a, b, c, hidden]) befriend(f, me)
  seenAgo(a, '1 minute')
  seenAgo(b, '2 hours')
  seenAgo(c, '3 minutes')
  seenAgo(hidden, '1 minute')
  hidePresence(hidden)
  await open(page)
  const friends = section(page, 'Amis')
  await expect(friends.getByRole('heading', { level: 3 })).toHaveText(['En ligne · 2', 'Hors ligne · 2'])
  const rows = friends.getByRole('listitem')
  await expect(rows).toHaveCount(4)
  for (const [i, u, line] of [[0, c, 'En ligne'], [1, a, 'En ligne'], [2, hidden, null], [3, b, 'Vu il y a 2 h']] as const) {
    await expect(rows.nth(i)).toContainText(u.username)
    if (line) await expect(rows.nth(i).locator('small')).toHaveText(line)
    else await expect(rows.nth(i).locator('small')).toHaveCount(0)
  }
  expect(sql(`select last_seen_at > now() - interval '1 minute' from public.profiles where id = :'u'`, { u: me.uid })).toBe('t')
})
