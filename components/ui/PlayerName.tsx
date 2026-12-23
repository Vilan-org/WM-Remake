import Link from 'next/link'
import type { ReactNode } from 'react'
import { ChefPill, SelfMark } from '@/components/ui/Badge'
import { link } from '@/components/ui/button'
import { fieldHint } from '@/components/ui/field'
import { ProBadge } from '@/components/ui/ProBadge'
import { profileHref } from '@/lib/format'
import { seenText, type Presence } from '@/lib/presence'

// Ligne de détail sous un pseudo (M .tbl .sub, .row .who small) : 12,5 px à /70.
export const PLAYER_SUB = `${fieldHint} wrap-anywhere`

// « En ligne » (O8, M .on) : en accent après un point (décoratif, le texte le dit) ; la présence d'un joueur, les sur-titres de /friends,
// le compte de la guilde.
export function Online({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[var(--color-accent-light)]">
      <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-current" />
      {children}
    </span>
  )
}

// Présence d'un joueur : « En ligne » (Online), ou « Vu il y a 2 h » ; null sans présence servie (lib/presence.ts), pour que l'appelant
// n'écrive pas de ligne vide.
export function seenLine(p: Presence | undefined): ReactNode {
  const text = p && seenText(p)
  if (!text) return null
  return p.online ? <Online>{text}</Online> : <span>{text}</span>
}

// Pseudo d'un joueur dans une ligne de liste (membres et « Cette semaine » de /guild, classement des joueurs, /friends) : le pseudo (lien
// vers son profil, ou texte quand la ligne entière est le lien ; id : la description des contrôles de la ligne), « Chef », PRO et « Toi »,
// puis sa ligne de détail (sa présence `seen` d'abord, puis sub) et, en children, les autres.
export function PlayerName({ p, linked, id, chef, self, seen, sub, children }: {
  p: { username: string; pro?: boolean }
  linked?: boolean
  id?: string
  chef?: boolean
  self?: boolean
  seen?: Presence
  sub?: string | null | false
  children?: ReactNode
}) {
  // Un pseudo de 24 caractères sans coupure passe à la ligne au lieu d'élargir la page (360 px).
  const name = 'min-w-0 font-semibold wrap-anywhere'
  const presence = seenLine(seen)
  return (
    <span className="grid min-w-0">
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
        {linked
          ? <Link id={id} href={profileHref(p.username)} className={`${link} ${name}`}>{p.username}</Link>
          : <b id={id} className={name}>{p.username}</b>}
        {chef && <ChefPill />}
        {p.pro && <ProBadge />}
        {self && <SelfMark label="Toi" />}
      </span>
      {(presence || sub) && <small className={PLAYER_SUB}>{presence}{presence && sub && ' · '}{sub}</small>}
      {children}
    </span>
  )
}
