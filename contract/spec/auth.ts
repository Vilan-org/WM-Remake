import assert from 'node:assert/strict'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { RouteSpec } from '../../lib/contract.ts'
import { SECRET_KEY } from '../harness.ts'
import { latestLink, latestMail, latestOtp } from '../mail.ts'
import { api, authCookie, failed, makeUser, ok, psql } from '../users.ts'

const KEY = 'sb_publishable_test'

// GoTrue derrière la passerelle, comme supabase-js : clé publiable en apikey (key : la clé secrète, API admin), jeton du joueur en Bearer.
function gotrue(supabaseUrl: string, path: string, body?: unknown,
  { method = body === undefined ? 'GET' : 'POST', key = KEY, token }: { method?: string; key?: string; token?: string } = {}): Promise<Response> {
  return fetch(`${supabaseUrl}/auth/v1${path}`, {
    method,
    headers: { apikey: key, 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

// Connexion par mot de passe : 'session', ou le code du refus.
async function logIn(supabaseUrl: string, email: string, password: string): Promise<string> {
  const body = (await (await gotrue(supabaseUrl, '/token?grant_type=password', { email, password })).json()) as { access_token?: string; error_code?: string }
  return body.access_token ? 'session' : String(body.error_code)
}

// updateUser({ password }) de supabase-js, avec la session rendue par la confirmation.
async function setPassword(supabaseUrl: string, token: string, password: string): Promise<void> {
  const res = await gotrue(supabaseUrl, '/user', { password }, { method: 'PUT', token })
  assert.equal(res.status, 200, await res.text())
}

const signupBody = (username: string) =>
  ({ email: `${randomUUID()}@test.local`, password: 'mot-de-passe-de-test', data: { username, age_confirmed: true, terms_version: 'test' } })

// Inscription confirmée par le code reçu dans Mailpit : session GoTrue du nouveau joueur.
async function signUp(supabaseUrl: string): Promise<{ email: string; password: string; username: string; accessToken: string }> {
  const body = signupBody(`a_${randomUUID().slice(-12)}`)
  const { email, password, data: { username } } = body
  const signup = await gotrue(supabaseUrl, '/signup', body)
  assert.equal(signup.status, 200, await signup.text())
  // Modèle FR servi par la passerelle : GoTrue retombe en silence sur le sien s'il ne le lit pas.
  const mail = await latestMail(email)
  assert.equal(mail.subject, 'Ton code de confirmation')
  assert.match(mail.text, /Il expire dans une heure/)
  const verify = await gotrue(supabaseUrl, '/verify', { type: 'signup', email, token: await latestOtp(email) })
  assert.equal(verify.status, 200)
  const { access_token: accessToken } = (await verify.json()) as { access_token: string }
  return { email, password, username, accessToken }
}

// GoTrue lui-même (R§3.11) : seules les routes qu'emprunte l'app, hors recap des routes /api.
export const auth: RouteSpec = {
  method: 'POST',
  path: '/auth/v1/*',
  source: 'R§3.11',
  confidence: 'conf.',
  cases: [
    {
      name: 'GET /auth/v1/health via la passerelle → 200 et version v2.197.0',
      run: async ({ backend }) => {
        const res = await gotrue(backend.supabaseUrl, '/health')
        assert.equal(res.status, 200)
        assert.equal(((await res.json()) as { version: string }).version, 'v2.197.0')
      },
    },
    {
      name: 'inscription → code à 6 chiffres reçu dans Mailpit → verify → JWT ES256 du kid du banc, accepté par PostgREST : profiles = le pseudo choisi',
      run: async ({ backend }) => {
        const { username, accessToken } = await signUp(backend.supabaseUrl)
        const { alg, kid } = JSON.parse(Buffer.from(accessToken.split('.')[0], 'base64url').toString()) as { alg: string; kid: string }
        assert.deepEqual({ alg, kid }, { alg: 'ES256', kid: 'wm-test-es256' })
        const res = await fetch(`${backend.supabaseUrl}/rest/v1/profiles?select=username`, {
          headers: { apikey: KEY, authorization: `Bearer ${accessToken}` },
        })
        assert.equal(res.status, 200)
        assert.deepEqual(await res.json(), [{ username }]) // profil créé par le trigger d'inscription
      },
    },
    {
      name: 'pseudo pris (autre casse) → statut ≥ 400, « Ce pseudo est déjà pris » dans le corps',
      run: async ({ backend }) => {
        const { username } = makeUser(backend.databaseUrl)
        const res = await gotrue(backend.supabaseUrl, '/signup', signupBody(username.toUpperCase()))
        const text = await res.text()
        assert.ok(res.status >= 400, `${res.status} ${text}`)
        assert.match(text, /Ce pseudo est déjà pris/)
      },
    },
    {
      name: 'deux inscriptions simultanées du même pseudo → une seule réussit, un seul profil',
      run: async ({ backend }) => {
        const username = `s_${randomUUID().slice(-12)}`
        const results = await Promise.all([0, 1].map(async () => {
          const res = await gotrue(backend.supabaseUrl, '/signup', signupBody(username))
          return { status: res.status, text: await res.text() }
        }))
        assert.deepEqual(results.map((r) => r.status >= 400).sort(), [false, true], JSON.stringify(results))
        assert.match(results.find((r) => r.status >= 400)!.text, /Ce pseudo est déjà pris/)
        assert.equal(psql(backend.databaseUrl, `select count(*) from public.profiles where lower(username) = lower(:'u')`, { u: username }), '1')
      },
    },
    {
      name: 'connexion par mot de passe : aucun après la confirmation (invalid_credentials) ; celui qu\'enregistre la personne qui a confirmé → session',
      run: async ({ backend: { supabaseUrl } }) => {
        const { email, password, accessToken } = await signUp(supabaseUrl)
        assert.equal(await logIn(supabaseUrl, email, password), 'invalid_credentials')
        await setPassword(supabaseUrl, accessToken, password)
        assert.equal(await logIn(supabaseUrl, email, password), 'session')
      },
    },
    {
      name: 'adresse inscrite plusieurs fois, code renvoyé → aucun mot de passe saisi avant la confirmation ne vaut ; seul le suivant ouvre la session',
      run: async ({ backend: { supabaseUrl, databaseUrl } }) => {
        const body = signupBody(`p_${randomUUID().slice(-12)}`)
        const { email } = body
        const before = ['premier-mot-de-passe', 'deuxieme-mot-de-passe']
        for (const password of [...before, before[0], null]) {
          // Renvoi permis par GoTrue (une seconde au moins entre deux envois au banc).
          psql(databaseUrl, `update auth.users set confirmation_sent_at = now() - interval '1 minute' where email = :'email'`, { email })
          const res = password ? await gotrue(supabaseUrl, '/signup', { ...body, password }) : await gotrue(supabaseUrl, '/resend', { type: 'signup', email })
          assert.equal(res.status, 200, await res.text())
        }
        const verify = await gotrue(supabaseUrl, '/verify', { type: 'signup', email, token: await latestOtp(email) })
        assert.equal(verify.status, 200, await verify.clone().text())
        const { access_token: token } = (await verify.json()) as { access_token: string }
        for (const password of before) assert.equal(await logIn(supabaseUrl, email, password), 'invalid_credentials')
        await setPassword(supabaseUrl, token, 'mot-de-passe-choisi')
        assert.deepEqual(await Promise.all([...before, 'mot-de-passe-choisi'].map((p) => logIn(supabaseUrl, email, p))),
          ['invalid_credentials', 'invalid_credentials', 'session'])
      },
    },
    {
      name: '« Mot de passe oublié ? » d\'un compte en attente : son lien confirme l\'adresse, aucun mot de passe saisi avant lui ne vaut',
      run: async ({ backend: { supabaseUrl, databaseUrl } }) => {
        const body = signupBody(`q_${randomUUID().slice(-12)}`)
        assert.equal((await gotrue(supabaseUrl, '/signup', body)).status, 200)
        await latestMail(body.email)
        assert.equal((await gotrue(supabaseUrl, '/recover', { email: body.email })).status, 200)
        // Le courriel du lien arrive après celui du code : on attend le lien.
        let link = ''
        for (const end = Date.now() + 10_000; !link && Date.now() < end;) link = await latestLink(body.email).catch(() => '')
        assert.equal((await fetch(link, { redirect: 'manual' })).status, 303)
        assert.equal(psql(databaseUrl, `select email_confirmed_at is not null from auth.users where email = :'e'`, { e: body.email }), 't')
        assert.equal(await logIn(supabaseUrl, body.email, body.password), 'invalid_credentials')
      },
    },
    {
      name: 'compte créé déjà confirmé par l\'API admin → son mot de passe est gardé',
      run: async ({ backend: { supabaseUrl } }) => {
        const { email, password, data } = signupBody(`c_${randomUUID().slice(-12)}`)
        const res = await gotrue(supabaseUrl, '/admin/users', { email, password, email_confirm: true, user_metadata: data }, { key: SECRET_KEY })
        assert.equal(res.status, 200, await res.text())
        assert.equal(await logIn(supabaseUrl, email, password), 'session')
      },
    },
    {
      name: 'joueur de makeUser : le jeton de son authCookie → GET /auth/v1/user 200, même id (ligne auth.users lisible par GoTrue)',
      run: async ({ backend }) => {
        const { uid } = makeUser(backend.databaseUrl)
        const { value } = authCookie(backend, uid)
        const { access_token } = JSON.parse(Buffer.from(value.slice('base64-'.length), 'base64url').toString()) as { access_token: string }
        const res = await fetch(`${backend.supabaseUrl}/auth/v1/user`, { headers: { apikey: KEY, authorization: `Bearer ${access_token}` } })
        assert.equal(res.status, 200, await res.clone().text())
        assert.equal(((await res.json()) as { id: string }).id, uid)
      },
    },
  ],
}

// Inscription du formulaire (Task 27) : l'empreinte de sa clé dans les métadonnées ; id du compte et clé gardés par le client.
async function pendingSignup(supabaseUrl: string, username: string): Promise<{ id: string; key: string; email: string }> {
  const key = randomBytes(32).toString('hex')
  const body = signupBody(username)
  const res = await gotrue(supabaseUrl, '/signup', { ...body, data: { ...body.data, release_hash: createHash('sha256').update(key).digest('hex') } })
  assert.equal(res.status, 200, await res.clone().text())
  return { id: ((await res.json()) as { id: string }).id, key, email: body.email }
}

const Released = z.strictObject({ released: z.literal(true), auth_pending: z.literal(false) })
const NotReleased = z.strictObject({ released: z.literal(false) })

// « Changer d'adresse » de l'inscription (O11, Q22) : sans session, la clé du formulaire prouve le compte.
export const signupRelease: RouteSpec = {
  method: 'POST',
  path: '/api/signup/release',
  source: 'D§7.1',
  confidence: 'ajouté',
  cases: [
    {
      name: 'clé fausse → { released: false }, pseudo pris ; bonne clé → { released: true, auth_pending: false } : suppression douce GoTrue, pierre tombale faite, pseudo et adresse libres ; rejouée → { released: false }',
      run: async (env) => {
        const { supabaseUrl, databaseUrl } = env.backend
        const username = `r_${randomUUID().slice(-12)}`
        const { id, key, email } = await pendingSignup(supabaseUrl, username)
        const release = (k: string) => api(env, '/api/signup/release', { method: 'POST', body: { user_id: id, key: k } })
        await ok(await release(randomBytes(32).toString('hex')), NotReleased)
        const taken = await gotrue(supabaseUrl, '/signup', signupBody(username))
        assert.match(await taken.text(), /Ce pseudo est déjà pris/)
        await ok(await release(key), Released)
        // Métadonnées vidées par la suppression douce (G1) : ni l'empreinte release_hash ni le pseudo d'origine ne restent.
        assert.equal(psql(databaseUrl, `select format('%s %s %s %s', u.deleted_at is not null, u.email = :'email', d.auth_done_at is not null,
          coalesce(u.raw_user_meta_data, '{}') = '{}') from auth.users u join wm.deleted_accounts d on d.user_id = u.id where u.id = :'id'`,
        { id, email }), 't f t t')
        // Le pseudo et l'adresse, pris de nouveau par une autre inscription.
        const again = await gotrue(supabaseUrl, '/signup', { ...signupBody(username), email })
        assert.equal(again.status, 200, await again.clone().text())
        assert.equal(psql(databaseUrl, `select count(*) from public.profiles where lower(username) = lower(:'u')`, { u: username }), '1')
        await ok(await release(key), NotReleased)
      },
    },
    {
      name: 'compte confirmé ou inconnu → { released: false }, compte intact',
      run: async (env) => {
        const { supabaseUrl, databaseUrl } = env.backend
        const { id, key, email } = await pendingSignup(supabaseUrl, `r_${randomUUID().slice(-12)}`)
        const verify = await gotrue(supabaseUrl, '/verify', { type: 'signup', email, token: await latestOtp(email) })
        assert.equal(verify.status, 200)
        for (const user_id of [id, randomUUID()]) {
          await ok(await api(env, '/api/signup/release', { method: 'POST', body: { user_id, key } }), NotReleased)
        }
        assert.equal(psql(databaseUrl, `select count(*) from wm.deleted_accounts where user_id = :'id'`, { id }), '0')
      },
    },
    {
      name: 'clé courte, en majuscules ou id absent → 400 invalid_request',
      run: async (env) => {
        for (const body of [{ user_id: randomUUID(), key: 'ab' }, { user_id: randomUUID(), key: 'AB'.repeat(32) }, { key: 'ab'.repeat(32) }]) {
          await failed(await api(env, '/api/signup/release', { method: 'POST', body }), 400, 'invalid_request')
        }
      },
    },
  ],
}
