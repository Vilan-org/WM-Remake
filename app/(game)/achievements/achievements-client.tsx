'use client'

import { ChevronDown } from 'lucide-react'
import { useId, useRef } from 'react'
import { AchievementRow, iconOf, Medal, readAchievementsProgress, useAchievements, type Ach } from '@/components/achievements/achievements'
import { PageHeader } from '@/components/shell/PageHeader'
import { navEntry } from '@/components/shell/nav'
import { Amount } from '@/components/ui/Amount'
import { Badge } from '@/components/ui/Badge'
import { Bar } from '@/components/ui/Bar'
import { link } from '@/components/ui/button'
import { LoadError } from '@/components/ui/LoadError'
import { Loading } from '@/components/ui/Loading'
import { bandeau } from '@/components/ui/panel'
import { ReadError } from '@/components/ui/Section'
import { formatInt, formatW, frenchSpaces } from '@/lib/format'
import { useRead } from '@/lib/reads'

const entry = navEntry('/achievements')

// /achievements : catalogue et succès du joueur (useAchievements : lus sous RLS, check discret, réclamation une fois).
// Au dessin de M (succes) : bandeau bilan (sans titre, nommé), un panneau par catégorie en colonnes CSS (le DOM garde l'ordre des
// catégories), une ligne par succès (AchievementRow), la jauge des succès pas encore atteints (O7, Task 23) : progression relue à chaque
// affichage ; en échec, « Progression indisponible. » et « Réessayer » sous le bilan, les lignes sans jauge (le titre reprend le focus).
export function AchievementsClient() {
  const id = useId()
  const h1 = useRef<HTMLHeadingElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const { list, mine, failed, busy, alerts, claim, retry, stateOf } = useAchievements({ root, head: h1 })
  const progress = useRead(readAchievementsProgress, () => h1.current?.focus())

  // « Voir le succès » : le focus va au « Réclamer » du premier succès atteint (focus() le fait défiler jusqu'à l'écran).
  const showClaim = (a: Ach) => root.current?.querySelector<HTMLElement>(`[data-claim="${a.id}"]`)?.focus()

  const ready = (list && mine && (progress.data || progress.failed)) || failed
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
          {progress.failed && <ReadError onRetry={progress.retry}>Progression indisponible.</ReadError>}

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
                    {items.map((a) => (
                      <AchievementRow key={a.id} a={a} state={stateOf(a)} alert={alerts[a.id]?.text} progress={progress.failed ? undefined : progress.data?.[a.id]}
                        busy={busy} onClaim={() => void claim(a)} titleId={`${id}-${a.id}`} />
                    ))}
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
