import Link from 'next/link'
import type { ReactNode } from 'react'
import { ChefPill, SelfMark } from '@/components/ui/Badge'
import { link } from '@/components/ui/button'
import { fieldHint } from '@/components/ui/field'
import { ProBadge } from '@/components/ui/ProBadge'

// Ligne de détail sous un pseudo (M .tbl .sub, .row .who small) : 12,5 px à /70.
export const PLAYER_SUB = `${fieldHint} wrap-anywhere`

// Pseudo d'un joueur dans une ligne de liste (membres et « Cette semaine » de /guild, classement des joueurs, /friends) : le pseudo (lien
// vers son profil, ou texte quand la ligne entière est le lien ; id : la description des contrôles de la ligne), « Chef », PRO et « Toi »,
// puis sa ligne de détail (sub) et, en children, les autres.
export function PlayerName({ p, linked, id, chef, self, sub, children }: {
  p: { username: string; pro?: boolean }
  linked?: boolean
  id?: string
  chef?: boolean
  self?: boolean
  sub?: string | null | false
  children?: ReactNode
}) {
  // Un pseudo de 24 caractères sans coupure passe à la ligne au lieu d'élargir la page (360 px).
  const name = 'min-w-0 font-semibold wrap-anywhere'
  return (
    <span className="grid min-w-0">
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
        {linked
          ? <Link id={id} href={`/profile/${encodeURIComponent(p.username)}`} className={`${link} ${name}`}>{p.username}</Link>
          : <b id={id} className={name}>{p.username}</b>}
        {chef && <ChefPill />}
        {p.pro && <ProBadge />}
        {self && <SelfMark label="Toi" />}
      </span>
      {sub && <small className={PLAYER_SUB}>{sub}</small>}
      {children}
    </span>
  )
}
