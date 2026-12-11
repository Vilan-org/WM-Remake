'use client'

import { Check, CircleX, Flag, Send } from 'lucide-react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { Fragment, useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { AttackCard, AttackChoice, hint, LiveNote, Result, stateTitle, TurnLog } from '@/components/battle/ArenaParts'
import { BattleRules } from '@/components/battle/BattleRules'
import { DeckSlots } from '@/components/battle/DeckSlots'
import { QuizEyebrow, QuizForm, QuizSteps, type Verdict } from '@/components/battle/QuizForm'
import { closedNote, endReason, errorCost, forget, isOpen, readable, sides, toFace, type Battle, type PendingAttack, type Reply, type Turn } from '@/components/battle/types'
import { Versus } from '@/components/battle/Versus'
import { Card } from '@/components/card/Card'
import { PageHeader } from '@/components/shell/PageHeader'
import { navEntry } from '@/components/shell/nav'
import { useShop } from '@/components/shop/ShopProvider'
import { BackLink } from '@/components/ui/BackLink'
import { danger, dangerLine, ghost, headerAction, line, link, playSm } from '@/components/ui/button'
import { Countdown } from '@/components/ui/Countdown'
import { HelpDialog } from '@/components/ui/HelpDialog'
import { LoadError } from '@/components/ui/LoadError'
import { Loading } from '@/components/ui/Loading'
import { Modal } from '@/components/ui/Modal'
import { api, ApiError, apiOnce, UNSURE, unsure, userMessage } from '@/lib/api'
import { afterChallenge, challengeFriend } from '@/lib/challenge'
import { formatDateTime, formatInt } from '@/lib/format'
import { usePoll } from '@/lib/poll'
import { BattleParams } from '@/lib/schemas'
import { isPro } from '@/lib/shop'
import { createBrowserSupabase } from '@/lib/supabase/browser'

const entry = navEntry('/battle')
// Réponse perdue ou 5xx : l'action a pu avoir lieu ; relancée, elle garde sa clé (apiOnce) et le serveur rejoue sa réponse.
const ARENA_UNSURE = `${UNSURE} La bataille se met à jour.`
type Action = 'accept' | 'decline' | 'withdraw_invite' | 'forfeit' | 'submit_deck' | 'submit_attack' | 'submit_single_answer'
type Question = PendingAttack['questions'][number]
// Retour de la dernière réponse, pris à l'envoi (question, h3, attaque, justesse des réponses précédentes) : affiché devant l'état relu
// jusqu'à « Continuer ».
type Answered = { question: Question; k: number; n: number; attack: PendingAttack; results: (boolean | undefined)[]; verdict: Verdict }
// Cible du focus : le h2 de l'arène, la ligne d'état de l'écran, son premier contrôle utile, le retour d'une réponse.
type Target = 'head' | 'line' | 'first' | 'verdict'

// Écran affiché à `me` : sa clé change quand ce qu'il a sous les yeux change (pas le compte des réponses vu par l'attaquant).
function screenOf(b: Battle, me: string): string {
  const g = b.game_state
  switch (b.status) {
    case 'pending':
      return b.opponent_id === me ? 'invited' : 'inviting'
    case 'deck_selection':
    case 'generating_quizzes':
      return g?.players[me] ? 'deck-done' : 'deck'
    case 'active': {
      const pa = g?.phase === 'quiz' ? g.pendingAttack : null
      if (pa) return pa.defenderId === me ? `quiz:${pa.questions.find((q) => !pa.answered.includes(q.id))?.id}` : `quizzed:${g?.turnNumber}`
      return `${g?.currentTurnUserId === me ? 'attack' : 'attacked'}:${g?.turnNumber}`
    }
    default:
      return b.status
  }
}

// /battle/[id] (D§7.7, R§3.9), au dessin « jeu » (M arene, E14) : « Retour aux batailles », h1 « Contre <ami> », aide et abandon en tête ;
// face-à-face (Versus) ; défi, choix des cartes en grille, attaque par carte choisie, quiz en tuiles une question à la fois, déroulé,
// fin et « Revanche » (E13). Relue à chaque affichage (Activity compris) et toutes les 3 s tant qu'elle est ouverte ; n'affiche que ce que
// le serveur rend (M5a-10, C23). Aucun id fixe.
export function ArenaClient() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const { reload, state: shop } = useShop()
  const uid = useId()
  const bad = !BattleParams.safeParse({ battleId: id }).success
  const [detail, setDetail] = useState<Reply | null>(null)
  // Joueur de la session du navigateur (P16) : undefined tant qu'elle n'est pas lue, null sans session (une lecture en échec).
  const [me, setMe] = useState<string | null>()
  const [missing, setMissing] = useState(bad)
  const [failed, setFailed] = useState(false)
  const [answered, setAnswered] = useState<Answered | null>(null)
  // Carte d'attaque cochée ; null : la première pas encore utilisée.
  const [aim, setAim] = useState<string | null>(null)
  // Confirmation d'abandon ouverte, avec ce qu'elle annonce : elle ne vaut que tant que la phase est la même.
  const [confirm, setConfirm] = useState<'cancel' | 'lose' | null>(null)
  // Une action à la fois : aria-disabled et garde, jamais disabled.
  const [busy, setBusy] = useState(false)
  // Échec de la dernière action (role=alert), affiché tant que l'écran auquel il s'attache reste : l'écran relu après un refus, l'écran du
  // départ pour une issue inconnue.
  const [error, setError] = useState<{ text: string; at: string | null } | null>(null)
  const inflight = useRef(false)
  // Intention dont la requête est en vol : son issue n'est pas connue, une relecture ne décide pas de sa clé.
  const flying = useRef<string | null>(null)
  const keys = useRef(new Map<string, string>())
  // Génération des lectures : une lecture partie avant la dernière, ou avant la réponse d'une écriture (le hold), ne remet pas l'ancien état.
  const gen = useRef(0)
  const root = useRef<HTMLDivElement>(null)
  const head = useRef<HTMLHeadingElement>(null)
  const retryButton = useRef<HTMLButtonElement>(null)
  const back = useRef<HTMLAnchorElement>(null)
  // Page affichée : une revanche répondue après un départ n'y ramène pas (afterChallenge).
  const onScreen = useRef(false)
  // Écran du dernier rendu (screenOf, ou 'answered') : celui auquel une issue inconnue s'attache, et le repère d'un écran changé.
  const shown = useRef<string | null>(null)
  // Cible posée par une action, « Continuer » ou « Réessayer », prise après le rendu de l'écran attendu (`view`, null : le premier écran
  // d'arène), si le focus est tombé sur body. L'effet d'un rendu précédent (poll), vidé juste avant le nouveau, ne la prend pas.
  const refocus = useRef<{ t: Target; view: string | null } | null>(null)

  // L'intention gardée que l'état relu refuse (deck posé, phase changée, question répondue) : sa clé est oubliée.
  const prune = (b: Battle) => {
    if (me) forget(keys.current, b, me, flying.current)
  }

  // Rend la bataille appliquée, sinon null.
  const read = (): Promise<Battle | null> => {
    const g = ++gen.current
    return api<Reply | null>(`/api/battles/${id}`).then(
      (r) => {
        if (g !== gen.current) return null
        // 2xx au corps illisible (api() rend null) ou sans bataille : une lecture en échec ; l'état affiché reste.
        if (!readable(r)) {
          setFailed(true)
          return null
        }
        prune(r.battle)
        // Partie finie ailleurs (abandon adverse, inactivité) pendant le retour d'une réponse : le retour reste jusqu'à « Continuer », mais
        // « Abandonner » disparaît ; le focus qu'il portait va au retour.
        if (answered && detail && isOpen(detail.battle) && !isOpen(r.battle)) refocus.current = { t: 'verdict', view: 'answered' }
        setDetail(r)
        setFailed(false)
        // Relue après un 404 (session revenue, affichage par Activity) : l'arène revient, un écran changé pour le focus.
        setMissing(false)
        return r.battle
      },
      (e) => {
        if (g !== gen.current) return null
        // Inconnue ou d'autres joueurs (404), adresse invalide (400) : « Bataille introuvable ». Autre échec : l'état affiché reste.
        if (e instanceof ApiError && (e.status === 404 || e.status === 400)) setMissing(true)
        else setFailed(true)
        return null
      },
    )
  }
  const readMe = () => createBrowserSupabase().auth.getSession().then(({ data }) => setMe(data.session?.user.id ?? null), () => setMe(null))
  const onShow = useEffectEvent(() => {
    if (bad) return
    void read()
  })
  useEffect(() => onShow(), [])
  useEffect(() => void readMe(), [])
  useEffect(() => {
    onScreen.current = true
    return () => { onScreen.current = false }
  }, [])
  const over = missing || (!!detail && !isOpen(detail.battle))
  // Arrêté pendant une action : un passage ferait jeter la relecture qui suit un refus (génération), et l'alerte perdrait son écran.
  usePoll(read, 3_000, !over && !busy)
  // Page quittée puis gardée par Activity : on ne la retrouve pas avec la confirmation ouverte.
  useLayoutEffect(() => () => setConfirm(null), [])

  const b = detail?.battle
  // Écran affiché ; null sans arène (chargement, échec, introuvable, même une bataille déjà lue).
  const view = b && me && !missing ? (answered ? 'answered' : screenOf(b, me)) : null

  // Focus jamais sur body : la cible posée, sinon, l'écran changé (poll, refus relu), son premier contrôle utile, sinon le h2. Rien si le
  // joueur a mis le focus ailleurs. Sans arène (relecture en échec ou introuvable), « Réessayer » ou « Retour aux batailles ».
  useEffect(() => {
    if (!view) {
      // Arène ou échec devenus introuvables sous le focus, ou cible posée par « Réessayer » : « Retour aux batailles » ou « Réessayer ».
      const lost = missing && shown.current !== null && shown.current !== 'missing'
      // Repère : l'arène qui revient après un échec (poll) est un écran changé.
      if (failed || missing) shown.current = missing ? 'missing' : 'failed'
      if ((refocus.current || lost) && (failed || missing) && document.activeElement === document.body) {
        refocus.current = null
        ;(missing ? back : retryButton).current?.focus()
      }
      return
    }
    const changed = shown.current !== null && shown.current !== view
    shown.current = view
    const r = refocus.current
    const mine = r && (r.view === null || r.view === view)
    if (mine) refocus.current = null
    const t = mine ? r.t : changed ? 'first' : null
    if (!t || document.activeElement !== document.body) return
    ;((t === 'head' ? null : root.current?.querySelector<HTMLElement>(`[data-${t}]`)) ?? head.current)?.focus()
  })

  // Une écriture : la bataille rendue est appliquée (hold : les lectures parties avant sont jetées), `done` en tire la cible du focus et ce
  // qui doit paraître dans le même rendu. Refus : l'alerte, puis la bataille relue ; issue inconnue : l'incertitude, la clé gardée, puis relue.
  // Le compteur Bataille de la barre (useShop) est relu après chaque action.
  async function act(action: Action, payload: object, intent: string, done: (r: Reply) => Target) {
    if (inflight.current) return
    // Avant tout await : l'incertitude s'attache à l'écran du départ, jamais à une relecture faite pendant la requête.
    const at = shown.current
    inflight.current = true
    flying.current = intent
    setBusy(true)
    setError(null)
    try {
      const r = await apiOnce<Reply | null>(keys.current, intent, `/api/battles/${id}`, { method: 'PATCH', body: JSON.stringify({ action, ...payload }) })
      // 2xx illisible : apiOnce a gardé la clé, l'issue est inconnue.
      if (!readable(r)) throw new Error('Réponse illisible')
      gen.current++
      const t = done(r)
      refocus.current = { t, view: t === 'verdict' ? 'answered' : me ? screenOf(r.battle, me) : null }
      setDetail(r)
    } catch (e) {
      flying.current = null
      if (unsure(e)) {
        setError({ text: userMessage(e, ARENA_UNSURE), at })
        await read()
      } else {
        // Refus : la bataille relue, l'alerte attachée à l'écran qu'elle montre (sinon à celui du départ).
        const text = userMessage(e, 'L\'action n\'a pas abouti.')
        const fresh = await read()
        setError({ text, at: answered ? 'answered' : fresh && me ? screenOf(fresh, me) : at })
      }
    } finally {
      flying.current = null
      inflight.current = false
      setBusy(false)
      void reload()
    }
  }

  function attack(card: string) {
    if (inflight.current) return
    // Une seule attaque vaut : la clé gardée d'une autre carte (issue inconnue) rejouerait sa réponse stockée (DG:629).
    for (const k of keys.current.keys()) if (k.startsWith(`submit_attack:${id}:`) && k !== `submit_attack:${id}:${card}`) keys.current.delete(k)
    void act('submit_attack', { attack_card_id: card }, `submit_attack:${id}:${card}`, () => 'line')
  }

  // Le texte de la bonne réponse est lu dans les options de la question affichée à l'envoi : après la dernière, pendingAttack est nul ; le
  // tour clos (son bilan) est le dernier du journal rendu, la phrase source vient avec lui (2430). La justesse des réponses précédentes est
  // prise à l'envoi (la relecture d'après le tour clos n'en a plus).
  const answer = (q: Question, choice: string, k: number, n: number, pa: PendingAttack, results: (boolean | undefined)[]) =>
    void act('submit_single_answer', { questionId: q.id, answerId: choice }, `submit_single_answer:${id}:${q.id}`, (r) => {
      const rightId = r.correct_answer_id ?? ''
      const right = q.options.find((o) => o.id === rightId)?.text ?? ''
      const correct = r.correct === true
      const turn = r.last_turn ? r.battle.game_state?.turnHistory.at(-1) ?? null : null
      // Réponse enregistrée ailleurs (autre onglet, rejeu) qui contredit le choix affiché : aucune radio cochée plutôt qu'un choix démenti.
      setAnswered({ question: q, k, n, attack: pa, results, verdict: { choice: (choice === rightId) === correct ? choice : null, correct, rightId, right,
        turn, evidence: r.evidence ?? null } })
      return 'verdict'
    })

  function forfeit() {
    setConfirm(null)
    // Pendant le retour d'une réponse aussi : l'écran de fin le remplace. La phase annoncée par la modale voyage avec la requête : changée
    // entre-temps (second deck adverse avant le poll), le serveur refuse (409) et la bataille est relue.
    void act('forfeit', { expect: confirm }, `forfeit:${id}`, () => {
      setAnswered(null)
      return 'first'
    })
  }

  // « Revanche » (E13) : un nouveau défi au même ami, par POST /api/battles comme au lobby (compte dans le quota du jour) ; 409 : la
  // bataille déjà ouverte avec lui ; refus (429 compris) ou issue inconnue : l'alerte sous l'écran de fin.
  async function rematch(friend: { id: string; username: string }) {
    if (inflight.current) return
    const at = shown.current
    inflight.current = true
    setBusy(true)
    setError(null)
    try {
      // onScreen lu après la réponse : une réponse tardive n'emmène pas ailleurs un joueur parti entre-temps.
      afterChallenge(router, await challengeFriend(keys.current, friend.id), friend.username, onScreen.current)
    } catch (e) {
      setError({ text: userMessage(e, unsure(e) ? UNSURE : 'L\'action n\'a pas abouti.'), at })
    } finally {
      inflight.current = false
      setBusy(false)
      void reload()
    }
  }

  function retry() {
    refocus.current = { t: 'head', view: null }
    setFailed(false)
    if (me === null) {
      setMe(undefined)
      void readMe()
    }
    void read()
  }

  const ready = (detail && me) || failed || missing || me === null
  if (missing) {
    return (
      <div data-ready="" className="card-frame mx-auto flex max-w-md flex-col items-center gap-3 p-6 text-center">
        <h1 className="text-xl font-bold">Bataille introuvable</h1>
        <Link ref={back} href="/battle" className={link}>Retour aux batailles</Link>
      </div>
    )
  }
  if (!b || !me) {
    return (
      <div data-ready={ready ? '' : undefined}>
        {failed || me === null ? <LoadError ref={retryButton} onRetry={retry} /> : <Loading label="Chargement de la bataille" />}
      </div>
    )
  }

  const g = b.game_state
  const reward = detail?.reward ?? null
  const pa = g?.phase === 'quiz' ? g.pendingAttack : null
  const [mine, theirs] = sides(b, me)
  // « Continuer » après un retour : l'écran relu, sa ligne d'état focalisée.
  const next = () => {
    refocus.current = { t: 'line', view: screenOf(b, me) }
    setAnswered(null)
  }
  const revenge = () => void rematch(theirs)
  const choosing = b.status === 'deck_selection' || b.status === 'generating_quizzes'
  const playing = b.status === 'active' || b.status === 'completed'
  const myMove = (choosing && !g?.players[me]) || (b.status === 'active' && (pa ? pa.defenderId === me : g?.currentTurnUserId === me))
  const quitting = choosing || b.status === 'active'
  // Ce qu'un abandon ferait maintenant : la confirmation ouverte sur une autre phase se ferme (le focus revient à « Abandonner »).
  const stake = choosing ? 'cancel' : b.status === 'active' ? 'lose' : null
  // Règles lues avec la bataille (rules du détail, 2430) : coût d'une erreur, aide, déroulé ; sans elles (réponse d'avant 2430), rien de
  // tout cela. Défis du jour (note de « Revanche ») : le plafond de la boutique de la coquille, Pro ou non, comme battle_quota.
  const rules = detail?.rules ?? null
  const limit = shop ? shop.rules.battle_quota[isPro(shop.me) ? 'pro' : 'free'] : null
  const n = rules?.questions ?? null
  // Justesse de mes réponses à l'attaque en cours (my_answers, 2430), dans l'ordre de ses questions.
  const results = (p: PendingAttack) => p.questions.map((q) => detail?.my_answers?.find((x) => x.question_id === q.id)?.correct)
  const cost = (atk: number) => (n ? errorCost(atk, n, '−') : null)
  const cardOf = (p: PendingAttack) => g?.players[p.attackerUserId]?.cards.find((x) => x.id === p.attackCardId) ?? null
  const nameOf = (u: string) => (u === b.challenger_id ? b.challenger : b.opponent).username
  const turnLine = (t: Turn) => {
    const card = g?.players[t.attackerUserId]?.cards.find((c) => c.id === t.attackCardId)?.wikipedia_title
    const start = `Tour ${formatInt(t.turnNumber)}\u00a0: ${nameOf(t.attackerUserId)} attaque${card ? ` avec ${card}` : ''}.`
    if (t.allCorrect) return `${start} Aucune erreur\u00a0: aucun dégât.`
    return `${start} ${formatInt(t.wrong)} ${t.wrong > 1 ? 'mauvaises réponses' : 'mauvaise réponse'} sur ${formatInt(t.total)}\u00a0: ${formatInt(t.damageDealt)} dégâts.`
  }
  const turn = formatInt(g?.turnNumber ?? 1)
  // Sous-titre de l'en-tête (M .phead-sub) : le tour et qui joue ; masqué au téléphone (le face-à-face le dit).
  const sub = b.status === 'completed' ? `Bataille terminée · ${formatInt(g?.turnHistory.length ?? 0)} tours`
    : choosing ? 'Choix des cartes'
      : b.status !== 'active' ? null
        : pa ? (pa.defenderId === me ? `Tour ${turn} · ${theirs.username} attaque, tu défends` : `Tour ${turn} · tu attaques, ${theirs.username} répond`)
          : g?.currentTurnUserId === me ? `Tour ${turn} · à toi d'attaquer` : `Tour ${turn} · ${theirs.username} choisit sa carte`

  // Écran du panneau principal et, s'il y en a une, la carte d'attaque à sa gauche.
  const screen = (): { main: ReactNode; side?: ReactNode } => {
    if (answered) {
      const card = cardOf(answered.attack)
      return {
        main: (
          <QuizForm key={answered.question.id} question={answered.question} k={answered.k} n={answered.n} busy={busy} verdict={answered.verdict}
            results={answered.results} by={nameOf(answered.attack.attackerUserId)} card={card} cost={card ? cost(card.atk) : null}
            onAnswer={() => {}} onContinue={next} />
        ),
      }
    }
    switch (b.status) {
      case 'pending':
        return {
          main: b.opponent_id === me ? (
            <>
              <p data-line="" tabIndex={-1} className={stateTitle}>{`${theirs.username} te défie.`}</p>
              {b.expires_at && (
                <p className="flex flex-wrap gap-x-2 text-sm">
                  <span className="text-[var(--color-foreground)]/70">Expire dans</span>
                  <Countdown endAt={b.expires_at} />
                </p>
              )}
              <div className="flex flex-wrap gap-3">
                <button type="button" aria-disabled={busy || undefined} onClick={() => void act('accept', {}, `accept:${id}`, () => 'head')} className={playSm}>
                  <Check aria-hidden="true" className="size-5 shrink-0" />
                  Accepter
                </button>
                <button type="button" aria-disabled={busy || undefined} onClick={() => void act('decline', {}, `decline:${id}`, () => 'head')} className={dangerLine}>
                  <CircleX aria-hidden="true" className="size-[18px] shrink-0" />
                  Refuser
                </button>
              </div>
            </>
          ) : (
            <>
              <p data-line="" tabIndex={-1} className={stateTitle}>{`En attente de la réponse de ${theirs.username}.`}</p>
              <button type="button" aria-disabled={busy || undefined} onClick={() => void act('withdraw_invite', {}, `withdraw_invite:${id}`, () => 'head')}
                className={`${line} self-start`}>
                <Send aria-hidden="true" className="size-[18px] shrink-0" />
                Retirer le défi
              </button>
            </>
          ),
        }
      case 'deck_selection':
      case 'generating_quizzes': {
        const p = g?.players[me]
        return {
          main: p ? (
            <>
              <p data-line="" tabIndex={-1} className={stateTitle}>{`Deck validé. En attente du deck de ${theirs.username}.`}</p>
              <ul aria-label="Ton deck" className="flex flex-wrap justify-center gap-3">
                {p.cards.map((c) => <li key={c.id}><Card card={toFace(c)} size="grid" /></li>)}
              </ul>
              <LiveNote />
            </>
          ) : (
            <DeckSlots against={theirs.username} busy={busy} onSubmit={(cards) => void act('submit_deck', { card_ids: cards }, `submit_deck:${id}`,
              (r) => (r.battle.status === 'active' ? 'first' : 'line'))} />
          ),
        }
      }
      case 'active': {
        const p = g?.players[me]
        if (!pa) {
          if (g?.currentTurnUserId !== me || !p) {
            return {
              main: (
                <>
                  <p data-line="" tabIndex={-1} className={stateTitle}>{`${theirs.username} choisit sa carte d'attaque.`}</p>
                  <LiveNote />
                </>
              ),
            }
          }
          const free = p.cards.filter((c) => !p.usedCardIds.includes(c.id))
          const pick = free.find((c) => c.id === aim) ?? free[0]
          return {
            side: pick && <AttackCard who="Tu attaques avec" by={mine} card={pick} against={theirs.username} cost={cost(pick.atk)} />,
            main: (
              <AttackChoice player={p} against={theirs.username} questions={n} cost={cost} views={detail?.views} selected={pick?.id ?? null}
                busy={busy} used={(c) => g?.turnHistory.find((t) => t.attackCardId === c)?.turnNumber} onSelect={setAim} onAttack={attack} />
            ),
          }
        }
        const q = pa.questions.find((x) => !pa.answered.includes(x.id))
        const card = cardOf(pa)
        if (pa.defenderId !== me || !q) {
          const [k, total] = [pa.answered.length, pa.questions.length]
          return {
            side: card && <AttackCard who="Tu attaques avec" by={mine} card={card} against={theirs.username} cost={cost(card.atk)} />,
            main: (
              <>
                {card && <QuizEyebrow title={card.wikipedia_title} />}
                <p data-line="" tabIndex={-1} className={stateTitle}>{`${theirs.username} répond aux questions\u00a0: ${formatInt(k)} / ${formatInt(total)}`}</p>
                <QuizSteps k={k + 1} n={total} verdict={null} />
                <p className={hint}>{`${theirs.username} répond à tes ${formatInt(total)} questions, une à la fois. Les dégâts tombent quand il a fini.`}</p>
                <LiveNote />
              </>
            ),
          }
        }
        const k = pa.answered.length + 1
        const done = results(pa)
        return {
          main: (
            <QuizForm key={q.id} question={q} k={k} n={pa.questions.length} busy={busy} verdict={null} results={done} by={theirs.username}
              card={card} cost={card ? cost(card.atk) : null} onAnswer={(choice) => answer(q, choice, k, pa.questions.length, pa, done)}
              onContinue={() => {}} />
          ),
        }
      }
      case 'completed': {
        const [p, o] = [g?.players[me], g?.players[theirs.id]]
        const won = b.winner_id === me
        return {
          main: p && o ? (
            <Result won={won} why={endReason(b, me)} theirs={theirs.username} me={p} them={o} reward={reward} guildPoints={g?.guildPoints ?? 0}
              limit={limit} busy={busy} onRematch={revenge} />
          ) : (
            <h2 data-line="" data-first="" tabIndex={-1} className={stateTitle}>{won ? 'Victoire\u202f!' : 'Défaite'}</h2>
          ),
        }
      }
      case 'cancelled': {
        // La cause (end_reason, 2430), en phrase : « Tu as refusé le défi. », « Pas de réponse sous 24 h. »…
        const why = rules && closedNote(b, me, rules.invite_ttl_h)
        return {
          main: (
            <>
              <p data-line="" tabIndex={-1} className={stateTitle}>Bataille annulée</p>
              {why && <p className={hint}>{`${why[0].toUpperCase()}${why.slice(1)}.`}</p>}
            </>
          ),
        }
      }
    }
    return { main: null }
  }

  const { main, side } = screen()
  const log = g && playing && <TurnLog lines={g.turnHistory.map((t) => ({ n: t.turnNumber, text: turnLine(t) }))} questions={n} />
  const ended = b.status === 'completed' && !answered
  return (
    <div ref={root} data-ready="" className="space-y-6">
      <div className="grid gap-1">
        <BackLink href="/battle">Retour aux batailles</BackLink>
        <PageHeader title={`Contre ${theirs.username}`} icon={entry.icon}>
          <div className="flex items-center gap-1">
            {rules && <HelpDialog title="La bataille"><BattleRules rules={rules} /></HelpDialog>}
            {quitting && (
              <button type="button" aria-haspopup="dialog" aria-disabled={busy || undefined} onClick={() => { if (!busy) setConfirm(stake) }}
                className={headerAction}>
                <Flag aria-hidden="true" className="size-5 shrink-0" />
                <span className="max-sm:sr-only">Abandonner</span>
              </button>
            )}
          </div>
        </PageHeader>
        {sub && <p className={`${hint} max-md:sr-only`}>{sub}</p>}
      </div>
      {/* L'arène, nommée « moi contre lui » (h2 lu, cible du focus quand l'écran change de bout en bout) ; l'anneau du focus l'entoure. */}
      <section aria-labelledby={`${uid}-arena`} className="space-y-6 rounded-2xl outline-offset-4 has-[>h2:focus-visible]:outline-2 has-[>h2:focus-visible]:outline-[var(--color-accent)]">
        <h2 ref={head} id={`${uid}-arena`} tabIndex={-1} className="sr-only">{`${mine.username} contre ${theirs.username}`}</h2>
        {g && playing && <div className="card-frame panel hud"><Versus battle={b} me={me} /></div>}
        <div className={`grid gap-6 ${side ? 'min-[1180px]:grid-cols-[300px_minmax(0,1fr)]' : ended ? 'min-[1180px]:grid-cols-2' : ''}`}>
          {side}
          <div className={`card-frame flex flex-col gap-4 p-4 md:p-6 ${choosing && !g?.players[me] ? 'max-sm:-mx-3 max-sm:px-3' : ''}`}>
            {/* Un écran changé est remonté : son contrôle focalisé disparaît, et le focus suit (effet plus haut), même à balise égale. */}
            <Fragment key={view}>{main}</Fragment>
            {error && error.at === view && <p role="alert" className="text-sm font-medium text-red-400">{error.text}</p>}
            {myMove && b.idle_at && (
              <p className={hint}>
                {`Sans action de ta part avant le ${formatDateTime(b.idle_at)}, ${choosing ? 'la bataille sera annulée' : 'tu perds la partie'}.`}
              </p>
            )}
          </div>
          {ended && log}
        </div>
        {!ended && log}
      </section>
      {confirm && confirm === stake && (
        <Modal onClose={() => setConfirm(null)} labelledBy={`${uid}-quit`} className="card-frame w-full max-w-md space-y-4 p-6 animate-fade-in-up">
          <h2 id={`${uid}-quit`} className="text-xl font-bold">{'Abandonner la bataille\u202f?'}</h2>
          <p>{confirm === 'cancel' ? 'La bataille sera annulée.' : 'Tu perdras la partie.'}</p>
          <div className="flex flex-wrap gap-3">
            <button type="button" aria-disabled={busy || undefined} onClick={() => { if (!busy) forfeit() }} className={danger}>Abandonner</button>
            <button type="button" onClick={() => setConfirm(null)} className={ghost}>Annuler</button>
          </div>
        </Modal>
      )}
    </div>
  )
}
