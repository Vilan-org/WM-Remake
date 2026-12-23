import type { CardFace } from '@/components/card/Card'
import { formatInt, plural } from '@/lib/format'
import type { Player } from '@/lib/friends'
import type { RarityCode } from '@/lib/rarity'

// Objet Battle de wm.battle_json (C5, C6, contract/spec/battles.ts) ; un pending échu arrive déjà en cancelled (C6).
export type BattleStatus = 'pending' | 'deck_selection' | 'generating_quizzes' | 'active' | 'completed' | 'cancelled'

// Face figée au submit_deck (C4) : snapshot de la copie, sans category (la réponse de T1 n'est pas affichée, M5a-10).
export type FrozenCard = {
  id: string
  user_card_id: string
  wikipedia_title: string
  wikipedia_url: string
  rarity: RarityCode
  atk: number
  def: number
  image_url: string | null
  hide_image: boolean
  nsfw_image: boolean
}

export type PlayerState = { cardIds: string[]; usedCardIds: string[]; currentHp: number; maxHp: number; cards: FrozenCard[] }

// Questions sans bonne réponse : seuls les ids et les textes des 4 options (C7, C23).
export type PendingAttack = {
  attackerUserId: string
  defenderId: string
  attackCardId: string
  attackCardName: string
  questions: { id: string; prompt: string; options: { id: string; text: string }[] }[]
  answered: string[]
}

export type Turn = {
  turnNumber: number
  attackerUserId: string
  defenderId: string
  attackCardId: string
  allCorrect: boolean
  damageDealt: number
  wrong: number
  total: number
}

// Tant qu'un seul deck est posé, le lecteur ne voit que le sien (M5a-11) ; phase et tour à partir d'active.
export type GameState = {
  players: Record<string, PlayerState>
  turnHistory: Turn[]
  phase?: 'attack' | 'quiz' | 'over'
  currentTurnUserId?: string
  turnNumber?: number
  pendingAttack?: PendingAttack | null
  winnerId?: string
  // Points de guilde du gagnant, posés à la fin (M5b-3, G5) ; 0 sans guilde.
  guildPoints?: number
}

// Cause de fin d'une close (2430) : ko, ratio (6ᵉ tour), forfeit (abandon ; au choix des cartes s'il est annulé), idle (inactivité), expired,
// declined, withdrawn ; nulle sur une bataille ouverte ou close avant 2430.
export type EndReason = 'ko' | 'ratio' | 'forfeit' | 'idle' | 'expired' | 'declined' | 'withdrawn'

export type Battle = {
  id: string
  challenger_id: string
  opponent_id: string
  winner_id: string | null
  status: BattleStatus
  created_at: string
  updated_at: string
  // Profils publics, avatar_url depuis 2430 (B1).
  challenger: Player
  opponent: Player
  expires_at: string | null
  idle_at: string | null
  // Nul en pending ; absent des batailles closes de la liste (C6).
  game_state?: GameState | null
  end_reason?: EndReason | null
  // Closes de la liste (2430, B2) : PV restants et de départ de chacun ; nul sans mon deck, their_* nuls sans le sien.
  summary?: { my_hp: number | null; my_max: number | null; their_hp: number | null; their_max: number | null } | null
}

// rules, my_answers (justesse de mes réponses à l'attaque en cours, au défenseur seul), views ({card_id: vues} de mes cartes) et
// challenge_limit (mon plafond de défis du jour, wm.battle_quota) : 2430.
export type BattleDetail = {
  battle: Battle
  decks: { user_id: string; card_ids: string[] }[]
  reward: number | null
  rules?: Rules
  my_answers?: { question_id: string; correct: boolean }[]
  views?: Record<string, number>
  challenge_limit?: number
}

// Valeur entière de wm.config.battle (C2, M5a-16).
export type Rules = {
  questions: number
  pool: number
  quota_free: number
  quota_pro: number
  invite_ttl_h: number
  idle_loss_h: number
  reward_win: number
  reward_loss: number
  guild_points_win: number
}

export type Quota = { used: number; limit: number; resets_at: string }

export type BattleList = { battles: Battle[]; challenge_quota: Quota; rules: Rules }

// Clés en plus de la réponse de submit_single_answer (C5, D:531) ; evidence : phrase source de la question, rendue quand le tour est clos
// (2430, B4), nulle avant.
export type AnswerResult = { correct: boolean; correct_answer_id: string; last_turn: boolean; status: BattleStatus; evidence?: string | null }

// Réponse d'un PATCH /api/battles/[id] (arène, défi reçu du lobby) ; un 2xx qui n'en a pas la forme est une issue inconnue.
export type Reply = BattleDetail & Partial<AnswerResult>
export const readable = (r: unknown): r is Reply =>
  typeof (r as Reply | null)?.battle?.id === 'string' && typeof (r as Reply | null)?.battle?.status === 'string'

// Une face figée est déjà une CardFace, sans category (C4).
export const toFace = (c: FrozenCard): CardFace => c

export const isOpen = (b: Battle): boolean => b.status !== 'completed' && b.status !== 'cancelled'
// Bataille ouverte avec `friend` parmi celles du joueur (le serveur n'en admet qu'une par paire : 409 + battle_id) : lobby, « Défier un
// ami », pastilles d'un fil de /dms.
export const openIn = (battles: Battle[], friend: string) => battles.find((b) => isOpen(b) && (b.challenger_id === friend || b.opponent_id === friend))
// Défi reçu par `me` : il se reçoit au lobby (Accepter, Refuser) ; toute autre bataille se suit dans l'arène.
export const isIncoming = (b: Battle, me: string): boolean => b.status === 'pending' && b.opponent_id === me

// Les deux joueurs vus par `me` : lui d'abord, l'autre ensuite (face-à-face, arène).
export const sides = (b: Battle, me: string) => (b.challenger_id === me ? [b.challenger, b.opponent] : [b.opponent, b.challenger]) as [Player, Player]

// Coût d'une erreur pour le défenseur : ATK ÷ questions, en PV (« environ » quand la division ne tombe pas juste ; le serveur arrondit
// le total du tour), précédé de `sign` (« − » dans l'arène : « environ −n PV »). Lobby (duel mis en scène) et arène.
export const errorCost = (atk: number, n: number, sign = ''): string => `${atk % n ? 'environ ' : ''}${sign}${formatInt(Math.round(atk / n))}\u00a0PV`

// Raison de l'issue d'une bataille close, vue par `me` (M arene--fin, arene--defaite), selon la règle du serveur (C8, wm.battle_winner) :
// KO, puis le meilleur ratio de PV restants (produit en croix d'entiers, comme lui), puis les PV bruts, puis le défenseur du dernier tour ;
// close avant son dernier tour (deux attaques par carte) : l'abandon ou l'inactivité de qui a perdu (end_reason, 2430), sans elle les deux.
export function endReason(b: Battle, me: string): string {
  const them = sides(b, me)[1]
  const g = b.game_state
  const [p, o] = [g?.players[me], g?.players[them.id]]
  const won = b.winner_id === me
  if (o && o.currentHp <= 0) return `KO\u00a0: ${them.username} n'a plus de PV.`
  if (p && p.currentHp <= 0) return 'KO\u00a0: tu n\'as plus de PV.'
  if (b.end_reason === 'forfeit') return won ? `${them.username} a abandonné la partie.` : 'Tu as abandonné la partie.'
  if (b.end_reason === 'idle') {
    return won ? `${them.username} n'a pas joué à temps\u00a0: victoire par inactivité.` : 'Tu n\'as pas joué à temps\u00a0: défaite par inactivité.'
  }
  if (!g || !p || !o || g.turnHistory.length < 2 * p.cards.length) return 'Partie arrêtée avant son terme\u00a0: abandon ou inactivité.'
  if (p.currentHp * o.maxHp !== o.currentHp * p.maxHp) {
    return won ? 'Aucun KO\u00a0: la victoire va au meilleur ratio de PV restants.' : `Aucun KO\u00a0: ${them.username} l'emporte au meilleur ratio de PV restants.`
  }
  if (p.currentHp !== o.currentHp) {
    return won ? 'Aucun KO, ratios de PV égaux\u00a0: la victoire va au plus de PV restants.' : `Aucun KO, ratios de PV égaux\u00a0: ${them.username} l'emporte avec plus de PV restants.`
  }
  return `Aucun KO, PV à égalité\u00a0: la victoire va au défenseur du dernier tour, ${won ? 'toi' : them.username}.`
}

// À `me` de jouer dans une bataille active : répondre aux questions de l'attaque qui le vise, ou attaquer à son tour ; sinon null.
// battleLine en tire son texte, le lobby sa bataille mise en scène et ses lignes en accent.
export function myTurn(b: Battle, me: string): 'answer' | 'attack' | null {
  const g = b.game_state
  if (b.status !== 'active') return null
  if (g?.phase === 'quiz') return g.pendingAttack?.defenderId === me ? 'answer' : null
  return g?.currentTurnUserId === me ? 'attack' : null
}

// Ligne d'état d'une bataille vue par `me` (lobby).
export function battleLine(b: Battle, me: string): string {
  const other = sides(b, me)[1].username
  switch (b.status) {
    case 'pending':
      return b.opponent_id === me ? 'Défi reçu\u00a0: à toi de répondre' : `En attente de ${other}`
    case 'deck_selection':
      return 'Choix des cartes'
    case 'generating_quizzes':
      return 'Préparation des questions'
    case 'active': {
      const turn = myTurn(b, me)
      return turn === 'answer' ? 'À toi de répondre' : turn === 'attack' ? 'À toi d\'attaquer' : `Tour de ${other}`
    }
    case 'completed':
      return b.winner_id === me ? 'Victoire' : 'Défaite'
    case 'cancelled':
      return b.end_reason === 'expired' ? 'Expiré' : 'Annulée'
  }
}

// Issue d'une close en quelques mots, après sa date (M bataille, Terminées : « 6 120 PV restants », « KO, plus aucun PV », « pas de
// réponse sous 24 h »), lue dans end_reason et summary (2430) ; `ttl` : heures pour accepter un défi (rules.invite_ttl_h). Rien sans
// elles (close d'avant 2430, annulée par la suppression d'un compte). Lobby (lignes « Terminées ») et arène (bataille annulée).
export function closedNote(b: Battle, me: string, ttl: number): string | null {
  const [mine, them] = [b.challenger_id === me, sides(b, me)[1].username]
  const hp = b.summary?.my_hp
  switch (b.end_reason) {
    case 'expired':
      return `pas de réponse sous ${formatInt(ttl)}\u00a0h`
    case 'declined':
      return mine ? `défi refusé par ${them}` : 'tu as refusé le défi'
    case 'withdrawn':
      return mine ? 'tu as retiré le défi' : `défi retiré par ${them}`
  }
  if (b.status === 'cancelled') return b.end_reason === 'forfeit' ? 'abandon au choix des cartes' : b.end_reason === 'idle' ? 'cartes pas choisies à temps' : null
  if (hp === null || hp === undefined) return null
  return hp > 0 ? `${formatInt(hp)}\u00a0PV ${plural(hp, 'restant')}` : 'KO, plus aucun PV'
}

// L'état relu permet-il encore l'intention `<action>:<bataille>[:<carte>|:<question>]` de `me` ? Sinon sa clé apiOnce est oubliée : une
// relance serait une nouvelle intention, et le serveur la refuse ou rejoue la réponse enregistrée sans clé (C5).
export function allows(b: Battle, me: string, intent: string): boolean {
  const [action, , arg] = intent.split(':')
  const g = b.game_state
  switch (action) {
    case 'accept':
    case 'decline':
    case 'withdraw_invite':
      return b.status === 'pending'
    case 'submit_deck':
      return (b.status === 'deck_selection' || b.status === 'generating_quizzes') && !g?.players[me]
    case 'submit_attack':
      return b.status === 'active' && g?.phase === 'attack' && g.currentTurnUserId === me
    case 'submit_single_answer':
      return b.status === 'active' && !!g?.pendingAttack?.questions.some((q) => q.id === arg) && !g.pendingAttack.answered.includes(arg)
    default:
      return isOpen(b)
  }
}

// Clés apiOnce des intentions sur `b` que son état relu ne permet plus (allows) : oubliées, sauf celle de l'intention en vol, dont l'issue
// n'est pas connue. Arène (sa bataille) et lobby (chaque bataille de la liste ; les clés de défi, `challenge:<ami>`, n'y sont jamais prises).
// L'id de l'intention vient de l'adresse dans l'arène, où un uuid en majuscules est valide ; celui du serveur est en minuscules.
export function forget(keys: Map<string, string>, b: Battle, me: string, flying?: string | null): void {
  for (const k of keys.keys()) if (k.split(':')[1]?.toLowerCase() === b.id && k !== flying && !allows(b, me, k)) keys.delete(k)
}
