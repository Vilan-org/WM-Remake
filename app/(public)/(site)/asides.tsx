import { Eye, Handshake, Puzzle, Timer } from 'lucide-react'
import { AuthAside } from '@/components/auth/AuthLayout'
import { rule } from '@/components/ui/RuleList'
import { formatInt } from '@/lib/format'
import { BackScene, FanScene, showcase } from './scenes'
import type { Showcase } from '@/lib/catalog-cache'

// Aparté de l'inscription et de la vérification (M inscription.html) : une R, une SR et la L au centre, et ce que dit la L. Chiffres des
// paquets (période, taille, réserve) : wm.config, sans lecture publique avant la Task 27, d'où leur variante sans donnée.
export function FanAsideView({ s }: { s: Showcase | null }) {
  const l = s?.byRarity.L[0]
  return (
    <AuthAside
      title="Chaque article de Wikipédia est une carte"
      scene={<FanScene cards={s && [s.byRarity.R[0], s.byRarity.SR[0], l]} />}
      facts={[
        [Eye, 'soft', rule('Sa rareté vient de ses vues.', l?.pageviews != null
          ? `Consultée ${formatInt(l.pageviews)} fois le mois dernier, ${l.wikipedia_title} est Légendaire.`
          : 'Plus un article est lu, plus sa carte est rare.')],
        [Puzzle, 'soft', rule('Un paquet gratuit se recharge régulièrement', ', même quand tu n\'es pas là.')],
        [Handshake, 'soft', rule('Échange avec tes amis', 'et défie-les en bataille-quiz.')],
      ]}
    />
  )
}

export async function FanAside() {
  return <FanAsideView s={await showcase()} />
}

// Aparté du mot de passe (M mot-de-passe.html) : trois dos, la collection attend.
export function BackAside() {
  return (
    <AuthAside
      title={'Ta collection t\'attend'}
      scene={<BackScene />}
      facts={[[Timer, 'soft', rule('Tes paquets se rechargent', 'pendant ce temps\u00a0: ta réserve les garde jusqu\'à ton retour.')]]}
    />
  )
}
