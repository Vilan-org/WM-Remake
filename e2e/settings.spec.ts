import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { Locator, Page, Request, Route } from '@playwright/test'
import { brand } from '../lib/brand.ts'
import {
  befriend, cookieFor, expect, expectTargets, FAILS, giveCopies, hex, hydrated, imageCopy, logIn, makePlayer, MIN_TARGET, noSideScroll, routeOnce,
  settle, sql, test, titleOf, toasts, UNSURE,
} from './fixtures'
import { latestLink } from '../contract/mail.ts'
import { stubPush } from './push-stub'

const fresh = (prefix: string) => `${prefix}_${randomUUID().slice(-12)}`
const pseudo = (page: Page) => page.getByLabel('Pseudo', { exact: true })
const savePseudo = (page: Page) => page.getByRole('button', { name: 'Enregistrer le pseudo' })
// Lectures de /settings finies (e2e/a11y.spec.ts:36).
const READY = 'main:has(#settings-username):has(input[name="sounds"]):has(section[aria-labelledby="settings-subscription"][data-ready]) section[aria-labelledby="settings-notifications"][data-ready]'
// Sommaire (Task 16a du M6c) : une ancre par section, dans l'ordre de la maquette.
const sommaire = (page: Page) => page.getByRole('navigation', { name: 'Sections des paramètres' })
const SECTIONS = [
  ['Profil', 'settings-profile'], ['Compte', 'settings-account'], ['Notifications', 'settings-notifications'], ['Préférences', 'settings-prefs'],
  ['Abonnement', 'settings-subscription'], ['Contact', 'settings-contact'], ['Déconnexion et compte', 'settings-session'],
] as const
const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
// Pied de la barre latérale : pseudo et avatar lus de la boutique.
const foot = (page: Page) => page.locator('nav.hidden .side-foot')
const prefsSaved = (page: Page) =>
  page.waitForResponse((r) => new URL(r.url()).pathname === '/api/settings/preferences' && r.request().method() === 'POST')

test('pseudo : un changement vers un pseudo libre réussit, le second est refusé pendant 30 jours', async ({ page, login }) => {
  const { uid, username } = await login()
  await page.goto('/settings')
  await expect(page.locator('main h1')).toHaveText('Paramètres')
  // Le sommaire remplace la liste d'un seul onglet « Général » (E11).
  await expect(page.getByRole('tablist')).toHaveCount(0)
  await expect(sommaire(page).getByRole('link')).toHaveText(SECTIONS.map(([t]) => t))
  for (const [t, id] of SECTIONS) await expect(sommaire(page).getByRole('link', { name: t, exact: true })).toHaveAttribute('href', `#${id}`)
  for (const h of [...SECTIONS.map(([t]) => t), 'Mes données', 'Supprimer mon compte']) await expect(page.getByRole('heading', { name: h, exact: true })).toBeVisible()
  await expect(pseudo(page)).toHaveValue(username)
  // Inchangé : rien à enregistrer.
  await expect(savePseudo(page)).toBeDisabled()

  const next = fresh('n')
  await pseudo(page).fill(next)
  await savePseudo(page).click()
  await expect(page.getByRole('status').filter({ hasText: 'Pseudo modifié.' })).toBeVisible()
  expect(sql(`select username from public.profiles where id = :'uid'`, { uid })).toBe(next)
  await expect(savePseudo(page)).toBeFocused()
  // Le pied de la barre latérale suit, sans navigation.
  await expect(foot(page)).toContainText(next)

  await pseudo(page).fill(fresh('m'))
  await savePseudo(page).click()
  await expect(page.locator('main').getByRole('alert')).toContainText('Un seul changement de pseudo tous les 30 jours.')
  await expect(pseudo(page)).toHaveAttribute('aria-invalid', 'true')
  // Entrer puis sortir du champ sans rien taper : la pré-vérification (pseudo libre) n'efface pas le refus du serveur.
  await pseudo(page).focus()
  const checked = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/username-available')
  await pseudo(page).blur()
  expect(await (await checked).json()).toEqual({ available: true })
  await settle(page)
  await expect(page.locator('main').getByRole('alert')).toContainText('Un seul changement de pseudo tous les 30 jours.')
  expect(sql(`select username from public.profiles where id = :'uid'`, { uid })).toBe(next)
})

test('pseudo : pré-vérification au départ du champ, sautée pour la seule casse du sien', async ({ page, login }) => {
  const { uid, username } = await login()
  const other = makePlayer()
  await page.goto('/settings')
  await expect(pseudo(page)).toHaveValue(username)
  const checks: string[] = []
  page.on('request', (r) => { if (new URL(r.url()).pathname === '/api/username-available') checks.push(new URL(r.url()).searchParams.get('u')!) })

  // Pseudo d'un autre : refusé avant l'envoi.
  await pseudo(page).fill(other.username.toUpperCase())
  await pseudo(page).blur()
  await expect(page.locator('main').getByRole('alert')).toHaveText('Ce pseudo est déjà pris')
  expect(checks).toEqual([other.username.toUpperCase()])

  // Sa propre casse : la route anonyme le dirait pris, aucune pré-vérification, le serveur accepte.
  await pseudo(page).fill(username.toUpperCase())
  await expect(page.locator('main').getByRole('alert')).toHaveCount(0)
  await pseudo(page).blur()
  await savePseudo(page).click()
  await expect(page.getByRole('status').filter({ hasText: 'Pseudo modifié.' })).toBeVisible()
  expect(checks).toEqual([other.username.toUpperCase()])
  expect(sql(`select username from public.profiles where id = :'uid'`, { uid })).toBe(username.toUpperCase())
})

test('préférences : images sensibles, sons et profil public enregistrés', async ({ page, login }) => {
  const { uid } = await login()
  await page.goto('/settings')
  const hide = page.getByRole('checkbox', { name: 'Masquer les images sensibles', exact: true })
  const sounds = page.getByRole('checkbox', { name: 'Sons', exact: true })
  const pub = page.getByRole('checkbox', { name: 'Profil public', exact: true })
  await expect(hide).toBeChecked()
  let saved = prefsSaved(page)
  await hide.uncheck()
  expect((await saved).ok()).toBe(true)
  await page.reload()
  await expect(hide).not.toBeChecked()

  for (const box of [sounds, pub]) {
    await expect(box).toBeChecked()
    saved = prefsSaved(page)
    await box.uncheck()
    expect((await saved).ok()).toBe(true)
  }
  const row = () => sql(`select u.sounds, u.hide_sensitive, p.is_public from wm.user_prefs u join public.profiles p on p.id = u.user_id where u.user_id = :'uid'`, { uid })
  expect(row()).toBe('f|f|f')
  saved = prefsSaved(page)
  await sounds.check()
  expect((await saved).ok()).toBe(true)
  expect(row()).toBe('t|f|f')
})

test('préférences : un enregistrement refusé revient en arrière, une lecture en échec se réessaie, une réponse perdue relit la valeur', async ({ page, login }) => {
  const { uid } = await login()
  // Routes désarmées par phase, jamais retirées : un unroute enverrait Fetch.disable (routeOnce).
  let phase = 1
  await page.route('**/api/settings/preferences', (route) => (phase === 1 && route.request().method() === 'GET' ? route.abort() : route.fallback()))
  await page.goto('/settings')
  const section = page.locator('section', { has: page.getByRole('heading', { name: 'Préférences' }) })
  await expect(section.getByRole('alert')).toHaveText('Tes préférences n\'ont pas pu être chargées.')
  phase = 2
  await section.getByRole('button', { name: 'Réessayer' }).click()
  const sounds = page.getByRole('checkbox', { name: 'Sons', exact: true })
  await expect(sounds).toBeChecked()
  await expect(page.getByRole('heading', { name: 'Préférences', exact: true })).toBeFocused()

  // 200, mais le serveur garde l'autre valeur : pas de « Préférence enregistrée. », la case revient, l'erreur est dite.
  await page.route('**/api/settings/preferences', (route) => (phase === 2 && route.request().method() === 'POST'
    ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ sounds: true, hide_sensitive: true, is_public: true }) })
    : route.fallback()))
  await sounds.click()
  await expect(section.getByRole('alert')).toHaveText('Ta préférence n\'a pas pu être enregistrée.')
  await expect(sounds).toBeChecked()
  await expect(section.getByRole('status')).toHaveText('')
  phase = 3

  // 500 après l'enregistrement (réponse perdue) : issue inconnue, dite comme telle (B12), et la case prend la valeur relue.
  await page.route('**/api/settings/preferences', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    await route.fetch()
    await route.fulfill({ status: 500, contentType: 'application/json', body: '{}' })
  })
  await sounds.click()
  await expect(section.getByRole('alert')).toHaveText(UNSURE)
  await expect(sounds).not.toBeChecked()
  expect(sql(`select sounds from wm.user_prefs where user_id = :'uid'`, { uid })).toBe('f')
})

// Le formulaire du mot de passe se replie sous « Changer » (M parametres.html) : <details>, ouvert sans JavaScript.
const openPassword = (page: Page) => page.locator('main summary', { hasText: 'Mot de passe' }).click()

test('mot de passe : le nouveau permet de se reconnecter ; « Se déconnecter » mène à /login', async ({ page, login }) => {
  const { uid } = await login()
  await page.goto('/settings')
  const change = page.getByRole('button', { name: 'Changer le mot de passe' })
  await expect(change).toBeHidden()
  await openPassword(page)
  await page.getByLabel('Nouveau mot de passe', { exact: true }).fill('nouveau-mdp-e2e')
  await page.getByLabel('Confirme le nouveau mot de passe').fill('autre-mdp-e2e')
  await change.click()
  await expect(page.locator('main').getByRole('alert')).toHaveText('Les deux mots de passe ne correspondent pas.')

  await page.getByLabel('Confirme le nouveau mot de passe').fill('nouveau-mdp-e2e')
  await change.click()
  await expect(page.getByRole('status').filter({ hasText: 'Mot de passe modifié.' })).toBeVisible()
  await expect(page.getByLabel('Nouveau mot de passe', { exact: true })).toHaveValue('')

  await page.getByRole('button', { name: 'Se déconnecter' }).click()
  await expect(page).toHaveURL('/login')
  await page.goto('/settings')
  await expect(page).toHaveURL('/login?next=%2Fsettings')

  await page.goto('/login')
  await page.getByLabel('Adresse courriel').fill(`${uid}@test.local`)
  await page.getByLabel('Mot de passe', { exact: true }).fill('nouveau-mdp-e2e')
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await expect(page).toHaveURL('/pulls')
})

test('« Se déconnecter — De cet appareil. » : la session d\'un autre appareil reste ouverte', async ({ page, browser, baseURL }) => {
  const { uid } = makePlayer()
  trash.push(uid)
  const password = 'mot-de-passe-e2e'
  sql(`update auth.users set encrypted_password = extensions.crypt(:'p', extensions.gen_salt('bf')) where id = :'u'`, { u: uid, p: password })
  const sessions = () => sql(`select count(*) from auth.sessions where user_id = :'u'`, { u: uid })
  const ctx = await browser.newContext({ baseURL })
  try {
    for (const p of [await ctx.newPage(), page]) {
      await p.goto('/login')
      await logIn(p, `${uid}@test.local`, password)
      await p.waitForURL('**/pulls')
    }
    expect(sessions()).toBe('2')
    await page.goto('/settings')
    await page.locator('main').getByRole('button', { name: 'Se déconnecter' }).click()
    await expect(page).toHaveURL('/login')
    expect(sessions()).toBe('1')
  } finally {
    await ctx.close()
  }
})

for (const [label, reply] of FAILS) {
  test(`préférences : lecture en échec (${label}) → l'alerte et « Réessayer » dans la section`, async ({ page, login }) => {
    trash.push((await login()).uid)
    // La coquille lit aussi les préférences (lib/prefs.ts) : toutes les lectures échouent jusqu'à « Réessayer ».
    let fails = true
    await page.route('**/api/settings/preferences', (r) => (fails ? r.fulfill(reply) : r.fallback()))
    await page.goto('/settings')
    const section = region(page, 'Préférences')
    await expect(section.getByRole('alert')).toHaveText('Tes préférences n\'ont pas pu être chargées.')
    fails = false
    await section.getByRole('button', { name: 'Réessayer' }).click()
    await expect(section.getByRole('checkbox', { name: 'Sons', exact: true })).toBeChecked()
  })
}

test('préférences : une relecture partie pendant un enregistrement ne l\'écrase pas en revenant après lui', async ({ page, login }) => {
  await login()
  await page.goto('/settings')
  const sounds = page.getByRole('checkbox', { name: 'Sons', exact: true })
  await expect(sounds).toBeChecked()
  const held: { POST?: Route; GET?: Route } = {}
  await page.route('**/api/settings/preferences', (route) => { held[route.request().method() as 'POST' | 'GET'] = route })
  await sounds.click()
  await expect.poll(() => !!held.POST).toBe(true)
  // Page quittée puis rouverte (Activity) pendant l'enregistrement : la relecture part avant sa fin.
  await page.locator('nav.hidden').getByRole('link', { name: 'Paquets' }).click()
  await expect(page).toHaveURL('/pulls')
  await page.locator('nav.hidden').getByRole('link', { name: 'Paramètres' }).click()
  await expect(page).toHaveURL('/settings')
  await expect.poll(() => !!held.GET).toBe(true)
  await held.POST!.continue()
  await expect(page.getByRole('status').filter({ hasText: 'Préférence enregistrée.' })).toBeVisible()
  await expect(sounds).not.toBeChecked()
  // La relecture revient ensuite avec l'ancienne valeur.
  const stale = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/settings/preferences' && r.request().method() === 'GET')
  await held.GET!.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ sounds: true, hide_sensitive: true, is_public: true }) })
  await (await stale).finished()
  await settle(page)
  await expect(sounds).not.toBeChecked()
})

test.describe('avant l\'hydratation (JavaScript coupé)', () => {
  test.use({ javaScriptEnabled: false })
  test('mot de passe : jamais envoyé nativement, donc jamais dans une adresse', async ({ page, login }) => {
    await login()
    const urls: string[] = []
    page.on('request', (r) => urls.push(r.url()))
    await page.goto('/settings')
    await openPassword(page)
    await page.getByLabel('Nouveau mot de passe', { exact: true }).fill('fuite-mdp-e2e')
    await page.getByLabel('Confirme le nouveau mot de passe').fill('fuite-mdp-e2e')
    // Une absence ne se prouve qu'avec une borne : un envoi natif (GET ou POST, mot de passe dans l'adresse ou le corps)
    // partirait aussitôt après Entrée ; JavaScript coupé, aucune autre requête n'est attendue.
    const sent = page.waitForRequest(() => true, { timeout: 2000 }).catch(() => null)
    await page.getByLabel('Confirme le nouveau mot de passe').press('Enter')
    expect((await sent)?.url() ?? null).toBeNull()
    expect(urls.filter((u) => u.includes('settings-password'))).toEqual([])
    await expect(page.getByRole('button', { name: 'Changer le mot de passe' })).toBeDisabled()
    await expect(page).toHaveURL('/settings')
  })
})

// Section « Notifications » (Task 14) : familles en opt-in (M4b-13, B17), abonnement de l'appareil (B18), push simulé (B19).
const trash: string[] = []
test.afterEach(() => void sql(`delete from auth.users where id = any(string_to_array(:'uids', ',')::uuid[])`, { uids: trash.splice(0).join(',') }))
const PREFS = '/api/settings/notifications'
const SUBSCRIBE = '/api/push/subscribe'
// Batailles, Succès et Guilde : 2490 (O10).
const FAMILIES = ['Messages', 'Échanges', 'Amis', 'Marché', 'Batailles', 'Succès', 'Guilde']
const ACTIVE = 'Notifications activées sur cet appareil.'
const FAILED = 'L\'activation a échoué, réessaie.'
const push = (page: Page) => page.locator('section[aria-labelledby="settings-notifications"]')
const family = (page: Page, name: string) => push(page).getByRole('checkbox', { name, exact: true })
const activate = (page: Page) => push(page).getByRole('button', { name: 'Activer sur cet appareil' })
const deactivate = (page: Page) => push(page).getByRole('button', { name: 'Désactiver sur cet appareil' })
const is = (method: string, path: string) => (r: Request) => r.method() === method && new URL(r.url()).pathname === path
const onBody = (page: Page) => page.evaluate(() => document.activeElement === document.body)
const pushTypes = (uid: string) => sql(`select push_types from wm.notification_prefs where user_id = :'uid'`, { uid })
const rows = (endpoint: string) => sql(`select user_id from public.push_subscriptions where endpoint = :'endpoint'`, { endpoint })
// Requêtes d'une méthode et d'un chemin, dans l'ordre d'envoi.
function record(page: Page, method: string, path: string): Request[] {
  const seen: Request[] = []
  page.on('request', (r) => { if (is(method, path)(r)) seen.push(r) })
  return seen
}
async function openPush(page: Page) {
  await page.goto('/settings')
  await push(page).and(page.locator('[data-ready]')).waitFor()
}
async function big(target: Locator) {
  const box = (await target.boundingBox())!
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
}
// Une case cochée ou décochée : le POST de la liste entière, attendu jusqu'à sa réponse.
async function toggle(page: Page, name: string, on: boolean): Promise<unknown> {
  const sent = page.waitForResponse((r) => is('POST', PREFS)(r.request()))
  await (on ? family(page, name).check() : family(page, name).uncheck())
  return (await sent).request().postDataJSON()
}

test('push : sept familles décochées, « Activer » inactif ; « Messages » puis « Activer » → un abonnement, aucune préférence de plus ; « Désactiver » → DELETE ; cibles ≥ 44 px', async ({ page, login }) => {
  const { uid } = await login()
  trash.push(uid)
  const endpoint = await stubPush(page)
  const subs = record(page, 'POST', SUBSCRIBE)
  const prefs = record(page, 'POST', PREFS)
  await openPush(page)
  await expect(push(page).getByRole('heading')).toHaveText('Notifications')
  await expect(push(page)).toContainText('Ces choix valent pour tous tes appareils.')
  for (const f of FAMILIES) await expect(family(page, f)).not.toBeChecked()
  await expect(activate(page)).toHaveAttribute('aria-disabled', 'true')
  await expect(activate(page)).toHaveAccessibleDescription('Coche d\'abord au moins une famille.')
  // Inactif : Entrée n'abonne rien (compté à la fin : un seul POST, celui du clic qui suit « Messages »).
  await activate(page).focus()
  await page.keyboard.press('Enter')

  expect(await toggle(page, 'Messages', true)).toEqual({ push_types: ['chat_message'] })
  await expect(activate(page)).not.toHaveAttribute('aria-disabled')
  await activate(page).click()
  await expect(push(page).getByRole('status')).toHaveText(ACTIVE)
  await expect(deactivate(page)).toBeFocused()
  expect(subs.map((r) => r.postDataJSON().endpoint)).toEqual([endpoint])
  expect(prefs).toHaveLength(1)
  for (const f of FAMILIES) await (f === 'Messages' ? expect(family(page, f)).toBeChecked() : expect(family(page, f)).not.toBeChecked())
  expect(pushTypes(uid)).toBe('{chat_message}')
  expect(rows(endpoint)).toBe(uid)
  await big(deactivate(page))
  for (const label of await push(page).locator('label').all()) await big(label)
  await expect(push(page).locator('label')).toHaveCount(FAMILIES.length)

  const removed = page.waitForRequest(is('DELETE', SUBSCRIBE))
  await deactivate(page).click()
  expect((await removed).postDataJSON()).toEqual({ endpoint })
  await expect(activate(page)).toBeFocused()
  await expect(push(page).getByRole('status')).toHaveText('')
  await big(activate(page))
  expect(rows(endpoint)).toBe('')
  expect(await onBody(page)).toBe(false)
  expect(subs).toHaveLength(1)
})

test('push : « Marché » écrit ses 5 types en bloc, décoché les retire ; « Échanges » à l\'issue incertaine → le texte du B12, puis la case relue', async ({ page, login }) => {
  const { uid } = await login()
  trash.push(uid)
  await stubPush(page)
  await openPush(page)
  await toggle(page, 'Messages', true)
  expect(await toggle(page, 'Marché', true)).toEqual({ push_types: ['auction_outbid', 'auction_sold', 'auction_unsold', 'auction_won', 'chat_message', 'wishlist_listed'] })
  await expect(family(page, 'Marché')).toBeChecked()
  expect(await toggle(page, 'Marché', false)).toEqual({ push_types: ['chat_message'] })
  await expect(family(page, 'Marché')).not.toBeChecked()
  expect(pushTypes(uid)).toBe('{chat_message}')

  // Le serveur enregistre, la réponse se perd : l'incertitude dite, puis la liste relue par GET.
  await routeOnce(page, `**${PREFS}`, async (r) => {
    await r.fetch()
    await r.fulfill({ status: 500 })
  }, (r) => r.request().method() === 'POST')
  const reread = page.waitForRequest(is('GET', PREFS))
  await family(page, 'Échanges').check()
  await reread
  await expect(push(page).getByRole('alert')).toHaveText(UNSURE)
  await expect(family(page, 'Échanges')).toBeChecked()
  await expect(family(page, 'Messages')).toBeChecked()
  expect(pushTypes(uid)).toBe('{chat_message,trade_accepted,trade_cancelled,trade_countered,trade_declined,trade_received}')
  expect(await onBody(page)).toBe(false)
})

test('push : deux réponses perdues de suite (« Messages » coché, puis décoché), puis coché de nouveau → une clé neuve, la base suit', async ({ page, login }) => {
  const { uid } = await login()
  trash.push(uid)
  await stubPush(page)
  await openPush(page)
  const posts = record(page, 'POST', PREFS)
  // Deux POST enregistrés par le serveur, réponses perdues : chaque fois l'incertitude, puis la case relue.
  for (const on of [true, false]) {
    await routeOnce(page, `**${PREFS}`, async (r) => {
      await r.fetch()
      await r.fulfill({ status: 500 })
    }, (r) => r.request().method() === 'POST')
    const reread = page.waitForResponse((r) => is('GET', PREFS)(r.request()))
    await (on ? family(page, 'Messages').check() : family(page, 'Messages').uncheck())
    await reread
    await expect(push(page).getByRole('alert')).toHaveText(UNSURE)
    await (on ? expect(family(page, 'Messages')).toBeChecked() : expect(family(page, 'Messages')).not.toBeChecked())
  }
  // La clé du premier envoi, gardée, rejouerait sa réponse stockée (la case cochée, la base vide).
  expect(await toggle(page, 'Messages', true)).toEqual({ push_types: ['chat_message'] })
  const keys = posts.map((r) => r.headers()['idempotency-key'])
  expect(new Set(keys).size).toBe(3)
  await expect(family(page, 'Messages')).toBeChecked()
  expect(pushTypes(uid)).toBe('{chat_message}')
})

test('push : notifications bloquées → le texte en role="status", aucun bouton d\'activation, aucune alerte ; les familles restent', async ({ page, login }) => {
  trash.push((await login()).uid)
  await stubPush(page, { permission: 'denied' })
  await openPush(page)
  await expect(push(page).getByRole('status')).toHaveText('Les notifications sont bloquées pour ce site : autorise-les dans les réglages de ton navigateur.')
  await expect(push(page).getByRole('button')).toHaveCount(0)
  await expect(page.locator('main').getByRole('alert')).toHaveCount(0)
  for (const f of FAMILIES) await expect(family(page, f)).toBeVisible()
})

test('push : « Bloquer » à l\'invite → l\'état bloqué (le texte en role="status", plus de bouton), aucune alerte, le focus sur le titre', async ({ page, login }) => {
  trash.push((await login()).uid)
  await stubPush(page, { answer: 'denied' })
  const subs = record(page, 'POST', SUBSCRIBE)
  await openPush(page)
  await toggle(page, 'Messages', true)
  await activate(page).click()
  await expect(push(page).getByRole('status')).toHaveText('Les notifications sont bloquées pour ce site : autorise-les dans les réglages de ton navigateur.')
  await expect(push(page).getByRole('button')).toHaveCount(0)
  await expect(page.locator('main').getByRole('alert')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Notifications', exact: true })).toBeFocused()
  expect(subs).toHaveLength(0)
})

test.describe('Review Focus, navigateur partagé', () => {
  // Endpoint E déjà enregistré pour un autre joueur, le navigateur abonné à E.
  const shared = () => {
    const other = makePlayer()
    trash.push(other.uid)
    const endpoint = `https://fcm.googleapis.com/fcm/send/e2e-${randomUUID()}`
    sql(`insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values (:'u', :'e', 'x', 'y')`, { u: other.uid, e: endpoint })
    return endpoint
  }

  test('l\'arrivée sur /settings renvoie l\'abonnement, sans clic ni préférence : E passe au joueur connecté, « activées », familles décochées', async ({ page, login }) => {
    const { uid } = await login()
    trash.push(uid)
    const endpoint = shared()
    await stubPush(page, { endpoint })
    const subs = record(page, 'POST', SUBSCRIBE)
    const prefs = record(page, 'POST', PREFS)
    await openPush(page)
    await expect(push(page).getByRole('status')).toHaveText(ACTIVE)
    for (const f of FAMILIES) await expect(family(page, f)).not.toBeChecked()
    expect(subs.map((r) => r.postDataJSON().endpoint)).toEqual([endpoint])
    expect(prefs).toHaveLength(0)
    expect(rows(endpoint)).toBe(uid)
  })

  test('renvoi en 500 → « L\'activation a échoué, réessaie. » et « Activer sur cet appareil »', async ({ page, login }) => {
    trash.push((await login()).uid)
    const endpoint = shared()
    await stubPush(page, { endpoint })
    const subs = record(page, 'POST', SUBSCRIBE)
    await routeOnce(page, `**${SUBSCRIBE}`, (r) => r.fulfill({ status: 500 }))
    await openPush(page)
    await expect(push(page).getByRole('alert')).toHaveText(FAILED)
    await expect(activate(page)).toBeVisible()
    await expect(push(page).getByRole('status')).toHaveText('')
    // Issue incertaine : « Activer » reprend la même intention, donc la même clé.
    await toggle(page, 'Messages', true)
    await activate(page).click()
    await expect(push(page).getByRole('status')).toHaveText(ACTIVE)
    await expect(deactivate(page)).toBeFocused()
    expect(subs.map((r) => r.headers()['idempotency-key'])).toEqual(Array(2).fill(subs[0].headers()['idempotency-key']))
  })

  test('abonnement lié à une ancienne clé VAPID : rien n\'est renvoyé, « Désactivées » ; « Activer » en fait un neuf, « activées »', async ({ page, login }) => {
    const { uid } = await login()
    trash.push(uid)
    const endpoint = shared()
    await stubPush(page, { endpoint, key: 'BAEC' })
    const subs = record(page, 'POST', SUBSCRIBE)
    await openPush(page)
    await expect(push(page)).toContainText('Désactivées')
    await expect(push(page).getByRole('status')).toHaveText('')
    await toggle(page, 'Messages', true)
    expect(subs).toHaveLength(0)
    await activate(page).click()
    await expect(push(page).getByRole('status')).toHaveText(ACTIVE)
    expect(subs.map((r) => r.postDataJSON().endpoint)).toEqual([endpoint])
    expect(rows(endpoint)).toBe(uid)
  })

  test('« Se déconnecter » désabonne l\'appareil : DELETE de E avant /login, plus de ligne pour E', async ({ page, login }) => {
    trash.push((await login()).uid)
    const endpoint = shared()
    await stubPush(page, { endpoint })
    await openPush(page)
    await expect(push(page).getByRole('status')).toHaveText(ACTIVE)
    const order: string[] = []
    page.on('request', (r) => { if (is('DELETE', SUBSCRIBE)(r)) order.push(`DELETE ${r.postDataJSON().endpoint}`) })
    // Une fois : /login peut renaviguer (remplacement d'adresse).
    page.on('framenavigated', (f) => { if (f === page.mainFrame() && new URL(f.url()).pathname === '/login' && !order.includes('/login')) order.push('/login') })
    await page.getByRole('button', { name: 'Se déconnecter' }).click()
    await expect(page).toHaveURL('/login')
    expect(order).toEqual([`DELETE ${endpoint}`, '/login'])
    expect(rows(endpoint)).toBe('')
  })

  test('« Se déconnecter », le désabonnement du navigateur en échec : le DELETE de E part quand même, avant /login, plus de ligne pour E', async ({ page, login }) => {
    trash.push((await login()).uid)
    const endpoint = shared()
    await stubPush(page, { endpoint, unsubscribeFails: true })
    await openPush(page)
    await expect(push(page).getByRole('status')).toHaveText(ACTIVE)
    const order: string[] = []
    page.on('request', (r) => { if (is('DELETE', SUBSCRIBE)(r)) order.push(`DELETE ${r.postDataJSON().endpoint}`) })
    page.on('framenavigated', (f) => { if (f === page.mainFrame() && new URL(f.url()).pathname === '/login' && !order.includes('/login')) order.push('/login') })
    await page.getByRole('button', { name: 'Se déconnecter' }).click()
    await expect(page).toHaveURL('/login')
    expect(order).toEqual([`DELETE ${endpoint}`, '/login'])
    expect(rows(endpoint)).toBe('')
  })
})

// 500, ou 200 au corps illisible : la section atteint son état d'échec (data-ready posé), les autres restent lues.
for (const [label, reply] of FAILS) {
  test(`push : lecture en échec (${label}) → alerte et « Réessayer » dans la section, « Profil » et « Préférences » lues ; « Réessayer » → les familles, focus sur le titre`, async ({ page, login }) => {
    trash.push((await login()).uid)
    await stubPush(page)
    await routeOnce(page, `**${PREFS}`, (r) => r.fulfill(reply))
    await openPush(page)
    await expect(push(page).getByRole('alert')).toBeVisible()
    await expect(push(page).getByRole('checkbox')).toHaveCount(0)
    await expect(pseudo(page)).toBeVisible()
    await expect(page.getByRole('checkbox', { name: 'Sons', exact: true })).toBeVisible()
    await push(page).getByRole('button', { name: 'Réessayer' }).click()
    for (const f of FAMILIES) await expect(family(page, f)).not.toBeChecked()
    await expect(page.getByRole('heading', { name: 'Notifications', exact: true })).toBeFocused()
  })
}

const EXPORT = '/api/settings/export'
const DELETE = '/api/settings/delete-account'
const exportButton = (page: Page) => page.getByRole('button', { name: 'Télécharger mes données' })
const deleteButton = (page: Page) => page.getByRole('button', { name: 'Supprimer mon compte' })

test('export : fichier téléchargé, toast, seconde demande ralentie, échecs 500 et 200 illisible', async ({ page, login }) => {
  const { uid, username } = await login()
  try {
    await page.goto('/settings')
    await expect(pseudo(page)).toHaveValue(username)
    // Échecs d'abord (la première réponse réelle consomme la limite de débit).
    for (const reply of [{ status: 500 }, { status: 200, body: 'x' }]) {
      await routeOnce(page, `**${EXPORT}`, (r) => r.fulfill(reply))
      await exportButton(page).click()
      await expect(page.locator('main').getByRole('alert').filter({ hasText: 'L\'export n\'a pas pu être préparé, réessaie.' })).toBeVisible()
    }
    const download = page.waitForEvent('download')
    await exportButton(page).click()
    const file = await download
    expect(file.suggestedFilename()).toMatch(new RegExp(`^${brand.name.toLowerCase()}-export-\\d{4}-\\d{2}-\\d{2}\\.json$`))
    const body = JSON.parse(readFileSync((await file.path())!, 'utf8')) as { format: string; profile?: { username?: string } }
    expect(body.format).toBe('export-compte')
    expect(JSON.stringify(body)).toContain(username)
    await expect(page.getByRole('status').filter({ hasText: 'Export téléchargé.' })).toBeVisible()
    await exportButton(page).click()
    await expect(page.locator('main').getByRole('alert')).toContainText('Le site demande de ralentir')
  } finally {
    sql(`delete from auth.users where id = :'uid'`, { uid })
  }
})

test('suppression : confirmation par le pseudo, modale annulée sans effet, 500 → incertain', async ({ page, login }) => {
  const { uid, username } = await login()
  try {
    await page.goto('/settings')
    await expect(pseudo(page)).toHaveValue(username)
    const consequences = page.locator('section', { has: page.getByRole('heading', { name: 'Supprimer mon compte', exact: true }) }).getByRole('listitem')
    await expect(consequences.filter({ hasText: 'Tes batailles commencées sont perdues, celles qui n\'ont pas commencé sont annulées.' })).toHaveCount(1)
    await expect(consequences.filter({ hasText: 'si tu en es le seul membre, elle est dissoute.' })).toHaveCount(1)
    await deleteButton(page).click()
    const dialog = page.getByRole('dialog', { name: 'Supprimer ton compte ?' })
    const confirm = dialog.getByRole('button', { name: 'Supprimer définitivement' })
    await expect(confirm).toHaveAttribute('aria-disabled', 'true')
    await dialog.getByRole('button', { name: 'Annuler' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(deleteButton(page)).toBeFocused()
    expect(sql(`select username from public.profiles where id = :'uid'`, { uid })).toBe(username)

    await deleteButton(page).click()
    await dialog.getByLabel('Tape ton pseudo pour confirmer').fill(` ${username.toUpperCase()} `)
    await expect(confirm).not.toHaveAttribute('aria-disabled', 'true')
    await routeOnce(page, `**${DELETE}`, async (r) => { await r.fetch(); await r.fulfill({ status: 500 }) })
    await confirm.click()
    await expect(dialog.getByRole('alert')).toHaveText(UNSURE)
    await expect(dialog.getByLabel('Tape ton pseudo pour confirmer')).toBeFocused()
    await expect(page).toHaveURL(/\/settings$/)
  } finally {
    sql(`select set_config('wm.allow_tombstone_delete', 'on', false);
delete from auth.users where id = :'uid'`, { uid })
  }
})

test('suppression de bout en bout : tombe, enchère annulée, mise remboursée, ami voit « Joueur supprimé », ancien cookie refusé', async ({ page, login, browser, baseURL }) => {
  const me = await login({ humanVerified: true })
  const [bidder, friend] = [makePlayer({ balance: 500, humanVerified: true }), makePlayer()]
  const title = `Zz suppression e2e ${randomUUID().slice(-12)} z`
  let card: string | undefined
  try {
    card = sql(`select tests.image_card(:'t')`, { t: title })
    const auction = sql(`select from wm.grant_copy(:'s', :'card', true) \\g /dev/null
select wm.create_auction(:'s', :'card', 100, 60) ->> 'id' as id \\gset
select wm.place_bid(:'b', :'id', 150) \\g /dev/null
select :'id'`, { s: me.uid, card, b: bidder.uid })
    befriend(me, friend)
    sql(`insert into public.chat_messages (sender_id, recipient_id, content) values (:'f', :'m', 'bonjour')`, { f: friend.uid, m: me.uid })
    await page.goto('/settings')
    await expect(pseudo(page)).toHaveValue(me.username)
    await deleteButton(page).click()
    const dialog = page.getByRole('dialog', { name: 'Supprimer ton compte ?' })
    await expect(dialog.getByRole('button', { name: 'Supprimer définitivement' })).toHaveAttribute('aria-disabled', 'true')
    await dialog.getByLabel('Tape ton pseudo pour confirmer').fill(me.username)
    await dialog.getByLabel('Tape ton pseudo pour confirmer').press('Enter')
    await expect(page).toHaveURL(/\/login$/)

    expect(sql(`select username from public.profiles where id = :'u'`, { u: me.uid })).toMatch(/^Joueur supprimé /)
    expect(sql(`select auth_done_at is not null from wm.deleted_accounts where user_id = :'u'`, { u: me.uid })).toBe('t')
    expect(sql(`select status from public.auctions where id = :'a'`, { a: auction })).toBe('cancelled')
    expect(sql(`select wikibidous_balance from public.profiles where id = :'b'`, { b: bidder.uid })).toBe('500')
    expect(sql(`select coalesce(jsonb_agg(v), '[]') from jsonb_array_elements(wm.check_invariants()) v where v ->> 'user_id' in (:'a', :'b', :'c')`,
      { a: me.uid, b: bidder.uid, c: friend.uid })).toBe('[]')

    const ctx = await browser.newContext()
    try {
      await ctx.addCookies([{ ...cookieFor(friend), url: baseURL! }])
      const fp = await ctx.newPage()
      await fp.goto('/dms')
      await fp.locator('main [data-ready]').waitFor()
      await expect(fp.getByRole('list', { name: 'Conversations' }).getByRole('link').filter({ hasText: 'Joueur supprimé' })).toBeVisible()
    } finally {
      await ctx.close()
    }
    const old = await browser.newContext()
    try {
      await old.addCookies([{ ...cookieFor(me), url: baseURL! }])
      expect((await old.request.get(`${baseURL}/api/my-collection`)).status()).toBe(401)
    } finally {
      await old.close()
    }
  } finally {
    sql(`select set_config('wm.allow_tombstone_delete', 'on', false);
delete from public.auctions where card_id = :'card'::uuid;
delete from auth.users where id = any(string_to_array(:'ids', ',')::uuid[]);
delete from public.cards where id = :'card'::uuid`, { card: card ?? randomUUID(), ids: [me.uid, bidder.uid, friend.uid].join(',') })
  }
})

test('mes données et suppression à 360 px : aucun défilement horizontal, boutons de 44 px', async ({ page, login }) => {
  const { uid, username } = await login()
  try {
    await page.setViewportSize({ width: 360, height: 800 })
    await page.goto('/settings')
    await expect(pseudo(page)).toHaveValue(username)
    for (const b of [exportButton(page), deleteButton(page)]) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(MIN_TARGET)
    await deleteButton(page).click()
    const dialog = page.getByRole('dialog')
    for (const n of ['Supprimer définitivement', 'Annuler']) expect((await dialog.getByRole('button', { name: n }).boundingBox())!.height).toBeGreaterThanOrEqual(MIN_TARGET)
    await noSideScroll(page)
  } finally {
    sql(`delete from auth.users where id = :'uid'`, { uid })
  }
})

// Section « Abonnement » (Task 11) : lue de /api/shop, cinq états posés par SQL, Portail, suppression d'un abonné.
const END = '2027-03-15 12:00:00+00' // midi UTC : le jour ne change dans aucun fuseau d'usage
const END_FR = '15 mars 2027'
const subscription = (page: Page) => page.getByRole('region', { name: 'Abonnement', exact: true })
// Un abonnement par joueur ; is_pro suit active/trialing (hygiène stripe_pro).
function setSub(uid: string, status: string, o: { cancel?: boolean; id?: string } = {}) {
  sql(`delete from wm.subscriptions where user_id = :'u';
insert into wm.subscriptions (id, user_id, customer_id, status, current_period_end, cancel_at_period_end, event_created)
values (:'id', :'u', 'cus_bench_' || :'h', :'s', :'end'::timestamptz, :'c'::boolean, now());
update public.profiles set is_pro = (:'s' in ('active', 'trialing')) where id = :'u'`,
  { u: uid, id: o.id ?? `sub_bench_${hex()}`, h: hex(), s: status, end: END, c: String(!!o.cancel) })
}
const setCustomer = (uid: string) => sql(`insert into wm.stripe_customers (customer_id, user_id) values ('cus_bench_' || :'h', :'u') on conflict do nothing`, { u: uid, h: hex() })
const portalButton = (page: Page) => subscription(page).getByRole('button', { name: 'Gérer mon abonnement' })

test('abonnement : aucun, actif, résilié en fin de période (date exacte), impayé, VIP → les textes exacts', async ({ page, login }) => {
  const { uid } = await login()
  trash.push(uid)
  const view = subscription(page)
  const open = async () => { await page.goto('/settings'); await expect(view.getByRole('heading', { name: 'Abonnement' })).toBeVisible() }
  await open()
  await expect(view.getByText('Tu n\'as pas d\'abonnement.', { exact: true })).toBeVisible()
  await expect(view.getByRole('button', { name: 'Voir l\'abonnement' })).toBeVisible()
  await expect(portalButton(page)).toHaveCount(0)
  await view.getByRole('button', { name: 'Voir l\'abonnement' }).click()
  await expect(page.getByRole('dialog', { name: 'Boutique' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(view.getByRole('button', { name: 'Voir l\'abonnement' })).toBeFocused()

  setCustomer(uid)
  for (const [status, cancel, text] of [
    ['active', false, `Abonnement Pro actif. Prochain renouvellement le ${END_FR}.`],
    ['trialing', false, `Abonnement Pro actif. Prochain renouvellement le ${END_FR}.`],
    ['active', true, `Abonnement Pro résilié : tu restes Pro jusqu'au ${END_FR}.`],
    ['past_due', false, 'Le dernier paiement a échoué : ton abonnement Pro est suspendu. Mets à jour ton moyen de paiement.'],
    ['unpaid', false, 'Le dernier paiement a échoué : ton abonnement Pro est suspendu. Mets à jour ton moyen de paiement.'],
  ] as const) {
    setSub(uid, status, { cancel })
    await open()
    await expect(view.getByText(text, { exact: true }), `${status} ${cancel}`).toBeVisible()
    await expect(portalButton(page)).toBeVisible()
    await expect(view.getByRole('button', { name: 'Voir l\'abonnement' })).toHaveCount(0)
  }

  // Abonnement terminé et VIP : les avantages de l'équipe, rien à acheter.
  setSub(uid, 'canceled')
  sql(`update public.profiles set is_vip = true where id = :'u'`, { u: uid })
  await open()
  await expect(view.getByText('Avantages Pro accordés par l\'équipe.', { exact: true })).toBeVisible()
  await expect(view.getByRole('button', { name: 'Voir l\'abonnement' })).toHaveCount(0)
})

test('abonnement : « Gérer mon abonnement » → Portail de Stripe, un seul envoi ; sans client : « Aucun abonnement à gérer »', async ({ page, login }) => {
  const { uid } = await login()
  trash.push(uid)
  setCustomer(uid)
  setSub(uid, 'active')
  await page.route('https://billing.stripe.com/**', (r) => r.fulfill({ contentType: 'text/html', body: '<title>Portail</title>' }))
  await page.goto('/settings')
  await expect(portalButton(page)).toBeVisible()
  const calls: string[] = []
  page.on('request', (r) => { if (new URL(r.url()).pathname === '/api/stripe/portal') calls.push(r.method()) })
  await portalButton(page).dblclick()
  await page.waitForURL(/^https:\/\/billing\.stripe\.com\/p\/session\/test_bench_/)
  expect(calls).toEqual(['POST'])

  // Le client disparaît après la lecture : le serveur répond 404, dit tel quel, bouton rendu.
  await page.goto('/settings')
  await expect(portalButton(page)).toBeVisible()
  sql(`delete from wm.stripe_customers where user_id = :'u'`, { u: uid })
  await portalButton(page).click()
  await expect(subscription(page).getByRole('alert')).toHaveText('Aucun abonnement à gérer')
  await expect(portalButton(page)).not.toHaveAttribute('aria-disabled', 'true')
})

test('abonnement : adresse du Portail hors de Stripe → jamais suivie, erreur de repli', async ({ page, login }) => {
  const { uid } = await login()
  trash.push(uid)
  setCustomer(uid)
  await page.goto('/settings')
  await expect(portalButton(page)).toBeVisible()
  await routeOnce(page, '**/api/stripe/portal', (r) => r.fulfill({ json: { url: 'https://billing.stripe.com.evil.example/p/session/x' } }))
  await portalButton(page).click()
  await expect(subscription(page).getByRole('alert')).toHaveText('Le portail de gestion n\'a pas pu s\'ouvrir.')
  await expect(page).toHaveURL(/\/settings$/)
})

for (const [label, reply] of FAILS) {
  test(`abonnement : lecture en échec (${label}) → alerte et « Réessayer » dans la section, le reste lu ; « Réessayer » rend le focus au titre`, async ({ page, login }) => {
    const { uid } = await login()
    trash.push(uid)
    setSub(uid, 'active')
    const fail = (r: Route) => r.fulfill(reply)
    await page.route('**/api/shop', fail)
    await page.goto('/settings')
    const view = subscription(page)
    await expect(view.getByRole('alert')).toBeVisible()
    await expect(view.getByText('Abonnement Pro actif', { exact: false })).toHaveCount(0)
    await expect(pseudo(page)).toBeVisible()
    await page.unroute('**/api/shop', fail)
    await view.getByRole('button', { name: 'Réessayer' }).click()
    await expect(view.getByText(`Abonnement Pro actif. Prochain renouvellement le ${END_FR}.`, { exact: true })).toBeVisible()
    await expect(view.getByRole('heading', { name: 'Abonnement' })).toBeFocused()
  })
}

test('suppression d\'un abonné : la modale annonce la résiliation immédiate ; échec chez Stripe → toast, tombe en attente', async ({ page, login }) => {
  const me = await login()
  try {
    setSub(me.uid, 'canceled')
    await page.goto('/settings')
    await expect(pseudo(page)).toHaveValue(me.username)
    const dialog = page.getByRole('dialog', { name: 'Supprimer ton compte ?' })
    const line = dialog.getByText('Ton abonnement Pro sera résilié tout de suite, sans remboursement.', { exact: true })
    // Terminé : aucune ligne (la lecture est finie quand sa réponse est rendue).
    const read = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/shop')
    await deleteButton(page).click()
    await read
    await settle(page)
    await expect(dialog.getByLabel('Tape ton pseudo pour confirmer')).toBeVisible()
    await expect(line).toHaveCount(0)
    await dialog.getByRole('button', { name: 'Annuler' }).click()

    setSub(me.uid, 'active', { id: `sub_bench_fail_${hex()}` })
    await deleteButton(page).click()
    await expect(line).toBeVisible()
    await dialog.getByLabel('Tape ton pseudo pour confirmer').fill(me.username)
    await dialog.getByLabel('Tape ton pseudo pour confirmer').press('Enter')
    await expect(toasts(page).getByText('La résiliation de ton abonnement sera terminée par l\'équipe.')).toBeVisible()
    await expect(page).toHaveURL(/\/login$/, { timeout: 15_000 })
    expect(sql(`select stripe_pending from wm.deleted_accounts where user_id = :'u'`, { u: me.uid })).toBe('t')
  } finally {
    sql(`select set_config('wm.allow_tombstone_delete', 'on', false);
delete from auth.users where id = :'uid'`, { uid: me.uid })
  }
})

test('abonnement à 360 px : aucun défilement horizontal, boutons de 44 px', async ({ page, login }) => {
  const { uid } = await login()
  trash.push(uid)
  setCustomer(uid)
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/settings')
  await expect(subscription(page).getByRole('button', { name: 'Voir l\'abonnement' })).toBeVisible()
  expect((await subscription(page).getByRole('button', { name: 'Voir l\'abonnement' }).boundingBox())!.height).toBeGreaterThanOrEqual(MIN_TARGET)
  expect((await portalButton(page).boundingBox())!.height).toBeGreaterThanOrEqual(MIN_TARGET)
  setSub(uid, 'past_due')
  await page.reload()
  await expect(subscription(page).getByText('Le dernier paiement a échoué', { exact: false })).toBeVisible()
  await noSideScroll(page)
})

// Paramètres au dessin « jeu » (Task 16a du M6c, E11) : sommaire, bloc « Compte », contact, « Se déconnecter » en échec.
test('sommaire : aria-current suit l\'ancre ; « Compte » : l\'adresse du compte, « Vérifiée », « Modifier » replié, la note et ses liens ; « Contact » : le formulaire vers le staff', async ({ page, login }) => {
  const { uid } = await login()
  await page.goto('/settings')
  await page.locator(READY).waitFor()
  const link = (name: string) => sommaire(page).getByRole('link', { name, exact: true })
  await expect(link('Profil')).toHaveAttribute('aria-current', 'true')
  await link('Contact').click()
  await expect(page).toHaveURL(/\/settings#settings-contact$/)
  await expect(page.getByRole('heading', { name: 'Contact', exact: true })).toBeInViewport()
  await expect(link('Contact')).toHaveAttribute('aria-current', 'true')
  await expect(sommaire(page).locator('[aria-current]')).toHaveCount(1)
  // Adresse ouverte avec une ancre (chargement complet) : la section visée est la courante. Le lien « Modifier le profil » de /profile
  // (navigation du client) : test suivant.
  await page.goto('/settings#settings-prefs')
  await expect(link('Préférences')).toHaveAttribute('aria-current', 'true')

  const account = region(page, 'Compte')
  // Lecture de la session finie (règle 12).
  await expect(page.locator('section[aria-labelledby="settings-account"][data-ready]')).toBeAttached()
  await expect(account.getByText(`${uid}@test.local`, { exact: true })).toBeVisible()
  await expect(account.getByText('Vérifiée', { exact: true })).toBeVisible()
  // Changement d'adresse (Task 25, O10) : replié sous « Modifier », comme le mot de passe sous « Changer ».
  await expect(account.getByText('Modifier', { exact: true })).toBeVisible()
  await expect(account.getByLabel('Nouvelle adresse courriel')).toBeHidden()
  await expect(account).toContainText('Un seul compte par personne, réservé aux 18 ans et plus.')
  await expect(account.getByRole('link', { name: 'Conditions d\'utilisation', exact: true })).toHaveAttribute('href', '/terms#inscription')
  await expect(account.getByRole('link', { name: 'Règles de la communauté', exact: true })).toHaveAttribute('href', '/rules#un-compte')
  // Contact (Task 25, O10) : un formulaire vers POST /api/contact, plus de mailto: (ni l'adresse de l'éditeur, « à compléter » au banc).
  await expect(region(page, 'Contact').locator('form[method="post"]')).toHaveCount(1)
  await expect(region(page, 'Contact').locator('[action^="mailto:"]')).toHaveCount(0)
})

// Revue finale du M6c : le défilement vers l'ancre a lieu avant que « Notifications », au-dessus, ne grandisse d'environ 600 px.
for (const [width, height] of [[360, 760], [1280, 800]] as const) {
  test(`/profile, « Profil public » → « Préférences » en haut de l'écran une fois les sections lues, puis la page suit le joueur (${width} px)`, async ({ page, login }) => {
    trash.push((await login()).uid)
    await page.setViewportSize({ width, height })
    await page.goto('/profile')
    await page.locator('main [data-ready]').waitFor()
    // « Notifications » lue après l'arrivée : sa hauteur ne change qu'ensuite.
    await routeOnce(page, '**/api/settings/notifications', async (r) => {
      await new Promise((done) => setTimeout(done, 600))
      await r.continue()
    })
    await page.getByRole('link', { name: 'Profil public', exact: true }).click()
    await page.locator(READY).waitFor()
    const heading = page.getByRole('heading', { name: 'Préférences', exact: true })
    const top = () => heading.evaluate((h) => h.getBoundingClientRect().top - h.closest('main')!.getBoundingClientRect().top)
    await expect.poll(top).toBeLessThan(120)
    expect(await top()).toBeGreaterThanOrEqual(0)
    // L'onglet courant du sommaire, jamais coupé au bord de sa rangée.
    const tab = (await sommaire(page).getByRole('link', { name: 'Préférences', exact: true }).boundingBox())!
    expect(tab.x).toBeGreaterThanOrEqual(0)
    expect(tab.x + tab.width).toBeLessThanOrEqual(width)
    // Un geste du joueur rend la main : une section qui change ensuite de hauteur ne ramène plus la page à l'ancre.
    await heading.hover()
    await page.mouse.wheel(0, -400)
    await expect.poll(top).toBeGreaterThan(200)
    const kept = await top()
    await region(page, 'Contact').evaluate((e) => { (e as HTMLElement).style.minHeight = '1200px' })
    await settle(page)
    expect(await top()).toBeCloseTo(kept, 0)
  })
}

// Revue 0 de la Task 16a : une ancre native pose une entrée d'historique sans état, que le routeur de Next ignore au Retour (l'adresse
// revenait, la page quittée restait ; un second Retour ramenait /settings).
test('sommaire : « Contact », « Collection », puis un seul Retour → /settings à « Contact » ; Retour d\'ancre en ancre ; « Modifier le profil » de /profile (navigation du client) → « Profil » courant, à l\'écran', async ({ page, login }) => {
  await login()
  await page.goto('/settings')
  await page.locator(READY).waitFor()
  const link = (name: string) => sommaire(page).getByRole('link', { name, exact: true })
  const h1 = page.locator('main h1').filter({ visible: true })
  await hydrated(link('Contact'))
  // Marqueur du document : un rechargement complet l'efface.
  await page.evaluate(() => void Object.assign(window, { __spa: true }))
  await link('Contact').click()
  await expect(page).toHaveURL(/\/settings#settings-contact$/)
  // Comme l'ancre native : le titre à l'écran et focalisé.
  await expect(page.getByRole('heading', { name: 'Contact', exact: true })).toBeFocused()
  await expect(page.getByRole('heading', { name: 'Contact', exact: true })).toBeInViewport()
  await page.locator('nav a[href="/collection"]').filter({ visible: true }).first().click()
  await expect(h1).toHaveText('Collection')
  await page.goBack()
  await expect(page).toHaveURL(/\/settings#settings-contact$/)
  await expect(h1).toHaveText('Paramètres')
  await expect(link('Contact')).toHaveAttribute('aria-current', 'true')

  await link('Préférences').click()
  await expect(link('Préférences')).toHaveAttribute('aria-current', 'true')
  await page.goBack()
  await expect(page).toHaveURL(/\/settings#settings-contact$/)
  await expect(h1).toHaveText('Paramètres')
  await expect(link('Contact')).toHaveAttribute('aria-current', 'true')

  await page.locator('nav a[href="/profile"]').filter({ visible: true }).first().click()
  await expect(h1).toHaveText('Profil')
  await page.getByRole('link', { name: 'Modifier le profil', exact: true }).click()
  await expect(page).toHaveURL(/\/settings#settings-profile$/)
  await expect(h1).toHaveText('Paramètres')
  await expect(link('Profil')).toHaveAttribute('aria-current', 'true')
  await expect(page.getByRole('heading', { name: 'Profil', exact: true })).toBeInViewport()
  expect(await page.evaluate(() => '__spa' in window), 'rechargement complet : la page n\'est plus celle de la navigation du client').toBe(true)
})

test('« Se déconnecter » en échec, main défilée jusqu\'au bouton : le message entier à l\'écran, le bouton de nouveau actif', async ({ page, login }) => {
  await login()
  await page.setViewportSize({ width: 390, height: 664 })
  // Supabase Auth refuse la déconnexion : signOut() rejette, la page reste.
  await page.route('**/auth/v1/logout*', (r) => r.fulfill({ status: 500, json: { code: 500, msg: 'Erreur du serveur' } }))
  await page.goto('/settings')
  await page.locator(READY).waitFor()
  const leave = page.locator('main').getByRole('button', { name: 'Se déconnecter' })
  // Le bouton tout en bas de la zone qui défile, comme un joueur qui vient de l'atteindre.
  await leave.evaluate((b) => b.scrollIntoView({ block: 'end' }))
  await leave.click()
  const alert = page.locator('main').getByRole('alert')
  await expect(alert).toHaveText('La déconnexion a échoué, réessaie.')
  await expect(alert).toBeInViewport({ ratio: 1 })
  await expect(leave).toBeInViewport({ ratio: 1 })
  await expect(leave).not.toHaveAttribute('aria-disabled')
  await expect(page).toHaveURL('/settings')
})

// Section « Profil » : avatar et bio venus de /profile (E11 ; tests repris de e2e/profile.spec.ts, Task 12), le pseudo déjà ici.
const B10 = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
const profile = (page: Page) => region(page, 'Profil')
const isPatch = (r: { request: () => { method: () => string } }) => r.request().method() === 'PATCH'
const profileApi = (u: URL) => u.pathname.startsWith('/api/profile/')
const patched = (page: Page) => page.waitForRequest((r) => r.method() === 'PATCH' && profileApi(new URL(r.url())))
// Lecture directe de sa ligne profiles (rest/v1), sans le contrôle préalable CORS.
const rowRead = (page: Page) => page.waitForResponse((r) => new URL(r.url()).pathname === '/rest/v1/profiles' && r.request().method() === 'GET')
const column = (uid: string, col: 'bio' | 'is_public' | 'avatar_url') =>
  sql(`select coalesce(${col}::text, '<null>') from public.profiles where id = :'uid'`, { uid })
const bioField = (page: Page) => profile(page).getByRole('textbox', { name: 'À propos' })
const saveBio = (page: Page) => profile(page).getByRole('button', { name: 'Enregistrer', exact: true })

test('profil : « Voir comme les autres » vers /profile/<pseudo hérité encodé> ; bio « Bonjour », « 7 / 280 », « Enregistrer » → « Profil enregistré. », corps {bio} ; vidée → {bio: ""}, nulle en base', async ({ page, login }) => {
  const { uid } = await login()
  trash.push(uid)
  const name = `a%b x?y#z ${randomUUID().slice(-6)}`
  sql(`update public.profiles set username = :'name' where id = :'uid'`, { name, uid })
  await page.goto('/settings')
  await expect(profile(page).getByRole('link', { name: 'Voir comme les autres' })).toHaveAttribute('href', `/profile/${encodeURIComponent(name)}`)
  await expect(bioField(page)).toHaveValue('')
  await expect(bioField(page)).toHaveAttribute('maxlength', '280')
  await expect(saveBio(page)).toHaveAttribute('aria-disabled', 'true')
  await bioField(page).fill('Bonjour')
  await expect(profile(page).getByText('7 / 280', { exact: true })).toBeVisible()
  let sent = patched(page)
  await saveBio(page).click()
  expect((await sent).postDataJSON()).toEqual({ bio: 'Bonjour' })
  await expect(profile(page).getByRole('status').filter({ hasText: 'Profil enregistré.' })).toBeVisible()
  expect(column(uid, 'bio')).toBe('Bonjour')
  await expect(saveBio(page)).toHaveAttribute('aria-disabled', 'true')
  await bioField(page).fill('')
  await expect(profile(page).getByRole('status').filter({ hasText: 'Profil enregistré.' })).toHaveCount(0)
  sent = patched(page)
  await saveBio(page).click()
  expect((await sent).postDataJSON()).toEqual({ bio: '' })
  await expect(profile(page).getByRole('status').filter({ hasText: 'Profil enregistré.' })).toBeVisible()
  expect(column(uid, 'bio')).toBe('<null>')
})

// « Profil public » : une seule case, celle des préférences (l'éditeur de /profile en avait une seconde, U2).
test('profil public : décochée → faux ; refus → remise ; 500 sans r.fetch() → l\'alerte, relue décochée ; 500 après r.fetch() → l\'alerte, relue cochée', async ({ page, login }) => {
  const { uid } = await login()
  trash.push(uid)
  await page.goto('/settings')
  const prefs = region(page, 'Préférences')
  const box = prefs.getByRole('checkbox', { name: 'Profil public', exact: true })
  await expect(box).toBeChecked()
  await expect(box).toHaveAccessibleDescription('Décochée, seuls tes amis voient ta bio, ta vitrine et ta collection.')
  const saved = prefsSaved(page)
  await box.uncheck()
  expect((await saved).request().postDataJSON()).toEqual({ is_public: false })
  await expect.poll(() => column(uid, 'is_public')).toBe('false')

  // Refus (4xx) : la case revient comme avant, le message du serveur en alerte.
  const posts = (r: Route) => r.request().method() === 'POST'
  await routeOnce(page, '**/api/settings/preferences', (r) => r.fulfill({ status: 403, json: { code: 'FORBIDDEN', error: 'Action interdite', message: 'Action interdite' } }), posts)
  await box.click()
  await expect(prefs.getByRole('alert')).toHaveText('Action interdite')
  await expect(box).not.toBeChecked()

  // Rien n'a atteint le serveur : relue décochée.
  await routeOnce(page, '**/api/settings/preferences', (r) => r.fulfill({ status: 500 }), posts)
  await box.click()
  await expect(prefs.getByRole('alert')).toHaveText(UNSURE)
  await expect(box).not.toBeChecked()
  expect(column(uid, 'is_public')).toBe('false')

  // Le serveur a enregistré, la réponse est perdue : relue cochée.
  await routeOnce(page, '**/api/settings/preferences', async (r) => {
    await r.fetch()
    await r.fulfill({ status: 500 })
  }, posts)
  await box.click()
  await expect(prefs.getByRole('alert')).toHaveText(UNSURE)
  await expect(box).toBeChecked()
  expect(column(uid, 'is_public')).toBe('true')
})

test('avatar au clavier : la copie à image et une copie du catalogue d\'essai « Sans image », non cliquable ; Entrée → « Avatar changé. », l\'image de B10 ; « Retirer l\'avatar » → plus d\'image, le focus sur « Changer l\'avatar »', async ({ page, login }) => {
  const me = await login()
  trash.push(me.uid)
  const copy = imageCopy(me)
  const [plain] = giveCopies(me, 'C')
  await page.goto('/settings')
  const change = profile(page).getByRole('button', { name: 'Changer l\'avatar', exact: true })
  const remove = profile(page).getByRole('button', { name: 'Retirer l\'avatar', exact: true })
  await expect(change).toBeVisible()
  await expect(profile(page).locator('img')).toHaveCount(0)
  await expect(remove).toHaveCount(0)
  await change.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Choisir ton avatar' })
  const card = dialog.getByRole('button', { name: titleOf(copy), exact: true })
  await expect(card).toBeVisible()
  const plainItem = dialog.getByRole('listitem').filter({ hasText: titleOf(plain) })
  await expect(plainItem.getByText('Sans image', { exact: true })).toBeVisible()
  await expect(plainItem.getByRole('button')).toHaveCount(0)
  await expect(dialog.getByText('Sans image', { exact: true })).toHaveCount(1)
  const sent = patched(page)
  await card.focus()
  await page.keyboard.press('Enter')
  expect((await sent).postDataJSON()).toEqual({ avatar_user_card_id: copy })
  await expect(toasts(page)).toContainText('Avatar changé.')
  await expect(dialog).toHaveCount(0)
  await expect(profile(page).locator('img')).toHaveAttribute('src', B10)
  await expect(profile(page).locator('img')).toHaveAttribute('alt', '')
  await expect(foot(page).locator('img')).toHaveAttribute('src', B10)
  await expect(change).toBeFocused()
  expect(column(me.uid, 'avatar_url')).toBe(B10)

  await remove.focus()
  await page.keyboard.press('Enter')
  await expect(toasts(page)).toContainText('Avatar retiré.')
  await expect(profile(page).locator('img')).toHaveCount(0)
  await expect(foot(page).locator('img')).toHaveCount(0)
  await expect(remove).toHaveCount(0)
  await expect(change).toBeFocused()
  expect(column(me.uid, 'avatar_url')).toBe('<null>')
})

// Deux réponses perdues de suite, X puis Y : la clé gardée de X rejouerait sa réponse stockée (« Avatar changé. », la base restée à Y).
test('avatar : X puis Y à la réponse perdue (l\'alerte dans la modale), puis X → X part sous une clé neuve et tient en base', async ({ page, login }) => {
  const me = await login()
  trash.push(me.uid)
  const [x, y] = [imageCopy(me), imageCopy(me)]
  const keys: string[] = []
  page.on('request', (r) => { if (r.method() === 'PATCH' && profileApi(new URL(r.url()))) keys.push(r.headers()['idempotency-key'] ?? '') })
  const avatarOf = () => sql(`select coalesce(avatar_user_card_id::text, '<null>') from public.profiles where id = :'uid'`, { uid: me.uid })
  // Le serveur écrit, la réponse se perd : issue inconnue, apiOnce garde la clé.
  const lose = () => routeOnce(page, profileApi, async (r) => {
    await r.fetch()
    await r.abort()
  }, isPatch)
  await page.goto('/settings')
  await profile(page).getByRole('button', { name: 'Changer l\'avatar', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Choisir ton avatar' })
  // « Annuler » sans aria-disabled : le choix précédent est fini.
  const idle = () => expect(dialog.getByRole('button', { name: 'Annuler' })).not.toHaveAttribute('aria-disabled')
  await lose()
  await dialog.getByRole('button', { name: titleOf(x), exact: true }).click()
  await expect(dialog.getByRole('alert')).toHaveText(UNSURE)
  await idle()
  expect(avatarOf()).toBe(x)
  await lose()
  await dialog.getByRole('button', { name: titleOf(y), exact: true }).click()
  await expect.poll(avatarOf).toBe(y)
  await idle()
  await expect(dialog.getByRole('alert')).toHaveText(UNSURE)
  await dialog.getByRole('button', { name: titleOf(x), exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(toasts(page)).toContainText('Avatar changé.')
  expect(avatarOf()).toBe(x)
  expect(keys).toHaveLength(3)
  expect(new Set(keys).size).toBe(3)
})

// Corps JSON d'un 2xx sans sa clé (jamais rendu par nos routes) : une issue incertaine, jamais une page qui plante.
test('bio : écriture à 2xx sans sa clé ({}) → l\'alerte d\'issue incertaine, la page reste', async ({ page, login }) => {
  const { uid } = await login()
  trash.push(uid)
  await page.goto('/settings')
  await routeOnce(page, profileApi, (r) => r.fulfill({ json: {} }), isPatch)
  await bioField(page).fill('Bonjour')
  await saveBio(page).click()
  await expect(profile(page).getByRole('alert')).toHaveText(UNSURE)
  await expect(page.locator('main h1')).toHaveText('Paramètres')
})

// PF17 : la page gardée par Activity relit la ligne du profil à chaque affichage.
test('profil, réaffichage par Activity : bio changée pendant l\'absence → nouvelle lecture, la bio relue', async ({ page, login }) => {
  const { uid } = await login()
  trash.push(uid)
  await page.goto('/settings')
  await expect(bioField(page)).toHaveValue('')
  const nav = page.locator('nav a[href="/collection"]').first()
  await hydrated(nav)
  // Marqueur du document : un rechargement complet l'efface, et la page gardée par Activity avec lui.
  await page.evaluate(() => void Object.assign(window, { __spa: true }))
  await nav.click()
  await expect(page).toHaveURL('/collection')
  sql(`update public.profiles set bio = 'Relue au retour' where id = :'uid'`, { uid })
  const read = rowRead(page)
  await page.goBack()
  await expect(page).toHaveURL('/settings')
  expect(await page.evaluate(() => '__spa' in window), 'rechargement complet : la page n\'est plus celle gardée par Activity').toBe(true)
  await read
  await expect(bioField(page)).toHaveValue('Relue au retour')
})

for (const [label, reply] of FAILS) {
  test(`profil : lecture de la ligne en échec (${label}) → l'alerte et « Réessayer » dans « Profil », data-ready, les préférences lues ; « Réessayer » → les champs, le focus sur le titre`, async ({ page, login }) => {
    const { uid } = await login()
    trash.push(uid)
    await routeOnce(page, (u) => u.pathname === '/rest/v1/profiles', (r) => r.fulfill(reply))
    await page.goto('/settings')
    await expect(profile(page).getByRole('alert')).toBeVisible()
    await expect(page.locator('section[aria-labelledby="settings-profile"][data-ready]')).toHaveCount(1)
    await expect(bioField(page)).toHaveCount(0)
    await expect(page.getByRole('checkbox', { name: 'Sons', exact: true })).toBeVisible()
    await profile(page).getByRole('button', { name: 'Réessayer' }).click()
    await expect(bioField(page)).toBeVisible()
    await expect(pseudo(page)).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Profil', exact: true })).toBeFocused()
  })
}

test('/settings à 360 px, avatar et bio de 280 posés : aucun défilement horizontal, ni dans le sélecteur ; sommaire en onglets qui défilent seuls ; boutons du profil d\'au moins 44 px', async ({ page, login }) => {
  const me = await login()
  trash.push(me.uid)
  const copy = imageCopy(me)
  imageCopy(me)
  sql(`update public.profiles p set avatar_user_card_id = uc.id, avatar_url = k.image_url, bio = :'bio'
from public.user_cards uc join public.cards k on k.id = uc.card_id where uc.id = :'copy' and p.id = :'uid'`, { copy, uid: me.uid, bio: 'b'.repeat(280) })
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/settings')
  await page.locator(READY).waitFor()
  await expect(profile(page).locator('img')).toBeVisible()
  await noSideScroll(page)
  const targets = profile(page).getByRole('button').or(profile(page).getByRole('link')).or(sommaire(page).getByRole('link'))
  // Voir comme les autres, Changer l'avatar, Retirer l'avatar, Enregistrer le pseudo, Enregistrer ; les sept ancres du sommaire.
  await expect(targets).toHaveCount(12)
  await expectTargets(...await targets.all())
  await profile(page).getByRole('button', { name: 'Changer l\'avatar' }).click()
  const dialog = page.getByRole('dialog', { name: 'Choisir ton avatar' })
  await expect(dialog.locator('div[class*="glow-"]')).toHaveCount(2)
  expect(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(true)
  // Feuille du bas (SheetDialog) : deux cartes de front, la croix et « Annuler » sous le pouce ; la croix rend le focus à l'ouvreur.
  expect(new Set(await dialog.getByRole('listitem').evaluateAll((els) => els.map((e) => (e as HTMLElement).offsetTop))).size).toBe(1)
  const x = dialog.getByRole('button', { name: 'Fermer le choix de l\'avatar' })
  await expectTargets(x, dialog.getByRole('button', { name: 'Annuler' }))
  await x.click()
  await expect(dialog).toHaveCount(0)
  await expect(profile(page).getByRole('button', { name: 'Changer l\'avatar' })).toBeFocused()
})

// Ajouts de la Task 25 (O10) : familles push en plus, « Réduire les animations », « Pro depuis », contact au staff, changement d'adresse.
test('push : « Batailles », « Succès » et « Guilde » (O10) écrivent leurs types en bloc ; cibles ≥ 44 px', async ({ page, login }) => {
  const { uid } = await login()
  trash.push(uid)
  await stubPush(page)
  await openPush(page)
  const battles = ['battle_accepted', 'battle_attacked', 'battle_declined', 'battle_invite', 'battle_lost', 'battle_started', 'battle_won']
  expect(await toggle(page, 'Batailles', true)).toEqual({ push_types: battles })
  expect(await toggle(page, 'Succès', true)).toEqual({ push_types: ['achievement_unlocked', ...battles] })
  expect(await toggle(page, 'Guilde', true)).toEqual({ push_types: ['achievement_unlocked', ...battles, 'guild_donation', 'guild_invite', 'guild_kicked'] })
  await expect(family(page, 'Guilde')).toBeChecked()
  expect(pushTypes(uid)).toBe(`{achievement_unlocked,${battles.join(',')},guild_donation,guild_invite,guild_kicked}`)
  for (const f of ['Batailles', 'Succès', 'Guilde']) await big(push(page).locator('label').filter({ has: page.getByRole('checkbox', { name: f, exact: true }) }))
})

test('« Réduire les animations » (O10) : cochée → enregistrée, html.reduce-motion, une animation infinie figée à une itération ; relue sur une autre page du jeu ; décochée → la classe tombe', async ({ page, login }) => {
  const { uid } = await login()
  trash.push(uid)
  await page.goto('/settings')
  const box = page.getByRole('checkbox', { name: 'Réduire les animations', exact: true })
  await expect(box).not.toBeChecked()
  await expect(page.locator('html')).not.toHaveClass(/\breduce-motion\b/)
  const saved = prefsSaved(page)
  await box.check()
  expect((await saved).request().postDataJSON()).toEqual({ reduce_motion: true })
  await expect(page.locator('html')).toHaveClass(/\breduce-motion\b/)
  expect(sql(`select reduce_motion from wm.user_prefs where user_id = :'u'`, { u: uid })).toBe('t')
  // Chargement neuf d'une autre page : la coquille relit la préférence (PrefsSync) ; la règle de globals.css fige le mouvement.
  await page.goto('/pulls')
  await expect(page.locator('html')).toHaveClass(/\breduce-motion\b/)
  expect(await page.evaluate(() => {
    const d = document.createElement('div')
    d.style.animation = 'x 2s linear infinite'
    document.body.append(d)
    const { animationIterationCount, animationDuration } = getComputedStyle(d)
    d.remove()
    return [animationIterationCount, animationDuration]
  })).toEqual(['1', '0.001s'])
  await page.goto('/settings')
  const off = prefsSaved(page)
  await box.uncheck()
  expect((await off).request().postDataJSON()).toEqual({ reduce_motion: false })
  await expect(page.locator('html')).not.toHaveClass(/\breduce-motion\b/)
})

test('abonnement : « Pro depuis le … » d\'un abonnement vivant (subscriptions.started_at, O10) ; rien pour un abonnement terminé', async ({ page, login }) => {
  const { uid } = await login()
  trash.push(uid)
  const view = subscription(page)
  setSub(uid, 'active')
  sql(`update wm.subscriptions set started_at = '2026-11-18 12:00:00+00' where user_id = :'u'`, { u: uid })
  await page.goto('/settings')
  await expect(view.getByText('Pro depuis le 18 novembre 2026', { exact: true })).toBeVisible()
  setSub(uid, 'canceled')
  await page.goto('/settings')
  await expect(view.getByText('Tu n\'as pas d\'abonnement.', { exact: true })).toBeVisible()
  await expect(view.getByText(/^Pro depuis/)).toHaveCount(0)
})

test('contact : un message au staff (POST /api/contact, O10), réponse perdue → l\'issue incertaine, le texte gardé ; renvoyé → « Message envoyé », un seul message, le texte vidé ; le staff le lit au tableau de bord et le marque traité (motif)', async ({ page, login, baseURL }) => {
  const me = await login()
  trash.push(me.uid)
  const text = `Ma carte ${randomUUID().slice(-8)} ne s'ouvre pas.`
  await page.goto('/settings')
  const contact = region(page, 'Contact')
  await contact.getByLabel('Sujet').selectOption({ label: 'Signaler un bug' })
  await contact.getByLabel('Message').fill(text)
  await routeOnce(page, '**/api/contact', async (r) => {
    await r.fetch()
    await r.fulfill({ status: 500 })
  })
  await contact.getByRole('button', { name: 'Envoyer' }).click()
  await expect(contact.getByRole('alert')).toHaveText(UNSURE)
  await expect(contact.getByLabel('Message')).toHaveValue(text)
  await contact.getByRole('button', { name: 'Envoyer' }).click()
  await expect(contact.getByRole('status')).toHaveText('Message envoyé : l\'équipe te répond à ton adresse courriel.')
  await expect(contact.getByLabel('Message')).toHaveValue('')
  expect(sql(`select subject || '|' || body from wm.contact_messages where user_id = :'u'`, { u: me.uid })).toBe(`bug|${text}`)
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false)

  const staff = makePlayer({ staff: 'moderator' })
  trash.push(staff.uid)
  await page.context().clearCookies()
  await page.context().addCookies([{ ...cookieFor(staff), url: baseURL! }])
  await page.goto('/admin')
  const queue = page.getByRole('region', { name: 'Messages de contact', exact: true })
  const item = queue.getByRole('listitem').filter({ hasText: text })
  await expect(item).toContainText(`${me.username} · ${me.uid}@test.local`)
  await expect(item).toContainText('Signaler un bug')
  await item.getByRole('button', { name: `Marquer comme traité le message de ${me.username}` }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox').fill('Réponse envoyée par courriel')
  await dialog.getByRole('button', { name: 'Marquer comme traité' }).click()
  await expect(toasts(page)).toContainText('Message marqué comme traité.')
  await expect(page.getByRole('listitem').filter({ hasText: text })).toHaveCount(0)
  expect(sql(`select done_by from wm.contact_messages where user_id = :'u'`, { u: me.uid })).toBe(staff.uid)
})

test('adresse courriel : « Modifier » → lien demandé (POST /api/account/email, O10), « en attente » ; les deux liens ouverts → la nouvelle adresse affichée ; l\'ancienne refusée à la connexion, la nouvelle acceptée', async ({ page, login, browser, baseURL }) => {
  test.setTimeout(60_000)
  const me = await login()
  trash.push(me.uid)
  const password = 'mot-de-passe-e2e'
  sql(`update auth.users set encrypted_password = extensions.crypt(:'p', extensions.gen_salt('bf')) where id = :'u'`, { u: me.uid, p: password })
  const old = `${me.uid}@test.local`
  const to = `${fresh('mel')}@test.local`
  await page.goto('/settings')
  const account = region(page, 'Compte')
  await expect(account.getByText(old, { exact: true })).toBeVisible()
  await account.getByText('Modifier', { exact: true }).click()
  await account.getByLabel('Nouvelle adresse courriel').fill(to)
  const sent = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/account/email')
  await account.getByRole('button', { name: 'Envoyer le lien de confirmation' }).click()
  expect((await sent).status()).toBe(200)
  await expect(account.getByRole('status').filter({ hasText: 'Lien envoyé' }))
    .toHaveText(`Lien envoyé à ${to} : ouvre-le, ainsi que celui reçu à ton adresse actuelle, pour confirmer le changement.`)
  await expect(account.getByText(`En attente de confirmation : ${to}`, { exact: true })).toBeVisible()
  expect(sql(`select email from auth.users where id = :'u'`, { u: me.uid })).toBe(old)

  expect([302, 303]).toContain((await page.request.get(await latestLink(to), { maxRedirects: 0 })).status())
  // Le second lien ouvert dans la page : GoTrue change l'adresse puis ramène sur /settings (emailRedirectTo), qui la relit.
  await page.goto(await latestLink(old))
  await expect(page).toHaveURL((u) => u.pathname === '/settings')
  expect(sql(`select email from auth.users where id = :'u'`, { u: me.uid })).toBe(to)
  await expect(account.getByText(to, { exact: true })).toBeVisible()
  await expect(page.getByText('Lien invalide ou expiré.')).toHaveCount(0)
  // Le même lien rouvert : GoTrue le refuse et ramène sur /settings#error=…, qui le dit en haut de la page.
  await page.goto(await latestLink(old))
  await expect(page).toHaveURL((u) => u.pathname === '/settings' && u.hash.includes('error='))
  await expect(page.locator('main').getByRole('alert')).toContainText('Lien invalide ou expiré.')
  await expect(page.locator('main').getByRole('alert')).toBeInViewport()

  const ctx = await browser.newContext({ baseURL })
  try {
    const anon = await ctx.newPage()
    await anon.goto('/login')
    await logIn(anon, old, password)
    await expect(anon.getByRole('main').getByRole('alert')).toHaveText('Adresse courriel ou mot de passe incorrect.')
    await logIn(anon, to, password)
    await anon.waitForURL('**/pulls')
  } finally {
    await ctx.close()
  }
})

for (const [label, reply] of FAILS) {
  test(`compte : adresse relue chez GoTrue en échec (${label}, O10) → l'alerte et « Réessayer » dans « Compte », data-ready ; « Réessayer » → l'adresse, le focus sur le titre`, async ({ page, login }) => {
    const { uid } = await login()
    trash.push(uid)
    await routeOnce(page, '**/auth/v1/user', (r) => r.fulfill(reply), (r) => r.request().method() === 'GET')
    await page.goto('/settings')
    const account = region(page, 'Compte')
    await expect(account.getByRole('alert')).toHaveText('Ton adresse courriel n\'a pas pu être chargée.')
    await expect(page.locator('section[aria-labelledby="settings-account"][data-ready]')).toHaveCount(1)
    await account.getByRole('button', { name: 'Réessayer' }).click()
    await expect(account.getByText(`${uid}@test.local`, { exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Compte', exact: true })).toBeFocused()
  })
}

test('« Masquer ma présence » (O8, V9) : décochée par défaut ; cochée → enregistrée, et un ami me voit sans présence sur /friends ; décochée '
  + '→ « En ligne » de nouveau', async ({ page, login, browser, baseURL }) => {
  const me = await login()
  trash.push(me.uid)
  const friend = makePlayer()
  trash.push(friend.uid)
  befriend(me, friend)
  await page.goto('/settings')
  const box = page.getByRole('checkbox', { name: 'Masquer ma présence', exact: true })
  await expect(box).not.toBeChecked()
  const ctx = await browser.newContext()
  try {
    await ctx.addCookies([{ ...cookieFor(friend), url: baseURL! }])
    const fp = await ctx.newPage()
    // Ma ligne dans ses amis : sa ligne d'état (présence), relue à chaque affichage.
    const mine = async () => {
      await fp.goto('/friends')
      await fp.locator('main [data-ready]').waitFor()
      return fp.getByRole('listitem').filter({ hasText: me.username })
    }
    await expect((await mine()).locator('small')).toHaveText('En ligne')
    const saved = prefsSaved(page)
    await box.check()
    expect((await saved).request().postDataJSON()).toEqual({ hide_presence: true })
    expect(sql(`select hide_presence from wm.user_prefs where user_id = :'u'`, { u: me.uid })).toBe('t')
    await expect((await mine()).locator('small')).toHaveCount(0)
    const off = prefsSaved(page)
    await box.uncheck()
    expect((await off).request().postDataJSON()).toEqual({ hide_presence: false })
    await expect((await mine()).locator('small')).toHaveText('En ligne')
  } finally {
    await ctx.close()
  }
})
