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
  return (
    <section aria-labelledby={id} className="card-frame space-y-3 p-4">
      <h2 id={id} className="text-lg font-bold">{title}</h2>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        <Measure label="Retard du règlement">{secs(h.settle_lag_s)}</Measure>
        <Measure label="Ventes en retard">{secs(h.overdue_s)}</Measure>
        <Measure label="Retard des notifications">{secs(h.push_lag_s)}</Measure>
        <Measure label="File de quiz">
          {typeof h.quiz?.queued === 'number' ? `${formatInt(h.quiz.queued)} en attente, la plus ancienne\u00a0: ${secs(h.quiz.oldest_s)}` : unmeasured}
        </Measure>
        {children}
      </dl>
    </section>
  )
}
