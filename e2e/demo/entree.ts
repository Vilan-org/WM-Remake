// Entrée du parcours en ligne : la porte par son formulaire, une session par compte du jeu de démo, un appel par clé de route de R§3.
import { createClient } from '@supabase/supabase-js'
import { type BrowserContext, type Page, test as base } from '@playwright/test'
import { z } from 'zod'
import { idem, request } from '../../contract/users.ts'
import { GATE_COOKIE } from '../../lib/gate.ts'
import { connecte } from '../../migration/smoke.ts'
import { env } from '../../playwright.demo.config.ts'
import { land } from '../pages'

// Comptes de demo/jeu.sql (wm_demo.names), sauf Demo_Phare, le compte présenté : rien ici ne le fait agir ni ne marque ses messages lus.
export const COMPTES = ['Demo_Brume', 'Demo_Cobalt', 'Demo_Dune', 'Demo_Ecume', 'Demo_Fougere', 'Demo_Granit', 'Demo_Houle', 'Demo_Iris',
  'Demo_Jade', 'Demo_Lichen', 'Demo_Nuage']

export type Joueur = { nom: string } & Awaited<ReturnType<typeof connecte>>
export type Demande = { id?: string; q?: string; corps?: unknown; prefer?: string }
export type Appel = <T>(joueur: Joueur, statut: number | number[], forme: z.ZodType<T>, demande?: Demande) => Promise<T>

export const wm = () => createClient(env.supabase, env.secretKey, { auth: { persistSession: false } })

// Le pare-feu de Vercel répond à la place du site : ni une page ni une route cassée.
export class Defi extends Error {
  constructor(url: string, mitige: string) {
    super(`Défi de Vercel (x-vercel-mitigated: ${mitige}) sur ${new URL(url).pathname} : le site n'a pas répondu, rien ne prouve qu'il est cassé. `
      + 'Relancer plus tard, ou lancer la même commande depuis un poste.')
  }
}

// Un défi reçu par la page pendant `fait` passe avant toute autre erreur : ce qui a manqué ensuite n'est que sa suite.
export async function sansDefi<T>(page: Page, fait: () => Promise<T>): Promise<T> {
  let defi: Defi | undefined
  page.on('response', (r) => {
    const mitige = r.headers()['x-vercel-mitigated']
    if (mitige) defi ??= new Defi(r.url(), mitige)
  })
  const fini = await fait().catch((e) => { throw defi ?? e })
  if (defi) throw defi
  return fini
}

export type Entree = { porte: string; joueur: (nom: string) => Promise<Joueur>; appel: (cle: string) => Appel; premier: Premier }
// Premier compte de COMPTES pour lequel `cherche` trouve quelque chose, avec sa trouvaille.
type Premier = <T>(cherche: (j: Joueur) => Promise<T | undefined>) => Promise<[Joueur, T] | undefined>

export const test = base.extend<object, Entree & { publiable: string }>({
  // Cookie de la porte, posé par la page elle-même : GATE_COOKIE_SECRET n'est lisible nulle part.
  porte: [async ({ browser }, use) => {
    const page = await browser.newPage()
    await sansDefi(page, async () => {
      await page.goto(`${env.site}/gate`)
      // Par le DOM : le titre de l'étape fill() garderait le mot de passe dans le rapport.
      await page.getByLabel('Mot de passe de la démo').evaluate((el, v) => { (el as HTMLInputElement).value = v }, env.porte)
      const [reponse] = await Promise.all([
        page.waitForResponse((r) => r.request().method() === 'POST'), page.getByRole('button', { name: 'Entrer' }).click()])
      await page.waitForURL((u) => u.pathname !== '/gate').catch(async () => {
        const refuse = await page.getByText('Mot de passe incorrect.').isVisible()
        throw new Error('La porte n\'a pas ouvert : '
          + (refuse ? 'DEMO_GATE_PASSWORD n\'est pas le mot de passe de la démo.' : `POST /gate a répondu ${reponse.status()}.`))
      })
    })
    const cookie = (await page.context().cookies()).find((c) => c.name === GATE_COOKIE)
    await page.close()
    if (!cookie) throw new Error(`${env.site} n'a pas de porte : DEMO_URL ne vise pas la démo.`)
    await use(cookie.value)
  }, { scope: 'worker' }],

  joueur: [async ({}, use) => {
    const ouverts = new Map<string, Promise<Joueur>>()
    await use((nom) => {
      if (!ouverts.has(nom)) ouverts.set(nom, entre(nom))
      return ouverts.get(nom)!
    })
  }, { scope: 'worker' }],

  // Clé publiable du projet, lue dans une requête du site : elle n'est écrite nulle part dans le dépôt.
  publiable: [async ({ browser, porte, joueur }, use) => {
    const context = await browser.newContext()
    await poseCookies(context, porte, await joueur(COMPTES[0]))
    const page = await context.newPage()
    const [req] = await sansDefi(page, () => Promise.all(
      [page.waitForRequest((r) => r.url().startsWith(`${env.supabase}/rest/v1/`)), land(page, `${env.site}/pulls`)]))
    const cle = await req.headerValue('apikey')
    await context.close()
    await use(cle!)
  }, { scope: 'worker' }],

  // Méthode et chemin viennent de la clé (« POST /api/marketplace/{id}/bid ») : l'appel ne peut pas porter sur une autre route.
  appel: [async ({ porte, publiable }, use) => {
    await use((cle) => async (joueur, statut, forme, { id = '', q, corps, prefer } = {}) => {
      const [method, chemin] = cle.split(' ')
      const url = chemin.replace(/\{[^}]*\}/, encodeURIComponent(id)) + (q ? `?${q}` : '')
      const res = url.startsWith('/')
        ? await request(env.site, url, { method, body: corps,
          headers: { cookie: `${GATE_COOKIE}=${porte}; ${joueur.cookie.name}=${joueur.cookie.value}`, ...(method !== 'GET' && idem()) } })
        : await request(env.supabase, `/${url}`, { method, body: corps,
          headers: { apikey: publiable, authorization: `Bearer ${joueur.jeton}`, ...(prefer && { prefer }) } })
      const mitige = res.headers.get('x-vercel-mitigated')
      if (mitige) throw new Defi(res.url, mitige)
      const texte = await res.text()
      if (![statut].flat().includes(res.status)) throw new Error(`${cle} : ${res.status} au lieu de ${statut}${res.ok ? '' : ` ${texte.slice(0, 300)}`}`)
      return forme.parse(texte ? JSON.parse(texte) : null)
    })
  }, { scope: 'worker' }],

  premier: [async ({ joueur }, use) => {
    await use(async (cherche) => {
      for (const nom of COMPTES) {
        const j = await joueur(nom)
        const trouve = await cherche(j)
        if (trouve !== undefined) return [j, trouve]
      }
    })
  }, { scope: 'worker' }],
})

// Compte retrouvé par son pseudo : son adresse prend un rang après un retrait du jeu (wm_demo.email). @demo.invalid, que personne ne peut
// confirmer, garantit que le compte est au jeu et non à un vrai joueur.
async function entre(nom: string): Promise<Joueur> {
  const db = wm()
  const { data } = await db.from('profiles').select('id').eq('username', nom).maybeSingle().throwOnError()
  if (!data) throw new Error(`${nom} n'existe pas : le jeu de démo n'est pas posé (demo/jeu.sql).`)
  const compte = await db.auth.admin.getUserById(data.id as string)
  if (compte.error) throw compte.error
  const { email } = compte.data.user
  if (!email?.endsWith('@demo.invalid')) throw new Error(`${nom} n'est pas un compte du jeu de démo : rien n'est joué avec lui.`)
  return { nom, ...await connecte({ ...env, publishableKey: env.secretKey }, email) }
}

export const poseCookies = (context: BrowserContext, porte: string, joueur?: Joueur) => context.addCookies(
  [{ name: GATE_COOKIE, value: porte }, ...(joueur ? [joueur.cookie] : [])].map((c) => ({ ...c, url: env.site })))
