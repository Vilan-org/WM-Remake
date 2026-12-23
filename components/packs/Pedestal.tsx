import type { ReactNode } from 'react'
import { PackArt } from './PackArt'

// Socle lumineux des scènes de paquet (M .socle : faisceau, socle, ombre ; classes de app/globals.css) : le repos de /pulls, les apartés
// des pages d'accès et l'accueil. Décor seulement ; children flotte dessus (FloatingPack, cartes en éventail).
export function Pedestal({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div aria-hidden="true" className={`pack-zone ${className}`}>
      <div className="stage-beam" />
      <div className="stage-pedestal"><i /></div>
      <div className="stage-shadow" />
      {children}
    </div>
  )
}

// Paquet incliné qui flotte sur le socle ; shake : il tremble pendant l'ouverture (rotate, jamais en mouvement réduit).
export function FloatingPack({ shake, className = '' }: { shake?: boolean; className?: string }) {
  return (
    <div className={`pack-float ${className}`}>
      <div className={`pack-tilt${shake ? ' motion-safe:animate-pack-shake' : ''}`}>
        <PackArt size="fill" />
      </div>
    </div>
  )
}
