// `npm run parity -- <base A> <base B> [--connecte --session-a f --session-b f] [--accord]` : compare la forme de deux sites (D§11.7),
// A = l'original, B = notre app. Une visite par page, aucun clic ; n'imprime que des formes, et le HAR est effacé. Session : un fichier
// `storageState` de Playwright.
import { readFileSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { type Browser, type BrowserContext, chromium } from '@playwright/test'
import { ORIGINAL, normalizeBrand } from '../lib/brand.ts'
import { routeKey } from '../lib/contract.ts'
import { allowedDiffs } from './allowed-diffs.ts'
import { type Forme, ROUTES, anonyme, diffFormes, formes } from './har-shape-diff.ts'
import { recapRows } from './matrix.ts'

// Les seules pages de l'original permises sans l'accord de l'exploitant (C34, D§11.7).
export const PUBLIQUES = ['/', '/login', '/signup', '/rules', '/terms', '/privacy']
// Pages de R§2.2, hors des écrans propres à une extension tierce.
export const CONNECTEES = recapRows(readFileSync(new URL('../docs/rea-recap.md', import.meta.url), 'utf8'))
  .filter((cle) => cle.startsWith('§2.2 ') && !cle.endsWith(' d\'E')).flatMap((cle) => [...cle.matchAll(/`(\/[^`]*)`/g)].map(([, page]) => page))
// Sélecteurs de R§6.8 qu'une page publique porte sans rien saisir.
const SELECTEURS = ['.wm-belt-card', '#signup-form', '#username', '#email', '#password']
// Page à paramètre : tirée de la première ligne lue dans les listes du joueur (R§3.5 à §3.9).
const FICHES: Record<string, [liste: string, segment: (ligne: { id: string; peer_username: string }) => string]> = {
  '/trades/{id}': ['/api/trades', (t) => t.id],
  '/marketplace/{auctionId}': ['/api/marketplace?mine=1', (a) => a.id], // les siennes : la liste publique change à chaque instant
  '/battle/{uuid}': ['/api/battles', (b) => b.id],
  '/profile/{username}': ['/api/chat', (c) => c.peer_username], // toujours l'autre joueur ; une amitié ne dit pas lequel des deux est soi
}
// Lecture seule : tout ce qu'une page connectée écrirait d'elle-même (succès, cartes vues, fil lu) est coupé, sauf le renouvellement de la
// session, les deux rpc par lesquels le navigateur lit son profil et ses paquets (R§3.1) et les contrôles de Cloudflare.
// shortcut: les requêtes d'un SharedWorker, et une écriture lancée à l'instant où la page est quittée, échappent à Playwright 1.64.1 ; le recap
// n'en relève aucune. À couper autrement si l'original en montre.
const COUPEES = /^https?:\/\/(?![^/]*\bcloudflare\.com\/)[^/]+\/(?!cdn-cgi\/|auth\/v1\/token\b|rest\/v1\/rpc\/(?:sync_profile_packs|get_my_profile)\b)/

type Cote = { base: string; chemins: string[]; session?: string; accord: boolean }

export function permis(base: string, chemin: string, accord: boolean): boolean {
  return accord || !normalizeBrand(new URL(base).hostname).includes(ORIGINAL) || PUBLIQUES.includes(chemin)
}

// Une session compte comme une page qui n'est pas publique.
function garde({ base, chemins, session, accord }: Cote): void {
  const refus = [...chemins, ...(session ? ['session'] : [])].filter((chemin) => !permis(base, chemin, accord))
  if (refus.length) throw new Error(`Site d'origine : ${refus.join(', ')} refusé sans --accord (C34)`)
}

// Adresse d'une page ; rien si le joueur n'a aucune ligne.
async function adresse(context: BrowserContext, base: string, chemin: string): Promise<string | undefined> {
  if (!FICHES[chemin]) return new URL(chemin, base).href
  const [liste, segment] = FICHES[chemin]
  const corps: object = await (await context.request.get(new URL(liste, base).href)).json()
  const [ligne] = Object.values(corps).filter(Array.isArray).flat()
  return ligne && new URL(chemin.replace(/\{.*\}/, encodeURIComponent(segment(ligne))), base).href
}

export async function capture({ browser, ...cote }: Cote & { browser: Browser }): Promise<Forme> {
  garde(cote)
  const { base, chemins, session } = cote
  const dossier = await mkdtemp(join(tmpdir(), 'parite-'))
  try {
    const har = join(dossier, 'reseau.har')
    const context = await browser.newContext({ storageState: session, recordHar: { path: har, content: 'embed', urlFilter: ROUTES } })
    const pages: Forme = {}
    if (session) {
      await context.route(COUPEES, (r) => (['GET', 'HEAD'].includes(r.request().method()) ? r.fallback() : r.abort()))
      // `route` ne voit pas ce qu'une page envoie en partant : elle n'apprend pas son départ.
      await context.addInitScript(() => {
        for (const depart of ['beforeunload', 'pagehide', 'visibilitychange', 'unload']) addEventListener(depart, (e) => e.stopImmediatePropagation(), true)
      })
    }
    try {
      const page = await context.newPage()
      for (const chemin of chemins) {
        const vue = (pages[routeKey('GET', chemin)] = { statuts: [] as number[], corps: [] as string[], erreurs: [] })
        const url = await adresse(context, base, chemin)
        if (!url) continue
        const reponse = await page.goto(url)
        // Le DOM de l'original n'est pas connu : seul le réseau dit que la page est lue. Une page qui sonde sans arrêt est prise telle quelle.
        await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => console.warn(`${chemin} : réseau encore actif après 15 s, page prise telle quelle`))
        const arrivee = anonyme(page.url())
        if (session && arrivee === '/login' && chemin !== '/login') throw new Error(`${chemin} renvoie à /login : session expirée`)
        vue.statuts.push(reponse!.status())
        vue.corps.push(`adresse: ${arrivee}`)
        if (!PUBLIQUES.includes(chemin)) continue // le titre d'une page connectée peut porter un pseudo
        vue.corps.push(`titre: ${(await page.title()).replace(/ — [^—]*$/, '')}`) // sans la marque
        for (const s of SELECTEURS) if (await page.locator(s).count()) vue.corps.push(`${s}: présent`)
      }
    } finally {
      await context.close() // écrit le HAR
    }
    return { ...pages, ...formes(JSON.parse(await readFile(har, 'utf8'))) }
  } finally {
    await rm(dossier, { recursive: true, force: true })
  }
}

if (import.meta.main) {
  const { positionals: [a, b], values } = parseArgs({
    allowPositionals: true,
    options: { connecte: { type: 'boolean' }, 'session-a': { type: 'string' }, 'session-b': { type: 'string' }, accord: { type: 'boolean', default: false } },
  })
  if (!a || !b || (values.connecte && !(values['session-a'] && values['session-b']))) {
    throw new Error('Usage : npm run parity -- <base A> <base B> [--connecte --session-a f --session-b f] [--accord]')
  }
  const chemins = values.connecte ? CONNECTEES : PUBLIQUES
  const cotes: Cote[] = [{ base: a, session: values['session-a'] }, { base: b, session: values['session-b'] }].map((c) => ({ ...c, chemins, accord: values.accord }))
  cotes.forEach(garde) // les deux, avant d'ouvrir le navigateur
  const browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM_PATH })
  try {
    const formeA = await capture({ browser, ...cotes[0] })
    const { ecarts, admis, nonObserve } = diffFormes(formeA, await capture({ browser, ...cotes[1] }), allowedDiffs)
    for (const [titre, lignes] of [['Écarts', ecarts], ['Admis (parity/allowed-diffs.ts)', admis], ['Non observés, écritures coupées comprises : rien n\'y est prouvé', nonObserve]] as const) {
      console.log([`${titre} : ${lignes.length}`, ...lignes].join('\n  '))
    }
    process.exitCode = ecarts.length ? 1 : 0
  } finally {
    await browser.close()
  }
}
