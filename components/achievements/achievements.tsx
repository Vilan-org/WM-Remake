'use client'

import { Check, Sparkles, Trophy, type LucideIcon } from 'lucide-react'
import { useEffect, useEffectEvent, useRef, useState, type ComponentProps, type ReactNode, type RefObject } from 'react'
import { navEntry } from '@/components/shell/nav'
import { useShop } from '@/components/shop/ShopProvider'
import { Amount } from '@/components/ui/Amount'
import { Badge } from '@/components/ui/Badge'
import { Gauge } from '@/components/ui/Bar'
import { ClaimButton } from '@/components/ui/ClaimButton'
import { claimRow, pic } from '@/components/ui/panel'
import { toast } from '@/components/ui/toast'
import { checkAchievements } from '@/lib/achievements-check'
import { api, apiOnce, UNSURE, unsure, userMessage } from '@/lib/api'
import { formatGain, formatShortDate, frenchSpaces } from '@/lib/format'
import { createBrowserSupabase } from '@/lib/supabase/browser'

export type Ach = { id: string; title: string; description: string; wikibidous_reward: number; category: string; sort_order: number }
// Mes succès : réclamé le (date ISO), ou null s'il est atteint et pas encore réclamé.
export type Mine = Map<string, string | null>
// Progression vers le seuil de chaque succès, par id (GET /api/achievements/progress, wm.achievements_progress, 2470) : valeur bornée au seuil.
export type Progress = Record<string, { value: number; threshold: number }>
type Alert = { text: string; base: string | null | undefined }

// Un 2xx illisible est un échec (règle 12) : chaque entrée a sa valeur et son seuil.
const progressOf = (r: { progress?: unknown } | null): Progress | null => {
  const p = r?.progress
  return p && typeof p === 'object' && !Array.isArray(p)
    && Object.values(p).every((v: Progress[string] | null) => typeof v?.value === 'number' && typeof v.threshold === 'number') ? p as Progress : null
}
export const readAchievementsProgress = () => api<{ progress?: unknown } | null>('/api/achievements/progress').then(progressOf, () => null)

const isAch = (r: unknown): r is Ach => !!r && typeof r === 'object' && typeof (r as Ach).id === 'string' && typeof (r as Ach).title === 'string'
  && typeof (r as Ach).category === 'string' && typeof (r as Ach).wikibidous_reward === 'number'

// Icône d'une catégorie (M SUCC_IC) : celle de sa page dans la navigation ; le trophée pour une catégorie inconnue.
const ICONS: Record<string, LucideIcon> = {
  'Cartes et rareté': Sparkles,
  Collection: navEntry('/collection').icon,
  Combat: navEntry('/battle').icon,
  Échanges: navEntry('/trades').icon,
  Enchères: navEntry('/marketplace').icon,
}
export const iconOf = (a: Pick<Ach, 'category'>) => ICONS[a.category] ?? Trophy

// Catalogue (data) et mes succès lus sous RLS, check discret, réclamation une fois : /achievements et les succès récents de /profile.
// Relu à chaque affichage (Activity compris). Focus après le rendu qui suit : `head` (« Réessayer » disparu) ou la cible
// [data-claimed="<id>"] de la ligne réclamée, dans `root` (`head` si elle n'y est plus), quand il est tombé sur body.
export function useAchievements({ root, head }: { root: RefObject<HTMLElement | null>; head: RefObject<HTMLElement | null> }) {
  const { reload } = useShop()
  const [list, setList] = useState<Ach[] | null>(null)
  const [mine, setMine] = useState<Mine | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [alerts, setAlerts] = useState<Record<string, Alert>>({})
  const mineRef = useRef<Mine | null>(null)
  const listRef = useRef<Ach[] | null>(null)
  const inflight = useRef(false)
  const keys = useRef(new Map<string, string>())
  const gen = useRef(0)
  const applied = useRef(0)
  const focusTo = useRef<'head' | { claimed: string } | null>(null)

  const applyMine = (m: Mine) => {
    mineRef.current = m
    setMine(m)
    // L'alerte d'une ligne tombe quand la ligne change.
    setAlerts((a) => {
      const keep = Object.entries(a).filter(([k, v]) => v.base === undefined || m.get(k) === v.base)
      return keep.length === Object.keys(a).length ? a : Object.fromEntries(keep)
    })
    // Clé de réclamation oubliée quand la ligne relue est réclamée.
    for (const [k, v] of m) if (v) keys.current.delete(`claim:${k}`)
  }
  const readMine = async (): Promise<Mine | null> => {
    const g = ++gen.current
    const sb = createBrowserSupabase()
    const { data: s } = await sb.auth.getSession()
    const me = s.session?.user.id
    if (!me) return null
    const { data, error } = await sb.from('user_achievements').select('achievement_id,claimed_at').eq('user_id', me)
    if (error || !Array.isArray(data)) return null
    // Une lecture partie avant la dernière appliquée est jetée.
    if (g < applied.current) return mineRef.current
    applied.current = g
    const m: Mine = new Map(data.map((r: { achievement_id: string; claimed_at: string | null }) => [r.achievement_id, r.claimed_at]))
    applyMine(m)
    return m
  }
  const readAll = (): Promise<void> => Promise.all([createBrowserSupabase().from('achievements').select('*').order('sort_order'), readMine()]).then(finish)
  const finish = async ([{ data, error }, m]: [{ data: unknown; error: unknown }, Mine | null]) => {
    const rows = !error && Array.isArray(data) && data.every(isAch) ? (data as Ach[]) : null
    if (rows) { listRef.current = rows; setList(rows) }
    if (!rows || !m) { if (!listRef.current || !mineRef.current) setFailed(true); return }
    setFailed(false)
    // Un check par 5 min et par onglet, partagé avec la coquille (AchievementsSync) : relu ici même quand l'envoi vient d'elle.
    const n = await checkAchievements()
    if (n !== null && n > 0) await readMine()
  }
  const onShow = useEffectEvent(() => void readAll())
  useEffect(() => onShow(), [])

  useEffect(() => {
    const t = focusTo.current
    if (!t || document.activeElement !== document.body && document.activeElement !== null) return
    // La ligne réclamée peut quitter la liste (succès récents : quatre à réclamer restent devant elle) : le titre du bloc.
    const el = (t !== 'head' && root.current?.querySelector<HTMLElement>(`[data-claimed="${t.claimed}"]`)) || head.current
    if (!el) return
    focusTo.current = null
    el.focus()
  }, [mine, list, failed, head, root])

  const retry = () => {
    focusTo.current = 'head'
    setFailed(false)
    void readAll()
  }

  async function claim(a: Ach) {
    if (inflight.current) return
    inflight.current = true
    setBusy(true)
    setAlerts((x) => Object.fromEntries(Object.entries(x).filter(([k]) => k !== a.id)))
    const refuse = async (text: string) => {
      setAlerts((x) => ({ ...x, [a.id]: { text, base: undefined } }))
      await readMine()
      // L'alerte tombera au prochain changement de la ligne, pas à la relecture qui suit son refus.
      setAlerts((x) => (x[a.id] ? { ...x, [a.id]: { text, base: mineRef.current?.get(a.id) } } : x))
    }
    try {
      const r = await apiOnce<{ ok?: boolean } | null>(keys.current, `claim:${a.id}`, '/api/achievements/claim', {
        method: 'POST', body: JSON.stringify({ achievement_id: a.id }),
      })
      if (!r) return await refuse(UNSURE)
      focusTo.current = { claimed: a.id }
      toast(formatGain(frenchSpaces(a.title), a.wikibidous_reward))
      await readMine()
    } catch (e) {
      await refuse(unsure(e) ? UNSURE : userMessage(e, 'L\'action n\'a pas abouti.'))
    } finally {
      inflight.current = false
      setBusy(false)
      // Compteur Succès de la coquille (wm.nav_state) relu, quelle que soit l'issue : une réclamation incertaine a pu avoir lieu.
      void reload()
    }
  }

  // État d'un succès : réclamé le (date), atteint (null) ou pas encore atteint (undefined).
  const stateOf = (a: Ach): string | null | undefined => (mine?.has(a.id) ? mine.get(a.id) ?? null : undefined)

  return { list, mine, failed, busy, alerts, claim, retry, stateOf }
}

// Médaillon d'un succès (M .med) : l'icône de sa catégorie ; émeraude vive à réclamer, pâle et coché une fois réclamé. Décoratif.
// compact (M .succ.compact .med, succès récents du profil) : la pastille de 40 px (pic).
const MED = {
  locked: 'bg-[var(--color-surface-light)] text-[var(--color-foreground)]/60 inset-ring inset-ring-[var(--color-border)]',
  go: 'bg-[var(--color-accent)]/16 text-[var(--color-accent-light)] inset-ring inset-ring-[var(--color-accent)]/60',
  done: 'bg-[var(--color-accent)]/10 text-[var(--color-accent-light)] inset-ring inset-ring-[var(--color-accent)]/30',
}

export function Medal({ icon: I, look, compact = false }: { icon: LucideIcon; look: keyof typeof MED; compact?: boolean }) {
  return (
    <span aria-hidden="true" className={`relative ${compact ? pic : 'grid size-11 shrink-0 place-items-center rounded-[14px]'} ${MED[look]}`}>
      <I className="size-[22px]" />
      {look === 'done' && (
        <span className="absolute -right-[5px] -bottom-[5px] grid size-5 place-items-center rounded-full bg-[var(--color-accent)] text-[var(--color-accent-foreground)] ring-2 ring-[var(--color-surface)]">
          <Check className="size-3" strokeWidth={3.4} />
        </span>
      )}
    </span>
  )
}

// Titre (h3, attributs `heading`) et but d'un succès, typographie à l'affichage (V11) : la ligne d'AchievementRow et celle des succès récents
// d'un autre (components/profile/parts.tsx). note : la fin du but (date, état dit aux lecteurs d'écran) ; children : sous le but (jauge).
export function AchievementText({ a, compact = false, heading, note, children }: {
  a: Pick<Ach, 'title' | 'description'>
  compact?: boolean
  heading?: ComponentProps<'h3'> & { 'data-claimed'?: string }
  note?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="min-w-0">
      <h3 {...heading} className={`${compact ? 'text-sm' : 'text-[15px]'} leading-tight font-bold wrap-anywhere outline-none`}>
        {frenchSpaces(a.title)}
      </h3>
      <p className={`mt-0.5 ${compact ? 'text-[12.5px]' : 'text-[13px]'} text-[var(--color-foreground)]/70 wrap-anywhere`}>
        {frenchSpaces(a.description)}
        {note}
      </p>
      {children}
    </div>
  )
}

// Ligne d'un succès (M .succ) : médaillon, titre (h3, id `titleId` qui décrit « Réclamer ») et but, puis l'état : « Pas encore atteint »,
// « Réclamer » ou « Réclamé le … » et le gain éteint. compact (M .succ.compact, succès récents du profil) : plus serrée, le réclamé sans
// sa date (dite aux lecteurs d'écran) ; son titre devient la cible du focus après la réclamation. progress (/achievements) : la jauge
// « valeur / seuil » sous le but d'un succès pas encore atteint (M .succ .prog).
export function AchievementRow({ a, state, alert, busy, onClaim, titleId, compact = false, progress }: {
  a: Ach
  state: string | null | undefined
  alert?: string
  busy: boolean
  onClaim: () => void
  titleId: string
  compact?: boolean
  progress?: Progress[string]
}) {
  const due = state === null
  const done = !!state
  // Au téléphone, l'état passe sous le texte ; la ligne compacte (M .succ.compact) le garde à droite.
  const side = compact ? '' : due
    ? 'max-md:col-[2/-1] max-md:mt-1 max-md:justify-items-stretch'
    : 'max-sm:col-[2/-1] max-sm:flex max-sm:flex-wrap max-sm:items-center max-sm:gap-x-2.5'
  return (
    <li
      className={`card-frame grid ${compact ? 'grid-cols-[40px_minmax(0,1fr)_auto] gap-x-3 gap-y-0.5' : 'grid-cols-[44px_minmax(0,1fr)_auto] gap-x-3.5 gap-y-1'} items-center border-0 ${due
        ? `-mx-2 my-1 rounded-[14px] border-t-transparent ${claimRow} ${compact ? 'px-2 py-2.5' : 'p-3'} [&+li]:border-t-transparent`
        : `rounded-none bg-transparent ${compact ? 'px-0.5 py-2.5' : 'px-1 py-3'}`}`}
    >
      <Medal icon={iconOf(a)} look={state === undefined ? 'locked' : due ? 'go' : 'done'} compact={compact} />
      <AchievementText
        a={a}
        compact={compact}
        heading={{ id: titleId, 'data-claimed': compact && done ? a.id : undefined, tabIndex: compact && done ? -1 : undefined }}
        note={compact && done && <span className="sr-only"> · réclamé</span>}
      >
        {state === undefined && progress && <Gauge n={progress.value} of={progress.threshold} className="mt-2 max-w-60" />}
      </AchievementText>
      <div className={`grid justify-items-end gap-1 ${side}`}>
        {state === undefined ? (
          <>
            <Badge tone="muted">Pas encore atteint</Badge>
            <Amount n={a.wikibidous_reward} plus />
          </>
        ) : due ? (
          <ClaimButton n={a.wikibidous_reward} busy={busy} data-claim={a.id} aria-describedby={titleId} onClick={onClaim} />
        ) : (
          <>
            {!compact && (
              <Badge tone="accent" data-claimed={a.id} tabIndex={-1}>
                <Check aria-hidden="true" />
                {`Réclamé le ${formatShortDate(state)}`}
              </Badge>
            )}
            {/* Gain déjà touché : la pièce s'éteint (M .succ.fait). */}
            <span className="[&_svg]:text-[var(--color-foreground)]/45"><Amount n={a.wikibidous_reward} plus /></span>
          </>
        )}
      </div>
      {alert && <p role="alert" className="col-span-full text-sm font-medium text-red-400">{alert}</p>}
    </li>
  )
}
