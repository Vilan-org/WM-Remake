// Fumée de la bascule (D§11.5) : un tour de jeu par l'API de l'app, avec deux comptes dédiés ; s'arrête à la première étape fautive.
//   APP_URL=… SMOKE_A=<adresse> SMOKE_B=<adresse> node migration/smoke.ts
// avec les variables du déploiement : NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY et, s'ils y sont
// posés, NEXT_PUBLIC_AUTH_COOKIE_NAME, DEMO_GATE_PASSWORD et GATE_COOKIE_SECRET. Sortie 0 si tout passe, 1 sinon.
// Les comptes existent avant la fenêtre : amis et gratuits ; chaque tour prend un paquet à A et un wikibidou à B.
// Tout est écrit pour de vrai : la première enchère, misée, reste au marché. Aucune enchère d'un autre joueur n'est ouverte.
// Passe pendant le gel : rien ici ne vient du navigateur. sync_profile_packs, qu'il appelle, se vérifie après « degel » en ouvrant /pulls ; les
// invariants, par migration/verdict.sql seul : l'étape « verdict » compare aussi l'empreinte, que ce tour change, et dirait NO-GO.
import { createClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { cookieOf } from '../contract/jwt.ts'
import { Health } from '../contract/spec/health.ts'
import { Bid, Created } from '../contract/spec/market.ts'
import { Cards } from '../contract/spec/packs.ts'
import { Prefs } from '../contract/spec/push.ts'
import { Acted, Trade } from '../contract/spec/trades.ts'
import { created, gotrue, idem, ok, refused, request } from '../contract/users.ts'
import { GATE_COOKIE, gateEnv, gateToken } from '../lib/gate.ts'

export type Etape = { nom: string; ok: boolean; detail: string }
type Joueur = { uid: string; cookie: string }
type Projet = { supabase: string; secretKey: string; publishableKey: string; cookieName?: string }

// Session d'un compte, sans son mot de passe, humain vérifié : un jeton à usage unique, sans courriel ni captcha (GoTrue v2.197.0). recovery
// et non magiclink, qui créerait le compte d'une adresse inconnue.
export async function connecte(o: Projet, email: string) {
  const { hashed_token } = await ok(await gotrue(o.supabase, '/admin/generate_link', { type: 'recovery', email },
    { key: o.secretKey, token: o.secretKey }), z.object({ hashed_token: z.string() }))
  const session = await ok(await gotrue(o.supabase, '/verify', { type: 'recovery', token_hash: hashed_token }, { key: o.publishableKey }),
    z.looseObject({ access_token: z.string(), user: z.looseObject({ id: z.uuid() }) }))
  const uid = session.user.id
  await createClient(o.supabase, o.secretKey).schema('wm').rpc('set_human_verified', { p_uid: uid }).throwOnError()
  return { uid, jeton: session.access_token, cookie: cookieOf(o.supabase, session, o.cookieName) }
}

export async function smoke(o: Projet & { app: string; a: string; b: string; gate?: ReturnType<typeof gateEnv> }): Promise<Etape[]> {
  const porte = o.gate ? `${GATE_COOKIE}=${await gateToken(o.gate.secret, o.gate.password)}; ` : ''
  const entre = async (email: string): Promise<Joueur> => {
    const { uid, cookie } = await connecte(o, email)
    return { uid, cookie: `${porte}${cookie.name}=${cookie.value}` }
  }
  const appelle = (joueur: Joueur, method: string, chemin: string, body?: unknown) =>
    request(o.app, chemin, { method, body, headers: { cookie: joueur.cookie, ...(method !== 'GET' && idem()) } })
  const vend = async (card_id: string) =>
    (await created(await appelle(a, 'POST', '/api/marketplace', { card_id, base_amount: 1, duration_minutes: 60 }), Created)).id

  let a: Joueur, b: Joueur, cartes: z.infer<typeof Cards>['cards'], misee: string, retiree: string, echange: string
  const etapes: [nom: string, joue: () => Promise<unknown>][] = [
    ['santé', async () => ok(await request(o.app, '/api/health'), Health)],
    ['connexion de A', async () => { a = await entre(o.a) }],
    ['connexion de B', async () => { b = await entre(o.b) }],
    ['ouverture', async () => { cartes = (await ok(await appelle(a, 'POST', '/api/packs/open'), Cards)).cards }],
    ['première enchère', async () => { misee = await vend(cartes[0].user_card_id) }],
    ['seconde enchère', async () => { retiree = await vend(cartes[1].user_card_id) }],
    ['mise', async () => ok(await appelle(b, 'POST', `/api/marketplace/${misee}/bid`, { amount: 1 }), Bid)],
    ['retrait', async () => ok(await appelle(a, 'DELETE', `/api/marketplace/${retiree}`), z.object({ ok: z.literal(true) }))],
    ['échange créé', async () => {
      const { user_card_id, card_id } = cartes[2]
      const corps = { recipient_id: b.uid, items: [{ user_card_id, card_id, offered_by: a.uid }] }
      echange = (await ok(await appelle(a, 'POST', '/api/trades', corps), Trade)).id
    }],
    ['échange accepté', async () => ok(await appelle(b, 'PATCH', `/api/trades/${echange}`, { action: 'accept' }), Acted)],
    ['défausse', async () => ok(await appelle(a, 'POST', `/api/user-cards/${cartes[3].user_card_id}/discard`), z.object({ balance: z.int() }))],
    ['refus Pro', async () => refused(await appelle(a, 'POST', '/api/packs/pro-daily'), 403, 'Fonction réservée aux membres Pro', 'pro_required')],
    ['clé de notifications', async () => ok(await appelle(a, 'GET', '/api/settings/notifications'), Prefs)],
  ]
  const faites: Etape[] = []
  for (const [nom, joue] of etapes) {
    try {
      await joue()
      faites.push({ nom, ok: true, detail: '' })
    } catch (e) {
      const { message, cause } = e as Error & { cause?: { code?: string; message?: string } }
      // Un en-tête refusé par fetch cite sa valeur, donc la clé.
      const detail = [message, cause?.code ?? cause?.message].filter(Boolean).join(' ').replaceAll(o.secretKey, '***').replace(/\s+/g, ' ')
      return [...faites, { nom, ok: false, detail }]
    }
  }
  return faites
}

if (import.meta.main) {
  const env = z.object({
    APP_URL: z.url(), NEXT_PUBLIC_SUPABASE_URL: z.url(), SUPABASE_SECRET_KEY: z.string().min(1), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
    SMOKE_A: z.email(), SMOKE_B: z.email(), NEXT_PUBLIC_AUTH_COOKIE_NAME: z.string().regex(/^\S*$/).optional(),
  }).parse(process.env)
  const etapes = await smoke({
    app: env.APP_URL, supabase: env.NEXT_PUBLIC_SUPABASE_URL, secretKey: env.SUPABASE_SECRET_KEY, publishableKey: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    a: env.SMOKE_A, b: env.SMOKE_B, cookieName: env.NEXT_PUBLIC_AUTH_COOKIE_NAME || undefined, gate: gateEnv(),
  })
  for (const { nom, ok, detail } of etapes) console.log(ok ? `ok ${nom}` : `ÉCHEC ${nom} : ${detail}`)
  process.exitCode = etapes.at(-1)?.ok ? 0 : 1
}
