import type { ComponentType, ReactNode } from 'react'

// Pastille d'une règle (M .r-ic) : émeraude par défaut, rouge pour l'attaque, bleu pour la défense, or pour les gains. Décorative.
const TONE = {
  accent: 'bg-[var(--color-surface-light)] text-[var(--color-accent-light)]',
  atk: 'bg-red-400/10 text-red-300',
  def: 'bg-blue-300/10 text-blue-300',
  coin: 'bg-[var(--color-coin)]/10 text-[var(--color-coin)]',
}

export type Rule = [ComponentType<{ className?: string }>, keyof typeof TONE, ReactNode]

// Une règle en deux temps (M .regles b) : le titre en gras, à la couleur du texte, puis la phrase.
export const rule = (title: string, text: string): ReactNode => (
  <span>
    <b className="font-semibold text-[var(--color-foreground)]">{title}</b>
    {` ${text}`}
  </span>
)

// Règles de « Comment ça marche ? » (M .regles), une pastille d'icône par règle : /battle (BattleRules), /trades (TradeRules),
// /leaderboard (classement et barème des guildes).
export function RuleList({ rules }: { rules: Rule[] }) {
  return (
    <ul className="grid gap-3.5 text-[13.5px] leading-[1.45]">
      {rules.map(([Icon, tone, t], i) => (
        // Liste fixe, jamais réordonnée : le rang est une clé stable.
        <li key={i} className="grid grid-cols-[34px_minmax(0,1fr)] items-center gap-3">
          <span aria-hidden="true" className={`grid size-[34px] place-items-center rounded-[10px] ${TONE[tone]}`}>
            <Icon className="size-[18px]" />
          </span>
          {t}
        </li>
      ))}
    </ul>
  )
}
