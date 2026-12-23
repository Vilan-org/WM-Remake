import { randomUUID } from 'node:crypto'
import type { Browser, BrowserContext, Locator, Page, Request } from '@playwright/test'
import { formatInt, sourceText } from '../lib/format.ts'
import {
  befriend, cookieFor, expect, expectTargets, FAILS, giveCopies, hydrated, makeGuild, makePlayer, noSideScroll, press, rewriteJson, routeOnce,
  sql, test, toasts, UNSURE,
} from './fixtures'

// Les workers partagent la base du banc : chaque test a ses joueurs, supprimés à la fin (batailles, decks, amitiés, grand livre et
// notifications suivent en cascade).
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

// Une bataille posée par sql passe par les fonctions (Global Constraints, E2E) : défi de a à b ; renvoie son id.
const challenge = (a: User, b: User) => sql(`select wm.battle_create(:'a', :'b') ->> 'id'`, { a: a.uid, b: b.uid })
const act = (u: User, id: string, action: string) => sql(`select from wm.battle_action(:'u', :'id', :'a')`, { u: u.uid, id, a: action })
// Bataille close : b accepte, chacun pose 3 copies C, b abandonne en partie, a gagne (récompenses normales).
function won(a: User, b: User): string {
  const id = challenge(a, b)
  sql(`select from wm.battle_action(:'b', :'id', 'accept');
select from wm.battle_action(:'a', :'id', 'submit_deck', jsonb_build_object('card_ids', string_to_array(:'ca', ',')));
select from wm.battle_action(:'b', :'id', 'submit_deck', jsonb_build_object('card_ids', string_to_array(:'cb', ',')));
select from wm.battle_action(:'b', :'id', 'forfeit');`,
  { a: a.uid, b: b.uid, id, ca: giveCopies(a, 'C', 3).join(','), cb: giveCopies(b, 'C', 3).join(',') })
  expect(sql(`select status || ' ' || winner_id from public.battles where id = :'id'`, { id })).toBe(`completed ${a.uid}`)
  return id
}
// Avatar d'un joueur (2430, B1) : une image servie par l'app, aucune requête vers Commons.
const AVATAR = '/textures/grain.webp'
const avatar = (u: User) => sql(`update public.profiles set avatar_url = :'url' where id = :'id'`, { url: AVATAR, id: u.uid })
const count = (a: User, b: User) => sql(`select count(*) from public.battles where challenger_id = :'a' and opponent_id = :'b'`, { a: a.uid, b: b.uid })
// Défis lancés par a, du plus ancien au plus récent (un seul attendu là où il sert).
const battleOf = (a: User) => sql(`select id from public.battles where challenger_id = :'a' order by created_at`, { a: a.uid })

// data-ready : batailles et amis lus (ou en échec), session connue.
async function open(page: Page) {
  await page.goto('/battle')
  await page.locator('main [data-ready]').waitFor()
}
// Le temps qu'une lecture reçue soit appliquée (une alerte effacée à tort aurait disparu).
const settle = (page: Page) => page.evaluate(() => new Promise((r) => setTimeout(r, 300)))
const reads = (r: Request) => r.method() === 'GET' && new URL(r.url()).pathname === '/api/battles'
const posts = (r: Request) => r.method() === 'POST' && new URL(r.url()).pathname === '/api/battles'
const shopReads = (r: Request) => new URL(r.url()).pathname === '/api/shop'
// Cache Components garde les pages quittées dans le DOM (display: none) : seul le visible compte.
const h1 = (page: Page) => page.locator('main h1').filter({ visible: true })
const tab = (page: Page, name: string) => page.getByRole('tab', { name })
// Lignes de l'onglet choisi qui mènent à l'arène (le défi reçu, lui, ouvre son dialogue : row()).
const battles = (page: Page) => page.getByRole('tabpanel').getByRole('link')
const row = (page: Page, u: User) => page.getByRole('tabpanel').getByRole('button', { name: `Contre ${u.username}` })
const BATTLE_URL = /\/battle\/[0-9a-f-]{36}$/
const LIMIT = 'Limite quotidienne de défis atteinte'

// Modale « Défier un ami » (panneau « Défis du jour ») : l'ami en radio, « Voir la bataille » à la place d'un ami déjà en bataille.
const defier = (page: Page) => page.getByRole('button', { name: 'Défier un ami' })
const modal = (page: Page) => page.getByRole('dialog', { name: 'Défier un ami' })
const radio = (page: Page, u: User) => modal(page).getByRole('radio', { name: u.username, exact: true })
const envoyer = (page: Page) => modal(page).getByRole('button', { name: 'Envoyer le défi' })
// Étapes d'un bloc « Ensuite » ou « Si tu acceptes » (section nommée par son titre).
const steps = (page: Page, name: string) => page.getByRole('region', { name }).getByRole('listitem')
async function openModal(page: Page) {
  await defier(page).click()
  await expect(modal(page)).toBeVisible()
}
// Défi par la modale (Task 11a) : ouvrir « Défier un ami », cocher l'ami, « Envoyer le défi » (au clavier : focus et Entrée).
async function challengeVia(page: Page, u: User) {
  await openModal(page)
  await radio(page, u).check()
  await press(envoyer(page))
}
// Règles lues par la page, surchargées dans la seule réponse de cette page (jamais wm.config : les workers partagent la base).
async function rulesAs(page: Page, rules: Record<string, number>) {
  await page.route('**/api/battles', async (r) => {
    if (r.request().method() !== 'GET') return r.fallback()
    const res = await r.fetch()
    const body = await res.json()
    await r.fulfill({ response: res, json: { ...body, rules: { ...body.rules, ...rules } } })
  })
}

test('sans ami : h1 et titre, « 0 / 3 défis aujourd\'hui » ; la modale dit « Aucun ami à défier. » avec le lien « Amis », sans « Envoyer le défi » ; GET /api/battles porte le fuseau du navigateur', async ({ page, login }) => {
  await viewer(login)
  const read = page.waitForRequest(reads)
  await open(page)
  expect(await (await read).headerValue('x-wiki-calendar-tz')).toBe(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone))
  await expect(h1(page)).toHaveText('Bataille')
  await expect(page).toHaveTitle(/^Bataille — /)
  await expect(page.getByText('0 / 3 défis aujourd\'hui', { exact: true })).toBeVisible()
  await expect(page.getByText(/^Nouveaux défis à/)).toHaveCount(0)
  await expect(page.getByRole('tabpanel')).toHaveText('Aucune bataille en cours.')
  await openModal(page)
  await expect(modal(page)).toContainText('Aucun ami à défier.')
  await expect(modal(page)).toContainText('Ajoute des amis depuis la page Amis.')
  await expect(modal(page).getByRole('link', { name: 'Amis', exact: true })).toHaveAttribute('href', '/friends')
  await expect(envoyer(page)).toHaveCount(0)
  await expect(modal(page).getByRole('heading', { name: 'Ensuite' })).toHaveCount(0)
})

test('un ami, au clavier : « Défier un ami » → la modale, l\'ami coché, « Ensuite » à son nom ; « Envoyer le défi » → /battle/<id>, le toast, une bataille en base ; relue à l\'affichage (lien « Amis » puis goBack) : « 1 / 3 défis aujourd\'hui », « Voir la bataille » dans la modale, « Contre <ami> » en attente', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  await open(page)
  await press(defier(page))
  await expect(modal(page).getByRole('heading', { level: 2, name: 'Défier un ami' })).toBeVisible()
  await expect(modal(page)).toContainText('Défi 1 / 3 aujourd\'hui')
  await expect(modal(page).getByRole('radiogroup', { name: 'Choisis un ami' })).toBeVisible()
  // Seul ami libre : déjà choisi, comme la maquette.
  await expect(radio(page, friend)).toBeChecked()
  await expect(steps(page, 'Ensuite').first()).toHaveText(`${friend.username} a 24 h pour accepter, sinon le défi expire.`)
  await press(envoyer(page))
  await expect(page).toHaveURL(BATTLE_URL)
  // Navigation client vers l'arène : le toast survit (un rechargement complet l'emporterait).
  await expect(page.getByText(`En attente de la réponse de ${friend.username}.`, { exact: true })).toBeVisible()
  await expect(toasts(page)).toContainText(`Défi envoyé à ${friend.username}.`)
  const id = new URL(page.url()).pathname.split('/').pop()!
  expect(count(me, friend)).toBe('1')
  expect(sql(`select id from public.battles where challenger_id = :'a'`, { a: me.uid })).toBe(id)

  // PF1 : l'arène et son « Retour aux batailles » arrivent avec la Task 13 ; la relecture à l'affichage passe par le lien « Amis ».
  await page.goBack()
  await expect(page).toHaveURL('/battle')
  // La modale fermée en quittant la page (Activity) : on ne la retrouve pas ouverte.
  await expect(modal(page)).toHaveCount(0)
  const nav = page.locator('nav a[href="/friends"]').first()
  await hydrated(nav)
  // Marqueur du document : un rechargement complet l'efface, et la page gardée par Activity avec lui.
  await page.evaluate(() => void Object.assign(window, { __spa: true }))
  await nav.click()
  await expect(page).toHaveURL('/friends')
  const reread = page.waitForRequest(reads)
  await page.goBack()
  await expect(page).toHaveURL('/battle')
  expect(await page.evaluate(() => '__spa' in window), 'rechargement complet : la page n\'est plus celle gardée par Activity').toBe(true)
  await reread
  // /friends, gardée par Activity, a aussi son panneau « Défis du jour » (Task 15a du M6c) : seul le visible compte.
  await expect(page.getByText('1 / 3 défis aujourd\'hui', { exact: true }).filter({ visible: true })).toBeVisible()
  await expect(tab(page, 'En cours')).toHaveAttribute('aria-selected', 'true')
  await expect(battles(page)).toHaveCount(1)
  await expect(battles(page)).toHaveAttribute('href', `/battle/${id}`)
  await expect(battles(page)).toContainText(`Contre ${friend.username}`)
  await expect(battles(page)).toContainText(`En attente de ${friend.username}`)
  await expect(battles(page).locator('time').first()).toHaveText('à l\'instant')
  await openModal(page)
  await expect(modal(page).getByRole('link', { name: 'Voir la bataille' })).toHaveAttribute('href', `/battle/${id}`)
  await expect(modal(page).getByRole('link', { name: 'Voir la bataille' })).toHaveAccessibleName(`${friend.username} Voir la bataille`)
  await expect(radio(page, friend)).toHaveCount(0)
  // Aucun ami libre : ni « Ensuite » ni « Envoyer le défi ».
  await expect(envoyer(page)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(modal(page)).toHaveCount(0)
  await expect(defier(page)).toBeFocused()
})

test('modale à deux amis, l\'un déjà en bataille : un seul radio (l\'autre), « Voir la bataille » pour le premier ; cocher change le nom de « Ensuite » ; « Fermer le défi » rend le focus à « Défier un ami »', async ({ page, login }) => {
  const me = await viewer(login)
  const [busy, free, other] = [player(), player(), player()]
  for (const f of [busy, free, other]) befriend(me, f)
  const id = challenge(busy, me)
  await open(page)
  await openModal(page)
  await expect(modal(page).getByRole('radio')).toHaveCount(2)
  await expect(radio(page, busy)).toHaveCount(0)
  const see = modal(page).getByRole('link', { name: 'Voir la bataille' })
  await expect(see).toHaveAttribute('href', `/battle/${id}`)
  await expect(see).toHaveAccessibleName(`${busy.username} Voir la bataille`)
  await radio(page, other).check()
  await expect(steps(page, 'Ensuite').first()).toHaveText(`${other.username} a 24 h pour accepter, sinon le défi expire.`)
  await radio(page, free).check()
  await expect(steps(page, 'Ensuite').first()).toHaveText(`${free.username} a 24 h pour accepter, sinon le défi expire.`)
  await modal(page).getByRole('button', { name: 'Fermer le défi' }).click()
  await expect(modal(page)).toHaveCount(0)
  await expect(defier(page)).toBeFocused()
  // « Annuler » ferme aussi, sans rien envoyer.
  await openModal(page)
  await modal(page).getByRole('button', { name: 'Annuler' }).click()
  await expect(modal(page)).toHaveCount(0)
  expect(count(me, free)).toBe('0')
})

test('« Ensuite » et « Si tu acceptes » : chiffres lus des règles (invite_ttl_h 48, 5 questions par la réponse de la page), jamais en dur ; celui qui défie attaque d\'abord', async ({ page, login }) => {
  const me = await viewer(login)
  const [friend, from] = [player(), player()]
  befriend(me, friend)
  befriend(me, from)
  challenge(from, me)
  await rulesAs(page, { invite_ttl_h: 48, questions: 5 })
  await open(page)
  await openModal(page)
  await radio(page, friend).check()
  await expect(modal(page).getByRole('heading', { level: 3, name: 'Ensuite' })).toBeVisible()
  await expect(steps(page, 'Ensuite')).toHaveText([
    `${friend.username} a 48 h pour accepter, sinon le défi expire.`,
    'Vous choisissez chacun 3 cartes différentes. Tes PV sont la somme de leurs DEF.',
    'Les quiz se préparent, puis vous attaquez à tour de rôle (toi d\'abord), une carte pas encore utilisée par tour.',
    'Ton adversaire répond à 5 questions sur l\'article de ta carte : chaque erreur lui coûte ATK ÷ 5 PV.',
  ])
  await page.keyboard.press('Escape')
  await row(page, from).click()
  const dialog = page.getByRole('dialog', { name: `Défi de ${from.username}` })
  await expect(dialog.getByRole('heading', { level: 3, name: 'Si tu acceptes' })).toBeVisible()
  await expect(steps(page, 'Si tu acceptes')).toHaveText([
    'Vous choisissez chacun 3 cartes différentes. Tes PV sont la somme de leurs DEF.',
    `Les quiz se préparent, puis vous attaquez à tour de rôle (${from.username} d'abord), une carte pas encore utilisée par tour.`,
    'Ton adversaire répond à 5 questions sur l\'article de ta carte : chaque erreur lui coûte ATK ÷ 5 PV.',
  ])
})

test('quota atteint (3 défis du jour posés par sql) : « Défier un ami » en aria-disabled et décrit, « Nouveaux défis à <heure> », « Voir l\'abonnement » ; un clic n\'ouvre rien et n\'envoie aucun POST', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  // Un défi retiré compte (M5a-12).
  for (let i = 0; i < 3; i++) act(me, challenge(me, friend), 'withdraw_invite')
  await open(page)
  await expect(page.getByText('3 / 3 défis aujourd\'hui', { exact: true })).toBeVisible()
  await expect(page.getByText(/^Nouveaux défis à \d{2}:\d{2}$/)).toBeVisible()
  const button = defier(page)
  await expect(button).toHaveAttribute('aria-disabled', 'true')
  await expect(button).toHaveAccessibleDescription(/Tu as utilisé tes 3 défis du jour\.$/)
  // Quota gratuit : le lien vers l'abonnement (hors de la phrase, qui décrit « Défier un ami »).
  await expect(page.getByRole('button', { name: 'Voir l\'abonnement' })).toBeVisible()
  const sent = page.waitForRequest(posts, { timeout: 1_500 }).then(() => true, () => false)
  // Playwright tient aria-disabled pour inactif et attendrait : le clic est forcé, comme celui d'un joueur.
  await button.click({ force: true })
  await page.keyboard.press('Enter')
  expect(await sent, 'POST /api/battles envoyé malgré le quota atteint').toBe(false)
  await expect(modal(page)).toHaveCount(0)
  await expect(page).toHaveURL('/battle')
  expect(count(me, friend)).toBe('3')
})

test('refus 429 forcé : l\'alerte « Limite quotidienne de défis atteinte » dans la modale, aucune bataille, la page reste', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  await open(page)
  await routeOnce(page, '**/api/battles', (r) => r.fulfill({ status: 429, json: { status: 429, error: LIMIT, message: LIMIT } }),
    (r) => r.request().method() === 'POST')
  const reread = page.waitForResponse((r) => reads(r.request()) && r.status() === 200)
  await challengeVia(page, friend)
  await expect(modal(page).getByRole('alert')).toHaveText(LIMIT)
  // Le quota relu n'est pas atteint (en vrai : la borne de 2 × limite sur 24 h) : l'alerte reste jusqu'au défi suivant.
  await reread
  await settle(page)
  await expect(modal(page).getByRole('alert')).toHaveText(LIMIT)
  await expect(page).toHaveURL('/battle')
  expect(count(me, friend)).toBe('0')
})

test('refus 429 de la borne glissante (quota du jour sous la limite) : passé retry_after, le poll suivant efface l\'alerte', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  await page.clock.install()
  await open(page)
  const until = Date.now() + 2_000
  await routeOnce(page, '**/api/battles', (r) => r.fulfill({ status: 429,
    json: { status: 429, error: LIMIT, message: LIMIT, retry_after: new Date(until).toISOString() } }), (r) => r.request().method() === 'POST')
  const reread = page.waitForResponse((r) => reads(r.request()) && r.status() === 200)
  await challengeVia(page, friend)
  const alert = modal(page).getByRole('alert')
  await expect(alert).toHaveText(LIMIT)
  await reread
  // retry_after passé (l'heure du serveur, estimée par l'en-tête Date à la seconde près, retarde d'une seconde au plus).
  await wait(Math.max(0, until + 1_500 - Date.now()))
  await page.clock.runFor(15_000)
  await expect(alert).toHaveCount(0)
  expect(count(me, friend)).toBe('0')
})

test('session illisible (getSession nul) : les batailles en échec ; session revenue, « Réessayer » des batailles → les onglets, le focus sur l\'onglet sélectionné', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  // Cookies cachés au JS jusqu'à __session : getSession() rend null, les requêtes gardent leur cookie.
  await page.addInitScript(() => {
    const d = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie')!
    Object.defineProperty(document, 'cookie', { configurable: true, get: () => ('__session' in window ? d.get!.call(document) : ''),
      set: (v: string) => d.set!.call(document, v) })
  })
  await open(page)
  const failed = page.locator('main').getByRole('alert').filter({ hasText: 'Tes batailles n\'ont pas pu être chargées.' })
  await expect(failed).toBeVisible()
  await page.evaluate(() => void Object.assign(window, { __session: true }))
  // Les amis (et la session) relus après les batailles : le focus attend la session.
  const listed = page.waitForResponse((r) => reads(r.request()) && r.status() === 200)
  await routeOnce(page, '**/api/friends', async (r) => {
    await listed
    await wait(300)
    await r.fallback()
  })
  await press(failed.locator('xpath=..').getByRole('button', { name: 'Réessayer' }))
  await expect(tab(page, 'En cours')).toHaveAttribute('aria-selected', 'true')
  await expect(tab(page, 'En cours')).toBeFocused()
  await openModal(page)
  await expect(radio(page, friend)).toBeVisible()
})

test('refus du quota par le serveur (atteint ailleurs après la lecture) : l\'alerte reste tant que le quota relu est atteint ; passé Pro, le poll le relit sous la limite → l\'alerte tombe', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  await page.clock.install()
  await open(page)
  // Trois défis posés ailleurs (un autre onglet) après la lecture : la page montre encore 0 / 3 et « Défier un ami » actif.
  for (let i = 0; i < 3; i++) act(me, challenge(me, friend), 'withdraw_invite')
  await challengeVia(page, friend)
  const alert = modal(page).getByRole('alert')
  await expect(alert).toHaveText(LIMIT)
  await expect(page.getByText('3 / 3 défis aujourd\'hui', { exact: true })).toBeVisible()
  await expect(envoyer(page)).toHaveAttribute('aria-disabled', 'true')
  await expect(envoyer(page)).toHaveAccessibleDescription(/Tu as utilisé tes 3 défis du jour\.$/)
  await expect(defier(page)).toHaveAttribute('aria-disabled', 'true')
  await settle(page)
  await expect(alert).toHaveText(LIMIT)
  sql(`update public.profiles set is_pro = true where id = :'uid'`, { uid: me.uid })
  await page.clock.runFor(15_000)
  await expect(page.getByText('3 / 10 défis aujourd\'hui', { exact: true })).toBeVisible()
  await expect(alert).toHaveCount(0)
  await expect(envoyer(page)).not.toHaveAttribute('aria-disabled', 'true')
})

// L'écriture (le défi par défaut ; PATCH '**/api/battles/*' pour répondre à un défi reçu) atteint le serveur, sa réponse est perdue (500) ;
// puis la seule relecture qui suit l'échec est retenue jusqu'à release() (sans elle, l'alerte ne vit que l'aller-retour de cette
// relecture). Jamais la lecture initiale, déjà faite, ni le poll de 15 s, encore loin.
async function lostReply(page: Page, url = '**/api/battles', method = 'POST'): Promise<() => void> {
  let armed = false
  let release!: () => void
  const held = new Promise<void>((r) => { release = r })
  await routeOnce(page, url, async (r) => {
    await r.fetch()
    armed = true
    await r.fulfill({ status: 500 })
  }, (r) => r.request().method() === method)
  await routeOnce(page, '**/api/battles', async (r) => {
    await held
    await r.fallback()
  }, (r) => armed && r.request().method() === 'GET')
  return release
}

test('issue incertaine (bataille créée, réponse 500) : l\'alerte UNSURE dans la modale, sans toast ; la relecture relâchée → « Voir la bataille » focalisé, l\'alerte tombe, une seule bataille ; retirée ensuite, l\'ami revient en radio sans l\'alerte', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  await page.clock.install()
  await open(page)
  const release = await lostReply(page)
  await challengeVia(page, friend)
  const alert = modal(page).getByRole('alert')
  await expect(alert).toHaveText(UNSURE)
  await expect(page).toHaveURL('/battle')
  await expect(toasts(page).locator('p')).toHaveCount(0)
  release()
  const see = modal(page).getByRole('link', { name: 'Voir la bataille' })
  await expect(see).toBeFocused()
  await expect(alert).toBeHidden()
  expect(count(me, friend)).toBe('1')
  // L'issue incertaine est effacée, pas masquée : la ligne qui change encore (défi retiré, lu au poll) ne la fait pas revenir.
  act(me, battleOf(me), 'withdraw_invite')
  await page.clock.runFor(15_000)
  await expect(radio(page, friend)).toBeVisible()
  await settle(page)
  await expect(alert).toHaveCount(0)
})

test('issue incertaine, défi jamais arrivé (500 sans le serveur) : la relecture ne montre aucune bataille, l\'alerte reste ; « Envoyer le défi » de nouveau → la même Idempotency-Key, la bataille créée', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  await open(page)
  await routeOnce(page, '**/api/battles', (r) => r.fulfill({ status: 500 }), (r) => r.request().method() === 'POST')
  const first = page.waitForRequest(posts)
  const reread = page.waitForResponse((r) => reads(r.request()) && r.status() === 200)
  await challengeVia(page, friend)
  const key = await (await first).headerValue('idempotency-key')
  await reread
  await settle(page)
  const alert = modal(page).getByRole('alert')
  await expect(alert).toHaveText(UNSURE)
  expect(count(me, friend)).toBe('0')
  const second = page.waitForRequest(posts)
  await envoyer(page).click()
  expect(await (await second).headerValue('idempotency-key')).toBe(key)
  await expect(page).toHaveURL(BATTLE_URL)
  expect(count(me, friend)).toBe('1')
})

test('issue incertaine, bataille créée puis refusée avant toute relecture : l\'ami reste en radio, l\'alerte reste ; « Envoyer le défi » de nouveau → une clé neuve et une seconde bataille, jamais le 201 rejoué de la première', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  await open(page)
  const release = await lostReply(page)
  const first = page.waitForRequest(posts)
  await challengeVia(page, friend)
  const key = await (await first).headerValue('idempotency-key')
  const alert = modal(page).getByRole('alert')
  await expect(alert).toHaveText(UNSURE)
  const old = battleOf(me)
  act(friend, old, 'decline')
  release()
  // Relecture appliquée : le défi refusé compte au quota et passe sous « Terminées ».
  await expect(page.getByText('1 / 3 défis aujourd\'hui', { exact: true })).toBeVisible()
  await expect(alert).toHaveText(UNSURE)
  await expect(radio(page, friend)).toBeChecked()
  const second = page.waitForRequest(posts)
  await envoyer(page).click()
  expect(await (await second).headerValue('idempotency-key')).not.toBe(key)
  await expect(page).toHaveURL(BATTLE_URL)
  expect(new URL(page.url()).pathname).not.toBe(`/battle/${old}`)
  expect(count(me, friend)).toBe('2')
})

test('réponse du défi arrivée après un départ vers « Amis » (modale fermée par Échap) : le joueur reste sur /friends, le toast dit le défi envoyé', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  await open(page)
  let go!: () => void
  const gate = new Promise<void>((r) => { go = r })
  await routeOnce(page, '**/api/battles', async (r) => {
    await gate
    await r.fallback()
  }, (r) => r.request().method() === 'POST')
  const nav = page.locator('nav a[href="/friends"]').first()
  await hydrated(nav)
  const sent = page.waitForRequest(posts)
  await challengeVia(page, friend)
  await sent
  await page.keyboard.press('Escape')
  await expect(modal(page)).toHaveCount(0)
  await nav.click()
  await expect(page).toHaveURL('/friends')
  const answered = page.waitForResponse((r) => posts(r.request()))
  go()
  expect((await answered).status()).toBe(201)
  await expect(toasts(page)).toContainText(`Défi envoyé à ${friend.username}.`)
  expect(await page.waitForURL(BATTLE_URL, { timeout: 1_500 }).then(() => true, () => false), 'la réponse tardive a emmené le joueur vers l\'arène').toBe(false)
  await expect(page).toHaveURL('/friends')
  expect(count(me, friend)).toBe('1')
})

test('défi reçu : la ligne « Défi reçu : à toi de répondre » ouvre « Défi de <pseudo> » (reçu à l\'instant, l\'encart, l\'échéance) ; « Refuser » → la modale fermée, la bataille sous « Terminées » en « Annulée », la boutique relue', async ({ page, login }) => {
  const me = await viewer(login)
  const from = player()
  befriend(me, from)
  const id = challenge(from, me)
  await open(page)
  await expect(row(page, from)).toContainText('Défi reçu : à toi de répondre')
  await expect(row(page, from)).toHaveAttribute('aria-haspopup', 'dialog')
  await expect(row(page, from).locator('time').last()).toHaveText(/^\d+h \d\dm \d\ds$/)
  await press(row(page, from))
  const dialog = page.getByRole('dialog', { name: `Défi de ${from.username}` })
  await expect(dialog).toContainText('reçu à l\'instant')
  await expect(dialog).toContainText(`${from.username} te défie en bataille`)
  await expect(dialog.locator('time[datetime]').last()).toHaveText(/^\d+h \d\dm \d\ds$/)
  const shop = page.waitForRequest(shopReads)
  await press(dialog.getByRole('button', { name: 'Refuser' }))
  await expect(dialog).toHaveCount(0)
  await shop
  expect(sql(`select status from public.battles where id = :'id'`, { id })).toBe('cancelled')
  await expect(page.getByRole('tabpanel')).toHaveText('Aucune bataille en cours.')
  await expect(page.getByRole('tabpanel').getByText('Aucune bataille en cours.', { exact: true })).toBeFocused()
  await tab(page, 'Terminées').click()
  await expect(battles(page)).toHaveCount(1)
  await expect(battles(page).getByText('Annulée', { exact: true })).toBeVisible()
})

test('défi reçu, « Accepter le défi » → l\'arène au choix des cartes ; refus du serveur (défi retiré entre-temps) → l\'alerte dans la modale', async ({ page, login }) => {
  const me = await viewer(login)
  const [from, gone] = [player(), player()]
  befriend(me, from)
  befriend(me, gone)
  const id = challenge(from, me)
  const old = challenge(gone, me)
  await open(page)
  act(gone, old, 'withdraw_invite')
  await row(page, gone).click()
  const refused = page.getByRole('dialog', { name: `Défi de ${gone.username}` })
  await refused.getByRole('button', { name: 'Accepter le défi' }).click()
  await expect(refused.getByRole('alert')).not.toBeEmpty()
  await expect(page).toHaveURL('/battle')
  // Le refus relu a fait passer la ligne de l'ouvreur sous « Terminées » : le dialogue reste pour dire le refus, et le fermer rend le
  // focus à la ligne de même rang (jamais à body).
  await expect(page.getByRole('tabpanel').getByRole('button', { name: /^Contre / })).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(refused).toHaveCount(0)
  await expect(row(page, from)).toBeFocused()
  await row(page, from).click()
  await page.getByRole('dialog', { name: `Défi de ${from.username}` }).getByRole('button', { name: 'Accepter le défi' }).click()
  await expect(page).toHaveURL(`/battle/${id}`)
  await expect(page.getByRole('region', { name: 'Choisis tes 3 cartes' })).toBeVisible()
  expect(sql(`select status from public.battles where id = :'id'`, { id })).toBe('deck_selection')
})

test('défi reçu, issue incertaine (accepté par le serveur, réponse 500) : l\'alerte UNSURE dans le dialogue, la page reste ; la relecture relâchée → l\'arène au choix des cartes', async ({ page, login }) => {
  const me = await viewer(login)
  const from = player()
  befriend(me, from)
  const id = challenge(from, me)
  await open(page)
  const release = await lostReply(page, '**/api/battles/*', 'PATCH')
  await row(page, from).click()
  const dialog = page.getByRole('dialog', { name: `Défi de ${from.username}` })
  await dialog.getByRole('button', { name: 'Accepter le défi' }).click()
  await expect(dialog.getByRole('alert')).toHaveText(UNSURE)
  await expect(page).toHaveURL('/battle')
  expect(sql(`select status from public.battles where id = :'id'`, { id })).toBe('deck_selection')
  release()
  await expect(page).toHaveURL(`/battle/${id}`)
  await expect(page.getByRole('region', { name: 'Choisis tes 3 cartes' })).toBeVisible()
})

test('défi reçu, issue incertaine (refusé par le serveur, réponse 500) : l\'alerte UNSURE ; la relecture relâchée → le dialogue fermé, le focus sur l\'état vide, la bataille sous « Terminées » en « Annulée » ; puis un défi envoyé au même ami, le POST retenu : le dialogue du défi reçu ne revient pas, le focus reste sur « Envoyer le défi »', async ({ page, login }) => {
  const me = await viewer(login)
  const from = player()
  befriend(me, from)
  challenge(from, me)
  await open(page)
  const release = await lostReply(page, '**/api/battles/*', 'PATCH')
  await press(row(page, from))
  const dialog = page.getByRole('dialog', { name: `Défi de ${from.username}` })
  await press(dialog.getByRole('button', { name: 'Refuser' }))
  await expect(dialog.getByRole('alert')).toHaveText(UNSURE)
  release()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('tabpanel').getByText('Aucune bataille en cours.', { exact: true })).toBeFocused()
  await tab(page, 'Terminées').click()
  await expect(battles(page).getByText('Annulée', { exact: true })).toBeVisible()
  // Le défi reçu tranché ne revient pas pendant l'écriture suivante de la page (busy partagé avec « Envoyer le défi »).
  let go!: () => void
  const gate = new Promise<void>((r) => { go = r })
  await routeOnce(page, '**/api/battles', async (r) => {
    await gate
    await r.fallback()
  }, (r) => r.request().method() === 'POST')
  const sent = page.waitForRequest(posts)
  await challengeVia(page, from)
  await sent
  await settle(page)
  await expect(dialog).toHaveCount(0)
  await expect(envoyer(page)).toBeFocused()
  go()
  await expect(page).toHaveURL(BATTLE_URL)
})

test('duel mis en scène, je défends : l\'article « Contre <ami> », « À toi de répondre », les PV de chacun (meter), ses cartes dont celle qui attaque, le coût d\'une erreur, « Répondre » vers l\'arène ; la bataille n\'est pas aussi en ligne', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const { id, cb } = active(friend, me)
  attack(friend, id)
  const [title, atk] = sql(`select game_state #>> '{pendingAttack,attackCardName}', (select f ->> 'atk' from jsonb_array_elements(game_state -> 'players'
-> (game_state #>> '{pendingAttack,attackerUserId}') -> 'cards') f where f ->> 'id' = game_state #>> '{pendingAttack,attackCardId}')
from public.battles where id = :'id'`, { id }).split('|')
  await open(page)
  const duel = page.getByRole('article', { name: `Contre ${friend.username}` })
  await expect(duel).toContainText('À toi de répondre')
  const max = cb.reduce((s, c) => s + c.def, 0)
  await expect(duel.getByRole('meter', { name: `PV de ${me.username}` })).toHaveAttribute('aria-valuetext', `${formatInt(max)} PV sur ${formatInt(max)}`)
  await expect(duel.getByRole('meter', { name: `PV de ${friend.username}` })).toBeVisible()
  const theirs = duel.getByRole('list', { name: `Cartes de ${friend.username}` }).getByRole('listitem')
  await expect(theirs).toHaveCount(3)
  await expect(theirs.filter({ hasText: ', en attaque' })).toHaveCount(1)
  const n = Number(atk)
  await expect(duel).toContainText(`${friend.username} t'attaque avec ${title} : 3 questions sur son article. Chaque erreur te coûte ${n % 3 ? 'environ ' : ''}${formatInt(Math.round(n / 3))} PV.`)
  await expect(duel.getByRole('link', { name: 'Répondre' })).toHaveAttribute('href', `/battle/${id}`)
  await expect(page.getByRole('tabpanel').getByRole('link', { name: /^Contre / })).toHaveCount(0)
})

test('duel mis en scène, j\'attaque : « À toi d\'attaquer », « Attaquer » ; une seconde bataille où je joue reste en ligne', async ({ page, login }) => {
  const me = await viewer(login)
  const [a, b] = [player(), player()]
  befriend(me, a)
  befriend(me, b)
  const first = active(me, a).id
  const second = active(me, b).id
  await open(page)
  const duels = page.getByRole('tabpanel').getByRole('article')
  await expect(duels).toHaveCount(1)
  await expect(duels).toContainText('À toi d\'attaquer')
  await expect(duels).toContainText('Choisis une carte pas encore utilisée')
  // La plus ancienne par updated_at (la première posée), alors que la liste la range en second (plus récente d'abord).
  await expect(duels.getByRole('link', { name: 'Attaquer' })).toHaveAttribute('href', `/battle/${first}`)
  await expect(battles(page).filter({ hasText: /^Contre / })).toHaveCount(1)
  await expect(battles(page).filter({ hasText: /^Contre / })).toHaveAttribute('href', `/battle/${second}`)
  await expect(battles(page).filter({ hasText: /^Contre / })).toContainText('À toi d\'attaquer')
})

test('onglets : la bataille close (B abandonne, A gagne) sous « Terminées » en « Victoire » ; flèches et Entrée ; la bataille focalisée retirée par sql → au poll de 15 s, celle de même rang, puis l\'état vide, focalisé', async ({ page, login }) => {
  const me = await viewer(login)
  const [b, c, d] = [player(), player(), player()]
  for (const f of [b, c, d]) befriend(me, f)
  won(me, b)
  const older = challenge(me, c)
  const newer = challenge(me, d)
  await page.clock.install()
  await open(page)
  const tablist = page.locator('[role=tablist][aria-label="Vues des batailles"]')
  await expect(tablist.getByRole('tab')).toHaveText(['En cours', 'Terminées'])
  await expect(tab(page, 'En cours')).toHaveAttribute('aria-selected', 'true')
  await expect(tab(page, 'En cours')).toContainClass('border-b-2 border-[var(--color-accent)]')
  // Plus récente d'abord.
  await expect(battles(page)).toHaveCount(2)
  await expect(battles(page).first()).toContainText(`Contre ${d.username}`)
  // Contrat R§6.8 (règle 1) : chaque bataille garde son a.card-frame vers l'arène, l'état vide son card-frame.
  await expect(page.getByRole('tabpanel').locator('a.card-frame[href^="/battle/"]')).toHaveCount(2)
  await tab(page, 'En cours').focus()
  await page.keyboard.press('ArrowRight')
  await expect(tab(page, 'Terminées')).toBeFocused()
  await expect(tab(page, 'Terminées')).toHaveAttribute('aria-selected', 'true')
  await expect(battles(page)).toHaveCount(1)
  await expect(battles(page)).toContainText(`Contre ${b.username}`)
  await expect(battles(page).getByText('Victoire', { exact: true })).toContainClass('text-green-400')
  await expect(battles(page).locator('time')).toHaveAttribute('datetime', /^\d{4}-\d\d-\d\dT/)
  await page.keyboard.press('ArrowLeft')
  await expect(tab(page, 'En cours')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(tab(page, 'En cours')).toHaveAttribute('aria-selected', 'true')
  await expect(battles(page)).toHaveCount(2)

  await battles(page).first().focus()
  act(me, newer, 'withdraw_invite')
  await page.clock.runFor(15_000)
  await expect(battles(page)).toHaveCount(1)
  await expect(battles(page)).toContainText(`Contre ${c.username}`)
  await expect(battles(page)).toBeFocused()
  act(me, older, 'withdraw_invite')
  await page.clock.runFor(15_000)
  await expect(page.getByRole('tabpanel').getByText('Aucune bataille en cours.', { exact: true })).toBeFocused()
  await expect(page.getByRole('tabpanel').getByText('Aucune bataille en cours.', { exact: true })).toContainClass('card-frame')
  await tab(page, 'Terminées').click()
  await expect(battles(page)).toHaveCount(3)
  await expect(battles(page).getByText('Annulée', { exact: true })).toHaveCount(2)
  await expect(battles(page).getByText('Annulée', { exact: true }).first()).toContainClass('text-[var(--color-foreground)]/60')
})

test('Terminées (2430) : une partie gagnée par abandon dit mes PV restants (« Victoire ») ; un défi refusé « défi refusé par <ami> » (« Annulée ») ; un défi échu « Expiré » et « pas de réponse sous 24 h » ; l\'avatar d\'un ami (alt vide) sur ses lignes et dans son défi reçu', async ({ page, login }) => {
  const me = await viewer(login)
  const [a, b, c] = [player(), player(), player()]
  for (const f of [a, b, c]) befriend(me, f)
  avatar(a)
  won(me, a)
  const refused = challenge(me, b)
  act(b, refused, 'decline')
  const expired = challenge(me, c)
  sql(`update public.battles set created_at = created_at - interval '25 hours' where id = :'id'`, { id: expired })
  challenge(a, me)
  // Mes PV restants : la somme des DEF de mon deck (B abandonne avant toute attaque), mes seules copies.
  const hp = Number(sql(`select sum(snapshot_def) from public.user_cards where user_id = :'u'`, { u: me.uid }))
  await open(page)
  // `has` est relatif à la ligne : le bouton seul, sans repartir du tabpanel.
  const incoming = page.getByRole('tabpanel').getByRole('listitem').filter({ has: page.getByRole('button', { name: `Contre ${a.username}` }) })
  await expect(incoming.locator('img')).toHaveAttribute('src', AVATAR)
  await expect(incoming.locator('img')).toHaveAttribute('alt', '')
  await row(page, a).click()
  const dialog = page.getByRole('dialog', { name: `Défi de ${a.username}` })
  await expect(dialog.locator('img')).toHaveAttribute('src', AVATAR)
  await page.keyboard.press('Escape')
  await tab(page, 'Terminées').click()
  await expect(battles(page)).toHaveCount(3)
  const closed = (u: User) => battles(page).filter({ hasText: `Contre ${u.username}` })
  await expect(closed(a)).toContainText(`${formatInt(hp)} PV restants`)
  await expect(closed(a).getByText('Victoire', { exact: true })).toBeVisible()
  await expect(closed(a).locator('..').locator('img')).toHaveAttribute('src', AVATAR)
  await expect(closed(b)).toContainText(`défi refusé par ${b.username}`)
  await expect(closed(b).getByText('Annulée', { exact: true })).toBeVisible()
  await expect(closed(c)).toContainText('pas de réponse sous 24 h')
  await expect(closed(c).getByText('Expiré', { exact: true })).toContainClass('text-[var(--color-foreground)]/60')
})

test('« Comment ça marche ? » : la modale au titre, « 3 défis par jour, 10 avec Pro », +500 points de guilde ; Échap → le focus sur le bouton ; quota_free à 5 dans la config → le texte suit ; Récompenses lues des règles', async ({ page, login }) => {
  await viewer(login)
  await open(page)
  const rewards = page.getByRole('region', { name: 'Récompenses' })
  await expect(rewards.getByRole('definition')).toHaveText(['+50 wikibidous', '+500 points de guilde', '+10 wikibidous'])
  const button = page.getByRole('button', { name: 'Comment ça marche ?' })
  await button.click()
  const dialog = page.getByRole('dialog', { name: 'Comment ça marche ?' })
  await expect(dialog.getByRole('heading', { name: 'Comment ça marche ?' })).toBeVisible()
  await expect(dialog).toContainText('Défie un ami : il a 24 h pour accepter.')
  await expect(dialog).toContainText('3 défis par jour, 10 avec Pro, selon ton fuseau horaire.')
  await expect(dialog).toContainText('Gagnant : +50 wikibidous ; perdant : +10 wikibidous.')
  await expect(dialog).toContainText('Gagnant : +500 points pour sa guilde, s\'il en a une.')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(button).toBeFocused()

  // M5a-16 : les règles viennent de wm.config. Valeur d'avant relue et refusée si elle est déjà la surcharge (run interrompu).
  const before = sql(`select value::text from wm.config where key = 'battle'`)
  expect(JSON.parse(before).quota_free, 'battle.quota_free est déjà surchargé à 5').not.toBe(5)
  sql(`update wm.config set value = jsonb_set(value, '{quota_free}', '5') where key = 'battle'`)
  try {
    await open(page)
    await expect(page.getByText('0 / 5 défis aujourd\'hui', { exact: true })).toBeVisible()
    await button.click()
    await expect(dialog).toContainText('5 défis par jour, 10 avec Pro, selon ton fuseau horaire.')
  } finally {
    sql(`update wm.config set value = :'before'::jsonb where key = 'battle' and value -> 'quota_free' = '5'::jsonb`, { before })
  }
})

for (const [label, reply] of FAILS) {
  test(`lecture des batailles en échec (${label}) : l'alerte et « Réessayer », les amis lus, data-ready ; « Réessayer » → les onglets, le focus sur l'onglet sélectionné`, async ({ page, login }) => {
    const me = await viewer(login)
    const friend = player()
    befriend(me, friend)
    await routeOnce(page, '**/api/battles', (r) => r.fulfill(reply))
    await open(page)
    await expect(page.locator('main').getByRole('alert')).toHaveText('Tes batailles n\'ont pas pu être chargées.')
    await expect(page.getByRole('tablist')).toHaveCount(0)
    // « Défier un ami » reste offert : le serveur tient le quota.
    await openModal(page)
    await expect(radio(page, friend)).toBeVisible()
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Réessayer' }).click()
    await expect(tab(page, 'En cours')).toHaveAttribute('aria-selected', 'true')
    await expect(tab(page, 'En cours')).toBeFocused()
    await expect(page.getByText('0 / 3 défis aujourd\'hui', { exact: true })).toBeVisible()
  })

  test(`lecture des amis en échec (${label}) : l'alerte et « Réessayer » dans la modale, les batailles lues, data-ready ; « Réessayer » → les radios, le titre du dialogue focalisé`, async ({ page, login }) => {
    const me = await viewer(login)
    const friend = player()
    befriend(me, friend)
    await routeOnce(page, '**/api/friends', (r) => r.fulfill(reply))
    await open(page)
    await expect(tab(page, 'En cours')).toBeVisible()
    await openModal(page)
    await expect(modal(page).getByRole('alert')).toHaveText('Tes amis n\'ont pas pu être chargés.')
    await expect(radio(page, friend)).toHaveCount(0)
    await modal(page).getByRole('button', { name: 'Réessayer' }).click()
    await expect(radio(page, friend)).toBeVisible()
    await expect(modal(page).getByRole('heading', { level: 2, name: 'Défier un ami' })).toBeFocused()
  })
}

test('360 px, un ami au pseudo de 24 caractères qui me défie, un autre à défier : aucun défilement horizontal, ni la modale ni le défi reçu ; boutons, liens et radios de 44 px au moins', async ({ page, login }) => {
  const me = await viewer(login)
  const long = player({ username: `w${randomUUID().replaceAll('-', '').slice(0, 23)}` })
  expect(long.username).toHaveLength(24)
  const other = player()
  befriend(me, long)
  befriend(me, other)
  challenge(long, me)
  await page.setViewportSize({ width: 360, height: 800 })
  await open(page)
  await expect(row(page, long)).toContainText('Défi reçu : à toi de répondre')
  await noSideScroll(page)
  const root = page.locator('main [data-ready]')
  const big = async (targets: Locator, n: number) => {
    await expect(targets).toHaveCount(n)
    await expectTargets(...await targets.all())
  }
  // « Comment ça marche ? », les deux onglets, le défi reçu, « Défier un ami », « Voir l'abonnement ».
  await big(root.getByRole('button').or(root.getByRole('link')).or(root.getByRole('tab')), 6)
  await openModal(page)
  await noSideScroll(page)
  // « Fermer le défi », le radio de l'autre ami, « Voir la bataille » du premier, « Annuler », « Envoyer le défi ».
  const m = modal(page)
  await big(m.getByRole('button').or(m.getByRole('link')).or(m.getByRole('radio')), 5)
  await page.keyboard.press('Escape')
  await row(page, long).click()
  const dialog = page.getByRole('dialog', { name: `Défi de ${long.username}` })
  await noSideScroll(page)
  // « Fermer le défi », « Refuser », « Accepter le défi ».
  await big(dialog.getByRole('button'), 3)
})

test('360 px, duel mis en scène contre un pseudo de 24 caractères, PV à cinq chiffres (cartes L) : nom, PV et cartes chacun à sa place, sans chevauchement ; aucun défilement horizontal', async ({ page, login }) => {
  const me = await viewer(login)
  const long = player({ username: `w${randomUUID().replaceAll('-', '').slice(0, 23)}` })
  befriend(me, long)
  // Je défie : j'attaque au tour 1, la bataille est mise en scène.
  const id = accepted(me, long)
  submitDeck(me, id, copies(me, 3, 'L'))
  submitDeck(long, id, copies(long, 3, 'L'))
  await page.setViewportSize({ width: 360, height: 800 })
  await open(page)
  const duel = page.getByRole('article', { name: `Contre ${long.username}` })
  await expect(duel.getByRole('meter', { name: `PV de ${long.username}` })).toHaveAttribute('aria-valuetext', /^\d\d\s\d{3} PV sur \d\d\s\d{3}$/)
  await noSideScroll(page)
  // Encre de chaque bloc (Range : un texte qui déborde de sa boîte compte) contre la boîte des cartes ; place du nom contre celle du côté.
  const sides = await duel.locator('.vs-side').evaluateAll((els) => els.map((side) => {
    const ink = (sel: string) => {
      const r = document.createRange()
      r.selectNodeContents(side.querySelector(sel)!)
      return r.getBoundingClientRect()
    }
    const deck = side.querySelector('.vs-deck')!.getBoundingClientRect()
    const hits = (a: DOMRect) => a.left < deck.right && deck.left < a.right && a.top < deck.bottom && deck.top < a.bottom
    return { name: hits(ink('.vs-name')), pv: hits(ink('.pv-n')), room: side.querySelector('.vs-name')!.clientWidth / side.clientWidth }
  }))
  expect(sides).toHaveLength(2)
  for (const s of sides) expect(s).toEqual({ name: false, pv: false, room: expect.any(Number) })
  for (const s of sides) expect(s.room, 'le nom n\'a plus la place de se lire').toBeGreaterThan(0.5)
})

// ─── Arène, /battle/[id] (Task 13) ───

const ARENA_UNSURE = `${UNSURE} La bataille se met à jour.`
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
type Copy = { id: string; card: string; title: string; atk: number; def: number }
// n copies du catalogue d'essai (sans image), de cartes distinctes : la copie, sa carte, son titre et ses stats figés.
const copies = (u: User, n = 3, rarity = 'C'): Copy[] => giveCopies(u, rarity, n).map((id) => JSON.parse(sql(`select json_build_object('id', id, 'card', card_id,
'title', snapshot_title, 'atk', snapshot_atk, 'def', snapshot_def) from public.user_cards where id = :'id'`, { id })) as Copy)
const accepted = (a: User, b: User) => {
  const id = challenge(a, b)
  act(b, id, 'accept')
  return id
}
const submitDeck = (u: User, id: string, cards: Copy[]) => sql(`select from wm.battle_action(:'u', :'id', 'submit_deck',
jsonb_build_object('card_ids', string_to_array(:'c', ',')))`, { u: u.uid, id, c: cards.map((c) => c.id).join(',') })
// a défie b, b accepte, a pose 3 copies C et b 3 copies PC (des cartes différentes, sans KO possible en un tour : DEF de PC ≥ 2 500 et
// ATK de C ≤ 2 500) : la bataille est active, a attaque au tour 1.
function active(a: User, b: User) {
  const id = accepted(a, b)
  const [ca, cb] = [copies(a), copies(b, 3, 'PC')]
  submitDeck(a, id, ca)
  submitDeck(b, id, cb)
  return { id, ca, cb }
}
// u attaque avec sa première carte non engagée ; renvoie les ids des questions tirées, dans l'ordre.
function attack(u: User, id: string): string[] {
  sql(`select from wm.battle_action(:'u', :'id', 'submit_attack', jsonb_build_object('attack_card_id', (select c
from public.battles b, jsonb_array_elements_text(b.game_state #> array['players', :'u', 'cardIds']) with ordinality t (c, o)
where b.id = :'id' and not b.game_state #> array['players', :'u', 'usedCardIds'] ? c order by o limit 1)))`, { u: u.uid, id })
  return sql(`select q ->> 'id' from public.battles b, jsonb_array_elements(b.game_state #> '{pendingAttack,questions}') with ordinality t (q, o)
where b.id = :'id' order by o`, { id }).split('\n')
}
// Option juste (ou une autre) de la question q en attente : son id ou son texte. Le secret est lu par sql (fixture de test, jamais l'app).
const option = (id: string, q: string, right: boolean, col: 'id' | 'text' = 'id') => sql(`select o ->> :'col' from wm.battle_secrets s,
public.battles b, jsonb_array_elements(b.game_state #> '{pendingAttack,questions}') x, jsonb_array_elements(x -> 'options') o
where s.battle_id = :'id' and s.question_id = :'q' and b.id = s.battle_id and x ->> 'id' = :'q'
and (o ->> 'id' = s.correct_option_id) = :'right'::boolean limit 1`, { id, q, right: String(right), col })
const answer = (u: User, id: string, q: string, right = true) => sql(`select from wm.battle_action(:'u', :'id', 'submit_single_answer',
jsonb_build_object('questionId', :'q', 'answerId', :'a'))`, { u: u.uid, id, q, a: option(id, q, right) })
// Un tour entier par sql : att attaque, def répond juste aux 3 questions (aucun dégât, aucun KO).
const turn = (att: User, def: User, id: string) => { for (const q of attack(att, id)) answer(def, id, q) }
const stateOf = (id: string, col: string) => sql(`select ${col} from public.battles where id = :'id'`, { id })

const ready = (page: Page) => page.locator('main [data-ready]').filter({ visible: true }).waitFor()
async function enter(page: Page, id: string) {
  await page.goto(`/battle/${id}`)
  await ready(page)
}
// Horloge arrêtée 2 s après le départ de la première lecture : le poll de 3 s, armé au montage juste avant elle, ne passe jamais.
async function openFrozen(page: Page, id: string) {
  await page.clock.install()
  const first = page.waitForRequest(arenaReads(id)).then(() => Date.now())
  await enter(page, id)
  const t0 = await first
  expect(Date.now(), 'arène lue et rendue en plus de 1,5 s').toBeLessThan(t0 + 1_500)
  await page.clock.pauseAt(t0 + 2_000)
}
const arenaReads = (id: string) => (r: Request) => r.method() === 'GET' && new URL(r.url()).pathname === `/api/battles/${id}`
const patches = (r: Request) => r.method() === 'PATCH' && new URL(r.url()).pathname.startsWith('/api/battles/')
const arenaHead = (page: Page, me: User, other: User) =>
  page.getByRole('heading', { level: 2, name: `${me.username} contre ${other.username}`, exact: true })
const line = (page: Page, text: string) => page.locator('main').getByText(text, { exact: true }).filter({ visible: true })
const question = (page: Page, k: number) => page.getByRole('heading', { level: 3, name: `Question ${k} / 3`, exact: true })
const radios = (page: Page) => page.locator('main').getByRole('radio')
const verdict = (page: Page) => page.locator('main').getByRole('status').filter({ hasText: /^(Bonne réponse\s!|Mauvaise réponse\.)/ })
const send = (page: Page) => page.getByRole('button', { name: 'Valider ma réponse' })
const next = (page: Page) => page.getByRole('button', { name: 'Continuer' })
// Face-à-face (Versus) : la jauge de PV et les cartes de chacun.
const meter = (page: Page, u: User) => page.locator('main').getByRole('meter', { name: `PV de ${u.username}`, exact: true })
const deckOf = (page: Page, u: User) => page.locator('main').getByRole('list', { name: `Cartes de ${u.username}`, exact: true })
// Sa mini-carte (role=img « <titre>, <rareté> ») : l'état lu de la carte suit, en sr-only.
const mini = (page: Page, u: User, c: Copy) => deckOf(page, u).getByRole('listitem').filter({ has: page.getByRole('img', { name: `${c.title},` }) })
// Choix des cartes : une case par carte, nommée par son titre ; mes cartes, une fois le deck validé.
const picker = (page: Page) => page.getByRole('region', { name: 'Choisis tes 3 cartes' })
const box = (page: Page, title: string) => picker(page).getByRole('checkbox', { name: title, exact: true })
const myDeck = (page: Page) => page.locator('main').getByRole('list', { name: 'Ton deck', exact: true }).getByRole('listitem')
const validate = (page: Page) => page.getByRole('button', { name: 'Valider mon deck' })
// Attaque : une radio par carte pas encore utilisée, nommée par son titre ; la grande carte (glow-, visible) de la carte choisie.
const choice = (page: Page, title: string) => page.locator('main').getByRole('radio', { name: title, exact: true })
const attackButton = (page: Page) => page.locator('main').getByRole('button', { name: /^Attaquer avec / })
const bigCard = (page: Page, title: string) => page.locator('main div[class*="glow-"]').filter({ visible: true, has: page.getByRole('heading', { name: title, exact: true }) })
const revanche = (page: Page) => page.locator('main').getByRole('button', { name: 'Revanche' })
const quit = (page: Page) => page.locator('main').getByRole('button', { name: 'Abandonner' })
const arenaAlert = (page: Page) => page.locator('main').getByRole('alert')
const expected = (right: boolean, text: string) => (right ? 'Bonne réponse !' : `Mauvaise réponse. La bonne réponse était : ${text}`)
// Phrase source de la bonne réponse sous le retour (2430) ; pastilles des étapes du quiz (M .q-etapes), « Qk, <état> » (état en sr-only).
const source = (page: Page) => page.locator('main').getByText(/^Source\s:/).filter({ visible: true })
const quizSteps = (page: Page) => page.locator('main').getByRole('list', { name: 'Questions de l\'attaque', exact: true }).filter({ visible: true }).getByRole('listitem')
const ATTACK = 'À toi d\'attaquer : choisis une carte.'

// Cases des cartes au clavier (Espace), dans l'ordre : chacune cochée, le focus sur elle.
async function pickDeck(page: Page, titles: string[]) {
  for (const t of titles) {
    await box(page, t).focus()
    await page.keyboard.press('Space')
    await expect(box(page, t)).toBeChecked()
    await expect(box(page, t)).toBeFocused()
  }
}
// Attaque au clavier : la radio de la carte (Espace), puis « Attaquer avec <titre> ».
async function attackWith(page: Page, title: string) {
  await choice(page, title).focus()
  await page.keyboard.press('Space')
  await expect(choice(page, title)).toBeChecked()
  await press(page.getByRole('button', { name: `Attaquer avec ${title}`, exact: true }))
}
// Seconde copie d'une carte déjà possédée (même carte, même face).
const twin = (c: Copy) => sql(`insert into public.user_cards (user_id, card_id, snapshot_title, snapshot_rarity, snapshot_category, snapshot_atk, snapshot_def)
select user_id, card_id, snapshot_title, snapshot_rarity, snapshot_category, snapshot_atk, snapshot_def from public.user_cards where id = :'id' returning id`, { id: c.id })
// Deux joueurs connectés à la fois : un contexte par joueur et son cookie ; contextes fermés, puis joueurs supprimés.
async function both(browser: Browser, baseURL: string | undefined, users: User[], run: (pages: Page[]) => Promise<void>) {
  const contexts: BrowserContext[] = []
  try {
    for (const u of users) {
      const ctx = await browser.newContext()
      contexts.push(ctx)
      await ctx.addCookies([{ ...cookieFor(u), url: baseURL! }])
    }
    await run(await Promise.all(contexts.map((c) => c.newPage())))
  } finally {
    // allSettled : une fermeture en échec ne masque pas l'erreur du test et n'empêche pas la suppression des joueurs.
    await Promise.allSettled(contexts.map((c) => c.close()))
    sql(`delete from auth.users where id = any(string_to_array(:'uids', ',')::uuid[])`, { uids: users.map((u) => u.uid).join(',') })
  }
}

test('arène : /battle/abc → « Bataille introuvable » et « Retour aux batailles », sans requête ; une bataille d\'autres joueurs → « Bataille introuvable »', async ({ page, login }) => {
  await viewer(login)
  const [a, b] = [player(), player()]
  befriend(a, b)
  const theirs = challenge(a, b)
  const asked: string[] = []
  page.on('request', (r) => { if (new URL(r.url()).pathname.startsWith('/api/battles/')) asked.push(r.url()) })
  await enter(page, 'abc')
  await expect(page.locator('main h1')).toHaveText('Bataille introuvable')
  await expect(page.locator('main').getByRole('link', { name: 'Retour aux batailles' })).toHaveAttribute('href', '/battle')
  await settle(page)
  expect(asked).toEqual([])
  await enter(page, theirs)
  await expect(page.locator('main h1')).toHaveText('Bataille introuvable')
  expect(asked).toHaveLength(1)
})

test('défi au clavier : h1 « Contre <ami> » (E14), « Retour aux batailles », « Comment ça marche ? » ; reçu, « Accepter » → « Choisis tes 3 cartes », le h2 focalisé ; reçu, « Refuser » → « Bataille annulée », le h2 focalisé ; envoyé, « Retirer le défi » → « Bataille annulée », le h2 focalisé', async ({ page, login }) => {
  const me = await viewer(login)
  const [a, b, c] = [player(), player(), player()]
  for (const f of [a, b, c]) befriend(me, f)
  const first = challenge(a, me)
  await enter(page, first)
  await expect(page).toHaveTitle(/^Bataille — /)
  await expect(page.locator('main h1')).toHaveText(`Contre ${a.username}`)
  await expect(page.locator('main').getByRole('link', { name: 'Retour aux batailles' })).toHaveAttribute('href', '/battle')
  // L'aide de la bataille (règles lues dans la config, comme au lobby), refermée par Échap sur son déclencheur.
  const help = page.locator('main').getByRole('button', { name: 'Comment ça marche ?' })
  await press(help)
  await expect(page.getByRole('dialog', { name: 'La bataille' })).toContainText('Défie un ami')
  await page.keyboard.press('Escape')
  await expect(help).toBeFocused()
  await expect(line(page, `${a.username} te défie.`)).toBeVisible()
  await expect(page.locator('main').getByText('Expire dans', { exact: true })).toBeVisible()
  await expect(page.locator('main time')).toHaveText(/^\d+h \d\dm \d\ds$/)
  await expect(page.getByRole('button', { name: 'Accepter' })).toContainClass('bg-[var(--color-accent)]')
  await expect(page.getByRole('button', { name: 'Refuser' })).toContainClass('text-red-300')
  await press(page.getByRole('button', { name: 'Accepter' }))
  await expect(page.getByRole('heading', { name: 'Choisis tes 3 cartes' })).toBeVisible()
  await expect(arenaHead(page, me, a)).toBeFocused()
  expect(stateOf(first, 'status')).toBe('deck_selection')

  const second = challenge(b, me)
  await enter(page, second)
  await press(page.getByRole('button', { name: 'Refuser' }))
  await expect(line(page, 'Bataille annulée')).toBeVisible()
  // Cause de l'annulation (end_reason, 2430).
  await expect(line(page, 'Tu as refusé le défi.')).toBeVisible()
  await expect(arenaHead(page, me, b)).toBeFocused()
  expect(stateOf(second, 'status')).toBe('cancelled')

  const third = challenge(me, c)
  await enter(page, third)
  await expect(line(page, `En attente de la réponse de ${c.username}.`)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Accepter' })).toHaveCount(0)
  await press(page.getByRole('button', { name: 'Retirer le défi' }))
  await expect(line(page, 'Bataille annulée')).toBeVisible()
  await expect(line(page, 'Tu as retiré le défi.')).toBeVisible()
  await expect(arenaHead(page, me, c)).toBeFocused()
  expect(stateOf(third, 'status')).toBe('cancelled')
})

test('choix des cartes au clavier : une case par carte (deux copies, une case), recherche (Entrée) et tri (ATK) ; « Valider mon deck » inactif et décrit par sa raison ; PV du deck en direct (Σ DEF) ; trois cochées → la quatrième éteinte et décrite ; décocher → PV relus ; « Valider mon deck » → « Deck validé… » focalisé ; second deck par sql, poll → la radio de la première carte cochée et focalisée', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const id = accepted(me, friend)
  const [x, y, z, w] = copies(me, 4)
  twin(x)
  await page.clock.install()
  await enter(page, id)
  await expect(picker(page).getByRole('heading', { name: 'Choisis tes 3 cartes' })).toBeVisible()
  await expect(picker(page).getByRole('checkbox')).toHaveCount(4)
  await expect(box(page, x.title)).toHaveCount(1)
  await expect(line(page, 'Il te faut 3 cartes différentes de ta collection.')).toBeVisible()
  await expect(page.locator('main').getByRole('link', { name: 'Ouvrir des paquets' })).toHaveAttribute('href', '/pulls')
  await expect(line(page, 'PV de ton deck : 0')).toBeVisible()
  await expect(validate(page)).toHaveAttribute('aria-disabled', 'true')
  await expect(validate(page)).toHaveAccessibleDescription('Il te faut 3 cartes différentes de ta collection.')
  // Recherche : Entrée sur le titre de w → sa seule case ; vidée → les quatre.
  const search = picker(page).getByRole('searchbox', { name: 'Filtrer mes cartes' })
  await search.fill(w.title)
  await search.press('Enter')
  await expect(picker(page).getByRole('checkbox')).toHaveCount(1)
  await expect(box(page, w.title)).toBeVisible()
  await search.fill('')
  await search.press('Enter')
  await expect(picker(page).getByRole('checkbox')).toHaveCount(4)
  // Tri : DEF par défaut, puis ATK (relu par le serveur) : la première case est une carte de la plus forte ATK.
  const sorted = page.waitForRequest((r) => new URL(r.url()).pathname === '/api/my-collection' && new URL(r.url()).searchParams.get('sort') === 'atk')
  await expect(picker(page).getByRole('combobox', { name: 'Trier par' })).toHaveValue('def')
  await picker(page).getByRole('combobox', { name: 'Trier par' }).selectOption('atk')
  await sorted
  const top = Math.max(x.atk, y.atk, z.atk, w.atk)
  const tops = [x, y, z, w].filter((c) => c.atk === top).map((c) => c.title)
  await expect.poll(async () => tops.includes((await picker(page).getByRole('checkbox').first().getAttribute('aria-label'))!)).toBe(true)
  await pickDeck(page, [x.title, y.title])
  await expect(line(page, `PV de ton deck : ${formatInt(x.def + y.def)}`)).toBeVisible()
  await expect(validate(page)).toHaveAttribute('aria-disabled', 'true')
  // Un clic sur le bouton inactif n'envoie rien.
  const sent = page.waitForRequest(patches, { timeout: 1_000 }).then(() => true, () => false)
  await validate(page).click({ force: true })
  expect(await sent, 'PATCH envoyé avec 2 cartes').toBe(false)
  await pickDeck(page, [w.title])
  await expect(line(page, `PV de ton deck : ${formatInt(x.def + y.def + w.def)}`)).toBeVisible()
  // Trois cochées : la quatrième s'éteint, décrite par sa raison, et ne se coche pas.
  await expect(box(page, z.title)).toHaveAttribute('aria-disabled', 'true')
  await expect(box(page, z.title)).toHaveAccessibleDescription('Tu as tes 3 cartes : décoche-en une pour en changer.')
  await box(page, z.title).focus()
  await page.keyboard.press('Space')
  await expect(box(page, z.title)).not.toBeChecked()
  await box(page, w.title).focus()
  await page.keyboard.press('Space')
  await expect(box(page, w.title)).not.toBeChecked()
  await expect(line(page, `PV de ton deck : ${formatInt(x.def + y.def)}`)).toBeVisible()
  await expect(box(page, z.title)).not.toHaveAttribute('aria-disabled', 'true')
  await pickDeck(page, [z.title])
  await expect(line(page, `PV de ton deck : ${formatInt(x.def + y.def + z.def)}`)).toBeVisible()
  await expect(validate(page)).not.toHaveAttribute('aria-disabled')
  await expect(validate(page)).not.toHaveAttribute('aria-describedby')
  await press(validate(page))
  await expect(line(page, `Deck validé. En attente du deck de ${friend.username}.`)).toBeFocused()
  expect(sql(`select card_ids from public.battle_decks where battle_id = :'id' and user_id = :'u'`, { id, u: me.uid })).toBe(`{${x.card},${y.card},${z.card}}`)
  await expect(myDeck(page)).toHaveCount(3)
  await expect(myDeck(page).first()).toContainText(x.title)
  submitDeck(friend, id, copies(friend))
  await page.clock.runFor(3_000)
  await expect(line(page, ATTACK)).toBeVisible()
  await expect(choice(page, x.title)).toBeChecked()
  await expect(choice(page, x.title)).toBeFocused()
})

test('deck relu : validé, puis page.reload() → « Deck validé. En attente du deck de <adversaire>. », mes trois cartes, sans aucune case', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const id = accepted(friend, me)
  const [x, y, z] = copies(me)
  await enter(page, id)
  await pickDeck(page, [x.title, y.title, z.title])
  await press(validate(page))
  const done = line(page, `Deck validé. En attente du deck de ${friend.username}.`)
  await expect(done).toBeFocused()
  await page.reload()
  await ready(page)
  await expect(done).toBeVisible()
  await expect(page.locator('main').getByRole('checkbox')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Choisis tes 3 cartes' })).toHaveCount(0)
  // Le deck adverse reste tu (M5a-11) : mes trois cartes, aucune jauge.
  await expect(myDeck(page)).toHaveCount(3)
  await expect(page.locator('main').getByRole('meter')).toHaveCount(0)
})

test('second deck au clavier, chez le challenger (deck adverse posé par sql) : « Valider mon deck » → la radio de la première carte focalisée ; le face-à-face (jauges nommées, texte « PV x / y », trois cartes chacun)', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const id = accepted(me, friend)
  submitDeck(friend, id, copies(friend))
  const [x, y, z] = copies(me)
  await enter(page, id)
  await pickDeck(page, [x.title, y.title, z.title])
  await press(validate(page))
  await expect(choice(page, x.title)).toBeFocused()
  await expect(line(page, ATTACK)).toBeVisible()
  await expect(deckOf(page, friend).getByRole('listitem')).toHaveCount(3)
  await expect(deckOf(page, me).getByRole('listitem')).toHaveCount(3)
  const hp = formatInt(x.def + y.def + z.def)
  await expect(meter(page, me)).toHaveAttribute('aria-valuetext', `${hp} PV sur ${hp}`)
  await expect(meter(page, friend)).toBeVisible()
  // Les deux decks tiennent les mêmes cartes : le même texte de chaque côté.
  await expect(page.locator('main').getByText(`PV ${hp} / ${hp}`, { exact: true })).toHaveCount(2)
  expect(stateOf(id, 'status')).toBe('active')
})

test('un tour chacun passé : ma carte qui a attaqué reste en ligne, « Déjà utilisée » et « A déjà attaqué au tour 1 », sans radio ; l\'échéance d\'inactivité dite', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const { id, ca } = active(me, friend)
  turn(me, friend, id)
  turn(friend, me, id)
  await enter(page, id)
  await expect(line(page, ATTACK)).toBeVisible()
  const main = page.locator('main')
  await expect(main.getByText('Déjà utilisée', { exact: true })).toHaveCount(1)
  await expect(main.getByText('A déjà attaqué au tour 1', { exact: true })).toBeVisible()
  await expect(radios(page)).toHaveCount(ca.length - 1)
  await expect(main.getByText(/^Sans action de ta part avant le \d\d\/\d\d\/\d{4} \d\d:\d\d:\d\d, tu perds la partie\.$/)).toBeVisible()
})

test('deck impossible (2 cartes distinctes, l\'une en deux copies) : deux cases, cochées → « Valider mon deck » inactif et décrit par « Il te faut 3 cartes… », « Ouvrir des paquets » ; « Abandonner » confirmé → « Bataille annulée », le h2 focalisé', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const id = accepted(friend, me)
  const [x, y] = copies(me, 2)
  twin(x)
  await enter(page, id)
  await expect(picker(page).getByRole('checkbox')).toHaveCount(2)
  await pickDeck(page, [x.title, y.title])
  await expect(validate(page)).toHaveAttribute('aria-disabled', 'true')
  await expect(validate(page)).toHaveAccessibleDescription('Il te faut 3 cartes différentes de ta collection.')
  await expect(page.locator('main').getByRole('link', { name: 'Ouvrir des paquets' })).toHaveAttribute('href', '/pulls')
  await expect(page.locator('main').getByText(/^Sans action de ta part avant le \d\d\/\d\d\/\d{4} \d\d:\d\d:\d\d, la bataille sera annulée\.$/)).toBeVisible()
  await press(quit(page))
  const dialog = page.getByRole('dialog', { name: 'Abandonner la bataille ?' })
  await expect(dialog).toContainText('La bataille sera annulée.')
  await press(dialog.getByRole('button', { name: 'Abandonner' }))
  await expect(line(page, 'Bataille annulée')).toBeVisible()
  await expect(arenaHead(page, me, friend)).toBeFocused()
  expect(stateOf(id, 'status')).toBe('cancelled')
})

test('attaque et quiz au clavier, deux joueurs : trois radios (une par carte), la première cochée ; la deuxième cochée, « Attaquer avec <titre> » → « <B> répond aux questions : 0 / 3 » focalisé, la carte jouée en base et « en attaque » au face-à-face, « La page se met à jour toute seule. » ; chez B, « Question 1 / 3 », flèches entre radios, « Valider ma réponse » → le retour d\'après le secret, focalisé ; « Continuer » → « Question 2 / 3 » focalisé ; chez A, le poll lit « 1 / 3 »', async ({ browser, baseURL }) => {
  const [a, b] = [makePlayer(), makePlayer()]
  await both(browser, baseURL, [a, b], async ([pa, pb]) => {
    befriend(a, b)
    const { id, ca } = active(a, b)
    await pa.clock.install()
    await enter(pa, id)
    await expect(line(pa, ATTACK)).toBeVisible()
    await expect(pa.locator('main').getByText(/^Sans action de ta part avant le .+, tu perds la partie\.$/)).toBeVisible()
    await expect(radios(pa)).toHaveCount(3)
    await expect(choice(pa, ca[0].title)).toBeChecked()
    await expect(attackButton(pa)).toHaveAccessibleName(`Attaquer avec ${ca[0].title}`)
    // « <ATK> ATK · chaque erreur de <B> : <coût> » (formatInt espace les milliers d'une espace fine : \s).
    await expect(choice(pa, ca[1].title)).toHaveAccessibleDescription(new RegExp(` ATK · chaque erreur de ${b.username}\\s:\\s`))
    await attackWith(pa, ca[1].title)
    await expect(line(pa, `${b.username} répond aux questions : 0 / 3`)).toBeFocused()
    expect(stateOf(id, `game_state #>> '{pendingAttack,attackCardName}'`)).toBe(ca[1].title)
    await expect(mini(pa, a, ca[1])).toContainText(', en attaque')
    await expect(radios(pa)).toHaveCount(0)
    await expect(line(pa, 'La page se met à jour toute seule.')).toBeVisible()
    const [q1] = sql(`select q ->> 'id' from public.battles b, jsonb_array_elements(b.game_state #> '{pendingAttack,questions}') q where b.id = :'id'`,
      { id }).split('\n')

    await enter(pb, id)
    await expect(question(pb, 1)).toBeVisible()
    await expect(radios(pb)).toHaveCount(4)
    await expect(send(pb)).toHaveAttribute('aria-disabled', 'true')
    await expect(pb.locator('main').getByRole('link', { name: ca[1].title })).toHaveAttribute('href', /^https:\/\//)
    await expect(pb.locator('main').getByRole('link', { name: 'CC BY-SA 4.0' })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by-sa/4.0/deed.fr')
    await radios(pb).first().focus()
    await pb.keyboard.press('Space')
    await expect(radios(pb).first()).toBeChecked()
    await pb.keyboard.press('ArrowDown')
    await expect(radios(pb).nth(1)).toBeChecked()
    await expect(radios(pb).nth(1)).toBeFocused()
    const right = (await radios(pb).nth(1).getAttribute('value')) === option(id, q1, true)
    const text = option(id, q1, true, 'text')
    await press(send(pb))
    await expect(verdict(pb)).toHaveText(expected(right, text))
    await expect(verdict(pb)).toBeFocused()
    // La phrase source attend la fin du tour (2430) : elle pourrait donner la réponse d'une question suivante.
    await expect(source(pb)).toHaveCount(0)
    await press(next(pb))
    await expect(question(pb, 2)).toBeFocused()
    // Étapes lues au lecteur d'écran : la justesse chez le défenseur, « répondue » seulement chez l'attaquant.
    await expect(quizSteps(pb)).toHaveText([`Q1, ${right ? 'juste' : 'fausse'}`, 'Q2, en cours', 'Q3, à venir'])
    await pa.clock.runFor(3_000)
    await expect(line(pa, `${b.username} répond aux questions : 1 / 3`)).toBeVisible()
    await expect(quizSteps(pa)).toHaveText(['Q1, répondue', 'Q2, en cours', 'Q3, à venir'])
  })
})

test('face-à-face et choix de l\'attaque (2430) : l\'avatar de chacun (alt vide), aussi à côté de « Tu attaques avec » ; les vues de chaque carte libre (« N vues »), lues dans sa description', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  avatar(me)
  avatar(friend)
  const { id, ca } = active(me, friend)
  await enter(page, id)
  for (const side of ['.vs-side.them', '.vs-side:not(.them)']) {
    await expect(page.locator(`main .hud ${side} > img`)).toHaveAttribute('src', AVATAR)
    await expect(page.locator(`main .hud ${side} > img`)).toHaveAttribute('alt', '')
  }
  await expect(page.locator('main').getByText('Tu attaques avec', { exact: true }).filter({ visible: true }).locator('img')).toHaveAttribute('src', AVATAR)
  for (const c of ca) {
    const views = formatInt(Number(sql(`select pageviews from public.cards where id = :'id'`, { id: c.card })))
    await expect(page.locator('main').getByText(`${views} vues`, { exact: true }).first()).toBeVisible()
    await expect(choice(page, c.title)).toHaveAccessibleDescription(new RegExp(`\\s${views.replace(/\s/g, '\\s')}\\svues$`))
  }
})

test('poll sans effacement, en quiz : attaque adverse posée par sql → au poll, « Question 1 / 3 » focalisé ; le retour et « Continuer » restent après 6 s de poll, le h3 inchangé', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const { id } = active(friend, me)
  await page.clock.install()
  await enter(page, id)
  await expect(line(page, `${friend.username} choisit sa carte d'attaque.`)).toBeVisible()
  const [q1] = attack(friend, id)
  await page.clock.runFor(3_000)
  await expect(question(page, 1)).toBeFocused()
  await radios(page).first().check()
  const right = (await radios(page).first().getAttribute('value')) === option(id, q1, true)
  const text = option(id, q1, true, 'text')
  await send(page).click()
  await expect(verdict(page)).toHaveText(expected(right, text))
  const polled = page.waitForResponse((r) => arenaReads(id)(r.request()))
  await page.clock.runFor(6_000)
  await polled
  await settle(page)
  await expect(verdict(page)).toHaveText(expected(right, text))
  await expect(next(page)).toBeVisible()
  await expect(question(page, 1)).toBeVisible()
  await expect(question(page, 2)).toHaveCount(0)
})

test('poll sans effacement, choix des cartes : 2 cartes cochées, 6 s de poll → elles restent, les PV du deck aussi, « Valider mon deck » inactif', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const id = accepted(friend, me)
  const [x, y] = copies(me)
  await page.clock.install()
  await enter(page, id)
  await pickDeck(page, [x.title, y.title])
  const polled = page.waitForResponse((r) => arenaReads(id)(r.request()))
  await page.clock.runFor(6_000)
  await polled
  await settle(page)
  await expect(box(page, x.title)).toBeChecked()
  await expect(box(page, y.title)).toBeChecked()
  await expect(picker(page).getByRole('checkbox', { checked: true })).toHaveCount(2)
  await expect(line(page, `PV de ton deck : ${formatInt(x.def + y.def)}`)).toBeVisible()
  await expect(validate(page)).toHaveAttribute('aria-disabled', 'true')
})

test('dernière question d\'un tour (deux tours sans erreur, puis q1 fausse et q2 juste par sql) : une réponse fausse → le retour avec le texte juste et « Continuer », focalisé, le bilan du tour (1 bonne réponse sur 3, les dégâts) ; phase attack en base ; 6 s de poll → le même retour, sans « Attaquer avec » ; « Continuer » → « À toi d\'attaquer : choisis une carte. » focalisé ; le journal dit chaque tour', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const { id, ca, cb } = active(friend, me)
  turn(friend, me, id)
  turn(me, friend, id)
  const [q1, q2, q3] = attack(friend, id)
  answer(me, id, q1, false)
  answer(me, id, q2)
  await page.clock.install()
  await enter(page, id)
  await expect(question(page, 3)).toBeVisible()
  // Mes réponses déjà données (my_answers, 2430), relues à l'ouverture : Q1 fausse, Q2 juste, Q3 en cours ; dites au lecteur d'écran.
  await expect(quizSteps(page)).toHaveText(['Q1, fausse', 'Q2, juste', 'Q3, en cours'])
  await expect(quizSteps(page).nth(0).locator('svg.lucide-x')).toHaveCount(1)
  await expect(quizSteps(page).nth(1).locator('svg.lucide-check')).toHaveCount(1)
  await expect(quizSteps(page).nth(2).locator('svg')).toHaveCount(0)
  const [wrong, text] = [option(id, q3, false), option(id, q3, true, 'text')]
  await page.locator(`main input[type=radio][value="${wrong}"]`).check()
  await press(send(page))
  await expect(verdict(page)).toHaveText(expected(false, text))
  await expect(verdict(page)).toBeFocused()
  await expect(next(page)).toBeVisible()
  // La phrase source de la question, rendue avec la réponse qui clôt le tour (evidence, 2430) ; les trois pastilles.
  const evidence = sql(`select evidence from wm.battle_secrets where battle_id = :'id' and question_id = :'q'`, { id, q: q3 })
  expect(evidence).not.toBe('')
  await expect(source(page)).toHaveText(`Source : « ${sourceText(evidence)} »`)
  await expect(quizSteps(page)).toHaveText(['Q1, fausse', 'Q2, juste', 'Q3, fausse'])
  await expect(quizSteps(page).nth(2).locator('svg.lucide-x')).toHaveCount(1)
  expect(stateOf(id, `game_state ->> 'phase'`)).toBe('attack')
  const polled = page.waitForResponse((r) => arenaReads(id)(r.request()))
  await page.clock.runFor(6_000)
  await polled
  await settle(page)
  await expect(verdict(page)).toHaveText(expected(false, text))
  await expect(attackButton(page)).toHaveCount(0)
  const damage = Number(stateOf(id, `game_state #>> '{turnHistory,2,damageDealt}'`))
  expect(damage).toBeGreaterThan(0)
  // Bilan du tour, lu du tour clos (dégâts du serveur) : la formule et les PV perdus, en rouge.
  await expect(line(page, 'Bilan de l\'attaque : 1 bonne réponse sur 3')).toBeVisible()
  await expect(line(page, `−${formatInt(damage)} PV`)).toBeVisible()
  await press(next(page))
  await expect(line(page, ATTACK)).toBeFocused()
  await expect(page.getByRole('log', { name: 'Déroulé de la bataille' }).getByRole('listitem')).toHaveText([
    `Tour 1 : ${friend.username} attaque avec ${ca[0].title}. Aucune erreur : aucun dégât.`,
    `Tour 2 : ${me.username} attaque avec ${cb[0].title}. Aucune erreur : aucun dégât.`,
    `Tour 3 : ${friend.username} attaque avec ${ca[1].title}. 2 mauvaises réponses sur 3 : ${formatInt(damage)} dégâts.`,
  ])
})

test('réponse qui clôt la partie (cinq tours et deux réponses du 6ᵉ par sql) : chez le challenger, « Valider ma réponse » → le retour et « Continuer », sans l\'écran de fin ; « Continuer » → « Victoire ! » ou « Défaite » selon winner_id, focalisé', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const { id } = active(me, friend)
  for (let n = 1; n <= 5; n++) {
    if (n % 2) turn(me, friend, id)
    else turn(friend, me, id)
  }
  const [q1, q2] = attack(friend, id)
  answer(me, id, q1)
  answer(me, id, q2)
  await enter(page, id)
  await expect(question(page, 3)).toBeVisible()
  await expect(page.getByRole('log', { name: 'Déroulé de la bataille' }).getByRole('listitem')).toHaveCount(5)
  await radios(page).first().check()
  await press(send(page))
  await expect(verdict(page)).toBeFocused()
  await expect(next(page)).toBeVisible()
  expect(stateOf(id, 'status')).toBe('completed')
  await expect(page.getByRole('heading', { name: /^(Victoire !|Défaite)$/ })).toHaveCount(0)
  await press(next(page))
  const won = stateOf(id, 'winner_id') === me.uid
  await expect(page.getByRole('heading', { level: 2, name: won ? 'Victoire !' : 'Défaite', exact: true })).toBeFocused()
  await expect(line(page, won ? '+50 wikibidous' : '+10 wikibidous')).toBeVisible()
})

test('issue incertaine sur une réponse (PATCH coupé) : le texte d\'incertitude ; « Valider ma réponse » de nouveau → la même Idempotency-Key, et le retour', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const { id } = active(friend, me)
  attack(friend, id)
  await enter(page, id)
  await radios(page).first().check()
  await routeOnce(page, '**/api/battles/*', (r) => r.abort(), (r) => r.request().method() === 'PATCH')
  const first = page.waitForRequest(patches)
  await send(page).click()
  const key = await (await first).headerValue('idempotency-key')
  await expect(arenaAlert(page)).toHaveText(ARENA_UNSURE)
  await expect(question(page, 1)).toBeVisible()
  const second = page.waitForRequest(patches)
  await send(page).click()
  expect(await (await second).headerValue('idempotency-key')).toBe(key)
  await expect(verdict(page)).toBeVisible()
  await expect(arenaAlert(page)).toHaveCount(0)
  expect(stateOf(id, `jsonb_array_length(game_state #> '{pendingAttack,answered}')`)).toBe('1')
})

test('fin par les fonctions (PV à 0, lock_users et battle_finish en une transaction) : chez le gagnant, au poll, « Victoire ! » focalisé, « +50 wikibidous », « Revanche » et « Ton deck » ; chez le perdant, « Défaite », « +10 wikibidous » et « Le deck de <gagnant> »', async ({ browser, baseURL }) => {
  const [a, b] = [makePlayer(), makePlayer()]
  await both(browser, baseURL, [a, b], async ([pa, pb]) => {
    befriend(a, b)
    const { id } = active(a, b)
    await pa.clock.install()
    await enter(pa, id)
    await expect(line(pa, 'À toi d\'attaquer : choisis une carte.')).toBeVisible()
    sql(`begin;
update public.battles set game_state = jsonb_set(game_state, array['players', :'b', 'currentHp'], '0') where id = :'id';
select wm.lock_users(array[:'a', :'b']::uuid[]);
select wm.battle_finish(:'id', :'a');
commit;`, { a: a.uid, b: b.uid, id })
    await pa.clock.runFor(3_000)
    await expect(pa.getByRole('heading', { level: 2, name: 'Victoire !', exact: true })).toBeFocused()
    await expect(line(pa, '+50 wikibidous')).toBeVisible()
    // « Revanche » remplace le lien « Nouveau défi » (E13).
    await expect(revanche(pa)).toBeVisible()
    await expect(pa.locator('main').getByRole('link', { name: 'Nouveau défi' })).toHaveCount(0)
    await expect(quit(pa)).toHaveCount(0)
    // Face-à-face fini : « Fin », les cartes sans leur état.
    await expect(pa.locator('main .vs-turn')).toHaveText('Fin')
    await expect(deckOf(pa, a).getByText('peut encore attaquer')).toHaveCount(0)
    // Le deck gagnant : le mien chez le gagnant, le sien chez le perdant.
    await expect(pa.locator('main').getByRole('list', { name: 'Ton deck', exact: true }).getByRole('listitem')).toHaveCount(3)
    await enter(pb, id)
    await expect(pb.getByRole('heading', { level: 2, name: 'Défaite', exact: true })).toBeVisible()
    await expect(pb.locator('main').getByRole('list', { name: `Le deck de ${a.username}`, exact: true }).getByRole('listitem')).toHaveCount(3)
    await expect(line(pb, '+10 wikibidous')).toBeVisible()
    await expect(meter(pb, b)).toHaveAttribute('aria-valuenow', '0')
    await expect(pb.locator('main').getByText(/^PV 0 \//)).toHaveCount(1)
  })
})

test('fin de partie : +500 chez le gagnant membre d\'une guilde ; rien chez le gagnant sans guilde, ni chez le perdant membre', async ({ browser, baseURL }) => {
  const [a, b, c, d] = [makePlayer(), makePlayer(), makePlayer(), makePlayer()]
  befriend(a, b)
  befriend(c, d)
  // a (guilde) bat b ; c (sans guilde) bat d (guilde).
  const [ga, gd] = [makeGuild(a), makeGuild(d)]
  const [wa, wc] = [won(a, b), won(c, d)]
  const GUILD = 'points pour ta guilde'
  await both(browser, baseURL, [a, b, c, d], async ([pa, pb, pc, pd]) => {
    try {
      await enter(pa, wa)
      await expect(pa.getByRole('heading', { level: 2, name: 'Victoire !', exact: true })).toBeVisible()
      await expect(line(pa, '+500 points pour ta guilde')).toBeVisible()
      await enter(pb, wa)
      await expect(pb.getByRole('heading', { level: 2, name: 'Défaite', exact: true })).toBeVisible()
      await enter(pc, wc)
      await expect(pc.getByRole('heading', { level: 2, name: 'Victoire !', exact: true })).toBeVisible()
      await enter(pd, wc)
      await expect(pd.getByRole('heading', { level: 2, name: 'Défaite', exact: true })).toBeVisible()
      for (const p of [pb, pc, pd]) await expect(p.getByText(GUILD)).toHaveCount(0)
    } finally {
      // Avant les auth.users (Global Constraints, E2E).
      sql(`delete from public.guilds where id = any(string_to_array(:'g', ',')::uuid[])`, { g: `${ga},${gd}` })
    }
  })
})

test('« Abandonner » en partie : la modale « Abandonner la bataille ? » ; Échap → le focus sur « Abandonner » ; confirmé → « Défaite » focalisé, l\'autre joueur gagnant', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const { id } = active(me, friend)
  await enter(page, id)
  // Bouton d'en-tête, au dessin de « Comment ça marche ? » (headerAction).
  await expect(quit(page)).toHaveAttribute('class', (await page.locator('main').getByRole('button', { name: 'Comment ça marche ?' }).getAttribute('class'))!)
  await press(quit(page))
  const dialog = page.getByRole('dialog', { name: 'Abandonner la bataille ?' })
  await expect(dialog).toContainText('Tu perdras la partie.')
  await expect(dialog.getByRole('button', { name: 'Abandonner' })).toContainClass('bg-red-700')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(quit(page)).toBeFocused()
  expect(stateOf(id, 'status')).toBe('active')
  await press(quit(page))
  await press(dialog.getByRole('button', { name: 'Abandonner' }))
  await expect(page.getByRole('heading', { level: 2, name: 'Défaite', exact: true })).toBeFocused()
  expect(stateOf(id, `status || ' ' || winner_id`)).toBe(`completed ${friend.uid}`)
  // Cause lue (end_reason, 2430).
  await expect(line(page, 'Tu as abandonné la partie.')).toBeVisible()
})

test('copie du deck défaussée pendant la partie : la carte reste dans l\'arène (grande carte d\'attaque, face-à-face), aux mêmes ATK et DEF, et se choisit toujours', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const { id, ca } = active(me, friend)
  await enter(page, id)
  const stats = `ATK${formatInt(ca[0].atk)}DEF${formatInt(ca[0].def)}`
  await expect(bigCard(page, ca[0].title)).toContainText(stats)
  sql(`select wm.discard(:'uid', :'copy')`, { uid: me.uid, copy: ca[0].id })
  expect(sql(`select count(*) from public.user_cards where id = :'copy'`, { copy: ca[0].id })).toBe('0')
  await page.reload()
  await ready(page)
  await expect(bigCard(page, ca[0].title)).toContainText(stats)
  await expect(mini(page, me, ca[0])).toHaveCount(1)
  await expect(choice(page, ca[0].title)).toBeChecked()
})

test('relecture à chaque affichage : arène ouverte depuis le lobby ; « Retour aux batailles » → un GET /api/battles ; arène cachée, aucun GET /api/battles/<id> en 9 s ; défi accepté par sql ; goBack() → un GET /api/battles/<id> sans avancer l\'horloge, la page gardée, « Choisis tes 3 cartes »', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const id = challenge(me, friend)
  await page.clock.install()
  await open(page)
  const row = battles(page).first()
  await hydrated(row)
  await row.click()
  await expect(page).toHaveURL(`/battle/${id}`)
  await expect(line(page, `En attente de la réponse de ${friend.username}.`)).toBeVisible()
  // Marqueur du document : un rechargement complet l'efface, et la page gardée par Activity avec lui.
  await page.evaluate(() => void Object.assign(window, { __spa: true }))
  const back = page.locator('main').getByRole('link', { name: 'Retour aux batailles' }).filter({ visible: true })
  await hydrated(back)
  const lobby = page.waitForRequest(reads)
  await back.click()
  await expect(page).toHaveURL('/battle')
  await lobby
  // Plus aucun minuteur hors de runFor : une lecture de l'arène ne peut venir que de son affichage.
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1_000))
  const hidden: string[] = []
  page.on('request', (r) => { if (arenaReads(id)(r)) hidden.push(r.url()) })
  await page.clock.runFor(9_000)
  await wait(500)
  expect(hidden, 'arène cachée relue').toEqual([])
  act(friend, id, 'accept')
  const reread = page.waitForRequest(arenaReads(id))
  await page.goBack()
  await expect(page).toHaveURL(`/battle/${id}`)
  await reread
  expect(await page.evaluate(() => '__spa' in window), 'rechargement complet : la page n\'est plus celle gardée par Activity').toBe(true)
  await expect(page.getByRole('heading', { name: 'Choisis tes 3 cartes' }).filter({ visible: true })).toBeVisible()
})

for (const [label, reply] of FAILS) {
  test(`arène, première lecture en échec (${label}) : LoadError et data-ready ; « Réessayer », avant tout passage du poll → l'arène, le h2 focalisé`, async ({ page, login }) => {
    const me = await viewer(login)
    const friend = player()
    befriend(me, friend)
    const id = challenge(me, friend)
    await routeOnce(page, '**/api/battles/*', (r) => r.fulfill(reply), (r) => r.request().method() === 'GET')
    await openFrozen(page, id)
    await expect(arenaAlert(page)).toHaveText('Impossible de charger cette page.')
    await page.getByRole('button', { name: 'Réessayer' }).click()
    await expect(line(page, `En attente de la réponse de ${friend.username}.`)).toBeVisible()
    await expect(arenaHead(page, me, friend)).toBeFocused()
  })

  test(`arène, poll en échec (${label}) : l'état affiché reste, sans alerte`, async ({ page, login }) => {
    const me = await viewer(login)
    const friend = player()
    befriend(me, friend)
    const id = challenge(me, friend)
    await page.clock.install()
    await enter(page, id)
    let hit!: () => void
    const failed = new Promise<void>((r) => { hit = r })
    await routeOnce(page, '**/api/battles/*', async (r) => {
      await r.fulfill(reply)
      hit()
    }, (r) => r.request().method() === 'GET')
    await page.clock.runFor(3_000)
    await failed
    await settle(page)
    await expect(line(page, `En attente de la réponse de ${friend.username}.`)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Retirer le défi' })).toBeVisible()
    await expect(arenaAlert(page)).toHaveCount(0)
  })
}

test('360 px, en quiz, énoncé de 200 caractères : aucun défilement horizontal ; radios et boutons de 44 px au moins ; en couleurs forcées, la tuile cochée garde un contour', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const { id } = active(friend, me)
  attack(friend, id)
  const prompt = `Énoncé ${'x'.repeat(193)}`
  expect(prompt).toHaveLength(200)
  sql(`update public.battles set game_state = jsonb_set(game_state, '{pendingAttack,questions,0,prompt}', to_jsonb(:'p'::text)) where id = :'id'`,
    { p: prompt, id })
  await page.setViewportSize({ width: 360, height: 800 })
  await enter(page, id)
  await expect(page.getByRole('group', { name: prompt })).toBeVisible()
  await noSideScroll(page)
  const root = page.locator('main [data-ready]')
  const labels = root.locator('label:has(input[type=radio])')
  await expect(labels).toHaveCount(4)
  const buttons = root.getByRole('button')
  // « Comment ça marche ? », « Abandonner » (l'icône seule, E14), « Valider ma réponse ».
  await expect(buttons).toHaveCount(3)
  await expectTargets(...await labels.all(), ...await buttons.all())
  // Couleurs forcées (fond et teintes effacés) : la tuile cochée se distingue par son contour.
  await page.emulateMedia({ forcedColors: 'active' })
  await labels.first().click()
  await expect(radios(page).first()).toBeChecked()
  await expect(labels.first()).toHaveCSS('outline-style', 'solid')
  await expect(labels.first()).toHaveCSS('outline-width', '2px')
  await expect(labels.nth(1)).toHaveCSS('outline-style', 'none')
})

test('« Revanche » (E13), au clavier : un nouveau défi au même ami, sans passer par le lobby → /battle/<id neuf>, le toast « Défi envoyé à <ami>. », une bataille de plus en base ; la note dit qu\'elle compte dans le quota du jour, le plafond lu avec la bataille', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const id = won(me, friend)
  // Plafond du jour lu avec la bataille (challenge_limit, la règle de wm.battle_quota), réécrit à 7 : ni 3 ni 10 de la boutique.
  await rewriteJson<{ challenge_limit: number }>(page, `**/api/battles/${id}`, (b) => { b.challenge_limit = 7 })
  await enter(page, id)
  await expect(page.getByRole('heading', { level: 2, name: 'Victoire !', exact: true })).toBeVisible()
  await expect(page.locator('main').getByText(/^La revanche est un nouveau défi\s: il compte dans tes 7 défis du jour\.$/)).toBeVisible()
  const sent = page.waitForRequest(posts)
  await press(revanche(page))
  expect((await sent).postDataJSON()).toEqual({ opponent_id: friend.uid })
  await expect(page).toHaveURL(BATTLE_URL)
  await expect(page).not.toHaveURL(new RegExp(`/battle/${id}$`))
  await expect(toasts(page)).toContainText(`Défi envoyé à ${friend.username}.`)
  expect(count(me, friend)).toBe('2')
  await expect(h1(page)).toHaveText(`Contre ${friend.username}`)
})

test('« Revanche » refusée en 409 (l\'ami m\'a déjà défié) : → /battle/<sa bataille>, le toast « Une bataille est déjà en cours avec <ami>. », aucune bataille de plus', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const id = won(friend, me)
  const pending = challenge(friend, me)
  await enter(page, id)
  await expect(page.getByRole('heading', { level: 2, name: 'Défaite', exact: true })).toBeVisible()
  await press(revanche(page))
  await expect(page).toHaveURL(new RegExp(`/battle/${pending}$`))
  await expect(toasts(page)).toContainText(`Une bataille est déjà en cours avec ${friend.username}.`)
  expect(count(me, friend)).toBe('0')
  expect(count(friend, me)).toBe('2')
})

test('« Revanche » refusée en 429 : l\'alerte « Limite quotidienne de défis atteinte » dans l\'arène, la page reste, aucune bataille de plus', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const id = won(me, friend)
  await enter(page, id)
  await routeOnce(page, '**/api/battles', (r) => r.fulfill({ status: 429, json: { status: 429, error: LIMIT, message: LIMIT } }),
    (r) => r.request().method() === 'POST')
  await press(revanche(page))
  await expect(arenaAlert(page)).toHaveText(LIMIT)
  await expect(page).toHaveURL(new RegExp(`/battle/${id}$`))
  await expect(page.getByText('Défi envoyé', { exact: false })).toHaveCount(0)
  expect(count(me, friend)).toBe('1')
})

test('« Revanche » à l\'issue incertaine (POST coupé) : l\'alerte UNSURE dans l\'arène, la page reste ; « Revanche » de nouveau → la même Idempotency-Key, et l\'arène neuve', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const id = won(me, friend)
  await enter(page, id)
  await routeOnce(page, '**/api/battles', (r) => r.abort(), (r) => r.request().method() === 'POST')
  const first = page.waitForRequest(posts)
  await press(revanche(page))
  const key = await (await first).headerValue('idempotency-key')
  expect(key).toBeTruthy()
  await expect(arenaAlert(page)).toHaveText(UNSURE)
  await expect(page).toHaveURL(new RegExp(`/battle/${id}$`))
  const second = page.waitForRequest(posts)
  await press(revanche(page))
  expect(await (await second).headerValue('idempotency-key')).toBe(key)
  await expect(page).not.toHaveURL(new RegExp(`/battle/${id}$`))
  await expect(page).toHaveURL(BATTLE_URL)
  expect(count(me, friend)).toBe('2')
})

test('règles lues avec la bataille (rules du détail, 2430) : aucun GET /api/battles depuis l\'arène ; un détail sans règles (réponse d\'avant 2430) → l\'arène se joue sans aide ni coût d\'une erreur', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const { id, ca } = active(me, friend)
  const lists: string[] = []
  page.on('request', (r) => { if (reads(r)) lists.push(r.url()) })
  await enter(page, id)
  await expect(choice(page, ca[0].title)).toHaveAccessibleDescription(new RegExp(` ATK · chaque erreur de ${friend.username}\\s:\\s`))
  await expect(page.getByRole('button', { name: 'Comment ça marche ?' })).toBeVisible()
  expect(lists).toEqual([])
  await page.route(`**/api/battles/${id}`, async (r) => {
    if (r.request().method() !== 'GET') return r.fallback()
    const res = await r.fetch()
    const body = await res.json()
    delete body.rules
    await r.fulfill({ response: res, json: body })
  })
  await enter(page, id)
  await settle(page)
  await expect(choice(page, ca[0].title)).toHaveAccessibleDescription(/^\d[\d\s]* ATK [\d\s]+ vues$/)
  await expect(page.getByRole('button', { name: 'Comment ça marche ?' })).toHaveCount(0)
  await expect(attackButton(page)).toBeVisible()
})

test('arène en échec à la première lecture : « Réessayer » la relit → le coût d\'une erreur et « Comment ça marche ? », lus avec elle', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const { id, ca } = active(me, friend)
  await routeOnce(page, '**/api/battles/*', (r) => r.fulfill({ status: 500 }), (r) => r.request().method() === 'GET')
  await openFrozen(page, id)
  await expect(arenaAlert(page)).toHaveText('Impossible de charger cette page.')
  await page.getByRole('button', { name: 'Réessayer' }).click()
  await expect(choice(page, ca[0].title)).toHaveAccessibleDescription(new RegExp(` ATK · chaque erreur de ${friend.username}\\s:\\s`))
  await expect(page.getByRole('button', { name: 'Comment ça marche ?' })).toBeVisible()
})

test('360 px, attaque avec une carte au titre d\'un seul mot de 44 lettres : « Attaquer avec … » passe à la ligne, aucun défilement horizontal', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const { id, ca } = active(me, friend)
  const word = 'Hexakosioihexekontahexaphobieanticonstitution'
  await page.route(`**/api/battles/${id}`, async (r) => {
    const res = await r.fetch()
    await r.fulfill({ response: res, body: (await res.text()).replaceAll(JSON.stringify(ca[0].title).slice(1, -1), word) })
  })
  await page.setViewportSize({ width: 360, height: 800 })
  await enter(page, id)
  await choice(page, word).check()
  await expect(page.getByRole('button', { name: `Attaquer avec ${word}`, exact: true })).toBeVisible()
  await noSideScroll(page)
})

test('360 px, en partie contre un pseudo de 24 caractères larges : les trois mini-cartes de chacun au face-à-face, entières à l\'écran et de même taille ; « Abandonner » en icône de 44 px ; aucun défilement horizontal, à l\'attaque (coût d\'une erreur sur la carte cochée et sur chaque ligne) ni à la fin (raison, part de PV)', async ({ page, login }) => {
  const me = await viewer(login)
  // Le pire cas permis (^[A-Za-z0-9_.-]{3,24}$) : un seul mot, de lettres larges.
  const friend = player({ username: `${'W'.repeat(12)}${randomUUID().replaceAll('-', '').slice(0, 12)}` })
  expect(friend.username).toHaveLength(24)
  befriend(me, friend)
  const { id, ca } = active(me, friend)
  await page.setViewportSize({ width: 360, height: 800 })
  await enter(page, id)
  // Règles lues : le coût d'une erreur, qui cite le pseudo, est affiché.
  await expect(choice(page, ca[0].title)).toHaveAccessibleDescription(new RegExp(` ATK · chaque erreur de ${friend.username}\\s:\\s`))
  await expect(page.locator('main').getByText(new RegExp(`^Chaque erreur de ${friend.username}\\s:`)).filter({ visible: true })).toBeVisible()
  await noSideScroll(page)
  for (const u of [me, friend]) {
    const cards = deckOf(page, u).getByRole('listitem')
    await expect(cards).toHaveCount(3)
    const boxes = await Promise.all((await cards.all()).map(async (i) => (await i.boundingBox())!))
    for (const b of boxes) {
      expect(b.x).toBeGreaterThanOrEqual(0)
      expect(b.x + b.width).toBeLessThanOrEqual(360)
      expect(b.width).toBeCloseTo(boxes[0].width, 0)
    }
  }
  await expect(quit(page)).toHaveAccessibleName('Abandonner')
  await expectTargets(quit(page))
  sql(`begin;
update public.battles set game_state = jsonb_set(game_state, array['players', :'b', 'currentHp'], '0') where id = :'id';
select wm.lock_users(array[:'a', :'b']::uuid[]);
select wm.battle_finish(:'id', :'a');
commit;`, { a: me.uid, b: friend.uid, id })
  await enter(page, id)
  await expect(page.getByRole('heading', { level: 2, name: 'Victoire !', exact: true })).toBeVisible()
  await expect(line(page, `KO : ${friend.username} n'a plus de PV.`)).toBeVisible()
  await noSideScroll(page)
})

test('360 px, choix des cartes : deux cartes par rangée, chaque case (la tuile entière) de 44 px au moins ; recherche et tri sur une rangée ; le pied (PV du deck, « Valider mon deck ») à l\'écran ; aucun défilement horizontal', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const id = accepted(friend, me)
  copies(me, 4)
  await page.setViewportSize({ width: 360, height: 800 })
  await enter(page, id)
  const tiles = picker(page).locator('label:has(input[type=checkbox])')
  await expect(tiles).toHaveCount(4)
  await noSideScroll(page)
  await expectTargets(...await tiles.all())
  const [a, b, c] = await Promise.all([0, 1, 2].map(async (n) => (await tiles.nth(n).boundingBox())!))
  expect(b.y).toBeCloseTo(a.y, 0)
  expect(c.y).toBeGreaterThan(a.y + a.height - 1)
  // Le champ de recherche garde la place que le tri lui laisse, sur la même rangée.
  const [q, s] = await Promise.all([picker(page).getByRole('searchbox', { name: 'Filtrer mes cartes' }), picker(page).getByRole('combobox', { name: 'Trier par' })]
    .map(async (l) => (await l.boundingBox())!))
  expect(q.width).toBeGreaterThan(150)
  expect(s.y).toBeCloseTo(q.y, 0)
  await expect(line(page, 'PV de ton deck : 0')).toBeInViewport()
  await expect(validate(page)).toBeInViewport()
})

// ─── Arène, fix round 1 ───

test('« Abandonner » confirmé pendant le retour d\'une réponse → « Défaite » focalisé, le retour effacé', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const { id } = active(friend, me)
  attack(friend, id)
  await enter(page, id)
  await radios(page).first().check()
  await press(send(page))
  await expect(verdict(page)).toBeFocused()
  await press(quit(page))
  const dialog = page.getByRole('dialog', { name: 'Abandonner la bataille ?' })
  await expect(dialog).toContainText('Tu perdras la partie.')
  await press(dialog.getByRole('button', { name: 'Abandonner' }))
  await expect(page.getByRole('heading', { level: 2, name: 'Défaite', exact: true })).toBeFocused()
  await expect(verdict(page)).toHaveCount(0)
  await expect(next(page)).toHaveCount(0)
  expect(stateOf(id, `status || ' ' || winner_id`)).toBe(`completed ${friend.uid}`)
})

test('partie finie par l\'adversaire pendant le retour d\'une réponse, focus sur « Abandonner » : au poll, le retour reste et prend le focus ; « Continuer » → « Victoire ! » focalisé', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const { id } = active(friend, me)
  attack(friend, id)
  await page.clock.install()
  await enter(page, id)
  await radios(page).first().check()
  await press(send(page))
  const said = await verdict(page).textContent()
  await quit(page).focus()
  act(friend, id, 'forfeit')
  await page.clock.runFor(3_000)
  await expect(quit(page)).toHaveCount(0)
  await expect(verdict(page)).toHaveText(said!)
  await expect(verdict(page)).toBeFocused()
  await expect(page.getByRole('heading', { name: /^(Victoire !|Défaite)$/ })).toHaveCount(0)
  await press(next(page))
  await expect(page.getByRole('heading', { level: 2, name: 'Victoire !', exact: true })).toBeFocused()
})

test('poll qui relit l\'arène après une première lecture en échec, focus sur « Réessayer » : l\'arène, le h2 focalisé', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const id = challenge(me, friend)
  await routeOnce(page, '**/api/battles/*', (r) => r.fulfill({ status: 500 }), (r) => r.request().method() === 'GET')
  await openFrozen(page, id)
  await page.getByRole('button', { name: 'Réessayer' }).focus()
  await page.clock.runFor(3_000)
  await expect(line(page, `En attente de la réponse de ${friend.username}.`)).toBeVisible()
  await expect(arenaHead(page, me, friend)).toBeFocused()
})

test('confirmation d\'abandon ouverte pendant « Deck validé », second deck posé par sql : au poll, la modale se ferme, le focus sur « Abandonner »', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const id = accepted(friend, me)
  submitDeck(me, id, copies(me))
  await page.clock.install()
  await enter(page, id)
  await press(quit(page))
  const dialog = page.getByRole('dialog', { name: 'Abandonner la bataille ?' })
  await expect(dialog).toContainText('La bataille sera annulée.')
  submitDeck(friend, id, copies(friend, 3, 'PC'))
  await page.clock.runFor(3_000)
  await expect(line(page, `${friend.username} choisit sa carte d'attaque.`)).toBeVisible()
  await expect(dialog).toHaveCount(0)
  await expect(quit(page)).toBeFocused()
  expect(stateOf(id, 'status')).toBe('active')
})

test('« Abandonner » confirmé sur « La bataille sera annulée. », second deck posé par sql avant tout poll : refusé, la partie n\'est pas perdue ; l\'arène relue, l\'alerte « La bataille a changé… », le focus sur « Abandonner »', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const id = accepted(friend, me)
  submitDeck(me, id, copies(me))
  await openFrozen(page, id)
  await press(quit(page))
  const dialog = page.getByRole('dialog', { name: 'Abandonner la bataille ?' })
  await expect(dialog).toContainText('La bataille sera annulée.')
  // Horloge arrêtée : aucun poll ne lit le second deck avant la confirmation.
  submitDeck(friend, id, copies(friend, 3, 'PC'))
  await press(dialog.getByRole('button', { name: 'Abandonner' }))
  await expect(line(page, `${friend.username} choisit sa carte d'attaque.`)).toBeVisible()
  await expect(arenaAlert(page)).toHaveText('La bataille a changé : relis-la avant d\'abandonner.')
  await expect(quit(page)).toBeFocused()
  expect(stateOf(id, 'status')).toBe('active')
  expect(sql(`select count(*) from wm.wb_ledger where ref = 'battle:' || :'id'`, { id })).toBe('0')
})

test('arène relue après « Bataille introuvable » (404 au poll) : « Retour aux batailles », goBack() → la relecture à l\'affichage rend l\'arène, le h2 focalisé', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const id = challenge(me, friend)
  await openFrozen(page, id)
  const gone = 'Bataille introuvable'
  await routeOnce(page, '**/api/battles/*', (r) => r.fulfill({ status: 404, json: { status: 404, error: gone, message: gone } }),
    (r) => r.request().method() === 'GET')
  await page.clock.runFor(3_000)
  await expect(h1(page)).toHaveText(gone)
  const back = page.locator('main').getByRole('link', { name: 'Retour aux batailles' }).filter({ visible: true })
  await hydrated(back)
  await back.click()
  await expect(page).toHaveURL('/battle')
  await ready(page)
  const reread = page.waitForResponse((r) => arenaReads(id)(r.request()) && r.status() === 200)
  await page.goBack()
  await expect(page).toHaveURL(`/battle/${id}`)
  await reread
  await expect(line(page, `En attente de la réponse de ${friend.username}.`)).toBeVisible()
  await expect(arenaHead(page, me, friend)).toBeFocused()
})

test('question déjà répondue ailleurs (juste, par sql) puis une autre option envoyée : le retour enregistré « Bonne réponse ! », sans radio cochée', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const { id } = active(friend, me)
  const [q1] = attack(friend, id)
  await openFrozen(page, id)
  await expect(question(page, 1)).toBeVisible()
  answer(me, id, q1)
  await page.locator(`main input[type=radio][value="${option(id, q1, false)}"]`).check()
  await send(page).click()
  await expect(verdict(page)).toHaveText('Bonne réponse !')
  await expect(page.locator('main').getByRole('radio', { checked: true })).toHaveCount(0)
})

test('refus d\'une attaque (déjà faite ailleurs, par sql) : l\'alerte sous l\'écran relu ; le tour suivant, au poll, sans l\'alerte', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const { id, ca } = active(me, friend)
  await openFrozen(page, id)
  const qs = attack(me, id)
  await attackWith(page, ca[1].title)
  await expect(arenaAlert(page)).toHaveText('Ce n\'est pas à toi d\'attaquer')
  await expect(line(page, `${friend.username} répond aux questions : 0 / 3`)).toBeVisible()
  for (const q of qs) answer(friend, id, q)
  await page.clock.runFor(3_000)
  await expect(line(page, `${friend.username} choisit sa carte d'attaque.`)).toBeVisible()
  await expect(arenaAlert(page)).toHaveCount(0)
})

test('arène devenue introuvable au poll (404), focus sur « Retirer le défi » : « Bataille introuvable », le focus sur « Retour aux batailles »', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const id = challenge(me, friend)
  await openFrozen(page, id)
  await page.getByRole('button', { name: 'Retirer le défi' }).focus()
  const gone = 'Bataille introuvable'
  await routeOnce(page, '**/api/battles/*', (r) => r.fulfill({ status: 404, json: { status: 404, error: gone, message: gone } }),
    (r) => r.request().method() === 'GET')
  await page.clock.runFor(3_000)
  await expect(page.locator('main h1')).toHaveText(gone)
  await expect(page.locator('main').getByRole('link', { name: 'Retour aux batailles' })).toBeFocused()
})

test('refus d\'une attaque, un passage du poll pendant la relecture du refus : l\'alerte reste sous l\'écran relu', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const { id, ca } = active(me, friend)
  await openFrozen(page, id)
  attack(me, id)
  // La relecture qui suit le refus est retenue le temps de faire passer l'horloge du poll ; seule la première lecture après le PATCH l'est.
  let armed = false
  let release!: () => void
  const held = new Promise<void>((r) => { release = r })
  let reached!: () => void
  const waiting = new Promise<void>((r) => { reached = r })
  await routeOnce(page, '**/api/battles/*', async (r) => {
    armed = true
    await r.fallback()
  }, (r) => r.request().method() === 'PATCH')
  await routeOnce(page, '**/api/battles/*', async (r) => {
    reached()
    await held
    await r.fallback()
  }, (r) => armed && r.request().method() === 'GET')
  try {
    await attackWith(page, ca[1].title)
    await waiting
    await page.clock.runFor(3_000)
    await wait(500)
  } finally {
    release()
  }
  await expect(line(page, `${friend.username} répond aux questions : 0 / 3`)).toBeVisible()
  await expect(arenaAlert(page)).toHaveText('Ce n\'est pas à toi d\'attaquer')
  // Un passage du poll, relâché, sur le même écran : l'alerte reste (horloge arrêtée, l'attente se fait côté test).
  const polled = page.waitForResponse((r) => arenaReads(id)(r.request()))
  await page.clock.runFor(3_000)
  await polled
  await wait(300)
  await expect(line(page, `${friend.username} répond aux questions : 0 / 3`)).toBeVisible()
  await expect(arenaAlert(page)).toHaveText('Ce n\'est pas à toi d\'attaquer')
})

test('première lecture en échec, focus sur « Réessayer », puis le poll lit un 404 : « Bataille introuvable », le focus sur « Retour aux batailles »', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const id = challenge(me, friend)
  await routeOnce(page, '**/api/battles/*', (r) => r.fulfill({ status: 500 }), (r) => r.request().method() === 'GET')
  await openFrozen(page, id)
  const gone = 'Bataille introuvable'
  await routeOnce(page, '**/api/battles/*', (r) => r.fulfill({ status: 404, json: { status: 404, error: gone, message: gone } }),
    (r) => r.request().method() === 'GET')
  await page.getByRole('button', { name: 'Réessayer' }).focus()
  await page.clock.runFor(3_000)
  await expect(page.locator('main h1')).toHaveText(gone)
  await expect(page.locator('main').getByRole('link', { name: 'Retour aux batailles' })).toBeFocused()
})

test('aide « Comment ça marche ? » au téléphone, pendant le choix des cartes : la feuille passe au-dessus du pied collé (.dock, sous les modales)', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const id = accepted(friend, me)
  copies(me, 6)
  await page.setViewportSize({ width: 390, height: 844 })
  await enter(page, id)
  await expect(validate(page)).toBeInViewport()
  await page.locator('main').getByRole('button', { name: 'Comment ça marche ?' }).click()
  const help = page.getByRole('dialog', { name: 'La bataille' })
  // Essai de clic : Playwright refuse un élément recouvert par un autre (ici, le pied collé, s'il passait devant la feuille).
  const parts = help.locator('p, li, button').filter({ visible: true })
  expect(await parts.count()).toBeGreaterThan(3)
  for (const part of await parts.all()) await part.click({ trial: true, timeout: 3000 })
  await help.getByRole('button', { name: 'Compris' }).click()
  await expect(help).toHaveCount(0)
})
