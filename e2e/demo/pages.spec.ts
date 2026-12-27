// Chaque page de R§2, sur le site en ligne : son marqueur « prête » atteint, aucune réponse 5xx, aucune erreur de console. /admin reste au banc.
import { globSync } from 'node:fs'
import { expect, type Page } from '@playwright/test'
import { z } from 'zod'
import { env } from '../../playwright.demo.config.ts'
import { openPage, PUBLIC } from '../pages'
import { type Appel, COMPTES, Defi, type Joueur, poseCookies, sansDefi, test } from './entree'

const CONNECTEES = ['/pulls', '/collection', '/global-collection', '/trades', '/trades/new', '/marketplace', '/profile', '/battle', '/guild', '/friends',
  '/dms', '/achievements', '/leaderboard', '/settings']

// Nos adresses seulement : une image de Wikimedia ou Turnstile en panne n'est pas une page cassée.
const denous = (texte: string) => !texte || [env.site, env.supabase].some((origine) => texte.includes(origine))

// Refus documenté (R§3.8, une vérification toutes les 5 min) : chaque page ouvre ici un navigateur neuf, qui n'a pas retenu la dernière.
const attendu = (url: string, texte: string) => url.endsWith('/api/achievements/check') && texte.includes('429')

// Ouvre par `ouvre`, puis attend le calme du réseau : une lecture en retard compte aussi.
async function saine(page: Page, ouvre: () => Promise<unknown>) {
  const fautes: string[] = []
  page.on('response', (r) => {
    if (r.status() >= 500 && denous(r.url())) fautes.push(`${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`)
  })
  page.on('console', (m) => {
    const { url } = m.location()
    if (m.type() === 'error' && denous(url) && !attendu(url, m.text())) fautes.push(`console : ${m.text()} (${url})`)
  })
  page.on('pageerror', (e) => { if (denous(e.stack ?? '')) fautes.push(`exception : ${e.message}`) })
  const echec = await sansDefi(page, () => ouvre().then(() => page.waitForLoadState('networkidle'))).then(() => undefined, (e: Error) => e)
  // Le défi d'abord : la page n'a pas été servie, son marqueur et ses erreurs ne disent rien d'elle.
  if (echec instanceof Defi) throw echec
  expect(fautes).toEqual([])
  if (echec) throw echec
}

for (const chemin of PUBLIC) {
  test(`${chemin}, sans session`, async ({ page, context, porte }) => {
    await poseCookies(context, porte)
    await saine(page, () => openPage(page, chemin))
  })
}

for (const chemin of CONNECTEES) {
  test(chemin, async ({ page, context, porte, joueur }) => {
    await poseCookies(context, porte, await joueur(COMPTES[0]))
    await saine(page, () => openPage(page, chemin))
  })
}

const Ids = z.array(z.looseObject({ id: z.uuid(), status: z.string() }))
const enCours = (l: z.infer<typeof Ids>) => l.find((x) => x.status === 'active')?.id
// Pages d'un objet : le premier compte qui en a un, une bataille en cours de préférence (l'arène entière).
const OBJETS: Record<string, (appel: (cle: string) => Appel) => ((j: Joueur) => Promise<string | undefined>)[]> = {
  '/battle/[id]': (appel) => {
    const lit = async (j: Joueur) => (await appel('GET /api/battles')(j, 200, z.looseObject({ battles: Ids }))).battles
    return [async (j) => enCours(await lit(j)), async (j) => (await lit(j))[0]?.id]
  },
  '/trades/[id]': (appel) => [async (j) => (await appel('GET /api/trades')(j, 200, z.looseObject({ trades: Ids }))).trades[0]?.id],
  '/marketplace/[auctionId]': (appel) => [async (j) => enCours((await appel('GET /api/marketplace')(j, 200, z.looseObject({ auctions: Ids }))).auctions)],
  '/profile/[username]': () => [async (j) => COMPTES.find((nom) => nom !== j.nom)],
}

for (const [route, cherches] of Object.entries(OBJETS)) {
  test(route, async ({ page, context, porte, appel, premier }) => {
    let trouve: Awaited<ReturnType<typeof premier<string>>>
    for (const cherche of cherches(appel)) trouve ??= await premier(cherche)
    if (!trouve) throw new Error(`Aucun compte du jeu n'a de quoi ouvrir ${route} : attendre son prochain passage (wm_demo.runs).`)
    await poseCookies(context, porte, trouve[0])
    await saine(page, () => openPage(page, route.replace(/\[.*\]/, trouve[1]), route))
  })
}

test('/pull et /callback redirigent, la cloche et la boutique s\'ouvrent', async ({ page, context, porte, joueur }) => {
  await poseCookies(context, porte, await joueur(COMPTES[0]))
  await saine(page, async () => {
    await page.goto('/callback')
    await expect(page).toHaveURL('/login?error=invalid')
    await page.goto('/pull')
    await expect(page).toHaveURL('/pulls')
    await page.locator('button[title="Ouvrir la boutique"]').filter({ visible: true }).click()
    await expect(page.getByRole('dialog', { name: 'Boutique' })).toBeVisible()
    await page.keyboard.press('Escape')
    await page.locator('button[aria-label="Notifications"]').click()
    await expect(page.getByRole('dialog', { name: 'Notifications' })).toBeVisible()
  })
})

test('aucune page du site n\'est oubliée', () => {
  const pages = globSync('app/**/page.tsx').map((f) => `/${f.split('/').slice(1, -1).filter((s) => !s.startsWith('(')).join('/')}`)
  const attendues = pages.filter((p) => p !== '/gate' && p !== '/admin' && !p.startsWith('/admin/'))
  expect([...PUBLIC, ...CONNECTEES, ...Object.keys(OBJETS)].sort()).toEqual(attendues.sort())
})
