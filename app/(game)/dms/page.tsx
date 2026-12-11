import type { Metadata } from 'next'
import { Suspense } from 'react'
import { PAGE_HEAD } from '@/components/dms/types'
import { PageHeader } from '@/components/shell/PageHeader'
import { navEntry } from '@/components/shell/nav'
import { Loading } from '@/components/ui/Loading'
import { DmsClient } from './dms-client'

const entry = navEntry('/dms')
export const metadata: Metadata = { title: entry.title }

// Coquille statique : useSearchParams (with) suspend jusqu'au client, sous ce Suspense (use-search-params.md). DmsClient rend l'en-tête,
// dont le h1 est une cible du focus ; le repli le montre déjà.
// Conteneur de page (R§6.3) à la hauteur de main : le panneau des messages la remplit et le fil défile dedans (M .dm-page) ; au téléphone,
// bord à bord, chaque partie garde sa marge. Sans conversation (data-vide), la hauteur suit le contenu et main défile (M .dm-vide-p).
export default function DmsPage() {
  return (
    <div className="flex-1 p-4 md:p-6 space-y-6 flex h-full flex-col max-md:p-0 has-[[data-vide]]:h-auto">
      <Suspense fallback={<><PageHeader title={entry.title} icon={entry.icon} className={PAGE_HEAD} /><Loading label="Chargement des conversations" /></>}>
        <DmsClient />
      </Suspense>
    </div>
  )
}
