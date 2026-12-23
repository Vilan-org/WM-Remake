import { randomUUID } from 'node:crypto'
import type { Locator, Page, Request } from '@playwright/test'
import { formatMonthYear, ordinal } from '../lib/format.ts'
import {
  befriend, expect, expectTargets, FAILS, giveCopies, hydrated, imageCopy, longUsername, makeGuild, makePlayer, makePrivate, noSideScroll,
  routeOnce, seenAgo, settle, sql, test, titleOf, toasts, UNSURE,
} from './fixtures'

// Les workers partagent la base du banc : chaque test a ses joueurs, supprimés à la fin (amitiés, copies, vitrine et signalements suivent).
const trash: string[] = []
test.afterEach(() => void sql(`delete from auth.users where id = any(string_to_array(:'uids', ',')::uuid[])`, { uids: trash.splice(0).join(',') }))

type User = { uid: string; username: string }
const player = (opts?: Parameters<typeof makePlayer>[0]): User => {
  const u = makePlayer(opts)
  trash.push(u.uid)
  return u
}
const viewer = async (login: () => Promise<User>): Promise<User> => {
  const u = await login()
  trash.push(u.uid)
  return u
}

// Le pseudo lu en clair est encodé dans l'adresse (comme la pastille de /global-collection).
const at = (username: string) => `/profile/${encodeURIComponent(username)}`
// data-ready : le profil lu et, quand la vue est permise, sa vitrine et ses raretés, ou l'échec.
async function open(page: Page, username: string) {
  await page.goto(at(username))
  await page.locator('main [data-ready]').waitFor()
}
// Cache Components garde les pages quittées dans le DOM (display: none) : seul le h1 visible compte.
const h1 = (page: Page) => page.locator('main h1').filter({ visible: true })
const tabs = (page: Page) => page.getByRole('tablist', { name: 'Vues du profil' })
const panel = (page: Page) => page.getByRole('tabpanel')
const grid = (page: Page) => panel(page).locator('div[class*="glow-"]')
const dialogFor = (page: Page, u: User) => page.getByRole('dialog', { name: `Signaler ${u.username}` })
const showcase = (u: User, copy: string, position = 0) =>
  sql(`insert into public.showcase (user_id, position, user_card_id) values (:'uid', :'p'::int, :'copy')`, { uid: u.uid, copy, p: String(position) })
// Demande en attente de `from` vers `to`, posée par SQL.
const ask = (from: User, to: User) =>
  sql(`insert into public.friendships (requester_id, addressee_id) values (:'r', :'a')`, { r: from.uid, a: to.uid })
const reportOf = (from: User, to: User) => sql(`select coalesce(string_agg(reason || ':' || coalesce(details, '<null>'), ','), '')
from public.reports where reporter_id = :'f' and reported_user_id = :'t'`, { f: from.uid, t: to.uid })
const LOAD_FAILED = 'Impossible de charger cette page.'
// Héros du joueur (M .p-hero, Task 16c du M6c) : la région nommée par son pseudo (le h1) ; ses actions, dans l'ordre. « Signaler » est
// dans l'en-tête de la page, hors du héros.
const hero = (page: Page, u: User) => page.getByRole('region', { name: u.username, exact: true })
const actions = (page: Page, u: User) => hero(page, u).locator('a, button')
const posts = (r: Request) => r.method() === 'POST' && new URL(r.url()).pathname === '/api/battles'
const battlesOf = (u: User) => sql(`select count(*) from public.battles where challenger_id = :'uid'`, { uid: u.uid })
const BATTLE_URL = /\/battle\/[0-9a-f-]{36}$/
const LIMIT = 'Limite quotidienne de défis atteinte'
// Cible de 44 px à 0,01 près : la mise en page tombe parfois juste sous le pixel (43,99999 px vu une fois sur trois runs).

test('soi : h1 = son pseudo, « Membre depuis <mois année> », « Modifier mon profil » vers la section « Profil » de /settings (E11), ni « Ajouter en ami » ni « Signaler »', async ({ page, login }) => {
  const me = await viewer(login)
  const since = sql(`select to_json(created_at) #>> '{}' from public.profiles where id = :'uid'`, { uid: me.uid })
  await open(page, me.username)
  await expect(h1(page)).toHaveText(me.username)
  await expect(page.getByText(`Membre depuis ${formatMonthYear(since)}`, { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Modifier mon profil' })).toHaveAttribute('href', '/settings#settings-profile')
  await expect(tabs(page)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Ajouter en ami' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Signaler' })).toHaveCount(0)
})

test('PRO et guilde (O9) : un profil public PRO dans une guilde → la pastille PRO à côté du pseudo et sa guilde dans la méta ; sans guilde → « Sans guilde » ; un profil privé lu par un inconnu → ni l\'une ni l\'autre', async ({ page, login }) => {
  await viewer(login)
  const [owner, loner, shy] = [player({ pro: true }), player(), player({ pro: true })]
  makePrivate(shy)
  const name = `Guilde ${randomUUID().slice(0, 8)}`
  const guild = makeGuild(owner, [], name)
  try {
    await open(page, owner.username)
    await expect(hero(page, owner).getByText('PRO', { exact: true })).toBeVisible()
    await expect(hero(page, owner).getByText(name, { exact: true })).toBeVisible()
    await open(page, loner.username)
    await expect(hero(page, loner).getByText('Sans guilde', { exact: true })).toBeVisible()
    await expect(hero(page, loner).getByText('PRO', { exact: true })).toHaveCount(0)
    await open(page, shy.username)
    await expect(hero(page, shy).getByText('Profil réservé à ses amis', { exact: true })).toBeVisible()
    await expect(hero(page, shy).getByText('PRO', { exact: true })).toHaveCount(0)
    await expect(hero(page, shy).getByText('Sans guilde', { exact: true })).toHaveCount(0)
  } finally {
    sql(`delete from public.guilds where id = :'g'`, { g: guild })
  }
})

test('inconnu public, une copie en vitrine : sa Card, Entrée → la modale au titre de la carte, Échap → focus rendu ; « Collection » : la grille et « Page 1 »', async ({ page, login }) => {
  await viewer(login)
  const owner = player()
  const copy = imageCopy(owner)
  showcase(owner, copy)
  // 51 copies : deux pages de 50, donc la pagination.
  giveCopies(owner, 'C', 50)
  const title = titleOf(copy)
  // Média de l'image (D§3.4) : la modale ouverte depuis la vitrine en donne l'auteur et la licence.
  sql(`insert into wm.card_media (card_id, file, author, license, license_url)
select card_id, 'Zz.jpg', 'Jean Dupont', 'CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0' from public.user_cards where id = :'copy'`, { copy })
  await open(page, owner.username)
  await expect(tabs(page).getByRole('tab', { name: 'Vitrine' })).toHaveAttribute('aria-selected', 'true')
  await expect(grid(page)).toHaveCount(1)
  // Vitrine de M (profil--public) : la carte sur l'aura « vedette » de sa rareté, trois emplacements vides.
  await expect(panel(page).locator('.aura[data-variant="vedette"]')).toHaveCount(1)
  await expect(panel(page).getByRole('list', { name: 'Les 4 cartes de la vitrine' }).getByRole('listitem')).toHaveCount(4)
  const card = panel(page).getByRole('button', { name: title, exact: true })
  await card.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: title })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByText('Texte de l\'article : CC BY-SA 4.0 — crédits sur la page Wikipédia.', { exact: true })).toBeVisible()
  await expect(dialog.getByText('Image : Jean Dupont, CC BY-SA 4.0', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(card).toBeFocused()
  await tabs(page).getByRole('tab', { name: 'Collection' }).click()
  await expect(grid(page)).toHaveCount(50)
  await expect(panel(page).getByText('Page 1 / 2', { exact: true })).toBeVisible()
  await expect(panel(page).getByRole('searchbox', { name: 'Rechercher dans sa collection' })).toHaveAttribute('placeholder', 'Rechercher dans sa collection…')
  // Raretés de la vue « collection » de M, à côté de la recherche.
  await expect(panel(page).getByRole('list', { name: 'Cartes par rareté' }).getByRole('listitem')).toHaveCount(6)
})

test('inconnu public : aucun « Défier », ni « Ami » ; « Ajouter en ami » et « entre amis seulement » au clavier → toast, le focus sur « Demande envoyée », « Envoyée à l\'instant · en attente de sa réponse » (O9), toujours sans « Défier »', async ({ page, login }) => {
  await viewer(login)
  const owner = player()
  await open(page, owner.username)
  await expect(page.getByRole('button', { name: 'Défier' })).toHaveCount(0)
  await expect(hero(page, owner).getByText('Ami', { exact: true })).toHaveCount(0)
  await expect(hero(page, owner).getByText('Messages, échanges et batailles : entre amis seulement.', { exact: true })).toBeVisible()
  const add = page.getByRole('button', { name: 'Ajouter en ami' })
  await add.focus()
  await page.keyboard.press('Enter')
  await expect(toasts(page)).toContainText(`Demande envoyée à ${owner.username}.`)
  await expect(add).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => document.activeElement?.textContent)).toBe('Demande envoyée')
  await expect(hero(page, owner).getByText('Envoyée à l\'instant · en attente de sa réponse', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Défier' })).toHaveCount(0)
})

test('demande envoyée : « Annuler la demande » au clavier → toast « Demande retirée. », plus de demande en base, le focus sur « Ajouter en ami »', async ({ page, login }) => {
  const me = await viewer(login)
  const owner = player()
  ask(me, owner)
  await open(page, owner.username)
  await expect(actions(page, owner)).toHaveText(['Annuler la demande'])
  await expect(hero(page, owner).getByText('Demande envoyée', { exact: true })).toBeVisible()
  const cancel = page.getByRole('button', { name: 'Annuler la demande' })
  await cancel.focus()
  await page.keyboard.press('Enter')
  await expect(toasts(page)).toContainText('Demande retirée.')
  await expect(page.getByRole('button', { name: 'Ajouter en ami' })).toBeFocused()
  expect(sql(`select count(*) from public.friendships where requester_id = :'me'`, { me: me.uid })).toBe('0')
})

test('demande reçue hier : « Accepter sa demande », « Refuser » et « <pseudo> t\'a demandé en ami hier. » (O9) ; « Refuser » au clavier → toast « Demande refusée. », plus de demande en base, le focus sur « Ajouter en ami »', async ({ page, login }) => {
  const me = await viewer(login)
  const other = player()
  ask(other, me)
  sql(`update public.friendships set created_at = now() - interval '1 day' where requester_id = :'o'`, { o: other.uid })
  await open(page, other.username)
  await expect(actions(page, other)).toHaveText(['Accepter sa demande', 'Refuser'])
  await expect(hero(page, other).getByText(`${other.username} t'a demandé en ami hier.`, { exact: true })).toBeVisible()
  // Un mois abrégé porte déjà le point final : jamais « déc.. ».
  sql(`update public.friendships set created_at = '2025-12-03T12:00:00Z' where requester_id = :'o'`, { o: other.uid })
  await open(page, other.username)
  await expect(hero(page, other).getByText(`${other.username} t'a demandé en ami le 3 déc.`, { exact: true })).toBeVisible()
  const refuse = page.getByRole('button', { name: 'Refuser' })
  await refuse.focus()
  await page.keyboard.press('Enter')
  await expect(toasts(page)).toContainText('Demande refusée.')
  await expect(page.getByRole('button', { name: 'Ajouter en ami' })).toBeFocused()
  expect(sql(`select count(*) from public.friendships where requester_id = :'o'`, { o: other.uid })).toBe('0')
})

test('réponse perdue sur « Ajouter en ami » : la relecture montre la demande ; retirée ailleurs, relue au retour, une demande neuve part', async ({ page, login }) => {
  await viewer(login)
  const owner = player()
  const keys: string[] = []
  page.on('request', (r) => { if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/friends') keys.push(r.headers()['idempotency-key'] ?? '') })
  await open(page, owner.username)
  // Le serveur crée la demande, la réponse se perd : issue inconnue, apiOnce garde la clé.
  await routeOnce(page, '**/api/friends', async (route) => {
    await route.fetch()
    await route.abort()
  })
  await page.getByRole('button', { name: 'Ajouter en ami' }).click()
  await expect(toasts(page)).toContainText('L\'action n\'a pas été confirmée : elle a peut-être eu lieu.')
  await expect(page.getByText('Demande envoyée', { exact: true })).toBeVisible()
  sql(`delete from public.friendships where addressee_id = :'o'`, { o: owner.uid })
  // Relu au réaffichage (Activity) : la relecture réussie a oublié la clé gardée, qui rejouerait le succès stocké sans rien créer.
  const nav = page.locator('nav a[href="/collection"]').first()
  await hydrated(nav)
  await nav.click()
  await expect(page).toHaveURL('/collection')
  await page.goBack()
  await page.getByRole('button', { name: 'Ajouter en ami' }).click()
  await expect(toasts(page)).toContainText(`Demande envoyée à ${owner.username}.`)
  await expect(page.getByText('Demande envoyée', { exact: true })).toBeVisible()
  expect(sql(`select count(*) from public.friendships where addressee_id = :'o'`, { o: owner.uid })).toBe('1')
  expect(keys).toHaveLength(2)
  expect(keys[1]).not.toBe(keys[0])
})

test('onglet « Collection », « Suivant » en échec : l\'alerte et « Réessayer » à la place de la grille, le focus sur « Réessayer », jamais body', async ({ page, login }) => {
  await viewer(login)
  const owner = player()
  imageCopy(owner)
  giveCopies(owner, 'C', 50)
  await open(page, owner.username)
  await tabs(page).getByRole('tab', { name: 'Collection' }).click()
  await expect(grid(page)).toHaveCount(50)
  await routeOnce(page, (u) => u.pathname.endsWith('/collection') && u.searchParams.get('page') === '1', (r) => r.fulfill({ status: 500 }))
  await panel(page).getByRole('button', { name: 'Suivant' }).click()
  await expect(panel(page).getByRole('alert')).toHaveText(LOAD_FAILED)
  await expect(panel(page).getByRole('button', { name: 'Réessayer' })).toBeFocused()
})

test('profil passé privé après sa lecture : l\'onglet « Collection » (403) → « Ce profil est réservé aux amis. », plus d\'onglets, le focus sur le h1', async ({ page, login }) => {
  await viewer(login)
  const owner = player()
  giveCopies(owner, 'C')
  await open(page, owner.username)
  await expect(tabs(page)).toBeVisible()
  makePrivate(owner)
  await tabs(page).getByRole('tab', { name: 'Collection' }).click()
  await expect(page.getByText('Ce profil est réservé aux amis.', { exact: true })).toBeVisible()
  await expect(tabs(page)).toHaveCount(0)
  await expect(page.locator('main').getByRole('alert')).toHaveCount(0)
  await expect(h1(page)).toBeFocused()
})

test('« Réessayer » de la vitrine pendant la relecture qui suit « Ajouter en ami » : cette relecture n\'est pas jetée, « Demande envoyée » s\'affiche', async ({ page, login }) => {
  await viewer(login)
  const owner = player()
  await routeOnce(page, '**/api/profile/*/showcase', (r) => r.fulfill({ status: 500 }))
  await open(page, owner.username)
  await expect(panel(page).getByRole('alert')).toHaveText(LOAD_FAILED)
  // Relecture du profil après l'action, retenue jusqu'au clic sur « Réessayer » du panneau.
  let release = () => {}
  const held = new Promise<void>((r) => { release = r })
  let seen = () => {}
  const fetched = new Promise<void>((r) => { seen = r })
  await routeOnce(page, (u) => u.pathname === `/api/profile/${owner.username}`, async (r) => {
    seen()
    await held
    await r.fallback()
  })
  await page.getByRole('button', { name: 'Ajouter en ami' }).click()
  await fetched
  await panel(page).getByRole('button', { name: 'Réessayer' }).click()
  release()
  await expect(page.getByText('Demande envoyée', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Ajouter en ami' })).toHaveCount(0)
})

test('inconnu privé : « Ce profil est réservé aux amis. », aucun onglet, ni vitrine ni collection lues ; « Ajouter en ami »', async ({ page, login }) => {
  await viewer(login)
  const owner = player()
  makePrivate(owner)
  const reads: string[] = []
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname
    if (path.startsWith('/api/profile/')) reads.push(path)
  })
  await open(page, owner.username)
  await expect(page.getByText('Ce profil est réservé aux amis.', { exact: true })).toBeVisible()
  await expect(page.getByRole('tablist')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Ajouter en ami' })).toBeVisible()
  // Héros réduit (M profil--prive) : la ligne « Profil réservé à ses amis » au lieu de « Membre depuis », sans bio.
  await expect(hero(page, owner).getByText('Profil réservé à ses amis', { exact: true })).toBeVisible()
  await expect(hero(page, owner).getByText(/^Membre depuis /)).toHaveCount(0)
  await expect(hero(page, owner).getByText('Pas encore de bio.', { exact: true })).toHaveCount(0)
  // Le temps qu'une lecture de plus parte si la page la faisait ; la lecture du profil, vue, prouve l'écoute.
  await page.evaluate(() => new Promise((r) => setTimeout(r, 300)))
  expect(reads).toEqual([`/api/profile/${owner.username}`])
})

test('demande reçue d\'un joueur au profil privé : aucun onglet ; « Accepter sa demande » → toast, les onglets et les raretés, le focus sur « Message »', async ({ page, login }) => {
  const me = await viewer(login)
  const other = player()
  makePrivate(other)
  ask(other, me)
  await open(page, other.username)
  await expect(page.getByRole('tablist')).toHaveCount(0)
  // Compteur Amis de la barre latérale : la demande, puis plus rien une fois acceptée, sans navigation.
  const badge = page.locator('nav.hidden a[href="/friends"] + span[aria-hidden="true"]')
  await expect(badge).toHaveText('1')
  await page.getByRole('button', { name: 'Accepter sa demande' }).click()
  await expect(toasts(page)).toContainText(`${other.username} fait maintenant partie de tes amis.`)
  await expect(badge).toHaveCount(0)
  await expect(tabs(page)).toBeVisible()
  await expect(page.getByRole('list', { name: 'Cartes par rareté' }).getByRole('listitem')).toHaveCount(6)
  await expect(page.getByRole('link', { name: 'Message', exact: true })).toBeFocused()
})

test('ami : le héros au pseudo en h1 et « Ami », « Message » vers /dms?with=<id>, « Proposer un échange » vers /trades/new?with=<id>, « Défier » juste après ; « Signaler » dans l\'en-tête', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  await open(page, friend.username)
  await expect(hero(page, friend).getByRole('heading', { level: 1, name: friend.username, exact: true })).toBeVisible()
  await expect(hero(page, friend).getByText('Ami', { exact: true })).toBeVisible()
  await expect(hero(page, friend).getByText('Pas encore de bio.', { exact: true })).toBeVisible()
  await expect(actions(page, friend)).toHaveText(['Message', 'Proposer un échange', 'Défier'])
  await expect(hero(page, friend).getByRole('button', { name: 'Signaler' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Message', exact: true })).toHaveAttribute('href', `/dms?with=${friend.uid}`)
  await expect(page.getByRole('link', { name: 'Proposer un échange' })).toHaveAttribute('href', `/trades/new?with=${friend.uid}`)
  await expect(page.getByRole('button', { name: 'Signaler' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Ajouter en ami' })).toHaveCount(0)
})

test('ami, « Défier » au clavier → /battle/<id>, le toast, le h2 de l\'arène ; de nouveau depuis le profil (goBack) → « Une bataille est déjà en cours avec <pseudo>. », la même arène', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  await open(page, friend.username)
  const challenge = page.getByRole('button', { name: 'Défier' })
  await challenge.focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(BATTLE_URL)
  await expect(page.getByRole('heading', { level: 2, name: `${me.username} contre ${friend.username}`, exact: true })).toBeVisible()
  await expect(toasts(page)).toContainText(`Défi envoyé à ${friend.username}.`)
  const arena = page.url()
  expect(sql(`select id from public.battles where challenger_id = :'a' and opponent_id = :'b'`, { a: me.uid, b: friend.uid }))
    .toBe(new URL(arena).pathname.split('/').pop())

  await page.goBack()
  await expect(h1(page)).toHaveText(friend.username)
  await challenge.focus()
  await page.keyboard.press('Enter')
  await expect(toasts(page)).toContainText(`Une bataille est déjà en cours avec ${friend.username}.`)
  await expect(page).toHaveURL(arena)
  expect(battlesOf(me)).toBe('1')
})

test('« Défier » refusé (429 forcé) : l\'alerte sous les actions, le focus reste sur « Défier », aucune bataille ; issue incertaine (500 sans le serveur) → le texte d\'incertitude ; de nouveau → la même Idempotency-Key, l\'arène', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const keys: string[] = []
  page.on('request', (r) => { if (posts(r)) keys.push(r.headers()['idempotency-key'] ?? '') })
  await open(page, friend.username)
  const challenge = page.getByRole('button', { name: 'Défier' })
  const alert = page.locator('main').getByRole('alert')
  await routeOnce(page, '**/api/battles', (r) => r.fulfill({ status: 429, json: { status: 429, error: LIMIT, message: LIMIT } }),
    (r) => r.request().method() === 'POST')
  await challenge.focus()
  await page.keyboard.press('Enter')
  await expect(alert).toHaveText(LIMIT)
  await expect(challenge).toBeFocused()
  await expect(page).toHaveURL(at(friend.username))
  expect(battlesOf(me)).toBe('0')

  await routeOnce(page, '**/api/battles', (r) => r.fulfill({ status: 500 }), (r) => r.request().method() === 'POST')
  await page.keyboard.press('Enter')
  await expect(alert).toHaveText(UNSURE)
  await expect(challenge).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(BATTLE_URL)
  await expect(alert).toHaveCount(0)
  expect(keys).toHaveLength(3)
  expect(keys[2]).toBe(keys[1])
  expect(keys[1]).not.toBe(keys[0])
  expect(battlesOf(me)).toBe('1')
})

test('relecture du profil partie avant « Défier » (affichage par goBack, retenue) : son retour n\'efface ni l\'alerte d\'incertitude ni la clé ; de nouveau → la même Idempotency-Key, l\'arène', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const keys: string[] = []
  page.on('request', (r) => { if (posts(r)) keys.push(r.headers()['idempotency-key'] ?? '') })
  await open(page, friend.username)
  const nav = page.locator('nav a[href="/friends"]').first()
  await hydrated(nav)
  await nav.click()
  await expect(page).toHaveURL('/friends')
  // La relecture du profil à son affichage est retenue jusqu'à release().
  const path = `/api/profile/${encodeURIComponent(friend.username)}`
  let release!: () => void
  const held = new Promise<void>((r) => { release = r })
  let reached!: () => void
  const waiting = new Promise<void>((r) => { reached = r })
  await routeOnce(page, (u) => u.pathname === path, async (r) => {
    reached()
    await held
    await r.fallback()
  })
  await page.goBack()
  await expect(h1(page)).toHaveText(friend.username)
  await waiting
  const challenge = page.getByRole('button', { name: 'Défier' })
  const alert = page.locator('main').getByRole('alert')
  const reread = page.waitForResponse((r) => new URL(r.url()).pathname === path)
  try {
    await routeOnce(page, '**/api/battles', (r) => r.fulfill({ status: 500 }), (r) => r.request().method() === 'POST')
    await challenge.focus()
    await page.keyboard.press('Enter')
    await expect(alert).toHaveText(UNSURE)
  } finally {
    release()
  }
  await reread
  // Le temps que la lecture reçue soit appliquée (une alerte effacée à tort aurait disparu).
  await page.evaluate(() => new Promise((r) => setTimeout(r, 300)))
  await expect(alert).toHaveText(UNSURE)
  await challenge.focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(BATTLE_URL)
  expect(keys).toHaveLength(2)
  expect(keys[1]).toBe(keys[0])
  expect(battlesOf(me)).toBe('1')
})

test('signalement au clavier : un seul arrêt de tabulation pour le motif, flèches, détails, envoi ; rouvert, prérempli', async ({ page, login }) => {
  const me = await viewer(login)
  const target = player()
  await open(page, target.username)
  const report = page.getByRole('button', { name: 'Signaler' })
  const read = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/reports' && r.request().method() === 'GET')
  await report.focus()
  await page.keyboard.press('Enter')
  const dialog = dialogFor(page, target)
  await expect(dialog).toBeVisible()
  await read
  const reason = dialog.getByRole('group', { name: 'Motif' })
  await expect(reason).toBeVisible()
  // Boîte « jeu » (SheetDialog, M .dlg-signaler) : la croix de l'en-tête, le corps qui défile, puis le groupe des motifs. Aucun motif
  // coché : le groupe est un seul arrêt, sur « Triche ».
  await page.keyboard.press('Tab')
  await expect(dialog.getByRole('button', { name: 'Fermer le signalement' })).toBeFocused()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expect(reason.getByRole('radio', { name: 'Triche' })).toBeFocused()
  // Dans un groupe de radios de même name, les flèches déplacent le focus en cochant.
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect(reason.getByRole('radio', { name: 'Spam' })).toBeChecked()
  await expect(reason.getByRole('radio', { name: 'Spam' })).toBeFocused()
  await page.keyboard.press('Tab')
  const details = dialog.getByRole('textbox', { name: 'Détails (facultatif)' })
  await expect(details).toBeFocused()
  await page.keyboard.type('pub')
  await expect(dialog.getByText('3 / 500', { exact: true })).toBeVisible()
  // Pied de M : « Annuler », puis l'envoi.
  await page.keyboard.press('Tab')
  await expect(dialog.getByRole('button', { name: 'Annuler' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(dialog.getByRole('button', { name: 'Envoyer le signalement' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(toasts(page)).toContainText('Signalement envoyé.')
  await expect(dialog).toHaveCount(0)
  await expect(report).toBeFocused()
  expect(reportOf(me, target)).toBe('spam:pub')
  await page.keyboard.press('Enter')
  await expect(dialog.getByRole('radio', { name: 'Spam' })).toBeChecked()
  await expect(details).toHaveValue('pub')
  await expect(dialog.getByRole('button', { name: 'Modifier le signalement' })).toBeVisible()
})

test('signalement : chaque motif nommé par son seul libellé, décrit par sa ligne de M ; la note d\'un seul signalement ; « Fermer le signalement » rend le focus ; déjà signalé (sql) → la note « Tu as déjà signalé … »', async ({ page, login }) => {
  const me = await viewer(login)
  const target = player()
  await open(page, target.username)
  const report = page.getByRole('button', { name: 'Signaler' })
  await report.click()
  const dialog = dialogFor(page, target)
  const reason = dialog.getByRole('group', { name: 'Motif' })
  for (const [name, description] of [
    ['Triche', 'Bots, scripts, comptes multiples, bug exploité'],
    ['Contenu inapproprié', 'Pseudo, bio, avatar ou messages haineux, insultants, menaçants'],
    ['Spam', 'Messages répétés, publicité, sollicitations'],
  ]) await expect(reason.getByRole('radio', { name, exact: true })).toHaveAccessibleDescription(description)
  await expect(dialog.getByText('Un seul signalement par joueur : tu peux le modifier. L\'équipe de modération l\'examine.', { exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: 'Fermer le signalement' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(report).toBeFocused()
  sql(`insert into public.reports (reporter_id, reported_user_id, reason) values (:'me', :'t', 'spam')`, { me: me.uid, t: target.uid })
  await report.click()
  await expect(dialog.getByText(`Tu as déjà signalé ${target.username}. Change le motif ou les détails : l'équipe de modération verra la version modifiée.`, { exact: true })).toBeVisible()
  await expect(dialog.getByText('Un seul signalement par joueur : tu peux le modifier. L\'équipe de modération l\'examine.', { exact: true })).toHaveCount(0)
  await expect(reason.getByRole('radio', { name: 'Spam', exact: true })).toBeChecked()
  await expect(dialog.getByRole('button', { name: 'Modifier le signalement' })).toBeVisible()
})

// Ruling Task 8 → 11 : details refuse null au corps ; prérempli d'un GET qui rend details: null, l'envoi omet la clé.
test('signalement existant aux détails nuls (sql) : motif changé, envoi sans details → 200, « Signalement modifié. »', async ({ page, login }) => {
  const me = await viewer(login)
  const target = player()
  sql(`insert into public.reports (reporter_id, reported_user_id, reason) values (:'me', :'t', 'cheating')`, { me: me.uid, t: target.uid })
  await open(page, target.username)
  await page.getByRole('button', { name: 'Signaler' }).click()
  const dialog = dialogFor(page, target)
  await expect(dialog.getByRole('radio', { name: 'Triche' })).toBeChecked()
  await expect(dialog.getByRole('textbox', { name: 'Détails (facultatif)' })).toHaveValue('')
  await dialog.getByRole('radio', { name: 'Contenu inapproprié' }).check()
  const sent = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/reports' && r.request().method() === 'POST')
  await dialog.getByRole('button', { name: 'Modifier le signalement' }).click()
  const res = await sent
  expect(res.status()).toBe(200)
  expect(res.request().postDataJSON()).toEqual({ reportedUserId: target.uid, reason: 'inappropriate_content' })
  await expect(toasts(page)).toContainText('Signalement modifié.')
  expect(reportOf(me, target)).toBe('inappropriate_content:<null>')
})

test('signalement à la réponse perdue : le texte de l\'issue incertaine dans la modale ; renvoyé, la même clé, un seul signalement', async ({ page, login }) => {
  const me = await viewer(login)
  const target = player()
  const keys: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/reports') keys.push(r.headers()['idempotency-key'] ?? '')
  })
  await open(page, target.username)
  await page.getByRole('button', { name: 'Signaler' }).click()
  const dialog = dialogFor(page, target)
  await dialog.getByRole('radio', { name: 'Spam' }).check()
  // Le serveur enregistre, la réponse se perd : issue inconnue, apiOnce garde la clé.
  await routeOnce(page, (u) => u.pathname === '/api/reports', async (route) => {
    await route.fetch()
    await route.abort()
  }, (r) => r.request().method() === 'POST')
  const send = dialog.getByRole('button', { name: 'Envoyer le signalement' })
  await send.click()
  await expect(dialog.getByRole('alert')).toHaveText('L\'action n\'a pas été confirmée : elle a peut-être eu lieu.')
  await expect(send).not.toHaveAttribute('aria-disabled')
  await send.click()
  await expect(toasts(page)).toContainText('Signalement envoyé.')
  await expect(dialog).toHaveCount(0)
  expect(keys).toHaveLength(2)
  expect(keys[1]).toBe(keys[0])
  expect(reportOf(me, target)).toBe('spam:<null>')
})

test('signalement : motif A puis B, chaque réponse perdue, puis A de nouveau → une clé neuve à chaque intention, la base tient A', async ({ page, login }) => {
  const me = await viewer(login)
  const target = player()
  const keys: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/reports') keys.push(r.headers()['idempotency-key'] ?? '')
  })
  await open(page, target.username)
  await page.getByRole('button', { name: 'Signaler' }).click()
  const dialog = dialogFor(page, target)
  const send = dialog.getByRole('button', { name: 'Envoyer le signalement' })
  for (const reason of ['Triche', 'Spam']) {
    // Le serveur enregistre, la réponse se perd : issue inconnue.
    await routeOnce(page, (u) => u.pathname === '/api/reports', async (route) => {
      await route.fetch()
      await route.abort()
    }, (r) => r.request().method() === 'POST')
    await dialog.getByRole('radio', { name: reason }).check()
    await send.click()
    await expect(dialog.getByRole('alert')).toHaveText(UNSURE)
  }
  expect(reportOf(me, target)).toBe('spam:<null>')
  // La clé gardée de Triche rejouerait sa réponse stockée (« Signalement envoyé. ») sans rien écrire : la base tiendrait Spam.
  await dialog.getByRole('radio', { name: 'Triche' }).check()
  await send.click()
  await expect(dialog).toHaveCount(0)
  expect(reportOf(me, target)).toBe('cheating:<null>')
  expect(new Set(keys).size).toBe(3)
})

test('Review Focus, pseudo hérité : renommé Élise Ü, a%b puis x?y#z (sql) → /profile/<encodeURIComponent>, le h1 à ce nom, vitrine et collection lues', async ({ page, login }) => {
  await viewer(login)
  const owner = player()
  for (const base of ['Élise Ü', 'a%b', 'x?y#z']) {
    // Suffixe aléatoire : l'index unique sur lower(username) vaut pour les workers parallèles.
    const name = `${base} ${randomUUID().slice(-6)}`
    sql(`update public.profiles set username = :'name' where id = :'uid'`, { name, uid: owner.uid })
    await open(page, name)
    await expect(h1(page)).toHaveText(name)
    // Le paramètre arrive encodé et n'est pas réencodé : un second encodage ferait un 404 sur la vitrine, les raretés et la collection.
    await expect(panel(page).getByText('Aucune carte en vitrine.', { exact: true })).toBeVisible()
    await expect(page.getByRole('list', { name: 'Cartes par rareté' })).toBeVisible()
    await tabs(page).getByRole('tab', { name: 'Collection' }).click()
    await expect(panel(page).getByText('Sa collection est vide.', { exact: true })).toBeVisible()
    await expect(page.locator('main').getByRole('alert')).toHaveCount(0)
  }
})

test('/profile/<pseudo inconnu> → « Joueur introuvable », le pseudo cherché (décodé de l\'adresse), « Chercher un joueur » vers /friends', async ({ page, login }) => {
  await viewer(login)
  // Accents, espaces et % : l'adresse les porte encodés, la phrase les rend tels que tapés.
  const name = `Élise Ü a%b ${randomUUID().slice(-6)}`
  await open(page, name)
  await expect(h1(page)).toHaveText('Joueur introuvable')
  await expect(page.getByText(`Aucun joueur ne s'appelle « ${name} ». Vérifie l'orthographe : il a peut-être changé de pseudo.`, { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Chercher un joueur' })).toHaveAttribute('href', '/friends')
  await expect(page.getByRole('link', { name: 'Retour aux amis' })).toHaveCount(0)
})

test('lecture en échec puis « Réessayer » sur un pseudo inconnu : le focus sur « Joueur introuvable »', async ({ page, login }) => {
  await viewer(login)
  await routeOnce(page, '**/api/profile/*', (r) => r.fulfill({ status: 500 }))
  await open(page, `x_${randomUUID().slice(-12)}`)
  await page.getByRole('button', { name: 'Réessayer' }).click()
  await expect(h1(page)).toHaveText('Joueur introuvable')
  await expect(h1(page)).toBeFocused()
})

test('raretés d\'un 2xx dont une valeur n\'est pas un nombre : la lecture est en échec (l\'alerte dans « Vitrine »), jamais une somme illisible', async ({ page, login }) => {
  await viewer(login)
  const owner = player()
  await routeOnce(page, (u: URL) => u.pathname.endsWith('/collection') && u.searchParams.get('stats') === '1',
    (r) => r.fulfill({ json: { collection: [], total: 0, rarityCounts: { C: 'x' } } }))
  await open(page, owner.username)
  await expect(panel(page).getByRole('alert')).toHaveText(LOAD_FAILED)
  await expect(page.getByRole('list', { name: 'Cartes par rareté' })).toHaveCount(0)
})

for (const [label, reply] of FAILS) {
  test(`lecture du profil en échec (${label}) : l'alerte et « Réessayer », sans « Joueur introuvable » ; « Réessayer » → le h1 au pseudo, focalisé`, async ({ page, login }) => {
    await viewer(login)
    const owner = player()
    await routeOnce(page, '**/api/profile/*', (r) => r.fulfill(reply))
    await open(page, owner.username)
    await expect(page.locator('main').getByRole('alert')).toHaveText(LOAD_FAILED)
    await expect(page.getByText('Joueur introuvable')).toHaveCount(0)
    await page.getByRole('button', { name: 'Réessayer' }).click()
    await expect(h1(page)).toHaveText(owner.username)
    await expect(h1(page)).toBeFocused()
  })

  // La vitrine et les raretés (collection?stats=1) sont lues ensemble après le profil : l'échec de l'une ou l'autre est celui du panneau.
  for (const [what, url] of [
    ['vitrine', '**/api/profile/*/showcase'],
    ['raretés', (u: URL) => u.pathname.endsWith('/collection') && u.searchParams.get('stats') === '1'],
  ] as const) {
    test(`lecture de la ${what} en échec (${label}) : l'alerte et « Réessayer » dans « Vitrine », l'identité reste, data-ready ; « Réessayer » → la Card`, async ({ page, login }) => {
      await viewer(login)
      const owner = player()
      const copy = imageCopy(owner)
      showcase(owner, copy)
      await routeOnce(page, url, (r) => r.fulfill(reply))
      await open(page, owner.username)
      await expect(tabs(page).getByRole('tab', { name: 'Vitrine' })).toHaveAttribute('aria-selected', 'true')
      await expect(panel(page).getByRole('alert')).toHaveText(LOAD_FAILED)
      await expect(page.getByText(/^Membre depuis /)).toBeVisible()
      await panel(page).getByRole('button', { name: 'Réessayer' }).click()
      await expect(panel(page).getByRole('button', { name: titleOf(copy), exact: true })).toBeVisible()
      await expect(h1(page)).toBeFocused()
    })
  }

  test(`lecture de l'onglet « Collection » en échec (${label}) : l'alerte et « Réessayer » dans le panneau ; « Réessayer » → la grille`, async ({ page, login }) => {
    await viewer(login)
    const owner = player()
    giveCopies(owner, 'C')
    await open(page, owner.username)
    // La lecture de l'API seule : un prédicat sur « /collection » prendrait aussi le prefetch du lien de navigation.
    await routeOnce(page, (u) => u.pathname === `/api/profile/${owner.username}/collection`, (r) => r.fulfill(reply),
      (r) => r.request().method() === 'GET')
    await tabs(page).getByRole('tab', { name: 'Collection' }).click()
    await expect(panel(page).getByRole('alert')).toHaveText(LOAD_FAILED)
    await panel(page).getByRole('button', { name: 'Réessayer' }).click()
    await expect(grid(page)).toHaveCount(1)
    await expect(h1(page)).toBeFocused()
  })

  test(`lecture du signalement en échec (${label}) : l'alerte et « Réessayer » à la place du formulaire ; « Réessayer » → le motif, le focus sur le titre`, async ({ page, login }) => {
    await viewer(login)
    const target = player()
    await open(page, target.username)
    await routeOnce(page, '**/api/reports*', (r) => r.fulfill(reply), (r) => r.request().method() === 'GET')
    await page.getByRole('button', { name: 'Signaler' }).click()
    const dialog = dialogFor(page, target)
    await expect(dialog.getByRole('alert')).toHaveText(LOAD_FAILED)
    await expect(dialog.getByRole('group', { name: 'Motif' })).toHaveCount(0)
    await dialog.getByRole('button', { name: 'Réessayer' }).click()
    await expect(dialog.getByRole('group', { name: 'Motif' })).toBeVisible()
    await expect(dialog.getByRole('heading', { name: `Signaler ${target.username}` })).toBeFocused()
  })
}

test('360 px, un ami au pseudo de 24 caractères et à la bio d\'un seul mot de 280 caractères : aucun défilement horizontal ; cibles ≥ 44 px', async ({ page, login }) => {
  const me = await viewer(login)
  const long = player({ username: longUsername() })
  expect(long.username).toHaveLength(24)
  const bio = 'b'.repeat(280)
  sql(`update public.profiles set bio = :'bio' where id = :'uid'`, { bio, uid: long.uid })
  befriend(me, long)
  showcase(long, imageCopy(long))
  await page.setViewportSize({ width: 360, height: 800 })
  await open(page, long.username)
  await expect(page.getByText(bio, { exact: true })).toBeVisible()
  await noSideScroll(page)
  const main = page.locator('main')
  const targets = main.getByRole('button').or(main.getByRole('link', { name: /^(Message|Proposer un échange)$/ })).or(main.getByRole('tab'))
  // Message, Proposer un échange, Défier, Signaler, Vitrine, Collection, la carte de la vitrine.
  await expect(targets).toHaveCount(7)
  await expectTargets(...await targets.all())
  // Titre de la modale au pseudo sans coupure : il passe à la ligne, la boîte ne déborde pas.
  await page.getByRole('button', { name: 'Signaler' }).click()
  const dialog = dialogFor(page, long)
  await expect(dialog.getByRole('group', { name: 'Motif' })).toBeVisible()
  expect(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(true)
  // Pied de la boîte : « Annuler » et l'envoi, côte à côte, à 44 px au moins.
  for (const name of ['Annuler', 'Envoyer le signalement']) {
    await expectTargets(dialog.getByRole('button', { name, exact: true }))
  }
})

// Les autres états du héros à 360 px (pseudo de 24 caractères) : aucun défilement horizontal, chaque commande à 44 px au moins.
for (const [state, setup, names] of [
  ['demande reçue', (me: User) => { const u = player({ username: longUsername() }); ask(u, me); return u.username }, ['Accepter sa demande', 'Refuser', 'Signaler']],
  ['demande envoyée', (me: User) => { const u = player({ username: longUsername() }); ask(me, u); return u.username }, ['Annuler la demande', 'Signaler']],
  ['profil privé', () => { const u = player({ username: longUsername() }); makePrivate(u); return u.username }, ['Ajouter en ami', 'Signaler']],
  ['pseudo inconnu', () => longUsername(), ['Chercher un joueur']],
] as const) {
  test(`360 px, ${state}, pseudo de 24 caractères : aucun défilement horizontal ; ${names.join(', ')} ≥ 44 px`, async ({ page, login }) => {
    const me = await viewer(login)
    const name = setup(me)
    await page.setViewportSize({ width: 360, height: 800 })
    await open(page, name)
    await noSideScroll(page)
    const main = page.locator('main')
    for (const n of names) {
      await expectTargets(main.getByRole('button', { name: n, exact: true }).or(main.getByRole('link', { name: n, exact: true })))
    }
  })
}

// PF17 : la page gardée par Activity relit son profil à chaque affichage.
test('réaffichage par Activity : retour sur le profil → un nouveau GET /api/profile/<pseudo>, la bio changée entre-temps affichée', async ({ page, login }) => {
  await viewer(login)
  const owner = player()
  await open(page, owner.username)
  const nav = page.locator('nav a[href="/collection"]').first()
  await hydrated(nav)
  // Marqueur du document : un rechargement complet l'efface, et la page gardée par Activity avec lui.
  await page.evaluate(() => void Object.assign(window, { __spa: true }))
  await nav.click()
  await expect(page).toHaveURL('/collection')
  sql(`update public.profiles set bio = 'Relue au retour' where id = :'uid'`, { uid: owner.uid })
  const reread = page.waitForRequest((r) => new URL(r.url()).pathname === `/api/profile/${owner.username}`)
  await page.goBack()
  await expect(page).toHaveURL(at(owner.username))
  expect(await page.evaluate(() => '__spa' in window), 'rechargement complet : la page n\'est plus celle gardée par Activity').toBe(true)
  await reread
  await expect(page.getByText('Relue au retour', { exact: true })).toBeVisible()
})

// PF2 (porté de la Task 7) : seule preuve que le stopPropagation de la pastille garde la modale de carte fermée.
test('pastille « ami possède » de /global-collection : clic → le profil au pseudo encodé ; goBack() → aucune modale ouverte', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  const name = `Élise Ü ${randomUUID().slice(-8)}`
  sql(`update public.profiles set username = :'name' where id = :'id'`, { name, id: friend.uid })
  befriend(me, friend)
  // La première carte de la page 0, dans l'ordre du catalogue.
  sql(`insert into public.user_cards (user_id, card_id, snapshot_title, snapshot_rarity, snapshot_category, snapshot_atk, snapshot_def)
select :'uid', id, wikipedia_title, rarity, category, atk, def from public.cards where id = (wm.cards_page_shared() -> 'cards' -> 0 ->> 'id')::uuid`,
  { uid: friend.uid })
  await page.goto('/global-collection')
  const chip = page.locator('main div.flex.flex-wrap.justify-center.gap-3 > div[class*="glow-"]').first()
    .getByRole('link', { name: `Profil de ${name}`, exact: true })
  await hydrated(chip)
  await chip.click()
  await expect(page).toHaveURL(at(name))
  await expect(h1(page)).toHaveText(name)
  await page.goBack()
  await expect(page).toHaveURL('/global-collection')
  await expect(h1(page)).toHaveText('Collection Globale')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

// /profile : la vue de son profil (E11, J16, Task 16b du M6c) : héros (avatar, pseudo, PRO, rang), vitrine sur l'aura, statistiques de
// la collection, succès récents ; la vitrine s'édite dans la modale « Ma vitrine ». Avatar, bio et visibilité : /settings (Task 16a).
// data-ready : toutes les lectures de la page faites, ou en échec.
async function edit(page: Page) {
  await page.goto('/profile')
  await page.locator('main [data-ready]').waitFor()
}
const region = (page: Page, name: string | RegExp) => page.getByRole('region', { name, exact: true })
const slots = (u: User) =>
  sql(`select coalesce(string_agg(position || ':' || user_card_id, ',' order by position), '') from public.showcase where user_id = :'uid'`, { uid: u.uid })
const modify = (page: Page) => page.getByRole('button', { name: 'Modifier la vitrine' })
const myShowcase = (page: Page) => page.getByRole('dialog', { name: 'Ma vitrine' })
// Bouton d'un emplacement de la modale (bascule : aria-pressed), et la croix qui le vide.
const slotIn = (page: Page, n: number) => myShowcase(page).getByRole('button', { name: `Emplacement ${n}`, exact: true })
const removeIn = (page: Page, title: string, n: number) => myShowcase(page).getByRole('button', { name: `Retirer ${title} de l'emplacement ${n}`, exact: true })
const save = (page: Page) => myShowcase(page).getByRole('button', { name: 'Enregistrer la vitrine', exact: true })
const pick = (page: Page, copy: string) => myShowcase(page).getByRole('button', { name: titleOf(copy), exact: true })
async function openShowcase(page: Page) {
  await modify(page).click()
  await expect(myShowcase(page)).toBeVisible()
  return myShowcase(page)
}
const LEADERBOARD = (u: URL) => u.pathname === '/api/leaderboard'

test('/profile : h1 « Profil », titre « Profil — », « Voir comme les autres » et « Modifier le profil » ; héros : pseudo en h2, PRO, « Membre depuis », « Pas encore de bio. », « Profil public », pas encore classé', async ({ page, login }) => {
  const me = await login({ pro: true })
  trash.push(me.uid)
  const name = `x?y#z %b ${randomUUID().slice(-6)}`
  sql(`update public.profiles set username = :'name' where id = :'uid'`, { name, uid: me.uid })
  const since = sql(`select to_json(created_at) #>> '{}' from public.profiles where id = :'uid'`, { uid: me.uid })
  // Le rang : classement des victoires de la semaine, celui que « Voir le classement » ouvre (sa vue par défaut).
  const rank = page.waitForRequest((r) => LEADERBOARD(new URL(r.url())))
  await edit(page)
  expect(new URL((await rank).url()).search).toBe('?board=battles&period=week')
  await expect(h1(page)).toHaveText('Profil')
  await expect(page).toHaveTitle(/^Profil — /)
  await expect(page.getByRole('link', { name: 'Voir comme les autres' })).toHaveAttribute('href', at(name))
  await expect(page.getByRole('link', { name: 'Modifier le profil' })).toHaveAttribute('href', '/settings#settings-profile')
  const hero = region(page, name)
  await expect(hero.getByRole('heading', { level: 2 })).toHaveText(name)
  await expect(hero.getByText('PRO', { exact: true })).toBeVisible()
  await expect(hero.getByText(`Membre depuis ${formatMonthYear(since)}`, { exact: true })).toBeVisible()
  await expect(hero.getByText('Pas encore de bio.', { exact: true })).toBeVisible()
  await expect(hero.getByRole('link', { name: 'Profil public' })).toHaveAttribute('href', '/settings#settings-prefs')
  await expect(hero.getByText('Sans guilde', { exact: true })).toBeVisible()
  await expect(hero.getByText('Tu n\'es pas encore classé.', { exact: true })).toBeVisible()
  await expect(hero.getByRole('link', { name: 'Voir le classement' })).toHaveAttribute('href', '/leaderboard')
  await expect(modify(page)).toBeVisible()
  for (const title of ['Avatar', 'À propos', 'Visibilité']) await expect(region(page, title)).toHaveCount(0)
  await expect(page.locator('main').getByText('Cette section arrive bientôt.')).toHaveCount(0)
})

test('/profile, sa guilde (O9) : son nom dans la méta du héros, en lien vers /guild ; lecture de la guilde en échec (500, 200 illisible) : rien, la page prête', async ({ page, login }) => {
  const me = await viewer(login)
  const name = `Guilde ${randomUUID().slice(0, 8)}`
  const guild = makeGuild(me, [], name)
  try {
    await edit(page)
    const hero = region(page, me.username)
    await expect(hero.getByRole('link', { name, exact: true })).toHaveAttribute('href', '/guild')
    for (const [label, reply] of FAILS) {
      await routeOnce(page, '**/api/guilds', (r) => r.fulfill(reply))
      await edit(page)
      await expect(hero.getByRole('link', { name: 'Profil public' }), label).toBeVisible()
      await expect(hero.getByText(name, { exact: true }), label).toHaveCount(0)
      await expect(hero.getByText('Sans guilde', { exact: true }), label).toHaveCount(0)
    }
  } finally {
    sql(`delete from public.guilds where id = :'g'`, { g: guild })
  }
})

test('/profile, héros : avatar d\'une carte (main .card-frame > img), bio, profil privé « Réservé à tes amis », sans PRO ; rang lu → « 1 284e » au classement des joueurs', async ({ page, login }) => {
  const me = await viewer(login)
  const copy = imageCopy(me)
  const src = sql(`select k.image_url from public.user_cards uc join public.cards k on k.id = uc.card_id where uc.id = :'copy'`, { copy })
  sql(`update public.profiles p set avatar_user_card_id = :'copy', avatar_url = :'src', bio = 'Ma bio\nsur deux lignes', is_public = false
where p.id = :'uid'`, { uid: me.uid, copy, src })
  await routeOnce(page, LEADERBOARD, (r) => r.fulfill({ json: { entries: [], me: { rank: 1284, value: 5 } } }))
  await edit(page)
  const hero = region(page, me.username)
  await expect(page.locator('main .card-frame > img')).toHaveAttribute('src', src)
  await expect(hero.getByText('Ma bio sur deux lignes')).toBeVisible()
  await expect(hero.getByRole('link', { name: 'Réservé à tes amis' })).toHaveAttribute('href', '/settings#settings-prefs')
  await expect(hero.getByText('PRO', { exact: true })).toHaveCount(0)
  await expect(hero.getByText(ordinal(1284), { exact: true })).toBeVisible()
  await expect(hero.getByText('au classement des joueurs', { exact: true })).toBeVisible()
})

test('/profile, vitrine : deux emplacements posés sur l\'aura « vedette » de leur rareté, deux « Emplacement libre » ; statistiques de la collection', async ({ page, login }) => {
  const me = await viewer(login)
  const r = imageCopy(me)
  const [c] = giveCopies(me, 'C', 2)
  // Quatre exemplaires de la première C : 6 copies pour 3 cartes différentes.
  sql(`update public.user_cards set count = 4 where id = :'c'`, { c })
  showcase(me, r, 0)
  showcase(me, c, 2)
  sql(`update wm.user_stats set packs_opened = 4 where user_id = :'u'`, { u: me.uid })
  await edit(page)
  const vitrine = region(page, 'Vitrine (2/4)')
  await expect(vitrine.locator('div[class*="glow-"]')).toHaveCount(2)
  await expect(vitrine.locator('.aura[data-variant="vedette"]')).toHaveCount(2)
  await expect(vitrine.locator('[data-slot="0"] .aura')).toHaveAttribute('data-rarete', 'r')
  await expect(vitrine.locator('[data-slot="2"] .aura')).toHaveAttribute('data-rarete', 'c')
  await expect(vitrine.getByText('Emplacement libre', { exact: true })).toHaveCount(2)
  // Statistiques (wm.profile_get, O10 : copies, cartes différentes, paquets ouverts, batailles, ventes, échanges, enchères) et différentes
  // par rareté ; « Voir ma collection ».
  const stats = region(page, 'Statistiques')
  await expect(stats.locator('p:has(> b.stat)')).toHaveText(['6cartes', '3différentes', '4paquets ouverts', '0 / 0bataille gagnée', '0vente',
    '0échange', '0enchère remportée'])
  // Pastille partagée avec le récapitulatif d'un paquet (RarityCount) : code visible, nom accordé pour les lecteurs d'écran.
  await expect(stats.getByRole('list', { name: 'Cartes différentes par rareté' }).getByRole('listitem'))
    .toHaveText(['L0 légendaire', 'UR0 ultra rare', 'SR0 super rare', 'R1 rare', 'PC0 peu commune', 'C2 communes'])
  await expect(stats.getByRole('link', { name: 'Voir ma collection' })).toHaveAttribute('href', '/collection')
})

test('« Ma vitrine » au clavier : premier emplacement libre choisi ; carte posée, déplacée, une autre retirée par sa croix (focus sur l\'emplacement) : rien n\'est écrit avant « Enregistrer la vitrine », puis une seule requête, « Vitrine mise à jour. », la page suit et le focus revient', async ({ page, login }) => {
  const me = await viewer(login)
  const copy = imageCopy(me)
  const [old] = giveCopies(me, 'C')
  showcase(me, old, 0)
  await edit(page)
  const writes: string[] = []
  page.on('request', (r) => { if (new URL(r.url()).pathname === '/api/showcase' && r.method() !== 'GET') writes.push(r.method()) })
  await modify(page).focus()
  await page.keyboard.press('Enter')
  const dialog = myShowcase(page)
  for (const n of [1, 2, 3, 4]) await expect(slotIn(page, n)).toBeVisible()
  await expect(slotIn(page, 2)).toHaveAttribute('aria-pressed', 'true')
  const press = async (el: Locator) => {
    await el.focus()
    await page.keyboard.press('Enter')
  }
  await press(pick(page, copy))
  await expect(slotIn(page, 2)).toHaveAccessibleDescription(titleOf(copy))
  await expect(dialog.getByRole('status')).toHaveText(`Emplacement 2 : ${titleOf(copy)}`)
  await expect(pick(page, copy)).toBeFocused()
  // Posée ailleurs, la même copie change d'emplacement ; elle porte l'étiquette du dernier.
  await press(slotIn(page, 3))
  await expect(slotIn(page, 3)).toHaveAttribute('aria-pressed', 'true')
  await expect(slotIn(page, 2)).toHaveAttribute('aria-pressed', 'false')
  await press(pick(page, copy))
  await expect(slotIn(page, 3)).toHaveAccessibleDescription(titleOf(copy))
  await expect(slotIn(page, 2)).toHaveAccessibleDescription('')
  await expect(dialog.getByRole('listitem').filter({ has: page.getByRole('button', { name: titleOf(copy), exact: true }) })).toContainText('Emplacement 3')
  await press(removeIn(page, titleOf(old), 1))
  await expect(slotIn(page, 1)).toBeFocused()
  await expect(removeIn(page, titleOf(old), 1)).toHaveCount(0)
  expect([writes, slots(me)]).toEqual([[], `0:${old}`])

  await press(save(page))
  await expect(toasts(page)).toContainText('Vitrine mise à jour.')
  await expect(dialog).toHaveCount(0)
  await expect(modify(page)).toBeFocused()
  expect([writes, slots(me)]).toEqual([['POST'], `2:${copy}`])
  const vitrine = region(page, 'Vitrine (1/4)')
  await expect(vitrine.locator('[data-slot="2"] div[class*="glow-"]')).toHaveCount(1)
  await expect(vitrine.locator('[data-slot="2"] .aura')).toHaveAttribute('data-rarete', 'r')
})

test('« Ma vitrine » : « Annuler », la croix et Échap laissent la vitrine telle quelle, le focus rendu ; rouverte, elle repart de la vitrine enregistrée', async ({ page, login }) => {
  const me = await viewer(login)
  const copy = imageCopy(me)
  await edit(page)
  const leave: (() => Promise<void>)[] = [
    () => myShowcase(page).getByRole('button', { name: 'Annuler', exact: true }).click(),
    () => myShowcase(page).getByRole('button', { name: 'Fermer la vitrine', exact: true }).click(),
    () => page.keyboard.press('Escape'),
  ]
  for (const close of leave) {
    const dialog = await openShowcase(page)
    await expect(slotIn(page, 1)).toHaveAccessibleDescription('')
    await pick(page, copy).click()
    await expect(slotIn(page, 1)).toHaveAccessibleDescription(titleOf(copy))
    await close()
    await expect(dialog).toHaveCount(0)
    await expect(modify(page)).toBeFocused()
  }
  await expect(region(page, 'Vitrine (0/4)')).toBeVisible()
  expect(slots(me)).toBe('')
})

// Copie partie ailleurs (défaussée, vendue) sans relecture : le serveur refuse tout, le brouillon reste ; l'alerte tombe avec lui.
test('« Ma vitrine » : enregistrement refusé → l\'alerte, la modale et son brouillon ; carte retirée → plus d\'alerte, l\'enregistrement passe ; refus puis réouverture → plus d\'alerte', async ({ page, login }) => {
  const me = await viewer(login)
  const [gone, copy] = [imageCopy(me), imageCopy(me)]
  await edit(page)
  const dialog = await openShowcase(page)
  await pick(page, gone).click()
  await slotIn(page, 2).click()
  await pick(page, copy).click()
  const title = titleOf(gone)
  sql(`select wm.discard(:'uid', :'copy')`, { uid: me.uid, copy: gone })
  await save(page).click()
  await expect(dialog.getByRole('alert')).toHaveText('Vous ne possédez pas cette carte')
  expect(slots(me)).toBe('')
  await dialog.getByRole('button', { name: 'Annuler', exact: true }).click()
  await openShowcase(page)
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  // Copies relues à l'ouverture : la copie partie n'y est plus.
  await expect(dialog.getByRole('button', { name: title, exact: true })).toHaveCount(0)
  await pick(page, copy).click()
  await routeOnce(page, '**/api/showcase', (r) => r.fulfill({ status: 500 }), (r) => r.request().method() === 'POST')
  await save(page).click()
  await expect(dialog.getByRole('alert')).toHaveText(UNSURE)
  await removeIn(page, titleOf(copy), 1).click()
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  await pick(page, copy).click()
  await save(page).click()
  await expect(dialog).toHaveCount(0)
  expect(slots(me)).toBe(`0:${copy}`)
})

test('« Ma vitrine » : la croix et Échap ne la ferment pas pendant l\'enregistrement ; page quittée, son refus se dit en toast', async ({ page, login }) => {
  const me = await viewer(login)
  const copy = imageCopy(me)
  await page.goto('/collection')
  const nav = page.locator('nav a[href="/profile"]').first()
  await hydrated(nav)
  await nav.click()
  await page.locator('main [data-ready]').filter({ visible: true }).waitFor()
  const dialog = await openShowcase(page)
  await pick(page, copy).click()
  let release = () => {}
  const held = new Promise<void>((r) => { release = r })
  await routeOnce(page, '**/api/showcase', async (r) => {
    await held
    await r.fulfill({ status: 500 })
  }, (r) => r.request().method() === 'POST')
  await save(page).click()
  await dialog.getByRole('button', { name: 'Fermer la vitrine' }).click({ force: true })
  await page.keyboard.press('Escape')
  await settle(page)
  await expect(dialog).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL('/collection')
  release()
  await expect(toasts(page)).toContainText(`Ta vitrine : ${UNSURE}`)
})

// L'enregistrement remplace la vitrine entière : la modale part de la vitrine relue à l'ouverture, jamais de celle de l'affichage.
test('« Ma vitrine », page ouverte depuis un moment : carte exposée partie ailleurs et carte posée sur un autre appareil → la modale les suit, une carte de plus s\'enregistre, rien d\'autre n\'est effacé', async ({ page, login }) => {
  const me = await viewer(login)
  const [gone, elsewhere] = giveCopies(me, 'C', 2)
  const copy = imageCopy(me)
  showcase(me, gone, 0)
  await edit(page)
  await expect(region(page, 'Vitrine (1/4)')).toBeVisible()
  sql(`select wm.discard(:'uid', :'copy')`, { uid: me.uid, copy: gone })
  showcase(me, elsewhere, 1)
  const dialog = await openShowcase(page)
  await expect(slotIn(page, 1)).toHaveAccessibleDescription('')
  await expect(slotIn(page, 1)).toHaveAttribute('aria-pressed', 'true')
  await expect(slotIn(page, 2)).toHaveAccessibleDescription(titleOf(elsewhere))
  await pick(page, copy).click()
  await save(page).click()
  await expect(dialog).toHaveCount(0)
  expect(slots(me)).toBe(`0:${copy},1:${elsewhere}`)
})

test('« Ma vitrine », modale ouverte : une carte exposée part ailleurs → refus, l\'alerte la nomme et son emplacement se vide, le choix reste, le second essai passe', async ({ page, login }) => {
  const me = await viewer(login)
  const [gone] = giveCopies(me, 'C')
  const copy = imageCopy(me)
  showcase(me, gone, 0)
  const title = titleOf(gone)
  await edit(page)
  const dialog = await openShowcase(page)
  await pick(page, copy).click()
  sql(`select wm.discard(:'uid', :'copy')`, { uid: me.uid, copy: gone })
  await save(page).click()
  await expect(dialog.getByRole('alert')).toHaveText(`Plus dans ta vitrine : ${title}. Vérifie, puis enregistre à nouveau.`)
  await expect(slotIn(page, 1)).toHaveAccessibleDescription('')
  await expect(slotIn(page, 2)).toHaveAccessibleDescription(titleOf(copy))
  await expect(save(page)).toBeFocused()
  expect(slots(me)).toBe('')
  await save(page).click()
  await expect(dialog).toHaveCount(0)
  expect(slots(me)).toBe(`1:${copy}`)
})

test('« Ma vitrine », réponse perdue après l\'écriture : l\'issue incertaine, puis « Annuler » laisse la page sur la vitrine enregistrée', async ({ page, login }) => {
  const me = await viewer(login)
  const copy = imageCopy(me)
  await edit(page)
  const dialog = await openShowcase(page)
  await pick(page, copy).click()
  await routeOnce(page, '**/api/showcase', async (r) => {
    await r.fetch()
    await r.fulfill({ status: 500 })
  }, (r) => r.request().method() === 'POST')
  await save(page).click()
  await expect(dialog.getByRole('alert')).toHaveText(UNSURE)
  expect(slots(me)).toBe(`0:${copy}`)
  await dialog.getByRole('button', { name: 'Annuler', exact: true }).click()
  await expect(region(page, 'Vitrine (1/4)')).toBeVisible()
})

const readsShowcase = (r: Request) => r.method() === 'GET' && new URL(r.url()).pathname === '/api/showcase'
for (const [label, reply] of FAILS) {
  test(`« Modifier la vitrine », relecture en échec (${label}) : le toast, pas de modale, la vitrine affichée et le focus restent ; un second clic ouvre`, async ({ page, login }) => {
    const me = await viewer(login)
    showcase(me, imageCopy(me))
    await edit(page)
    await routeOnce(page, '**/api/showcase', (r) => r.fulfill(reply), (r) => readsShowcase(r.request()))
    await modify(page).focus()
    await page.keyboard.press('Enter')
    await expect(toasts(page)).toContainText('Ta vitrine n\'a pas pu être lue. Réessaie.')
    await expect(myShowcase(page)).toHaveCount(0)
    await expect(region(page, 'Vitrine (1/4)')).toBeVisible()
    await expect(modify(page)).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(myShowcase(page)).toBeVisible()
  })
}

test('« Ma vitrine » et Activity : page quittée pendant la relecture, ou modale ouverte → au retour, aucune modale, la vitrine relue', async ({ page, login }) => {
  await viewer(login)
  await page.goto('/collection')
  const nav = page.locator('nav a[href="/profile"]').first()
  await hydrated(nav)
  await nav.click()
  await page.locator('main [data-ready]').filter({ visible: true }).waitFor()
  await openShowcase(page)
  const back = async () => {
    await page.goBack()
    await expect(page).toHaveURL('/collection')
    const read = page.waitForResponse((r) => readsShowcase(r.request()))
    await page.goForward()
    await expect(page).toHaveURL('/profile')
    await (await read).finished()
    await expect(modify(page)).toBeVisible()
    await expect(myShowcase(page)).toHaveCount(0)
  }
  await back()
  let release = () => {}
  const held = new Promise<void>((r) => { release = r })
  await routeOnce(page, '**/api/showcase', async (r) => {
    await held
    await r.continue()
  }, (r) => readsShowcase(r.request()))
  await modify(page).click()
  await expect(modify(page)).toHaveAttribute('aria-disabled', 'true')
  await page.goBack()
  await expect(page).toHaveURL('/collection')
  const late = page.waitForResponse((r) => readsShowcase(r.request()))
  release()
  await (await late).finished()
  await settle(page)
  await page.goForward()
  await expect(page).toHaveURL('/profile')
  await expect(modify(page)).toBeVisible()
  await settle(page)
  await expect(myShowcase(page)).toHaveCount(0)
})

test('« Ma vitrine » : 50 copies par page, « Charger la suite », « Filtrer mes cartes » sur Entrée, placeholder du même texte ; « Fermer la vitrine » rend le focus', async ({ page, login }) => {
  const me = await viewer(login)
  const copy = imageCopy(me)
  giveCopies(me, 'C', 50)
  await edit(page)
  const dialog = await openShowcase(page)
  const cards = dialog.locator('div[class*="glow-"]')
  await expect(cards).toHaveCount(50)
  // Vitrine : toutes les copies se choisissent, image ou non.
  await expect(dialog.getByText('Sans image', { exact: true })).toHaveCount(0)
  // Suite en échec : les 50 copies restent, l'alerte, et « Charger la suite » pour relancer.
  await routeOnce(page, (u) => u.pathname === '/api/my-collection' && u.searchParams.get('page') === '1', (r) => r.fulfill({ status: 500 }))
  const more = dialog.getByRole('button', { name: 'Charger la suite' })
  await more.click()
  await expect(dialog.getByRole('alert')).toHaveText(LOAD_FAILED)
  await expect(cards).toHaveCount(50)
  // Filtre appliqué puis retiré : l'alerte de la suite en échec ne survit pas à la relecture. Placeholder à elle (règle 9).
  const filter = dialog.getByRole('searchbox', { name: 'Filtrer mes cartes' })
  await expect(filter).toHaveAttribute('placeholder', 'Filtrer mes cartes')
  await filter.fill('Zz image e2e')
  await filter.press('Enter')
  await expect(cards).toHaveCount(1)
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  await filter.fill('')
  await filter.press('Enter')
  await expect(cards).toHaveCount(50)
  // Dernière page au clavier : le bouton disparaît sous le focus, qui va à la première copie arrivée.
  await more.focus()
  await page.keyboard.press('Enter')
  await expect(cards).toHaveCount(51)
  await expect(more).toHaveCount(0)
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  await expect(cards.nth(50).locator('h3 > button')).toBeFocused()
  await filter.fill('Zz image e2e')
  await filter.press('Enter')
  await expect(cards).toHaveCount(1)
  await expect(dialog.getByRole('button', { name: titleOf(copy), exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: 'Fermer la vitrine' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(modify(page)).toBeFocused()
})

test('« Ma vitrine » : la lecture filtrée en échec, « Réessayer » relit sous le même filtre', async ({ page, login }) => {
  const me = await viewer(login)
  const copy = imageCopy(me)
  giveCopies(me, 'C')
  await edit(page)
  const dialog = await openShowcase(page)
  const cards = dialog.locator('div[class*="glow-"]')
  await expect(cards).toHaveCount(2)
  await routeOnce(page, (u) => u.pathname === '/api/my-collection' && u.searchParams.has('q'), (r) => r.fulfill({ status: 500 }))
  const filter = dialog.getByRole('searchbox', { name: 'Filtrer mes cartes' })
  await filter.fill('Zz image e2e')
  await filter.press('Enter')
  await expect(dialog.getByRole('alert')).toHaveText(LOAD_FAILED)
  await dialog.getByRole('button', { name: 'Réessayer' }).click()
  await expect(dialog.getByRole('button', { name: titleOf(copy), exact: true })).toBeVisible()
  await expect(cards).toHaveCount(1)
  await expect(filter).toHaveValue('Zz image e2e')
})

// Corps JSON d'un 2xx sans sa clé (jamais rendu par nos routes) : une issue incertaine, jamais une page qui plante. La bio : /settings.
test('« Ma vitrine », écriture à 2xx sans sa clé ({}) : cartes, emplacements, croix et fermeture en aria-disabled pendant l\'enregistrement → l\'alerte d\'issue incertaine, la page reste', async ({ page, login }) => {
  const me = await viewer(login)
  const copy = imageCopy(me)
  await edit(page)
  // Réponse retenue : pendant l'enregistrement, tout attend.
  let release = () => {}
  const held = new Promise<void>((r) => { release = r })
  await routeOnce(page, '**/api/showcase', async (r) => {
    await held
    await r.fulfill({ json: {} })
  }, (r) => r.request().method() === 'POST')
  const dialog = await openShowcase(page)
  await pick(page, copy).click()
  await save(page).click()
  const waits = [pick(page, copy), slotIn(page, 2), removeIn(page, titleOf(copy), 1), save(page),
    dialog.getByRole('button', { name: 'Annuler', exact: true }), dialog.getByRole('button', { name: 'Fermer la vitrine', exact: true })]
  for (const b of waits) await expect(b).toHaveAttribute('aria-disabled', 'true')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()
  release()
  await expect(dialog.getByRole('alert')).toHaveText(UNSURE)
  for (const b of waits) await expect(b).not.toHaveAttribute('aria-disabled')
  await dialog.getByRole('button', { name: 'Fermer la vitrine' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(region(page, 'Vitrine (0/4)')).toBeVisible()
  await expect(h1(page)).toHaveText('Profil')
})

// PF17 : la page gardée par Activity relit sa vitrine à chaque affichage (la ligne du profil : /settings).
test('/profile, réaffichage par Activity : copie en vitrine défaussée (wm.discard) pendant l\'absence → nouvelle lecture, « Vitrine (0/4) »', async ({ page, login }) => {
  const me = await viewer(login)
  const copy = imageCopy(me)
  showcase(me, copy)
  await edit(page)
  await expect(region(page, 'Vitrine (1/4)')).toBeVisible()
  const nav = page.locator('nav a[href="/collection"]').first()
  await hydrated(nav)
  // Marqueur du document : un rechargement complet l'efface, et la page gardée par Activity avec lui.
  await page.evaluate(() => void Object.assign(window, { __spa: true }))
  await nav.click()
  await expect(page).toHaveURL('/collection')
  sql(`select wm.discard(:'uid', :'copy')`, { uid: me.uid, copy })
  const read = page.waitForRequest((r) => new URL(r.url()).pathname === '/api/showcase' && r.method() === 'GET')
  await page.goBack()
  await expect(page).toHaveURL('/profile')
  expect(await page.evaluate(() => '__spa' in window), 'rechargement complet : la page n\'est plus celle gardée par Activity').toBe(true)
  await read
  await expect(region(page, 'Vitrine (0/4)')).toBeVisible()
})

test('/profile, succès récents : « Débutant » atteint en tête avec « Réclamer », puis les réclamés du plus récent ; réclamé → le toast, la ligne focalisée, « 3 / 51 réclamés », le compteur Succès de la coquille tombe', async ({ page, login }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  const me = await viewer(login)
  // « Première commune » réclamé avant-hier, « Curieux » hier ; avec 50 cartes, « Débutant » est atteint (check de la page ou de la coquille).
  sql(`insert into public.user_achievements (user_id, achievement_id, claimed_at) values
  (:'u', md5('wm-ach:first_c')::uuid, now() - interval '2 days'), (:'u', md5('wm-ach:distinct_25')::uuid, now() - interval '1 day')`, { u: me.uid })
  giveCopies(me, 'C', 50)
  await edit(page)
  const recent = region(page, 'Succès récents')
  await expect(recent.getByRole('heading', { level: 3 })).toHaveText(['Débutant', 'Curieux', 'Première commune'])
  await expect(recent).toContainText('2 / 51 réclamés')
  await expect(recent.getByRole('link', { name: 'Tous les succès' })).toHaveAttribute('href', '/achievements')
  const badge = page.locator('nav.hidden a[href="/achievements"] + span[aria-hidden="true"]')
  await expect(badge).toHaveText('1')
  await recent.getByRole('button', { name: 'Réclamer' }).click()
  await expect(toasts(page)).toContainText('Débutant')
  await expect(recent.getByRole('heading', { name: 'Débutant' })).toBeFocused()
  await expect(recent.getByRole('button', { name: 'Réclamer' })).toHaveCount(0)
  await expect(recent).toContainText('3 / 51 réclamés')
  await expect(badge).toHaveCount(0)
})

// Revue 0 de la Task 16b : la ligne réclamée sort des quatre récents quand quatre autres restent à réclamer ; le focus va au titre du bloc.
test('/profile, succès récents : cinq succès à réclamer, le premier réclamé quitte la liste → le focus sur « Succès récents », jamais body', async ({ page, login }) => {
  const me = await viewer(login)
  sql(`insert into public.user_achievements (user_id, achievement_id)
select :'u', md5('wm-ach:' || c)::uuid from unnest(array['first_c', 'first_pc', 'first_r', 'first_sr', 'first_ur']) c`, { u: me.uid })
  await edit(page)
  const recent = region(page, 'Succès récents')
  await expect(recent.getByRole('heading', { level: 3 })).toHaveText(['Première commune', 'Première peu commune', 'Première rare', 'Super rare'])
  await recent.getByRole('button', { name: 'Réclamer' }).first().click()
  await expect(toasts(page)).toContainText('Première commune')
  await expect(recent.getByRole('heading', { level: 3 })).toHaveText(['Première peu commune', 'Première rare', 'Super rare', 'Ultra rare'])
  await expect(page.getByRole('heading', { name: 'Succès récents' })).toBeFocused()
  await expect(recent).toContainText('1 / 51 réclamés')
})

test('/profile, « Réclamer » refusé (409 forcé) : l\'alerte sur la ligne, avec le texte du serveur', async ({ page, login }) => {
  const me = await viewer(login)
  sql(`insert into public.user_achievements (user_id, achievement_id) values (:'u', md5('wm-ach:first_c')::uuid)`, { u: me.uid })
  await edit(page)
  await routeOnce(page, '**/api/achievements/claim', (r) => r.fulfill({ status: 409, json: { error: 'Ce succès a déjà été réclamé', message: 'Ce succès a déjà été réclamé' } }))
  const recent = region(page, 'Succès récents')
  await recent.getByRole('button', { name: 'Réclamer' }).click()
  await expect(recent.getByRole('alert')).toHaveText('Ce succès a déjà été réclamé')
  await expect(recent.getByRole('button', { name: 'Réclamer' })).toBeVisible()
})

// Chaque lecture de la page (règle 12) : 500 et 2xx illisible → l'alerte et « Réessayer » dans son bloc, data-ready ; « Réessayer » → le
// contenu, le focus sur le titre du bloc (le h1 pour le héros), jamais body.
const READS: { what: string; url: (u: URL) => boolean; scope: (page: Page, me: User) => Locator; done: (page: Page, me: User) => Locator; focus: (page: Page, me: User) => Locator }[] = [
  { what: 'du profil', url: (u) => u.pathname === '/rest/v1/profiles', scope: (page) => page.locator('main'),
    done: (page, me) => region(page, me.username).getByRole('heading', { level: 2 }), focus: (page) => h1(page) },
  { what: 'du rang', url: LEADERBOARD, scope: (page, me) => region(page, me.username),
    done: (page, me) => region(page, me.username).getByText('Tu n\'es pas encore classé.'), focus: (page) => h1(page) },
  { what: 'de la vitrine', url: (u) => u.pathname === '/api/showcase', scope: (page) => region(page, /^Vitrine/),
    done: (page) => region(page, 'Vitrine (0/4)').getByText('Emplacement libre').first(), focus: (page) => page.getByRole('heading', { name: 'Vitrine (0/4)' }) },
  // Compteurs lus avec le profil (wm.profile_get, O10), à l'adresse /api/profile/<pseudo>.
  { what: 'des statistiques', url: (u) => /^\/api\/profile\/[^/]+$/.test(u.pathname), scope: (page) => region(page, 'Statistiques'),
    done: (page) => region(page, 'Statistiques').getByRole('link', { name: 'Voir ma collection' }), focus: (page) => page.getByRole('heading', { name: 'Statistiques' }) },
  { what: 'des raretés', url: (u) => u.pathname.endsWith('/collection') && u.searchParams.get('stats') === '1', scope: (page) => region(page, 'Statistiques'),
    done: (page) => region(page, 'Statistiques').getByRole('link', { name: 'Voir ma collection' }), focus: (page) => page.getByRole('heading', { name: 'Statistiques' }) },
  { what: 'des succès', url: (u) => u.pathname === '/rest/v1/user_achievements', scope: (page) => region(page, 'Succès récents'),
    done: (page) => region(page, 'Succès récents').getByRole('link', { name: 'Tous les succès' }), focus: (page) => page.getByRole('heading', { name: 'Succès récents' }) },
]

for (const [label, reply] of FAILS) {
  for (const read of READS) {
    test(`/profile, lecture ${read.what} en échec (${label}) : l'alerte et « Réessayer » dans son bloc, data-ready ; « Réessayer » → le contenu, le focus sur son titre`, async ({ page, login }) => {
      const me = await viewer(login)
      await routeOnce(page, read.url, (r) => r.fulfill(reply), (r) => r.request().method() === 'GET')
      await edit(page)
      const scope = read.scope(page, me)
      await expect(scope.getByRole('alert')).toHaveText(LOAD_FAILED)
      await expect(page.locator('main').getByRole('alert')).toHaveCount(1)
      await scope.getByRole('button', { name: 'Réessayer' }).click()
      await expect(read.done(page, me)).toBeVisible()
      await expect(read.focus(page, me)).toBeFocused()
    })
  }

  test(`« Ma vitrine », lecture des copies en échec (${label}) : l'alerte et « Réessayer » dans la modale ; « Réessayer » → les copies, le focus sur le titre`, async ({ page, login }) => {
    const me = await viewer(login)
    const copy = imageCopy(me)
    await edit(page)
    await routeOnce(page, (u) => u.pathname === '/api/my-collection', (r) => r.fulfill(reply))
    const dialog = await openShowcase(page)
    await expect(dialog.getByRole('alert')).toHaveText(LOAD_FAILED)
    await dialog.getByRole('button', { name: 'Réessayer' }).click()
    await expect(dialog.getByRole('button', { name: titleOf(copy), exact: true })).toBeVisible()
    await expect(dialog.getByRole('heading', { name: 'Ma vitrine' })).toBeFocused()
  })
}

test('/profile à 360 px, un emplacement posé, une bio d\'un seul mot de 280 caractères : aucun défilement horizontal, ni dans « Ma vitrine » ; cibles d\'au moins 44 px', async ({ page, login }) => {
  const me = await viewer(login)
  const copy = imageCopy(me)
  showcase(me, copy)
  sql(`update public.profiles set bio = :'bio' where id = :'uid'`, { bio: 'b'.repeat(280), uid: me.uid })
  // Un seul succès à réclamer : « Rare » (la copie à image) déjà réclamé, le check n'en ajoute aucun.
  sql(`insert into public.user_achievements (user_id, achievement_id, claimed_at) values (:'u', md5('wm-ach:first_c')::uuid, null),
  (:'u', md5('wm-ach:first_r')::uuid, now())`, { u: me.uid })
  await page.setViewportSize({ width: 360, height: 800 })
  await edit(page)
  await noSideScroll(page)
  // La page, sans le pied (mentions et liens légaux) : Voir comme les autres, Modifier le profil, Profil public, Voir le classement,
  // Modifier la vitrine, Voir ma collection, Réclamer, Tous les succès.
  const view = page.locator('main [data-ready]')
  const targets = view.getByRole('button').or(view.getByRole('link'))
  await expect(targets).toHaveCount(8)
  await expectTargets(...await targets.all())
  const dialog = await openShowcase(page)
  await expect(dialog.locator('div[class*="glow-"]')).toHaveCount(1)
  expect(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(true)
  await expectTargets(slotIn(page, 1), slotIn(page, 2), removeIn(page, titleOf(copy), 1), dialog.getByRole('button', { name: 'Fermer la vitrine' }), save(page),
    dialog.getByRole('button', { name: 'Annuler', exact: true }))
})

// Profil d'un autre (O10, M profil?u=Colibri) : statistiques, rang de la semaine dans la ligne de méta et succès récents, lus avec le profil.
test('profil public d\'un autre : rang « Ne au classement », statistiques (dont 1 / 1 bataille gagnée), succès récents du plus récent', async ({ page, login }) => {
  const me = await viewer(login)
  const owner = player()
  giveCopies(owner, 'C', 2)
  // Victoire par la vraie fin de partie (battle_finish, profils tenus, comme 50_profile_extras) : compteurs, mouvements et classement justes.
  sql(`update wm.user_stats set packs_opened = 9 where user_id = :'o';
begin;
insert into public.battles (challenger_id, opponent_id, status, game_state) values (:'o', :'m', 'active', '{"players": {}, "turnHistory": []}')
returning id as battle \\gset
select wm.lock_users(array[:'o', :'m']::uuid[]);
select wm.battle_finish(:'battle', :'o');
commit;
insert into public.user_achievements (user_id, achievement_id, unlocked_at) values (:'o', md5('wm-ach:first_c')::uuid, now() - interval '2 days'),
  (:'o', md5('wm-ach:first_r')::uuid, now())`, { o: owner.uid, m: me.uid })
  const titles = sql(`select string_agg(title, '|' order by sort_order) from public.achievements
where id in (md5('wm-ach:first_r')::uuid, md5('wm-ach:first_c')::uuid)`).split('|')
  await open(page, owner.username)
  await expect(hero(page, owner).getByText(/^[\d\u202f]+(er|e) au classement$/)).toBeVisible()
  const stats = region(page, 'Statistiques')
  await expect(stats.locator('p:has(> b.stat)')).toHaveText(['2cartes', '2différentes', '9paquets ouverts', '1 / 1bataille gagnée', '0vente',
    '0échange', '0enchère remportée'])
  await expect(stats.getByRole('list', { name: 'Cartes par rareté' }).getByRole('listitem')).toHaveCount(6)
  const recent = region(page, 'Succès récents')
  await expect(recent.getByRole('listitem')).toHaveCount(2)
  // Du plus récent : « Rare » (à l'instant), puis « Commune » (avant-hier), datés au jour seul, sans l'heure jusque dans le balisage (2530).
  const [c, r] = titles
  await expect(recent.getByRole('listitem').first()).toContainText(r)
  await expect(recent.getByRole('listitem').last()).toContainText(c)
  await expect(recent.locator('time')).toHaveText(['aujourd\'hui', 'il y a 2 jours'])
  for (const t of await recent.locator('time').all()) await expect(t).toHaveAttribute('datetime', /^\d{4}-\d{2}-\d{2}$/)
  // Médaille de sa catégorie (« Cartes et rareté » : les étincelles de /achievements), pas un trophée pour tous.
  await expect(recent.locator('svg.lucide-sparkles')).toHaveCount(2)
})

test('profil privé d\'un autre : ni statistiques ni succès récents pour un inconnu (vue réduite, O10) ; devenu ami, les deux', async ({ page, login }) => {
  const me = await viewer(login)
  const owner = player()
  makePrivate(owner)
  sql(`insert into public.user_achievements (user_id, achievement_id) values (:'o', md5('wm-ach:first_c')::uuid)`, { o: owner.uid })
  await open(page, owner.username)
  await expect(page.getByText(/au classement$/)).toHaveCount(0)
  await expect(region(page, 'Statistiques')).toHaveCount(0)
  await expect(region(page, 'Succès récents')).toHaveCount(0)
  befriend(me, owner)
  await open(page, owner.username)
  await expect(region(page, 'Statistiques').getByText('paquet ouvert', { exact: true })).toBeVisible()
  await expect(region(page, 'Succès récents').getByRole('listitem')).toHaveCount(1)
})

test('profil d\'un autre à 360 px, statistiques et succès récents : aucun défilement horizontal', async ({ page, login }) => {
  await viewer(login)
  const owner = player({ username: longUsername() })
  sql(`update wm.user_stats set packs_opened = 123456 where user_id = :'o';
insert into public.user_achievements (user_id, achievement_id) values (:'o', md5('wm-ach:first_c')::uuid)`, { o: owner.uid })
  await page.setViewportSize({ width: 360, height: 800 })
  await open(page, owner.username)
  await expect(region(page, 'Succès récents').getByRole('listitem')).toHaveCount(1)
  await noSideScroll(page)
})

test('présence (O8, V9) : « En ligne » en tête de la méta d\'un ami, « Vu il y a 2 h » d\'un membre public de ma guilde ; rien pour un inconnu, '
  + 'un membre au profil privé (vue réduite), ni sur le sien', async ({ page, login }) => {
  const me = await viewer(login)
  const [friend, mate, shy, stranger] = [player(), player(), player(), player()]
  befriend(me, friend)
  const guild = makeGuild(me, [mate, shy])
  try {
    // Amis du chef par makeGuild : la vue d'un membre (et non d'un ami) se lit par une amitié retirée.
    sql(`delete from public.friendships where requester_id = :'m' and addressee_id in (:'a', :'b')`, { m: me.uid, a: mate.uid, b: shy.uid })
    makePrivate(shy)
    for (const u of [friend, shy, stranger]) seenAgo(u, '1 minute')
    seenAgo(mate, '2 hours')
    await open(page, friend.username)
    await expect(hero(page, friend).getByText('En ligne', { exact: true })).toBeVisible()
    await open(page, mate.username)
    await expect(hero(page, mate).getByText('Vu il y a 2 h', { exact: true })).toBeVisible()
    // L'horloge des autres éléments de la méta ; « En ligne » a son point.
    await expect(hero(page, mate).getByText('Vu il y a 2 h', { exact: true }).locator('svg')).toHaveCount(1)
    for (const u of [stranger, shy, me]) {
      await open(page, u.username)
      await expect(h1(page)).toHaveText(u.username)
      await expect(page.locator('main').getByText(/^(En ligne|Vu (il y a|hier|le))/)).toHaveCount(0)
    }
  } finally {
    sql(`delete from public.guilds where id = :'g'`, { g: guild })
  }
})
