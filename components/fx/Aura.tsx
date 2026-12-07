import { memo, type CSSProperties, type ReactNode } from 'react'
import { PALIERS, eclats, rayons, type Rayons } from '@/lib/aura'
import type { RarityCss } from '@/lib/rarity'

// Variables CSS posées en style ; une valeur absente n'est pas écrite.
const vars = (v: Record<`--${string}`, string | undefined>) => v as CSSProperties

// Parent qui tourne (transform seul), enfant flou statique : le flou est rastérisé une fois.
function Tourne({ r }: { r: Rayons }) {
  return (
    <div className="tourne" style={vars({ '--tr': `${r.tr}s` })}>
      <i style={vars({ '--conique': rayons(r.n, r.depart, r.largeur).css, '--flou': r.flou, '--fin': r.fin })} />
    </div>
  )
}

// Aura « brume » d'une carte (M/aura.js:45-64), calques du fond vers la carte. scene : la révélation, complète ; vedette et vitrine :
// l'aura adoucie de la vitrine de M (profil.html:138-142), nappes et halo seulement. Rayons et éclats de M à départs fixes : les mêmes
// pour toutes les cartes d'un palier. Sans enfant, elle couvre son parent positionné, derrière la carte (app/aura.css).
// memo : la révélation se rend à chaque pas du glisser, l'aura ne change pas.
export const Aura = memo(function Aura({ rarity, variant = 'scene', children }: { rarity: RarityCss; variant?: 'scene' | 'vedette' | 'vitrine'; children?: ReactNode }) {
  const p = PALIERS[rarity]
  const full = variant === 'scene'
  return (
    <div className="aura" data-rarete={rarity} data-variant={variant}>
      <div className="scene" aria-hidden="true">
        {full && p.b && <div className="rayons b"><Tourne r={p.b} /></div>}
        {full && p.a && <div className="rayons a"><Tourne r={p.a} /></div>}
        {p.nappes > 0 && (
          <div className="brume">
            <div className="nappe n1" />
            {p.nappes > 1 && <div className="nappe n2" />}
            {full && p.rais && <div className="rais"><Tourne r={p.rais} /></div>}
          </div>
        )}
        <div className="halo" />
        {full && p.coeur && <div className="coeur" />}
        {full && p.eclats > 0 && (
          <div className="scint">
            {/* Un tiers des éclats reste allumé au repos (mouvement réduit, captures figées). */}
            {eclats(p.eclats, 23).map((e, k) => (
              <i key={k} className="eti" style={vars({
                '--x': e.x.toFixed(3), '--y': e.y.toFixed(3), '--s': `${e.s.toFixed(1)}px`, '--t': `${e.t.toFixed(2)}s`,
                '--dl': `${e.dl.toFixed(2)}s`, '--i': e.i.toFixed(2), '--o0': k % 3 ? '0' : e.i.toFixed(2),
              })} />
            ))}
          </div>
        )}
        {full && <div className="grain" />}
        {full && p.eclat !== undefined && <div className="eclat" />}
        {full && p.onde && <div className="onde" />}
      </div>
      {children}
    </div>
  )
})
