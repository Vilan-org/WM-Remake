'use client'

import { Check, ChevronDown, Sparkles, Trophy, type LucideIcon } from 'lucide-react'
import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { PageHeader } from '@/components/shell/PageHeader'
import { navEntry } from '@/components/shell/nav'
import { useShop } from '@/components/shop/ShopProvider'
import { Amount } from '@/components/ui/Amount'
import { Badge } from '@/components/ui/Badge'
import { Bar } from '@/components/ui/Bar'
import { claim as claimLook, link } from '@/components/ui/button'
import { LoadError } from '@/components/ui/LoadError'
import { Loading } from '@/components/ui/Loading'
import { bandeau } from '@/components/ui/panel'
import { toast } from '@/components/ui/toast'
import { checkAchievements } from '@/lib/achievements-check'
import { apiOnce, UNSURE, unsure, userMessage } from '@/lib/api'
import { formatInt, formatShortDate, formatW, frenchSpaces, wikibidous } from '@/lib/format'
import { createBrowserSupabase } from '@/lib/supabase/browser'

const entry = navEntry('/achievements')

type Ach = { id: string; title: string; description: string; wikibidous_reward: number; category: string; sort_order: number }
type Mine = Map<string, string | null>
type Alert = { text: string; base: string | null | undefined }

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
const iconOf = (a: Ach) => ICONS[a.category] ?? Trophy

// /achievements : catalogue (data, groupé par catégorie) et succès du joueur lus sous RLS ; check discret, réclamation une fois.
// Au dessin de M (succes) : bandeau bilan (sans titre, nommé), un panneau par catégorie en colonnes CSS (le DOM garde l'ordre des
// catégories), une ligne par succès. Barres de progression : Task 23 (O7).
export function AchievementsClient() {
  const id = useId()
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
  // Cible du focus après le rendu qui suit : le h1 (« Réessayer ») ou la mention « Réclamé le … » d'une ligne.
  const focusTo = useRef<'h1' | { claimed: string } | null>(null)
  const h1 = useRef<HTMLHeadingElement>(null)
  const root = useRef<HTMLDivElement>(null)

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
    const el = t === 'h1' ? h1.current : root.current?.querySelector<HTMLElement>(`[data-claimed="${t.claimed}"]`)
    if (!el) return
    focusTo.current = null
    el.focus()
  }, [mine, list, failed])

  const retry = () => {
    focusTo.current = 'h1'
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
      toast(`${frenchSpaces(a.title)}\u00a0: +${formatInt(a.wikibidous_reward)} ${wikibidous(a.wikibidous_reward)}`)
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

  // « Voir le succès » : le focus va au « Réclamer » du premier succès atteint (focus() le fait défiler jusqu'à l'écran).
  const showClaim = (a: Ach) => root.current?.querySelector<HTMLElement>(`[data-claim="${a.id}"]`)?.focus()

  const ready = (list && mine) || failed
  const unlocked = list && mine ? list.filter((a) => mine.has(a.id)).length : 0
  const waiting = list && mine ? list.filter((a) => mine.get(a.id) === null) : []
  const gained = list && mine ? list.reduce((t, a) => t + (mine.get(a.id) ? a.wikibidous_reward : 0), 0) : 0
  const go = waiting[0]
  // Catégories dans l'ordre du premier sort_order de chacune (la lecture est déjà triée).
  const groups = new Map<string, Ach[]>()
  for (const a of list ?? []) groups.set(a.category, [...(groups.get(a.category) ?? []), a])

  return (
    <div ref={root} data-ready={ready ? '' : undefined} className="space-y-6 max-md:space-y-4">
      <PageHeader ref={h1} title={entry.title} icon={entry.icon} />

      {!list || !mine ? (
        failed ? <LoadError onRetry={retry} /> : <Loading label="Chargement des succès" />
      ) : (
        <>
          {/* Bandeau bilan (M .bilan, gabarit du bandeau de la Collection) : nommé sans titre, les h2 sont les catégories. Textes de l'app
              gardés (J4) : « n / total succès débloqués », « k à réclamer ». */}
          <section
            aria-label="Ton bilan"
            className={`${bandeau} grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] gap-x-4 md:gap-x-7 min-[1180px]:grid-cols-[minmax(0,1.1fr)_auto_minmax(0,1.25fr)]`}
          >
            <div className="min-w-0">
              <p className="text-[15px] font-semibold text-[var(--color-foreground)]/80">
                <b className="big mr-1 font-[family-name:var(--font-heading)] text-[var(--color-foreground)]">{formatInt(unlocked)}</b>{' '}
                {`/ ${formatInt(list.length)} succès débloqués`}
              </p>
              <Bar p={unlocked / Math.max(1, list.length)} className="mt-3 h-2" />
            </div>
            <div className="grid min-w-0 gap-2 border-l border-[var(--color-border)] pl-4 md:pl-7">
              <Amount n={gained} size="lg" />
              <p className="text-[13px] text-[var(--color-foreground)]/70">gagnés avec tes succès</p>
            </div>
            {go && (
              <div className="col-span-full flex flex-wrap items-center gap-x-3.5 border-t border-[var(--color-border)] pt-3.5 min-[1180px]:col-span-1 min-[1180px]:border-t-0 min-[1180px]:border-l min-[1180px]:pt-0 min-[1180px]:pl-7">
                <Medal icon={iconOf(go)} look="go" />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <b className="font-[family-name:var(--font-heading)] text-[15px] leading-tight wrap-anywhere">{`${frenchSpaces(go.title)} est atteint`}</b>
                    <Badge tone="gold">{`${formatInt(waiting.length)} à réclamer`}</Badge>
                  </p>
                  <p className="mt-0.5 text-[13px] text-[var(--color-foreground)]/70 wrap-anywhere">{`${frenchSpaces(go.description)} ${formatW(go.wikibidous_reward)} t'attendent.`}</p>
                </div>
                <button type="button" onClick={() => showClaim(go)} className={`${link} gap-1 max-md:basis-full max-md:pl-[58px]`}>
                  Voir le succès
                  <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
                </button>
              </div>
            )}
          </section>

          {/* Deux colonnes dès 900 px (M .cats), en colonnes CSS : le DOM et la lecture gardent l'ordre des catégories. */}
          <div className="gap-5 min-[900px]:columns-2">
            {[...groups].map(([category, items], i) => {
              const CatIcon = iconOf(items[0])
              return (
                <section key={category} aria-labelledby={`${id}-c${i}`} className="card-frame panel mb-5 break-inside-avoid last:mb-0 max-md:mb-4 max-md:px-3.5">
                  <div className="panel-h">
                    <h2 id={`${id}-c${i}`} className="wrap-anywhere"><CatIcon />{category}</h2>
                    <small className="shrink-0 whitespace-nowrap">
                      <b className="font-bold text-[var(--color-foreground)]/80">{formatInt(items.filter((a) => mine.get(a.id)).length)}</b>
                      {` / ${formatInt(items.length)} réclamés`}
                    </small>
                  </div>
                  <ul className="[&>li+li]:border-t">
                    {items.map((a) => {
                      const state = mine.has(a.id) ? mine.get(a.id) ?? null : undefined
                      const alert = alerts[a.id]
                      const due = state === null
                      return (
                        <li
                          key={a.id}
                          className={`card-frame grid grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-x-3.5 gap-y-1 border-0 ${due
                            ? '-mx-2 my-1 rounded-[14px] border-t-transparent bg-[var(--color-accent)]/8 p-3 inset-ring inset-ring-[var(--color-accent)]/35 [&+li]:border-t-transparent'
                            : 'rounded-none bg-transparent px-1 py-3'}`}
                        >
                          <Medal icon={iconOf(a)} look={state === undefined ? 'locked' : due ? 'go' : 'done'} />
                          <div className="min-w-0">
                            <h3 id={`${id}-${a.id}`} className="text-[15px] leading-tight font-bold wrap-anywhere">{frenchSpaces(a.title)}</h3>
                            <p className="mt-0.5 text-[13px] text-[var(--color-foreground)]/70 wrap-anywhere">{frenchSpaces(a.description)}</p>
                          </div>
                          <div className={`grid justify-items-end gap-1 ${due
                            ? 'max-md:col-[2/-1] max-md:mt-1 max-md:justify-items-stretch'
                            : 'max-sm:col-[2/-1] max-sm:flex max-sm:flex-wrap max-sm:items-center max-sm:gap-x-2.5'}`}
                          >
                            {state === undefined ? (
                              <>
                                <Badge tone="muted">Pas encore atteint</Badge>
                                <Amount n={a.wikibidous_reward} plus />
                              </>
                            ) : due ? (
                              <button
                                type="button"
                                data-claim={a.id}
                                aria-describedby={`${id}-${a.id}`}
                                aria-disabled={busy || undefined}
                                onClick={() => void claim(a)}
                                className={`${claimLook} justify-center`}
                              >
                                Réclamer{' '}
                                <Amount n={a.wikibidous_reward} size="sm" />
                              </button>
                            ) : (
                              <>
                                <Badge tone="accent" data-claimed={a.id} tabIndex={-1}>
                                  <Check aria-hidden="true" />
                                  {`Réclamé le ${formatShortDate(state)}`}
                                </Badge>
                                {/* Gain déjà touché : la pièce s'éteint (M .succ.fait). */}
                                <span className="[&_svg]:text-[var(--color-foreground)]/45"><Amount n={a.wikibidous_reward} plus /></span>
                              </>
                            )}
                          </div>
                          {alert && <p role="alert" className="col-span-full text-sm font-medium text-red-400">{alert.text}</p>}
                        </li>
                      )
                    })}
                  </ul>
                </section>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

// Médaillon d'un succès (M .med) : l'icône de sa catégorie ; émeraude vive à réclamer, pâle et coché une fois réclamé. Décoratif.
const MED = {
  locked: 'bg-[var(--color-surface-light)] text-[var(--color-foreground)]/60 inset-ring inset-ring-[var(--color-border)]',
  go: 'bg-[var(--color-accent)]/16 text-[var(--color-accent-light)] inset-ring inset-ring-[var(--color-accent)]/60',
  done: 'bg-[var(--color-accent)]/10 text-[var(--color-accent-light)] inset-ring inset-ring-[var(--color-accent)]/30',
}

function Medal({ icon: I, look }: { icon: LucideIcon; look: keyof typeof MED }) {
  return (
    <span aria-hidden="true" className={`relative grid size-11 shrink-0 place-items-center rounded-[14px] ${MED[look]}`}>
      <I className="size-[22px]" />
      {look === 'done' && (
        <span className="absolute -right-[5px] -bottom-[5px] grid size-5 place-items-center rounded-full bg-[var(--color-accent)] text-[var(--color-accent-foreground)] ring-2 ring-[var(--color-surface)]">
          <Check className="size-3" strokeWidth={3.4} />
        </span>
      )}
    </span>
  )
}
