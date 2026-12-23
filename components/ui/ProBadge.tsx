import { Sparkles } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'

// Pastille « PRO » (violet, M .badge.pro) : onglet Marché de la carte (active = onglet choisi), en-tête et boutique (inactive).
export function ProBadge({ active = false }: { active?: boolean }) {
  return (
    <Badge tone={active ? 'proOn' : 'pro'}>
      <Sparkles />
      PRO
    </Badge>
  )
}
