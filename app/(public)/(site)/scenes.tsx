import { cache } from 'react'
import { connection } from 'next/server'
import { CardBack } from '@/components/card/CardBack'
import { CardView } from '@/components/card/Card'
import type { CatalogCard } from '@/components/card/CardModal'
import { Aura } from '@/components/fx/Aura'
import { FloatingPack, Pedestal } from '@/components/packs/Pedestal'
import { showcaseCards } from '@/lib/catalog-cache'
import { rarityOf } from '@/lib/rarity'

// Cartes de l'accueil et des apartés, lues à la requête (connection : jamais au build, où la base n'est pas là), une fois par requête
// (cache de React) ; la lecture elle-même est en cache partagé (sharedCardsPage). null : lecture en échec, décor sans cartes.
export const showcase = cache(async () => {
  await connection()
  return showcaseCards()
})

// Une carte du catalogue, décor (aucun clic, aucune préférence lue : les cartes sensibles ou masquées sont déjà écartées). Largeur de
// son conteneur (@container), aux proportions de la vedette ; sans carte, son dos.
export function Shown({ card, className = '' }: { card: CatalogCard | null | undefined; className?: string }) {
  return (
    <div className={`@container ${className}`}>
      {card ? <CardView card={card} size="scene" hideSensitive={false} /> : <CardBack size="scene" />}
    </div>
  )
}

// Paquet sur son socle (aparté de la connexion, appel final de l'accueil).
export function PackScene({ className = '' }: { className?: string }) {
  return (
    <Pedestal className={`scene-pack ${className}`}>
      <FloatingPack />
    </Pedestal>
  )
}

// Trois cartes en éventail sur le socle (inscription, M .scene-fan) : à gauche, à droite, puis celle du centre, devant ; dos sans cartes.
export function FanScene({ cards }: { cards: (CatalogCard | undefined)[] | null }) {
  return (
    <Pedestal className="scene-fan">
      {(['f1', 'f2', 'f3'] as const).map((f, i) => <Shown key={f} card={cards?.[i]} className={`fan-c ${f}`} />)}
    </Pedestal>
  )
}

// Trois dos de carte (mot de passe, M .scene-dos) : la collection attend, face cachée.
export function BackScene() {
  return (
    <Pedestal className="scene-dos">
      {(['f1', 'f2', 'f3'] as const).map((f) => <Shown key={f} card={null} className={`fan-c ${f}`} />)}
    </Pedestal>
  )
}

// Héros de l'accueil (M .hero-scene) : trois vraies cartes au-dessus du paquet, la meilleure au centre dans son aura de brume (variante
// vitrine : nappes et halo, sans rayons) ; le paquet devant, sur le socle.
export function HeroScene({ cards }: { cards: (CatalogCard | undefined)[] | null }) {
  const center = cards?.[2]
  return (
    <Pedestal className="scene-hero">
      {center && (
        <div className="hero-aura">
          <Aura rarity={rarityOf(center.rarity).css} variant="vitrine" />
        </div>
      )}
      {(['f1', 'f2', 'f3'] as const).map((f, i) => <Shown key={f} card={cards?.[i]} className={`fan-c ${f}`} />)}
      <FloatingPack />
    </Pedestal>
  )
}
