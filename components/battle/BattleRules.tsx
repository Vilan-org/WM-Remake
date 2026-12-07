import { Castle, Hourglass, ListChecks, Shield, Swords, Target, Trophy, Users, Zap } from 'lucide-react'
import type { ComponentType } from 'react'
import { WCoin } from '@/components/ui/WCoin'
import { formatInt, wikibidous } from '@/lib/format'
import type { Rules } from './types'

// Pastille d'une règle (M .r-ic) : émeraude par défaut, rouge pour l'attaque, bleu pour la défense, or pour les gains. Décorative.
const TONE = {
  accent: 'bg-[var(--color-surface-light)] text-[var(--color-accent-light)]',
  atk: 'bg-red-400/10 text-red-300',
  def: 'bg-blue-300/10 text-blue-300',
  coin: 'bg-[var(--color-coin)]/10 text-[var(--color-coin)]',
}

// Règles de « Comment ça marche ? » sur /battle (M bataille--aide), chaque valeur lue dans wm.config (M5a-16), +500 de guilde compris
// (M5b-3). Les règles de l'app, plus complètes que celles de la maquette (qui attaque d'abord, arrondi, quota, gains, annulation).
export function BattleRules({ rules: r }: { rules: Rules }) {
  const items: [ComponentType<{ className?: string }>, keyof typeof TONE, string][] = [
    [Users, 'accent', `Défie un ami\u00a0: il a ${formatInt(r.invite_ttl_h)}\u00a0h pour accepter.`],
    [Shield, 'def', 'Chaque joueur choisit 3 cartes différentes\u202f; tes PV de départ sont la somme de leurs DEF.'],
    [Swords, 'atk', 'Celui qui défie attaque en premier, puis chacun son tour\u00a0: chaque carte attaque une seule fois.'],
    [ListChecks, 'accent', `À chaque attaque, le défenseur répond à ${formatInt(r.questions)} questions sur l'article de la carte qui attaque, sans minuteur.`],
    [Zap, 'atk', 'Dégâts\u00a0: ATK × mauvaises réponses ÷ nombre de questions, arrondis\u202f; tout juste, aucun dégât.'],
    [Trophy, 'accent', 'Victoire par KO\u202f; sinon, la plus grande part de PV restants, puis le plus de PV, puis le défenseur du dernier tour.'],
    [Hourglass, 'accent', `Pendant la partie, sans action pendant ${formatInt(r.idle_loss_h)}\u00a0h, le joueur qui doit jouer perd\u202f; pendant le choix des cartes, la bataille est annulée.`],
    [Target, 'accent', `${formatInt(r.quota_free)} défis par jour, ${formatInt(r.quota_pro)} avec Pro, selon ton fuseau horaire.`],
    [WCoin, 'coin', `Gagnant\u00a0: +${formatInt(r.reward_win)} ${wikibidous(r.reward_win)}\u202f; perdant\u00a0: +${formatInt(r.reward_loss)} ${wikibidous(r.reward_loss)}.`],
    [Castle, 'accent', `Gagnant\u00a0: +${formatInt(r.guild_points_win)} points pour sa guilde, s'il en a une.`],
  ]
  return (
    <ul className="grid gap-3.5 text-[13.5px] leading-[1.45]">
      {items.map(([Icon, tone, t]) => (
        <li key={t} className="grid grid-cols-[34px_minmax(0,1fr)] items-center gap-3">
          <span aria-hidden="true" className={`grid size-[34px] place-items-center rounded-[10px] ${TONE[tone]}`}>
            <Icon className="size-[18px]" />
          </span>
          {t}
        </li>
      ))}
    </ul>
  )
}
