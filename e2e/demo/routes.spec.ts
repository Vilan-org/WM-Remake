// Les 90 routes de R§3 sur le site en ligne, une par une, avec leur statut attendu, refus documentés compris. Rien n'est écrit que par des
// comptes du jeu de démo et entre eux, et presque tout se défait : une étiquette, un souhait, une guilde de passage sont retirés, l'amitié et les
// deux guildes du jeu remises. Restent un paquet ouvert et défaussé (et celui des objectifs du jour, gardé, s'il attendait), une vente de dix
// minutes entre eux, un message, un défi retiré et un signalement (un seul par couple). R§3 ne compte aucune route de paiement : rien n'appelle Stripe.
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect } from '@playwright/test'
import { z } from 'zod'
import { Bid, Created } from '../../contract/spec/market.ts'
import { Cards } from '../../contract/spec/packs.ts'
import { Acted, Trade } from '../../contract/spec/trades.ts'
import { parseRecapRoutes, type RouteSpec, uncovered } from '../../lib/contract.ts'
import { type Appel, Defi, type Entree, type Joueur, test, wm } from './entree'

const ETIQUETTE = 'Parcours de contrôle'
const GUILDE = 'Guilde de passage'

const Ligne = z.looseObject({ id: z.guid() })
const liste = <K extends string>(cle: K) => z.object({ [cle]: z.array(z.looseObject({})) } as Record<K, z.ZodArray<z.ZodObject>>)
const Fait = z.looseObject({ ok: z.literal(true) })
const refus = (error: string) => z.looseObject({ error: z.literal(error) })
// Fait, ou refusé parce que le jeu l'a déjà fait.
const faitOu = (deja: boolean, error: string): [number, z.ZodType] => (deja ? [409, refus(error)] : [200, Fait])
const Interdit = z.looseObject({ code: z.literal('42501') })
const Rien = z.null()
const Amities = z.object({ friendships: z.array(z.object({
  id: z.uuid(), status: z.string(), requester_id: z.uuid(), addressee_id: z.uuid(), requester: z.object({ username: z.string() }),
})) })
const Etat = z.object({ guild: z.object({ id: z.uuid(), name: z.string() }).nullable() })
const Batailles = z.object({
  battles: z.array(z.object({ id: z.uuid(), status: z.string(), challenger_id: z.uuid(), opponent_id: z.uuid() })),
  challenge_quota: z.object({ used: z.int(), limit: z.int() }),
})
const Vitrine = z.object({ showcase: z.array(z.object({ position: z.int(), user_card_id: z.uuid() })) })
const Accueil = z.object({
  received_donation_today: z.boolean(),
  wishlists: z.array(z.object({ id: z.uuid(), user_id: z.uuid(), my_copies: z.array(z.object({ id: z.uuid() })) })),
})

// a joue, b lui répond ; c, de leur guilde du jeu, les y rappelle à la fin.
let a: Joueur, b: Joueur, c: Joueur
let appel: Entree['appel'], premier: Entree['premier']
let paquet: z.infer<typeof Cards>['cards'], souhait: string, etiquette: string, vente: string, echange: string, amitie: string, bio: string | null
let place: z.infer<typeof Vitrine>['showcase'][number], avis: string, bataille: string, defieur: Joueur, passage: string, recu: boolean, copie: string

const vend = async (corps = { card_id: paquet[0].user_card_id, base_amount: 1, duration_minutes: 10 }) =>
  (await appel('POST /api/marketplace')(a, 201, Created, { corps })).id
const amis = async (j: Joueur) => (await appel('GET /api/friends')(j, 200, Amities)).friendships
const avec = async (j: Joueur, autre: Joueur) => (await amis(j)).find((f) => [f.requester_id, f.addressee_id].includes(autre.uid))?.id ?? ''
const rompt = async (j: Joueur, autre: Joueur) => appel('DELETE /api/friends/{friendshipId}')(j, 200, Fait, { id: await avec(j, autre) })
const demande = async (j: Joueur, autre: Joueur) =>
  (await appel('POST /api/friends')(j, 200, z.object({ friendship: Ligne }), { corps: { addressee_id: autre.uid } })).friendship.id
const etat = async (j: Joueur) => (await appel('GET /api/guilds')(j, 200, Etat)).guild
const quitte = (j: Joueur) => appel('POST /api/guilds/leave')(j, 200, Fait)
const invite = (j: Joueur, autre: Joueur) => appel('POST /api/guilds/invite')(j, 200, Fait, { corps: { user_id: autre.uid } })
const rejoint = (j: Joueur, guild_id: string) => appel('POST /api/guilds/join')(j, 200, Etat, { corps: { guild_id } })
const souhaite = () => appel('PUT /api/guilds/wishlist')(a, 200, z.object({ wishlist: Ligne }), { corps: { card_id: paquet[1].card_id } })
const mien = (j: Joueur) => `user_id=eq.${j.uid}`

// Dans l'ordre du parcours : chaque clé peut se servir de ce que les précédentes ont créé.
const ROUTES: Record<string, (va: Appel) => Promise<unknown>> = {
  // Paquets
  'POST /api/human-check': (va) => va(a, 400, z.object({ ok: z.literal(false), code: z.literal('human_check_failed') }), { corps: { token: 'x' } }),
  'GET /api/packs/pro-daily': (va) => va(a, 200, z.object({ eligible: z.literal(false), size: z.int() })),
  'POST /api/packs/pro-daily': (va) => va(a, 403, refus('Fonction réservée aux membres Pro')),
  'GET /api/packs/special': (va) => va(a, 200, z.object({ packs: z.array(Ligne), available: z.boolean() })),
  'POST /api/packs/special': (va) => va(a, 404, refus('Paquet introuvable'), { corps: { packId: randomUUID() } }),
  // Les trois objectifs du jour atteints offrent un paquet (wm.quest_bump) : le jeu y mène parfois le compte, et personne ne l'ouvre pour lui.
  'POST /api/packs/grace': async (va) => {
    const { available } = await appel('GET /api/packs/grace')(a, 200, z.object({ available: z.int() }))
    if (available) await va(a, 200, Cards)
    else await va(a, 404, z.object({ code: z.literal('no_grace') }))
  },
  'POST rest/v1/rpc/get_my_profile': (va) => va(a, 200, z.tuple([z.looseObject({ id: z.literal(a.uid) })]), { corps: {} }),
  'POST rest/v1/rpc/sync_profile_packs': (va) =>
    va(a, 200, z.tuple([z.looseObject({ username: z.literal(a.nom), packs_remaining: z.int() })]), { corps: { user_id: a.uid } }),
  'POST /api/packs/open': async (va) => {
    const { cards } = await va(a, 200, Cards)
    // paquet[0] part en vente : une carte que personne ne souhaite, dont l'annonce n'avertit donc aucun vrai joueur.
    const { data } = await wm().from('wishlist_items').select('card_id').in('card_id', cards.map((k) => k.card_id)).throwOnError()
    const souhaitee = (k: (typeof cards)[number]) => data!.some((w) => w.card_id === k.card_id)
    paquet = [...cards.filter((k) => !souhaitee(k)), ...cards.filter(souhaitee)]
    expect(souhaitee(paquet[0]), 'une carte du paquet que personne ne souhaite').toBe(false)
  },

  // Collection
  'GET /api/wikibidous': (va) => va(a, 200, z.object({ balance: z.int() })),
  'GET /api/my-collection': (va) => va(a, 200, liste('collection').extend({ total: z.int().min(5) })),
  'GET /api/my-collection/stats': (va) => va(a, 200, z.object({ total: z.int().min(5) })),
  'GET /api/profile/{username}/collection': (va) => va(b, 200, liste('collection'), { id: a.nom }),
  'GET rest/v1/user_cards': (va) => va(a, 200, z.array(Ligne).min(1), { q: `select=id,card_id,starred&${mien(a)}&order=obtained_at.desc&limit=5` }),
  'PATCH rest/v1/user_cards': async (va) => {
    for (const starred of [true, false]) await va(a, 204, Rien, { q: `id=in.(${paquet[2].user_card_id})`, corps: { starred }, prefer: 'return=minimal' })
  },
  'POST rest/v1/tags': async (va) => {
    const corps = { user_id: a.uid, name: ETIQUETTE, color: null }
    etiquette = (await va(a, 201, z.tuple([Ligne]), { corps, prefer: 'return=representation' }))[0].id
  },
  'GET rest/v1/tags': (va) => va(a, 200, z.tuple([Ligne]), { q: `select=id,name,color&${mien(a)}&name=eq.${encodeURIComponent(ETIQUETTE)}` }),
  'PATCH rest/v1/tags': (va) => va(a, 204, Rien, { q: `id=eq.${etiquette}`, corps: { color: '#22c55e' }, prefer: 'return=minimal' }),
  'POST rest/v1/user_card_tags': (va) => va(a, 201, Rien, { q: 'on_conflict=user_card_id,tag_id',
    corps: [{ user_card_id: paquet[2].user_card_id, tag_id: etiquette }], prefer: 'resolution=ignore-duplicates,return=minimal' }),
  'DELETE rest/v1/user_card_tags': (va) => va(a, 204, Rien, { q: `tag_id=eq.${etiquette}&user_card_id=in.(${paquet[2].user_card_id})` }),
  'DELETE rest/v1/tags': (va) => va(a, 200, z.tuple([Ligne]), { q: `id=eq.${etiquette}`, prefer: 'return=representation' }),
  'GET /api/cards': async (va) => {
    const p = await va(a, 200, z.object({ cards: z.array(Ligne), ownedCardIds: z.array(z.uuid()), wishlistCardIds: z.array(z.uuid()) }))
    const neuve = p.cards.find((k) => !p.ownedCardIds.includes(k.id) && !p.wishlistCardIds.includes(k.id))
    souhait = (neuve ?? p.cards[0]).id
  },
  'GET rest/v1/cards': (va) => va(a, 200, z.tuple([z.object({ summary: z.string().nullable() })]), { q: `select=summary&id=eq.${souhait}` }),
  'POST rest/v1/wishlist_items': (va) =>
    va(a, 201, Rien, { corps: { user_id: a.uid, card_id: souhait }, prefer: 'resolution=ignore-duplicates,return=minimal' }),
  'GET rest/v1/wishlist_items': (va) => va(a, 200, z.tuple([z.object({ card_id: z.literal(souhait) })]), { q: `select=card_id&${mien(a)}&card_id=eq.${souhait}` }),
  'DELETE rest/v1/wishlist_items': (va) => va(a, 204, Rien, { q: `${mien(a)}&card_id=eq.${souhait}` }),

  // Marché : a retire une première annonce, puis b mise 1 wikibidou sur la seconde.
  'GET /api/marketplace': (va) => va(a, 200, liste('auctions').extend({ hasMore: z.boolean() })),
  'GET /api/marketplace/mine': (va) => va(a, 200, z.object({ sellingCount: z.int(), maxConcurrentAuctions: z.int() })),
  'POST /api/marketplace': async () => { vente = await vend() },
  'GET /api/marketplace/{auctionId}': (va) => va(b, 200, z.object({ auction: Ligne, bids: z.array(z.unknown()) }), { id: vente }),
  'POST /api/marketplace/{auctionId}/reprice': (va) =>
    va(a, 409, refus('Le prix ne peut être baissé qu\'après la moitié de la durée'), { id: vente, corps: { new_base_amount: 1 } }),
  'DELETE /api/marketplace/{auctionId}': async (va) => {
    const rendue = await va(a, 200, Fait.extend({ user_card_id: z.uuid() }), { id: vente })
    vente = await vend({ card_id: rendue.user_card_id, base_amount: 1, duration_minutes: 10 })
  },
  'POST /api/marketplace/{auctionId}/bid': (va) => va(b, 200, Bid, { id: vente, corps: { amount: 1 } }),
  'POST /api/marketplace/{auctionId}/settle': (va) => va(b, 409, refus('L\'enchère n\'est pas encore terminée'), { id: vente }),
  'GET /api/marketplace/cards/{cardId}/sales': (va) => va(a, 200, z.object({ summary: z.looseObject({}) }), { id: paquet[0].card_id, q: 'scope=summary' }),
  'GET rest/v1/auctions': (va) => va(b, 200, z.tuple([z.object({ current_bidder_id: z.literal(b.uid) })]), { q: `select=current_bidder_id&id=eq.${vente}` }),
  'GET rest/v1/auction_bids': (va) => va(b, 200, z.tuple([z.object({ amount: z.literal(1) })]), { q: `select=amount&bidder_id=eq.${b.uid}&auction_id=eq.${vente}` }),

  // Échanges : a donne paquet[1] à b, qui le lui rendra par un don de guilde.
  'POST /api/trades': async (va) => {
    const { user_card_id, card_id } = paquet[1]
    echange = (await va(a, 200, Trade, { corps: { recipient_id: b.uid, items: [{ user_card_id, card_id, offered_by: a.uid }] } })).id
  },
  'GET /api/trades': (va) => va(b, 200, liste('trades')),
  'GET /api/trades/{tradeId}': (va) => va(b, 200, z.object({ trade: Trade }), { id: echange }),
  'PATCH /api/trades/{tradeId}': (va) => va(b, 200, Acted, { id: echange, corps: { action: 'accept' } }),
  'POST rest/v1/trades': (va) => va(b, 403, Interdit, { corps: { initiator_id: b.uid, recipient_id: a.uid }, prefer: 'return=minimal' }),
  'PATCH rest/v1/trades': (va) => va(b, 403, Interdit, { q: `id=eq.${echange}`, corps: { status: 'cancelled' }, prefer: 'return=minimal' }),
  'DELETE rest/v1/trades': (va) => va(b, 403, Interdit, { q: `id=eq.${echange}` }),

  // Amis : l'amitié du jeu, défaite puis refaite.
  'GET /api/friends': async () => { expect(await avec(a, b)).not.toBe('') },
  'GET /api/friends/search': async (va) => {
    const { users } = await va(a, 200, z.object({ users: z.array(z.object({ username: z.string() })) }), { q: `q=${b.nom}` })
    expect(users.some((u) => u.username === b.nom)).toBe(true) // sans lister les pseudos trouvés : le journal est public
  },
  'DELETE /api/friends/{friendshipId}': () => rompt(a, b),
  'POST /api/friends': async () => { amitie = await demande(a, b) },
  'PATCH /api/friends/{friendshipId}': (va) => va(b, 200, z.object({ friendship: z.looseObject({ status: z.literal('accepted') }) }), { id: amitie, corps: { action: 'accept' } }),
  // Par un compte sans demande en attente : « tout accepter » accepterait aussi celle d'un vrai joueur.
  'POST /api/friends/accept-all': async (va) => {
    const libre = await premier(async (j) => (j !== a && !(await amis(j)).some((f) => f.status === 'pending' && f.addressee_id === j.uid)) || undefined)
    if (!libre) throw new Error('Tous les comptes du jeu ont une demande d\'ami en attente : aucun ne peut tout accepter sans toucher un vrai joueur.')
    await rompt(a, libre[0])
    await demande(a, libre[0])
    await va(libre[0], 200, z.object({ accepted: z.literal(1) }))
  },

  // Profil et vitrine
  'GET /api/profile/{username}': async (va) => {
    bio = (await va(a, 200, z.object({ isOwn: z.literal(true), profile: z.object({ bio: z.string().nullable() }) }), { id: a.nom })).profile.bio
  },
  'PATCH /api/profile/{username}': (va) => va(a, 200, z.looseObject({}), { id: a.nom, corps: { bio: bio ?? '' } }),
  'GET /api/profile/{username}/showcase': (va) => va(b, 200, Vitrine, { id: a.nom }),
  'GET /api/showcase': async (va) => { place = (await va(a, 200, Vitrine)).showcase[0] },
  'DELETE /api/showcase': (va) => va(a, 200, Vitrine, { corps: { position: place.position } }),
  'PUT /api/showcase': (va) => va(a, 200, Vitrine, { corps: { position: place.position, user_card_id: place.user_card_id } }),

  // Messages, notifications, signalement
  'POST /api/chat/{peerId}': (va) => va(a, 201, z.object({ message: Ligne }), { id: b.uid, corps: { content: 'Merci pour l\'échange !' } }),
  'GET /api/chat': (va) => va(b, 200, liste('conversations')),
  'GET /api/chat/{peerId}': (va) => va(b, 200, liste('messages'), { id: a.uid }),
  'PATCH rest/v1/chat_messages': (va) =>
    va(b, 204, Rien, { q: `sender_id=eq.${a.uid}&recipient_id=eq.${b.uid}&read=eq.false`, corps: { read: true }, prefer: 'return=minimal' }),
  'GET /api/notifications': async (va) => { avis = (await va(b, 200, z.object({ notifications: z.array(Ligne).min(1) }))).notifications[0].id },
  'PATCH /api/notifications': (va) => va(b, 200, Fait, { corps: { ids: [avis] } }),
  'POST /api/reports': (va) => va(a, 200, z.object({ report: z.object({ reason: z.literal('spam') }) }),
    { corps: { reportedUserId: b.uid, reason: 'spam', details: 'Parcours de contrôle du site, entre comptes de démonstration.' } }),
  'GET /api/reports': (va) => va(a, 200, z.object({ report: z.object({ reason: z.literal('spam') }) }), { q: `reportedUserId=${b.uid}` }),

  // Succès : le jeu vérifie les siens, d'où le 429 (une vérification toutes les 5 min) ; un succès déjà réclamé est refusé.
  'POST /api/achievements/check': (va) => va(a, [200, 429], z.looseObject({}), { corps: { event: 'achievements_sync' } }),
  'GET rest/v1/achievements': (va) => va(a, 200, z.array(Ligne).min(1), { q: 'select=*' }),
  'GET rest/v1/user_achievements': (va) => va(a, 200, z.array(z.object({ achievement_id: z.guid() })).min(1), { q: `select=achievement_id,claimed_at&${mien(a)}` }),
  'POST /api/achievements/claim': async (va) => {
    const lus = z.array(z.object({ achievement_id: z.guid(), claimed_at: z.string().nullable() })).min(1)
    const [s] = await appel('GET rest/v1/user_achievements')(a, 200, lus, { q: `select=achievement_id,claimed_at&${mien(a)}&order=claimed_at.desc.nullsfirst&limit=1` })
    await va(a, ...faitOu(s.claimed_at !== null, 'Ce succès a déjà été réclamé'), { corps: { achievement_id: s.achievement_id } })
  },

  // Batailles : un défi entre deux comptes sans bataille ouverte, par celui qui en a encore un aujourd'hui, retiré aussitôt.
  'GET /api/battles': (va) => va(a, 200, Batailles),
  'POST /api/battles': async (va) => {
    const trouve = await premier(async (j) => {
      const { battles, challenge_quota: q } = await appel('GET /api/battles')(j, 200, Batailles)
      if (q.used >= q.limit) return undefined
      const pris = battles.filter((x) => !['completed', 'cancelled'].includes(x.status)).flatMap((x) => [x.challenger_id, x.opponent_id])
      return [a, b, c].find((o) => o !== j && !pris.includes(o.uid))
    })
    if (!trouve) throw new Error('Aucun compte du jeu ne peut lancer un défi : quotas du jour épuisés.')
    defieur = trouve[0]
    bataille = (await va(defieur, 201, Ligne, { corps: { opponent_id: trouve[1].uid } })).id
  },
  'GET /api/battles/{id}': (va) => va(defieur, 200, z.object({ battle: z.object({ status: z.literal('pending') }) }), { id: bataille }),
  'PATCH /api/battles/{id}': (va) => va(defieur, 200, z.object({ battle: z.object({ status: z.literal('cancelled') }) }), { id: bataille, corps: { action: 'withdraw_invite' } }),

  // Guildes : a fonde une guilde de passage, b y entre, lui rend sa carte et la dissout.
  'GET /api/guilds': (va) => va(a, 200, z.object({ guild: z.object({ name: z.string() }), member_count: z.int().min(1) })),
  'POST /api/guilds': async (va) => {
    for (const j of [a, b]) if (await etat(j)) await quitte(j)
    const { guild } = await va(a, 201, z.object({ guild: Ligne }), { corps: { name: GUILDE, description: 'Parcours de contrôle : dissoute dans la minute.' } })
    passage = guild.id
  },
  'POST /api/guilds/invite': () => invite(a, b),
  'DELETE /api/guilds/invites/{guildId}': (va) => va(b, 200, Fait, { id: passage }),
  'POST /api/guilds/join': async () => {
    await invite(a, b)
    await rejoint(b, passage)
  },
  'GET /api/guilds/members': (va) => va(a, 200, z.object({ members: z.array(z.looseObject({})).length(2), hasMore: z.literal(false) }), { q: 'limit=50&offset=0' }),
  'PUT /api/guilds/wishlist': () => souhaite(),
  'DELETE /api/guilds/wishlist': (va) => va(a, 200, Fait),
  'GET /api/guilds/home': async (va) => {
    await souhaite()
    recu = (await va(a, 200, Accueil)).received_donation_today
    copie = (await va(b, 200, Accueil)).wishlists.find((w) => w.user_id === a.uid)!.my_copies[0].id
  },
  // Un don reçu par jour (UTC) : le jeu ou un parcours du matin a pu déjà le faire.
  'POST /api/guilds/wishlist/donate': async (va) => {
    const { wishlist } = await souhaite()
    await va(b, ...faitOu(recu, 'Ce membre a déjà reçu un don aujourd\'hui'), { corps: { wishlist_id: wishlist.id, user_card_id: copie } })
  },
  'POST /api/guilds/chat': (va) => va(b, 201, z.object({ message: Ligne }), { corps: { content: 'Voilà ta carte !' } }),
  'GET /api/guilds/chat': (va) => va(a, 200, liste('messages')),
  'GET /api/guilds/leaderboard': (va) => va(a, 200, liste('entries')),
  'POST /api/guilds/transfer-leadership': (va) => va(a, 200, z.looseObject({}), { corps: { user_id: b.uid } }),
  'POST /api/guilds/kick': (va) => va(b, 200, Fait, { corps: { user_id: a.uid } }),
  // Dernier membre parti, guilde dissoute ; puis chacun retrouve celle du jeu.
  'POST /api/guilds/leave': async () => {
    await quitte(b)
    const guilde = await etat(c)
    for (const j of [a, b]) {
      await invite(c, j)
      await rejoint(j, guilde!.id)
    }
  },

  // Défausse : ce qui reste du paquet.
  'POST /api/user-cards/{userCardId}/discard': (va) => va(a, 200, z.object({ balance: z.int() }), { id: paquet[2].user_card_id }),
  'POST /api/user-cards/bulk-discard': (va) => va(a, 200, z.object({ discarded_count: z.int().min(2) }),
    { corps: { card_ids: [paquet[1], paquet[3], paquet[4]].map((k) => k.user_card_id) } }),
}

// Restes d'un parcours coupé que le jeu ne répare pas : la guilde de passage (le chef part le dernier) et l'étiquette.
async function menage() {
  for (const j of [a, b, a]) {
    if ((await etat(j))?.name === GUILDE) await appel('POST /api/guilds/leave')(j, [200, 409], z.looseObject({}))
  }
  await appel('DELETE rest/v1/tags')(a, [200, 204], z.unknown(), { q: `${mien(a)}&name=eq.${encodeURIComponent(ETIQUETTE)}` })
}

test('chaque route de R§3 a son appel', () => {
  const recap = parseRecapRoutes(readFileSync('docs/rea-recap.md', 'utf8'))
  const specs = Object.keys(ROUTES).map((cle) => {
    const [method, path] = cle.split(' ')
    return { method: method as RouteSpec['method'], path, cases: [{ name: cle, run: async () => {} }] }
  })
  expect(uncovered(recap, specs)).toEqual([])
  expect(specs).toHaveLength(recap.length)
})

test('chaque route répond comme documenté, argent et copies justes à la fin', async ({ joueur, appel: parCle, premier: parmi }) => {
  test.setTimeout(8 * 60_000)
  ;[appel, premier] = [parCle, parmi]
  ;[a, b, c] = [await joueur('Demo_Houle'), await joueur('Demo_Iris'), await joueur('Demo_Granit')]
  const echecs: string[] = []
  const note = (nom: string) => (e: Error) => {
    if (e instanceof Defi) throw e // chaque appel de plus prolongerait le blocage
    echecs.push(`${nom} : ${e.message}`)
  }
  await menage()
  for (const [cle, joue] of Object.entries(ROUTES)) await test.step(cle, () => joue(appel(cle))).catch(note(cle))
  await menage().catch(note('ménage'))
  const { data } = await wm().schema('wm').rpc('check_invariants').throwOnError()
  // Les noms seuls : les lignes portent des identifiants de joueurs, et le journal est public.
  expect((data as { check: string }[]).map((l) => l.check)).toEqual([])
  expect(echecs).toEqual([])
})
