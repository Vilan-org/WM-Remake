import { randomUUID } from 'node:crypto'
import type { Page, Request } from '@playwright/test'
import { formatInt } from '../lib/format.ts'
import {
  befriend, expect, expectTargets, FAILS, giveCopies, hydrated, makePlayer, noSideScroll, proposeTrade, routeOnce, seenAgo, settle, sql,
  test, toasts,
} from './fixtures'

// Les workers partagent la base du banc : chaque test a ses joueurs, supprimés à la fin (amitiés, messages et notifications suivent).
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

// Message de `from` à `to`, posé par SQL ; renvoie son id.
const say = (from: User, to: User, content: string) =>
  sql(`insert into public.chat_messages (sender_id, recipient_id, content) values (:'f', :'t', :'c') returning id`, { f: from.uid, t: to.uid, c: content })
const sent = (from: User, content: string) =>
  sql(`select count(*) from public.chat_messages where sender_id = :'f' and content = :'c'`, { f: from.uid, c: content })
const unfriend = (id: string) => sql(`delete from public.friendships where id = :'id'`, { id })

// data-ready : la liste lue, avec le fil quand `with` est là (ou l'échec).
async function open(page: Page, peer?: User) {
  await page.goto(peer ? `/dms?with=${peer.uid}` : '/dms')
  await page.locator('main [data-ready]').waitFor()
}
const list = (page: Page) => page.getByRole('list', { name: 'Conversations' })
const entry = (page: Page, u: User) => list(page).getByRole('link').filter({ hasText: u.username })
const log = (page: Page, u: User) => page.getByRole('log', { name: `Messages avec ${u.username}` })
const bubble = (page: Page, u: User, text: string) => log(page, u).getByRole('listitem').filter({ hasText: text })
const field = (page: Page) => page.getByRole('textbox', { name: 'Ton message' })
const send = (page: Page) => page.getByRole('button', { name: 'Envoyer' })
const alert = (page: Page) => page.locator('main').getByRole('alert')
const back = (page: Page) => page.getByRole('link', { name: '← Conversations' })
const onBody = (page: Page) => page.evaluate(() => document.activeElement === document.body)
// Badge d'un lien de la barre latérale (frère du lien, nav-counts.spec.ts).
const badge = (page: Page, href: string) => page.locator(`nav.hidden a[href="${href}"] + span[aria-hidden="true"]`)
// Pastilles de contexte du fil (M .fil-ctx).
const context = (page: Page, u: User) => page.getByRole('list', { name: `En cours avec ${u.username}` })
const request = (from: User, to: User) =>
  sql(`insert into public.friendships (requester_id, addressee_id) values (:'a', :'b') returning id`, { a: from.uid, b: to.uid })
const friendship = (a: User, b: User) => sql(`select coalesce(string_agg(status::text, ','), '') from public.friendships
where (requester_id, addressee_id) in ((:'a'::uuid, :'b'::uuid), (:'b'::uuid, :'a'::uuid))`, { a: a.uid, b: b.uid })
const isThread = (r: Request, u: User, method = 'GET') => r.method() === method && new URL(r.url()).pathname === `/api/chat/${u.uid}`
// Lecture du fil observée (poll compris) : aucune attente aveugle de 5 s.
const threadRead = (page: Page, u: User) => page.waitForResponse((r) => isThread(r.request(), u))
// Idempotency-Key de chaque POST vers le fil.
function postKeys(page: Page, u: User): string[] {
  const keys: string[] = []
  page.on('request', (r) => { if (isThread(r, u, 'POST')) keys.push(r.headers()['idempotency-key'] ?? '') })
  return keys
}
// Réponse perdue : le serveur crée le message, le navigateur reçoit un 503 sans corps (issue incertaine).
const lose = (page: Page) => routeOnce(page, '**/api/chat/*', async (r) => {
  await r.fetch()
  await r.fulfill({ status: 503 })
}, (r) => r.request().method() === 'POST')
const UNSURE = 'Le message n\'a pas été confirmé : il a peut-être été envoyé. La conversation se met à jour.'
const NOT_FRIENDS = 'Vous devez être amis pour vous écrire'
const LOAD_FAILED = 'Impossible de charger cette page.'

// Réponse retenue jusqu'à release().
function hold() {
  let release = () => {}
  const held = new Promise<void>((r) => { release = r })
  return { release, held }
}

test('/dms sans conversation : h1 « Messages », « Aucune conversation. » et le lien « Amis » dans un seul panneau (M messages--vide), sans « Choisis une conversation. » ; sans ami, aucune liste « Écrire à un ami »', async ({ page, login }) => {
  await viewer(login)
  await open(page)
  await expect(page.locator('main h1')).toHaveText('Messages')
  await expect(page).toHaveTitle(/^Messages — /)
  await expect(page.locator('main').getByText('Aucune conversation.', { exact: true })).toBeVisible()
  await expect(page.locator('main').getByRole('link', { name: 'Amis', exact: true })).toHaveAttribute('href', '/friends')
  await expect(page.locator('main').getByText('Choisis une conversation.', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('list', { name: 'Écrire à un ami' })).toHaveCount(0)
  await expect(page.locator('main')).not.toContainText('Cette section arrive bientôt.')
  await expect(list(page)).toHaveCount(0)
})

test('aucune conversation, deux amis : « Écrire à un ami » les liste, « Écrire à X » mène à son fil', async ({ page, login }) => {
  const me = await viewer(login)
  const [a, b] = [player(), player()]
  befriend(me, a)
  befriend(b, me)
  await open(page)
  const write = page.getByRole('list', { name: 'Écrire à un ami' })
  await expect(write.getByRole('listitem')).toHaveCount(2)
  await expect(write.getByRole('link', { name: `Écrire à ${b.username}` })).toHaveAttribute('href', `/dms?with=${b.uid}`)
  const link = write.getByRole('link', { name: `Écrire à ${a.username}` })
  await expect(link).toHaveAttribute('href', `/dms?with=${a.uid}`)
  await hydrated(link)
  await link.click()
  await expect(page).toHaveURL(`/dms?with=${a.uid}`)
  await expect(log(page, a)).toHaveText('Aucun message pour l\'instant.')
  await expect(field(page)).toBeVisible()
})

test('fil au clavier : « Aucun message pour l\'instant. », « Salut » puis Entrée → la bulle, le champ vide et focalisé, une Idempotency-Key ; Maj+Entrée et IME ne l\'envoient pas', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const keys = postKeys(page, friend)
  await open(page, friend)
  await expect(log(page, friend)).toHaveText('Aucun message pour l\'instant.')
  await expect(page.locator('main').getByText('Entrée pour envoyer, Maj+Entrée pour aller à la ligne.', { exact: true })).toBeVisible()
  for (let i = 0; i < 40 && !(await field(page).evaluate((e) => e === document.activeElement)); i++) await page.keyboard.press('Tab')
  await expect(field(page)).toBeFocused()
  await page.keyboard.type('Salut')
  await expect(send(page)).not.toHaveAttribute('aria-disabled')
  await page.keyboard.press('Enter')
  await expect(bubble(page, friend, 'Salut')).toContainText('Toi : Salut')
  await expect(field(page)).toHaveValue('')
  await expect(field(page)).toBeFocused()
  expect(keys).toHaveLength(1)
  expect(keys[0]).toMatch(/\S/)
  expect(sent(me, 'Salut')).toBe('1')
  // Relue après l'envoi : la conversation entre dans la liste.
  await expect(entry(page, friend)).toContainText('Salut')
  await expect(entry(page, friend)).toHaveAttribute('aria-current', 'page')

  await page.keyboard.type('a')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.type('b')
  await expect(field(page)).toHaveValue('a\nb')
  // Entrée qui valide une composition IME (Chrome : isComposing ; Safari : keyCode 229 après compositionend) et touche maintenue
  // (repeat) : rien n'est envoyé.
  await field(page).dispatchEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true })
  await field(page).evaluate((el) => {
    const e = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    Object.defineProperty(e, 'keyCode', { value: 229 })
    el.dispatchEvent(e)
  })
  await field(page).dispatchEvent('keydown', { key: 'Enter', repeat: true, bubbles: true })
  await expect(field(page)).toHaveValue('a\nb')
  // Un envoi réel ensuite : un POST parti avant lui serait compté.
  await field(page).fill('fin')
  await page.keyboard.press('Enter')
  await expect(bubble(page, friend, 'fin')).toHaveCount(1)
  await expect(field(page)).toHaveValue('')
  expect(keys).toHaveLength(2)
  expect(sent(me, 'a\nb')).toBe('0')
})

test('poll de 5 s : un message de l\'ami arrive → sa bulle ; PATCH direct de chat_messages, le message lu en base', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  await page.clock.install()
  await open(page, friend)
  await expect(log(page, friend)).toHaveText('Aucun message pour l\'instant.')
  const id = say(friend, me, 'Coucou')
  const patched = page.waitForRequest((r) => r.method() === 'PATCH' && new URL(r.url()).pathname === '/rest/v1/chat_messages')
  const polled = threadRead(page, friend)
  await page.clock.runFor(5_000)
  await polled
  await expect(bubble(page, friend, 'Coucou')).toContainText(`${friend.username} : Coucou`)
  const q = new URL((await patched).url()).searchParams
  expect([q.get('sender_id'), q.get('recipient_id'), q.get('read')]).toEqual([`eq.${friend.uid}`, `eq.${me.uid}`, 'eq.false'])
  await expect.poll(() => sql(`select read from public.chat_messages where id = :'id'`, { id })).toBe('t')
})

test('onglet caché : la lecture ne marque rien lu ; au retour en visible, le poll relit tout de suite et marque', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const id = say(friend, me, 'Coucou')
  // Onglet caché simulé dès le chargement ; visibilitychange le rend visible.
  await page.addInitScript(() => Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => ('__visible' in window ? 'visible' : 'hidden'),
  }))
  const patches: string[] = []
  page.on('request', (r) => { if (r.method() === 'PATCH' && new URL(r.url()).pathname === '/rest/v1/chat_messages') patches.push(r.url()) })
  await open(page, friend)
  await expect(bubble(page, friend, 'Coucou')).toBeVisible()
  expect(sql(`select read from public.chat_messages where id = :'id'`, { id })).toBe('f')
  const patched = page.waitForRequest((r) => r.method() === 'PATCH' && new URL(r.url()).pathname === '/rest/v1/chat_messages')
  const polled = threadRead(page, friend)
  await page.evaluate(() => {
    Object.assign(window, { __visible: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await polled
  await patched
  await expect.poll(() => sql(`select read from public.chat_messages where id = :'id'`, { id })).toBe('t')
  // Un seul marquage : celui de la lecture faite au retour en visible.
  expect(patches).toHaveLength(1)
})

test('liste : deux conversations, l\'une à 2 non lus → la pastille « 2 » et « 2 messages non lus » ; « Toi : » devant son dernier message seulement (O9) ; ce fil ouvert puis quitté → plus de pastille', async ({ page, login }) => {
  const me = await viewer(login)
  const [a, b] = [player(), player()]
  befriend(me, a)
  befriend(me, b)
  say(me, b, 'Pour B')
  say(a, me, 'Premier')
  say(a, me, 'Second')
  await open(page)
  await expect(list(page).getByRole('listitem')).toHaveCount(2)
  // Aucun fil ouvert : au bureau, le volet de droite invite à choisir (M messages--liste).
  await expect(page.locator('main').getByText('Choisis une conversation.', { exact: true })).toBeVisible()
  await expect(entry(page, a)).toHaveAttribute('href', `/dms?with=${a.uid}`)
  await expect(entry(page, a)).toContainText('Second')
  await expect(entry(page, a).getByText('2', { exact: true })).toBeVisible()
  await expect(entry(page, a).getByText('2 messages non lus', { exact: true })).toHaveCount(1)
  await expect(entry(page, b)).toContainText('Toi : Pour B')
  await expect(entry(page, a)).not.toContainText('Toi')
  await expect(entry(page, b)).not.toContainText('non lu')
  await hydrated(entry(page, a))
  await entry(page, a).click()
  await expect(page).toHaveURL(`/dms?with=${a.uid}`)
  await expect(entry(page, a)).toHaveAttribute('aria-current', 'page')
  await expect(bubble(page, a, 'Second')).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL('/dms')
  await expect(entry(page, a)).not.toHaveAttribute('aria-current')
  await expect(entry(page, a)).not.toContainText('non lu')
  await expect(entry(page, a).getByText('2', { exact: true })).toHaveCount(0)
})

test('pair inconnu (404) ou adresse qui n\'est pas un UUID (abc, .) : « Joueur introuvable », focalisé, et « Retour aux messages »', async ({ page, login }) => {
  await viewer(login)
  // `.` : /api/chat/. se réduirait à /api/chat/, qui mène à la liste (lecture en échec sans fin) ; refusé avant toute requête.
  for (const peer of [randomUUID(), 'abc', '.']) {
    await page.goto(`/dms?with=${peer}`)
    await page.locator('main [data-ready]').waitFor()
    await expect(page.getByRole('heading', { level: 2, name: 'Joueur introuvable' })).toBeFocused()
    await expect(page.getByRole('link', { name: 'Retour aux messages' })).toHaveAttribute('href', '/dms')
    await expect(field(page)).toHaveCount(0)
  }
})

test('ancien ami : le fil reste lisible, la saisie remplacée par « Vous devez être amis pour vous écrire » et un lien vers son profil', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  const id = befriend(me, friend)
  say(friend, me, 'Avant')
  unfriend(id)
  await open(page, friend)
  await expect(bubble(page, friend, 'Avant')).toBeVisible()
  await expect(page.getByText(NOT_FRIENDS, { exact: true })).toBeVisible()
  await expect(field(page)).toHaveCount(0)
  await expect(send(page)).toHaveCount(0)
  await expect(page.getByRole('link', { name: `Profil de ${friend.username}` })).toHaveAttribute('href', `/profile/${encodeURIComponent(friend.username)}`)
})

test('amitié retirée pendant la saisie : le poll remplace le champ focalisé, le focus passe à « Vous devez être amis pour vous écrire »', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  const id = befriend(me, friend)
  await page.clock.install()
  await open(page, friend)
  await field(page).focus()
  unfriend(id)
  const polled = threadRead(page, friend)
  await page.clock.runFor(5_000)
  await polled
  await expect(page.getByText(NOT_FRIENDS, { exact: true })).toBeFocused()
  await expect(field(page)).toHaveCount(0)
})

test('refus 429 : l\'alerte « Le site demande de ralentir », le texte reste dans le champ', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  await open(page, friend)
  // Filtré sur POST : la lecture du fil, à la même adresse, prendrait sinon la réponse forcée.
  await routeOnce(page, '**/api/chat/*', (r) => r.fulfill({
    status: 429,
    headers: { 'Retry-After': '30' },
    json: { error: 'Le site demande de ralentir', message: 'Le site demande de ralentir', retry_after: 30 },
  }), (r) => r.request().method() === 'POST')
  await field(page).fill('Salut')
  await field(page).press('Enter')
  await expect(alert(page)).toHaveText('Le site demande de ralentir')
  await expect(field(page)).toHaveValue('Salut')
  await expect(field(page)).toBeFocused()
  expect(sent(me, 'Salut')).toBe('0')
})

test('issue incertaine (B15) : le poll montre la bulle et efface l\'alerte, Entrée rejoue la même clé ; texte modifié puis retapé → une clé neuve', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const keys = postKeys(page, friend)
  await page.clock.install()
  await open(page, friend)

  await lose(page)
  await field(page).fill('Salut')
  await field(page).press('Enter')
  await expect(alert(page)).toHaveText(UNSURE)
  await expect(field(page)).toHaveValue('Salut')
  expect(sent(me, 'Salut')).toBe('1')
  let polled = threadRead(page, friend)
  await page.clock.runFor(5_000)
  await polled
  await expect(bubble(page, friend, 'Salut')).toHaveCount(1)
  await expect(alert(page)).toHaveCount(0)
  // Le poll n'oublie pas la clé : Entrée sur le texte resté rejoue l'envoi au lieu d'en créer un second.
  await expect(field(page)).toHaveValue('Salut')
  await field(page).press('Enter')
  await expect(field(page)).toHaveValue('')
  expect(keys).toHaveLength(2)
  expect(keys[1]).toBe(keys[0])
  await expect(bubble(page, friend, 'Salut')).toHaveCount(1)
  expect(sent(me, 'Salut')).toBe('1')

  // Clé périmée : « Bonjour » perdu, le champ modifié (« Ça va ? », envoyé), puis « Bonjour » retapé → un second « Bonjour ».
  await lose(page)
  await field(page).fill('Bonjour')
  await field(page).press('Enter')
  await expect(alert(page)).toHaveText(UNSURE)
  polled = threadRead(page, friend)
  await page.clock.runFor(5_000)
  await polled
  await expect(bubble(page, friend, 'Bonjour')).toHaveCount(1)
  await field(page).fill('Ça va ?')
  await field(page).press('Enter')
  await expect(bubble(page, friend, 'Ça va ?')).toHaveCount(1)
  await expect(field(page)).toHaveValue('')
  await field(page).fill('Bonjour')
  await field(page).press('Enter')
  await expect(field(page)).toHaveValue('')
  await expect(bubble(page, friend, 'Bonjour')).toHaveCount(2)
  expect(keys).toHaveLength(5)
  expect(new Set(keys.slice(2)).size).toBe(3)
  expect(sent(me, 'Bonjour')).toBe('2')

  // Même intention, mais le champ touché entre-temps (onChange) : la clé gardée est oubliée, l'envoi est neuf.
  await lose(page)
  await field(page).fill('Encore')
  await field(page).press('Enter')
  await expect(alert(page)).toHaveText(UNSURE)
  await field(page).press('End')
  await page.keyboard.type('!')
  await page.keyboard.press('Backspace')
  await expect(field(page)).toHaveValue('Encore')
  await field(page).press('Enter')
  await expect(field(page)).toHaveValue('')
  expect(keys).toHaveLength(7)
  expect(keys[6]).not.toBe(keys[5])
  expect(sent(me, 'Encore')).toBe('2')
})

test('2xx lisible sans « message » : envoyé (champ vidé, sans alerte, la bulle au poll) ; 2xx illisible : incertain, Entrée rejoue la même clé', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const keys = postKeys(page, friend)
  await page.clock.install()
  await open(page, friend)
  const answer = (reply: { status: number; json?: object; body?: string }) => routeOnce(page, '**/api/chat/*', async (r) => {
    await r.fetch()
    await r.fulfill(reply)
  }, (r) => r.request().method() === 'POST')

  // apiOnce a oublié la clé d'un 2xx lisible : le renvoyer doublerait le message.
  await answer({ status: 201, json: {} })
  await field(page).fill('Salut')
  await field(page).press('Enter')
  await expect(field(page)).toHaveValue('')
  await expect(alert(page)).toHaveCount(0)
  const polled = threadRead(page, friend)
  await page.clock.runFor(5_000)
  await polled
  await expect(bubble(page, friend, 'Salut')).toHaveCount(1)
  expect(sent(me, 'Salut')).toBe('1')

  // Corps illisible : la clé est gardée, la relance rejoue.
  await answer({ status: 201, body: 'x' })
  await field(page).fill('Bonjour')
  await field(page).press('Enter')
  await expect(alert(page)).toHaveText(UNSURE)
  await expect(field(page)).toHaveValue('Bonjour')
  await field(page).press('Enter')
  await expect(field(page)).toHaveValue('')
  await expect(bubble(page, friend, 'Bonjour')).toHaveCount(1)
  expect(keys).toHaveLength(3)
  expect(keys[2]).toBe(keys[1])
  expect(sent(me, 'Bonjour')).toBe('1')
})

test('Activity : une lecture encore en vol quand le fil est caché ne marque rien lu ; réaffiché, il est relu puis marqué', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  // Lectures du fil et marquages, dans l'ordre.
  const events: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'PATCH' && new URL(r.url()).pathname === '/rest/v1/chat_messages') events.push('PATCH')
    else if (isThread(r, friend)) events.push('GET')
  })
  await page.clock.install()
  await open(page, friend)
  await expect(log(page, friend)).toHaveText('Aucun message pour l\'instant.')
  const id = say(friend, me, 'Coucou')
  // Le passage suivant du poll retenu jusqu'à ce que la page soit cachée.
  const { release, held } = hold()
  await routeOnce(page, '**/api/chat/*', async (r) => {
    await held
    await r.fallback()
  }, (r) => r.request().method() === 'GET')
  const polled = page.waitForRequest((r) => isThread(r, friend))
  await page.clock.runFor(5_000)
  await polled
  const nav = page.locator('nav a[href="/friends"]').first()
  await hydrated(nav)
  await page.evaluate(() => void Object.assign(window, { __spa: true }))
  await nav.click()
  await expect(page).toHaveURL('/friends')
  await expect(page.locator('main h1').filter({ visible: true })).toHaveText('Amis')
  const mark = events.length
  const answered = threadRead(page, friend)
  release()
  await answered
  await page.goBack()
  await expect(page).toHaveURL(`/dms?with=${friend.uid}`)
  expect(await page.evaluate(() => '__spa' in window), 'rechargement complet : la page n\'est plus celle gardée par Activity').toBe(true)
  await expect(bubble(page, friend, 'Coucou')).toBeVisible()
  await expect.poll(() => sql(`select read from public.chat_messages where id = :'id'`, { id })).toBe('t')
  // La lecture cachée n'a rien marqué : le marquage suit la relecture du réaffichage.
  expect(events.slice(mark, mark + 2)).toEqual(['GET', 'PATCH'])
})

test('Review Focus, contenu : 2 000 « 😀 » collés → 1 000 gardés (unités UTF-16), « 2 000 / 2 000 », envoi accepté ; des espaces seuls → « Envoyer » inactif', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const keys = postKeys(page, friend)
  await open(page, friend)
  await expect(page.getByText(`${formatInt(0)} / ${formatInt(2000)}`, { exact: true })).toBeVisible()
  await expect(send(page)).toHaveAttribute('aria-disabled', 'true')
  await field(page).focus()
  // Collé : le texte inséré d'un bloc passe par maxLength, comme un collage.
  await page.keyboard.insertText('😀'.repeat(2000))
  await expect(field(page)).toHaveValue('😀'.repeat(1000))
  await expect(page.getByText(`${formatInt(2000)} / ${formatInt(2000)}`, { exact: true })).toBeVisible()
  await field(page).press('Enter')
  await expect(field(page)).toHaveValue('')
  expect(sql(`select char_length(content) from public.chat_messages where sender_id = :'f'`, { f: me.uid })).toBe('1000')

  await field(page).fill('   ')
  await expect(send(page)).toHaveAttribute('aria-disabled', 'true')
  // aria-disabled : Playwright refuse le clic sans force ; la garde, elle, est éprouvée.
  await send(page).click({ force: true })
  await field(page).press('Enter')
  await expect(field(page)).toHaveValue('   ')
  expect(keys).toHaveLength(1)
})

test('téléphone (390 px) : la liste seule ; une conversation → le fil seul, « ← Conversations », focus sur son h2 ; retour → la liste, focus sur l\'entrée du pair', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  say(friend, me, 'Coucou')
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page)
  await expect(list(page)).toBeVisible()
  await expect(page.locator('main').getByText('Choisis une conversation.', { exact: true })).toBeHidden()
  await hydrated(entry(page, friend))
  await entry(page, friend).click()
  await expect(page).toHaveURL(`/dms?with=${friend.uid}`)
  await expect(log(page, friend)).toBeVisible()
  await expect(list(page)).toBeHidden()
  await expect(back(page)).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: friend.username })).toBeFocused()
  // Fil seul (M messages, téléphone) : l'en-tête de page sort de la vue, le h1 reste pour les lecteurs d'écran.
  await expect(page.locator('main h1')).toHaveText('Messages')
  expect((await page.locator('main h1').boundingBox())!.width).toBeLessThanOrEqual(1)
  await back(page).click()
  await expect(page).toHaveURL('/dms')
  await expect(list(page)).toBeVisible()
  await expect(page.locator('div[role="log"]').filter({ visible: true })).toHaveCount(0)
  await expect(entry(page, friend)).toBeFocused()
})

test('relecture de fond qui réordonne la liste (message neuf d\'un pair plus bas) : le focus reste sur l\'entrée qu\'il tenait, jamais sur body', async ({ page, login }) => {
  const me = await viewer(login)
  const [a, b] = [player(), player()]
  befriend(me, a)
  befriend(me, b)
  say(b, me, 'plus ancien')
  say(a, me, 'plus récent')
  await page.clock.install()
  await open(page)
  const first = list(page).getByRole('link').first()
  await expect(first).toContainText(a.username)
  await entry(page, a).focus()
  say(b, me, 'neuf')
  // Passage de 30 s de la cloche : sa version relit la liste, où B passe devant A. React déplace l'entrée de A (focusout), puis lui rend le
  // focus à la fin du commit (restoreSelection de react-dom) : aucun correctif dans la page (ui-1, revue finale, réfuté ici).
  const reread = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/chat')
  await page.clock.runFor(30_000)
  await reread
  await expect(first).toContainText(b.username)
  await expect(entry(page, a)).toBeFocused()
})

test('Activity : « brouillon » dans le fil, « Amis » puis retour → la même page, relue, le même fil et son brouillon', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  await open(page, friend)
  await field(page).fill('brouillon')
  const nav = page.locator('nav a[href="/friends"]').first()
  await hydrated(nav)
  // Marqueur du document : un rechargement complet l'efface, et la page gardée par Activity avec lui.
  await page.evaluate(() => void Object.assign(window, { __spa: true }))
  await nav.click()
  await expect(page).toHaveURL('/friends')
  await expect(page.locator('main h1').filter({ visible: true })).toHaveText('Amis')
  const reread = page.waitForRequest((r) => isThread(r, friend))
  await page.goBack()
  await expect(page).toHaveURL(`/dms?with=${friend.uid}`)
  expect(await page.evaluate(() => '__spa' in window), 'rechargement complet : la page n\'est plus celle gardée par Activity').toBe(true)
  // Relu à chaque affichage.
  await reread
  await expect(log(page, friend)).toBeVisible()
  await expect(field(page)).toHaveValue('brouillon')
})

test('360 px, un message d\'un seul mot de 300 caractères, une offre et un défi en cours : aucun défilement horizontal ; « ← Conversations », « Échanger », « Défier », chaque pastille, « Envoyer » et chaque conversation ≥ 44 px', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  const word = `w${'x'.repeat(299)}`
  say(friend, me, word)
  proposeTrade(friend, me, giveCopies(friend, 'C', 1))
  sql(`select wm.battle_create(:'f', :'me')`, { f: friend.uid, me: me.uid })
  await page.setViewportSize({ width: 360, height: 800 })
  await open(page, friend)
  await expect(bubble(page, friend, word)).toBeVisible()
  await noSideScroll(page, '[role="log"]')
  await expectTargets(back(page))
  await expectTargets(page.locator('main').getByRole('link', { name: `Échanger avec ${friend.username}` }))
  await expectTargets(page.locator('main').getByRole('button', { name: `Défier ${friend.username}` }))
  await expect(context(page, friend).getByRole('link')).toHaveCount(2)
  await expectTargets(...await context(page, friend).getByRole('link').all())
  await expectTargets(send(page))
  await open(page)
  await expect(entry(page, friend)).toBeVisible()
  await noSideScroll(page)
  const links = list(page).getByRole('link')
  await expect(links).toHaveCount(1)
  await expectTargets(...await links.all())
})

for (const [label, size] of [['bureau', { width: 1280, height: 720 }], ['téléphone', { width: 390, height: 844 }]] as const) {
  test(`fil à la hauteur de la fenêtre (${label}) : quarante messages → le fil défile dans son panneau, main reste en haut ; le dernier message et le champ visibles`, async ({ page, login }) => {
    const me = await viewer(login)
    const friend = player()
    befriend(me, friend)
    sql(`insert into public.chat_messages (sender_id, recipient_id, content, read, created_at)
select :'f', :'me', 'Ligne ' || i || '.', true, now() - make_interval(mins => 41 - i) from generate_series(1, 40) i`, { f: friend.uid, me: me.uid })
    await page.setViewportSize(size)
    await open(page, friend)
    await expect(bubble(page, friend, 'Ligne 40.')).toBeInViewport()
    await expect(field(page)).toBeInViewport()
    // Ce qui fait défiler le fil (lui-même ou son plus proche ancêtre qui défile) : jamais main.
    const scroller = await log(page, friend).evaluate((l) => {
      let e: HTMLElement | null = l as HTMLElement
      while (e && !/auto|scroll/.test(getComputedStyle(e).overflowY)) e = e.parentElement
      return e && { main: e.tagName === 'MAIN', scrolled: e.scrollTop > 0 }
    })
    expect(scroller).toEqual({ main: false, scrolled: true })
    expect(await page.locator('main').evaluate((m) => m.scrollTop)).toBe(0)
  })
}

test('séparateurs hors des li : « Hier », puis « Aujourd\'hui · 2 nouveaux messages » au premier non lu, gardé après le marquage et un envoi ; le log ne compte que ses messages', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  // Hier à midi, heure locale (celle du navigateur du banc).
  const y = new Date()
  y.setDate(y.getDate() - 1)
  y.setHours(12, 0, 0, 0)
  sql(`insert into public.chat_messages (sender_id, recipient_id, content, read, created_at) values
(:'f', :'me', 'Hier lu', true, :'y'), (:'me', :'f', 'Ma réponse', true, :'y'::timestamptz + interval '1 minute'),
(:'f', :'me', 'Neuf un', false, now() - interval '1 second'), (:'f', :'me', 'Neuf deux', false, now())`, { f: friend.uid, me: me.uid, y: y.toISOString() })
  await open(page, friend)
  const l = log(page, friend)
  await expect(l.getByRole('listitem')).toHaveCount(4)
  await expect(l.getByText('Hier', { exact: true })).toBeVisible()
  await expect(l.getByText('Aujourd\'hui · 2 nouveaux messages', { exact: true })).toBeVisible()
  // Marqués lus (le marquage suit la lecture), le séparateur reste figé jusqu'à la sortie du fil.
  await expect.poll(() => sql(`select count(*) from public.chat_messages where recipient_id = :'me' and not read`, { me: me.uid })).toBe('0')
  await field(page).fill('Vu')
  await field(page).press('Enter')
  await expect(bubble(page, friend, 'Vu')).toBeVisible()
  await expect(l.getByText('Aujourd\'hui · 2 nouveaux messages', { exact: true })).toBeVisible()
  await expect(l.getByRole('listitem')).toHaveCount(5)
})

test('séparateurs : un non lu après un message lu du jour → « Aujourd\'hui », puis « Nouveau message » ; aucun non lu → aucun « nouveau »', async ({ page, login }) => {
  const me = await viewer(login)
  const [a, b] = [player(), player()]
  befriend(me, a)
  befriend(me, b)
  sql(`insert into public.chat_messages (sender_id, recipient_id, content, read, created_at) values
(:'a', :'me', 'Lu', true, now() - interval '2 seconds'), (:'a', :'me', 'Pas lu', false, now()), (:'b', :'me', 'Déjà lu', true, now())`,
  { a: a.uid, b: b.uid, me: me.uid })
  await open(page, a)
  await expect(log(page, a).getByRole('listitem')).toHaveCount(2)
  await expect(log(page, a).getByText('Aujourd\'hui', { exact: true })).toBeVisible()
  await expect(log(page, a).getByText('Nouveau message', { exact: true })).toBeVisible()
  await open(page, b)
  await expect(log(page, b).getByText('Aujourd\'hui', { exact: true })).toBeVisible()
  await expect(log(page, b)).not.toContainText('ouveau')
})

test('fil quitté puis repris (Activity) : « Nouveau message » passe devant le message arrivé entre-temps', async ({ page, login }) => {
  const me = await viewer(login)
  const a = player()
  befriend(me, a)
  const say = (text: string) => sql(`insert into public.chat_messages (sender_id, recipient_id, content) values (:'a', :'me', :'t')`, { a: a.uid, me: me.uid, t: text })
  say('Premier')
  await open(page, a)
  const l = log(page, a)
  await expect.poll(() => l.innerText()).toMatch(/nouveau message[\s\S]*Premier/i)
  await expect.poll(() => sql(`select count(*) from public.chat_messages where recipient_id = :'me' and not read`, { me: me.uid })).toBe('0')
  const away = page.locator('nav a[href="/collection"]').first()
  await hydrated(away)
  await away.click()
  await expect(page).toHaveURL(/\/collection/)
  say('Second')
  await page.goBack()
  await expect(bubble(page, a, 'Second')).toBeVisible()
  // Texte du fil dans l'ordre : le repère entre les deux messages.
  await expect.poll(() => l.innerText()).toMatch(/Premier[\s\S]*nouveau message[\s\S]*Second/i)
})

test('fil quitté pendant sa lecture : réponse arrivée fil caché, « Nouveau message » passe devant le message arrivé ensuite', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  sql(`insert into public.chat_messages (sender_id, recipient_id, content, read) values (:'f', :'me', 'Premier', true)`, { f: friend.uid, me: me.uid })
  const { release, held } = hold()
  await routeOnce(page, '**/api/chat/*', async (r) => {
    await held
    await r.fallback()
  }, (r) => r.request().method() === 'GET')
  const asked = page.waitForRequest((r) => isThread(r, friend))
  await page.goto(`/dms?with=${friend.uid}`)
  await asked
  const away = page.locator('nav a[href="/collection"]').first()
  await hydrated(away)
  await away.click()
  await expect(page).toHaveURL(/\/collection/)
  await expect(page.locator('main h1').filter({ visible: true })).toHaveText('Collection')
  const answered = threadRead(page, friend)
  release()
  await answered
  await settle(page)
  say(friend, me, 'Second')
  await page.goBack()
  await expect(bubble(page, friend, 'Second')).toBeVisible()
  await expect.poll(() => log(page, friend).innerText()).toMatch(/Premier[\s\S]*nouveau message[\s\S]*Second/i)
})

test('en-tête d\'un ami : « Échanger » vers la composition, « Défier » → l\'arène, le toast et la bataille en base', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  await open(page, friend)
  const main = page.locator('main')
  await expect(main.getByRole('link', { name: `Échanger avec ${friend.username}` })).toHaveAttribute('href', `/trades/new?with=${friend.uid}`)
  const defy = main.getByRole('button', { name: `Défier ${friend.username}` })
  await hydrated(defy)
  await defy.click()
  await expect(page).toHaveURL(/\/battle\/[0-9a-f-]{36}$/)
  await expect(toasts(page)).toContainText(`Défi envoyé à ${friend.username}.`)
  expect(sql(`select count(*) from public.battles where challenger_id = :'me' and opponent_id = :'f'`, { me: me.uid, f: friend.uid })).toBe('1')
})

test('pastilles de contexte : offre reçue, offre envoyée et défi reçu → « En cours avec X », vers chaque offre et le lobby ; rien d\'un autre joueur ; sans rien en cours, aucune liste', async ({ page, login }) => {
  const me = await viewer(login)
  const [friend, other, calm] = [player(), player(), player()]
  befriend(me, friend)
  befriend(me, other)
  befriend(me, calm)
  const received = proposeTrade(friend, me, giveCopies(friend, 'C', 1))
  const mine = proposeTrade(me, friend, giveCopies(me, 'C', 1))
  proposeTrade(other, me, giveCopies(other, 'C', 1))
  sql(`select wm.battle_create(:'f', :'me')`, { f: friend.uid, me: me.uid })
  await open(page, friend)
  const ctx = context(page, friend)
  await expect(ctx.getByRole('link')).toHaveCount(3)
  await expect(ctx.getByRole('link', { name: `${friend.username} te propose un échange` })).toHaveAttribute('href', `/trades/${received}`)
  await expect(ctx.getByRole('link', { name: 'Ton offre attend sa réponse' })).toHaveAttribute('href', `/trades/${mine}`)
  await expect(ctx.getByRole('link', { name: 'Bataille · Défi reçu : à toi de répondre' })).toHaveAttribute('href', '/battle')
  await open(page, calm)
  await expect(log(page, calm)).toBeVisible()
  await expect(context(page, calm)).toHaveCount(0)
})

test('demande reçue : « X veut devenir ton ami », « Te demande en ami », sans saisie ni Échanger ni Défier ; Accepter → la saisie focalisée, le compteur Amis retombé', async ({ page, login }) => {
  const me = await viewer(login)
  const peer = player()
  request(peer, me)
  await page.setViewportSize({ width: 1280, height: 800 })
  await open(page, peer)
  const main = page.locator('main')
  await expect(main.getByText(`${peer.username} veut devenir ton ami`, { exact: true })).toBeVisible()
  await expect(main.getByText('Accepte sa demande pour vous écrire, échanger et vous défier.', { exact: true })).toBeVisible()
  await expect(main.getByText('Te demande en ami', { exact: true })).toBeVisible()
  await expect(field(page)).toHaveCount(0)
  await expect(main.getByRole('link', { name: /^Échanger/ })).toHaveCount(0)
  await expect(main.getByRole('button', { name: /^Défier/ })).toHaveCount(0)
  await expect(badge(page, '/friends')).toHaveText('1')
  const accept = main.getByRole('button', { name: `Accepter la demande de ${peer.username}` })
  await hydrated(accept)
  await accept.click()
  await expect(field(page)).toBeFocused()
  await expect(toasts(page)).toContainText(`${peer.username} fait maintenant partie de tes amis.`)
  await expect(badge(page, '/friends')).toHaveCount(0)
  expect(friendship(me, peer)).toBe('accepted')
})

test('demande reçue, Refuser → « Vous devez être amis pour vous écrire » focalisée, « Pas encore ami » et « Ajouter en ami »', async ({ page, login }) => {
  const me = await viewer(login)
  const peer = player()
  request(peer, me)
  await open(page, peer)
  const refuse = page.locator('main').getByRole('button', { name: `Refuser la demande de ${peer.username}` })
  await hydrated(refuse)
  await refuse.click()
  await expect(page.getByText(NOT_FRIENDS, { exact: true })).toBeFocused()
  await expect(page.locator('main').getByText('Pas encore ami', { exact: true })).toBeVisible()
  await expect(page.locator('main').getByRole('button', { name: 'Ajouter en ami' })).toBeVisible()
  expect(friendship(me, peer)).toBe('')
})

test('demande envoyée : « Demande envoyée », sa phrase, « Voir mes demandes » vers /friends, sans saisie', async ({ page, login }) => {
  const me = await viewer(login)
  const peer = player()
  request(me, peer)
  await open(page, peer)
  const main = page.locator('main')
  await expect(main.getByText(`${peer.username} n'a pas encore accepté ta demande. Vous pourrez vous écrire dès qu'elle sera acceptée.`, { exact: true })).toBeVisible()
  await expect(main.getByText('Demande envoyée', { exact: true })).toHaveCount(2)
  await expect(main.getByRole('link', { name: 'Voir mes demandes' })).toHaveAttribute('href', '/friends')
  await expect(field(page)).toHaveCount(0)
  await expect(main.getByRole('button', { name: 'Ajouter en ami' })).toHaveCount(0)
})

test('aucun lien : la phrase, « Ajouter en ami » → la demande en base, le toast, « Demande envoyée » focalisé', async ({ page, login }) => {
  const me = await viewer(login)
  const peer = player()
  await open(page, peer)
  await expect(page.getByText(NOT_FRIENDS, { exact: true })).toBeVisible()
  // Sans message, le log reste (« Messages avec X »), vide.
  await expect(log(page, peer)).toHaveText('')
  await expect(page.getByRole('link', { name: `Profil de ${peer.username}` })).toHaveAttribute('href', `/profile/${encodeURIComponent(peer.username)}`)
  const add = page.locator('main').getByRole('button', { name: 'Ajouter en ami' })
  await hydrated(add)
  await add.click()
  await expect(toasts(page)).toContainText(`Demande envoyée à ${peer.username}.`)
  await expect(page.locator('main').getByRole('link', { name: 'Voir mes demandes' })).toBeVisible()
  await expect(page.locator(':focus')).toHaveText('Demande envoyée')
  expect(friendship(me, peer)).toBe('pending')
})

test('bataille mal formée dans /api/battles (sans joueurs) : le fil s\'affiche quand même, sans pastille', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  await routeOnce(page, '**/api/battles', (r) => r.fulfill({ json: { battles: [{ id: randomUUID(), status: 'pending', challenger_id: friend.uid }] } }))
  await open(page, friend)
  await expect(field(page)).toBeVisible()
  await expect(context(page, friend)).toHaveCount(0)
})

test('compteur Messages : un non lu, le fil ouvert depuis la liste → le badge de la barre latérale retombe sans autre navigation', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  say(friend, me, 'Coucou')
  await page.setViewportSize({ width: 1280, height: 800 })
  await open(page)
  await expect(badge(page, '/dms')).toHaveText('1')
  await hydrated(entry(page, friend))
  await entry(page, friend).click()
  await expect(bubble(page, friend, 'Coucou')).toBeVisible()
  await expect(badge(page, '/dms')).toHaveCount(0)
})

for (const [label, reply] of FAILS) {
  test(`liste en échec (${label}) : « Impossible de charger cette page. » et « Réessayer », sans liste ; « Réessayer » → « Aucune conversation. », focus sur le h1`, async ({ page, login }) => {
    await viewer(login)
    // Les deux lectures de l'arrivée à froid : le montage, puis la première version de unreadStore() (e2e/friends.spec.ts). Monté sous
    // Suspense après la cloche, DmsClient peut naître après cette version (une seule lecture) : la première lecture de la cloche attend
    // donc celle de la liste.
    let failed = 0
    let bell = 0
    const { release: mounted, held } = hold()
    await routeOnce(page, '**/rest/v1/notifications*', async (r) => {
      bell++
      await held
      await r.fallback()
    })
    for (let i = 0; i < 2; i++) {
      await routeOnce(page, '**/api/chat', (r) => {
        failed++
        mounted()
        return r.fulfill(reply)
      })
    }
    await open(page)
    await expect(alert(page)).toHaveText(LOAD_FAILED)
    await expect(list(page)).toHaveCount(0)
    await expect.poll(() => failed).toBe(2)
    expect(bell).toBe(1)
    await page.getByRole('button', { name: 'Réessayer' }).click()
    await expect(page.locator('main').getByText('Aucune conversation.', { exact: true })).toBeVisible()
    // « Réessayer » disparu sous le focus, aucune conversation : le h1 (PF15).
    await expect(page.locator('main h1')).toBeFocused()
    expect(await onBody(page)).toBe(false)
  })

  test(`liste en échec (${label}), « Réessayer » focalisé sans être pressé : une relecture de fond réussie le retire, le focus va au h1`, async ({ page, login }) => {
    await viewer(login)
    let failed = 0
    const { release: mounted, held } = hold()
    await routeOnce(page, '**/rest/v1/notifications*', async (r) => {
      await held
      await r.fallback()
    })
    for (let i = 0; i < 2; i++) {
      await routeOnce(page, '**/api/chat', (r) => {
        failed++
        mounted()
        return r.fulfill(reply)
      })
    }
    await page.clock.install()
    await open(page)
    await expect(alert(page)).toHaveText(LOAD_FAILED)
    await expect.poll(() => failed).toBe(2)
    await page.getByRole('button', { name: 'Réessayer' }).focus()
    // Passage de 30 s de la cloche : sa version relit la liste, qui réussit.
    await page.clock.runFor(30_000)
    await expect(page.locator('main').getByText('Aucune conversation.', { exact: true })).toBeVisible()
    await expect(page.locator('main h1')).toBeFocused()
  })

  test(`liste en échec (${label}) au chargement, « Réessayer » jamais focalisé : la relecture de fond de la cloche rend la liste sans prendre le focus`, async ({ page, login }) => {
    await viewer(login)
    let failed = 0
    const { release: mounted, held } = hold()
    await routeOnce(page, '**/rest/v1/notifications*', async (r) => {
      await held
      await r.fallback()
    })
    for (let i = 0; i < 2; i++) {
      await routeOnce(page, '**/api/chat', (r) => {
        failed++
        mounted()
        return r.fulfill(reply)
      })
    }
    await page.clock.install()
    await open(page)
    await expect(alert(page)).toHaveText(LOAD_FAILED)
    await expect.poll(() => failed).toBe(2)
    expect(await onBody(page)).toBe(true)
    await page.clock.runFor(30_000)
    await expect(page.locator('main').getByText('Aucune conversation.', { exact: true })).toBeVisible()
    // Une seconde relecture de fond : l'effet de la première est passé depuis longtemps quand on regarde le focus.
    const again = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/chat')
    await page.clock.runFor(30_000)
    await again
    expect(await onBody(page)).toBe(true)
  })

  test(`fil en échec (${label}) : l'alerte et « Réessayer » à la place du fil, la liste lue ; « Réessayer » → « Aucun message pour l'instant. » et le champ`, async ({ page, login }) => {
    const me = await viewer(login)
    const friend = player()
    befriend(me, friend)
    await routeOnce(page, '**/api/chat/*', (r) => r.fulfill(reply))
    // Horloge arrêtée avant le premier passage du poll (mount + 5 s), sur le temps de la page : « Réessayer » est le seul lecteur.
    await page.clock.install()
    await open(page, friend)
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1_000))
    await expect(alert(page)).toHaveText(LOAD_FAILED)
    await expect(page.getByRole('log')).toHaveCount(0)
    await expect(page.locator('main').getByText('Aucune conversation.', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Réessayer' }).click()
    await expect(log(page, friend)).toHaveText('Aucun message pour l\'instant.')
    await expect(field(page)).toBeVisible()
    await expect(page.getByRole('heading', { level: 2, name: friend.username })).toBeFocused()
  })

  test(`amitiés illisibles (${label}) : la phrase et « Profil de X » seuls, aucun statut affirmé`, async ({ page, login }) => {
    await viewer(login)
    const peer = player()
    await routeOnce(page, '**/api/friends', (r) => r.fulfill(reply))
    await open(page, peer)
    await expect(page.getByText(NOT_FRIENDS, { exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: `Profil de ${peer.username}` })).toBeVisible()
    await expect(page.locator('main').getByRole('button', { name: 'Ajouter en ami' })).toHaveCount(0)
    await expect(page.locator('main').getByText('Pas encore ami', { exact: true })).toHaveCount(0)
  })

  test(`échanges illisibles (${label}) : le fil et la pastille de la bataille, sans pastille d'échange`, async ({ page, login }) => {
    const me = await viewer(login)
    const friend = player()
    befriend(me, friend)
    proposeTrade(friend, me, giveCopies(friend, 'C', 1))
    sql(`select wm.battle_create(:'f', :'me')`, { f: friend.uid, me: me.uid })
    await routeOnce(page, '**/api/trades', (r) => r.fulfill(reply))
    await open(page, friend)
    await expect(field(page)).toBeVisible()
    await expect(context(page, friend).getByRole('link')).toHaveCount(1)
    await expect(context(page, friend).getByRole('link')).toHaveAttribute('href', '/battle')
  })

  test(`batailles illisibles (${label}) : le fil et la pastille de l'échange, sans pastille de bataille`, async ({ page, login }) => {
    const me = await viewer(login)
    const friend = player()
    befriend(me, friend)
    const trade = proposeTrade(friend, me, giveCopies(friend, 'C', 1))
    sql(`select wm.battle_create(:'f', :'me')`, { f: friend.uid, me: me.uid })
    await routeOnce(page, '**/api/battles', (r) => r.fulfill(reply))
    await open(page, friend)
    await expect(field(page)).toBeVisible()
    await expect(context(page, friend).getByRole('link')).toHaveCount(1)
    await expect(context(page, friend).getByRole('link')).toHaveAttribute('href', `/trades/${trade}`)
  })

  test(`amitiés illisibles sans conversation (${label}) : « Aucune conversation. » sans liste « Écrire à un ami »`, async ({ page, login }) => {
    const me = await viewer(login)
    befriend(me, player())
    await routeOnce(page, '**/api/friends', (r) => r.fulfill(reply))
    await open(page)
    await expect(page.locator('main').getByText('Aucune conversation.', { exact: true })).toBeVisible()
    await expect(page.getByRole('list', { name: 'Écrire à un ami' })).toHaveCount(0)
  })

  test(`poll en échec (${label}) : la bulle reste, sans alerte`, async ({ page, login }) => {
    const me = await viewer(login)
    const friend = player()
    befriend(me, friend)
    say(friend, me, 'Coucou')
    await page.clock.install()
    await open(page, friend)
    await expect(bubble(page, friend, 'Coucou')).toBeVisible()
    await field(page).fill('brouillon')
    // Le passage en échec, puis le suivant retenu : parti, il prouve que l'échec a été traité.
    let reads = 0
    page.on('request', (r) => { if (isThread(r, friend)) reads++ })
    const { release, held } = hold()
    await routeOnce(page, '**/api/chat/*', async (r) => {
      await held
      await r.fallback()
    }, (r) => r.request().method() === 'GET')
    await routeOnce(page, '**/api/chat/*', (r) => r.fulfill(reply), (r) => r.request().method() === 'GET')
    const failedRead = threadRead(page, friend)
    await page.clock.runFor(5_000)
    await failedRead
    await expect.poll(async () => {
      await page.clock.runFor(1_000)
      return reads
    }).toBe(2)
    await expect(bubble(page, friend, 'Coucou')).toBeVisible()
    await expect(alert(page)).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Réessayer' })).toHaveCount(0)
    await expect(field(page)).toHaveValue('brouillon')
    release()
  })
}

test('Review Focus, pseudo hérité : un ami renommé x?y#z → le lien du h2 vers /profile/<encodeURIComponent>, qui affiche ce h1', async ({ page, login }) => {
  const me = await viewer(login)
  const friend = player()
  befriend(me, friend)
  // Suffixe aléatoire : l'index unique sur lower(username) vaut pour les workers parallèles.
  const name = `x?y#z ${randomUUID().slice(-6)}`
  sql(`update public.profiles set username = :'name' where id = :'uid'`, { name, uid: friend.uid })
  await open(page, friend)
  const link = page.getByRole('heading', { level: 2, name }).getByRole('link', { name })
  await expect(link).toHaveAttribute('href', `/profile/${encodeURIComponent(name)}`)
  expect(await link.getAttribute('href')).toMatch(/^\/profile\/x%3Fy%23z%20/)
  await hydrated(link)
  await link.click()
  await expect(page).toHaveURL(`/profile/${encodeURIComponent(name)}`)
  await expect(page.locator('main h1').filter({ visible: true })).toHaveText(name)
})

test('présence (O8) : « Écrire à un ami » met les amis en ligne d\'abord, chacun avec « En ligne » ou « Vu il y a 2 h » ; le fil d\'un ami la '
  + 'dit sous son pseudo', async ({ page, login }) => {
  const me = await viewer(login)
  const [on, off] = [player(), player()]
  // Ordre du serveur : off, puis on (la plus récente amitié d'abord) ; en ligne d'abord, on passe devant.
  befriend(on, me)
  befriend(off, me)
  seenAgo(on, '1 minute')
  seenAgo(off, '2 hours')
  await open(page)
  const rows = page.getByRole('list', { name: 'Écrire à un ami' }).getByRole('listitem')
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toContainText(on.username)
  await expect(rows.nth(0).locator('small')).toHaveText('En ligne')
  await expect(rows.nth(1)).toContainText(off.username)
  await expect(rows.nth(1).locator('small')).toHaveText('Vu il y a 2 h')
  await open(page, off)
  await expect(page.getByRole('heading', { level: 2, name: off.username }).locator('xpath=following-sibling::p')).toHaveText('Vu il y a 2 h')
})
