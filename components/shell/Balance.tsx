'use client'

import { useShop } from '@/components/shop/ShopProvider'
import { ProBadge } from '@/components/ui/ProBadge'
import { WCoin } from '@/components/ui/WCoin'
import { formatInt, wikibidous } from '@/lib/format'
import { isPro } from '@/lib/shop'

const LOOK = {
  head: 'inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-sm sm:px-3 font-semibold tabular-nums transition-colors hover:bg-[var(--color-surface-light)]',
  // Pied de la barre latérale (M .me-solde) : pleine largeur, « wikibidous » en clair à droite ; 36 px en fenêtre basse (J13).
  foot: 'flex min-h-11 w-full items-center gap-2 rounded-xl bg-[var(--color-surface-light)] pr-3 pl-2.5 font-[family-name:var(--font-heading)] text-[15px] font-bold tabular-nums transition-colors hover:bg-[var(--color-border)] short:min-h-9',
}

// Solde (R23, G21) : ouvre la boutique. Le nom accessible est le texte ; la pastille PRO est à côté, hors du bouton.
// head : en-tête du téléphone, PRO seulement dès sm (sous sm, dans le menu d'avatar) ; foot : pied de la barre latérale, sans sa pastille
// (pro={false}, celle du bloc profil). Une seule pastille PRO visible par point de rupture (J1).
export function Balance({ variant = 'head', pro = true }: { variant?: 'head' | 'foot'; pro?: boolean }) {
  const { state, failed, openShop } = useShop()
  if (state === null && !failed) return null
  const n = state?.me.balance ?? 0
  const foot = variant === 'foot'
  return (
    <>
      <button type="button" aria-haspopup="dialog" title="Ouvrir la boutique" onClick={openShop} className={LOOK[variant]}>
        <WCoin className={`${foot ? 'size-[22px] text-[var(--color-coin)]' : 'size-5 text-amber-300'} shrink-0`} />
        {failed ? (
          // Relu à la prochaine navigation, au retour au premier plan ou à la prochaine défausse.
          <>
            <span aria-hidden="true">—</span>
            <span className="sr-only">Solde indisponible</span>
          </>
        ) : (
          <>
            {formatInt(n)}
            <span className={foot ? 'ml-auto font-[family-name:var(--font-body)] text-xs font-medium text-[var(--color-foreground)]/70' : 'sr-only'}> {wikibidous(n)}</span>
          </>
        )}
      </button>
      {pro && !failed && state && isPro(state.me) && (
        <span className="hidden sm:inline-flex">
          <ProBadge />
        </span>
      )}
    </>
  )
}
