import { Eye, Handshake, Layers, Puzzle, Timer } from 'lucide-react'
import { AuthAside } from '@/components/auth/AuthLayout'
import { rule } from '@/components/ui/RuleList'
import { formatInt } from '@/lib/format'
import { recharge, type PublicRules } from '@/lib/public-rules'
import { BackScene, FanScene, PackScene, rules, showcase, WithData } from './scenes'
import type { Showcase } from '@/lib/catalog-cache'

// « Un paquet gratuit se recharge toutes les 10 minutes, même quand tu n'es pas là. » : inscription, vérification, connexion.
const rechargeRule = (r: PublicRules | null) => rule(`Un paquet gratuit se recharge ${recharge(r)}`, ', même quand tu n\'es pas là.')

// Aparté de l'inscription et de la vérification (M inscription.html) : une R, une SR et la L au centre, et ce que dit la L ; la recharge
// des paquets par wm.public_rules (Task 27), sans son chiffre si la lecture échoue.
export function FanAsideView({ s, r }: { s: Showcase | null; r: PublicRules | null }) {
  const l = s?.byRarity.L[0]
  return (
    <AuthAside
      title="Chaque article de Wikipédia est une carte"
      scene={<FanScene cards={s && [s.byRarity.R[0], s.byRarity.SR[0], l]} />}
      facts={[
        [Eye, 'soft', rule('Sa rareté vient de ses vues.', l?.pageviews != null
          ? `Consultée ${formatInt(l.pageviews)} fois le mois dernier, ${l.wikipedia_title} est Légendaire.`
          : 'Plus un article est lu, plus sa carte est rare.')],
        [Puzzle, 'soft', rechargeRule(r)],
        [Handshake, 'soft', rule('Échange avec tes amis', 'et défie-les en bataille-quiz.')],
      ]}
    />
  )
}

export async function FanAside() {
  const [s, r] = await Promise.all([showcase(), rules()])
  return <FanAsideView s={s} r={r} />
}

// Aparté du mot de passe (M mot-de-passe.html) : trois dos, la collection attend ; la réserve par wm.public_rules.
export function BackAside() {
  return (
    <AuthAside
      title={'Ta collection t\'attend'}
      scene={<BackScene />}
      facts={[[Timer, 'soft', <WithData key="r" load={rules} view={(r) => rule('Tes paquets se rechargent', `pendant ce temps\u00a0: ta réserve ${
        r ? `en garde jusqu'à ${formatInt(r.config.pack_cap_default)} pour` : 'les garde jusqu\'à'} ton retour.`)} />]]}
    />
  )
}

// Aparté de la connexion (M connexion.html) : le paquet ; recharge et réserve par wm.public_rules.
export function PackAside() {
  return (
    <AuthAside
      title={'Tes paquets t\'attendent'}
      scene={<PackScene />}
      facts={[
        [Timer, 'soft', <WithData key="p" load={rules} view={rechargeRule} />],
        [Layers, 'soft', <WithData key="r" load={rules} view={(r) => r
          ? rule(`Ta réserve en garde jusqu'à ${formatInt(r.config.pack_cap_default)}`, ', le temps que tu viennes les ouvrir.')
          : rule('Ta réserve les garde', 'jusqu\'à ce que tu viennes les ouvrir.')} />],
      ]}
    />
  )
}
