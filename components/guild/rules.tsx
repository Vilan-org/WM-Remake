'use client'

import { Bookmark, Clock, Crown, Gift, Heart, Swords, TrendingUp, UserPlus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { rule, RuleList, type Rule } from '@/components/ui/RuleList'
import { WCoin } from '@/components/ui/WCoin'
import { readBattleList } from '@/lib/challenge'
import { formatInt } from '@/lib/format'
import type { GuildBoardData } from './types'

// Points de guilde d'une victoire (battle.guild_points_win), lus dans les règles de GET /api/battles à l'ouverture de l'aide (montée
// avec elle) ; lecture en échec ou illisible : la règle se dit sans le nombre, jamais un nombre écrit ici. /leaderboard et /guild.
export function useGuildPoints(): string {
  const [n, setN] = useState<number | null>(null)
  useEffect(() => {
    let ignore = false
    readBattleList().then((r) => {
      if (!ignore && typeof r?.rules?.guild_points_win === 'number') setN(r.rules.guild_points_win)
    }, () => {})
    return () => { ignore = true }
  }, [])
  return n === null ? 'Des points' : `${formatInt(n)}\u202fpoints`
}

// Barème des guildes (M classement--guildes--aide, guilde--aide) : le W des enchères est le prix final reçu par le vendeur
// (wm.settle_auction). Aides de /leaderboard et de /guild.
export const guildScale = (points: string): Rule[] => [
  [Swords, 'accent', rule(`${points} par bataille gagnée`, 'par un membre de la guilde.')],
  [WCoin, 'coin', rule('1 point par W gagné aux enchères', '(le prix de vente reçu) par un membre de la guilde.')],
  [Clock, 'accent', rule('Remise à zéro le lundi.', 'À 0\u00a0h UTC, une nouvelle saison commence.')],
]

const invite = (text: string): Rule => [UserPlus, 'accent', rule('Sur invitation.', text)]
// Pouvoirs du chef (who : « Il peut », « Tu peux ») et règle du départ, écrits une fois : aide de la guilde et panneau « Rôles ».
export const chefPowers = (who: string) => `${who} exclure un membre et nommer un autre membre chef.`
export const LEAVE = 'Un membre peut quitter la guilde quand il veut\u202f; le chef doit d\'abord transmettre son rôle s\'il reste des membres.'

// Aide de /guild, membre (M guilde--aide) : le barème, le calcul du score de sa guilde quand elle est classée (row), l'invitation, le chef.
export function GuildRules({ row }: { row?: GuildBoardData['entries'][number] }) {
  const [battles, wb, time] = guildScale(useGuildPoints())
  return (
    <RuleList rules={[
      battles,
      wb,
      ...(row ? [[TrendingUp, 'accent', (
        <span key="row">
          <b className="font-semibold text-[var(--color-foreground)]">Ta guilde cette semaine.</b>{' '}
          <span className="rounded-lg bg-[var(--color-surface-light)] px-2 py-0.5 font-[family-name:var(--font-heading)] font-bold whitespace-nowrap text-[var(--color-foreground)] tabular-nums">
            {`${formatInt(row.score_battles)} + ${formatInt(row.score_wb)} = ${formatInt(row.total_score)}\u202fpts`}
          </span>
        </span>
      )] satisfies Rule] : []),
      time,
      invite('Un membre ne peut inviter qu\'un ami.'),
      [Crown, 'coin', rule('Le chef.', `${chefPowers('Il peut')} ${LEAVE}`)],
    ]} />
  )
}

// Aide de l'onglet Entraide (M guilde--entraide--aide). Un don par jour : le sens de received_donation_today et du refus du serveur.
export function HelpRules() {
  return (
    <RuleList rules={[
      [Bookmark, 'accent', rule('Une demande à la fois.', 'Chaque membre demande une seule carte\u202f; il peut la changer ou la retirer.')],
      [Gift, 'accent', rule('Une copie libre.', 'On ne donne qu\'une copie qui n\'est pas engagée dans un échange en attente.')],
      [Clock, 'accent', rule('Un don reçu par jour.', 'Chaque membre reçoit au plus un don par jour.')],
      [Heart, 'accent', rule('Du karma pour le donateur.', 'Chaque don lui rapporte un point de karma et le classe dans l\'Entraide de la semaine.')],
    ]} />
  )
}

// Aide sans guilde (M guilde--sans-guilde--aide) : l'adhésion, le barème, l'entraide.
export function JoinRules() {
  return (
    <RuleList rules={[
      invite('Pour entrer, deviens ami d\'un membre\u00a0: il pourra t\'inviter.'),
      ...guildScale(useGuildPoints()),
      [Heart, 'accent', rule('Entraide.', 'Chaque membre demande une carte, les autres peuvent la lui donner.')],
    ]} />
  )
}
