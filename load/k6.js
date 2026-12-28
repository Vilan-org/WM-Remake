// Ce que fait un joueur pendant un tir de charge. Débits, durées et seuils viennent de load/run.ts (--config) ; ici, une fonction par action.
import { check } from 'k6'
import { SharedArray } from 'k6/data'
import exec from 'k6/execution'
import http from 'k6/http'

const lire = (nom) => new SharedArray(nom, () => JSON.parse(open(`${__ENV.DONNEES}/${nom}.json`)))
const cookies = lire('cookies'), encheres = lire('encheres'), defausses = lire('defausses'), ventes = lire('ventes')
const echanges = lire('echanges'), amis = lire('amis'), batailles = lire('batailles')
const SERVEURS = __ENV.SERVEURS.split(','), MEMBRES = Number(__ENV.MEMBRES), PAGES = Number(__ENV.PAGES)

// Tout autre statut compte dans http_req_failed : 0 (aucune réponse), 403 (accès refusé), 429 inattendu, 5xx.
http.setResponseCallback(http.expectedStatuses(200, 201))
const MISE = http.expectedStatuses(200, 409), ROBOT = http.expectedStatuses(200, 429)

// DEPART : les cibles que la chauffe de S6 a déjà prises (load/run.ts).
const tour = () => Number(__ENV.DEPART ?? 0) + exec.scenario.iterationInTest
const joueur = (i) => 1 + (i % cookies.length)
let envoi = 0

function appel(n, methode, chemin, { corps, nom = chemin, attendus } = {}) {
  const genre = methode === 'GET' ? 'lecture' : 'ecriture'
  const headers = { cookie: cookies[n - 1] }
  if (methode !== 'GET') {
    headers['content-type'] = 'application/json'
    // Clé neuve à chaque envoi : une clé resservie rendrait la réponse gardée sans rien écrire.
    headers['idempotency-key'] = `${__ENV.TIR}-${exec.vu.idInTest}-${envoi++}`
  }
  const params = { headers, tags: { name: `${methode} ${nom}`, genre } }
  if (attendus) params.responseCallback = attendus
  return http.request(methode, SERVEURS[tour() % SERVEURS.length] + chemin, corps === undefined ? null : JSON.stringify(corps), params)
}
// Un succès métier, compté par action : run.ts le compare à ce que la base a écrit.
const succes = (action, ok) => check(null, { [action]: () => ok }, { action })
// Une lecture n'est bonne que si sa page porte ce qu'elle devait montrer (« preuve », un morceau du corps).
const lit = (action, n, chemin, preuve, options) => {
  const r = appel(n, 'GET', chemin, options)
  succes(action, r.status === 200 && r.body.includes(preuve))
  return r
}
const enchere = (action, n, id, options) => lit(action, n, `/api/marketplace/${id}`, '"end_at"', { nom: '/api/marketplace/[id]', ...options })

// S1 : joueurs à tour de rôle.
export function ouvrir() {
  const r = appel(joueur(tour()), 'POST', '/api/packs/open', { corps: {} })
  succes('ouvertures', r.status === 200 && r.body.includes('"cards"'))
}

// S2 : les mêmes cinq clés (deux pages de la liste, trois enchères) pour 1 000 joueurs.
export function marche() {
  const i = tour(), n = 1 + (i % 1000), cle = Math.floor(i / SERVEURS.length) % 5
  if (cle < 2) lit('lectures', n, `/api/marketplace?page=${cle + 1}`, '"card_id"', { nom: '/api/marketplace' })
  else enchere('lectures', n, encheres[cle + 5][0])
}

// S3 : une mise rend si elle est acceptée et, refusée par un 409, le minimum du moment.
function mise([id], n, amount) {
  const r = appel(n, 'POST', `/api/marketplace/${id}/bid`, { corps: { amount }, nom: '/api/marketplace/[id]/bid', attendus: MISE })
  return { ok: r.status === 200, min: r.status === 409 ? r.json('min') : undefined }
}
// Un miseur qui n'est ni le vendeur ni déjà en tête.
function miseur([, vendeur, tete], i) {
  let n = joueur(i)
  while (n === vendeur || n === tete) n = joueur(n)
  return n
}
// Boucle fermée : chaque VU remise sans attendre sur l'une des cinq enchères qui finissent, au-dessus du dernier prix qu'il connaît.
let prix = 0
export function guerre() {
  const vu = exec.vu.idInTest, e = encheres[1 + (vu % 5)], amount = Math.max(prix, e[3]) + Math.floor(Math.random() * 20)
  const { ok, min } = mise(e, miseur(e, vu * 11), amount)
  prix = ok ? amount + 1 : (min ?? prix)
  if (ok) succes('mises', true)
}
function miser(e, n, amount) {
  let r = { min: amount }
  for (let essai = 0; essai < 10 && !r.ok && r.min; essai++) r = mise(e, n, r.min)
  succes('mises', r.ok)
}
// Une seule enchère : chacun mise 5 WB de plus que l'arrivée précédente ; deux mises croisées laissent de quoi remiser entre elles.
export const miserChaude = () => miser(encheres[0], miseur(encheres[0], tour()), encheres[0][3] + 5 * tour())
export function miserFroide() {
  const e = encheres[10 + tour()]
  miser(e, miseur(e, tour() * 31), e[3])
}

// S4 : les dix baleines, page au hasard.
export function collection() {
  const page = Math.floor(Math.random() * PAGES)
  lit('lectures', 1 + (tour() % 10), `/api/my-collection?page=${page}&sort=rarity`, '"snapshot_rarity"', { nom: '/api/my-collection' })
}

// S6 : le reste du mélange. Lectures : parts sur 100, à l'appréciation du plan (D §9.1 ne les donne pas).
const LECTURES = [
  [30, (i, n) => lit('lectures', n, `/api/marketplace?page=${1 + (i % 5)}`, '"card_id"', { nom: '/api/marketplace' })],
  [12, (_, n) => enchere('lectures', n, encheres[0][0])],
  [10, (i, n) => enchere('lectures', n, encheres[10 + (i % 500)][0])],
  [14, (_, n) => lit('lectures', n, '/api/my-collection?page=0&sort=rarity', '"total"', { nom: '/api/my-collection' })],
  [5, (_, n) => lit('lectures', n, '/api/trades', '"trades"')],
  [4, (_, n) => lit('lectures', n, '/api/battles', '"battles"')],
  [4, (_, n) => lit('lectures', n, '/api/notifications', '"notifications"')],
  [3, (_, n) => lit('lectures', n, '/api/wikibidous', '"')],
  [3, (_, n) => lit('lectures', n, '/api/friends', '"friendships"')],
  [3, (_, n) => lit('lectures', n, '/api/chat', '"conversations"')],
  [2, (i) => ami(i, ([n, uid]) => lit('lectures', n, `/api/chat/${uid}`, '"messages"', { nom: '/api/chat/[id]' }))],
  [2, (i) => ami(i, ([n, , pseudo]) => lit('lectures', n, `/api/profile/${pseudo}`, pseudo, { nom: '/api/profile/[pseudo]' }))],
  [2, (i) => lit('lectures', membre(i), '/api/guilds/home', '"wishlists"')],
  [2, (i) => lit('lectures', membre(i), '/api/guilds/chat', '"messages"')],
  [1, (_, n) => lit('lectures', n, '/api/guilds/leaderboard', '"')],
  [2, (i, n) => lit('lectures', n, `/api/leaderboard?board=${['battles', 'collection', 'legendary'][i % 3]}&period=${i % 2 ? 'week' : 'all'}`, '"entries"', { nom: '/api/leaderboard' })],
  [1, (i, n) => lit('lectures', n, `/api/cards?q=${['mar', 'saint', 'paris', 'jean'][i % 4]}`, '"cards"', { nom: '/api/cards' })],
].flatMap(([part, f]) => Array.from({ length: part }, () => f))
const ami = (i, f) => f(amis[i % amis.length])
const membre = (i) => 1 + (i % MEMBRES)
// 37 est premier avec 100 : chaque centaine d'itérations joue exactement les parts, sans rafale d'une même route.
export function lecture() {
  const i = tour()
  LECTURES[(i * 37) % 100](Math.floor(i / 100), joueur(i))
}
export function defausser() {
  const [n, id] = defausses[tour()]
  succes('défausses', appel(n, 'POST', `/api/user-cards/${id}/discard`, { nom: '/api/user-cards/[id]/discard' }).status === 200)
}
export function vendre() {
  const [n, card_id] = ventes[tour()]
  succes('ventes', appel(n, 'POST', '/api/marketplace', { corps: { card_id, base_amount: 10, duration_minutes: 10 } }).status === 201)
}
export function echanger() {
  const [n, id] = echanges[tour()]
  succes('échanges', appel(n, 'PATCH', `/api/trades/${id}`, { corps: { action: 'accept' }, nom: '/api/trades/[id]' }).status === 200)
}
export function ecrire() {
  const i = tour(), corps = { content: `Bonsoir, message ${i}` }
  const r = i % 2 ? appel(membre(i), 'POST', '/api/guilds/chat', { corps })
    : ami(i, ([n, uid]) => appel(n, 'POST', `/api/chat/${uid}`, { corps, nom: '/api/chat/[id]' }))
  succes('messages', r.status === 201)
}
// Une bataille entière : défi, acceptation, deux decks, puis jusqu'à six tours ; après chaque coup, l'adversaire relit la partie. Un coup refusé ne
// rend pas de partie : la bataille s'arrête là, et compte comme un échec.
export function batailler() {
  const [a, uidA, cartesA, b, uidB, cartesB] = batailles[tour()]
  const defi = appel(a, 'POST', '/api/battles', { corps: { opponent_id: uidB } })
  if (defi.status !== 201) return void succes('batailles', false)
  const chemin = `/api/battles/${defi.json('battle.id')}`, options = { nom: '/api/battles/[id]' }
  const agir = (n, corps) => {
    const r = appel(n, 'PATCH', chemin, { ...options, corps })
    lit('lectures', n === a ? b : a, chemin, '"battle"', options)
    return r.status === 200 ? r.json('battle') : undefined
  }
  agir(b, { action: 'accept' })
  agir(a, { action: 'submit_deck', card_ids: cartesA })
  let partie = agir(b, { action: 'submit_deck', card_ids: cartesB })
  for (let i = 0; i < 6 && partie?.status === 'active'; i++) {
    const deA = partie.game_state.currentTurnUserId === uidA, cartes = deA ? cartesA : cartesB
    partie = agir(deA ? a : b, { action: 'submit_attack', attack_card_id: cartes[Math.floor(i / 2)] })
    for (const q of partie?.game_state.pendingAttack.questions ?? []) {
      partie = agir(deA ? b : a, { action: 'submit_single_answer', questionId: q.id, answerId: q.options[0].id })
    }
  }
  succes('batailles', partie?.status === 'completed')
}

// S7 : témoins sur la liste du marché ; 40 robots, les derniers joueurs, sur une seule enchère.
export const temoin = () => lit('témoins', 1 + (tour() % 1000), '/api/marketplace?page=1', '"card_id"', { nom: '/api/marketplace' })
export const robot = () => enchere('robots', cookies.length - (tour() % 40), encheres[6][0], { attendus: ROBOT })

export const handleSummary = (data) => ({ [__ENV.RESUME]: JSON.stringify(data.metrics) })
