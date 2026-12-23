import type { ComponentType, ReactNode } from 'react'
import { accentTint } from '@/components/ui/panel'

// Pastille d'une règle (M .r-ic) : émeraude par défaut, rouge pour l'attaque, bleu pour la défense, or pour les gains ; soft : émeraude
// douce (M .fi, .facts .fi, .n-ic.vue des pages publiques). Décorative.
const TONE = {
  accent: 'bg-[var(--color-surface-light)] text-[var(--color-accent-light)]',
  soft: accentTint,
  atk: 'bg-red-400/10 text-red-300',
  def: 'bg-blue-300/10 text-blue-300',
  coin: 'bg-[var(--color-coin)]/10 text-[var(--color-coin)]',
}

// Taille de la pastille : 34 px centrée sur sa règle (M .r-ic, panneaux du jeu) ; 36 px (M .facts, apartés des pages d'accès) et 38 px
// (M .fi, .n-ic, accueil) en haut, la phrase décalée pour que sa première ligne tombe au milieu de la pastille.
const SIZE = {
  34: ['grid-cols-[34px_minmax(0,1fr)] items-center', 'size-[34px] rounded-[10px]', 'size-[18px]'],
  36: ['grid-cols-[36px_minmax(0,1fr)] items-start [&>:last-child]:pt-[7px]', 'size-9 rounded-[11px]', 'size-[18px]'],
  38: ['grid-cols-[38px_minmax(0,1fr)] items-start [&>:last-child]:pt-2', 'size-[38px] rounded-xl', 'size-[19px]'],
}

export type Rule = [ComponentType<{ className?: string }>, keyof typeof TONE, ReactNode]

// Une règle en deux temps (M .regles b) : le titre en gras, à la couleur du texte, puis la phrase, après une espace ; une phrase qui
// commence par sa ponctuation (une virgule, ou « : » et « ? » précédés de leur espace insécable) s'y colle.
export const rule = (title: string, text: string): ReactNode => (
  <span>
    <b className="font-semibold text-[var(--color-foreground)]">{title}</b>
    {/^[,\u00a0\u202f]/.test(text) ? text : ` ${text}`}
  </span>
)

// Liste de règles, une pastille d'icône par règle : « Comment ça marche ? » (M .regles) de /battle (BattleRules), /trades (TradeRules),
// /leaderboard et /friends, membres de la guilde ; fonctions de l'accueil et notes de son échelle des raretés, apartés des pages d'accès.
// className : écart, taille et teinte du texte de la liste (et de ses lignes, par la variante * de Tailwind).
export function RuleList({ rules, size = 34, className = 'gap-3.5 text-[13.5px] leading-[1.45]' }: {
  rules: Rule[]
  size?: keyof typeof SIZE
  className?: string
}) {
  const [line, pic, icon] = SIZE[size]
  return (
    <ul className={`grid ${className}`}>
      {rules.map(([Icon, tone, t], i) => (
        // Liste fixe, jamais réordonnée : le rang est une clé stable.
        <li key={i} className={`grid ${line} gap-3`}>
          <span aria-hidden="true" className={`grid ${pic} place-items-center ${TONE[tone]}`}>
            <Icon className={icon} />
          </span>
          {t}
        </li>
      ))}
    </ul>
  )
}
