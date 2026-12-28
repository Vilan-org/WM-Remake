import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { type BrowserContext, test as base, expect, type Locator, type Page, type Route } from '@playwright/test'
import type { Backend } from '../contract/harness.ts'
import { latestLink } from '../contract/mail.ts'
import { authCookie, giveCards, hidePresence as hide, makePrivate as privateOf, makeUser, psql, seenAgo as seen } from '../contract/users.ts'

type User = ReturnType<typeof makeUser>

// Écrit par contract/serve.ts au démarrage du banc.
const backend = () => JSON.parse(readFileSync(new URL('../.cache/backend.json', import.meta.url), 'utf8')) as Omit<Backend, 'stop'>

// Présence (2500, O8) : dernière visite il y a `ago` (intervalle SQL : « 2 hours ») ; « Masquer ma présence » cochée ; profil privé.
export const seenAgo = (u: Pick<User, 'uid'>, ago: string): string => seen(backend().databaseUrl, u.uid, ago)
export const hidePresence = (u: Pick<User, 'uid'>): string => hide(backend().databaseUrl, u.uid)
export const makePrivate = (u: Pick<User, 'uid'>): string => privateOf(backend().databaseUrl, u.uid)

// Joueur neuf, confirmé et sans mot de passe, sans session dans le navigateur.
export const makePlayer = (opts?: Parameters<typeof makeUser>[1]): User => makeUser(backend().databaseUrl, opts)

// psql sur la base du banc (variables :'nom', jamais de concaténation).
export const sql = (query: string, vars?: Record<string, string>): string => psql(backend().databaseUrl, query, vars)

// Membre du staff : un joueur de makePlayer avec sa ligne wm.staff (supprimé avec auth.users, en cascade).
export const makeStaff = (role: 'admin' | 'moderator' = 'admin'): User => {
  const u = makePlayer()
  sql(`insert into wm.staff (user_id, role) values (:'uid', :'role')`, { uid: u.uid, role })
  return u
}

// n copies des n premières cartes d'essai de cette rareté (P20) ; renvoie les ids des copies.
export const giveCopies = (u: User, rarity: string, n = 1): string[] => giveCards(backend().databaseUrl, u.uid, rarity, n)

// Copie d'une carte R à image (tests.image_card, B11), au titre unique à fin non numérique ; renvoie l'id de la copie.
export const imageCopy = (u: User): string => sql(`select tests.image_card(:'title') as card \\gset
insert into public.user_cards (user_id, card_id, snapshot_title, snapshot_rarity, snapshot_category, snapshot_atk, snapshot_def)
select :'uid', id, wikipedia_title, rarity, category, atk, def from public.cards where id = :'card' returning id`,
{ uid: u.uid, title: `Zz image e2e ${randomUUID().slice(-12)} z` })

// Titre de la carte d'une copie (nom de son bouton dans les sélecteurs de carte).
export const titleOf = (copy: string): string =>
  sql(`select k.wikipedia_title from public.user_cards uc join public.cards k on k.id = uc.card_id where uc.id = :'copy'`, { copy })

// Région des toasts (components/ui/toast.ts).
export const toasts = (page: Page): Locator => page.locator('#wm-toasts')

// Solde affiché (en-tête au téléphone, pied de la barre latérale au bureau : J1) et boutique qu'il ouvre.
export const balance = (page: Page): Locator => page.locator('button[title="Ouvrir la boutique"]').filter({ visible: true })
export const shop = (page: Page): Locator => page.getByRole('dialog', { name: 'Boutique' })

// Suffixe unique des ids de Stripe du banc (`cs_test_bench_…`, `sub_bench_…`).
export const hex = (): string => randomUUID().replaceAll('-', '')

// Lecture en échec (règle 12 du M6c) : une erreur, puis un 2xx illisible.
export const FAILS = [['500', { status: 500 }], ['200 illisible', { status: 200, body: 'x' }]] as const

// Issue incertaine d'une écriture (lib/api.ts), lue avec une espace ordinaire : Playwright normalise les espaces des chaînes.
export const UNSURE = 'L\'action n\'a pas été confirmée : elle a peut-être eu lieu.'

// Clavier seul : focus, puis Entrée.
export async function press(target: Locator): Promise<void> {
  await target.focus()
  await target.press('Enter')
}

// Recherche du marché, envoyée par Entrée.
export async function searchAuctions(page: Page, text: string): Promise<void> {
  const field = page.getByRole('searchbox', { name: 'Rechercher une enchère' })
  await field.fill(text)
  await field.press('Enter')
}

// Retour de l'onglet au premier plan : les relectures (boutique, cloche, lib/poll.ts) partent tout de suite.
export const comeBack = (page: Page): Promise<boolean> => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))

// Amis par SQL (P20) : une ligne accepted, `a` demandeur ; renvoie son id.
export const befriend = (a: User, b: User): string =>
  sql(`insert into public.friendships (requester_id, addressee_id, status) values (:'a', :'b', 'accepted') returning id`, { a: a.uid, b: b.uid })

// Message de `from` à `to`, posé par SQL ; renvoie son id.
export const say = (from: Pick<User, 'uid'>, to: Pick<User, 'uid'>, content: string): string =>
  sql(`insert into public.chat_messages (sender_id, recipient_id, content) values (:'f', :'t', :'c') returning id`, { f: from.uid, t: to.uid, c: content })

// Guilde par les fonctions (P20) : chaque membre est ami du chef, invité puis inscrit ; renvoie l'id de la guilde.
// L'appelant la supprime avant les auth.users (Global Constraints, E2E).
export const makeGuild = (leader: User, members: User[] = [], name = `Guilde ${randomUUID().slice(0, 8)}`): string => {
  for (const m of members) befriend(leader, m)
  const id = sql(`select wm.guild_create(:'l', :'n') -> 'guild' ->> 'id'`, { l: leader.uid, n: name })
  for (const m of members) {
    sql(`select wm.guild_invite(:'l', :'m')`, { l: leader.uid, m: m.uid })
    sql(`select wm.guild_join(:'m', :'g')`, { m: m.uid, g: id })
  }
  return id
}

// Cookie de session d'un joueur de makePlayer, pour son propre contexte de navigateur (P22).
export const cookieFor = (u: User) => authCookie(backend(), u.uid)

// Carte neuve sans image, au titre `t` (unique par test) ; l'appelant la supprime après ses copies (clé sans cascade). Renvoie son id.
export const makeCard = (t: string, rarity = 'C'): string => sql(`insert into public.cards (wikipedia_title, wikipedia_url, rarity, atk, def, category, summary)
values (:'t', 'https://fr.wikipedia.org/wiki/' || replace(:'t', ' ', '_'), :'rarity', 100, 100, 'Essai', 'Résumé') returning id`, { t, rarity })

// Enchère active de 1 h, mise de départ `base`, d'une copie neuve de `card` accordée au vendeur `seller` (vérifié : M3-13) ; renvoie son id.
export const sellCopy = (seller: Pick<User, 'uid'>, card: string, base = 10): string => sql(`select from wm.grant_copy(:'s', :'card', false) \\g /dev/null
select wm.create_auction(:'s', :'card', :'base'::int, 60) ->> 'id'`, { s: seller.uid, card, base: String(base) })

// Éléments [{user_card_id, card_id, offered_by}] de ces copies, une unité chacune, offertes par leur propriétaire.
const TRADE_ITEMS = `(select jsonb_agg(jsonb_build_object('user_card_id', id, 'card_id', card_id, 'offered_by', user_id) order by id)
from public.user_cards where id = any(string_to_array(:'copies', ',')::uuid[]))`
// Échange de `from` vers `to` par wm.create_trade (contre-offre si `parent`) ; renvoie son id.
export const proposeTrade = (from: Pick<User, 'uid'>, to: Pick<User, 'uid'>, copies: string[], { iwb = 0, rwb = 0, parent = '' } = {}): string =>
  sql(`select wm.create_trade(:'a', :'b', ${TRADE_ITEMS}, :'iwb'::int, :'rwb'::int, nullif(:'parent', '')::uuid) ->> 'id'`,
    { a: from.uid, b: to.uid, copies: copies.join(','), iwb: String(iwb), rwb: String(rwb), parent })
// accept, decline ou cancel par wm.trade_action, au nom de `by` (« ailleurs », hors de la page) ; renvoie le statut.
export const tradeAction = (by: Pick<User, 'uid'>, trade: string, action: string): string =>
  sql(`select wm.trade_action(:'u', :'t', :'a') ->> 'status'`, { u: by.uid, t: trade, a: action })

// Achat de 2 500 wikibidous posé comme le ferait le webhook de Stripe (G18) : la ligne d'achat de la session de Checkout et son crédit en
// une seule instruction, invariants intacts (shop.spec.ts, rappel du solde de trades.spec.ts).
export const credit = (uid: string, session: string): string => sql(`with p as (
  insert into wm.purchases (session_id, user_id, item, amount, currency, wb) values (:'s', :'u', 'wb_2500', 499, 'cad', 2500) returning user_id
) select wm.wallet_apply(:'u', 2500, 'stripe', 'stripe:' || :'s') from p`, { u: uid, s: session })

// Cible tactile de 44 px à 0,01 près (D§8.6).
export const MIN_TARGET = 44 - 0.01
// Chaque élément affiché fait 44 px au moins, en largeur comme en hauteur.
export async function expectTargets(...els: Locator[]): Promise<void> {
  for (const el of els) {
    const box = (await el.boundingBox())!
    expect(Math.min(box.width, box.height), await el.textContent() ?? '').toBeGreaterThanOrEqual(MIN_TARGET)
  }
}

// Les plus longs admis, sans espace et uniques : pseudo de 24 caractères (wm.username_problem) et nom de guilde de 40 (public.guilds).
export const longUsername = (): string => `w${randomUUID().replaceAll('-', '').slice(0, 23)}`
export const longGuildName = (): string => `g${randomUUID().replaceAll('-', '').slice(0, 31)}abcdefgh`

// Ni la page ni main, ni chaque élément de `scopes`, ne défilent en largeur (D§8.6).
export async function noSideScroll(page: Page, ...scopes: string[]): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  for (const el of ['main', ...scopes]) expect(await page.locator(el).evaluate((e) => e.scrollWidth <= e.clientWidth), el).toBe(true)
}

// { times: 1 } qui reste tout le test (les requêtes suivantes : fallback) : son expiration envoie Fetch.disable, et Chromium perd parfois une requête en vol.
// `when` : seule la première requête qui le vérifie est prise (une méthode sur une adresse partagée par GET et PATCH).
export async function routeOnce(page: Page, url: Parameters<Page['route']>[0], handler: (route: Route) => unknown,
  when: (route: Route) => boolean = () => true): Promise<void> {
  let used = false
  await page.route(url, (route) => {
    if (used || !when(route)) return route.fallback()
    used = true
    return handler(route)
  })
}

// Réponse réelle d'une lecture JSON, réécrite par `edit` : aucune donnée partagée modifiée (paquet d'une carte, règles, maintenance).
export async function rewriteJson<T>(page: Page | BrowserContext, url: string, edit: (body: T) => void): Promise<void> {
  await page.route(url, async (route) => {
    const res = await route.fetch()
    const body = await res.json()
    edit(body)
    await route.fulfill({ response: res, json: body })
  })
}

// GET /api/shop : la config (wm.config) est globale à la base partagée par les workers, jamais touchée ici.
// Paquets (règles de l'aide, offre Pro), boîte de vente (anti-snipe), boutique en maintenance.
export const rewriteShop = (page: Page, edit: (body: { rules: Record<string, unknown>; me: Record<string, unknown>; maintenance: boolean }) => void) =>
  rewriteJson(page, '**/api/shop*', edit)

// GET /api/admin/health : le banc n'a pas pg_cron, et un écart d'invariant posé en base serait vu des autres workers. Une tâche dans chaque état,
// dont un échec sans heure (connexion jamais aboutie), un règlement fini après le début de la lecture (retard négatif), un catalogue de 23 jours et
// deux écarts.
export const rewriteHealth = (page: Page): Promise<void> => {
  const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString()
  const job = (name: string, last_status: string | null, last_at: string | null, active = true) => ({ name, active, last_at, last_status })
  return rewriteJson<object>(page, '**/api/admin/health', (h) => Object.assign(h, {
    settle_lag_s: -11, catalog_at: ago(23 * 24 * 60),
    jobs: [job('wm-battle-expire', 'failed', ago(7.5)), job('wm-purge', 'succeeded', ago(150), false), job('wm-push-wake', 'running', ago(0)),
      job('wm-settle', 'succeeded', ago(5.5)), job('wm-trade-expire', 'failed', null), job('wm-wishlist-alerts', null, null)],
    invariants: [{ check: 'ledger_balance', user_id: '3f2b8c1e-5d47-4a90-9c36-0b1e7a2d4f58', balance: 4, ledger_sum: 5, discard_wb: 0 },
      { check: 'reservation', auction_id: '9d0c6a72-18e4-4b5f-8a3d-6c2f1e0b7a94', current_bid: 120, unrefunded: [120, 90] }],
  }))
}

// Laisse la page traiter une réponse déjà reçue (promesse, rendu React, image suivante) avant de vérifier qu'elle n'a rien changé.
export const settle = (page: Page): Promise<unknown> => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 50))))

// Page de l'espace admin lue. Derrière la garde du staff, la copie envoyée par le serveur attend, cachée hors de <main>, jusqu'à 300 ms (React) :
// getByLabel et getByText la compteraient en double.
export async function staffReady(page: Page): Promise<void> {
  await page.locator('main [data-ready]').filter({ visible: true }).waitFor()
  await expect(page.locator('body > div[hidden][id^="S:"]')).toHaveCount(0)
}

// login() crée un joueur neuf (makeUser) et pose son cookie de session : aucun état partagé entre tests ni workers.
export const test = base.extend<{ login: (opts?: Parameters<typeof makeUser>[1]) => Promise<User> }>({
  // Un sondage peut laisser un gestionnaire page.route en vol à la fin du test : sa lecture d'une réponse déjà jetée échouerait à sa place.
  page: async ({ page }, provide) => {
    await provide(page)
    await page.unrouteAll({ behavior: 'ignoreErrors' })
  },
  login: async ({ context, baseURL }, provide) => {
    await provide(async (opts) => {
      const b = backend()
      const user = makeUser(b.databaseUrl, opts)
      const cookie = authCookie(b, user.uid)
      // Au-delà, @supabase/ssr découpe le cookie en morceaux (.0, .1…) : ce cookie unique ne serait plus lu.
      expect(cookie.value.length, 'cookie de session trop long pour un seul morceau').toBeLessThan(3180)
      await context.addCookies([{ ...cookie, url: baseURL! }])
      return user
    })
  },
})

// Un <Link> de Next cliqué avant l'hydratation est un <a> nu : rechargement complet, qui sort de l'historique SPA (Activity perdue).
export async function hydrated(link: Locator): Promise<void> {
  await expect.poll(() => link.evaluate((a) => Object.keys(a).some((k) => k.startsWith('__reactProps')))).toBe(true)
}

export type Account = { username: string; email: string; password: string }

// Compte neuf par test : aucun état partagé entre workers.
export function fresh(): Account {
  const id = randomUUID().slice(-12)
  return { username: `e2e_${id}`, email: `e2e_${id}@test.local`, password: 'mot-de-passe-e2e' }
}

// Textes exacts des deux cases de l'inscription (R§2.1).
export const AGE = 'Je confirme avoir au moins 18 ans et je comprends que les cartes proviennent de Wikipédia et peuvent inclure du contenu sensible.'
export const TERMS = 'J\'accepte les Conditions d\'utilisation et les Règles de la communauté.'

// Champs de l'inscription affichée ; fillSignup : page chargée d'abord.
export async function fillAccount(page: Page, a: Account): Promise<Locator> {
  const form = page.locator('form#signup-form')
  await form.locator('#username').fill(a.username)
  await form.locator('#email').fill(a.email)
  await form.locator('#password').fill(a.password)
  return form
}

export async function fillSignup(page: Page, a: Account): Promise<Locator> {
  await page.goto('/signup')
  return fillAccount(page, a)
}

// Cases cochées et envoi, jusqu'à l'étape du code : le compte existe mais n'est pas confirmé.
export async function submitSignup(form: Locator): Promise<void> {
  await form.getByLabel(AGE, { exact: true }).check()
  await form.getByLabel(TERMS, { exact: true }).check()
  await form.getByRole('button', { name: 'Créer mon compte' }).click()
  await expect(form.page().locator('#signup-otp-code')).toBeVisible()
}

export async function signUp(page: Page, a: Account = fresh()): Promise<Account> {
  await submitSignup(await fillSignup(page, a))
  return a
}

export async function enterCode(page: Page, code: string, to = '/pulls'): Promise<void> {
  await page.locator('#signup-otp-code').fill(code)
  await page.getByRole('button', { name: 'Valider le code' }).click()
  await expect(page).toHaveURL(to)
}

// Confirmation réelle, dont la réponse porte un autre pseudo que celui saisi : l'inscription était déjà en attente pour l'adresse.
export const confirmedAs = (page: Page, username: string): Promise<void> =>
  rewriteJson<{ user: { user_metadata: { username: string } } }>(page, '**/auth/v1/verify', (b) => { b.user.user_metadata.username = username })

// L'enregistrement du mot de passe (PUT /user), une fois : coupé avant le serveur, ou après lui (reached : réponse perdue).
export const cutPassword = (page: Page, reached = false): Promise<void> => routeOnce(page, '**/auth/v1/user', async (r) => {
  if (reached) await r.fetch()
  await r.abort()
}, (r) => r.request().method() === 'PUT')

export async function logIn(page: Page, email: string, password: string) {
  await page.getByLabel('Adresse courriel').fill(email)
  await page.getByLabel('Mot de passe', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Se connecter' }).click()
}

// Lien « Mot de passe oublié ? » demandé dans cette page pour un joueur de makePlayer, tel que le courriel le porte.
export async function askLink(page: Page, u: { uid: string }): Promise<string> {
  const email = `${u.uid}@test.local`
  await page.goto('/forgot-password')
  await page.getByLabel('Adresse courriel').fill(email)
  await page.getByRole('button', { name: 'Envoyer le lien' }).click()
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText('Lien envoyé')
  return latestLink(email)
}

export { expect }
