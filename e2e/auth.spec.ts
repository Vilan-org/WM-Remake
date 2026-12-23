import type { Page } from '@playwright/test'
import { SUPABASE_URL } from '../contract/harness.ts'
import { latestLink, latestOtp } from '../contract/mail.ts'
import { pageTitle } from '../lib/brand.ts'
import {
  AGE, confirmedAs, cutPassword, enterCode, expect, fillSignup, fresh, logIn, makePlayer, MIN_TARGET, noSideScroll, routeOnce, settle,
  signUp, sql, submitSignup, TERMS, test,
} from './fixtures'

// Renvoi du code permis par GoTrue (une seconde au moins entre deux envois au banc).
const allowResend = (email: string) => sql(`update auth.users set confirmation_sent_at = now() - interval '1 minute' where email = :'e'`, { e: email })

// Sans session : connexion avec ce mot de passe, acceptée (/pulls) ou refusée comme des identifiants faux.
async function reLogIn(page: Page, email: string, password: string, accepted: boolean) {
  await page.context().clearCookies()
  await page.goto('/login')
  await logIn(page, email, password)
  if (accepted) await expect(page).toHaveURL('/pulls')
  else await expect(page.getByRole('main').getByRole('alert')).toHaveText('Adresse courriel ou mot de passe incorrect.')
}

// Lien « Mot de passe oublié ? » demandé dans cette page pour un joueur de makePlayer, tel que le courriel le porte.
async function askLink(page: Page, u: { uid: string }): Promise<string> {
  const email = `${u.uid}@test.local`
  await page.goto('/forgot-password')
  await page.getByLabel('Adresse courriel').fill(email)
  await page.getByRole('button', { name: 'Envoyer le lien' }).click()
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText('Lien envoyé')
  return latestLink(email)
}
const EXPIRED = '/reset-password?error=invalid'

const UNSURE_NAME = 'Le pseudo que tu as saisi n\'est peut-être pas celui de ton compte\u00a0: vérifie-le dans les paramètres.'
const CHOOSE = '/reset-password?confirmed'
// /reset-password après une confirmation : l'adresse prouvée est dite, le pseudo du compte et la place où il se change aussi.
async function choosePassword(page: Page, username: string, password: string) {
  const main = page.getByRole('main')
  await expect(page).toHaveURL(CHOOSE)
  await expect(main).toContainText('Ton adresse est confirmée. Choisis le mot de passe de ton compte')
  await expect(main).toContainText(`Ton pseudo est ${username}`)
  await page.getByLabel('Nouveau mot de passe').fill(password)
  await page.getByRole('button', { name: 'Enregistrer le mot de passe' }).click()
  await expect(page).toHaveURL('/pulls')
}

test('inscription → code par courriel → /pulls', async ({ page }) => {
  await page.goto('/signup')
  await expect(page).toHaveTitle(pageTitle('Inscription'))
  const form = page.locator('form#signup-form')
  await expect(form.locator('#username')).toHaveAttribute('autocomplete', 'username')
  await expect(form.locator('#email')).toBeVisible()
  await expect(form.locator('#password')).toHaveAttribute('autocomplete', 'new-password')
  await expect(form.getByLabel(AGE, { exact: true })).toHaveAttribute('type', 'checkbox')
  await expect(form.getByLabel(TERMS, { exact: true })).toHaveAttribute('type', 'checkbox')
  await expect(form.getByRole('link', { name: 'Conditions d\'utilisation' })).toHaveAttribute('href', '/terms')
  await expect(form.getByRole('link', { name: 'Règles de la communauté' })).toHaveAttribute('href', '/rules')

  const a = await signUp(page)
  const otp = page.locator('#signup-otp-code')
  await expect(otp).toHaveAttribute('name', 'otp')
  await expect(otp).toHaveAttribute('inputmode', 'numeric')
  await expect(otp).toHaveAttribute('autocomplete', 'one-time-code')
  await expect(otp).toHaveAttribute('pattern', '\\d{6,12}')
  await enterCode(page, await latestOtp(a.email))
  // Cache Components garde la page quittée dans le DOM (display: none) : seul le h1 visible compte.
  await expect(page.locator('main h1').filter({ visible: true })).toHaveText('Paquets')
})

test('pseudo déjà pris → message avant envoi', async ({ page }) => {
  const { username } = makePlayer()
  await page.goto('/signup')
  const form = page.locator('form#signup-form')
  const submit = form.getByRole('button', { name: 'Créer mon compte' })
  await expect(submit).toBeEnabled() // hydraté : le blur est écouté
  const field = form.locator('#username')
  await field.fill(username.toUpperCase())
  await field.blur()
  await expect(form.getByRole('alert')).toHaveText('Ce pseudo est déjà pris')
  await expect(field).toHaveAttribute('aria-invalid', 'true')
  await expect(submit).toBeDisabled()
  await field.fill('Admin')
  await field.blur()
  await expect(form.getByRole('alert')).toHaveText('Ce pseudo est réservé')
  await field.fill(fresh().username)
  // La réponse du pseudo libre ne change rien à l'écran : on l'attend avant de vérifier qu'il n'y a plus d'erreur.
  const [res] = await Promise.all([page.waitForResponse((r) => r.url().includes('/api/username-available?')), field.blur()])
  expect(await res.json()).toEqual({ available: true })
  await expect(submit).toBeEnabled()
  await expect(form.getByRole('alert')).toHaveCount(0)
})

// Sans blur (Entrée dans le champ) : refus du trigger, que GoTrue masque en « Database error saving new user ».
test('pseudo pris envoyé quand même → « Ce pseudo est déjà pris », pas d\'étape du code', async ({ page }) => {
  const { username } = makePlayer()
  const form = await fillSignup(page, { ...fresh(), username: 'placeholder' })
  await form.getByLabel(AGE, { exact: true }).check()
  await form.getByLabel(TERMS, { exact: true }).check()
  await expect(form.getByRole('button', { name: 'Créer mon compte' })).toBeEnabled()
  await form.locator('#username').fill(username)
  await form.locator('#username').press('Enter')
  await expect(form.getByRole('alert')).toHaveText('Ce pseudo est déjà pris')
  await expect(form.locator('#username')).toHaveAttribute('aria-invalid', 'true')
  await expect(page.locator('#signup-otp-code')).toHaveCount(0)
})

// Ajouts de la Task 17 : étapes, aide du pseudo (sans rôle, fusionnée avec l'erreur), focus après l'envoi, « Changer d'adresse ».
test('inscription : étapes, aide du pseudo, focus sur l\'étape du code, « Changer d\'adresse »', async ({ page }) => {
  const { username } = makePlayer()
  await page.goto('/signup')
  const steps = page.getByRole('list', { name: 'Étapes de l\'inscription' })
  await expect(steps.locator('[aria-current="step"]')).toContainText('Ton compte')
  const form = page.locator('form#signup-form')
  const field = form.locator('#username')
  const help = (await field.getAttribute('aria-describedby'))!.split(' ')
  expect(help).toHaveLength(1)
  await expect(page.locator(`[id="${help[0]}"]`)).toHaveText('3 à 24 caractères. C\'est le nom que voient les autres joueurs.')
  await expect(page.locator(`[id="${help[0]}"]`)).not.toHaveAttribute('role')
  await expect(form.getByRole('button', { name: 'Créer mon compte' })).toBeEnabled()
  await field.fill(username)
  await field.blur()
  await expect(form.getByRole('alert')).toHaveText('Ce pseudo est déjà pris')
  // Aide et erreur, toutes deux annoncées par le champ.
  await expect(field).toHaveAttribute('aria-describedby', new RegExp(`^${help[0]} \\S+$`))

  const a = await signUp(page)
  await expect(steps.locator('[aria-current="step"]')).toContainText('Code reçu par courriel')
  const h1 = page.getByRole('main').getByRole('heading', { level: 1 })
  await expect(h1).toHaveText('Saisis le code')
  await expect(h1).toBeFocused()
  await expect(page.getByRole('main')).toContainText(a.email)
  await page.getByRole('button', { name: 'Changer d\'adresse' }).click()
  await expect(steps.locator('[aria-current="step"]')).toContainText('Ton compte')
  await expect(form.locator('#email')).toHaveValue(a.email)
  await expect(form.locator('#email')).toBeFocused()
  // Le pseudo revient aussi, sans l'avis « Ton pseudo reste réservé… » : le prochain envoi libère l'inscription en attente (Task 27).
  await expect(form.locator('#username')).toHaveValue(a.username)
  await expect(page.getByText(/^Ton pseudo reste réservé/)).toHaveCount(0)
})

test('« Changer d\'adresse » : l\'inscription en attente libérée, le même pseudo à la nouvelle adresse → code → /pulls', async ({ page }) => {
  const a = await signUp(page)
  const old = sql(`select id from auth.users where email = :'e'`, { e: a.email })
  await page.getByRole('button', { name: 'Changer d\'adresse' }).click()
  const checks: string[] = []
  page.on('request', (r) => r.url().includes('/api/username-available') && checks.push(r.url()))
  const form = page.locator('form#signup-form')
  // Passer par le pseudo ne le dit pas « déjà pris » : il est tenu par l'inscription en attente, libérée à l'envoi.
  await form.locator('#username').focus()
  const email = `n${a.email}`
  await form.locator('#email').fill(email)
  await form.locator('#password').fill(a.password)
  await submitSignup(form)
  await expect(page.getByRole('main')).toContainText(email)
  expect(checks).toEqual([])
  // L'ancienne : pierre tombale et suppression douce GoTrue faites ; le pseudo est celui du nouveau compte.
  expect(sql(`select format('%s %s', u.deleted_at is not null, d.auth_done_at is not null) from auth.users u
    join wm.deleted_accounts d on d.user_id = u.id where u.id = :'old'`, { old })).toBe('t t')
  expect(sql(`select u.email from auth.users u join public.profiles p on p.id = u.id where p.username = :'u'`, { u: a.username })).toBe(email)
  await enterCode(page, await latestOtp(email))
  await reLogIn(page, email, a.password, true)
})

test('vérification du pseudo partie avant l\'envoi, servie après : « Changer d\'adresse » ne le dit pas « déjà pris », l\'envoi reste possible', async ({ page }) => {
  let release = () => {}
  const held = new Promise<void>((r) => { release = r })
  await routeOnce(page, '**/api/username-available*', async (r) => {
    await held
    await r.continue()
  })
  const a = await signUp(page)
  const late = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/username-available')
  release()
  expect(await (await late).json()).toMatchObject({ available: false })
  await settle(page)
  await page.getByRole('button', { name: 'Changer d\'adresse' }).click()
  const form = page.locator('form#signup-form')
  await expect(form.getByText('Ce pseudo est déjà pris')).toHaveCount(0)
  const email = `n${a.email}`
  await form.locator('#email').fill(email)
  await form.locator('#password').fill(a.password)
  await submitSignup(form)
  await expect(page.getByRole('main')).toContainText(email)
})

// Libération en échec (correction 1 de la Task 27) : rien n'est inscrit tant qu'elle n'a pas abouti, l'issue incertaine est dite ; la relance passe.
test('« Changer d\'adresse » : libération incertaine ou sans suppression GoTrue → dite, aucune inscription ; la relance aboutit', async ({ page }) => {
  const a = await signUp(page)
  await page.getByRole('button', { name: 'Changer d\'adresse' }).click()
  const signups: string[] = []
  page.on('request', (r) => r.url().includes('/auth/v1/signup') && signups.push(r.url()))
  const form = page.locator('form#signup-form')
  const email = `n${a.email}`
  await form.locator('#email').fill(email)
  await form.locator('#password').fill(a.password)
  await form.getByLabel(AGE, { exact: true }).check()
  await form.getByLabel(TERMS, { exact: true }).check()
  const send = form.getByRole('button', { name: 'Créer mon compte' })
  await routeOnce(page, '**/api/signup/release', (r) => r.fulfill({ status: 500, body: '' }))
  await send.click()
  await expect(form.getByRole('alert')).toHaveText('L\'annulation de ton inscription en attente n\'a pas été confirmée\u00a0: elle a peut-être eu lieu. Réessaie, rien ne sera fait deux fois.')
  // Pseudo libre mais ancien compte GoTrue vivant : la même adresse le ferait rendre par GoTrue, l'envoi s'arrête.
  await routeOnce(page, '**/api/signup/release', (r) => r.fulfill({ json: { released: true, auth_pending: true } }))
  await send.click()
  await expect(form.getByRole('alert')).toHaveText('Ton inscription en attente n\'a pas pu être annulée, réessaie.')
  expect(signups).toEqual([])
  expect(sql(`select count(*) from auth.users where email = :'e'`, { e: email })).toBe('0')
  await send.click()
  await expect(page.locator('#signup-otp-code')).toBeVisible()
  await expect(page.getByRole('main')).toContainText(email)
  expect(sql(`select p.username from auth.users u join public.profiles p on p.id = u.id where u.email = :'e'`, { e: email })).toBe(a.username)
})

// GoTrue rend le compte déjà en attente pour l'adresse (rechargement, autre onglet), métadonnées comprises : son empreinte n'est pas celle de ce
// formulaire, qui ne le tient donc pas (correction 1 de la Task 27) ; « Changer d'adresse » garde alors l'avis, sans pseudo.
test('inscription d\'une adresse déjà en attente : l\'ancien compte rendu par GoTrue n\'est pas tenu par le formulaire', async ({ page }) => {
  const a = await signUp(page)
  allowResend(a.email)
  const form = await fillSignup(page, { ...fresh(), email: a.email })
  await submitSignup(form)
  expect(sql(`select p.username from auth.users u join public.profiles p on p.id = u.id where u.email = :'e'`, { e: a.email })).toBe(a.username)
  await page.getByRole('button', { name: 'Changer d\'adresse' }).click()
  await expect(page.getByText(/^Ton pseudo reste réservé/)).toBeVisible()
  await expect(form.locator('#username')).toHaveValue('')
})

// Task 27b : quel que soit l'ordre des inscriptions d'une adresse, seuls le mot de passe et le pseudo saisis par la personne qui la confirme valent.
test('adresse déjà en attente : le mot de passe et le pseudo saisis par la personne qui la confirme sont ceux du compte', async ({ page, browser }) => {
  const first = await signUp(page)
  const me = { ...fresh(), email: first.email, password: 'le-mien-e2e' }
  const other = await browser.newContext()
  try {
    const mine = await other.newPage()
    allowResend(me.email)
    await signUp(mine, me)
    // Une troisième inscription de l'adresse, depuis la première page, avant la confirmation : le code change, rien d'autre.
    allowResend(me.email)
    await signUp(page, { ...fresh(), email: first.email, password: first.password })
    await enterCode(mine, await latestOtp(me.email))
    await reLogIn(page, me.email, first.password, false)
    await reLogIn(mine, me.email, me.password, true)
    expect(sql(`select p.username from auth.users u join public.profiles p on p.id = u.id where u.email = :'e'`, { e: me.email })).toBe(me.username)
  } finally {
    await other.close()
  }
})

test('adresse déjà en attente, pseudo saisi pris entre-temps → dit après la confirmation, avec le pseudo du compte et où le changer', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  const first = await signUp(page, { ...fresh(), email: fresh().email })
  const me = { ...fresh(), email: first.email, password: 'le-mien-e2e' }
  allowResend(me.email)
  await signUp(page, me)
  makePlayer({ username: me.username })
  await expect(page.getByRole('main')).not.toContainText(first.username) // rien avant la confirmation
  await enterCode(page, await latestOtp(me.email), '/signup')
  const main = page.getByRole('main')
  const h1 = main.getByRole('heading', { level: 1 })
  await expect(h1).toHaveText('Adresse confirmée')
  await expect(h1).toBeFocused()
  await expect(main.getByRole('alert')).toHaveText(`Ce pseudo est déjà pris. Ton pseudo est ${first.username}\u00a0: tu peux le changer dans les paramètres.`)
  await expect(page.locator('#signup-otp-code')).toHaveCount(0)
  for (const el of [main.getByRole('link', { name: 'Changer de pseudo' }), main.getByRole('link', { name: 'Continuer' })]) {
    expect((await el.boundingBox())!.height).toBeGreaterThanOrEqual(MIN_TARGET)
  }
  await noSideScroll(page)
  await expect(main.getByRole('link', { name: 'Continuer' })).toHaveAttribute('href', '/pulls')
  await main.getByRole('link', { name: 'Changer de pseudo' }).click()
  await expect(page).toHaveURL('/settings#settings-profile')
  await expect(page.locator('#settings-username')).toHaveValue(first.username)
  await reLogIn(page, me.email, me.password, true)
})

test('mot de passe non enregistré après la confirmation → dit, aucun ne vaut, « Choisir mon mot de passe » → /pulls', async ({ page, browser }) => {
  const a = await signUp(page)
  await cutPassword(page)
  await enterCode(page, await latestOtp(a.email), '/signup')
  const main = page.getByRole('main')
  await expect(main.getByRole('heading', { level: 1 })).toBeFocused()
  await expect(main.getByRole('alert')).toHaveText('L\'enregistrement de ton mot de passe n\'a pas été confirmé. Choisis-le maintenant\u00a0: sans lui, tu ne pourras pas te reconnecter.')
  // Onglet fermé ici, ou autre appareil : le mot de passe saisi n'ouvre rien, le lien « Mot de passe oublié ? » est à côté.
  const other = await browser.newContext()
  try {
    const elsewhere = await other.newPage()
    await reLogIn(elsewhere, a.email, a.password, false)
    await expect(elsewhere.getByRole('link', { name: 'Mot de passe oublié ?' })).toHaveAttribute('href', '/forgot-password')
  } finally {
    await other.close()
  }
  await main.getByRole('link', { name: 'Choisir mon mot de passe' }).click()
  await choosePassword(page, a.username, 'choisi-apres-e2e')
  await reLogIn(page, a.email, 'choisi-apres-e2e', true)
})

// Le réseau vient de faillir : le formulaire n'attend pas la lecture du pseudo, dont la phrase dit au moins où il se voit ; jamais la phrase
// d'une réinitialisation ordinaire avant celle de la confirmation.
test('choix du mot de passe après la confirmation : lecture du pseudo sans réponse, puis en échec → le formulaire est là et enregistre', async ({ page }) => {
  const a = await signUp(page)
  await cutPassword(page)
  await enterCode(page, await latestOtp(a.email), '/signup')
  let fail = () => {}
  const failed = new Promise<void>((r) => { fail = r })
  await page.route('**/rest/v1/profiles*', async (r) => { await failed; await r.abort() })
  const read = page.waitForEvent('requestfailed', (r) => r.url().includes('/rest/v1/profiles'))
  await page.evaluate(() => {
    const w = window as unknown as { wrong: boolean }
    w.wrong = false
    new MutationObserver(() => { w.wrong ||= document.body.innerText.includes('Il remplace l\'ancien') }).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true })
  })
  await page.getByRole('link', { name: 'Choisir mon mot de passe' }).click()
  await expect(page).toHaveURL(CHOOSE)
  const main = page.getByRole('main').filter({ visible: true })
  await expect(main).toContainText('Ton adresse est confirmée. Choisis le mot de passe de ton compte')
  await expect(page.getByLabel('Nouveau mot de passe')).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { wrong: boolean }).wrong)).toBe(false)
  await expect(main).toContainText('Ton pseudo se vérifie et se change dans les paramètres.')
  fail()
  await read
  await settle(page)
  await expect(main).toContainText('Ton pseudo se vérifie et se change dans les paramètres.')
  await page.unroute('**/rest/v1/profiles*')
  await page.getByLabel('Nouveau mot de passe').fill('choisi-sans-pseudo-e2e')
  await page.getByRole('button', { name: 'Enregistrer le mot de passe' }).click()
  await expect(page).toHaveURL('/pulls')
  await reLogIn(page, a.email, 'choisi-sans-pseudo-e2e', true)
})

// Règle 12 : sans verdict du serveur, l'issue est dite incertaine ; un refus est dit avec son message (un seul point) et le pseudo du compte.
for (const [name, reply, text] of [
  ['500 sans corps', { status: 500, body: '' }, UNSURE_NAME],
  ['200 illisible', { status: 200, body: '<html>' }, UNSURE_NAME],
  ['refus au message ponctué', { status: 403, json: { error: 'Ton compte est temporairement restreint.' } },
    'Ton compte est temporairement restreint. Ton pseudo est Autre_e2e\u00a0: tu peux le changer dans les paramètres.'],
] as const) {
  test(`pseudo saisi non appliqué après la confirmation (${name}) → dit, le mot de passe est enregistré`, async ({ page }) => {
    const a = await signUp(page)
    await confirmedAs(page, 'Autre_e2e')
    await page.route('**/api/settings/username', (r) => r.fulfill(reply))
    await enterCode(page, await latestOtp(a.email), '/signup')
    const main = page.getByRole('main')
    await expect(main.getByRole('alert')).toHaveText(text)
    await expect(main.getByRole('link', { name: 'Changer de pseudo' })).toHaveAttribute('href', '/settings#settings-profile')
    await reLogIn(page, a.email, a.password, true)
  })
}

// Notre courriel ne porte que le code ; le lien est bâti comme celui du modèle de GoTrue, de ce que le formulaire lui a envoyé.
test('adresse confirmée par un lien, sans le formulaire → choix du mot de passe', async ({ page }) => {
  const sent = page.waitForRequest('**/auth/v1/signup*')
  const a = await signUp(page)
  const url = new URL((await sent).url())
  const to = url.searchParams.get('redirect_to')!
  const token = sql(`select confirmation_token from auth.users where email = :'e'`, { e: a.email })
  await page.goto(`${url.origin}/auth/v1/verify?${new URLSearchParams({ token, type: 'signup', redirect_to: to })}`)
  await choosePassword(page, a.username, 'choisi-par-lien-e2e')
  await reLogIn(page, a.email, 'choisi-par-lien-e2e', true)
})

test('mot de passe enregistré mais réponse perdue → le même, choisi de nouveau, est accepté', async ({ page }) => {
  const a = await signUp(page)
  await cutPassword(page, true)
  await enterCode(page, await latestOtp(a.email), '/signup')
  await page.getByRole('link', { name: 'Choisir mon mot de passe' }).click()
  await choosePassword(page, a.username, a.password)
  await reLogIn(page, a.email, a.password, true)
})

test('réponse de la confirmation perdue → l\'adresse peut-être confirmée est dite, avec « Mot de passe oublié ? », gardé après un code refusé et un renvoi', async ({ page }) => {
  const a = await signUp(page)
  const code = await latestOtp(a.email)
  await routeOnce(page, '**/auth/v1/verify', async (r) => { await r.fetch(); await r.abort() })
  await enterCode(page, code, '/signup')
  const lost = 'La réponse s\'est perdue\u00a0: ton adresse est peut-être déjà confirmée. Réessaie\u202f; si le code est refusé, ou si aucun nouveau code n\'arrive, choisis un mot de passe par « Mot de passe oublié\u202f? », à la connexion.'
  const alerts = page.getByRole('main').getByRole('alert')
  await expect(alerts).toHaveText([lost])
  expect(sql(`select format('%s %s', email_confirmed_at is not null, encrypted_password is null) from auth.users where email = :'e'`, { e: a.email })).toBe('t t')
  await enterCode(page, code, '/signup')
  await expect(alerts).toHaveText(['Code invalide ou expiré.', lost])
  // GoTrue répond 200 sans rien envoyer à une adresse déjà confirmée.
  await page.getByRole('button', { name: 'Renvoyer le code' }).click()
  await expect(page.getByRole('main').getByRole('status')).toHaveText('Nouveau code envoyé.')
  await expect(alerts).toHaveText([lost])
})

test('connexion : œil « Afficher le mot de passe », champs signalés quand l\'accès est refusé', async ({ page }) => {
  await page.goto('/login')
  const eye = page.getByRole('button', { name: 'Afficher le mot de passe' })
  await expect(eye).toHaveAttribute('aria-pressed', 'false')
  await page.locator('#password').fill('secret-e2e')
  await eye.click()
  await expect(page.locator('#password')).toHaveAttribute('type', 'text')
  await expect(eye).toHaveAttribute('aria-pressed', 'true')
  await expect(eye).toBeFocused()
  await eye.click()
  await expect(page.locator('#password')).toHaveAttribute('type', 'password')
  await logIn(page, 'personne@test.local', 'mauvais-mot-de-passe')
  const alert = page.getByRole('main').getByRole('alert')
  await expect(alert).toHaveText('Adresse courriel ou mot de passe incorrect.')
  // Aide de M (connexion--erreur), au « tu », hors de l'alerte (son texte reste exact).
  await expect(page.getByRole('main').getByText('Vérifie tes informations, ou choisis un nouveau mot de passe.')).toBeVisible()
  for (const id of ['#email', '#password']) {
    await expect(page.locator(id)).toHaveAttribute('aria-invalid', 'true')
    const by = (await page.locator(id).getAttribute('aria-describedby'))!
    await expect(page.locator(`[id="${by}"]`)).toHaveText('Adresse courriel ou mot de passe incorrect.')
  }
})

test('cases non cochées → envoi impossible', async ({ page }) => {
  const form = await fillSignup(page, fresh())
  const age = form.getByLabel(AGE, { exact: true })
  const terms = form.getByLabel(TERMS, { exact: true })
  await expect(age).toHaveAttribute('required', '')
  await expect(terms).toHaveAttribute('required', '')
  const valid = () => form.evaluate((f: HTMLFormElement) => f.checkValidity())
  expect(await valid()).toBe(false)
  await age.check()
  expect(await valid()).toBe(false)
  await age.uncheck()
  await terms.check()
  expect(await valid()).toBe(false)
  await age.check()
  expect(await valid()).toBe(true)
})

test('connexion → next restauré', async ({ page, context }) => {
  const a = await signUp(page)
  await enterCode(page, await latestOtp(a.email))
  await context.clearCookies()

  await page.goto('/collection')
  await expect(page).toHaveURL('/login?next=%2Fcollection')
  await expect(page).toHaveTitle(pageTitle('Connexion'))
  await expect(page.locator('#email')).toHaveAttribute('type', 'email')
  await logIn(page, a.email, 'mauvais-mot-de-passe')
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('Adresse courriel ou mot de passe incorrect.')
  await logIn(page, a.email, a.password)
  await expect(page).toHaveURL('/collection')

  await context.clearCookies()
  await page.goto('/login')
  await logIn(page, a.email, a.password)
  await expect(page).toHaveURL('/pulls')
})

test('mot de passe oublié → lien → nouveau mot de passe → connexion', async ({ page, context }) => {
  const { uid, username } = makePlayer()
  const email = `${uid}@test.local` // adresse posée par tests.make_user
  await page.goto('/login')
  await page.getByRole('link', { name: 'Mot de passe oublié ?' }).click()
  await expect(page).toHaveURL('/forgot-password')
  await expect(page).toHaveTitle(pageTitle('Mot de passe oublié'))
  // « tu » (C3, Task 17) : la maquette vouvoie.
  await expect(page.getByRole('main')).toContainText('Nous t\'enverrons un lien pour choisir un nouveau mot de passe.')
  await page.getByLabel('Adresse courriel').fill(email)
  await page.getByRole('button', { name: 'Envoyer le lien' }).click()
  await expect(page.getByRole('main').getByRole('status')).toHaveText(/un lien vient d'être envoyé/)
  // Vue « Lien envoyé » (Task 17) : le formulaire laisse la place, le focus va au titre (jamais sur body), l'adresse est rappelée.
  const h1 = page.getByRole('main').getByRole('heading', { level: 1 })
  await expect(h1).toHaveText('Lien envoyé')
  await expect(h1).toBeFocused()
  await expect(page.getByRole('main')).toContainText(email)
  await expect(page.getByLabel('Adresse courriel').filter({ visible: true })).toHaveCount(0)
  // Adresse fautive : « Changer d'adresse » rend le formulaire, l'adresse dedans et focalisée (la vue est gardée par Activity).
  await page.getByRole('button', { name: 'Changer d\'adresse' }).click()
  await expect(page.getByLabel('Adresse courriel')).toBeFocused()
  await expect(page.getByLabel('Adresse courriel')).toHaveValue(email)
  await page.waitForTimeout(1_100)
  await page.getByRole('button', { name: 'Envoyer le lien' }).click()
  await expect(h1).toHaveText('Lien envoyé')
  await expect(h1).toBeFocused()
  // « Renvoyer le lien » : même envoi, jeton de vérification neuf ; GOTRUE_SMTP_MAX_FREQUENCY = 1 s.
  const first = await latestLink(email)
  await page.waitForTimeout(1_100)
  await page.getByRole('button', { name: 'Renvoyer le lien' }).click()
  await expect(page.getByRole('main').getByRole('status')).toHaveText(/^Nouveau lien envoyé\./)
  await expect.poll(() => latestLink(email)).not.toBe(first)

  // Lien du courriel : /callback?token_hash=…&type=recovery → /reset-password, sans passer par /auth/v1/verify.
  const link = new URL(await latestLink(email))
  expect([link.origin + link.pathname, link.searchParams.get('type')]).toEqual([new URL('/callback', page.url()).href, 'recovery'])
  await page.goto(link.href)
  await expect(page).toHaveURL('/reset-password')
  await expect(page).toHaveTitle(pageTitle('Nouveau mot de passe'))
  await expect(page.getByRole('main').getByRole('link', { name: 'Retour à la connexion' })).toHaveAttribute('href', '/login')
  // Le compte dont le mot de passe change, et où son pseudo se change (Task 27b).
  await expect(page.getByRole('main')).toContainText(`Ton pseudo est ${username}`)
  await expect(page.getByRole('main')).toContainText('Choisis le nouveau mot de passe de ton compte.')
  await page.getByLabel('Nouveau mot de passe').fill('nouveau-mot-de-passe')
  // Œil (Task 17) : le champ passe en clair, puis se masque de nouveau.
  const eye = page.getByRole('button', { name: 'Afficher le mot de passe' })
  await eye.click()
  await expect(page.getByLabel('Nouveau mot de passe')).toHaveAttribute('type', 'text')
  await eye.click()
  await expect(page.getByLabel('Nouveau mot de passe')).toHaveAttribute('type', 'password')
  await page.getByRole('button', { name: 'Enregistrer le mot de passe' }).click()
  await expect(page).toHaveURL('/pulls')

  await context.clearCookies()
  await page.goto('/login')
  await logIn(page, email, 'nouveau-mot-de-passe')
  await expect(page).toHaveURL('/pulls')
})

test('mot de passe oublié : le lien s\'ouvre dans un autre navigateur', async ({ page, browser }) => {
  const u = makePlayer()
  const link = await askLink(page, u)
  const other = await browser.newContext()
  try {
    const elsewhere = await other.newPage()
    await elsewhere.goto(link)
    await expect(elsewhere).toHaveURL('/reset-password')
    await expect(elsewhere.getByRole('main')).toContainText(`Ton pseudo est ${u.username}`)
    await elsewhere.getByLabel('Nouveau mot de passe').fill('choisi-ailleurs-e2e')
    await elsewhere.getByRole('button', { name: 'Enregistrer le mot de passe' }).click()
    await expect(elsewhere).toHaveURL('/pulls')
    await reLogIn(elsewhere, `${u.uid}@test.local`, 'choisi-ailleurs-e2e', true)
  } finally {
    await other.close()
  }
})

test('mot de passe oublié : lien déjà utilisé → « Lien invalide ou expiré »', async ({ page, browser }) => {
  const link = await askLink(page, makePlayer())
  await page.goto(link)
  await expect(page).toHaveURL('/reset-password')
  const other = await browser.newContext()
  try {
    const elsewhere = await other.newPage()
    await elsewhere.goto(link)
    await expect(elsewhere).toHaveURL(EXPIRED)
    await expect(elsewhere.getByRole('main').getByRole('alert')).toHaveText('Lien invalide ou expiré')
    expect(await other.cookies()).toEqual([])
  } finally {
    await other.close()
  }
})

// Jetons valides : seul leur type les fait refuser (GoTrue, lui, les accepterait), et le refus ne les consomme pas.
test('/callback : jeton d\'un autre type refusé, sans session', async ({ page, browser }) => {
  const pending = await signUp(page)
  const confirmation = sql(`select confirmation_token from auth.users where email = :'e'`, { e: pending.email })
  const link = await askLink(page, makePlayer())
  const recovery = new URL(link).searchParams.get('token_hash')!
  const other = await browser.newContext()
  try {
    const elsewhere = await other.newPage()
    for (const query of [`token_hash=${confirmation}&type=signup`, `token_hash=${recovery}&type=email`, `token_hash=${recovery}`]) {
      await elsewhere.goto(`/callback?${query}`)
      await expect(elsewhere, query).toHaveURL(EXPIRED)
      await expect(elsewhere.getByRole('main').getByRole('alert')).toHaveText('Lien invalide ou expiré')
      expect(await other.cookies(), query).toEqual([])
    }
    expect(sql(`select email_confirmed_at is null from auth.users where email = :'e'`, { e: pending.email })).toBe('t')
    await elsewhere.goto(link)
    await expect(elsewhere).toHaveURL('/reset-password')
  } finally {
    await other.close()
  }
})

test('mot de passe oublié : destination fixe, `next` ignoré', async ({ page }) => {
  const link = await askLink(page, makePlayer())
  await page.goto(`${link}&next=/collection`)
  await expect(page).toHaveURL('/reset-password')
  await expect(page.getByLabel('Nouveau mot de passe')).toBeVisible()
})

// Gabarit d'origine ({{ .ConfirmationURL }}), gardé par un projet dont la configuration Auth ne change pas (D:954) : lien PKCE, dans le même
// navigateur.
test('mot de passe oublié : lien PKCE par /auth/v1/verify → /callback?code=… → /reset-password', async ({ page }) => {
  const u = makePlayer()
  const token = new URL(await askLink(page, u)).searchParams.get('token_hash')!
  const back = new URL('/callback?next=/reset-password', page.url()).href
  const exchanged = page.waitForRequest((r) => new URL(r.url()).pathname === '/callback')
  await page.goto(`${SUPABASE_URL}/auth/v1/verify?${new URLSearchParams({ token, type: 'recovery', redirect_to: back })}`)
  expect(new URL((await exchanged).url()).searchParams.get('code')).toBeTruthy()
  await expect(page).toHaveURL('/reset-password')
  await expect(page.getByRole('main')).toContainText(`Ton pseudo est ${u.username}`)
})

// Adresse sans compte : GoTrue répond de même, sans courriel ni délai entre deux envois.
test('mot de passe oublié : « Renvoyer le lien » puis « Changer d\'adresse », deux fois de suite → le champ a le focus les deux fois', async ({ page }) => {
  const { email } = fresh()
  await page.goto('/forgot-password')
  const field = page.getByLabel('Adresse courriel')
  await field.fill(email)
  for (const turn of ['première fois', 'seconde fois']) {
    await page.getByRole('button', { name: 'Envoyer le lien' }).click()
    await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeFocused()
    await page.getByRole('button', { name: 'Renvoyer le lien' }).click()
    await expect(page.getByRole('main').getByRole('status')).toHaveText(/^Nouveau lien envoyé\./)
    await page.getByRole('button', { name: 'Changer d\'adresse' }).click()
    await expect(field, turn).toBeFocused()
    await expect(field).toHaveValue(email)
  }
})

test('lien de réinitialisation invalide → « Lien invalide ou expiré »', async ({ page }) => {
  await page.goto('/callback?code=faux&next=/reset-password')
  await expect(page).toHaveURL('/reset-password?error=invalid')
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('Lien invalide ou expiré')
  // Titre de l'état (maquette mot-de-passe--expire) ; l'alerte n'en garde que le texte, la phrase d'aide reste hors d'elle.
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText('Lien invalide ou expiré')
  await expect(page.getByRole('main').getByRole('link', { name: 'Demander un nouveau lien' })).toHaveAttribute('href', '/forgot-password')
  // Sans session non plus : aucun formulaire.
  await page.goto('/reset-password')
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('Lien invalide ou expiré')
  await expect(page.getByLabel('Nouveau mot de passe')).toHaveCount(0)
  // Autre lien refusé : retour à la connexion avec le même message.
  await page.goto('/callback?code=faux&next=/collection')
  await expect(page).toHaveURL('/login?error=invalid')
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('Lien invalide ou expiré')
})

test('compte non confirmé → /verify-email (adresse hors de l\'URL), renvoi du code, puis choix du mot de passe', async ({ page }) => {
  const a = await signUp(page)
  const first = await latestOtp(a.email)
  // Aucune PII dans les journaux de requêtes ni l'historique : l'adresse ne figure dans aucune URL demandée.
  const urls: string[] = []
  page.on('request', (r) => urls.push(decodeURIComponent(r.url())))
  // D'abord sans adresse : la page gardée en mémoire (Activity) puis réaffichée doit relire l'adresse posée par /login.
  await page.goto('/verify-email')
  await page.getByRole('main').getByRole('link', { name: 'Se connecter' }).click()
  await expect(page).toHaveURL('/login')
  await logIn(page, a.email, a.password)
  await expect(page).toHaveURL('/verify-email')
  await expect(page).toHaveTitle(pageTitle('Vérifier l\'e-mail'))
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText('Vérifier l\'e-mail')
  await expect(page.locator('#signup-otp-code')).toBeVisible()

  // GOTRUE_SMTP_MAX_FREQUENCY = 1 s depuis le premier e-mail ; latestOtp lit le plus récent, on attend donc le second.
  await page.waitForTimeout(1_100)
  await page.getByRole('button', { name: 'Renvoyer le code' }).click()
  await expect(page.getByRole('main').getByRole('status')).toHaveText('Nouveau code envoyé.')
  let code = first
  await expect.poll(async () => (code = await latestOtp(a.email))).not.toBe(first)
  // « Renvoyer le courriel » (vue « Vérifie ta boîte », Task 17) : même renvoi que « Renvoyer le code », vérification humaine comprise.
  await expect(page.getByRole('main')).toContainText(a.email)
  const second = code
  await page.waitForTimeout(1_100)
  const resent = page.waitForRequest((r) => new URL(r.url()).pathname === '/auth/v1/resend' && r.method() === 'POST')
  await page.getByRole('button', { name: 'Renvoyer le courriel' }).click()
  // Même retour que l'inscription, si le courriel porte un lien : le choix du mot de passe, jamais l'accueil sans avis.
  expect(new URL(new URL((await resent).url()).searchParams.get('redirect_to')!).searchParams.get('next')).toBe(CHOOSE)
  await expect(page.getByRole('main').getByRole('status')).toHaveText('Nouveau code envoyé.')
  await expect.poll(async () => (code = await latestOtp(a.email))).not.toBe(second)
  await enterCode(page, code, CHOOSE)
  expect(await page.evaluate(() => sessionStorage.getItem('wm.verifyEmail'))).toBeNull()
  await choosePassword(page, a.username, 'choisi-ici-e2e')
  expect(urls.filter((u) => u.includes(a.email) || u.includes('choisi-ici-e2e'))).toEqual([])
  await reLogIn(page, a.email, a.password, false)
  await reLogIn(page, a.email, 'choisi-ici-e2e', true)
})

test('/verify-email sans adresse → liens vers connexion et inscription', async ({ page }) => {
  await page.goto('/verify-email')
  const main = page.getByRole('main')
  await expect(main.getByRole('link', { name: 'Se connecter' })).toHaveAttribute('href', '/login')
  await expect(main.getByRole('link', { name: 'Créer un compte' })).toHaveAttribute('href', '/signup')
  await expect(page.locator('#signup-otp-code')).toHaveCount(0)
})
