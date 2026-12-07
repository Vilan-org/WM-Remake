import { Castle, Hourglass, ListChecks, Shield, Swords, Target, Trophy, Users, Zap } from 'lucide-react'
import { RuleList, type Rule } from '@/components/ui/RuleList'
import { WCoin } from '@/components/ui/WCoin'
import { formatInt, wikibidous } from '@/lib/format'
import type { Rules } from './types'

// Règles de « Comment ça marche ? » sur /battle (M bataille--aide), chaque valeur lue dans wm.config (M5a-16), +500 de guilde compris
// (M5b-3). Les règles de l'app, plus complètes que celles de la maquette (qui attaque d'abord, arrondi, quota, gains, annulation).
export function BattleRules({ rules: r }: { rules: Rules }) {
  const items: Rule[] = [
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
  return <RuleList rules={items} />
}
