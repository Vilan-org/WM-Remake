import { Countdown } from '@/components/ui/Countdown'
import { formatDateTime } from '@/lib/format'

// Saison des guildes (M .saison) : « Saison S53 · fin dans 15h 12m 05s », sur l'horloge du serveur (Countdown) ; un seul bloc par
// en-tête. endsAt vient de la lecture du classement (week_end), jamais d'une règle écrite ici. La fin exacte (« Jusqu'au … », texte
// de l'app) reste dite aux lecteurs d'écran.
export function SeasonBadge({ season, endsAt }: { season: string; endsAt: string }) {
  return (
    <span className="inline-flex min-h-9 items-center gap-2 rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] px-3 text-[13px] font-semibold whitespace-nowrap text-[var(--color-foreground)]/80">
      <span className="font-[family-name:var(--font-heading)] font-bold text-[var(--color-accent-light)]">{`Saison ${season}`}</span>
      <span aria-hidden="true">·</span>
      <span>
        <Countdown endAt={endsAt} lead="fin dans" className="font-[family-name:var(--font-heading)] font-bold" />
      </span>
      <span className="sr-only">{`Jusqu'au ${formatDateTime(endsAt)}`}</span>
    </span>
  )
}
