import { describe, expect, it } from 'vitest'
import type { EcartAdmis } from './allowed-diffs'
import { diffFormes, formes } from './har-shape-diff'

const ID = '0b7c1f0e-3f5a-4c1d-9b2e-5a6d7c8e9f00'
type Reponse = [method: string, chemin: string, status: number, corps?: unknown]
// HAR fabriqué : seuls les champs lus par formes() ; un corps texte est gardé tel quel, les autres en JSON.
const har = (...reponses: Reponse[]) => ({ log: { entries: reponses.map(([method, chemin, status, corps]) => ({
  request: { method, url: chemin.startsWith('http') ? chemin : `https://app.test${chemin}` },
  response: { status, content: { text: typeof corps === 'string' ? corps : JSON.stringify(corps) } },
})) } })
const compare = (a: Reponse[], b: Reponse[], admis: EcartAdmis[] = []) => diffFormes(formes(har(...a)), formes(har(...b)), admis)
const entree = (route: string, ecart: string): EcartAdmis => ({ id: 'X1', route, ecart, raison: 'r', source: 's' })
const RIEN = { ecarts: [], admis: [], nonObserve: [] }

const liste = (item: object = {}, reste: object = {}): Reponse =>
  ['GET', '/api/my-collection?page=0', 200, { collection: [{ id: ID, count: 2, starred: false, ...item }], total: 1, ...reste }]

describe('formes', () => {
  it('chemins et types seuls, sans aucune valeur ; uuid et pseudos ramenés à {} dans les chemins comme dans les clés', () => {
    const f = formes(har(
      ['GET', `/api/trades/${ID}?x=1`, 200, { trade: { note: 'secret', by: { [ID]: 3 } } }],
      ['GET', '/api/profile/Jean%20D/showcase', 200, []],
      ['GET', `https://base.test/rest/v1/cards?id=eq.${ID}`, 200, [{ q: null }, { q: 'secret' }]],
    ))
    expect(f).toEqual({
      'GET /api/trades/{}': { statuts: [200], erreurs: [], corps: ['$: object', '$.trade: object', '$.trade.by: object', '$.trade.by.{}: number', '$.trade.note: string'].sort() },
      'GET /api/profile/{}/showcase': { statuts: [200], erreurs: [], corps: ['$: array', '$[]: vide'] },
      'GET rest/v1/cards': { statuts: [200], erreurs: [], corps: ['$: array', '$[].q: null', '$[].q: string', '$[]: object'] },
    })
    expect(JSON.stringify(f)).not.toMatch(/secret|Jean|0b7c1f0e/)
  })

  it('réponse en erreur : son texte français et sa forme, sous son statut ; page HTML et corps vide dits ; requête coupée : route sans réponse', () => {
    expect(formes(har(
      ['POST', '/api/packs/open', 409, { error: 'Aucun paquet', message: 'Aucun paquet', code: 'no_packs' }],
      ['GET', '/api/cards', 502, '<html>'],
      ['GET', '/api/quests', 200, '<html>'],
      ['PATCH', '/api/notifications', 204, ''],
      ['GET', '/api/shop', -1],
    ))).toEqual({
      'POST /api/packs/open': { statuts: [409], corps: ['409$.code: string', '409$.error: string', '409$.message: string', '409$: object'], erreurs: ['Aucun paquet'] },
      'GET /api/cards': { statuts: [502], corps: ['502$: illisible'], erreurs: [] },
      'GET /api/quests': { statuts: [200], corps: ['$: illisible'], erreurs: [] },
      'PATCH /api/notifications': { statuts: [204], corps: ['$: vide'], erreurs: [] },
      'GET /api/shop': { statuts: [], corps: [], erreurs: [] },
    })
  })

  it('ni page, ni fichier, ni API de Wikipédia', () => {
    expect(formes(har(
      ['GET', '/collection', 200, '<html>'], ['GET', '/_next/static/api/a.js', 200, ''],
      ['GET', 'https://fr.wikipedia.org/api/rest_v1/page/summary/Paris', 200, { extract: 'x' }],
    ))).toEqual({})
  })
})

describe('diffFormes', () => {
  it('identiques, à d\'autres valeurs → rien', () => {
    expect(compare([liste()], [liste({ id: ID.replace('0', '1'), count: 9, starred: true })])).toEqual(RIEN)
  })

  it('clé retirée, clé en plus, type changé → un écart chacun, sans les clés qu\'il contient', () => {
    expect(compare([liste({ card: { id: ID, atk: 1 } })], [liste()]).ecarts).toEqual(['GET /api/my-collection $.collection[].card : absent de B'])
    expect(compare([liste()], [liste({ card: { id: ID, atk: 1 } })]).ecarts).toEqual(['GET /api/my-collection $.collection[].card : en plus dans B'])
    expect(compare([liste()], [liste({ count: '2' })])).toEqual({ ...RIEN, ecarts: ['GET /api/my-collection $.collection[].count : number dans A, string dans B'] })
    expect(compare([liste()], [liste({ count: { n: 1 } })])).toEqual({ ...RIEN, ecarts: ['GET /api/my-collection $.collection[].count : number dans A, object dans B'] })
  })

  it('statut changé, texte d\'erreur changé', () => {
    expect(compare([liste()], [liste(), ['GET', '/api/my-collection', 500, '']]).ecarts).toEqual(['GET /api/my-collection : statut 500 dans B seulement'])
    const refus = (error: string): Reponse => ['POST', '/api/packs/open', 409, { error }]
    expect(compare([refus('Aucun paquet')], [refus('Plus de paquet')]).ecarts).toEqual([
      'POST /api/packs/open : erreur « Aucun paquet » dans A seulement', 'POST /api/packs/open : erreur « Plus de paquet » dans B seulement',
    ])
  })

  it('réussite d\'un côté, refus de l\'autre → le statut et le texte ; le corps n\'est pas comparé', () => {
    expect(compare([liste()], [['GET', '/api/my-collection', 401, { error: 'Session expirée' }]])).toEqual({
      ecarts: ['GET /api/my-collection : statut 200 dans A seulement', 'GET /api/my-collection : statut 401 dans B seulement',
        'GET /api/my-collection : erreur « Session expirée » dans B seulement'],
      admis: [], nonObserve: ['GET /api/my-collection : aucune réponse réussie dans B'],
    })
  })

  it('forme d\'un refus, avec ou sans réussite sur la même route : clé retirée, type changé → un écart ; un autre statut n\'est pas comparé', () => {
    const refus = (corps: object, status = 403): Reponse => ['GET', '/api/my-collection', status, { error: 'Réservé', ...corps }]
    const a = refus({ code: 'pro_only', upgrade: true })
    expect(compare([liste(), a], [liste(), refus({ upgrade: 1 })])).toEqual({ ...RIEN, ecarts: [
      'GET /api/my-collection 403$.code : absent de B', 'GET /api/my-collection 403$.upgrade : boolean dans A, number dans B',
    ] })
    expect(compare([a], [refus({ upgrade: true })])).toEqual({
      ecarts: ['GET /api/my-collection 403$.code : absent de B'], admis: [], nonObserve: ['GET /api/my-collection : aucune réponse réussie dans A et B'],
    })
    expect(compare([liste(), a], [liste(), refus({}, 409)])).toEqual({ ...RIEN, ecarts: [
      'GET /api/my-collection : statut 403 dans A seulement', 'GET /api/my-collection : statut 409 dans B seulement',
    ] })
  })

  it('corps non JSON des deux côtés → non observé ; d\'un seul → un écart', () => {
    const [html, autre]: Reponse[] = [['GET', '/api/my-collection', 200, '<html>'], ['GET', '/api/my-collection', 200, 'texte']]
    expect(compare([html], [autre])).toEqual({ ...RIEN, nonObserve: ['GET /api/my-collection $ : illisible dans A et B'] })
    expect(compare([liste()], [html])).toEqual({ ...RIEN, ecarts: ['GET /api/my-collection $ : object dans A, illisible dans B'] })
  })

  it('tableau vide, objet vide, champ toujours nul, route vue d\'un seul côté, écriture coupée → non observé, jamais identique', () => {
    const vide: Reponse = ['GET', '/api/my-collection', 200, { collection: [], total: 0 }]
    for (const [a, b, cote] of [[liste(), vide, 'B'], [vide, liste(), 'A'], [vide, vide, 'A et B']] as const) {
      expect(compare([a], [b])).toEqual({ ...RIEN, nonObserve: [`GET /api/my-collection $.collection[] : jamais rempli dans ${cote}`] })
    }
    expect(compare([liste({ note: null })], [liste({ note: 'x' })])).toEqual({ ...RIEN, nonObserve: ['GET /api/my-collection $.collection[].note : jamais rempli dans A'] })
    expect(compare([liste({ note: null })], [liste({ note: null })])).toEqual({ ...RIEN, nonObserve: ['GET /api/my-collection $.collection[].note : jamais rempli dans A et B'] })
    expect(compare([liste({ note: 'x' })], [liste({ note: 'x' }), liste({ note: null })])).toEqual({ ...RIEN, nonObserve: ['GET /api/my-collection $.collection[].note : nul dans B seulement'] })
    expect(compare([liste({ vues: { [ID]: 1 } })], [liste({ vues: {} })])).toEqual({ ...RIEN, nonObserve: ['GET /api/my-collection $.collection[].vues.{} : jamais rempli dans B'] })
    expect(compare([liste()], [])).toEqual({ ...RIEN, nonObserve: ['GET /api/my-collection : jamais vu dans B'] })
    const coupee: Reponse = ['POST', '/api/my-collection/seen', -1]
    expect(compare([coupee], [coupee])).toEqual({ ...RIEN, nonObserve: ['POST /api/my-collection/seen : jamais vu dans A et B'] })
  })

  it('clé d\'un objet vide en face : la clé manque', () => {
    expect(compare([liste({ stats: { wins: 1 } })], [liste({ stats: {} })])).toEqual({ ...RIEN, ecarts: ['GET /api/my-collection $.collection[].stats.wins : absent de B'] })
  })

  it('clé en plus dans B, nommée par une entrée de la même route → admis', () => {
    const b = liste({ joueurs: { cartes: 3 } })
    expect(compare([liste({ joueurs: {} })], [b], [entree('GET /api/my-collection', 'Clé en plus `joueurs[].cartes`.')])).toEqual({
      ...RIEN, admis: ['GET /api/my-collection $.collection[].joueurs.cartes : en plus dans B (X1)'],
    })
  })

  it('entrée d\'une autre route, entrée « * », clé seulement contenue dans un nom → reste un écart', () => {
    for (const e of [entree('GET /api/cards', '`pending` en plus.'), entree('*', '`pending` en plus.'), entree('GET /api/my-collection', '`pendingTradeCardIds` en plus ; pending.')]) {
      expect(compare([liste()], [liste({}, { pending: 1 })], [e])).toEqual({ ...RIEN, ecarts: ['GET /api/my-collection $.pending : en plus dans B'] })
    }
  })

  it('clé retirée, type ou statut changé : jamais admis (D§8.4), l\'entrée qui nomme la clé est citée', () => {
    const e = [entree('GET /api/my-collection', '`total` et `200` et `500`.')]
    expect(compare([liste()], [['GET', '/api/my-collection', 200, { collection: [{ id: ID, count: 2, starred: false }] }]], e))
      .toEqual({ ...RIEN, ecarts: ['GET /api/my-collection $.total : absent de B (à relire : X1)'] })
    expect(compare([liste()], [liste({}, { total: 'x' })], e)).toEqual({ ...RIEN, ecarts: ['GET /api/my-collection $.total : number dans A, string dans B (à relire : X1)'] })
    expect(compare([liste()], [['GET', '/api/my-collection', 500, '']], e).admis).toEqual([])
  })
})
