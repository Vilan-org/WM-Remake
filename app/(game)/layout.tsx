import type { ReactNode } from 'react'
import { AchievementsSync } from '@/components/shell/AchievementsSync'
import { AvatarMenu } from '@/components/shell/AvatarMenu'
import { Balance } from '@/components/shell/Balance'
import { Bell } from '@/components/shell/Bell'
import { BottomBar } from '@/components/shell/BottomBar'
import { Footer } from '@/components/shell/Footer'
import { Logo } from '@/components/shell/Logo'
import { PrefsSync } from '@/components/shell/PrefsSync'
import { Sidebar } from '@/components/shell/Sidebar'
import { SkipLink } from '@/components/shell/SkipLink'
import { ShopProvider } from '@/components/shop/ShopProvider'

// Shell R§6.3 / D§8.5 : body > div.flex.h-dvh, puis main qui défile (jamais body).
// Le logo (h1) et la cloche vivent dans un en-tête hors de la nav et de main : `nav.hidden a` ne compte que les 13 entrées, `main h1` est le titre de page.
// Au bureau, une grille : l'en-tête coiffe la barre latérale dans la colonne de gauche (M .side-head), main prend toute la hauteur à droite.
// Au téléphone, l'en-tête porte aussi le solde et le menu d'avatar ; la barre basse ferme la colonne (order-last).
export default function GameLayout({ children }: { children: ReactNode }) {
  return (
    <ShopProvider>
      <div className="flex h-dvh flex-col md:grid md:grid-cols-[16rem_minmax(0,1fr)] md:grid-rows-[auto_minmax(0,1fr)]">
        <SkipLink />
        <header className="flex shrink-0 items-center justify-between gap-1 border-b border-[var(--color-border)] bg-[var(--color-surface)] py-1.5 pr-2 pl-4 sm:gap-4 md:col-start-1 md:row-start-1 md:w-64 md:border-r md:border-b-0 md:pt-[18px] md:pr-5 md:pb-2.5 md:pl-6 short:pt-3 short:pb-1.5">
          <Logo />
          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            <div className="flex items-center gap-1 sm:gap-2 md:hidden">
              <Balance />
            </div>
            <Bell />
            <div className="md:hidden">
              <AvatarMenu />
            </div>
          </div>
        </header>
        <Sidebar />
        <main className="min-h-0 flex-1 overflow-y-auto focus:outline-none md:col-start-2 md:row-span-2 md:row-start-1">
          {children}
          <Footer />
        </main>
        <AchievementsSync />
        <PrefsSync />
        <BottomBar />
      </div>
    </ShopProvider>
  )
}
