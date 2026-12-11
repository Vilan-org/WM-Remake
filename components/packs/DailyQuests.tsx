'use client'

import { Check, Clock, Gift, Target } from 'lucide-react'
import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { navEntry } from '@/components/shell/nav'
import { useShop } from '@/components/shop/ShopProvider'
import { Amount } from '@/components/ui/Amount'
import { Badge, RarityTag, TONES } from '@/components/ui/Badge'
import { Bar } from '@/components/ui/Bar'
import { ClaimButton } from '@/components/ui/ClaimButton'
import { useClockText } from '@/components/ui/Countdown'
import { claimRow, picAccent, pic } from '@/components/ui/panel'
import { ReadError } from '@/components/ui/Section'
import { toast } from '@/components/ui/toast'
import { api, apiOnce, calendarTz, UNSURE, unsure, userMessage } from '@/lib/api'
import { formatGain, formatHm, formatInt, plural } from '@/lib/format'
import { useRead } from '@/lib/reads'

// wm.quest_state (2440) : réponse de GET /api/quests et de POST /api/quests/claim.
type Quest = { id: string; target: number; reward: number; progress: number; claimed_at: string | null }
type State = { day: string; resets_at: string; quests: Quest[]; bonus: { reached: number; total: number; granted: boolean; claimed: boolean } }

// Titre d'un objectif (textes de la maquette à la cible de la config, accordés à une autre cible) ; les crochets ne comptent que ces trois-là.
export const QUEST_TITLES: Record<string, (n: number) => string> = {
  open: (n) => (n === 1 ? 'Ouvre un paquet' : `Ouvre ${formatInt(n)} paquets`),
  sr: (n) => (n === 1 ? 'Trouve une SR' : `Trouve ${formatInt(n)} SR`),
  win: (n) => (n === 1 ? 'Gagne une bataille' : `Gagne ${formatInt(n)} batailles`),
}
// Pastille d'un objectif (M .q-ic) : l'icône de sa page, ou le code SR sur la teinte de son palier.
const PUZZLE = navEntry('/pulls').icon
const SWORDS = navEntry('/battle').icon
const icon = (id: string) => (id === 'sr'
  ? <span aria-hidden="true" className={pic} style={{ backgroundColor: 'color-mix(in oklab, var(--color-rarity-sr) 12%, transparent)' }}><RarityTag code="SR" /></span>
  : <span aria-hidden="true" className={picAccent}>{id === 'open' ? <PUZZLE className="size-5" /> : <SWORDS className="size-5" />}</span>)

const isNum = (n: unknown) => typeof n === 'number'
// Compteur « n / cible » d'une ligne et du bonus (M .q-n).
const count = 'font-[family-name:var(--font-heading)] text-xs font-bold whitespace-nowrap text-[var(--color-foreground)]/70 tabular-nums'
// Un 2xx illisible est un échec (règle 12) : objectif inconnu de l'interface, nombres absents, remise à zéro illisible.
const readable = (r: State | null): r is State =>
  !!r && Array.isArray(r.quests) && r.quests.every((q) => Object.hasOwn(QUEST_TITLES, q?.id) && isNum(q.target) && isNum(q.progress) && isNum(q.reward))
  && !!r.bonus && isNum(r.bonus.reached) && isNum(r.bonus.total) && !Number.isNaN(Date.parse(r.resets_at))
const readQuests = () => api<State | null>('/api/quests', { headers: calendarTz() }).then((r) => (readable(r) ? r : null), () => null)

// Ligne du bonus (M .bonus) : le gras, puis la suite. Paquet posé dans « Paquets offerts » dès le troisième objectif atteint.
function bonusText({ quests, bonus }: State): [string, string] {
  if (!bonus.granted) return [`Termine les ${formatInt(bonus.total)} objectifs\u00a0:`, ' +1 paquet']
  if (!bonus.claimed) return ['Paquet bonus gagné\u00a0:', ' récupère-le dans «\u00a0Paquets offerts\u00a0».']
  return quests.every((q) => q.claimed_at) ? ['Objectifs du jour terminés\u00a0:', ' reviens demain pour les suivants.'] : ['Paquet bonus récupéré.', '']
}

// « Objectifs du jour » (M paquets.html .side, O2, écart E8) : en tête de la colonne de /pulls. Trois objectifs du jour du joueur (jauge,
// récompense, « Réclamer » une fois atteint, « Réclamé » ensuite), remise à zéro au minuit de son fuseau, bonus d'un paquet quand les trois
// sont atteints (réclamés ou non). Relu à chaque montage (useRead). Lecture en échec ou illisible : message et « Réessayer » ; onRetried :
// le parent reprend le focus. Réclamation : une à la fois (garde synchrone), clé gardée tant que l'issue est inconnue (apiOnce), l'état
// relu rendu par le serveur ; le solde de la coquille est relu. Refus : le message, puis la relecture.
export function DailyQuests({ onRetried }: { onRetried: () => void }) {
  const id = useId()
  const { reload: reloadShop } = useShop()
  const { data: state, failed, retry, reload, setData } = useRead(readQuests, onRetried)
  const [busy, setBusy] = useState(false)
  // Alerte d'une réclamation, montrée tant que le jour lu est le sien : elle tombe avec les objectifs de la veille.
  const [error, setError] = useState<{ text: string; day?: string } | null>(null)
  const inflight = useRef(false)
  const keys = useRef(new Map<string, string>())
  const head = useRef<HTMLHeadingElement>(null)
  const root = useRef<HTMLElement>(null)
  // Cible du focus après la réclamation : « Réclamé » de sa ligne, le titre du panneau si elle n'y est plus.
  const focusTo = useRef<string | null>(null)
  const resetsAt = state?.resets_at
  const left = useClockText((now) => (resetsAt ? formatHm(Date.parse(resetsAt) - now) : null), null)
  const over = !!resetsAt && left === formatHm(0)

  // Minuit passé : les objectifs du jour suivant. Relu chaque minute tant que la réponse garde la même remise à zéro (horloge de la base en
  // retard sur celle de Next) ; la suivante en porte une autre et arrête la relecture.
  const onMidnight = useEffectEvent(reload)
  useEffect(() => {
    if (!over) return
    onMidnight()
    const t = setInterval(onMidnight, 60_000)
    return () => clearInterval(t)
  }, [over, resetsAt])

  // Après le rendu qui suit une réclamation (état relu, ou lecture en échec qui remplace la liste) : le focus tombé sur body va à
  // « Réclamé » de la ligne, ou au titre si elle n'est plus là ; resté ailleurs (bouton encore là), il n'y a rien à rendre.
  useEffect(() => {
    const q = focusTo.current
    if (!q) return
    focusTo.current = null
    if (document.activeElement !== document.body && document.activeElement !== null) return
    ;(root.current?.querySelector<HTMLElement>(`[data-claimed="${q}"]`) ?? head.current)?.focus()
  }, [state, failed])

  async function claim(q: Quest) {
    if (inflight.current) return
    inflight.current = true
    setBusy(true)
    setError(null)
    const title = QUEST_TITLES[q.id](q.target)
    try {
      // Intention du jour : une clé gardée (issue inconnue) ne rejoue jamais la réclamation d'hier.
      const r = await apiOnce<State | null>(keys.current, `${state?.day}:${q.id}`, '/api/quests/claim', { method: 'POST', headers: calendarTz(), body: JSON.stringify({ quest: q.id }) })
      focusTo.current = q.id
      if (!readable(r)) {
        setError({ text: UNSURE, day: state?.day })
        reload()
        return
      }
      setData(r)
      toast(formatGain(title, q.reward))
    } catch (e) {
      setError({ text: userMessage(e, unsure(e) ? UNSURE : 'La récompense n\'a pas pu être réclamée, réessaie.'), day: state?.day })
      // Refus net (déjà réclamée ailleurs, minuit passé, saut de fuseau) : la relecture montre l'état ; issue incertaine : elle dit si la
      // réclamation a eu lieu.
      focusTo.current = q.id
      reload()
    } finally {
      inflight.current = false
      setBusy(false)
      void reloadShop()
    }
  }

  const [strong, rest] = state ? bonusText(state) : ['', '']
  return (
    <section ref={root} aria-labelledby={id} data-ready={state || failed ? '' : undefined} aria-busy={!state && !failed} className="card-frame panel">
      <div className="panel-h">
        <h2 id={id} ref={head} tabIndex={-1} className="outline-none">
          <Target aria-hidden="true" />
          Objectifs du jour
        </h2>
        {state && left && (
          <small className="inline-flex items-center gap-1.5 tabular-nums">
            <Clock aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="sr-only">Nouveaux objectifs dans </span>
            {left}
          </small>
        )}
      </div>
      {failed ? (
        <ReadError onRetry={retry}>Tes objectifs du jour n&apos;ont pas pu être lus.</ReadError>
      ) : state && (
        <>
          <ul className="grid gap-2.5">
            {state.quests.map((q) => {
              const title = QUEST_TITLES[q.id](q.target)
              const due = q.progress >= q.target && !q.claimed_at
              return (
                <li
                  key={q.id}
                  className={`grid grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-2.5 rounded-[14px] px-2.5 py-3 ${due ? claimRow : 'bg-[var(--color-surface-light)]'}`}
                >
                  {icon(q.id)}
                  <div className="min-w-0">
                    <h3 id={`${id}-${q.id}`} className="mb-1.5 text-sm leading-tight font-semibold">{title}</h3>
                    <div className="flex items-center gap-2">
                      <Bar p={q.progress / q.target} className="h-1.5 flex-1" track="bg-black/40" />
                      <span className={count}>
                        {`${formatInt(q.progress)} / ${formatInt(q.target)}`}
                      </span>
                    </div>
                  </div>
                  {q.claimed_at ? (
                    <Badge tone="accent" data-claimed={q.id} tabIndex={-1}>
                      <Check aria-hidden="true" />
                      Réclamé
                    </Badge>
                  ) : due ? (
                    <ClaimButton n={q.reward} busy={busy} aria-describedby={`${id}-${q.id}`} onClick={() => void claim(q)} />
                  ) : (
                    <span className={`inline-flex h-[30px] items-center rounded-full pr-2.5 pl-1.5 ${TONES.gold}`}><Amount n={q.reward} size="sm" plus /></span>
                  )}
                </li>
              )
            })}
          </ul>
          <div className="mt-3.5 flex items-center gap-3 border-t border-[var(--color-border)] pt-3.5">
            <span aria-hidden="true" className={`${pic} ${TONES.gold}`}><Gift className="size-5" /></span>
            <div className="min-w-0 flex-1">
              <p className="mb-[7px] text-[13px] text-[var(--color-foreground)]/70">
                <b className="font-semibold text-[var(--color-foreground)]">{strong}</b>
                {rest}
              </p>
              <span aria-hidden="true" className="flex gap-1">
                {state.quests.map((q, k) => (
                  <i key={q.id} className={`h-1.5 flex-1 rounded-full ${k < state.bonus.reached ? 'bg-[var(--color-coin)]' : 'bg-[var(--color-surface-light)]'}`} />
                ))}
              </span>
            </div>
            <span aria-hidden="true" className={count}>
              {`${formatInt(state.bonus.reached)} / ${formatInt(state.bonus.total)}`}
            </span>
            <span className="sr-only">{`${formatInt(state.bonus.reached)} ${plural(state.bonus.reached, 'objectif')} ${plural(state.bonus.reached, 'atteint')} sur ${formatInt(state.bonus.total)}`}</span>
          </div>
          <span role="status" className="sr-only">{busy ? 'Réclamation de la récompense…' : ''}</span>
        </>
      )}
      {error && error.day === state?.day && <p role="alert" className="mt-3 text-sm font-medium text-red-400">{error.text}</p>}
    </section>
  )
}
