// Forme des réponses JSON d'un HAR, sans aucune valeur, et comparaison de deux formes (D§11.7). A = la référence, B = notre app.
// Limites : une clé facultative ne se distingue pas d'une clé absente (comparer deux comptes au contenu semblable), et les colonnes
// d'une lecture rest/v1 sont celles que la page demande (`select`).
import { routeKey } from '../lib/contract.ts'
import type { EcartAdmis } from './allowed-diffs.ts'

// Champs lus d'un HAR 1.2, le format de `recordHar`.
export type Har = { log: { entries: Array<{ request: { method: string; url: string }; response: { status: number; content: { text?: string } } }> } }
// Par clé de routeKey : statuts vus, « chemin: type » (racine `$` pour une réussite, `403$` pour un refus 403), texte français des refus.
export type Forme = Record<string, { statuts: number[]; corps: string[]; erreurs: string[] }>

// Réponses gardées ; /api/rest_v1/ est l'API de Wikipédia.
export const ROUTES = /^https?:\/\/[^/]+\/(?:api\/(?!rest_v1\/)|(?:rest|auth)\/v1\/)/
const ID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi

// Chemin d'une adresse, sans uuid ni pseudo ; rest/v1 sans barre de tête, comme au recap.
export const anonyme = (url: string): string =>
  new URL(url).pathname.replace(ID, '{}').replace(/(\/profile\/)[^/]+/, '$1{}').replace(/^\/(?=rest\/)/, '')

function decrire(v: unknown, chemin: string, corps: Set<string>): void {
  if (Array.isArray(v)) {
    corps.add(`${chemin}: array`)
    if (!v.length) corps.add(`${chemin}[]: vide`)
    for (const e of v) decrire(e, `${chemin}[]`, corps)
  } else if (v && typeof v === 'object') {
    corps.add(`${chemin}: object`)
    if (!Object.keys(v).length) corps.add(`${chemin}.{}: vide`)
    for (const [cle, e] of Object.entries(v)) decrire(e, `${chemin}.${cle.replace(ID, '{}')}`, corps)
  } else corps.add(`${chemin}: ${v === null ? 'null' : typeof v}`)
}

export function formes(har: Har): Forme {
  const vues = new Map<string, { statuts: Set<number>; corps: Set<string>; erreurs: Set<string> }>()
  for (const { request, response: { status, content } } of har.log.entries) {
    if (!ROUTES.test(request.url)) continue
    const route = routeKey(request.method, anonyme(request.url))
    const vue = vues.get(route) ?? { statuts: new Set(), corps: new Set(), erreurs: new Set() }
    vues.set(route, vue)
    if (status < 1) continue // -1 : requête coupée ; la route reste, sans réponse
    vue.statuts.add(status)
    const racine = status < 400 ? '$' : `${status}$`
    let corps: unknown
    try {
      corps = JSON.parse(content.text || 'null')
    } catch {
      vue.corps.add(`${racine}: illisible`)
      continue
    }
    if (content.text) decrire(corps, racine, vue.corps)
    else vue.corps.add(`${racine}: vide`)
    const { error, message } = (corps ?? {}) as { error?: unknown; message?: unknown }
    const texte = error ?? message
    if (status >= 400 && typeof texte === 'string') vue.erreurs.add(texte)
  }
  return Object.fromEntries([...vues].map(([route, v]) => [route, { statuts: [...v.statuts].sort(), corps: [...v.corps].sort(), erreurs: [...v.erreurs].sort() }]))
}

function types(corps: string[]): Map<string, string[]> {
  const parChemin = new Map<string, string[]>()
  for (const ligne of corps) {
    const i = ligne.indexOf(': ')
    parChemin.set(ligne.slice(0, i), [...(parChemin.get(ligne.slice(0, i)) ?? []), ligne.slice(i + 2)])
  }
  return parChemin
}

const union = (a: Iterable<string>, b: Iterable<string>): string[] => [...new Set([...a, ...b])].sort()
const cotes = (dansA: boolean, dansB: boolean): string => [dansA && 'A', dansB && 'B'].filter(Boolean).join(' et ')
const sansReussite = (t: Map<string, string[]>): boolean => [...t.keys()].every((chemin) => /^\d/.test(chemin))
const rempli = (t: string[]): string[] => t.filter((x) => x !== 'null' && x !== 'vide')

// Admis : une clé en plus dans B, nommée entre accents graves par une entrée de la même route (jamais « * »). Une clé retirée ou d'un autre
// type est interdite (D§8.4) : elle reste un écart, avec l'entrée à relire s'il y en a une.
export function diffFormes(a: Forme, b: Forme, admis: readonly EcartAdmis[]): { ecarts: string[]; admis: string[]; nonObserve: string[] } {
  const r = { ecarts: [] as string[], admis: [] as string[], nonObserve: [] as string[] }
  for (const route of union(Object.keys(a), Object.keys(b))) {
    const [x, y] = [a[route], b[route]]
    if (!x?.statuts.length || !y?.statuts.length) {
      r.nonObserve.push(`${route} : jamais vu dans ${cotes(!x?.statuts.length, !y?.statuts.length)}`)
      continue
    }
    for (const [nom, u, v] of [['statut', x.statuts.map(String), y.statuts.map(String)], ['erreur', x.erreurs.map((e) => `« ${e} »`), y.erreurs.map((e) => `« ${e} »`)]] as const)
      for (const e of union(u, v)) if (!u.includes(e) || !v.includes(e)) r.ecarts.push(`${route} : ${nom} ${e} dans ${cotes(u.includes(e), v.includes(e))} seulement`)
    const [tx, ty] = [types(x.corps), types(y.corps)]
    if (sansReussite(tx) || sansReussite(ty)) r.nonObserve.push(`${route} : aucune réponse réussie dans ${cotes(sansReussite(tx), sansReussite(ty))}`)
    const coupes: string[] = [] // ce qu'ils contiennent n'est plus comparable
    for (const chemin of union(tx.keys(), ty.keys())) {
      if (coupes.some((c) => chemin.startsWith(`${c}.`) || chemin.startsWith(`${c}[`))) continue
      const racine = /^\d*\$/.exec(chemin)?.[0]
      if (racine && !(tx.has(racine) && ty.has(racine))) continue // réussite ou statut d'un seul côté : déjà dit
      const [u, v] = [tx.get(chemin), ty.get(chemin)]
      if ((u ?? v)!.join() === 'vide' && !(u && v)) continue // `{}` en face d'un objet à clés, relevées une à une
      const [ru, rv] = [rempli(u ?? []), rempli(v ?? [])]
      const ligne = `${route} ${chemin}`
      if (u && v && ru.length && rv.length && ru.join() === rv.join()) {
        if (ru.includes('illisible')) r.nonObserve.push(`${ligne} : illisible dans A et B`)
        if (u.includes('null') !== v.includes('null')) r.nonObserve.push(`${ligne} : nul dans ${cotes(u.includes('null'), v.includes('null'))} seulement`)
        continue
      }
      coupes.push(chemin)
      if (u && v && !(ru.length && rv.length)) {
        r.nonObserve.push(`${ligne} : jamais rempli dans ${cotes(!ru.length, !rv.length)}`)
        continue
      }
      const cle = chemin.split('.').pop()!.replaceAll('[]', '')
      const ids = admis.filter((e) => e.route === route && [...e.ecart.matchAll(/`([^`]+)`/g)].some(([, nom]) => nom.split('.').pop() === cle)).map((e) => e.id).join(', ')
      if (!u && ids) r.admis.push(`${ligne} : en plus dans B (${ids})`)
      else r.ecarts.push(`${ligne} : ${!v ? 'absent de B' : !u ? 'en plus dans B' : `${ru.join('|')} dans A, ${rv.join('|')} dans B`}${ids && ` (à relire : ${ids})`}`)
    }
  }
  return r
}
