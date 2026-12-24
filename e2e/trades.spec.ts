import { randomUUID } from 'node:crypto'
import type { Locator, Page, Request, Route } from '@playwright/test'
import {
  befriend, credit, expect, FAILS, giveCopies, hydrated, makeCard, makePlayer, noSideScroll, proposeTrade, routeOnce, sql, test, titleOf,
  toasts, tradeAction,
} from './fixtures'

// Les workers partagent la base du banc : chaque test a ses joueurs, supprimés à la fin (échanges, éléments, amitiés et notifications
// suivent en cascade), et ses cartes ajoutées.
const trash: string[] = []
const cards: string[] = []
test.afterEach(() => {
  sql(`delete from auth.users where id = any(string_to_array(:'uids', ',')::uuid[])`, { uids: trash.splice(0).join(',') })
  sql(`delete from public.cards where id = any(string_to_array(:'ids', ',')::uuid[])`, { ids: cards.splice(0).join(',') })
})

type User = { uid: string; username: string }
const player = (opts?: Parameters<typeof makePlayer>[0]): User => {
  const u = makePlayer(opts)
  trash.push(u.uid)
  return u
}
// Moi (session du navigateur) et un ami, chacun avec ses copies : des PC pour moi, des C pour l'ami (P20).
async function friends(login: (o?: { balance?: number }) => Promise<User>, n = 4, other: User = player({ balance: 1000 })) {
  const me = await login({ balance: 1000 })
  trash.push(me.uid)
  befriend(me, other)
  return { me, other, mine: giveCopies(me, 'PC', n), theirs: giveCopies(other, 'C', n) }
}

// Page lue et hydratée : data-ready est posé par le client après la première lecture.
async function open(page: Page, path = '/trades') {
  await page.goto(path)
  await page.locator('main [data-ready]').waitFor()
}
const tab = (page: Page, name: string) => page.getByRole('tab', { name })
const offers = (page: Page) => page.getByRole('tabpanel').locator('div.card-frame.p-4')
const offerButton = (page: Page) => offers(page).locator(':scope > button')
// « Accepter l'échange » : le bouton de jeu du détail (M echange) ; « Accepter » : l'action en ligne de la liste.
const ACTIONS = /^(Accepter(?: l'échange)?|Refuser|Annuler|Contre-offre)$/
const actions = (page: Page) => page.locator('main').getByRole('button', { name: ACTIONS }).or(page.locator('main').getByRole('link', { name: 'Contre-offre', exact: true }))
// Statut du détail (p[tabIndex=-1]) ; une page quittée reste dans le DOM, masquée (Activity) : seul le visible compte.
const status = (page: Page) => page.locator('main p[tabindex="-1"]').filter({ visible: true })
const onBody = (page: Page) => page.evaluate(() => document.activeElement === document.body)
// Date relative d'une offre créée pendant le test (formatAgo) ; \s : U+00A0 avant « min » (V11), une regex ne normalise pas les espaces.
const JUST_NOW = /^(à l'instant|il y a \d+\smin)$/
// Polling de 20 s (M4-15). Repère du poll, en horloge réelle (timing()), que l'horloge installée du navigateur suit jusqu'à pauseAt : la
// liste l'arme au montage, juste après le départ de sa première lecture (`start`) ; le détail quand l'échange arrive en attente, juste
// après la fin de cette lecture (`end`).
const reads = (path: string) => (r: Request) => r.method() === 'GET' && new URL(r.url()).pathname === path
async function openFrozen(page: Page, path: string, api: string, armed: 'start' | 'end'): Promise<void> {
  await page.clock.install()
  const first = page.waitForRequest(reads(api))
  await open(page, path)
  const { startTime, responseEnd } = (await first).timing()
  const at = armed === 'start' ? startTime : startTime + responseEnd
  // 5 s pour lire et rendre la page, même sur un banc lent ; le poll est armé avant l'arrêt (data-ready suit son rendu).
  expect(Date.now(), 'page lue et rendue en plus de 5 s').toBeLessThan(at + 5_000)
  await page.clock.pauseAt(at + 5_000)
}
// Horloge arrêtée 5 s après le repère (openFrozen) : jusqu'à 19 s, aucune lecture de `api` ne part (un poll trop tôt partirait pendant
// runFor : 1 s de temps réel suffit à le voir) ; avant 21 s, une part (1 s de marge : rendu lent qui arme le poll, départ réseau).
async function polledAt20s(page: Page, api: string) {
  const early = page.waitForRequest(reads(api), { timeout: 1_000 }).then(() => true, () => false)
  await page.clock.runFor(14_000)
  expect(await early, `${api} relu avant 20 s`).toBe(false)
  const read = page.waitForRequest(reads(api))
  await page.clock.runFor(2_000)
  await read
}
const emptyReceived = (page: Page) => page.getByRole('tabpanel').getByText('Aucune offre reçue en attente.', { exact: true })
// Aucun échange du tout (M echanges--vide) : un seul appel à proposer, dans le panneau ; celui de l'en-tête est retiré.
const emptyAll = (page: Page) => page.getByRole('tabpanel').getByText('Aucun échange en cours', { exact: true })
const NO_TRADES = ['Reçues 0', 'Envoyées 0', 'Historique 0']
// Actions en ligne d'une offre de la liste, voisines de son bouton (R§6.8) ; compteur Échanges de la barre latérale (E6).
const inline = (offer: Locator) => offer.locator(':scope > div').getByRole('button').or(offer.locator(':scope > div').getByRole('link'))
const navTrades = (page: Page) => page.locator('nav.hidden a[href="/trades"] + span[aria-hidden="true"]')
const UNSURE = 'L\'action n\'a pas été confirmée : elle a peut-être eu lieu. L\'échange se met à jour.'
const ACTIVE = 'border-b-2 border-[var(--color-accent)] text-[var(--color-accent)]'

test('/trades : trois onglets, « Reçues » actif ; offres reçue, envoyée, refusée et acceptée sous leur onglet, au DOM du contrat', async ({ page, login }) => {
  const { me, other, mine, theirs } = await friends(login)
  proposeTrade(other, me, [theirs[0], mine[0]], { iwb: 300 })
  proposeTrade(me, other, [mine[1], theirs[1]])
  tradeAction(me, proposeTrade(other, me, [theirs[2]]), 'decline')
  tradeAction(other, proposeTrade(me, other, [mine[3], theirs[3]]), 'accept')
  await open(page)
  await expect(page.locator('main h1')).toHaveText('Échanges')
  const tablist = page.locator('[role=tablist][aria-label="Vues des échanges"]')
  // Compteurs (ajout du M6c) ; « Reçues » en alerte, « à traiter » lu après le nombre.
  await expect(tablist.getByRole('tab')).toHaveText(['Reçues 1 à traiter', 'Envoyées 1', 'Historique 2'])
  await expect(tab(page, 'Reçues')).toContainClass(ACTIVE)
  await expect(tab(page, 'Reçues')).toHaveAttribute('aria-selected', 'true')
  await expect(tab(page, 'Envoyées')).not.toContainClass('border-[var(--color-accent)]')

  await expect(offers(page)).toHaveCount(1)
  const card = offers(page).first()
  await expect(card.locator(':scope > button')).toHaveAttribute('aria-label', 'Voir le détail de l\'échange')
  await expect(card).toContainText(`De ${other.username}`)
  await expect(card.locator('.text-amber-600')).toHaveText('· En attente')
  const time = card.locator('time[datetime]')
  await expect(time).toHaveText(JUST_NOW)
  expect(Date.now() - Date.parse((await time.getAttribute('datetime'))!)).toBeLessThan(10 * 60_000)
  await expect(card).toContainText(`${other.username} offre`)
  await expect(card).toContainText('En échange de')
  await expect(card.locator('svg.lucide-arrow-left-right')).toHaveCount(1)
  await expect(card.locator('span[title]')).toHaveCount(2)
  await expect(card.locator(`span[title="${titleOf(theirs[0])}"]`)).toHaveText(new RegExp(`^C · ${titleOf(theirs[0]).slice(0, 20)}…$`))
  await expect(card).toContainText('300 wikibidous')
  // Actions en ligne (ajout du M6c) et « Message à X » (E17), hors du bouton de l'offre.
  await expect(inline(card)).toHaveText(['Accepter', 'Refuser', 'Contre-offre', `Message à ${other.username}`])
  await expect(card.getByRole('link', { name: `Message à ${other.username}` })).toHaveAttribute('href', `/dms?with=${other.uid}`)
  await expect(card.locator(':scope > button').getByRole('button').or(card.locator(':scope > button a'))).toHaveCount(0)

  await tab(page, 'Envoyées').click()
  await expect(tab(page, 'Envoyées')).toContainClass(ACTIVE)
  // Un seul panneau monté.
  await expect(page.getByRole('tabpanel')).toHaveCount(1)
  await expect(offers(page)).toHaveCount(1)
  await expect(offers(page)).toContainText(`De ${me.username}`)
  await expect(offers(page)).toContainText('· En attente')
  await expect(inline(offers(page))).toHaveText(['Annuler', `Message à ${other.username}`])

  await tab(page, 'Historique').click()
  await expect(offers(page)).toHaveCount(2)
  await expect(offers(page).locator('.text-red-400')).toHaveText('· Refusé')
  await expect(offers(page).locator('.text-green-400')).toHaveText('· Accepté')
  // Terminés : « Message à X » seul.
  for (const offer of await offers(page).all()) await expect(inline(offer)).toHaveText([`Message à ${other.username}`])
})

test('Review Focus, échéance passée sans cron : « · Expiré » sous « Historique », détail sans action ; après wm.expire_trades, toujours « · Expiré »', async ({ page, login }) => {
  const { me, other, mine, theirs } = await friends(login)
  const id = proposeTrade(other, me, [theirs[0], mine[0]])
  sql(`update public.trades set expires_at = now() - interval '1 minute' where id = :'id'`, { id })
  await open(page)
  await expect(page.getByRole('tabpanel')).toContainText('Aucune offre reçue en attente.')
  await expect(offers(page)).toHaveCount(0)
  await tab(page, 'Historique').click()
  await expect(offers(page)).toHaveCount(1)
  await expect(offers(page).locator('.text-\\[var\\(--color-foreground\\)\\]\\/60')).toHaveText('· Expiré')

  await open(page, `/trades/${id}`)
  await expect(status(page)).toHaveText('Expiré')
  // Plus de délai sur une offre close (M echange--e10) : la phrase de fin le dit, et l'appel à proposer un autre échange.
  await expect(page.locator('main time.text-amber-600')).toHaveCount(0)
  await expect(page.locator('main')).toContainText('Cette offre a expiré sans ta réponse.')
  await expect(page.getByRole('link', { name: 'Proposer un autre échange' })).toHaveAttribute('href', `/trades/new?with=${other.uid}`)
  await expect(actions(page)).toHaveCount(0)

  // Échu mais encore pending (P3) ; le compte rendu porte aussi les échus des autres workers (base partagée), d'où « au moins 1 ».
  expect(sql(`select status from public.trades where id = :'id'`, { id })).toBe('pending')
  expect(Number(sql(`select wm.expire_trades()`))).toBeGreaterThanOrEqual(1)
  expect(sql(`select status from public.trades where id = :'id'`, { id })).toBe('expired')
  await open(page)
  await tab(page, 'Historique').click()
  await expect(offers(page).locator('span', { hasText: /^· / })).toHaveText('· Expiré')
})

test('polling 20 s : l\'offre focalisée annulée ailleurs sort de « Reçues », le focus passe à la suivante, puis à l\'état vide, puis à l\'offre arrivée', async ({ page, login }) => {
  const { me, other, mine, theirs } = await friends(login)
  const older = proposeTrade(other, me, [theirs[0], mine[0]])
  const newer = proposeTrade(other, me, [theirs[1], mine[1]])
  await openFrozen(page, '/trades', '/api/trades', 'start')
  await expect(offers(page)).toHaveCount(2)
  // Plus récente d'abord.
  await offerButton(page).first().focus()
  tradeAction(other, newer, 'cancel')
  await polledAt20s(page, '/api/trades')
  await expect(offers(page)).toHaveCount(1)
  await expect(offerButton(page)).toBeFocused()
  tradeAction(other, older, 'cancel')
  await page.clock.runFor(20_000)
  await expect(offers(page)).toHaveCount(0)
  await expect(emptyReceived(page)).toBeFocused()
  expect(await onBody(page)).toBe(false)
  // L'état vide focalisé disparaît sous une offre arrivée : elle prend le focus.
  proposeTrade(other, me, [theirs[2], mine[2]])
  await page.clock.runFor(20_000)
  await expect(offers(page)).toHaveCount(1)
  await expect(offerButton(page)).toBeFocused()
})

test('deux polls en échec sous une offre focalisée, puis le focus rendu à body : le poll réussi ne le reprend pas', async ({ page, login }) => {
  const { me, other, mine, theirs } = await friends(login)
  proposeTrade(other, me, [theirs[0], mine[0]])
  await page.clock.install()
  await open(page)
  await offerButton(page).focus()
  // Le second échec ne change plus rien à l'état de la page.
  for (let n = 0; n < 2; n++) {
    await routeOnce(page, '**/api/trades', (r) => r.fulfill({ status: 500 }))
    const failed = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/trades' && r.status() === 500)
    await page.clock.runFor(20_000)
    await failed
  }
  await expect(offers(page)).toHaveCount(1)
  // Le joueur quitte l'offre, qui reste : rien de focalisé n'a disparu.
  await offerButton(page).evaluate((b) => (b as HTMLElement).blur())
  expect(await onBody(page)).toBe(true)
  const ok = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/trades' && r.status() === 200)
  await page.clock.runFor(20_000)
  await ok
  // Le temps que la page déplace le focus si un ancien armement survivait.
  await page.evaluate(() => new Promise((r) => setTimeout(r, 300)))
  expect(await onBody(page)).toBe(true)
})

test('détail en destinataire : compte à rebours, « Contre-offre » ; « Accepter » au clavier → toast, statut focalisé, plus d\'action', async ({ page, login }) => {
  const { me, other, mine, theirs } = await friends(login)
  const id = proposeTrade(other, me, [theirs[0], mine[0]], { rwb: 50 })
  await open(page, `/trades/${id}`)
  await expect(page.locator('main h1')).toHaveText('Détail de l\'échange')
  await expect(page.locator('main')).toContainText(`De ${other.username} à ${me.username}`)
  await expect(status(page)).toHaveText('En attente')
  await expect(page.locator('main')).toContainText('Expire dans')
  // Une seule échéance ciblable (time.text-amber-600, R§6.8) ; la date de l'offre est un autre time.
  await expect(page.locator('main time.text-amber-600')).toHaveText(/^1[67]\dh \d\dm \d\ds$/)
  await expect(page.locator('main')).toContainText(`${other.username} offre`)
  await expect(page.locator('main')).toContainText('50 wikibidous')
  // Face-à-face (M echange) : ce que je reçois, ce que je donne ; ma carte verrouillée tant que l'offre attend.
  const scene = page.getByRole('region', { name: 'Contenu de l\'offre' })
  await expect(scene).toContainText('tu reçois')
  await expect(scene).toContainText('tu donnes')
  await expect(scene).toContainText(`${titleOf(mine[0])} est verrouillée tant que cette offre est en attente`)
  await expect(page.getByRole('link', { name: 'Contre-offre', exact: true })).toHaveAttribute('href', `/trades/new?with=${other.uid}&parent=${id}`)
  // Ordre de la maquette : Refuser, Contre-offre, puis le bouton de jeu.
  await expect(page.getByRole('button', { name: ACTIONS })).toHaveText(['Refuser', 'Accepter l\'échange'])
  await page.getByRole('button', { name: 'Accepter' }).focus()
  await page.keyboard.press('Enter')
  await expect(toasts(page)).toContainText('Échange accepté.')
  await expect(status(page)).toHaveText('Accepté')
  await expect(actions(page)).toHaveCount(0)
  await expect(status(page)).toBeFocused()
  expect(await onBody(page)).toBe(false)
  expect(sql(`select user_id from public.user_cards where id = :'c'`, { c: theirs[0] })).toBe(me.uid)
  // Accepté : au passé, sans verrou ; la phrase de fin et « Proposer un autre échange ».
  await expect(scene).toContainText('tu as reçu')
  await expect(scene).not.toContainText('verrouillée')
  await expect(scene).toContainText('Tu as accepté cette offre')
  await expect(page.getByRole('link', { name: 'Proposer un autre échange' })).toHaveAttribute('href', `/trades/new?with=${other.uid}`)

  const second = proposeTrade(other, me, [theirs[1], mine[1]])
  await open(page, `/trades/${second}`)
  await page.getByRole('button', { name: 'Refuser' }).click()
  await expect(toasts(page)).toContainText('Échange refusé.')
  await expect(status(page)).toHaveText('Refusé')
  await expect(status(page)).toBeFocused()
})

test('polling du détail : annulé ailleurs → « Annulé », sans bouton, focus jamais sur body', async ({ page, login }) => {
  const { me, other, mine, theirs } = await friends(login)
  const id = proposeTrade(other, me, [theirs[0], mine[0]])
  await openFrozen(page, `/trades/${id}`, `/api/trades/${id}`, 'end')
  await expect(page.getByRole('button', { name: 'Accepter' })).toBeVisible()
  tradeAction(other, id, 'cancel')
  await polledAt20s(page, `/api/trades/${id}`)
  await expect(status(page)).toHaveText('Annulé')
  await expect(actions(page)).toHaveCount(0)
  expect(await onBody(page)).toBe(false)
})

test('détail en initiateur : seul « Annuler » → « Échange annulé. »', async ({ page, login }) => {
  const { me, other, mine, theirs } = await friends(login)
  const id = proposeTrade(me, other, [mine[0], theirs[0]])
  await open(page, `/trades/${id}`)
  await expect(page.locator('main')).toContainText(`En attente de la réponse de ${other.username}.`)
  await expect(page.getByRole('button', { name: ACTIONS })).toHaveText(['Annuler'])
  await expect(page.getByRole('link', { name: 'Contre-offre', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Annuler' }).click()
  await expect(toasts(page)).toContainText('Échange annulé.')
  await expect(status(page)).toHaveText('Annulé')
  await expect(status(page)).toBeFocused()
})

test('détail : le destinataire voit « Message à <initiateur> », l\'initiateur « Message à <destinataire> », vers le fil de l\'autre', async ({ page, login }) => {
  const { me, other, mine, theirs } = await friends(login)
  const message = page.locator('main').getByRole('link', { name: /^Message à / })
  await open(page, `/trades/${proposeTrade(other, me, [theirs[0], mine[0]])}`)
  await expect(message).toHaveText(`Message à ${other.username}`)
  await expect(message).toHaveAttribute('href', `/dms?with=${other.uid}`)
  await open(page, `/trades/${proposeTrade(me, other, [mine[1], theirs[1]])}`)
  await expect(message).toHaveText(`Message à ${other.username}`)
  await expect(message).toHaveAttribute('href', `/dms?with=${other.uid}`)
})

test('aparté « Avec X » : « Ami », ses deux derniers messages, « Message à X » en lien seul ; sans message, en bouton ; fil en échec (500, 200 illisible, sans tableau) puis « Réessayer », le focus sur « Avec X »', async ({ page, login }) => {
  const { me, other, mine, theirs } = await friends(login)
  sql(`insert into public.chat_messages (sender_id, recipient_id, content, created_at) values (:'me', :'o', 'Premier mot', now() - interval '3 minutes'),
(:'o', :'me', 'Deuxième mot', now() - interval '2 minutes'), (:'me', :'o', 'Troisième mot', now() - interval '1 minute')`, { me: me.uid, o: other.uid })
  const id = proposeTrade(other, me, [theirs[0], mine[0]])
  const aside = page.getByRole('region', { name: `Avec ${other.username}` })
  const last = aside.getByRole('list', { name: `Derniers messages avec ${other.username}` }).getByRole('listitem')
  const message = aside.getByRole('link', { name: `Message à ${other.username}` })
  await open(page, `/trades/${id}`)
  await expect(aside.locator('small')).toHaveText('Ami')
  // Les deux derniers, l'auteur lu avant le texte ; un fil non vide : le lien seul, à la flèche.
  await expect(last).toHaveCount(2)
  await expect(last.first()).toContainText(`${other.username} : Deuxième mot`)
  await expect(last.last()).toContainText('Toi : Troisième mot')
  await expect(aside).not.toContainText('Premier mot')
  await expect(message).toHaveAttribute('href', `/dms?with=${other.uid}`)
  await expect(message.locator('svg.lucide-arrow-right')).toHaveCount(1)

  const failed = `Tes derniers messages avec ${other.username} n'ont pas pu être chargés.`
  for (const [label, reply] of [
    ...FAILS,
    ['200 sans tableau', { status: 200, contentType: 'application/json', body: '{"messages":"x"}' }],
  ] as const) {
    await routeOnce(page, `**/api/chat/${other.uid}`, (r) => r.fulfill(reply))
    await open(page, `/trades/${id}`)
    await expect(aside.getByRole('alert'), label).toHaveText(failed)
    // L'échange reste lu ; « Message à X » reste, en bouton.
    await expect(status(page), label).toHaveText('En attente')
    await expect(message.locator('svg.lucide-message-circle'), label).toHaveCount(1)
    const retry = aside.getByRole('button', { name: 'Réessayer' })
    await expect(retry, label).toHaveAccessibleDescription(failed)
    await retry.click()
    await expect(last, label).toHaveCount(2)
    await expect(aside.getByRole('heading', { level: 2 }), label).toBeFocused()
    expect(await onBody(page), label).toBe(false)
  }

  // Aucun message : pas de liste, « Message à X » en bouton (icône du fil).
  const third = player()
  befriend(me, third)
  await open(page, `/trades/${proposeTrade(third, me, [giveCopies(third, 'C', 1)[0], mine[1]])}`)
  const empty = page.getByRole('region', { name: `Avec ${third.username}` })
  await expect(empty.getByRole('list')).toHaveCount(0)
  await expect(empty.getByRole('link', { name: `Message à ${third.username}` }).locator('svg.lucide-message-circle')).toHaveCount(1)
})

test('accepté ailleurs entre la lecture et le clic : « Accepter » → le refus en alerte, puis le statut relu', async ({ page, login }) => {
  const { me, other, mine, theirs } = await friends(login)
  const id = proposeTrade(other, me, [theirs[0], mine[0]])
  await page.clock.install()
  await open(page, `/trades/${id}`)
  // Plus aucun minuteur : aucun poll entre la lecture et le clic.
  await page.clock.pauseAt(Date.now() + 1_000)
  tradeAction(me, id, 'accept')
  await page.getByRole('button', { name: 'Accepter' }).click()
  await expect(page.locator('main').getByRole('alert')).toHaveText('Cet échange n\'est plus en attente (déjà traité)')
  await expect(status(page)).toHaveText('Accepté')
  await expect(actions(page)).toHaveCount(0)
  await expect(status(page)).toBeFocused()
})

test('clé gardée (M4-8) : 503 après le passage au serveur, l\'incertitude dite ; la relance de « Accepter » garde sa clé ; « Refuser » ailleurs en a une autre, et le poll qui le montre refusé efface l\'incertitude', async ({ page, login }) => {
  const { me, other, mine, theirs } = await friends(login)
  const id = proposeTrade(other, me, [theirs[0], mine[0]])
  const second = proposeTrade(other, me, [theirs[1], mine[1]])
  const keys: string[] = []
  page.on('request', (r) => { if (r.method() === 'PATCH' && new URL(r.url()).pathname.startsWith('/api/trades/')) keys.push(r.headers()['idempotency-key'] ?? '') })
  // Le PATCH atteint le serveur et s'y fait ; sa réponse est remplacée par un 503. Les GET de la même adresse passent.
  const lose = (trade: string) => routeOnce(page, `**/api/trades/${trade}`, async (r) => {
    await r.fetch()
    await r.fulfill({ status: 503, body: '' })
  }, (r) => r.request().method() === 'PATCH')
  const alert = page.locator('main').getByRole('alert')
  // Temps qui s'écoule normalement (toasts) ; seul runFor fait passer le poll de 20 s.
  await page.clock.install()
  await lose(id)
  await open(page, `/trades/${id}`)
  const accept = page.getByRole('button', { name: 'Accepter' })
  const lost = page.waitForResponse((r) => r.url().endsWith(`/api/trades/${id}`) && r.status() === 503)
  await accept.click()
  await lost
  await expect(alert).toHaveText(UNSURE)
  await expect(accept).not.toHaveAttribute('aria-disabled', 'true')
  await accept.click()
  await expect(toasts(page)).toContainText('Échange accepté.')
  await expect(status(page)).toHaveText('Accepté')
  await expect(alert).toHaveCount(0)
  expect(keys).toHaveLength(2)
  expect(keys[1]).toBe(keys[0])

  await lose(second)
  await open(page, `/trades/${second}`)
  await page.getByRole('button', { name: 'Refuser' }).click()
  await expect(alert).toHaveText(UNSURE)
  expect(keys).toHaveLength(3)
  expect(keys[2]).not.toBe(keys[0])
  // Le poll montre l'échange refusé : l'incertitude ne vaut plus.
  await page.clock.runFor(20_000)
  await expect(status(page)).toHaveText('Refusé')
  await expect(alert).toHaveCount(0)
})

test('« Accepter » qui répond lentement puis en 503 : le poll a montré « Accepté » entre-temps, aucune incertitude affichée', async ({ page, login }) => {
  const { me, other, mine, theirs } = await friends(login)
  const id = proposeTrade(other, me, [theirs[0], mine[0]])
  let release = () => {}
  const held = new Promise<void>((r) => { release = r })
  let seen = () => {}
  const committed = new Promise<void>((r) => { seen = r })
  await page.clock.install()
  await open(page, `/trades/${id}`)
  // Le PATCH atteint le serveur et s'y fait ; sa réponse (un 503) est retenue jusqu'après le poll.
  await routeOnce(page, `**/api/trades/${id}`, async (r) => {
    await r.fetch()
    seen()
    await held
    await r.fulfill({ status: 503, body: '' })
  }, (r) => r.request().method() === 'PATCH')
  await page.getByRole('button', { name: 'Accepter' }).click()
  await committed
  await page.clock.runFor(20_000)
  await expect(status(page)).toHaveText('Accepté')
  const lost = page.waitForResponse((r) => r.url().endsWith(`/api/trades/${id}`) && r.status() === 503)
  release()
  await lost
  // Le temps que la page affiche l'alerte si elle la rattachait au statut relu.
  await page.evaluate(() => new Promise((r) => setTimeout(r, 300)))
  await expect(status(page)).toHaveText('Accepté')
  await expect(page.locator('main').getByRole('alert')).toHaveCount(0)
})

test('poll du détail en vol pendant « Accepter », rendu après la réponse : jeté, l\'échange reste accepté', async ({ page, login }) => {
  const { me, other, mine, theirs } = await friends(login)
  const id = proposeTrade(other, me, [theirs[0], mine[0]])
  let release = () => {}
  const held = new Promise<void>((r) => { release = r })
  let seen = () => {}
  const fetched = new Promise<void>((r) => { seen = r })
  await page.clock.install()
  await open(page, `/trades/${id}`)
  // Le poll lit l'échange encore en attente ; sa réponse est retenue jusqu'après l'acceptation.
  await routeOnce(page, `**/api/trades/${id}`, async (r) => {
    const res = await r.fetch()
    seen()
    await held
    await r.fulfill({ response: res })
  }, (r) => r.request().method() === 'GET')
  await page.clock.runFor(20_000)
  await fetched
  await page.getByRole('button', { name: 'Accepter' }).click()
  await expect(status(page)).toHaveText('Accepté')
  const stale = page.waitForResponse((r) => r.url().endsWith(`/api/trades/${id}`) && r.request().method() === 'GET')
  release()
  await stale
  // Le temps que la page l'applique si elle ne la jetait pas.
  await page.evaluate(() => new Promise((r) => setTimeout(r, 300)))
  await expect(status(page)).toHaveText('Accepté')
  await expect(actions(page)).toHaveCount(0)
})

test('cloche : le lien d\'une trade_received réelle mène au détail', async ({ page, login }) => {
  const { me, other, mine, theirs } = await friends(login)
  const id = proposeTrade(other, me, [theirs[0], mine[0]])
  await open(page)
  await page.locator('button[aria-label="Notifications"]').click()
  const link = page.getByRole('dialog', { name: 'Notifications' }).getByRole('link', { name: `${other.username} te propose un échange` })
  await expect(link).toHaveAttribute('href', `/trades/${id}`)
  await link.click()
  await expect(page).toHaveURL(`/trades/${id}`)
  await expect(page.locator('main h1').filter({ visible: true })).toHaveText('Détail de l\'échange')
})

// Lien contre-offre ↔ offre d'origine (M echange--e2, --e9) : « Voir sa contre-offre » (« ta » : la mienne) sous la phrase de fin du parent ; l'enfant le dit
// dans son sous-titre, le lien sur l'offre d'origine (« ton offre » quand l'ami répond à la mienne).
const toOrigin = (page: Page) => page.locator('main').getByRole('link', { name: /^(ton offre|l'offre de .+)$/ })
test('contre-offre : le parent « Contre-offre » mène à l\'enfant par « Voir ta contre-offre », l\'enfant revient par « l\'offre de X »', async ({ page, login }) => {
  const { me, other, mine, theirs } = await friends(login)
  const parent = proposeTrade(other, me, [theirs[0], mine[0]])
  const child = proposeTrade(me, other, [mine[0], theirs[0]], { parent })
  await open(page, `/trades/${parent}`)
  await expect(status(page)).toHaveText('Contre-offre')
  await expect(actions(page)).toHaveCount(0)
  await expect(page.locator('main')).toContainText('Tu as répondu à cette offre par une contre-offre.')
  const toChild = page.getByRole('link', { name: 'Voir ta contre-offre' })
  await expect(toChild).toHaveAttribute('href', `/trades/${child}`)
  await expect(page.getByRole('link', { name: 'Proposer un autre échange' })).toHaveCount(0)
  await expect(toOrigin(page)).toHaveCount(0)
  await hydrated(toChild)
  await toChild.click()
  await expect(page).toHaveURL(`/trades/${child}`)
  await expect(status(page)).toHaveText('En attente')
  await expect(page.locator('main')).toContainText(`Ta contre-offre à l'offre de ${other.username}`)
  await expect(toOrigin(page)).toHaveText(`l'offre de ${other.username}`)
  await expect(toOrigin(page)).toHaveAttribute('href', `/trades/${parent}`)
  await expect(page.getByRole('button', { name: ACTIONS })).toHaveText(['Annuler'])
})

test('contre-offre reçue : « Contre-offre de X à ton offre », « ton offre » vers l\'origine ; mon offre d\'origine dit « X a répondu » et mène à la contre-offre', async ({ page, login }) => {
  const { me, other, mine, theirs } = await friends(login)
  const parent = proposeTrade(me, other, [mine[0], theirs[0]])
  const child = proposeTrade(other, me, [theirs[0], mine[0]], { parent })
  await open(page, `/trades/${child}`)
  await expect(page.locator('main')).toContainText(`Contre-offre de ${other.username} à ton offre`)
  await expect(page.locator('main')).not.toContainText(`De ${other.username} à ${me.username}`)
  await expect(toOrigin(page)).toHaveText('ton offre')
  await expect(toOrigin(page)).toHaveAttribute('href', `/trades/${parent}`)
  await open(page, `/trades/${parent}`)
  await expect(page.locator('main')).toContainText(`De ${me.username} à ${other.username}`)
  await expect(page.locator('main')).toContainText(`${other.username} a répondu à cette offre par une contre-offre.`)
  await expect(page.getByRole('link', { name: 'Voir sa contre-offre' })).toHaveAttribute('href', `/trades/${child}`)
})

test('aide de l\'en-tête : « Avant de répondre » sur une offre reçue, « Bon à savoir » sur une offre envoyée ; trois règles, dont la phrase d\'échec exacte', async ({ page, login }) => {
  const { me, other, mine, theirs } = await friends(login)
  const help = page.locator('main').getByRole('button', { name: 'Comment ça marche ?' })
  for (const [id, title, counter] of [
    [proposeTrade(other, me, [theirs[0], mine[0]]), 'Avant de répondre', 'Tu proposes autre chose'],
    [proposeTrade(me, other, [mine[1], theirs[1]]), 'Bon à savoir', `${other.username} peut proposer autre chose`],
  ] as const) {
    await open(page, `/trades/${id}`)
    await help.click()
    const dialog = page.getByRole('dialog', { name: title })
    await expect(dialog.getByRole('listitem')).toHaveCount(3)
    await expect(dialog).toContainText('Tout s\'échange d\'un coup.')
    await expect(dialog).toContainText('« Vous ne possédez pas cette carte »')
    await expect(dialog).toContainText(counter)
    await dialog.getByRole('button', { name: 'Compris' }).click()
    await expect(help).toBeFocused()
  }
})

test('avertissements : ma seule copie partie au marché → l\'alerte de vente (role=alert), une autre offre sans elle ; wikibidous seuls de mon côté → « Tes 60 W ne sont pas mis de côté »', async ({ page, login }) => {
  const me = await login({ balance: 1000, humanVerified: true })
  trash.push(me.uid)
  const other = player({ balance: 1000 })
  befriend(me, other)
  const [mine, kept] = giveCopies(me, 'PC', 2)
  const theirs = giveCopies(other, 'C', 4)
  const sold = proposeTrade(other, me, [theirs[0], mine])
  const title = titleOf(mine)
  // Le verrou d'échange refuse la vente d'une carte promise (M4-2) : l'offre passe un instant échue, la copie part au marché (séquestre,
  // 1610), puis l'offre revient en attente. Ma copie n'est plus dans ma collection : l'acceptation échouerait.
  sql(`update public.trades set expires_at = now() - interval '1 minute' where id = :'id';
select wm.create_auction(:'u', :'c', 10, 60) \\g /dev/null
update public.trades set expires_at = now() + interval '1 day' where id = :'id'`, { id: sold, u: me.uid, c: mine })
  await open(page, `/trades/${sold}`)
  const alert = page.locator('main').getByRole('alert')
  await expect(alert).toHaveText(`${title} est en vente au marché et tu n'en as plus d'autre copie : l'échange échouera s'il est accepté.`)

  await open(page, `/trades/${proposeTrade(other, me, [theirs[1], kept])}`)
  await expect(page.locator('main').getByRole('alert')).toHaveCount(0)
  await expect(page.locator('main')).toContainText('est verrouillée tant que cette offre est en attente')

  // Ma pile engagée partie hors de ma collection, une autre copie de la même carte en vente : la vente ne porte pas cette pile
  // (auctions.user_card_id), pas d'alerte.
  const card = makeCard(`Zz vente e2e ${randomUUID()}`, 'PC')
  cards.push(card)
  const promised = sql(`select id from wm.grant_copy(:'u', :'card', false)`, { u: me.uid, card })
  const twin = proposeTrade(other, me, [theirs[3], promised])
  sql(`update public.trades set expires_at = now() - interval '1 minute' where id = :'id';
select wm.create_auction(:'u', (wm.grant_copy(:'u', :'card', false)).id, 10, 60) \\g /dev/null
update public.user_cards set user_id = :'o' where id = :'c';
update public.trades set expires_at = now() + interval '1 day' where id = :'id'`, { id: twin, u: me.uid, card, c: promised, o: other.uid })
  await open(page, `/trades/${twin}`)
  await expect(page.locator('main')).toContainText('est verrouillée tant que cette offre est en attente')
  await expect(page.locator('main').getByRole('alert')).toHaveCount(0)

  await open(page, `/trades/${proposeTrade(me, other, [theirs[2]], { iwb: 60 })}`)
  await expect(page.getByRole('region', { name: 'Contenu de l\'offre' })).toContainText(`Tes 60 W ne sont pas mis de côté : ils sont revérifiés quand ${other.username} accepte.`)
  await expect(page.locator('main')).not.toContainText('verrouillée')
})

test('O5 : vraies cartes (image, catégorie, ATK, DEF) au face-à-face et dans la liste, avatars des deux joueurs ; « Tu en as N » sous mes cartes seulement, mes ventes en cours dites, ma seule copie dite', async ({ page, login }) => {
  const me = await login({ balance: 1000, humanVerified: true })
  trash.push(me.uid)
  const other = player({ balance: 1000 })
  befriend(me, other)
  // Images en data: (aucune requête vers Commons) ; un avatar par joueur, distincts.
  const IMG = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
  const avatar = (n: string) => `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' id='${n}'/%3E`
  sql(`update public.profiles set avatar_url = case when id = :'me' then :'a' else :'b' end where id in (:'me', :'o')`,
    { me: me.uid, o: other.uid, a: avatar('moi'), b: avatar('ami') })
  const [theirTitle, myTitle] = [`Zz O5 ami ${randomUUID()}`, `Zz O5 moi ${randomUUID()}`]
  const [theirCard, myCard] = [makeCard(theirTitle, 'R'), makeCard(myTitle)]
  cards.push(theirCard, myCard)
  sql(`update public.cards set image_url = :'img' where id in (:'a', :'b')`, { img: IMG, a: theirCard, b: myCard })
  const grant = (u: User, card: string) => sql(`select id from wm.grant_copy(:'u', :'card', false)`, { u: u.uid, card })
  // Une copie de ma carte au marché avant l'offre (le verrou d'échange refuserait la vente après), puis deux piles : trois exemplaires.
  sql(`select wm.create_auction(:'u', (wm.grant_copy(:'u', :'card', false)).id, 10, 60) \\g /dev/null`, { u: me.uid, card: myCard })
  const mine = grant(me, myCard)
  grant(me, myCard)
  const received = proposeTrade(other, me, [grant(other, theirCard), mine])

  await open(page, `/trades/${received}`)
  const scene = page.getByRole('region', { name: 'Contenu de l\'offre' })
  await expect(scene.locator(`img[src="${avatar('ami')}"][alt=""]`)).toHaveCount(1)
  await expect(scene.locator(`img[src="${avatar('moi')}"][alt=""]`)).toHaveCount(1)
  // Aparté « Avec X » : l'avatar de l'autre joueur, lu avec l'échange.
  await expect(page.getByRole('region', { name: `Avec ${other.username}` }).locator(`img[src="${avatar('ami')}"][alt=""]`)).toHaveCount(1)
  for (const title of [theirTitle, myTitle]) {
    const card = scene.locator('div[class*="glow-"]').filter({ has: page.getByRole('heading', { name: title }) })
    await expect(card.locator(`img[src="${IMG}"]`)).toBeVisible()
    await expect(card).toContainText('Essai')
    await expect(card.getByText('ATK', { exact: true })).toHaveCount(1)
    await expect(card.getByText('DEF', { exact: true })).toHaveCount(1)
    await expect(card.getByText(/inconnue$/)).toHaveCount(0)
  }
  await expect(scene.getByText('Tu en as 3, dont 1 en vente', { exact: true })).toBeVisible()
  await expect(scene.getByText(/^Tu (en as|n'en as plus)/)).toHaveCount(1)

  // Liste : l'avatar de l'initiateur, les vignettes à l'image de leur carte.
  await open(page)
  const offer = offers(page).filter({ hasText: theirTitle })
  await expect(offer.locator(`img[src="${avatar('ami')}"][alt=""]`)).toHaveCount(1)
  await expect(offer.locator(`span[role="img"] img[src="${IMG}"]`)).toHaveCount(2)

  // Offre envoyée : ma seule copie (une PC du catalogue d'essai) est dite ; la carte de l'ami n'a pas de compte.
  await open(page, `/trades/${proposeTrade(me, other, [giveCopies(me, 'PC', 1)[0], grant(other, theirCard)])}`)
  await expect(scene.getByText('Tu en as 1 : ta seule copie', { exact: true })).toBeVisible()
  await expect(scene.getByText(/^Tu (en as|n'en as plus)/)).toHaveCount(1)
  // Close, l'offre ne dit plus mes exemplaires.
  tradeAction(other, received, 'cancel')
  await open(page, `/trades/${received}`)
  await expect(status(page)).toHaveText('Annulé')
  await expect(scene.getByText(/^Tu (en as|n'en as plus)/)).toHaveCount(0)
})

test('/trades/<uuid inconnu> : « Échange introuvable » et « Retour aux échanges »', async ({ page, login }) => {
  trash.push((await login()).uid)
  await open(page, `/trades/${randomUUID()}`)
  await expect(page.locator('main h1')).toHaveText('Échange introuvable')
  await expect(page.getByRole('link', { name: 'Retour aux échanges' })).toHaveAttribute('href', '/trades')
})

test('lecture en échec puis « Réessayer » sur un échange introuvable : le focus sur « Retour aux échanges »', async ({ page, login }) => {
  trash.push((await login()).uid)
  const unknown = randomUUID()
  await routeOnce(page, `**/api/trades/${unknown}`, (r) => r.fulfill({ status: 500 }))
  await open(page, `/trades/${unknown}`)
  await expect(page.locator('main').getByRole('alert')).toHaveText('Impossible de charger cette page.')
  await page.getByRole('button', { name: 'Réessayer' }).click()
  await expect(page.locator('main h1')).toHaveText('Échange introuvable')
  await expect(page.getByRole('link', { name: 'Retour aux échanges' })).toBeFocused()
})

test('clavier : Tab jusqu\'à l\'offre, Entrée → détail ; Tab jusqu\'à « Accepter », Entrée → toast', async ({ page, login }) => {
  const { me, other, mine, theirs } = await friends(login)
  const id = proposeTrade(other, me, [theirs[0], mine[0]])
  await open(page)
  const offer = offerButton(page)
  for (let i = 0; i < 40 && !(await offer.evaluate((e) => e === document.activeElement)); i++) await page.keyboard.press('Tab')
  await expect(offer).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(`/trades/${id}`)
  await page.locator('main [data-ready]').filter({ visible: true }).waitFor()
  const accept = page.getByRole('button', { name: 'Accepter' })
  for (let i = 0; i < 40 && !(await accept.evaluate((e) => e === document.activeElement)); i++) await page.keyboard.press('Tab')
  await expect(accept).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(toasts(page)).toContainText('Échange accepté.')
})

test('lecture en échec : « Impossible de charger cette page. » et « Réessayer », qui rend les onglets ; un 200 illisible ou sans `trades` de même', async ({ page, login }) => {
  trash.push((await login()).uid)
  await routeOnce(page, '**/api/trades', (r) => r.fulfill({ status: 500 }))
  await open(page)
  await expect(page.locator('main').getByRole('alert')).toHaveText('Impossible de charger cette page.')
  await expect(page.getByRole('tablist')).toHaveCount(0)
  await page.getByRole('button', { name: 'Réessayer' }).click()
  await expect(page.getByRole('tab')).toHaveText(NO_TRADES)
  // « Réessayer » disparu sous le focus : l'état vide le prend.
  await expect(emptyAll(page)).toBeFocused()

  // 200 au corps illisible (portail captif, connexion coupée après les en-têtes) : api() rend null, une lecture en échec comme une autre.
  await routeOnce(page, '**/api/trades', (r) => r.fulfill({ status: 200, body: 'x' }))
  await open(page)
  await expect(page.locator('main').getByRole('alert')).toHaveText('Impossible de charger cette page.')
  await page.getByRole('button', { name: 'Réessayer' }).click()
  await expect(page.getByRole('tab')).toHaveText(NO_TRADES)

  // 200 en JSON sans `trades` : de même, jamais une erreur au rendu.
  await routeOnce(page, '**/api/trades', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }))
  await open(page)
  await expect(page.locator('main').getByRole('alert')).toHaveText('Impossible de charger cette page.')
  await page.getByRole('button', { name: 'Réessayer' }).click()
  await expect(page.getByRole('tab')).toHaveText(NO_TRADES)
})

test('lecture en échec, « Réessayer » focalisé, puis le poll réussit : les onglets, le focus sur l\'état vide', async ({ page, login }) => {
  trash.push((await login()).uid)
  await routeOnce(page, '**/api/trades', (r) => r.fulfill({ status: 500 }))
  await page.clock.install()
  await open(page)
  await page.getByRole('button', { name: 'Réessayer' }).focus()
  await page.clock.runFor(20_000)
  await expect(page.getByRole('tab')).toHaveText(NO_TRADES)
  await expect(emptyAll(page)).toBeFocused()
})

test('actions en ligne : « Accepter » puis « Refuser » depuis « Reçues » ; l\'offre part sous « Historique », le focus va à la suivante puis à l\'état vide ; compteurs relus', async ({ page, login }) => {
  const { me, other, mine, theirs } = await friends(login)
  proposeTrade(other, me, [theirs[0], mine[0]])
  const newer = proposeTrade(other, me, [theirs[1], mine[1]])
  await open(page)
  await expect(navTrades(page)).toHaveText('2')
  await expect(tab(page, 'Reçues')).toHaveText('Reçues 2 à traiter')
  // Plus récente d'abord.
  await offers(page).first().getByRole('button', { name: 'Accepter' }).click()
  await expect(toasts(page)).toContainText('Échange accepté.')
  await expect(offers(page)).toHaveCount(1)
  await expect(offerButton(page)).toBeFocused()
  expect(sql(`select status from public.trades where id = :'id'`, { id: newer })).toBe('accepted')
  await expect(tab(page, 'Reçues')).toHaveText('Reçues 1 à traiter')
  await expect(tab(page, 'Historique')).toHaveText('Historique 1')
  // useShop().reload() : le compteur Échanges de la coquille suit sans navigation.
  await expect(navTrades(page)).toHaveText('1')

  await offers(page).getByRole('button', { name: 'Refuser' }).focus()
  await page.keyboard.press('Enter')
  await expect(toasts(page)).toContainText('Échange refusé.')
  await expect(offers(page)).toHaveCount(0)
  await expect(emptyReceived(page)).toBeFocused()
  expect(await onBody(page)).toBe(false)
  await expect(navTrades(page)).toHaveCount(0)
  await expect(tab(page, 'Historique')).toHaveText('Historique 2')
})

test('actions en ligne : « Annuler » depuis « Envoyées » → « Échange annulé. », focus sur l\'état vide de l\'onglet', async ({ page, login }) => {
  const { me, other, mine, theirs } = await friends(login)
  const id = proposeTrade(me, other, [mine[0], theirs[0]])
  await open(page)
  await tab(page, 'Envoyées').click()
  await offers(page).getByRole('button', { name: 'Annuler' }).click()
  await expect(toasts(page)).toContainText('Échange annulé.')
  await expect(offers(page)).toHaveCount(0)
  await expect(page.getByRole('tabpanel').getByText('Aucune offre envoyée en attente.', { exact: true })).toBeFocused()
  expect(sql(`select status from public.trades where id = :'id'`, { id })).toBe('cancelled')
})

test('actions en ligne : accepté ailleurs entre la lecture et le clic → le refus en alerte, la liste relue, le focus jamais sur body', async ({ page, login }) => {
  const { me, other, mine, theirs } = await friends(login)
  const id = proposeTrade(other, me, [theirs[0], mine[0]])
  await page.clock.install()
  await open(page)
  await page.clock.pauseAt(Date.now() + 1_000)
  tradeAction(me, id, 'accept')
  await offers(page).getByRole('button', { name: 'Accepter' }).click()
  await expect(page.locator('main').getByRole('alert')).toHaveText('Cet échange n\'est plus en attente (déjà traité)')
  await expect(offers(page)).toHaveCount(0)
  await expect(emptyReceived(page)).toBeFocused()
  await tab(page, 'Historique').click()
  await expect(offers(page).locator('.text-green-400')).toHaveText('· Accepté')
})

test('actions en ligne, clé gardée (M4-8) : 503 après le passage au serveur, l\'incertitude dite ; la relance garde sa clé, puis l\'offre part', async ({ page, login }) => {
  const { me, other, mine, theirs } = await friends(login)
  const id = proposeTrade(other, me, [theirs[0], mine[0]])
  const keys: string[] = []
  page.on('request', (r) => { if (r.method() === 'PATCH') keys.push(r.headers()['idempotency-key'] ?? '') })
  await routeOnce(page, `**/api/trades/${id}`, async (r) => {
    await r.fetch()
    await r.fulfill({ status: 503, body: '' })
  }, (r) => r.request().method() === 'PATCH')
  await page.clock.install()
  await open(page)
  const accept = offers(page).getByRole('button', { name: 'Accepter' })
  await accept.click()
  await expect(page.locator('main').getByRole('alert')).toHaveText(UNSURE)
  await expect(accept).not.toHaveAttribute('aria-disabled', 'true')
  await accept.click()
  await expect(toasts(page)).toContainText('Échange accepté.')
  await expect(offers(page)).toHaveCount(0)
  await expect(page.locator('main').getByRole('alert')).toHaveCount(0)
  expect(keys).toHaveLength(2)
  expect(keys[1]).toBe(keys[0])
})

test('colonne « Proposer à un ami » : « Échanger avec X » vers la composition, « Voir mes 2 amis » ; lecture en échec (500, 200 illisible) puis « Réessayer », le focus sur son titre', async ({ page, login }) => {
  const { me, other } = await friends(login, 1)
  const second = player()
  befriend(me, second)
  for (const [label, reply] of FAILS) {
    await routeOnce(page, '**/api/friends', (r) => r.fulfill(reply))
    await open(page)
    const column = page.getByRole('region', { name: 'Proposer à un ami' })
    const failed = 'Tes amis n\'ont pas pu être chargés.'
    await expect(column.getByRole('alert'), label).toHaveText(failed)
    // La liste des échanges reste lue ; « Réessayer » de la colonne est décrit par son message.
    await expect(page.getByRole('tab'), label).toHaveText(NO_TRADES)
    const retry = column.getByRole('button', { name: 'Réessayer' })
    await expect(retry, label).toHaveAccessibleDescription(failed)
    await retry.click()
    for (const f of [other, second]) {
      await expect(column.getByRole('link', { name: `Échanger avec ${f.username}` }), label).toHaveAttribute('href', `/trades/new?with=${f.uid}`)
    }
    await expect(column.getByRole('link', { name: 'Voir mes 2 amis' }), label).toHaveAttribute('href', '/friends')
    await expect(column.getByRole('heading', { level: 2 }), label).toBeFocused()
    expect(await onBody(page), label).toBe(false)
  }
})

test('aucun échange : vide de la maquette (« Proposer un échange », « Voir mes amis ») sans le lien de l\'en-tête ; sans ami, la colonne le dit ; aide « Comment ça marche ? »', async ({ page, login }) => {
  trash.push((await login()).uid)
  await open(page)
  await expect(page.getByRole('tab')).toHaveText(NO_TRADES)
  await expect(emptyAll(page)).toBeVisible()
  const panel = page.getByRole('tabpanel')
  await expect(panel.getByRole('link', { name: 'Proposer un échange' })).toHaveAttribute('href', '/trades/new')
  await expect(panel.getByRole('link', { name: 'Voir mes amis' })).toHaveAttribute('href', '/friends')
  await expect(page.locator('main').getByRole('link', { name: 'Proposer un échange' })).toHaveCount(1)
  // Les autres onglets montrent le même vide.
  await tab(page, 'Historique').click()
  await expect(emptyAll(page)).toBeVisible()
  const column = page.getByRole('region', { name: 'Proposer à un ami' })
  await expect(column).toContainText('Ajoute d\'abord quelqu\'un en ami pour lui proposer un échange.')
  await expect(column.getByRole('link', { name: 'Voir mes amis' })).toHaveAttribute('href', '/friends')

  await page.getByRole('button', { name: 'Comment ça marche ?' }).click()
  const help = page.getByRole('dialog', { name: 'Comment ça marche ?' })
  await expect(help.getByRole('listitem')).toHaveCount(6)
  await expect(help).toContainText('Entre amis seulement.')
  // Règle du serveur (1720_wm_trade_create.sql) : au moins une carte, pas un échange de wikibidous seuls.
  await expect(help).toContainText('Au moins une carte dans l\'échange, au plus 100 cartes et 10 000 W par côté.')
  await expect(help).toContainText('écris à ton ami avec « Message à… »')
  await help.getByRole('button', { name: 'Compris' }).click()
  await expect(page.getByRole('button', { name: 'Comment ça marche ?' })).toBeFocused()
})

test('une offre en attente : le lien « Proposer un échange » de l\'en-tête, vers la composition', async ({ page, login }) => {
  const { me, other, mine, theirs } = await friends(login, 1)
  proposeTrade(me, other, [mine[0], theirs[0]])
  await open(page)
  await expect(page.locator('main').getByRole('link', { name: 'Proposer un échange' })).toHaveAttribute('href', '/trades/new')
})

test('360 px, initiateur au pseudo de 24 caractères et carte au titre long : aucun défilement horizontal ; cibles ≥ 44 px', async ({ page, login }) => {
  const long = player({ username: `w${randomUUID().replaceAll('-', '').slice(0, 23)}`, balance: 10_000 })
  expect(long.username).toHaveLength(24)
  const { me, other, mine } = await friends(login, 1, long)
  const t = `Zz échange e2e ${randomUUID()}${randomUUID()}`.replaceAll('-', '')
  const card = makeCard(t, 'SR')
  cards.push(card)
  const copy = sql(`select id from wm.grant_copy(:'u', :'card', false)`, { u: other.uid, card })
  const id = proposeTrade(other, me, [copy, mine[0]], { iwb: 10_000 })
  await page.setViewportSize({ width: 360, height: 800 })
  const big = async (targets: ReturnType<Page['locator']>, n: number) => {
    await expect(targets).toHaveCount(n)
    for (const target of await targets.all()) {
      const box = (await target.boundingBox())!
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
    }
  }
  await open(page)
  await expect(offers(page)).toContainText(`De ${long.username}`)
  await expect(offers(page).locator(`span[title="${t}"]`)).toHaveText(`SR · ${t.slice(0, 20)}…`)
  await noSideScroll(page)
  // Onglets, bouton de l'offre et ses actions en ligne (Accepter, Refuser, Contre-offre, Message).
  await big(page.getByRole('tab').or(offerButton(page)).or(inline(offers(page))), 8)

  await open(page, `/trades/${id}`)
  await expect(page.locator('main')).toContainText(`De ${long.username} à ${me.username}`)
  await noSideScroll(page)
  await big(actions(page), 3)
  // Flèche à 0,7 × la largeur de la carte depuis son haut (comme au bureau), calée sur la grille et non sur les marges de la coquille.
  const scene = page.getByRole('region', { name: 'Contenu de l\'offre' })
  const face = (await scene.locator('div[class*="glow-"]').first().boundingBox())!
  const arrow = (await scene.locator('svg.lucide-arrow-left-right').boundingBox())!
  expect(Math.abs(arrow.y + arrow.height / 2 - (face.y + 0.7 * face.width))).toBeLessThan(1)
})


// Composer /trades/new (P18, M6c : M echange?etat=proposer) : ses cartes (« Tu demandes », celles de l'ami, des C) puis les miennes
// (« Tu offres », des PC), comme la maquette ; une case par copie (la tuile entière, PickBox), « Donner X » chez moi, « Demander X » chez
// l'ami ; le pas à pas « Quantité de X » sur une pile cochée de plusieurs exemplaires. Sélecteurs bornés à leur panneau.
const offerPanel = (page: Page) => page.getByRole('region', { name: /^Tu offres/ })
const askPanel = (page: Page) => page.getByRole('region', { name: /^Tu demandes/ })
const give = (page: Page, copy: string) => offerPanel(page).getByRole('checkbox', { name: `Donner ${titleOf(copy)}`, exact: true })
const take = (page: Page, copy: string) => askPanel(page).getByRole('checkbox', { name: `Demander ${titleOf(copy)}`, exact: true })
const qty = (panel: Locator, copy: string) => panel.getByRole('group', { name: `Quantité de ${titleOf(copy)}`, exact: true })
const posts = (r: Request) => r.method() === 'POST' && new URL(r.url()).pathname === '/api/trades'
const TRADE_URL = /\/trades\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const UNSURE_SEND = 'L\'envoi n\'a pas été confirmé : l\'échange a peut-être été proposé. Réessaie, il ne sera pas créé deux fois.'
const FRIEND_PICKER = 'Ami à qui proposer l\'échange'
// La tuile d'une copie dans son panneau (le `has` est relatif à la tuile) : la case de la carte, le pas à pas et les marques dessous.
const tile = (panel: Locator, copy: string) =>
  panel.getByRole('listitem').filter({ has: panel.page().getByRole('checkbox', { name: new RegExp(` ${titleOf(copy).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) })
const LOCKED = 'Déjà dans un échange'
// Première requête de `url` qui vérifie `when`, retenue jusqu'à release() ; `arrived` se résout à son arrivée.
async function holdOnce(page: Page, url: Parameters<Page['route']>[0], when: (r: Route) => boolean = () => true) {
  let release = () => {}
  const held = new Promise<void>((r) => { release = r })
  let seen = () => {}
  const arrived = new Promise<void>((r) => { seen = r })
  await routeOnce(page, url, async (route) => {
    seen()
    await held
    await route.fallback()
  }, when)
  return { release, arrived }
}
async function tabTo(page: Page, target: Locator) {
  for (let i = 0; i < 80 && !(await target.evaluate((e) => e === document.activeElement)); i++) await page.keyboard.press('Tab')
  await expect(target).toBeFocused()
}

test('composer au clavier : ses cartes puis les miennes (M) ; une case de chaque côté, 10 wikibidous offerts, « Proposer l\'échange » → POST à 2 éléments et l\'en-tête du fuseau, détail, toast', async ({ page, login }) => {
  const { me, other, mine, theirs } = await friends(login)
  await open(page, `/trades/new?with=${other.uid}`)
  await expect(page.locator('main h1')).toHaveText('Nouvel échange')
  await expect(page.locator('main')).toContainText(`Échange avec ${other.username}`)
  await expect(page.getByRole('combobox', { name: FRIEND_PICKER })).toHaveValue(other.uid)
  await expect(page.getByRole('link', { name: 'Retour aux échanges' })).toHaveAttribute('href', '/trades')
  await expect(offerPanel(page).getByRole('heading', { level: 2 })).toHaveText('Tu offres (0/100)')
  await expect(askPanel(page).getByRole('heading', { level: 2 })).toHaveText('Tu demandes (0/100)')
  await tabTo(page, take(page, theirs[1]))
  await page.keyboard.press('Space')
  await tabTo(page, page.getByLabel('Wikibidous offerts'))
  await page.keyboard.type('10')
  await tabTo(page, give(page, mine[2]))
  await page.keyboard.press('Space')
  // Récapitulatif collé en bas (M .recap) : ce que chacun donne.
  const recap = page.getByRole('region', { name: 'Récapitulatif' })
  await expect(recap).toContainText(`${other.username} te donne`)
  await expect(recap).toContainText('1 carte + 10 W')
  const posted = page.waitForRequest(posts)
  await tabTo(page, page.getByRole('button', { name: 'Proposer l\'échange' }))
  await page.keyboard.press('Enter')
  const req = await posted
  const body = req.postDataJSON()
  expect(body.items).toEqual([
    { user_card_id: mine[2], card_id: sql(`select card_id from public.user_cards where id = :'c'`, { c: mine[2] }), offered_by: me.uid },
    { user_card_id: theirs[1], card_id: sql(`select card_id from public.user_cards where id = :'c'`, { c: theirs[1] }), offered_by: other.uid },
  ])
  expect([body.recipient_id, body.initiator_wikibidous, body.recipient_wikibidous]).toEqual([other.uid, 10, 0])
  expect(body).not.toHaveProperty('parent_trade_id')
  expect(req.headers()['x-wiki-calendar-tz']).toBeTruthy()
  await expect(page).toHaveURL(TRADE_URL)
  await expect(toasts(page)).toContainText(`Échange proposé à ${other.username}.`)
})

test('pas à pas : une pile de 3 cochée → 1 ; « Un de plus » jusqu\'à 3, inactif au-delà ; « Un de moins » → 2 ; tapé : 3, borné à la pile, vide → 1 ; une pile d\'un exemplaire sans pas à pas ; décochée → 0', async ({ page, login }) => {
  const { other, mine } = await friends(login, 2)
  sql(`update public.user_cards set count = 3 where id = :'c'`, { c: mine[0] })
  await open(page, `/trades/new?with=${other.uid}`)
  const heading = offerPanel(page).getByRole('heading', { level: 2 })
  await expect(tile(offerPanel(page), mine[0])).toContainText('x3')
  await expect(qty(offerPanel(page), mine[0])).toHaveCount(0)
  await give(page, mine[0]).check()
  await expect(heading).toHaveText('Tu offres (1/100)')
  const steps = qty(offerPanel(page), mine[0])
  const less = steps.getByRole('button', { name: 'Un de moins' })
  const more = steps.getByRole('button', { name: 'Un de plus' })
  await expect(less).toHaveAttribute('aria-disabled', 'true')
  await more.click()
  await more.click()
  await expect(heading).toHaveText('Tu offres (3/100)')
  // L'effet des deux boutons, annoncé.
  await expect(steps.getByRole('status')).toHaveText('3 / 3')
  const typed = steps.getByRole('textbox', { name: 'Exemplaires, 3 au plus' })
  await expect(typed).toHaveValue('3')
  await expect(more).toHaveAttribute('aria-disabled', 'true')
  // Inactif : Playwright n'y clique pas (aria-disabled), le clavier si (il garde le focus).
  await expect(more).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(heading).toHaveText('Tu offres (3/100)')
  await less.click()
  await expect(heading).toHaveText('Tu offres (2/100)')
  // Au clavier, sans 59 clics pour 60 exemplaires : la saisie remplace la valeur, le compte suit chaque frappe, 45 est ramené à 3.
  await typed.focus()
  // « 0 » n'est pas gardé : le champ montre l'exemplaire qui reste offert.
  await page.keyboard.type('0')
  await expect(typed).toHaveValue('1')
  await expect(heading).toHaveText('Tu offres (1/100)')
  await typed.fill('1')
  await page.keyboard.press('Backspace')
  await expect(typed).toHaveValue('')
  await page.keyboard.type('45')
  await expect(heading).toHaveText('Tu offres (3/100)')
  await expect(typed).toHaveValue('45')
  await page.keyboard.press('Tab')
  await expect(more).toBeFocused()
  await expect(typed).toHaveValue('3')
  await typed.fill('2')
  await expect(heading).toHaveText('Tu offres (2/100)')
  // À la souris : le premier clic sélectionne tout ; un appui relâché hors du champ n'empêche pas le clic suivant de placer le curseur.
  const selected = () => typed.evaluate((el: HTMLInputElement) => el.selectionEnd! - el.selectionStart!)
  await more.focus()
  await typed.click()
  expect(await selected()).toBe(1)
  await more.focus()
  await typed.hover()
  await page.mouse.down()
  await more.hover()
  await page.mouse.up()
  await typed.click()
  expect(await selected()).toBe(0)
  await give(page, mine[1]).check()
  await expect(qty(offerPanel(page), mine[1])).toHaveCount(0)
  await expect(heading).toHaveText('Tu offres (3/100)')
  await give(page, mine[0]).uncheck()
  await expect(steps).toHaveCount(0)
  await expect(heading).toHaveText('Tu offres (1/100)')
})

test('sans carte : « Proposer l\'échange » en aria-disabled, décrit par la règle, Entrée n\'envoie rien ; une carte choisie, Entrée → un POST', async ({ page, login }) => {
  const { other, mine } = await friends(login, 1)
  await open(page, `/trades/new?with=${other.uid}`)
  await page.getByLabel('Wikibidous offerts').fill('5')
  const send = page.getByRole('button', { name: 'Proposer l\'échange' })
  await expect(send).toHaveAttribute('aria-disabled', 'true')
  await expect(send).toHaveAccessibleDescription('Ajoute au moins une carte.')
  await send.focus()
  // Une absence ne se prouve qu'avec une borne (settings.spec.ts) : un envoi partirait aussitôt après Entrée.
  const sent = page.waitForRequest(posts, { timeout: 2000 }).catch(() => null)
  await page.keyboard.press('Enter')
  expect(await sent).toBeNull()
  await give(page, mine[0]).check()
  await expect(send).not.toHaveAttribute('aria-disabled', 'true')
  const witness = page.waitForRequest(posts)
  await send.focus()
  await page.keyboard.press('Enter')
  await witness
  await expect(page).toHaveURL(TRADE_URL)
})

test('verrou (M4-2) : ma copie déjà dans un échange en attente porte « Déjà dans un échange », qui décrit sa case, et reste choisissable', async ({ page, login }) => {
  const { me, other, mine, theirs } = await friends(login, 2)
  proposeTrade(me, other, [mine[0], theirs[0]])
  await open(page, `/trades/new?with=${other.uid}`)
  await expect(tile(offerPanel(page), mine[0])).toContainText(LOCKED)
  await expect(give(page, mine[0])).toHaveAccessibleDescription(LOCKED)
  await expect(tile(offerPanel(page), mine[1])).not.toContainText(LOCKED)
  await give(page, mine[0]).check()
  await expect(offerPanel(page).getByRole('heading', { level: 2 })).toHaveText('Tu offres (1/100)')
  await page.getByRole('button', { name: 'Proposer l\'échange' }).click()
  await expect(page).toHaveURL(TRADE_URL)
})

test('liste de souhaits : une carte de l\'ami que je souhaite porte « Dans ta liste de souhaits » ; les autres non', async ({ page, login }) => {
  const { me, other, theirs } = await friends(login, 2)
  sql(`insert into public.wishlist_items (user_id, card_id) select :'me', card_id from public.user_cards where id = :'c'`, { me: me.uid, c: theirs[1] })
  await open(page, `/trades/new?with=${other.uid}`)
  await expect(tile(askPanel(page), theirs[1])).toContainText('Dans ta liste de souhaits')
  await expect(take(page, theirs[1])).toHaveAccessibleDescription('Dans ta liste de souhaits')
  await expect(tile(askPanel(page), theirs[0])).not.toContainText('Dans ta liste de souhaits')
})

test('rappel du solde : « 1 000 W disponibles » décrit « Wikibidous offerts » ; après un achat à la boutique (retour de Checkout), « 3 500 W disponibles », la composition gardée', async ({ page, login }) => {
  const { me, other, mine } = await friends(login, 1)
  const session = `cs_test_bench_${randomUUID().replaceAll('-', '')}`
  await open(page, `/trades/new?with=${other.uid}&shop=success&session=${session}`)
  const wb = page.getByLabel('Wikibidous offerts')
  await expect(wb).toHaveAccessibleDescription(/^1\s000\sW disponibles$/)
  await give(page, mine[0]).check()
  credit(me.uid, session)
  await expect(toasts(page)).toContainText('2 500 wikibidous crédités.')
  await expect(wb).toHaveAccessibleDescription(/^3\s500\sW disponibles$/)
  await expect(give(page, mine[0])).toBeChecked()
  await expect(page).toHaveURL(`/trades/new?with=${other.uid}`)
})

test('contre-offre : cases et WB inversés, préremplis ; bandeau « En réponse à l\'offre de X » et « Voir son offre », ami figé ; copie du parent sans « Déjà dans un échange », celle d\'un autre échange marquée ; « Envoyer la contre-offre » → l\'enfant, toast ; le parent « Contre-offre » ; rouvert → « déjà traité »', async ({ page, login }) => {
  const { me, other, mine, theirs } = await friends(login)
  const parent = proposeTrade(other, me, [theirs[0], mine[0]], { iwb: 300 })
  proposeTrade(me, other, [mine[1], theirs[2]])
  const path = `/trades/new?with=${other.uid}&parent=${parent}`
  await open(page, path)
  await expect(page.locator('main h1')).toHaveText('Contre-offre')
  await expect(page.locator('main')).toContainText(`Échange avec ${other.username}`)
  await expect(page.locator('main')).toContainText(`En réponse à l'offre de ${other.username}`)
  await expect(page.getByRole('link', { name: 'Voir son offre' })).toHaveAttribute('href', `/trades/${parent}`)
  await expect(page.getByRole('combobox', { name: FRIEND_PICKER })).toHaveCount(0)
  await expect(give(page, mine[0])).toBeChecked()
  await expect(give(page, mine[1])).not.toBeChecked()
  await expect(take(page, theirs[0])).toBeChecked()
  // La contre-offre clôt son parent : sa copie n'est pas engagée ailleurs ; celle d'un autre échange en attente, si.
  await expect(tile(offerPanel(page), mine[0])).not.toContainText(LOCKED)
  await expect(tile(offerPanel(page), mine[1])).toContainText(LOCKED)
  await expect(page.getByLabel('Wikibidous offerts')).toHaveValue('')
  await expect(page.getByLabel('Wikibidous demandés')).toHaveValue('300')
  await expect(offerPanel(page).getByRole('heading', { level: 2 })).toHaveText('Tu offres (1/100)')
  await expect(askPanel(page).getByRole('heading', { level: 2 })).toHaveText('Tu demandes (1/100)')
  const posted = page.waitForRequest(posts)
  await page.getByRole('button', { name: 'Envoyer la contre-offre' }).click()
  const body = (await posted).postDataJSON()
  expect([body.recipient_id, body.parent_trade_id, body.initiator_wikibidous, body.recipient_wikibidous]).toEqual([other.uid, parent, 0, 300])
  await expect(page).toHaveURL(TRADE_URL)
  const child = new URL(page.url()).pathname.split('/')[2]
  expect(sql(`select parent_trade_id from public.trades where id = :'child'`, { child })).toBe(parent)
  await expect(toasts(page)).toContainText('Contre-offre envoyée.')
  await open(page, `/trades/${parent}`)
  await expect(status(page)).toHaveText('Contre-offre')
  await open(page, path)
  await expect(page.locator('main')).toContainText('Cet échange n\'est plus en attente (déjà traité)')
  await expect(page.getByRole('button', { name: 'Envoyer la contre-offre' })).toHaveCount(0)
})

test('contre-offre hors de la première page : la copie demandée sort en 13e, listée sous « Tu offres » ; le POST porte un card_id uuid par élément', async ({ page, login }) => {
  const me = await login({ balance: 1000 })
  trash.push(me.uid)
  const other = player({ balance: 1000 })
  befriend(me, other)
  giveCopies(me, 'C', 13)
  const theirs = giveCopies(other, 'PC', 1)
  // Ordre de wm.my_collection (tri par défaut) : la 13e est en page 2 (12 par page, M).
  const far = sql(`select id from public.user_cards where user_id = :'me' order by snapshot_rarity desc, obtained_at desc, id offset 12 limit 1`, { me: me.uid })
  const parent = proposeTrade(other, me, [theirs[0], far])
  await open(page, `/trades/new?with=${other.uid}&parent=${parent}`)
  const offer = offerPanel(page)
  await expect(offer.getByRole('checkbox')).toHaveCount(12)
  await expect(give(page, far)).toHaveCount(0)
  await expect(offer.getByRole('list', { name: 'Tes choix' })).toContainText(titleOf(far))
  await expect(offer.getByRole('heading', { level: 2 })).toHaveText('Tu offres (1/100)')
  const posted = page.waitForRequest(posts)
  await page.getByRole('button', { name: 'Envoyer la contre-offre' }).click()
  const { items } = (await posted).postDataJSON() as { items: { user_card_id: string; card_id: string }[] }
  expect(items.map((i) => i.user_card_id).sort()).toEqual([far, theirs[0]].sort())
  for (const i of items) expect(i.card_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
  await expect(page).toHaveURL(TRADE_URL)
})

test('contre-offre : le parent demandait 2 unités d\'une pile qui n\'en a plus qu\'une → ramené à 1 dès que la copie s\'affiche, sans pas à pas, et le POST en porte une', async ({ page, login }) => {
  const { me, other, mine, theirs } = await friends(login, 1)
  sql(`update public.user_cards set count = 2 where id = :'c'`, { c: mine[0] })
  const unit = `jsonb_build_object('user_card_id', id, 'card_id', card_id, 'offered_by', user_id)`
  const parent = sql(`select wm.create_trade(:'a', :'b', jsonb_build_array(x, x, y)) ->> 'id'
from (select ${unit} x from public.user_cards where id = :'m') a, (select ${unit} y from public.user_cards where id = :'t') b`,
  { a: other.uid, b: me.uid, m: mine[0], t: theirs[0] })
  sql(`update public.user_cards set count = 1 where id = :'c'`, { c: mine[0] })
  await open(page, `/trades/new?with=${other.uid}&parent=${parent}`)
  await expect(give(page, mine[0])).toBeChecked()
  await expect(qty(offerPanel(page), mine[0])).toHaveCount(0)
  await expect(offerPanel(page).getByRole('heading', { level: 2 })).toHaveText('Tu offres (1/100)')
  const posted = page.waitForRequest(posts)
  await page.getByRole('button', { name: 'Envoyer la contre-offre' }).click()
  const { items } = (await posted).postDataJSON() as { items: { user_card_id: string }[] }
  expect(items.filter((i) => i.user_card_id === mine[0])).toHaveLength(1)
  await expect(page).toHaveURL(TRADE_URL)
})

test('pages (E15) et filtre : « Suivant » → la page 2 (12 par page), le choix de la page 1 gardé, « Suivant » inactif et focalisé ; « Précédent » ; un filtre revient en page 1 et garde le choix qu\'il cache ; case de l\'ancienne liste focalisée pendant sa lecture → le focus au filtre ; « Retirer »', async ({ page, login }) => {
  const me = await login({ balance: 1000 })
  trash.push(me.uid)
  const other = player()
  befriend(me, other)
  const mine = giveCopies(me, 'C', 13)
  giveCopies(other, 'PC', 1)
  await open(page, `/trades/new?with=${other.uid}`)
  const offer = offerPanel(page)
  await expect(offer.getByRole('checkbox')).toHaveCount(12)
  await expect(offer.getByRole('button', { name: 'Charger la suite' })).toHaveCount(0)
  await offer.getByRole('checkbox').first().check()
  const pager = offer.getByRole('navigation', { name: 'Pagination' })
  await expect(pager).toContainText('Page 1 / 2')
  const next = pager.getByRole('button', { name: 'Suivant' })
  await next.focus()
  await page.keyboard.press('Enter')
  await expect(offer.getByRole('checkbox')).toHaveCount(1)
  await expect(pager).toContainText('Page 2 / 2')
  await expect(next).toHaveAttribute('aria-disabled', 'true')
  await expect(next).toBeFocused()
  await expect(offer.getByRole('heading', { level: 2 })).toHaveText('Tu offres (1/100)')
  await pager.getByRole('button', { name: 'Précédent' }).click()
  await expect(offer.getByRole('checkbox')).toHaveCount(12)
  await expect(offer.getByRole('checkbox').first()).toBeChecked()
  // Le filtre garde une autre copie que celle choisie ; un titre du catalogue d'essai se termine par un numéro unique (contract/spec/collection.ts).
  const picked = (await offer.getByRole('checkbox').first().getAttribute('aria-label'))!.replace('Donner ', '')
  const kept = titleOf(mine[0]) === picked ? mine[1] : mine[0]
  const filter = offer.getByRole('searchbox', { name: 'Filtrer mes cartes' })
  const { release, arrived } = await holdOnce(page, (url) => url.pathname === '/api/my-collection' && url.searchParams.has('q'))
  await filter.fill(titleOf(kept).slice(-4))
  await filter.press('Enter')
  await arrived
  // Pendant la lecture, une case de l'ancienne liste (pas celle que le filtre garde) prend le focus ; elle disparaît avec elle.
  await offer.getByRole('checkbox').and(page.locator(`:not([aria-label=${JSON.stringify(`Donner ${titleOf(kept)}`)}])`)).nth(1).focus()
  release()
  await expect(offer.getByRole('checkbox')).toHaveCount(1)
  await expect(filter).toBeFocused()
  await expect(give(page, kept)).toBeVisible()
  await expect(pager).toHaveCount(0)
  await expect(offer.getByRole('heading', { level: 2 })).toHaveText('Tu offres (1/100)')
  const choices = offer.getByRole('list', { name: 'Tes choix' })
  await expect(choices.getByRole('listitem')).toHaveCount(1)
  await expect(choices).toContainText(`${picked} ×1`)
  await choices.getByRole('button', { name: 'Retirer' }).click()
  await expect(offer.getByRole('heading', { level: 2 })).toHaveText('Tu offres (0/100)')
  await expect(choices).toHaveCount(0)
  expect(await onBody(page)).toBe(false)
})

test('réaffichage par Activity : le choix d\'avant reste ; un filtre posé pendant la relecture du retour n\'est pas défait par elle', async ({ page, login }) => {
  const { other, mine } = await friends(login, 3)
  const path = `/trades/new?with=${other.uid}`
  await open(page, path)
  await give(page, mine[1]).check()
  const nav = page.locator('nav a[href="/pulls"]').first()
  await hydrated(nav)
  // Marqueur du document : un rechargement complet l'efface, et la page gardée par Activity avec lui.
  await page.evaluate(() => void Object.assign(window, { __spa: true }))
  await nav.click()
  await expect(page).toHaveURL('/pulls')
  // Relecture du retour : la page 1 de mes cartes, sans filtre, retenue jusqu'à release().
  const unfiltered = (url: URL) => url.pathname === '/api/my-collection' && !url.searchParams.has('owned_by') && !url.searchParams.has('q')
  const { release, arrived } = await holdOnce(page, unfiltered)
  await page.goBack()
  await expect(page).toHaveURL(path)
  expect(await page.evaluate(() => '__spa' in window), 'rechargement complet : la page n\'est plus celle gardée par Activity').toBe(true)
  await arrived
  await expect(offerPanel(page).getByRole('heading', { level: 2 })).toHaveText('Tu offres (1/100)')
  const filter = offerPanel(page).getByRole('searchbox', { name: 'Filtrer mes cartes' })
  await filter.fill(titleOf(mine[0]).slice(-4))
  await filter.press('Enter')
  await expect(offerPanel(page).getByRole('checkbox')).toHaveCount(1)
  const done = page.waitForResponse((r) => unfiltered(new URL(r.url())))
  release()
  await done
  // Le temps que la page applique la relecture si elle l'écrivait encore.
  await page.evaluate(() => new Promise((r) => setTimeout(r, 300)))
  await expect(offerPanel(page).getByRole('checkbox')).toHaveCount(1)
  await expect(give(page, mine[0])).toBeVisible()
  await expect(filter).toHaveValue(titleOf(mine[0]).slice(-4))
  await expect(offerPanel(page).getByRole('heading', { level: 2 })).toHaveText('Tu offres (1/100)')
})

test('lecture en échec : « Impossible de charger cette page. » et « Réessayer », qui rend le composer ; un 200 illisible de même', async ({ page, login }) => {
  const { other } = await friends(login, 1)
  const path = `/trades/new?with=${other.uid}`
  await routeOnce(page, '**/api/friends', (r) => r.fulfill({ status: 500 }))
  await open(page, path)
  await expect(page.locator('main').getByRole('alert')).toHaveText('Impossible de charger cette page.')
  await page.getByRole('button', { name: 'Réessayer' }).click()
  await expect(page.locator('main')).toContainText(`Échange avec ${other.username}`)
  // Le premier champ de recherche de la page : celui de ses cartes (M : ses cartes d'abord).
  await expect(askPanel(page).getByRole('searchbox', { name: 'Filtrer ses cartes' })).toBeFocused()

  await routeOnce(page, (url) => url.pathname === '/api/my-collection', (r) => r.fulfill({ status: 200, body: 'x' }))
  await open(page, path)
  await expect(page.locator('main').getByRole('alert')).toHaveText('Impossible de charger cette page.')
  await page.getByRole('button', { name: 'Réessayer' }).click()
  await expect(askPanel(page).getByRole('heading', { level: 2 })).toHaveText('Tu demandes (0/100)')
})

test('sans ?with : l\'ami se choisit dans la liste (« Choisis un ami »), aucun panneau avant ; un ami choisi → ?with, ses cartes et les miennes ; un autre ami → ses cartes, mes choix vidés', async ({ page, login }) => {
  const { me, other, mine, theirs } = await friends(login, 1)
  const second = player()
  befriend(me, second)
  const [hers] = giveCopies(second, 'R', 1)
  await open(page, '/trades/new')
  const picker = page.getByRole('combobox', { name: FRIEND_PICKER })
  await expect(picker).toHaveValue('')
  await expect(picker.getByRole('option')).toHaveCount(3)
  await expect(picker.getByRole('option').first()).toHaveText('Choisis un ami')
  await expect(offerPanel(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Proposer l\'échange' })).toHaveCount(0)
  await picker.selectOption(other.uid)
  await expect(page).toHaveURL(`/trades/new?with=${other.uid}`)
  await expect(page.locator('main')).toContainText(`Échange avec ${other.username}`)
  await expect(take(page, theirs[0])).toBeVisible()
  await give(page, mine[0]).check()
  await page.getByRole('combobox', { name: FRIEND_PICKER }).selectOption(second.uid)
  await expect(page).toHaveURL(`/trades/new?with=${second.uid}`)
  await expect(take(page, hers)).toBeVisible()
  await expect(take(page, theirs[0])).toHaveCount(0)
  await expect(give(page, mine[0])).not.toBeChecked()
  await expect(offerPanel(page).getByRole('heading', { level: 2 })).toHaveText('Tu offres (0/100)')
})

test('« Proposer un échange » sans rechargement (Activity garde /trades/new) : après une contre-offre, puis après un échange ordinaire, la liste des amis (« Choisis un ami »), ni l\'ancienne composition ni « déjà traité »', async ({ page, login }) => {
  const { me, other, mine, theirs } = await friends(login, 2)
  const parent = proposeTrade(other, me, [theirs[0], mine[0]])
  await open(page, `/trades/new?with=${other.uid}&parent=${parent}`)
  await page.getByRole('button', { name: 'Envoyer la contre-offre' }).click()
  await expect(page).toHaveURL(TRADE_URL)
  // Par les liens de l'app : le détail, la liste, puis la composition gardée (cachée) par Activity.
  const fresh = async () => {
    await page.getByRole('link', { name: 'Retour aux échanges' }).click()
    await expect(page).toHaveURL('/trades')
    await page.locator('main').getByRole('link', { name: 'Proposer un échange', exact: true }).click()
    await expect(page).toHaveURL('/trades/new')
    await expect(page.locator('main').getByRole('heading', { level: 1 })).toHaveText('Nouvel échange')
    await expect(page.getByRole('combobox', { name: FRIEND_PICKER })).toHaveValue('')
    await expect(page.locator('main').getByText('À qui proposer l\'échange\u202f?', { exact: true })).toBeVisible()
    await expect(page.locator('main').getByText('Cet échange n\'est plus en attente (déjà traité)').filter({ visible: true })).toHaveCount(0)
    await expect(page.locator('main').getByText(`Échange avec ${other.username}`).filter({ visible: true })).toHaveCount(0)
    await expect(offerPanel(page)).toHaveCount(0)
  }
  await fresh()
  await page.getByRole('combobox', { name: FRIEND_PICKER }).selectOption(other.uid)
  await take(page, theirs[1]).check()
  await page.getByRole('button', { name: 'Proposer l\'échange' }).click()
  await expect(page).toHaveURL(TRADE_URL)
  await fresh()
})

test('liste des amis au clavier : deux flèches sur la liste fermée → le premier puis le deuxième ami (?with), la liste garde le focus pendant que la composition remonte dessous', async ({ page, login }) => {
  const { me, other } = await friends(login, 1)
  const second = player()
  befriend(me, second)
  await open(page, '/trades/new')
  const picker = page.getByRole('combobox', { name: FRIEND_PICKER })
  const ids = await picker.locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value))
  expect([ids[0], ...ids.slice(1).sort()]).toEqual(['', ...[other.uid, second.uid].sort()])
  await picker.focus()
  await page.keyboard.press('ArrowDown')
  await expect(page).toHaveURL(`/trades/new?with=${ids[1]}`)
  await expect(picker).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(page).toHaveURL(`/trades/new?with=${ids[2]}`)
  await expect(picker).toHaveValue(ids[2])
  await expect(offerPanel(page)).toBeVisible()
  await expect(page.locator('main')).toContainText(`Échange avec ${ids[2] === other.uid ? other.username : second.username}`)
  await expect(picker).toBeFocused()
})

test('sans ?with et sans ami : « Vous devez être amis pour échanger » et « Amis »', async ({ page, login }) => {
  const me = await login()
  trash.push(me.uid)
  await open(page, '/trades/new')
  await expect(page.locator('main')).toContainText('Vous devez être amis pour échanger')
  await expect(page.locator('main').getByRole('link', { name: 'Amis', exact: true })).toHaveAttribute('href', '/friends')
  await expect(page.getByRole('combobox', { name: FRIEND_PICKER })).toHaveCount(0)
})

test('?with= d\'un non-ami → « Vous devez être amis pour échanger » et « Amis » ; parent dont `with` n\'est pas l\'initiateur, de même ; parent échu → « déjà traité »', async ({ page, login }) => {
  const { me, other, mine, theirs } = await friends(login, 2)
  const stranger = player()
  await open(page, `/trades/new?with=${stranger.uid}`)
  await expect(page.locator('main')).toContainText('Vous devez être amis pour échanger')
  await expect(page.locator('main').getByRole('link', { name: 'Amis', exact: true })).toHaveAttribute('href', '/friends')
  await expect(page.getByRole('button', { name: 'Proposer l\'échange' })).toHaveCount(0)

  // Mon propre échange : son initiateur, c'est moi.
  const mineOut = proposeTrade(me, other, [mine[0], theirs[0]])
  await open(page, `/trades/new?with=${other.uid}&parent=${mineOut}`)
  await expect(page.locator('main')).toContainText('Vous devez être amis pour échanger')

  const due = proposeTrade(other, me, [theirs[1], mine[1]])
  sql(`update public.trades set expires_at = now() - interval '1 minute' where id = :'due'`, { due })
  await open(page, `/trades/new?with=${other.uid}&parent=${due}`)
  await expect(page.locator('main')).toContainText('Cet échange n\'est plus en attente (déjà traité)')
  await expect(page.getByRole('button', { name: 'Envoyer la contre-offre' })).toHaveCount(0)
})

test('wikibidous : chiffres seuls, 5 au plus ; « 10 000 » collé (espace fine de formatInt) → 10000, « abc » collé sur 300 → 300, « 000 » après « 10 » → 10000 ; 10 001 → l\'alerte « Entre 0 et 10 000 wikibidous par côté »', async ({ page, login }) => {
  const { other, mine } = await friends(login, 1)
  await open(page, `/trades/new?with=${other.uid}`)
  const wb = page.getByLabel('Wikibidous offerts')
  await expect(wb).toHaveAttribute('maxlength', '5')
  await expect(wb).toHaveAttribute('inputmode', 'numeric')
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.evaluate(() => navigator.clipboard.writeText('10\u202f000'))
  await wb.focus()
  await page.keyboard.press('ControlOrMeta+V')
  await expect(wb).toHaveValue('10000')
  // Collage à la sélection : sans chiffre, rien ne change ; après « 10 », « 000 » complète le montant.
  await wb.fill('300')
  await page.evaluate(() => navigator.clipboard.writeText('abc'))
  await wb.press('ControlOrMeta+A')
  await page.keyboard.press('ControlOrMeta+V')
  await expect(wb).toHaveValue('300')
  await wb.fill('10')
  await wb.press('End')
  await page.evaluate(() => navigator.clipboard.writeText('000'))
  await page.keyboard.press('ControlOrMeta+V')
  await expect(wb).toHaveValue('10000')
  await wb.fill('')
  await wb.pressSequentially('1a00012')
  await expect(wb).toHaveValue('10001')
  await give(page, mine[0]).check()
  await page.getByRole('button', { name: 'Proposer l\'échange' }).click()
  await expect(page.locator('main').getByRole('alert')).toHaveText('Entre 0 et 10 000 wikibidous par côté')
  await expect(page).toHaveURL(/\/trades\/new\?/)
})

test('clé gardée (M4-8) : POST passé au serveur puis 503, l\'incertitude dite, effacée par une modification ; la relance du même corps garde sa clé et rejoue, un seul échange', async ({ page, login }) => {
  const { me, other, mine } = await friends(login, 1)
  const keys: string[] = []
  page.on('request', (r) => { if (posts(r)) keys.push(r.headers()['idempotency-key'] ?? '') })
  // Le POST atteint le serveur et s'y fait (puis rejoue sa réponse) ; sa réponse est remplacée par un 503.
  const lose = () => routeOnce(page, '**/api/trades', async (r) => {
    await r.fetch()
    await r.fulfill({ status: 503, body: '' })
  }, (r) => r.request().method() === 'POST')
  const alert = page.locator('main').getByRole('alert')
  await lose()
  await open(page, `/trades/new?with=${other.uid}`)
  const box = give(page, mine[0])
  await box.check()
  const send = page.getByRole('button', { name: 'Proposer l\'échange' })
  await send.click()
  await expect(alert).toHaveText(UNSURE_SEND)
  await expect(send).not.toHaveAttribute('aria-disabled', 'true')
  // Une modification fait un autre corps, donc une autre clé : la promesse « pas créé deux fois » ne tient plus, l'alerte part.
  await box.uncheck()
  await expect(alert).toHaveCount(0)
  // Revenu au même corps : la même intention, sa clé gardée ; la réponse rejouée est encore perdue.
  await box.check()
  await lose()
  await send.click()
  await expect(alert).toHaveText(UNSURE_SEND)
  await page.getByLabel('Wikibidous offerts').fill('5')
  await expect(alert).toHaveCount(0)
  await page.getByLabel('Wikibidous offerts').fill('')
  await send.click()
  await expect(page).toHaveURL(TRADE_URL)
  expect(keys).toHaveLength(3)
  expect(new Set(keys).size).toBe(1)
  expect(sql(`select count(*) from public.trades where initiator_id = :'me'`, { me: me.uid })).toBe('1')
})

test('réponse tardive de l\'envoi, le joueur déjà sur une autre page : le toast, sans l\'emmener vers l\'échange', async ({ page, login }) => {
  const { other, mine } = await friends(login, 1)
  const { release, arrived } = await holdOnce(page, '**/api/trades', (r) => r.request().method() === 'POST')
  await open(page, `/trades/new?with=${other.uid}`)
  await give(page, mine[0]).check()
  await page.getByRole('button', { name: 'Proposer l\'échange' }).click()
  await arrived
  await page.locator('nav.hidden a[href="/collection"]').click()
  await expect(page.locator('main h1').filter({ visible: true })).toHaveText('Collection')
  release()
  await expect(toasts(page)).toContainText(`Échange proposé à ${other.username}.`)
  await expect(page).toHaveURL(/\/collection/)
})

test('envoi en vol : case, pas à pas, « Retirer », wikibidous, filtre et liste des amis figés pendant le POST ; le 503 qui suit vaut pour le corps envoyé, la relance garde sa clé, un seul échange', async ({ page, login }) => {
  const { me, other, mine } = await friends(login, 1)
  const second = player()
  befriend(me, second)
  sql(`update public.user_cards set count = 2 where id = :'c'`, { c: mine[0] })
  const keys: string[] = []
  page.on('request', (r) => { if (posts(r)) keys.push(r.headers()['idempotency-key'] ?? '') })
  // Le POST passe au serveur et s'y fait ; sa réponse est retenue jusqu'à release(), puis remplacée par un 503.
  let release = () => {}
  const held = new Promise<void>((r) => { release = r })
  let seen = () => {}
  const arrived = new Promise<void>((r) => { seen = r })
  await routeOnce(page, '**/api/trades', async (r) => {
    await r.fetch()
    seen()
    await held
    await r.fulfill({ status: 503, body: '' })
  }, (r) => r.request().method() === 'POST')
  await open(page, `/trades/new?with=${other.uid}`)
  const box = give(page, mine[0])
  const more = qty(offerPanel(page), mine[0]).getByRole('button', { name: 'Un de plus' })
  const wb = page.getByLabel('Wikibidous offerts')
  await box.check()
  await wb.fill('5')
  await page.getByRole('button', { name: 'Proposer l\'échange' }).click()
  await arrived
  await expect(box).toHaveAttribute('aria-disabled', 'true')
  await expect(more).toHaveAttribute('aria-disabled', 'true')
  await expect(wb).toHaveAttribute('readonly', '')
  // Un autre ami remonterait la composition et perdrait l'issue de l'envoi : la liste reste sur le sien. Au clavier (selectOption refuse
  // les options d'une liste aria-disabled) : l'une des deux flèches mène à l'autre ami, quel que soit l'ordre.
  const picker = page.getByRole('combobox', { name: FRIEND_PICKER })
  await expect(picker).toHaveAttribute('aria-disabled', 'true')
  await picker.focus()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowUp')
  await expect(picker).toHaveValue(other.uid)
  await expect(page).toHaveURL(`/trades/new?with=${other.uid}`)
  // Au clavier : fill et check attendraient un champ modifiable.
  await box.focus()
  await page.keyboard.press('Space')
  await more.focus()
  await page.keyboard.press('Enter')
  await wb.focus()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type('7')
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.evaluate(() => navigator.clipboard.writeText('42'))
  await wb.focus()
  await page.keyboard.press('ControlOrMeta+V')
  await offerPanel(page).getByRole('list', { name: 'Tes choix' }).getByRole('button', { name: 'Retirer' }).focus()
  await page.keyboard.press('Enter')
  await expect(box).toBeChecked()
  await expect(wb).toHaveValue('5')
  await expect(offerPanel(page).getByRole('heading', { level: 2 })).toHaveText('Tu offres (1/100)')
  // Filtre envoyé pendant l'envoi : aucune lecture, qui bornerait un choix (une absence se prouve avec une borne).
  const filtered = page.waitForRequest((r) => new URL(r.url()).pathname === '/api/my-collection', { timeout: 1000 }).catch(() => null)
  await offerPanel(page).getByRole('searchbox', { name: 'Filtrer mes cartes' }).fill('zz')
  await page.keyboard.press('Enter')
  expect(await filtered).toBeNull()
  release()
  await expect(page.locator('main').getByRole('alert')).toHaveText(UNSURE_SEND)
  await expect(box).not.toHaveAttribute('aria-disabled', 'true')
  await page.getByRole('button', { name: 'Proposer l\'échange' }).click()
  await expect(page).toHaveURL(TRADE_URL)
  expect(keys).toHaveLength(2)
  expect(new Set(keys).size).toBe(1)
  expect(sql(`select count(*) from public.trades where initiator_id = :'me'`, { me: me.uid })).toBe('1')
})

test('composer à 360 px, ami au pseudo de 24 caractères et carte au titre long : un côté à la fois (onglets « Ses cartes », « Tes cartes ») ; aucun défilement horizontal ; champs, boutons et cases (la tuile entière) ≥ 44 px ; l\'envoi à l\'écran', async ({ page, login }) => {
  const long = player({ username: `w${randomUUID().replaceAll('-', '').slice(0, 23)}` })
  expect(long.username).toHaveLength(24)
  const { other } = await friends(login, 2, long)
  const t = `Zz échange e2e ${randomUUID()}${randomUUID()}`.replaceAll('-', '')
  const card = makeCard(t, 'SR')
  cards.push(card)
  sql(`select from wm.grant_copy(:'u', :'card', false)`, { u: other.uid, card })
  await page.setViewportSize({ width: 360, height: 800 })
  await open(page, `/trades/new?with=${other.uid}`)
  await expect(page.locator('main')).toContainText(`Échange avec ${long.username}`)
  const sides = page.getByRole('tablist', { name: 'Côté de l\'échange' })
  await expect(sides.getByRole('tab', { name: /^Ses cartes/ })).toHaveAttribute('aria-selected', 'true')
  await expect(offerPanel(page)).toBeHidden()
  await askPanel(page).getByRole('checkbox', { name: `Demander ${t}`, exact: true }).check()
  await expect(askPanel(page).getByRole('list', { name: 'Tes choix' })).toContainText(t)
  await expect(sides.getByRole('tab', { name: /^Ses cartes/ })).toHaveText('Ses cartes 1')
  await expect(page.getByRole('button', { name: 'Proposer l\'échange' })).toBeInViewport()
  const check = async () => {
    await noSideScroll(page)
    const targets = page.locator('main').locator('input:not([type=checkbox]), select, button, label:has(> span > input[type=checkbox])').filter({ visible: true })
    expect(await targets.count()).toBeGreaterThan(6)
    for (const target of await targets.all()) {
      const box = (await target.boundingBox())!
      expect(Math.min(box.width, box.height), await target.evaluate((e) => e.outerHTML.slice(0, 80))).toBeGreaterThanOrEqual(44)
    }
  }
  await check()
  await sides.getByRole('tab', { name: /^Tes cartes/ }).click()
  await expect(askPanel(page)).toBeHidden()
  await expect(offerPanel(page)).toBeVisible()
  await check()
})

test('aide « Comment ça marche ? » au téléphone : la feuille passe au-dessus du récapitulatif collé (ses règles se cliquent)', async ({ page, login }) => {
  const { other } = await friends(login, 1)
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, `/trades/new?with=${other.uid}`)
  await expect(page.getByRole('region', { name: 'Récapitulatif' })).toBeInViewport()
  await page.getByRole('button', { name: 'Comment ça marche ?', exact: true }).click()
  const help = page.getByRole('dialog', { name: 'Comment ça marche ?' })
  // Essai de clic : Playwright refuse un élément recouvert par un autre (ici, le récapitulatif collé, s'il passait devant).
  for (const rule of ['Cartes verrouillées.', 'Pas de message.']) await help.getByText(rule, { exact: true }).click({ trial: true, timeout: 3000 })
  await help.getByRole('button', { name: 'Compris' }).click()
  await expect(help).toHaveCount(0)
})
