import { ArrowRightLeft, Check, Lock, MessageCircle, Users } from 'lucide-react'
import type { ReactNode } from 'react'
import { RuleList, type Rule } from '@/components/ui/RuleList'
import { WCoin } from '@/components/ui/WCoin'
import { formatInt } from '@/lib/format'
import { MAX_CARDS, MAX_WB } from './types'

// Phrase de la règle « Entre amis seulement », reprise par la colonne d'amis vide de /trades.
export const NEED_FRIEND = 'Ajoute d\'abord quelqu\'un en ami pour lui proposer un échange.'

const rule = (title: string, text: string): ReactNode => (
  <span>
    <b className="font-semibold text-[var(--color-foreground)]">{title}</b>
    {` ${text}`}
  </span>
)

// Règles des échanges, pour « Comment ça marche ? » (M echanges--aide), au « tu » de la maquette. Plafonds et « au moins une carte » :
// règles SQL de wm.create_trade (1720_wm_trade_create.sql), là où la maquette disait « au moins un élément ».
export function TradeRules() {
  const items: Rule[] = [
    [Users, 'accent', rule('Entre amis seulement.', NEED_FRIEND)],
    [WCoin, 'coin', rule('Des cartes et des W de chaque côté.', `Au moins une carte dans l'échange, au plus ${formatInt(MAX_CARDS)} cartes et ${formatInt(MAX_WB)}\u202fW par côté.`)],
    [Check, 'accent', rule('Ton ami accepte ou refuse.', 'Tant qu\'il n\'a pas répondu, tu peux annuler ton offre.')],
    [ArrowRightLeft, 'accent', rule('Contre-offre.', 'C\'est une nouvelle offre\u00a0: l\'offre d\'origine passe en « Contre-offre ».')],
    [Lock, 'accent', rule('Cartes verrouillées.', 'Tant qu\'une offre est en attente, ses cartes ne peuvent être ni vendues ni défaussées. Rien n\'est mis de côté\u00a0: tout est revérifié à l\'acceptation, puis tout s\'échange d\'un coup.')],
    [MessageCircle, 'accent', rule('Pas de message.', 'Une offre ne porte pas de message\u00a0: écris à ton ami avec « Message à… ».')],
  ]
  return <RuleList rules={items} />
}
