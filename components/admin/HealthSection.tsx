import { useId, type ReactNode } from 'react'
import type { Health } from '@/components/admin/types'
import { formatInt } from '@/lib/format'

const unmeasured = 'non mesuré'
// Négatif : la tâche a fini après le début de la lecture.
const secs = (n: number | null | undefined) => (typeof n !== 'number' ? unmeasured : n < 0 ? 'à l\'instant' : `${formatInt(n)} s`)

export function Measure({ label, children }: { label: string; children: ReactNode }) {
  return <div><dt className="text-[var(--color-foreground)]/70">{label}</dt><dd className="tabular-nums">{children}</dd></div>
}

// Mesures de wm.health : « Santé » du tableau de bord, « Mesures » de /admin/health, qui ajoute les siennes en children (Measure).
export function HealthSection({ title, health: h, children }: { title: string; health: Health; children?: ReactNode }) {
  const id = useId()
  // wm.health rend nul quand rien n'attend, et 86 400 pour une lecture en erreur. Les ventes ne sont lues qu'avec le règlement : leur nul ne veut
  // dire « aucune » que si lui l'a été (nul sans pg_cron).
  const noneLate = h.overdue_s === null && h.settle_lag_s !== null && h.settle_lag_s !== 86_400
  return (
    <section aria-labelledby={id} className="card-frame space-y-3 p-4">
      <h2 id={id} className="text-lg font-bold">{title}</h2>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        <Measure label="Retard du règlement">{secs(h.settle_lag_s)}</Measure>
        <Measure label="Ventes en retard">{noneLate ? 'aucune' : secs(h.overdue_s)}</Measure>
        <Measure label="Retard des notifications">{h.push_lag_s === null ? 'aucun' : secs(h.push_lag_s)}</Measure>
        <Measure label="File de quiz">
          {typeof h.quiz?.queued !== 'number' ? unmeasured
            : `${formatInt(h.quiz.queued)} en attente${h.quiz.oldest_s === null ? '' : `, la plus ancienne\u00a0: ${secs(h.quiz.oldest_s)}`}`}
        </Measure>
        {children}
      </dl>
    </section>
  )
}
