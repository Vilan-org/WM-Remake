import { expect, test } from 'vitest'
import { allows, battleLine, closedNote, endReason, errorCost, forget, isOpen, myTurn, type Battle, type GameState, type PlayerState, type Turn } from './types'

const [A, B] = ['a', 'b']
const battle = (status: Battle['status'], game_state: GameState | null = null, winner_id: string | null = null): Battle => ({
  id: 'x', challenger_id: A, opponent_id: B, winner_id, status, created_at: '2026-10-30T10:00:00Z', updated_at: '2026-10-30T10:00:00Z',
  challenger: { id: A, username: 'Alice', avatar_url: null }, opponent: { id: B, username: 'Bob', avatar_url: null }, expires_at: null, idle_at: null, game_state,
})
const state = (s: Partial<GameState>): GameState => ({ players: {}, turnHistory: [], ...s })
const quiz = (defenderId: string) => state({ phase: 'quiz', pendingAttack: { attackerUserId: defenderId === A ? B : A, defenderId,
  attackCardId: 'c', attackCardName: 'Carte', questions: [], answered: [] } })

test('battleLine : chaque statut, vu du challenger (A) et du défié (B)', () => {
  expect([battleLine(battle('pending'), A), battleLine(battle('pending'), B)]).toEqual(['En attente de Bob', 'Défi reçu\u00a0: à toi de répondre'])
  expect(battleLine(battle('deck_selection', state({})), B)).toBe('Choix des cartes')
  expect(battleLine(battle('generating_quizzes', state({})), A)).toBe('Préparation des questions')
  const attack = battle('active', state({ phase: 'attack', currentTurnUserId: A }))
  expect([battleLine(attack, A), battleLine(attack, B)]).toEqual(['À toi d\'attaquer', 'Tour de Alice'])
  expect([battleLine(battle('active', quiz(B)), B), battleLine(battle('active', quiz(B)), A)]).toEqual(['À toi de répondre', 'Tour de Bob'])
  const done = battle('completed', null, B)
  expect([battleLine(done, B), battleLine(done, A)]).toEqual(['Victoire', 'Défaite'])
  expect(battleLine(battle('cancelled'), A)).toBe('Annulée')
  // Défi échu (2430) : « Expiré », comme la maquette ; toute autre annulation reste « Annulée ».
  expect([battleLine({ ...battle('cancelled'), end_reason: 'expired' }, A), battleLine({ ...battle('cancelled'), end_reason: 'declined' }, B)])
    .toEqual(['Expiré', 'Annulée'])
})

test('closedNote : issue d\'une close en quelques mots (M Terminées), de summary et end_reason (2430) ; rien sans eux', () => {
  const closed = (status: Battle['status'], end_reason: Battle['end_reason'], my_hp: number | null = null): Battle =>
    ({ ...battle(status), end_reason, summary: my_hp === null ? null : { my_hp, my_max: 9000, their_hp: 1, their_max: 9000 } })
  expect([closedNote(closed('cancelled', 'expired'), A, 24), closedNote(closed('cancelled', 'expired'), B, 48)])
    .toEqual(['pas de réponse sous 24\u00a0h', 'pas de réponse sous 48\u00a0h'])
  expect([closedNote(closed('cancelled', 'declined'), A, 24), closedNote(closed('cancelled', 'declined'), B, 24)])
    .toEqual(['défi refusé par Bob', 'tu as refusé le défi'])
  expect([closedNote(closed('cancelled', 'withdrawn'), A, 24), closedNote(closed('cancelled', 'withdrawn'), B, 24)])
    .toEqual(['tu as retiré le défi', 'défi retiré par Alice'])
  expect([closedNote(closed('cancelled', 'forfeit', 1200), A, 24), closedNote(closed('cancelled', 'idle'), A, 24)])
    .toEqual(['abandon au choix des cartes', 'cartes pas choisies à temps'])
  expect([closedNote(closed('completed', 'ratio', 6120), A, 24), closedNote(closed('completed', 'forfeit', 1), A, 24),
    closedNote(closed('completed', 'ko', 0), B, 24)]).toEqual(['6\u202f120\u00a0PV restants', '1\u00a0PV restant', 'KO, plus aucun PV'])
  expect([closedNote(battle('cancelled'), A, 24), closedNote(battle('completed', null, A), A, 24)]).toEqual([null, null])
})

test('errorCost : ATK ÷ questions en PV, « environ » quand la division ne tombe pas juste, le signe de l\'arène après lui', () => {
  expect(errorCost(8361, 3)).toBe('2\u202f787\u00a0PV')
  expect(errorCost(8362, 3)).toBe('environ 2\u202f787\u00a0PV')
  expect(errorCost(8362, 3, '−')).toBe('environ −2\u202f787\u00a0PV')
})

test('endReason : KO, puis le ratio de PV (produit en croix), puis les PV bruts, puis le défenseur du dernier tour ; close avant son terme', () => {
  const deck = (currentHp: number, maxHp: number): PlayerState => ({ cardIds: [], usedCardIds: [], currentHp, maxHp, cards: Array(3).fill(null) })
  const turn = { defenderId: B } as Turn
  const end = (a: [number, number], b: [number, number], winner: string, turns = 6) =>
    battle('completed', state({ players: { [A]: deck(...a), [B]: deck(...b) }, turnHistory: Array(turns).fill(turn) }), winner)
  const both = (x: Battle) => [endReason(x, A), endReason(x, B)]
  expect(both(end([10, 30], [0, 40], A))).toEqual(['KO\u00a0: Bob n\'a plus de PV.', 'KO\u00a0: tu n\'as plus de PV.'])
  expect(both(end([10, 30], [20, 40], A, 4))).toEqual(Array(2).fill('Partie arrêtée avant son terme\u00a0: abandon ou inactivité.'))
  // 2/3 contre 20/40 (1/2) : le ratio tranche.
  expect(both(end([20, 30], [20, 40], A))).toEqual(['Aucun KO\u00a0: la victoire va au meilleur ratio de PV restants.',
    'Aucun KO\u00a0: Alice l\'emporte au meilleur ratio de PV restants.'])
  // 10/20 et 20/40 : ratios égaux (10 × 40 = 20 × 20), Bob a plus de PV.
  expect(both(end([10, 20], [20, 40], B))).toEqual(['Aucun KO, ratios de PV égaux\u00a0: Bob l\'emporte avec plus de PV restants.',
    'Aucun KO, ratios de PV égaux\u00a0: la victoire va au plus de PV restants.'])
  // Close avant son terme, la cause lue (2430) : abandon ou inactivité de l'un ou de l'autre.
  expect(both({ ...end([10, 30], [20, 40], A, 4), end_reason: 'forfeit' })).toEqual(['Bob a abandonné la partie.', 'Tu as abandonné la partie.'])
  expect(both({ ...end([10, 30], [20, 40], B, 4), end_reason: 'idle' })).toEqual(['Tu n\'as pas joué à temps\u00a0: défaite par inactivité.',
    'Alice n\'a pas joué à temps\u00a0: victoire par inactivité.'])
  // Tout égal : le défenseur du dernier tour (Bob).
  expect(both(end([20, 40], [20, 40], B))).toEqual(['Aucun KO, PV à égalité\u00a0: la victoire va au défenseur du dernier tour, Bob.',
    'Aucun KO, PV à égalité\u00a0: la victoire va au défenseur du dernier tour, toi.'])
})

test('isOpen : tout statut sauf completed et cancelled', () => {
  expect((['pending', 'deck_selection', 'generating_quizzes', 'active', 'completed', 'cancelled'] as const).map((s) => isOpen(battle(s))))
    .toEqual([true, true, true, true, false, false])
})

test('allows : une intention gardée tant que l\'état relu la permet (défi en attente, deck à poser, attaque à soi, question sans réponse)', () => {
  const deck = { cardIds: [], usedCardIds: [], currentHp: 1, maxHp: 1, cards: [] } satisfies PlayerState
  expect(['accept', 'decline', 'withdraw_invite'].map((a) => [allows(battle('pending'), B, `${a}:x`), allows(battle('cancelled'), B, `${a}:x`)]))
    .toEqual([[true, false], [true, false], [true, false]])
  expect([allows(battle('deck_selection', state({})), A, 'submit_deck:x'), allows(battle('deck_selection', state({ players: { [A]: deck } })), A, 'submit_deck:x')])
    .toEqual([true, false])
  const attack = battle('active', state({ phase: 'attack', currentTurnUserId: A }))
  expect([allows(attack, A, 'submit_attack:x:c'), allows(attack, B, 'submit_attack:x:c'), allows(battle('active', quiz(B)), A, 'submit_attack:x:c')])
    .toEqual([true, false, false])
  const asked = battle('active', state({ phase: 'quiz', pendingAttack: { attackerUserId: A, defenderId: B, attackCardId: 'c', attackCardName: 'Carte',
    questions: [{ id: 'q1', prompt: 'P', options: [] }, { id: 'q2', prompt: 'P', options: [] }], answered: ['q1'] } }))
  expect(['q1', 'q2', 'q3'].map((q) => allows(asked, B, `submit_single_answer:x:${q}`))).toEqual([false, true, false])
  expect(allows(attack, B, 'submit_single_answer:x:q2')).toBe(false)
  expect([allows(attack, A, 'forfeit:x'), allows(battle('completed'), A, 'forfeit:x')]).toEqual([true, false])
})

test('myTurn : répondre à l\'attaque qui me vise, attaquer à mon tour, sinon null (hors active compris)', () => {
  const attack = battle('active', state({ phase: 'attack', currentTurnUserId: A }))
  expect([myTurn(attack, A), myTurn(attack, B)]).toEqual(['attack', null])
  expect([myTurn(battle('active', quiz(B)), B), myTurn(battle('active', quiz(B)), A)]).toEqual(['answer', null])
  expect([myTurn(battle('pending'), B), myTurn(battle('deck_selection', state({})), A)]).toEqual([null, null])
})

test('forget : oublie les clés de cette bataille que son état ne permet plus, jamais celle en vol ni celles d\'une autre bataille ou d\'un défi', () => {
  const keys = () => new Map([['accept:x', '1'], ['decline:X', '2'], ['accept:y', '3'], ['challenge:b', '4']])
  const k = keys()
  forget(k, battle('cancelled'), B)
  expect([...k.keys()]).toEqual(['accept:y', 'challenge:b'])
  const flying = keys()
  forget(flying, battle('cancelled'), B, 'accept:x')
  expect([...flying.keys()]).toEqual(['accept:x', 'accept:y', 'challenge:b'])
  const kept = keys()
  forget(kept, battle('pending'), B)
  expect(kept.size).toBe(4)
})
