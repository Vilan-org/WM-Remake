'use client'

import { Settings, User } from 'lucide-react'
import { useShop } from '@/components/shop/ShopProvider'
import { Avatar } from '@/components/ui/Avatar'
import { iconBtn, stretched } from '@/components/ui/button'
import { ProBadge } from '@/components/ui/ProBadge'
import { isPro } from '@/lib/shop'
import { Balance } from './Balance'
import { NavLink } from './NavLink'

// Pied de la barre latérale (M .side-foot .me), dans le nav : le joueur (lien « Profil » étiré sur l'avatar et le pseudo), la roue des
// paramètres, puis le solde. Avatar, pseudo et PRO attendent la lecture de nav et disparaissent sur un échec : jamais un pseudo périmé.
export function SideFoot() {
  const { state, failed } = useShop()
  const me = !failed && state?.nav ? state : null
  return (
    <div className="side-foot mt-auto pt-3.5 short:pt-1.5">
      <div className="grid grid-cols-1 gap-2 rounded-2xl border border-[var(--color-border)] bg-[var(--color-background)]/35 p-2 short:gap-1 short:p-1.5">
        <div className="flex items-center gap-1">
          <div className="relative flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-1.5 py-1 transition-colors has-[a:hover]:bg-[var(--color-surface-light)] has-[[aria-current=page]]:bg-[var(--color-accent)]/10">
            {me && <Avatar url={me.nav.avatar_url} name={me.nav.username} size="md" />}
            <div className="min-w-0 flex-1">
              {/* Pseudo seul sur sa ligne, coupé n'importe où (règle 5) ; PRO sur la ligne de « Profil » : le pseudo garde toute la largeur. */}
              {me && <p className="text-sm leading-tight font-semibold wrap-anywhere">{me.nav.username}</p>}
              <div className="mt-0.5 flex h-4 items-center gap-1.5">
                <NavLink
                  href="/profile"
                  className={`inline-flex items-center gap-1 rounded-xl text-xs text-[var(--color-foreground)]/70 aria-[current=page]:bg-transparent aria-[current=page]:text-[var(--color-accent)] ${stretched}`}
                >
                  <User className="size-3.5 shrink-0" />
                  Profil
                </NavLink>
                {me && isPro(me.me) && <ProBadge />}
              </div>
            </div>
          </div>
          <NavLink href="/settings" className={`${iconBtn} shrink-0 short:size-10`}>
            <Settings className="size-[22px]" />
            <span className="sr-only">Paramètres</span>
          </NavLink>
        </div>
        <Balance variant="foot" pro={false} />
      </div>
    </div>
  )
}
