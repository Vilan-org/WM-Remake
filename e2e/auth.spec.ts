import type { Page } from '@playwright/test'
import { latestLink, latestOtp } from '../contract/mail.ts'
import { pageTitle } from '../lib/brand.ts'
import { type Account, expect, fresh, logIn, makePlayer, routeOnce, sql, test } from './fixtures'

// Textes exacts des deux cases (R§2.1).
const AGE = 'Je confirme avoir au moins 18 ans et je comprends que les cartes proviennent de Wikipédia et peuvent inclure du contenu sensible.'
const TERMS = 'J\'accepte les Conditions d\'utilisation et les Règles de la communauté.'

async function fillSignup(page: Page, a: Account) {
  await page.goto('/signup')
  const form = page.locator('form#signup-form')
  await form.locator('#username').fill(a.username)
  await form.locator('#email').fill(a.email)
  await form.locator('#password').fill(a.password)
  return form
}

// Jusqu'à l'étape du code : le compte existe mais n'est pas confirmé.
async function signUp(page: Page): Promise<Account> {
  const a = fresh()
  const form = await fillSignup(page, a)
  await form.getByLabel(AGE, { exact: true }).check()
  await form.getByLabel(TERMS, { exact: true }).check()
  await form.getByRole('button', { name: 'Créer mon compte' }).click()
  await expect(page.locator('#signup-otp-code')).toBeVisible()
  return a
}

async function enterCode(page: Page, code: string) {
  await page.locator('#signup-otp-code').fill(code)
  await page.getByRole('button', { name: 'Valider le code' }).click()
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
  await form.getByLabel(AGE, { exact: true }).check()
  await form.getByLabel(TERMS, { exact: true }).check()
  await form.getByRole('button', { name: 'Créer mon compte' }).click()
  await expect(page.locator('#signup-otp-code')).toBeVisible()
  await expect(page.getByRole('main')).toContainText(email)
  expect(checks).toEqual([])
  // L'ancienne : pierre tombale et suppression douce GoTrue faites ; le pseudo est celui du nouveau compte.
  expect(sql(`select format('%s %s', u.deleted_at is not null, d.auth_done_at is not null) from auth.users u
    join wm.deleted_accounts d on d.user_id = u.id where u.id = :'old'`, { old })).toBe('t t')
  expect(sql(`select u.email from auth.users u join public.profiles p on p.id = u.id where p.username = :'u'`, { u: a.username })).toBe(email)
  await enterCode(page, await latestOtp(email))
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
  // Renvoi du code permis par GoTrue (une seconde au moins entre deux envois au banc).
  sql(`update auth.users set confirmation_sent_at = now() - interval '1 minute' where email = :'e'`, { e: a.email })
  const form = await fillSignup(page, { ...fresh(), email: a.email })
  await form.getByLabel(AGE, { exact: true }).check()
  await form.getByLabel(TERMS, { exact: true }).check()
  await form.getByRole('button', { name: 'Créer mon compte' }).click()
  await expect(page.locator('#signup-otp-code')).toBeVisible()
  expect(sql(`select p.username from auth.users u join public.profiles p on p.id = u.id where u.email = :'e'`, { e: a.email })).toBe(a.username)
  await page.getByRole('button', { name: 'Changer d\'adresse' }).click()
  await expect(page.getByText(/^Ton pseudo reste réservé/)).toBeVisible()
  await expect(form.locator('#username')).toHaveValue('')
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
  const { uid } = makePlayer()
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
  // « Renvoyer le lien » : même envoi, jeton de vérification neuf ; GOTRUE_SMTP_MAX_FREQUENCY = 1 s.
  const first = await latestLink(email)
  await page.waitForTimeout(1_100)
  await page.getByRole('button', { name: 'Renvoyer le lien' }).click()
  await expect(page.getByRole('main').getByRole('status')).toHaveText(/^Nouveau lien envoyé\./)
  await expect.poll(() => latestLink(email)).not.toBe(first)

  // Lien PKCE : /auth/v1/verify → /callback?next=/reset-password&code=… → /reset-password.
  await page.goto(await latestLink(email))
  await expect(page).toHaveURL('/reset-password')
  await expect(page).toHaveTitle(pageTitle('Nouveau mot de passe'))
  await expect(page.getByRole('main').getByRole('link', { name: 'Retour à la connexion' })).toHaveAttribute('href', '/login')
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

test('compte non confirmé → /verify-email (adresse hors de l\'URL), renvoi du code', async ({ page }) => {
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
  await page.getByRole('button', { name: 'Renvoyer le courriel' }).click()
  await expect(page.getByRole('main').getByRole('status')).toHaveText('Nouveau code envoyé.')
  await expect.poll(async () => (code = await latestOtp(a.email))).not.toBe(second)
  await enterCode(page, code)
  expect(urls.filter((u) => u.includes(a.email))).toEqual([])
  expect(await page.evaluate(() => sessionStorage.getItem('wm.verifyEmail'))).toBeNull()
})

test('/verify-email sans adresse → liens vers connexion et inscription', async ({ page }) => {
  await page.goto('/verify-email')
  const main = page.getByRole('main')
  await expect(main.getByRole('link', { name: 'Se connecter' })).toHaveAttribute('href', '/login')
  await expect(main.getByRole('link', { name: 'Créer un compte' })).toHaveAttribute('href', '/signup')
  await expect(page.locator('#signup-otp-code')).toHaveCount(0)
})
