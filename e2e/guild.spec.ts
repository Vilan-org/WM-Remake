import { randomUUID } from 'node:crypto'
import type { Page, Request } from '@playwright/test'
import type { GuildEntry } from '../components/guild/types.ts'
import {
  befriend, comeBack, cookieFor, expect, expectTargets, FAILS, giveCopies, hidePresence, longGuildName, longUsername, makeGuild, makePlayer,
  makePrivate, noSideScroll, routeOnce, seenAgo, sql, test, toasts, UNSURE,
} from './fixtures'

// Les workers partagent la base du banc : chaque test a ses joueurs, supprimés à la fin. Leurs guildes (posées par makeGuild ou créées dans
// la page) le sont avant eux : une suppression de compte ne passe pas par une guilde qui a encore des membres.
const trash: string[] = []
test.afterEach(() => {
  const uids = trash.splice(0).join(',')
  sql(`delete from public.guilds where leader_id = any(string_to_array(:'uids', ',')::uuid[])
    or id in (select guild_id from public.guild_members where user_id = any(string_to_array(:'uids', ',')::uuid[]))`, { uids })
  sql(`delete from auth.users where id = any(string_to_array(:'uids', ',')::uuid[])`, { uids })
})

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
const name = () => `Guilde ${randomUUID().slice(0, 8)}`
const invite = (leader: User, to: User) => {
  befriend(leader, to)
  sql(`select wm.guild_invite(:'l', :'m')`, { l: leader.uid, m: to.uid })
}
const guildOf = (u: User) => sql(`select guild_id from public.guild_members where user_id = :'u'`, { u: u.uid })

// data-ready : guilde et session lues (ou en échec).
async function open(page: Page) {
  await page.goto('/guild')
  await page.locator('main [data-ready]').waitFor()
}
// Préflight C5 : depuis la Task 16, Chat est l'onglet par défaut ; les cas de la Task 15 qui lisent les membres cliquent « Membres » ici.
async function openTab(page: Page) {
  await open(page)
  await page.getByRole('tab', { name: 'Membres' }).click()
}
// Cache Components garde les pages quittées dans le DOM (display: none) : seul le visible compte.
const h1 = (page: Page) => page.locator('main h1').filter({ visible: true })
const h2 = (page: Page, text: string) => page.getByRole('heading', { level: 2, name: text, exact: true })
const panel = (page: Page) => page.getByRole('tabpanel')
const dialog = (page: Page) => page.getByRole('dialog')
// Membres en tableau (M .tbl) : une ligne par membre ; memberRows ne compte que les lignes de cellules (l'en-tête n'a que des columnheader).
const row = (page: Page, text: string) => page.getByRole('row').filter({ hasText: text })
const memberRows = (page: Page) => panel(page).getByRole('row').filter({ has: page.getByRole('cell') })
const invitation = (page: Page, text: string) => page.getByRole('listitem').filter({ hasText: text })
const posts = (r: Request) => r.method() === 'POST' && new URL(r.url()).pathname === '/api/guilds'
// 360 px (règles 4 et 13) : ni main ni la page ne défilent en largeur ; chaque bouton, lien et onglet de la page fait 44 px au moins.
// `count` : les cibles attendues toutes avant d'être mesurées.
async function fits(page: Page, count?: number) {
  await noSideScroll(page)
  const root = page.locator('main [data-ready]')
  const targets = root.getByRole('button').or(root.getByRole('link')).or(root.getByRole('tab'))
  if (count !== undefined) await expect(targets).toHaveCount(count)
  await expectTargets(...await targets.all())
}

test('sans guilde ni invitation : h1 et titre, les deux phrases, « Aucune invitation. » ; /guild n\'est plus « bientôt »', async ({ page, login }) => {
  await viewer(login)
  await open(page)
  await expect(h1(page)).toHaveText('Guilde')
  await expect(page).toHaveTitle(/^Guilde — /)
  await expect(page.locator('main')).toContainText('Tu n\'as pas encore de guilde.')
  await expect(page.locator('main')).toContainText('Pour en rejoindre une, demande à un ami membre de t\'inviter.')
  await expect(page.getByText('Aucune invitation.', { exact: true })).toBeVisible()
  await expect(page.locator('main')).not.toContainText('Cette section arrive bientôt.')
})

test('nom blanc : « Créer la guilde » en aria-disabled, aucun POST ; compteurs « n / 40 » et « n / 280 »', async ({ page, login }) => {
  await viewer(login)
  await open(page)
  let sent = 0
  page.on('request', (r) => { if (posts(r)) sent++ })
  const create = page.getByRole('button', { name: 'Créer la guilde' })
  await expect(create).toHaveAttribute('aria-disabled', 'true')
  await page.getByLabel('Nom de la guilde').fill('   ')
  await expect(create).toHaveAttribute('aria-disabled', 'true')
  // aria-disabled : Playwright attend un bouton actif, le clic est forcé.
  await create.click({ force: true })
  await page.evaluate(() => new Promise((r) => setTimeout(r, 300)))
  expect(sent).toBe(0)
  await page.getByLabel('Nom de la guilde').fill('Les Sages')
  await expect(page.getByText('9 / 40', { exact: true })).toBeVisible()
  await expect(page.getByText('0 / 280', { exact: true })).toBeVisible()
  await expect(create).not.toHaveAttribute('aria-disabled', 'true')
})

test('créer au clavier (Nom, Tab, Tab, Entrée) : le h2 au nom focalisé, « 1 membre », « Chef » ; une guilde en base', async ({ page, login }) => {
  const me = await viewer(login)
  const g = name()
  await open(page)
  await page.getByLabel('Nom de la guilde').fill(g)
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Créer la guilde' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(h2(page, g)).toBeFocused()
  await expect(page.locator('main')).toContainText('1 membre')
  await expect(page.locator('main').getByText('Chef', { exact: true }).first()).toBeVisible()
  expect(sql(`select count(*) from public.guilds where leader_id = :'u'`, { u: me.uid })).toBe('1')
})

test('deux invitations (G puis H) : H en premier ; « Refuser » H → « Rejoindre » de G focalisé ; « Rejoindre » G → la vue membre, h2 « G » focalisé', async ({ page, login }) => {
  const me = await viewer(login)
  const [a, b] = [player(), player()]
  const [gName, hName] = [name(), name()]
  makeGuild(a, [], gName)
  makeGuild(b, [], hName)
  invite(a, me)
  invite(b, me)
  await open(page)
  const items = page.getByRole('region', { name: 'Invitations' }).getByRole('listitem')
  await expect(items).toHaveCount(2)
  await expect(items.first()).toContainText(hName)
  await expect(items.first()).toContainText(`Invitation de ${b.username}`)
  await expect(items.first().locator('time')).toHaveText(/\S/)
  await items.first().getByRole('button', { name: 'Refuser' }).click()
  await expect(items).toHaveCount(1)
  await expect(items.first().getByRole('button', { name: 'Rejoindre' })).toBeFocused()
  // G a marqué : une fois rejointe, le héros prend son rang et ses points du classement, relu sans navigation.
  sql(`select wm.guild_score_add(:'a', 'wb', 70, now())`, { a: a.uid })
  await items.first().getByRole('button', { name: 'Rejoindre' }).click()
  await expect(h2(page, gName)).toBeFocused()
  expect(guildOf(me)).not.toBe('')
  await expect(hero(page, gName)).toContainText('points cette semaine')
  await expect(hero(page, gName).getByText('70', { exact: true })).toBeVisible()
})

test('dernière invitation refusée → « Aucune invitation. » focalisé', async ({ page, login }) => {
  const me = await viewer(login)
  const a = player()
  makeGuild(a)
  invite(a, me)
  await open(page)
  await page.getByRole('button', { name: 'Refuser' }).click()
  await expect(page.getByText('Aucune invitation.', { exact: true })).toBeFocused()
})

test('refus forcé à « Rejoindre » (guilde pleine) : l\'alerte « Cette guilde est pleine » sur la ligne', async ({ page, login }) => {
  const me = await viewer(login)
  const a = player()
  makeGuild(a)
  invite(a, me)
  await open(page)
  // Refus posé côté client (forme exacte des erreurs de l'API, 409 sans code) : écrire wm.config guild.max_members, global, ferait échouer
  // les adhésions des autres workers ; le vrai refus serveur est couvert par le contrat (34_guilds) et la concurrence SQL.
  await routeOnce(page, '**/api/guilds/join', (r) => r.fulfill({ status: 409, json: { error: 'Cette guilde est pleine', message: 'Cette guilde est pleine' } }))
  await page.getByRole('button', { name: 'Rejoindre' }).click()
  await expect(invitation(page, 'Invitation de').getByRole('alert')).toHaveText('Cette guilde est pleine')
})

test('issue incertaine sur « Créer la guilde » : UNSURE ; la relecture montre la vue membre, l\'alerte tombe, une seule guilde en base', async ({ page, login }) => {
  const me = await viewer(login)
  await open(page)
  await routeOnce(page, '**/api/guilds', async (r) => {
    await r.fetch()
    await r.fulfill({ status: 500 })
  }, (r) => r.request().method() === 'POST')
  // La relecture qui suit est retenue : le temps de voir l'alerte.
  let release!: () => void
  const gate = new Promise<void>((r) => (release = r))
  let hold = false
  await page.route('**/api/guilds', async (r) => {
    if (hold && r.request().method() === 'GET') await gate
    await r.fallback()
  })
  const g = name()
  await page.getByLabel('Nom de la guilde').fill(g)
  hold = true
  await page.getByRole('button', { name: 'Créer la guilde' }).click()
  await expect(page.getByRole('alert').filter({ hasText: UNSURE })).toBeVisible()
  release()
  await expect(h2(page, g)).toBeVisible()
  await expect(page.getByRole('alert').filter({ hasText: UNSURE })).toHaveCount(0)
  expect(sql(`select count(*) from public.guilds where leader_id = :'u'`, { u: me.uid })).toBe('1')
})

test('chef de trois membres : trois lignes, « Chef » sur lui ; « Exclure » → modale → la ligne disparaît, toast, « Exclure » du membre suivant focalisé', async ({ page, login }) => {
  const me = await viewer(login)
  const [a, b] = [player(), player()]
  makeGuild(me, [a, b])
  await openTab(page)
  await expect(memberRows(page)).toHaveCount(3)
  await expect(row(page, me.username).getByText('Chef', { exact: true })).toBeVisible()
  await expect(panel(page).getByText('Chef', { exact: true })).toHaveCount(1)
  await expect(row(page, a.username).getByRole('link', { name: a.username })).toHaveAttribute('href', `/profile/${encodeURIComponent(a.username)}`)
  await expect(row(page, a.username)).toContainText('Membre depuis le')
  await row(page, a.username).getByRole('button', { name: 'Exclure' }).click()
  await expect(dialog(page).getByRole('heading', { name: `Exclure ${a.username} de la guilde ?` })).toBeVisible()
  await expect(dialog(page)).toContainText('Il ne pourra revenir que sur une nouvelle invitation.')
  await dialog(page).getByRole('button', { name: 'Exclure', exact: true }).click()
  await expect(row(page, a.username)).toHaveCount(0)
  await expect(toasts(page)).toContainText(`${a.username} a été exclu de la guilde.`)
  await expect(row(page, b.username).getByRole('button', { name: 'Exclure' })).toBeFocused()
  expect(guildOf(a)).toBe('')
})

// Statistiques de la semaine posées par wm.guild_score_add (2480, O9) : A vend pour 70 W ; B gagne une bataille (500 points) et fait un don
// (karma 1).
function weekOf(g: string, me: User, a: User, b: User) {
  sql(`select wm.guild_score_add(:'a', 'wb', 70, now()), wm.guild_score_add(:'b', 'battles', 500, now())`, { a: a.uid, b: b.uid })
  sql(`with w as (insert into public.guild_wishlists (guild_id, user_id, card_id, fulfilled_at)
    values (:'g', :'m', (select id from public.cards order by id limit 1), now()) returning id)
    insert into public.guild_donations (guild_id, wishlist_id, donor_id, recipient_id, user_card_id) select :'g', id, :'b', :'m', gen_random_uuid() from w`,
  { g, m: me.uid, b: b.uid })
}

test('membres classés par points de la semaine (O9) : rang, victoires, W des enchères, karma et points ; PRO ; au téléphone, le bilan et le karma sous le pseudo', async ({ page, login }) => {
  const me = await viewer(login)
  const [a, b] = [player({ pro: true }), player()]
  weekOf(makeGuild(me, [a, b]), me, a, b)
  // Bureau large : le tableau a la place des colonnes des statistiques (dès 40rem de large, 60rem avec la colonne « Gérer » du chef).
  await page.setViewportSize({ width: 1920, height: 900 })
  await openTab(page)
  await expect(panel(page).getByRole('columnheader')).toHaveText(['Rang', 'Membre', 'Victoires', 'W enchères', 'Karma', 'Points', 'Gérer'])
  await expect(memberRows(page)).toHaveCount(3)
  // B (500), A (70), puis moi (0), le chef : l'ordre du classement, pas celui du serveur (le chef d'abord).
  for (const [i, u] of [b, a, me].entries()) await expect(memberRows(page).nth(i)).toContainText(u.username)
  // Cellules par position (td) : une cellule masquée sort de l'arbre d'accessibilité, pas du DOM.
  const cells = (u: User) => row(page, u.username).locator('td')
  await expect(cells(b).nth(0)).toHaveText('1')
  await expect(cells(b).nth(2)).toHaveText('1')
  await expect(cells(b).nth(4)).toHaveText('1')
  await expect(cells(b).nth(5)).toHaveText('500 pts')
  await expect(cells(a).nth(0)).toHaveText('2')
  await expect(cells(a).nth(3)).toHaveText('70 W')
  await expect(cells(a).nth(5)).toHaveText('70 pts')
  await expect(row(page, a.username).getByText('PRO', { exact: true })).toBeVisible()
  await expect(row(page, b.username).getByText('PRO', { exact: true })).toHaveCount(0)
  await expect(cells(me).nth(0)).toHaveText('3')
  await expect(cells(me).nth(5)).toHaveText('0 pts')
  // Téléphone (et tableau étroit) : les colonnes des statistiques passent sous le pseudo, sans défilement horizontal.
  await expect(row(page, b.username).getByText('1 victoire · 0 W · karma 1', { exact: true })).toBeHidden()
  // 1 440 px (M, vue du chef) : « Nommer chef » et « Exclure » avec leur libellé ; les statistiques sous le pseudo.
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(panel(page).getByRole('columnheader')).toHaveText(['Rang', 'Membre', 'Points', 'Gérer'])
  await expect(row(page, b.username).getByText('1 victoire · 0 W · karma 1', { exact: true })).toBeVisible()
  for (const label of ['Nommer chef', 'Exclure']) expect((await row(page, b.username).getByText(label, { exact: true }).boundingBox())?.width).toBeGreaterThan(40)
  await page.setViewportSize({ width: 360, height: 780 })
  await expect(cells(b).nth(2)).toBeHidden()
  await expect(row(page, b.username).getByText('1 victoire · 0 W · karma 1', { exact: true })).toBeVisible()
  await noSideScroll(page)
})

test('accueil, « Cette semaine » (O9) : les membres qui ont marqué, leur bilan et leurs points, et sa ligne « Toi » ; « Les 3 membres » ouvre l\'onglet Membres', async ({ page, login }) => {
  const me = await viewer(login)
  const [a, b] = [player({ pro: true }), player()]
  weekOf(makeGuild(me, [a, b]), me, a, b)
  await open(page)
  const week = page.getByRole('region', { name: 'Cette semaine', exact: true })
  await expect(week.getByRole('listitem')).toHaveCount(3)
  await expect(week.getByRole('listitem').nth(0)).toContainText(b.username)
  await expect(week.getByRole('listitem').nth(0)).toContainText('1 victoire · 0 W')
  await expect(week.getByRole('listitem').nth(0)).toContainText('500 pts')
  await expect(week.getByRole('listitem').nth(1).getByText('PRO', { exact: true })).toBeVisible()
  await expect(week.getByRole('listitem').nth(2)).toHaveAttribute('aria-current', 'true')
  await expect(week.getByRole('listitem').nth(2)).toContainText(`${me.username}`)
  await expect(week.getByRole('listitem').nth(2)).toContainText('0 pts')
  await expect(week.locator('li[aria-hidden="true"]')).toHaveCount(0)
  await week.getByRole('button', { name: 'Les 3 membres' }).click()
  await expect(page.getByRole('tab', { name: /^Membres/ })).toBeFocused()
  await expect(memberRows(page)).toHaveCount(3)
})

test('accueil, « Cette semaine » (O9) : sa ligne hors des cinq premiers, après « … » dans la colonne du rang (M), masqué aux lecteurs d\'écran', async ({ page, login }) => {
  const me = await viewer(login)
  const others = Array.from({ length: 6 }, () => player())
  makeGuild(me, others)
  for (const [i, u] of others.entries()) sql(`select wm.guild_score_add(:'u', 'wb', :'n', now())`, { u: u.uid, n: String(10 * (i + 1)) })
  await open(page)
  const week = page.getByRole('region', { name: 'Cette semaine', exact: true })
  await expect(week.getByRole('listitem')).toHaveCount(6)
  await expect(week.locator('li').nth(5)).toHaveAttribute('aria-hidden', 'true')
  await expect(week.locator('li').nth(5)).toHaveText('…')
  await expect(week.getByRole('listitem').nth(5)).toHaveAttribute('aria-current', 'true')
  await expect(week.getByRole('listitem').nth(5)).toContainText(me.username)
  await expect(week.getByRole('listitem').nth(5).locator('> span').first()).toHaveText('7')
})

test('chef : « Nommer chef » → la pastille passe, plus aucun « Exclure », le h2 focalisé', async ({ page, login }) => {
  const me = await viewer(login)
  const a = player()
  const g = name()
  makeGuild(me, [a], g)
  await openTab(page)
  await row(page, a.username).getByRole('button', { name: 'Nommer chef' }).click()
  await expect(dialog(page).getByRole('heading', { name: `Nommer ${a.username} chef de la guilde ?` })).toBeVisible()
  await expect(dialog(page)).toContainText('Tu deviendras simple membre.')
  await dialog(page).getByRole('button', { name: 'Nommer chef', exact: true }).click()
  await expect(toasts(page)).toContainText(`${a.username} est maintenant chef de la guilde.`)
  await expect(row(page, a.username).getByText('Chef', { exact: true })).toBeVisible()
  await expect(row(page, me.username).getByText('Chef', { exact: true })).toHaveCount(0)
  await expect(panel(page).getByRole('button', { name: 'Exclure' })).toHaveCount(0)
  await expect(h2(page, g)).toBeFocused()
  expect(sql(`select leader_id from public.guilds where id = :'g'`, { g: guildOf(me) })).toBe(a.uid)
})

test('« Inviter un ami » : deux amis dont un membre → un seul « Inviter » ; « Inviter » → toast, « Invité », ligne en base', async ({ page, login }) => {
  const me = await viewer(login)
  const [m, f] = [player(), player()]
  makeGuild(me, [m])
  befriend(me, f)
  await openTab(page)
  await page.getByRole('button', { name: 'Inviter un ami' }).click()
  await expect(dialog(page).getByRole('heading', { name: 'Inviter un ami' })).toBeVisible()
  await expect(dialog(page).getByRole('button', { name: 'Inviter', exact: true })).toHaveCount(1)
  await expect(dialog(page).getByRole('listitem').filter({ hasText: m.username })).toHaveCount(0)
  await dialog(page).getByRole('button', { name: 'Inviter', exact: true }).click()
  await expect(toasts(page)).toContainText(`Invitation envoyée à ${f.username}.`)
  await expect(dialog(page).getByText('Invité', { exact: true })).toBeVisible()
  expect(sql(`select count(*) from wm.guild_invites where user_id = :'u'`, { u: f.uid })).toBe('1')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Inviter un ami' })).toBeFocused()
})

test('« Inviter un ami » sans ami à inviter : « Aucun ami à inviter. » ; refus du serveur → l\'alerte dans la modale', async ({ page, login }) => {
  const me = await viewer(login)
  const f = player()
  makeGuild(me)
  await openTab(page)
  await page.getByRole('button', { name: 'Inviter un ami' }).click()
  await expect(dialog(page)).toContainText('Aucun ami à inviter.')
  await page.keyboard.press('Escape')
  befriend(me, f)
  // Un ami déjà dans une guilde : le serveur refuse l'invitation.
  makeGuild(f)
  await page.getByRole('button', { name: 'Inviter un ami' }).click()
  await dialog(page).getByRole('button', { name: 'Inviter', exact: true }).click()
  await expect(dialog(page).getByRole('alert')).toHaveText(/\S/)
})

test('quitter, chef avec membres : « Quitter » en aria-disabled décrit par sa phrase, rien ne part', async ({ page, login }) => {
  const me = await viewer(login)
  const a = player()
  const g = name()
  makeGuild(me, [a], g)
  await openTab(page)
  await page.getByRole('button', { name: 'Quitter la guilde' }).click()
  await expect(dialog(page).getByRole('heading', { name: `Quitter ${g} ?` })).toBeVisible()
  const leave = dialog(page).getByRole('button', { name: 'Quitter', exact: true })
  await expect(leave).toHaveAttribute('aria-disabled', 'true')
  await expect(leave).toHaveAccessibleDescription('Transmets d\'abord ton rôle de chef à un membre.')
  await leave.click({ force: true })
  await page.evaluate(() => new Promise((r) => setTimeout(r, 300)))
  expect(guildOf(me)).not.toBe('')
})

test('quitter, simple membre : la vue sans guilde, toast, h1 focalisé', async ({ page, login }) => {
  const me = await viewer(login)
  const a = player()
  const g = makeGuild(a, [me])
  // Classement posé : « Ta guilde » y suit la guilde du lecteur au moment de la lecture.
  await page.route('**/api/guilds/leaderboard', (r) => r.fulfill({ json: boardBody(g, { user_guild_id: guildOf(me) || null, reset_in_ms: 60_000 }) }))
  await openTab(page)
  await page.getByRole('button', { name: 'Quitter la guilde' }).click()
  await expect(dialog(page)).toContainText('Tu pourras revenir sur une nouvelle invitation.')
  await dialog(page).getByRole('button', { name: 'Quitter', exact: true }).click()
  await expect(page.locator('main')).toContainText('Tu n\'as pas encore de guilde.')
  await expect(toasts(page)).toContainText('Tu as quitté la guilde.')
  await expect(h1(page)).toBeFocused()
  expect(guildOf(me)).toBe('')
  // Classement relu : la guilde quittée n'est plus « Ta guilde ».
  const week = regionOf(page, 'Guildes de la semaine')
  await expect(week.getByRole('listitem')).toHaveCount(2)
  await expect(week).not.toContainText('Ta guilde')
})

test('quitter, chef seul : la phrase de dissolution, puis la guilde n\'existe plus', async ({ page, login }) => {
  const me = await viewer(login)
  makeGuild(me)
  const g = guildOf(me)
  await openTab(page)
  await page.getByRole('button', { name: 'Quitter la guilde' }).click()
  await expect(dialog(page)).toContainText('Tu es le dernier membre : la guilde sera dissoute.')
  await dialog(page).getByRole('button', { name: 'Quitter', exact: true }).click()
  await expect(page.locator('main')).toContainText('Tu n\'as pas encore de guilde.')
  expect(sql(`select count(*) from public.guilds where id = :'g'`, { g })).toBe('0')
})

test('exclu pendant la visite : la cloche change → la vue sans guilde et le toast', async ({ page, login }) => {
  const me = await viewer(login)
  const a = player()
  makeGuild(a, [me])
  await open(page)
  await expect(page.getByRole('tab', { name: 'Chat' })).toBeVisible()
  sql(`select wm.guild_kick(:'l', :'m')`, { l: a.uid, m: me.uid })
  // Le poller de la cloche relit tout de suite au retour en visible.
  await comeBack(page)
  await expect(page.locator('main')).toContainText('Tu n\'as pas encore de guilde.')
  await expect(toasts(page)).toContainText('Tu ne fais plus partie de cette guilde.')
})

test('exclu puis action (C6) : « Inviter » reçoit 404 « Tu n\'es dans aucune guilde » → la vue sans guilde et le toast', async ({ page, login }) => {
  const me = await viewer(login)
  const [a, f] = [player(), player()]
  makeGuild(a, [me])
  befriend(me, f)
  await openTab(page)
  await page.getByRole('button', { name: 'Inviter un ami' }).click()
  await expect(dialog(page).getByRole('button', { name: 'Inviter', exact: true })).toBeVisible()
  sql(`select wm.guild_kick(:'l', :'m')`, { l: a.uid, m: me.uid })
  await dialog(page).getByRole('button', { name: 'Inviter', exact: true }).click()
  await expect(page.locator('main')).toContainText('Tu n\'as pas encore de guilde.')
  await expect(toasts(page)).toContainText('Tu ne fais plus partie de cette guilde.')
  await expect(h1(page)).toBeFocused()
})

for (const [label, reply] of FAILS) {
  test(`lecture de la guilde en échec (${label}) : alerte et « Réessayer », data-ready ; « Réessayer » → la vue, le h1 focalisé`, async ({ page, login }) => {
    await viewer(login)
    let fail = true
    // La première lecture de la cloche en relance une de la guilde (e2e/friends.spec.ts) : retenue, sinon elle rendrait la vue avant le clic.
    let release = () => {}
    const held = new Promise<void>((r) => { release = r })
    await page.route('**/rest/v1/notifications*', async (r) => { await held; await r.fallback() })
    await page.route('**/api/guilds', (r) => (fail && r.request().method() === 'GET' ? r.fulfill(reply) : r.fallback()))
    await open(page)
    await expect(page.locator('main').getByRole('alert')).toHaveText('Impossible de charger cette page.')
    fail = false
    // Le clic est cadré dans main et la relecture attendue : la relance est prouvée.
    const reread = page.waitForResponse((r) => r.request().method() === 'GET' && new URL(r.url()).pathname === '/api/guilds')
    await page.locator('main').getByRole('button', { name: 'Réessayer' }).click()
    await reread
    await expect(page.locator('main')).toContainText('Tu n\'as pas encore de guilde.')
    await expect(h1(page)).toBeFocused()
    release()
  })

  test(`lecture des membres en échec (${label}) : « Les membres n'ont pas pu être chargés. » ; « Réessayer » → les lignes, l'onglet focalisé`, async ({ page, login }) => {
    const me = await viewer(login)
    makeGuild(me)
    let fail = true
    await page.route('**/api/guilds/members*', (r) => (fail ? r.fulfill(reply) : r.fallback()))
    await openTab(page)
    await expect(panel(page).getByRole('alert')).toHaveText('Les membres n\'ont pas pu être chargés.')
    fail = false
    await panel(page).getByRole('button', { name: 'Réessayer' }).click()
    await expect(memberRows(page)).toHaveCount(1)
    await expect(page.getByRole('tab', { name: 'Membres' })).toBeFocused()
  })
}

test('360 px, nom de guilde de 40 caractères sans espace, pseudo de 24 : aucun défilement horizontal ; boutons et liens de 44 px au moins', async ({ page, login }) => {
  const me = await viewer(login)
  const long = player({ username: longUsername() })
  expect(long.username).toHaveLength(24)
  const g = longGuildName()
  expect(g).toHaveLength(40)
  makeGuild(me, [long], g)
  await page.setViewportSize({ width: 360, height: 800 })
  await openTab(page)
  await expect(memberRows(page)).toHaveCount(2)
  // « Comment ça marche ? », « Classement des guildes » du héros (le chef, c'est « Toi » : pas de lien), les quatre onglets, les deux
  // pseudos, « Nommer chef » et « Exclure » du long pseudo ; à côté : « Inviter un ami », « Ajouter un ami », « Quitter la guilde ».
  await fits(page, 13)
})


// --- Task 16 : reprises de la revue de la Task 15 ---

test('quitter puis relecture en échec : la vue sans guilde reste, sans « Tu ne fais plus partie de cette guilde. »', async ({ page, login }) => {
  const me = await viewer(login)
  makeGuild(player(), [me])
  await openTab(page)
  let left = false
  await page.route('**/api/guilds', (r) => (left && r.request().method() === 'GET' ? r.fulfill({ status: 500 }) : r.fallback()))
  await page.getByRole('button', { name: 'Quitter la guilde' }).click()
  left = true
  await dialog(page).getByRole('button', { name: 'Quitter', exact: true }).click()
  await expect(toasts(page)).toContainText('Tu as quitté la guilde.')
  await expect(page.locator('main')).toContainText('Tu n\'as pas encore de guilde.')
  await expect(page.getByRole('button', { name: 'Quitter la guilde' })).toHaveCount(0)
  await expect(h1(page)).toBeFocused()
  // Les toasts sont posés par deux minuteurs de 50 ms : on laisse passer ce délai, puis un seul toast doit rester.
  await page.evaluate(() => new Promise((r) => setTimeout(r, 500)))
  await expect(toasts(page).locator('p')).toHaveText(['Tu as quitté la guilde.'])
})

test('« Charger la suite » après une exclusion : le serveur a un membre de moins, aucun n\'est sauté', async ({ page, login }) => {
  const me = await viewer(login)
  makeGuild(me)
  const fake = (n: number) => ({ user_id: randomUUID(), username: `Fantome${n}`, role: 'member', joined_at: new Date().toISOString() })
  const lead = { user_id: me.uid, username: me.username, role: 'leader', joined_at: new Date().toISOString() }
  // Membres du serveur ; pages de quatre, l'exclu en sort.
  let all = [lead, ...[1, 2, 3, 4, 5].map(fake)]
  await page.route('**/api/guilds/members*', (r) => {
    const offset = Number(new URL(r.request().url()).searchParams.get('offset') ?? '0')
    return r.fulfill({ json: { members: all.slice(offset, offset + 4).map((m) => ({ ...m, id: m.user_id })), hasMore: all.length > offset + 4 } })
  })
  await page.route('**/api/guilds/kick', (r) => {
    all = all.filter((m) => m.username !== 'Fantome1')
    return r.fulfill({ json: { ok: true } })
  })
  await openTab(page)
  await expect(memberRows(page)).toHaveCount(4)
  await row(page, 'Fantome1').getByRole('button', { name: 'Exclure' }).click()
  await dialog(page).getByRole('button', { name: 'Exclure', exact: true }).click()
  await expect(memberRows(page)).toHaveCount(3)
  await page.getByRole('button', { name: 'Charger la suite' }).click()
  await expect(memberRows(page)).toHaveCount(5)
  for (const n of [2, 3, 4, 5]) await expect(row(page, `Fantome${n}`)).toHaveCount(1)
})

// --- Task 16 : chat de la guilde ---

const chatLog = (page: Page) => page.getByRole('log', { name: 'Chat de la guilde' })
const bubble = (page: Page, text: string) => chatLog(page).getByRole('listitem').filter({ hasText: text })
const field = (page: Page) => page.getByRole('textbox', { name: 'Ton message' })
const alertOf = (page: Page) => page.locator('main').getByRole('alert')
const CHAT_UNSURE = 'Le message n\'a pas été confirmé : il a peut-être été envoyé. Le chat se met à jour.'
const isChat = (r: Request, method = 'GET') => r.method() === method && new URL(r.url()).pathname === '/api/guilds/chat'
const say = (g: string, u: User, content: string) =>
  sql(`insert into public.guild_chat_messages (guild_id, user_id, content) values (:'g', :'u', :'c') returning id`, { g, u: u.uid, c: content })
const chatCount = (u: User, content: string) =>
  sql(`select count(*) from public.guild_chat_messages where user_id = :'u' and content = :'c'`, { u: u.uid, c: content })

test('chat à deux : A envoie au clavier → sa bulle ; B (horloge) la reçoit au poll de 5 s sous le pseudo de A ; 1 001 caractères impossibles', async ({ page, login, browser, baseURL }) => {
  const a = await viewer(login)
  const b = player()
  makeGuild(a, [b])
  const ctx = await browser.newContext()
  try {
    await ctx.addCookies([{ ...cookieFor(b), url: baseURL! }])
    const bp = await ctx.newPage()
    await bp.clock.install()
    await open(bp)
    await expect(chatLog(bp)).toHaveText('Aucun message pour l\'instant.')
    await open(page)
    await expect(page.getByRole('tab', { name: 'Chat' })).toHaveAttribute('aria-selected', 'true')
    await expect(chatLog(page)).toHaveText('Aucun message pour l\'instant.')
    await expect(field(page)).toHaveAttribute('maxlength', '1000')
    await field(page).focus()
    await page.keyboard.insertText('x'.repeat(1001))
    await expect(field(page)).toHaveValue('x'.repeat(1000))
    await field(page).fill('')
    await page.keyboard.type('Salut la guilde')
    await page.keyboard.press('Enter')
    await expect(bubble(page, 'Salut la guilde')).toContainText('Toi : Salut la guilde')
    await expect(field(page)).toHaveValue('')
    expect(chatCount(a, 'Salut la guilde')).toBe('1')
    await bp.clock.runFor(5_000)
    await expect(bubble(bp, 'Salut la guilde')).toContainText(`${a.username} : Salut la guilde`)
    await expect(bubble(bp, 'Salut la guilde').getByRole('link', { name: a.username })).toHaveAttribute('href', `/profile/${encodeURIComponent(a.username)}`)
  } finally {
    await ctx.close()
  }
})

test('chat : 429 forcé → « Le site demande de ralentir », le texte reste dans le champ', async ({ page, login }) => {
  const me = await viewer(login)
  makeGuild(me)
  await open(page)
  await routeOnce(page, '**/api/guilds/chat', (r) => r.fulfill({
    status: 429, headers: { 'Retry-After': '30' },
    json: { error: 'Le site demande de ralentir', message: 'Le site demande de ralentir', retry_after: 30 },
  }), (r) => r.request().method() === 'POST')
  await field(page).fill('Salut')
  await field(page).press('Enter')
  await expect(alertOf(page)).toHaveText('Le site demande de ralentir')
  await expect(field(page)).toHaveValue('Salut')
  expect(chatCount(me, 'Salut')).toBe('0')
})

test('chat : issue incertaine (abort du POST) → le texte d\'incertitude ; le renvoi rejoue la même Idempotency-Key', async ({ page, login }) => {
  const me = await viewer(login)
  makeGuild(me)
  const keys: string[] = []
  page.on('request', (r) => { if (isChat(r, 'POST')) keys.push(r.headers()['idempotency-key'] ?? '') })
  await open(page)
  await routeOnce(page, '**/api/guilds/chat', (r) => r.abort(), (r) => r.request().method() === 'POST')
  await field(page).fill('Salut')
  await field(page).press('Enter')
  await expect(alertOf(page)).toHaveText(CHAT_UNSURE)
  await expect(field(page)).toHaveValue('Salut')
  await field(page).press('Enter')
  await expect(bubble(page, 'Salut')).toHaveCount(1)
  expect(keys).toHaveLength(2)
  expect(keys[1]).toBe(keys[0])
  expect(chatCount(me, 'Salut')).toBe('1')
})

test('chat : exclu qui envoie (C6) → 404 « Tu n\'es dans aucune guilde » → la vue sans guilde et le toast', async ({ page, login }) => {
  const me = await viewer(login)
  const a = player()
  makeGuild(a, [me])
  await open(page)
  await expect(field(page)).toBeVisible()
  sql(`select wm.guild_kick(:'l', :'m')`, { l: a.uid, m: me.uid })
  await field(page).fill('Salut')
  await field(page).press('Enter')
  await expect(page.locator('main')).toContainText('Tu n\'as pas encore de guilde.')
  await expect(toasts(page)).toContainText('Tu ne fais plus partie de cette guilde.')
  await expect(h1(page)).toBeFocused()
})

test('chat : un poll en échec garde l\'état affiché, brouillon compris', async ({ page, login }) => {
  const me = await viewer(login)
  const g = makeGuild(me)
  say(g, me, 'Déjà là')
  await page.clock.install()
  await open(page)
  await expect(bubble(page, 'Déjà là')).toHaveCount(1)
  await field(page).fill('brouillon')
  await page.route('**/api/guilds/chat', (r) => (r.request().method() === 'GET' ? r.fulfill({ status: 500 }) : r.fallback()))
  const polled = page.waitForResponse((r) => isChat(r.request()))
  await page.clock.runFor(5_000)
  await polled
  await expect(bubble(page, 'Déjà là')).toHaveCount(1)
  await expect(field(page)).toHaveValue('brouillon')
  await expect(page.getByRole('button', { name: 'Réessayer' })).toHaveCount(0)
})

// --- Task 16 : entraide ---

const regionOf = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const goHelp = async (page: Page) => {
  await open(page)
  await page.getByRole('tab', { name: 'Entraide' }).click()
}
const copyTitle = (copy: string) => sql(`select snapshot_title from public.user_cards where id = :'c'`, { c: copy })
const cardOf = (copy: string) => sql(`select card_id from public.user_cards where id = :'c'`, { c: copy })
const wish = (u: User, card: string) => sql(`select wm.guild_wish_set(:'u', :'c') -> 'wishlist' ->> 'id'`, { u: u.uid, c: card })
const shinyOf = (copy: string) => sql(`insert into public.user_cards (user_id, card_id, is_shiny, snapshot_title, snapshot_rarity, snapshot_category, snapshot_atk, snapshot_def)
  select user_id, card_id, true, snapshot_title, snapshot_rarity, snapshot_category, snapshot_atk, snapshot_def from public.user_cards where id = :'c' returning id`, { c: copy })

test('entraide, demande : « Demander une carte » → modale ; « a » → « Tape au moins 2 caractères. » sans requête ; un titre du catalogue → toast, Card, « Retirer ma demande » focalisé ; retrait → « Demander une carte » focalisé', async ({ page, login }) => {
  const me = await viewer(login)
  makeGuild(me)
  const title = sql(`select wikipedia_title from public.cards where rarity = 'C' order by wikipedia_title limit 1`)
  await goHelp(page)
  const mine = regionOf(page, 'Ma demande')
  await expect(mine).toContainText('Tu ne demandes aucune carte.')
  await expect(regionOf(page, 'Demandes de la guilde').getByText('Aucune demande dans la guilde.', { exact: true })).toBeVisible()
  await expect(regionOf(page, 'Entraide de la semaine').getByText('Aucun don cette semaine.', { exact: true })).toBeVisible()
  const ask = mine.getByRole('button', { name: 'Demander une carte' })
  await ask.click()
  const d = page.getByRole('dialog', { name: 'Choisir une carte à demander' })
  await expect(d).toBeVisible()
  let searches = 0
  page.on('request', (r) => { if (new URL(r.url()).pathname === '/api/cards') searches++ })
  const q = d.getByRole('searchbox', { name: 'Rechercher une carte' })
  await expect(q).toHaveAttribute('placeholder', 'Rechercher une carte…')
  await q.fill('a')
  await q.press('Enter')
  await expect(d.getByRole('alert')).toHaveText('Tape au moins 2 caractères.')
  await page.evaluate(() => new Promise((r) => setTimeout(r, 300)))
  expect(searches).toBe(0)
  await q.fill(title)
  await q.press('Enter')
  await d.getByRole('button', { name: title, exact: true }).click()
  await expect(toasts(page)).toContainText(`Demande enregistrée : ${title}.`)
  await expect(d).toHaveCount(0)
  await expect(mine.getByRole('heading', { level: 3, name: title })).toBeVisible()
  const clear = mine.getByRole('button', { name: 'Retirer ma demande' })
  await expect(clear).toBeFocused()
  await clear.click()
  await expect(mine.getByRole('button', { name: 'Demander une carte' })).toBeFocused()
  await expect(mine).toContainText('Tu ne demandes aucune carte.')
  // « Annuler » et la croix rendent le focus à l'ouvreur.
  for (const name of ['Annuler', 'Fermer le choix de la carte']) {
    await mine.getByRole('button', { name: 'Demander une carte' }).click()
    await d.getByRole('button', { name }).click()
    await expect(mine.getByRole('button', { name: 'Demander une carte' })).toBeFocused()
  }
})

test('entraide, don : deux copies (une brillante) → modale à deux radios et la ligne vitrine-avatar → toast, la demande disparaît, « Aucune demande dans la guilde. » focalisé ; base, invariants, entraide de la semaine ; chez B « Tu as reçu un don aujourd\'hui. »', async ({ page, login, browser, baseURL }) => {
  const a = await viewer(login)
  const b = player()
  makeGuild(a, [b])
  const [copy] = giveCopies(a, 'R', 1)
  const shiny = shinyOf(copy)
  const title = copyTitle(copy)
  wish(b, cardOf(copy))
  await goHelp(page)
  const item = regionOf(page, 'Demandes de la guilde').getByRole('listitem').filter({ hasText: `Demandée par ${b.username}` })
  await expect(item.getByRole('heading', { level: 3, name: title })).toBeVisible()
  await item.getByRole('button', { name: 'Donner' }).click()
  const d = page.getByRole('dialog', { name: `Donner ${title} à ${b.username} ?` })
  await expect(d.getByRole('radio')).toHaveCount(2)
  await expect(d.getByRole('radio').first()).toBeChecked()
  await expect(d.getByRole('radio', { name: 'Copie ×1, brillante' })).toBeVisible()
  await expect(d).toContainText('Si cette copie est dans ta vitrine ou ton avatar, elle en sort.')
  await d.getByRole('radio', { name: 'Copie ×1, brillante' }).check()
  await d.getByRole('button', { name: 'Donner', exact: true }).click()
  await expect(toasts(page)).toContainText(`Don envoyé à ${b.username} : +1 point de karma.`)
  await expect(d).toHaveCount(0)
  await expect(regionOf(page, 'Demandes de la guilde').getByText('Aucune demande dans la guilde.', { exact: true })).toBeFocused()
  expect(sql(`select user_id from public.user_cards where id = :'c'`, { c: shiny })).toBe(b.uid)
  expect(sql(`select user_id from public.user_cards where id = :'c'`, { c: copy })).toBe(a.uid)
  expect(sql(`select count(*) from public.guild_donations where donor_id = :'a' and recipient_id = :'b'`, { a: a.uid, b: b.uid })).toBe('1')
  expect(sql(`select coalesce(jsonb_agg(v), '[]') from jsonb_array_elements(wm.check_invariants()) v where v ->> 'user_id' in (:'a', :'b')`, { a: a.uid, b: b.uid })).toBe('[]')
  // Classement de l'entraide (M .cl) : rang, pseudo, dons de la semaine (texte de l'app gardé, J4).
  await expect(regionOf(page, 'Entraide de la semaine').getByRole('listitem')).toHaveText(`1 ${a.username} 1 don`)
  const ctx = await browser.newContext()
  try {
    await ctx.addCookies([{ ...cookieFor(b), url: baseURL! }])
    const bp = await ctx.newPage()
    await goHelp(bp)
    await expect(regionOf(bp, 'Ma demande')).toContainText('Tu as reçu un don aujourd\'hui.')
  } finally {
    await ctx.close()
  }
})

test('entraide, « Donner » désactivé : receveur déjà servi aujourd\'hui, ou aucune copie libre (aria-disabled décrit) ; le clic n\'ouvre rien', async ({ page, login }) => {
  const a = await viewer(login)
  const [b, c] = [player(), player()]
  makeGuild(a, [b, c])
  const [x, y] = giveCopies(a, 'R', 2)
  // b a déjà reçu un don aujourd'hui (ligne posée par SQL) puis demande y ; c demande une carte que a n'a pas.
  const w1 = wish(b, cardOf(x))
  sql(`insert into public.guild_donations (guild_id, wishlist_id, donor_id, recipient_id, user_card_id)
    select guild_id, id, :'a', user_id, :'x' from public.guild_wishlists where id = :'w'`, { a: a.uid, w: w1, x })
  sql(`update public.guild_wishlists set fulfilled_at = now() where id = :'w'`, { w: w1 })
  wish(b, cardOf(y))
  const other = sql(`select id from public.cards where id not in (select card_id from public.user_cards where user_id = :'a') order by wikipedia_title limit 1`, { a: a.uid })
  wish(c, other)
  await goHelp(page)
  const list = regionOf(page, 'Demandes de la guilde')
  const forB = list.getByRole('listitem').filter({ hasText: `Demandée par ${b.username}` }).getByRole('button', { name: 'Donner' })
  const forC = list.getByRole('listitem').filter({ hasText: `Demandée par ${c.username}` }).getByRole('button', { name: 'Donner' })
  await expect(forB).toHaveAttribute('aria-disabled', 'true')
  await expect(forB).toHaveAccessibleDescription(`${b.username} a déjà reçu un don aujourd'hui.`)
  await expect(forC).toHaveAttribute('aria-disabled', 'true')
  await expect(forC).toHaveAccessibleDescription('Tu n\'as pas de copie libre de cette carte.')
  await forC.click({ force: true })
  await expect(dialog(page)).toHaveCount(0)
})

test('entraide, don refusé (409 forcé) : l\'alerte dans la modale, qui reste ouverte', async ({ page, login }) => {
  const a = await viewer(login)
  const b = player()
  makeGuild(a, [b])
  const [copy] = giveCopies(a, 'R', 1)
  wish(b, cardOf(copy))
  await goHelp(page)
  await routeOnce(page, '**/api/guilds/wishlist/donate', (r) => r.fulfill({
    status: 409, json: { error: 'Ce membre a déjà reçu un don aujourd\'hui', message: 'Ce membre a déjà reçu un don aujourd\'hui' },
  }))
  await regionOf(page, 'Demandes de la guilde').getByRole('button', { name: 'Donner' }).click()
  await dialog(page).getByRole('button', { name: 'Donner', exact: true }).click()
  await expect(dialog(page).getByRole('alert')).toHaveText('Ce membre a déjà reçu un don aujourd\'hui')
  expect(sql(`select count(*) from public.guild_donations where donor_id = :'a'`, { a: a.uid })).toBe('0')
})

test('entraide, exclu qui retire sa demande (C6) → la vue sans guilde et le toast', async ({ page, login }) => {
  const me = await viewer(login)
  const a = player()
  makeGuild(a, [me])
  const [copy] = giveCopies(me, 'R', 1)
  wish(me, cardOf(copy))
  await goHelp(page)
  const clear = regionOf(page, 'Ma demande').getByRole('button', { name: 'Retirer ma demande' })
  await expect(clear).toBeVisible()
  sql(`select wm.guild_kick(:'l', :'m')`, { l: a.uid, m: me.uid })
  await clear.click()
  await expect(page.locator('main')).toContainText('Tu n\'as pas encore de guilde.')
  await expect(toasts(page)).toContainText('Tu ne fais plus partie de cette guilde.')
})

// --- Task 16 : classement ---

const boardBody = (mine: string, over: Record<string, unknown> = {}) => {
  const body = {
    entries: [
      { rank: 1, guild_id: randomUUID(), guild_name: 'Les Rivaux', member_count: 12, score_battles: 1500, score_wb: 20, total_score: 1520 },
      { rank: 2, guild_id: mine, guild_name: 'Notre Guilde', member_count: 3, score_battles: 500, score_wb: 5, total_score: 505 },
    ],
    // Fin de semaine à venir : la pastille de saison dit « fin dans … » (passée, elle dit « Terminée »).
    week_start: '2026-10-26T00:00:00.000Z', week_end: new Date(Date.now() + 2 * 86_400_000).toISOString(), season: 'S53', reset_in_ms: 2_000, user_guild_id: mine, ...over,
  }
  // Sa ligne hors cache (mine, wm.guild_board_me, 2470) : celle de la table, sans part ; nulle sans guilde ou hors du classement.
  const row = (body.entries as GuildEntry[]).find((e) => e.guild_id === body.user_guild_id)
  return { mine: row ? { ...row, my_score: 0, my_wins: 0, my_wb: 0, ahead: null } : null, ...body }
}
const isBoard = (r: Request) => r.method() === 'GET' && new URL(r.url()).pathname === '/api/guilds/leaderboard'
const goBoard = async (page: Page) => {
  await open(page)
  await page.getByRole('tab', { name: 'Classement' }).click()
}

test('classement : « Saison S53 », la ligne de sa guilde en aria-current ; relu après max(reset_in_ms, 5 s), pas avant', async ({ page, login }) => {
  const me = await viewer(login)
  const g = makeGuild(me)
  let reads = 0
  page.on('request', (r) => { if (isBoard(r)) reads++ })
  await page.clock.install()
  // Horloge arrêtée à la première lecture (servie ici) : la relecture se compte de là, quelle que soit la durée du reste du chargement (la
  // laisser couler faisait dépendre le test du temps réel passé avant runFor).
  await routeOnce(page, '**/api/guilds/leaderboard', async (r) => {
    await page.clock.pauseAt(Date.now() + 100)
    await r.fulfill({ json: boardBody(g) })
  })
  await goBoard(page)
  // Pastille de saison (M .saison) dans l'en-tête de la page, lue une fois pour le héros et l'onglet : « fin dans … » à l'œil, la fin
  // exacte gardée pour les lecteurs d'écran.
  await expect(page.locator('main').getByText('Saison S53', { exact: true })).toHaveCount(1)
  await expect(page.locator('main')).toContainText('fin dans')
  await expect(page.locator('main')).toContainText('Jusqu\'au')
  const table = panel(page).getByRole('table', { name: 'Classement des guildes, saison S53' })
  // « Membres » passe en sous-titre de la ligne (M .row-main small).
  await expect(table.getByRole('columnheader')).toHaveText(['Rang', 'Guilde', 'Batailles', 'Enchères', 'Total'])
  const mineRow = table.getByRole('row').filter({ hasText: 'Notre Guilde' })
  await expect(mineRow).toHaveAttribute('aria-current', 'true')
  await expect(mineRow).toContainText('(ta guilde)')
  await expect(mineRow.getByText('Ta guilde', { exact: true })).toBeVisible()
  await expect(mineRow).toContainText('3 membres')
  await expect(table.getByRole('row').filter({ hasText: 'Les Rivaux' })).not.toHaveAttribute('aria-current')
  await expect(table).toContainText('1 520')
  expect(reads).toBe(1)
  await page.clock.runFor(4_000)
  await page.waitForTimeout(200)
  expect(reads).toBe(1)
  await page.clock.runFor(1_000)
  await expect.poll(() => reads).toBe(2)
})

test('classement : reset_in_ms à 0 à chaque lecture → au plus une requête par 5 s (runFor 20 s)', async ({ page, login }) => {
  const me = await viewer(login)
  const g = makeGuild(me)
  let reads = 0
  page.on('request', (r) => { if (isBoard(r)) reads++ })
  await page.clock.install()
  await page.route('**/api/guilds/leaderboard', (r) => r.fulfill({ json: boardBody(g, { reset_in_ms: 0 }) }))
  await goBoard(page)
  await expect(panel(page).getByRole('table', { name: 'Classement des guildes, saison S53' })).toBeVisible()
  await page.clock.runFor(20_000)
  await page.evaluate(() => new Promise((r) => setTimeout(r, 300)))
  expect(reads).toBeGreaterThanOrEqual(2)
  expect(reads).toBeLessThanOrEqual(5)
})

test('classement vide : « Aucune guilde classée cette semaine. »', async ({ page, login }) => {
  const me = await viewer(login)
  const g = makeGuild(me)
  await page.route('**/api/guilds/leaderboard', (r) => r.fulfill({ json: boardBody(g, { entries: [], user_guild_id: null }) }))
  await goBoard(page)
  await expect(panel(page).getByText('Aucune guilde classée cette semaine.', { exact: true })).toBeVisible()
})

// --- Task 16 : lectures en échec des onglets ---

for (const [label, reply] of FAILS) {
  for (const [tabName, url, text] of [
    ['Entraide', '**/api/guilds/home', 'L\'entraide n\'a pas pu être chargée.'],
    ['Classement', '**/api/guilds/leaderboard', 'Le classement n\'a pas pu être chargé.'],
  ] as const) {
    test(`lecture de l'onglet ${tabName} en échec (${label}) : « ${text} » ; « Réessayer » → le contenu, l'onglet focalisé`, async ({ page, login }) => {
      const me = await viewer(login)
      makeGuild(me)
      let fail = true
      await page.route(url, (r) => (fail ? r.fulfill(reply) : r.fallback()))
      await open(page)
      await page.getByRole('tab', { name: tabName }).click()
      await expect(panel(page).getByRole('alert')).toHaveText(text)
      fail = false
      await panel(page).getByRole('button', { name: 'Réessayer' }).click()
      await expect(panel(page).getByRole('alert')).toHaveCount(0)
      await expect(page.getByRole('tab', { name: tabName })).toBeFocused()
    })
  }
}

test('360 px : chat (message de 1 000 caractères sans espace), entraide (trois souhaits), classement → aucun défilement horizontal, cibles de 44 px', async ({ page, login }) => {
  const a = await viewer(login)
  const others = [player(), player(), player()]
  const g = makeGuild(a, others)
  say(g, others[0], 'm'.repeat(1000))
  say(g, a, 'bonjour')
  const copies = giveCopies(a, 'R', 3)
  others.forEach((o, i) => wish(o, cardOf(copies[i])))
  // Corps posé : le classement réel est partagé en cache entre les tests, et une guilde sans point n'y figure pas.
  await page.route('**/api/guilds/leaderboard', (r) => r.fulfill({ json: boardBody(g, { reset_in_ms: 3_600_000, entries: [
    { rank: 1, guild_id: g, guild_name: `g${'x'.repeat(39)}`, member_count: 4, score_battles: 1_234_500, score_wb: 1_234_500, total_score: 2_469_000 }] }) }))
  await page.setViewportSize({ width: 360, height: 800 })
  await open(page)
  await expect(bubble(page, 'm'.repeat(50))).toHaveCount(1)
  // L'encart d'entraide lu : ses trois « Donner » sont mesurés aussi.
  await expect(regionOf(page, 'Entraide').getByRole('button', { name: 'Donner' })).toHaveCount(3)
  await fits(page)
  await page.getByRole('tab', { name: 'Entraide' }).click()
  await expect(regionOf(page, 'Demandes de la guilde').getByRole('listitem')).toHaveCount(3)
  await fits(page)
  await page.getByRole('tab', { name: 'Classement' }).click()
  await expect(panel(page).getByRole('table')).toBeVisible()
  await fits(page)
})


// --- Task 16, revue finale : clés d'idempotence des écritures de guilde ---

test('quitter, réponse perdue puis réadhésion : le second « Quitter » envoie une autre Idempotency-Key et sort bien', async ({ page, login }) => {
  const me = await viewer(login)
  const a = player()
  const g = makeGuild(a, [me])
  const keys: string[] = []
  page.on('request', (r) => { if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/guilds/leave') keys.push(r.headers()['idempotency-key'] ?? '') })
  await openTab(page)
  // Le serveur traite le départ, le navigateur reçoit un 500 : issue incertaine, clé gardée.
  await routeOnce(page, '**/api/guilds/leave', async (r) => {
    await r.fetch()
    await r.fulfill({ status: 500 })
  })
  await page.getByRole('button', { name: 'Quitter la guilde' }).click()
  await dialog(page).getByRole('button', { name: 'Quitter', exact: true }).click()
  await expect(page.locator('main')).toContainText('Tu n\'as pas encore de guilde.')
  expect(guildOf(me)).toBe('')
  // Réinvité (la cloche relit), il rejoint depuis la page, sans rechargement : le composant garde ses clés.
  sql(`select wm.guild_invite(:'l', :'m')`, { l: a.uid, m: me.uid })
  await comeBack(page)
  await page.getByRole('button', { name: 'Rejoindre' }).click()
  await expect(page.getByRole('button', { name: 'Quitter la guilde' })).toBeVisible()
  expect(guildOf(me)).toBe(g)
  await page.getByRole('button', { name: 'Quitter la guilde' }).click()
  await dialog(page).getByRole('button', { name: 'Quitter', exact: true }).click()
  await expect(page.locator('main')).toContainText('Tu n\'as pas encore de guilde.')
  expect(keys).toHaveLength(2)
  expect(keys[1]).not.toBe(keys[0])
  expect(guildOf(me)).toBe('')
})

test('demande de carte, réponse perdue : retirer puis redemander la même carte envoie une autre Idempotency-Key et la demande existe', async ({ page, login }) => {
  const me = await viewer(login)
  makeGuild(me)
  const title = sql(`select wikipedia_title from public.cards where rarity = 'C' order by wikipedia_title limit 1`)
  const keys: string[] = []
  page.on('request', (r) => { if (r.method() === 'PUT' && new URL(r.url()).pathname === '/api/guilds/wishlist') keys.push(r.headers()['idempotency-key'] ?? '') })
  await goHelp(page)
  const mine = regionOf(page, 'Ma demande')
  const pick = async () => {
    await mine.getByRole('button', { name: 'Demander une carte' }).click()
    const d = page.getByRole('dialog', { name: 'Choisir une carte à demander' })
    await d.getByRole('searchbox', { name: 'Rechercher une carte' }).fill(title)
    await d.getByRole('searchbox').press('Enter')
    await d.getByRole('button', { name: title, exact: true }).click()
    return d
  }
  await routeOnce(page, '**/api/guilds/wishlist', async (r) => {
    await r.fetch()
    await r.fulfill({ status: 500 })
  }, (r) => r.request().method() === 'PUT')
  const d = await pick()
  await expect(d.getByRole('alert')).toHaveText('L\'action n\'a pas été confirmée : elle a peut-être eu lieu.')
  await d.getByRole('button', { name: 'Annuler' }).click()
  // Issue incertaine : la demande est relue, elle existe.
  await mine.getByRole('button', { name: 'Retirer ma demande' }).click()
  await expect(mine.getByRole('button', { name: 'Demander une carte' })).toBeVisible()
  await pick()
  await expect(mine.getByRole('button', { name: 'Retirer ma demande' })).toBeVisible()
  expect(keys).toHaveLength(2)
  expect(keys[1]).not.toBe(keys[0])
  expect(sql(`select count(*) from public.guild_wishlists where user_id = :'u' and fulfilled_at is null`, { u: me.uid })).toBe('1')
})


// --- Task 15c (M6c) : héros, accueil, entraide, membres, sans guilde, aides ---

const hero = (page: Page, g: string) => page.getByRole('region', { name: g, exact: true })
const brief = (page: Page) => regionOf(page, 'Entraide')
const createdIn = () => `créée en ${new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(new Date())}`
const helpButton = (page: Page) => page.locator('main').getByRole('button', { name: /^Comment ça marche/ })

test('héros, chef : blason, nom, description, « Toi » et « Chef », membres, « créée en … », rang et points de la semaine ; « Classement des guildes » ouvre l\'onglet', async ({ page, login }) => {
  const me = await viewer(login)
  const g = name()
  const id = makeGuild(me, [player()], g)
  sql(`update public.guilds set description = 'Entraide chaque jour.' where id = :'g'`, { g: id })
  await page.route('**/api/guilds/leaderboard', (r) => r.fulfill({ json: boardBody(id) }))
  await open(page)
  const h = hero(page, g)
  await expect(h.getByRole('heading', { level: 2, name: g })).toBeVisible()
  await expect(h).toContainText('Entraide chaque jour.')
  await expect(h).toContainText('Toi')
  await expect(h.getByText('Chef', { exact: true })).toBeVisible()
  await expect(h).toContainText('2 membres')
  await expect(h).toContainText(createdIn())
  // Rang et points de sa ligne du classement de la semaine (rang au féminin, comme le classement des guildes).
  await expect(h.getByText('2e', { exact: true })).toBeVisible()
  await expect(h).toContainText('au classement')
  await expect(h.getByText('505', { exact: true })).toBeVisible()
  await expect(h).toContainText('points cette semaine')
  await expect(page.locator('main').getByText('Saison S53', { exact: true })).toBeVisible()
  await h.getByRole('button', { name: 'Classement des guildes' }).click()
  const board = page.getByRole('tab', { name: 'Classement' })
  await expect(board).toHaveAttribute('aria-selected', 'true')
  await expect(board).toBeFocused()
  await expect(panel(page).getByRole('table', { name: 'Classement des guildes, saison S53' })).toBeVisible()
})

test('héros, simple membre : le pseudo du chef (lien vers son profil) et « Chef » ; onglet Membres : « X est chef. », puis chez le chef « Tu es chef. »', async ({ page, login }) => {
  const me = await viewer(login)
  const lead = player()
  const g = name()
  makeGuild(lead, [me], g)
  await open(page)
  const h = hero(page, g)
  await expect(h.getByRole('link', { name: lead.username })).toHaveAttribute('href', `/profile/${encodeURIComponent(lead.username)}`)
  await expect(h.getByText('Chef', { exact: true })).toBeVisible()
  // Sa guilde n'a aucun point cette semaine : ni rang ni points (aucune donnée inventée).
  await expect(h).not.toContainText('au classement')
  await page.getByRole('tab', { name: 'Membres' }).click()
  const roles = regionOf(page, 'Rôles')
  await expect(roles).toContainText(`${lead.username} est chef.`)
  await expect(roles.getByRole('button', { name: 'Quitter la guilde' })).toBeVisible()
})

for (const [label, reply] of FAILS) {
  test(`classement de la semaine en échec (${label}) : la vue membre sans rang ni saison ; sans guilde, l'alerte et « Réessayer » → les guildes de la semaine, leur titre focalisé`, async ({ page, login, browser, baseURL }) => {
    const me = await viewer(login)
    const g = name()
    const id = makeGuild(me, [], g)
    await page.route('**/api/guilds/leaderboard', (r) => r.fulfill(reply))
    await open(page)
    await expect(hero(page, g)).toBeVisible()
    await expect(hero(page, g)).not.toContainText('au classement')
    await expect(page.locator('main')).not.toContainText('Saison')
    // Sans guilde : un autre joueur, dans son contexte.
    const ctx = await browser.newContext()
    try {
      await ctx.addCookies([{ ...cookieFor(player()), url: baseURL! }])
      const op = await ctx.newPage()
      let fail = true
      await op.route('**/api/guilds/leaderboard', (r) => (fail ? r.fulfill(reply) : r.fulfill({ json: boardBody(id) })))
      await open(op)
      const week = regionOf(op, 'Guildes de la semaine')
      await expect(week.getByRole('alert')).toHaveText('Le classement n\'a pas pu être chargé.')
      fail = false
      await week.getByRole('button', { name: 'Réessayer' }).click()
      await expect(week.getByRole('listitem')).toHaveCount(2)
      await expect(week.getByRole('heading', { level: 2, name: 'Guildes de la semaine' })).toBeFocused()
    } finally {
      await ctx.close()
    }
  })
}

test('sans guilde : « Guildes de la semaine » (les cinq premières, saison), « Tout le classement » vers /leaderboard ; l\'invitation dit les membres de la guilde, et son rang une fois qu\'elle a marqué (O9)', async ({ page, login }) => {
  const me = await viewer(login)
  const a = player()
  const g = name()
  const id = makeGuild(a, [], g)
  invite(a, me)
  const entries = Array.from({ length: 6 }, (_, i) => ({
    rank: i + 1, guild_id: i === 1 ? id : randomUUID(), guild_name: i === 1 ? g : `Rivale ${i + 1}`, member_count: 10 - i,
    score_battles: 1000 * (6 - i), score_wb: 5, total_score: 1000 * (6 - i) + 5,
  }))
  await page.route('**/api/guilds/leaderboard', (r) => r.fulfill({ json: boardBody(id, { entries, user_guild_id: null }) }))
  await open(page)
  const week = regionOf(page, 'Guildes de la semaine')
  await expect(week.getByRole('listitem')).toHaveCount(5)
  await expect(week).toContainText('S53')
  await expect(week.getByRole('listitem').first()).toContainText('Rivale 1')
  await expect(week.getByRole('listitem').first()).toContainText('10 membres')
  await expect(week.getByRole('listitem').first()).toContainText('6 005')
  await expect(week).not.toContainText('Rivale 6')
  await expect(week.getByRole('link', { name: 'Tout le classement' })).toHaveAttribute('href', '/leaderboard')
  const inv = page.getByRole('region', { name: 'Invitations' })
  await expect(inv).toContainText('1 en attente')
  // Membres et rang lus de l'invitation (guild_get, 2480), pas du classement posé : 1 membre, aucun point cette semaine, aucun rang.
  await expect(inv.getByRole('listitem')).toContainText('1 membre')
  await expect(inv.getByRole('listitem')).not.toContainText('cette semaine')
  // Le paragraphe de l'app reste (J4).
  await expect(inv).toContainText('Tu n\'as pas encore de guilde.')
  // Une vente de son chef : la guilde est classée (son rang réel, parmi les guildes du banc).
  sql(`select wm.guild_score_add(:'a', 'wb', 10, now())`, { a: a.uid })
  await open(page)
  await expect(inv.getByRole('listitem')).toContainText(/1 membre · \d+(re|e) cette semaine/)
})

test('accueil : le chat ; l\'entraide en bref (ma demande, « Tu peux aider » : « Donner » → la modale, toast, la ligne part, le vide focalisé) ; compteurs des onglets ; « Toutes les demandes » ouvre l\'onglet Entraide', async ({ page, login }) => {
  const a = await viewer(login)
  const [b, c] = [player(), player()]
  makeGuild(a, [b, c])
  const [x] = giveCopies(a, 'R', 1)
  const title = copyTitle(x)
  wish(b, cardOf(x))
  wish(c, sql(`select id from public.cards where id not in (select card_id from public.user_cards where user_id = :'a') order by wikipedia_title limit 1`, { a: a.uid }))
  const [mineTitle, mineCard] = sql(`select wikipedia_title || '|' || id from public.cards where rarity = 'C' order by wikipedia_title limit 1`).split('|')
  wish(a, mineCard)
  await open(page)
  await expect(page.getByRole('tab', { name: 'Chat' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('log', { name: 'Chat de la guilde' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Entraide 2', exact: true })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Membres 3', exact: true })).toBeVisible()
  const e = brief(page)
  await expect(e).toContainText('Ta demande, depuis aujourd\'hui')
  await expect(e).toContainText(mineTitle)
  await expect(e).toContainText('Aucun don reçu aujourd\'hui')
  // Seules les demandes que je peux aider (c demande une carte que je n'ai pas).
  await expect(e.getByRole('listitem')).toHaveCount(1)
  const help = e.getByRole('listitem').filter({ hasText: `Pour ${b.username}` })
  await expect(help).toContainText(title)
  await expect(help).toContainText('Tu en as 1')
  // Plusieurs « Donner » dans la liste : chacun décrit par sa carte et son destinataire.
  await expect(help.getByRole('button', { name: 'Donner' })).toHaveAccessibleDescription(new RegExp(`Pour ${b.username}`))
  await help.getByRole('button', { name: 'Donner' }).click()
  const d = page.getByRole('dialog', { name: `Donner ${title} à ${b.username} ?` })
  await d.getByRole('button', { name: 'Donner', exact: true }).click()
  await expect(toasts(page)).toContainText(`Don envoyé à ${b.username} : +1 point de karma.`)
  await expect(e.getByText('Aucune demande que tu peux aider pour l\'instant.', { exact: true })).toBeFocused()
  await expect(page.getByRole('tab', { name: 'Entraide 1', exact: true })).toBeVisible()
  await e.getByRole('button', { name: 'Toutes les demandes' }).click()
  const tab = page.getByRole('tab', { name: /^Entraide/ })
  await expect(tab).toHaveAttribute('aria-selected', 'true')
  await expect(tab).toBeFocused()
})

for (const [label, reply] of FAILS) {
  test(`accueil, entraide en bref en échec (${label}) : l'alerte dans son panneau, le chat reste ; « Réessayer » → ma demande, l'onglet focalisé`, async ({ page, login }) => {
    const me = await viewer(login)
    makeGuild(me)
    let fail = true
    await page.route('**/api/guilds/home', (r) => (fail ? r.fulfill(reply) : r.fallback()))
    await open(page)
    await expect(brief(page).getByRole('alert')).toHaveText('L\'entraide n\'a pas pu être chargée.')
    await expect(page.getByRole('log', { name: 'Chat de la guilde' })).toBeVisible()
    fail = false
    await brief(page).getByRole('button', { name: 'Réessayer' }).click()
    await expect(brief(page)).toContainText('Tu ne demandes aucune carte.')
    await expect(page.getByRole('tab', { name: 'Chat' })).toBeFocused()
  })
}

test('accueil : « Inviter un ami » ouvre la modale, sans l\'ami déjà membre ; « Ajouter un ami » mène à /friends', async ({ page, login }) => {
  const me = await viewer(login)
  const [m, f] = [player(), player()]
  makeGuild(me, [m])
  befriend(me, f)
  await open(page)
  const panelInvite = regionOf(page, 'Inviter un ami')
  await expect(panelInvite).toContainText('Seuls tes amis peuvent être invités.')
  await expect(panelInvite.getByRole('link', { name: 'Ajouter un ami' })).toHaveAttribute('href', '/friends')
  await panelInvite.getByRole('button', { name: 'Inviter un ami' }).click()
  await expect(dialog(page).getByRole('button', { name: 'Inviter', exact: true })).toHaveCount(1)
  await expect(dialog(page).getByRole('listitem').filter({ hasText: m.username })).toHaveCount(0)
  await expect(dialog(page).getByRole('listitem').filter({ hasText: f.username })).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(panelInvite.getByRole('button', { name: 'Inviter un ami' })).toBeFocused()
})

test('entraide : « tu peux en aider 1 sur 2 », « Tu en as 2 », motif visible d\'un « Donner » inactif, état du don du jour ; « Changer de carte » remplace ma demande', async ({ page, login }) => {
  const a = await viewer(login)
  const [b, c] = [player(), player()]
  makeGuild(a, [b, c])
  const [x] = giveCopies(a, 'R', 1)
  sql(`update public.user_cards set count = 2 where id = :'x'`, { x })
  wish(b, cardOf(x))
  wish(c, sql(`select id from public.cards where id not in (select card_id from public.user_cards where user_id = :'a') order by wikipedia_title limit 1`, { a: a.uid }))
  const titles = sql(`select wikipedia_title || '|' || id from public.cards where rarity = 'C' order by wikipedia_title limit 2`).split('\n').map((l) => l.split('|'))
  wish(a, titles[0][1])
  await goHelp(page)
  const wishes = regionOf(page, 'Demandes de la guilde')
  await expect(wishes).toContainText('tu peux en aider 1 sur 2')
  await expect(wishes.getByRole('listitem').filter({ hasText: `Demandée par ${b.username}` })).toContainText('Tu en as 2')
  await expect(wishes.getByText('Tu n\'as pas de copie libre de cette carte.', { exact: true })).toBeVisible()
  const mine = regionOf(page, 'Ma demande')
  await expect(mine).toContainText('Les membres qui l\'ont peuvent t\'en donner une copie.')
  await expect(mine).toContainText('Aucun don reçu aujourd\'hui : tu peux en recevoir un.')
  await expect(mine).toContainText('depuis aujourd\'hui')
  await mine.getByRole('button', { name: 'Changer de carte' }).click()
  const d = page.getByRole('dialog', { name: 'Choisir une carte à demander' })
  await d.getByRole('searchbox', { name: 'Rechercher une carte' }).fill(titles[1][0])
  await d.getByRole('searchbox').press('Enter')
  await d.getByRole('button', { name: titles[1][0], exact: true }).click()
  await expect(toasts(page)).toContainText(`Demande enregistrée : ${titles[1][0]}.`)
  await expect(mine.getByRole('heading', { level: 3, name: titles[1][0] })).toBeVisible()
  // La modale rend le focus à son ouvreur, resté là.
  await expect(mine.getByRole('button', { name: 'Changer de carte' })).toBeFocused()
  expect(sql(`select count(*) from public.guild_wishlists where user_id = :'u' and fulfilled_at is null`, { u: a.uid })).toBe('1')
})

test('aides : « Comment ça marche ? » (barème, calcul du score de sa guilde, invitation, chef) ; « L\'entraide » sur l\'onglet Entraide ; sans guilde, l\'aide de l\'adhésion', async ({ page, login, browser, baseURL }) => {
  const me = await viewer(login)
  const id = makeGuild(me)
  await page.route('**/api/guilds/leaderboard', (r) => r.fulfill({ json: boardBody(id) }))
  await open(page)
  await helpButton(page).click()
  const h = page.getByRole('dialog', { name: /^Comment ça marche/ })
  await expect(h).toContainText('par bataille gagnée')
  await expect(h).toContainText('1 point par W gagné aux enchères')
  await expect(h).toContainText('500 + 5 = 505 pts')
  await expect(h).toContainText('Sur invitation.')
  await expect(h).toContainText('Le chef.')
  await page.keyboard.press('Escape')
  await page.getByRole('tab', { name: /^Entraide/ }).click()
  await helpButton(page).click()
  const e = page.getByRole('dialog', { name: 'L\'entraide' })
  await expect(e).toContainText('Une demande à la fois.')
  await expect(e).toContainText('Un don reçu par jour.')
  await page.keyboard.press('Escape')
  // Sans guilde : un autre joueur, dans son contexte.
  const ctx = await browser.newContext()
  try {
    await ctx.addCookies([{ ...cookieFor(player()), url: baseURL! }])
    const op = await ctx.newPage()
    await open(op)
    await helpButton(op).click()
    const n = op.getByRole('dialog', { name: /^Comment ça marche/ })
    await expect(n).toContainText('Pour entrer, deviens ami d\'un membre : il pourra t\'inviter.')
    await expect(n).toContainText('Entraide.')
  } finally {
    await ctx.close()
  }
})

test('saison finie (fin de semaine passée) : la pastille dit « Terminée », jamais « fin dans Terminée »', async ({ page, login }) => {
  const me = await viewer(login)
  const id = makeGuild(me)
  await page.route('**/api/guilds/leaderboard', (r) => r.fulfill({ json: boardBody(id, { week_end: '2026-11-02T00:00:00.000Z', reset_in_ms: 3_600_000 }) }))
  await open(page)
  const badge = page.locator('main').getByText('Saison S53', { exact: true }).locator('..')
  await expect(badge).toContainText('Terminée')
  await expect(badge).not.toContainText('fin dans')
})

test('accueil, 360 px : un message reçu quand le dernier est à l\'écran le montre, sans descendre jusqu\'à l\'entraide', async ({ page, login }) => {
  const me = await viewer(login)
  const a = player()
  const g = makeGuild(me, [a])
  for (let i = 1; i <= 12; i++) say(g, a, `Ligne ${i} du chat`)
  await page.setViewportSize({ width: 360, height: 800 })
  // Défilement instantané (mouvement réduit) : la position se lit tout de suite.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.clock.install()
  await open(page)
  await expect(regionOf(page, 'Entraide').getByRole('heading', { name: 'Tu peux aider' })).toHaveCount(1)
  // Le joueur est en bas du chat : le dernier message au-dessus de la saisie collée.
  await chatLog(page).locator('xpath=..').evaluate((el) => el.scrollIntoView({ block: 'end' }))
  await expect(bubble(page, 'Ligne 12 du chat')).toBeInViewport()
  say(g, a, 'Tout neuf')
  await page.clock.runFor(5_000)
  await expect(bubble(page, 'Tout neuf')).toBeInViewport()
  await expect(field(page)).toBeInViewport()
  await expect(regionOf(page, 'Entraide').getByRole('heading', { name: 'Tu peux aider' })).not.toBeInViewport()
})


// --- Task 15c, revue 0 : défilement du chat, compteur après une nouvelle guilde, lectures du chef et de la modale, sans guilde à 360 px ---

test('accueil, 360 px : un message reçu pendant qu\'on lit l\'entraide, sous le chat, ne fait pas remonter la page', async ({ page, login }) => {
  const me = await viewer(login)
  const a = player()
  const g = makeGuild(me, [a])
  for (let i = 1; i <= 12; i++) say(g, a, `Ligne ${i} du chat`)
  await page.setViewportSize({ width: 360, height: 800 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.clock.install()
  await open(page)
  const help = regionOf(page, 'Entraide').getByRole('heading', { name: 'Tu peux aider' })
  await expect(help).toHaveCount(1)
  // Le joueur lit l'entraide : le dernier message et la saisie sont passés au-dessus de l'écran.
  await help.evaluate((el) => el.scrollIntoView({ block: 'start' }))
  await expect(bubble(page, 'Ligne 12 du chat')).not.toBeInViewport()
  await expect(field(page)).not.toBeInViewport()
  say(g, a, 'Tout neuf')
  await page.clock.runFor(5_000)
  await expect(bubble(page, 'Tout neuf')).toHaveCount(1)
  await expect(help).toBeInViewport()
  await expect(bubble(page, 'Tout neuf')).not.toBeInViewport()
})

test('départ depuis Membres puis nouvelle guilde : l\'onglet Entraide ne garde pas le compteur de l\'ancienne', async ({ page, login }) => {
  const me = await viewer(login)
  const [a, b] = [player(), player()]
  makeGuild(a, [me, b])
  wish(b, sql(`select id from public.cards where rarity = 'C' order by wikipedia_title limit 1`))
  await open(page)
  await expect(page.getByRole('tab', { name: 'Entraide 1', exact: true })).toBeVisible()
  await page.getByRole('tab', { name: /^Membres/ }).click()
  await page.getByRole('button', { name: 'Quitter la guilde' }).click()
  await dialog(page).getByRole('button', { name: 'Quitter', exact: true }).click()
  await expect(page.locator('main')).toContainText('Tu n\'as pas encore de guilde.')
  const g = name()
  await page.getByLabel('Nom de la guilde').fill(g)
  await page.getByRole('button', { name: 'Créer la guilde' }).click()
  await expect(h2(page, g)).toBeFocused()
  // Guilde neuve, son entraide pas encore lue : aucun compteur, jamais celui de l'ancienne guilde.
  await expect(page.getByRole('tab', { name: 'Entraide', exact: true })).toBeVisible()
  await expect(page.getByRole('tab', { name: /^Entraide \d/ })).toHaveCount(0)
})

for (const [label, reply] of FAILS) {
  test(`héros d'un simple membre, lecture du chef en échec (${label}) : aucun nom ni « Chef », la page prête`, async ({ page, login }) => {
    const me = await viewer(login)
    const lead = player()
    const g = name()
    makeGuild(lead, [me], g)
    const isChef = (u: URL) => u.pathname === '/api/guilds/members' && u.searchParams.get('limit') === '1'
    await routeOnce(page, isChef, (r) => r.fulfill(reply))
    const read = page.waitForResponse((r) => isChef(new URL(r.url())))
    await open(page)
    await read
    // La réponse en échec est appliquée (ou jetée) dans la foulée : rien ne doit apparaître ensuite.
    await page.evaluate(() => new Promise((r) => setTimeout(r, 300)))
    const h = hero(page, g)
    await expect(h).toContainText('2 membres')
    await expect(h.getByRole('link', { name: lead.username })).toHaveCount(0)
    await expect(h.getByText('Chef', { exact: true })).toHaveCount(0)
  })

  test(`« Inviter un ami » de l'accueil, membres en échec (${label}) : l'alerte dans la modale ; « Réessayer » → les amis à inviter`, async ({ page, login }) => {
    const me = await viewer(login)
    const f = player()
    makeGuild(me)
    befriend(me, f)
    await routeOnce(page, (u) => u.pathname === '/api/guilds/members', (r) => r.fulfill(reply))
    await open(page)
    await regionOf(page, 'Inviter un ami').getByRole('button', { name: 'Inviter un ami' }).click()
    await expect(dialog(page).getByRole('alert')).toHaveText('Tes amis n\'ont pas pu être chargés.')
    await dialog(page).getByRole('button', { name: 'Réessayer' }).click()
    await expect(dialog(page).getByRole('listitem').filter({ hasText: f.username })).toHaveCount(1)
    await expect(dialog(page).getByRole('button', { name: 'Inviter', exact: true })).toHaveCount(1)
  })
}

test('sans guilde, 360 px : invitation d\'une guilde au nom de 40 caractères sans espace par un pseudo de 24, guildes de la semaine, création → aucun défilement horizontal, cibles de 44 px', async ({ page, login }) => {
  const me = await viewer(login)
  const long = player({ username: longUsername() })
  expect(long.username).toHaveLength(24)
  const g = longGuildName()
  expect(g).toHaveLength(40)
  const id = makeGuild(long, [], g)
  invite(long, me)
  const entries = [{ rank: 1, guild_id: id, guild_name: g, member_count: 1, score_battles: 1_234_500, score_wb: 1_234_500, total_score: 2_469_000 }]
  await page.route('**/api/guilds/leaderboard', (r) => r.fulfill({ json: boardBody(id, { entries, user_guild_id: null }) }))
  await page.setViewportSize({ width: 360, height: 800 })
  await open(page)
  await expect(regionOf(page, 'Invitations').getByRole('listitem')).toContainText(long.username)
  await expect(regionOf(page, 'Guildes de la semaine').getByRole('listitem')).toContainText(g)
  await page.getByLabel('Nom de la guilde').fill(`n${'x'.repeat(39)}`)
  await fits(page)
})

test('présence (O8) : « 2 en ligne » dans l\'en-tête du chat (moi et un membre ; un membre qui la masque, un membre privé non ami ne comptent '
  + 'pas) ; Membres : « En ligne · Membre depuis le … », « Vu il y a 2 h · … », rien pour qui la masque ni pour le membre privé (V9)', async ({ page, login }) => {
  const me = await viewer(login)
  const [on, off, hidden, shy] = [player(), player(), player(), player()]
  // Chef : on (makeGuild le fait ami de chaque membre) ; moi, simple membre, ami du seul chef : shy, privé, n'est pas mon ami.
  makeGuild(on, [me, off, hidden, shy])
  for (const u of [on, hidden, shy]) seenAgo(u, '1 minute')
  seenAgo(off, '2 hours')
  hidePresence(hidden)
  makePrivate(shy)
  await open(page)
  await expect(page.getByRole('region', { name: 'Chat de la guilde' }).getByText('2 en ligne', { exact: true })).toBeVisible()
  await page.getByRole('tab', { name: 'Membres' }).click()
  await expect(memberRows(page)).toHaveCount(5)
  for (const [u, start] of [[me, 'En ligne · Membre depuis le '], [on, 'En ligne · Membre depuis le '], [off, 'Vu il y a 2 h · Membre depuis le '],
    [hidden, 'Membre depuis le '], [shy, 'Membre depuis le ']] as const) {
    await expect(row(page, u.username).locator('small').first()).toHaveText(new RegExp(`^${start.replaceAll(' ', '\\s')}`))
  }
})
