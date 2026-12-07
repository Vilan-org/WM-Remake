import type { Metadata } from 'next'
import { PageHeader } from '@/components/shell/PageHeader'
import { navEntry } from '@/components/shell/nav'
import { PullsClient } from './pulls-client'

const entry = navEntry('/pulls')
export const metadata: Metadata = { title: entry.title }

// Coquille statique (en-tête) ; le stock, l'ouverture et l'aide (dans la scène) vivent côté client, lus à chaque visite.
export default function PullsPage() {
  return (
    <div className="flex-1 p-4 md:p-6 space-y-6">
      <PageHeader title={entry.title} icon={entry.icon} />
      <PullsClient />
    </div>
  )
}
