'use client'

import { Activity } from 'lucide-react'
import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { HealthSection, Measure } from '@/components/admin/HealthSection'
import type { CronJob, StaffHealth } from '@/components/admin/types'
import { PageHeader } from '@/components/shell/PageHeader'
import { Badge, type TONES } from '@/components/ui/Badge'
import { DataTable } from '@/components/ui/DataTable'
import { LoadError } from '@/components/ui/LoadError'
import { Loading } from '@/components/ui/Loading'
import { api } from '@/lib/api'
import { daysAgo, formatAgo, formatInt, plural } from '@/lib/format'

const listOrNull = (v: unknown) => v === null || Array.isArray(v)
const readable = (h: StaffHealth | null): StaffHealth | null => (h && Number.isFinite(h.db_bytes) && listOrNull(h.jobs) && listOrNull(h.invariants) ? h : null)

// Écarts montrés au plus : un seul invariant cassé peut toucher tous les joueurs.
const SHOWN = 50

// État d'une tâche, dit par le texte ; la teinte ne fait que l'appuyer.
function stateOf(j: CronJob): [string, keyof typeof TONES] {
  if (!j.active) return ['Inactive', 'alert']
  if (j.last_status === null) return ['Sans passage', 'alert']
  if (j.last_status === 'failed') return ['En échec', 'alert']
  return j.last_status === 'succeeded' ? ['Réussi', 'win'] : ['En cours', 'neutral']
}

// /admin/health : santé du système (wm.staff_health). Une lecture à l'affichage, aucun poll.
export function HealthClient() {
  const id = useId()
  const [data, setData] = useState<StaffHealth | null>(null)
  const [failed, setFailed] = useState(false)
  const retry = useRef<HTMLButtonElement>(null)
  const h1 = useRef<HTMLHeadingElement>(null)
  const refocus = useRef(false)

  const read = () => api<StaffHealth | null>('/api/admin/health').then(readable, () => null).then((h) => { setData(h); setFailed(!h) })
  const onMount = useEffectEvent(() => { void read() })
  useEffect(() => { onMount() }, [])
  useEffect(() => {
    if (refocus.current && (data || failed)) { refocus.current = false; (failed ? retry.current : h1.current)?.focus() }
  }, [data, failed])
  const age = data?.catalog_at ? daysAgo(data.catalog_at) : null

  return (
    <div data-ready={data || failed ? '' : undefined} className="space-y-6">
      <PageHeader ref={h1} title="Santé" icon={Activity} />
      {!data ? (
        failed ? (
          <LoadError ref={retry} text="La santé n'a pas pu être chargée." onRetry={() => { refocus.current = true; setFailed(false); void read() }} />
        ) : <Loading label="Chargement de la santé" />
      ) : (
        <>
          <HealthSection title="Mesures" health={data}>
            <Measure label="Âge du catalogue">{age === null ? 'aucun passage' : `${formatInt(age)}\u00a0${plural(age, 'jour')}`}</Measure>
            <Measure label="Taille de la base">{`${formatInt(data.db_bytes / 1e6)}\u00a0Mo`}</Measure>
          </HealthSection>
          <section aria-labelledby={`${id}-gaps`} className="card-frame space-y-2 p-4 text-sm">
            <h2 id={`${id}-gaps`} className="text-lg font-bold">Argent et cartes</h2>
            {!data.invariants ? <p>{'Non mesuré\u00a0: le calcul a dépassé le délai de la base.'}</p> : !data.invariants.length ? <p>Aucun écart.</p> : (
              <>
                <p className="font-medium text-red-400">
                  {`${formatInt(data.invariants.length)} ${plural(data.invariants.length, 'écart')}${data.invariants.length > SHOWN ? `, dont ${SHOWN} listés` : ''}`}
                </p>
                <ul className="divide-y divide-[var(--color-border)]">
                  {data.invariants.slice(0, SHOWN).map(({ check, ...detail }, i) => (
                    <li key={i} className="py-2">
                      <p className="font-medium wrap-anywhere">{check}</p>
                      <p className="wrap-anywhere text-[var(--color-foreground)]/70">
                        {Object.entries(detail).map(([k, v]) => `${k}\u00a0: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join(' · ')}
                      </p>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
          <section aria-labelledby={`${id}-jobs`} className="space-y-2">
            <h2 id={`${id}-jobs`} className="text-lg font-bold">Tâches planifiées</h2>
            {data.jobs?.length ? (
              <DataTable<CronJob>
                caption="Tâches planifiées"
                rows={data.jobs}
                rowKey={(j) => j.name}
                columns={[
                  { key: 'name', header: 'Tâche', cellClassName: 'wrap-anywhere', cell: (j) => j.name },
                  { key: 'last', header: 'Dernier passage', cellClassName: 'tabular-nums',
                    cell: (j) => (j.last_at ? formatAgo(j.last_at) : j.last_status ? 'heure inconnue' : 'aucun depuis 24\u00a0h') },
                  { key: 'state', header: 'État', cell: (j) => { const [text, tone] = stateOf(j); return <Badge tone={tone}>{text}</Badge> } },
                ]}
              />
            ) : (
              <p className="card-frame p-6 text-center text-sm">
                {data.jobs ? 'Aucune tâche planifiée.' : 'Non mesuré\u00a0: les tâches n\'ont pas pu être lues.'}
              </p>
            )}
          </section>
        </>
      )}
    </div>
  )
}
