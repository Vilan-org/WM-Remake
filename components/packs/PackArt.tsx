import { useId } from 'react'
import { BrandText, PUZZLE } from '@/components/ui/brand-art'
import type { RarityCss } from '@/lib/rarity'

// Feuille de 200 × 290 crantée en haut et en bas (dents de 8 unités).
const EDGE = (() => {
  let d = 'M4 16V5'
  for (let x = 4; x < 196; x += 8) d += `L${x + 4} 1L${x + 8} 5`
  d += 'V285'
  for (let x = 196; x > 4; x -= 8) d += `L${x - 4} 289L${x - 8} 285`
  return `${d}Z`
})()

// Pièces pastel des six raretés, posées en bordure : [rareté, x, y, échelle, angle].
const PIECES: [RarityCss, number, number, number, number][] = [
  ['r', 16, 14, 0.56, -18], ['c', 144, 30, 0.55, 24], ['ur', -14, 112, 0.56, 12],
  ['l', 152, 146, 0.56, -30], ['pc', -8, 208, 0.56, 30], ['sr', 148, 222, 0.55, -8],
]

const pearl = (css: string, p: number) => ({ stopColor: `color-mix(in oklab, var(--color-rarity-${css}) ${p}%, white)` })

// Notre paquet (M pack()), dessiné à la main : feuille nacrée, pièces de puzzle, mot-marque de la marque configurée, sertissages.
// Décor seulement : le nombre de cartes est dit par l'appelant, jamais écrit dans le dessin. fill : la largeur du parent (socle de /pulls).
export function PackArt({ size = 'lg' }: { size?: 'lg' | 'sm' | 'fill' }) {
  // Identifiants propres à chaque paquet : deux paquets d'une même page ne partagent pas leurs dégradés.
  const id = useId()
  const url = (name: string) => `url(#${id}${name})`
  return (
    <svg viewBox="0 0 200 290" aria-hidden="true" className={`block h-auto overflow-visible ${{ lg: 'w-[258px]', sm: 'w-[156px]', fill: 'w-full' }[size]}`}>
      <defs>
        <clipPath id={`${id}clip`}>
          <path d={EDGE} />
        </clipPath>
        <linearGradient id={`${id}pearl`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="white" />
          <stop offset=".3" style={pearl('pc', 22)} />
          <stop offset=".55" style={pearl('r', 18)} />
          <stop offset=".8" style={pearl('c', 26)} />
          <stop offset="1" style={pearl('l', 18)} />
        </linearGradient>
        {/* Bombé de la feuille : bords assombris, à gauche et à droite puis en haut et en bas. */}
        <linearGradient id={`${id}pillow`} x1="0" x2="1">
          <stop offset="0" stopOpacity=".2" />
          <stop offset=".09" stopOpacity="0" />
          <stop offset=".86" stopOpacity="0" />
          <stop offset="1" stopOpacity=".2" />
        </linearGradient>
        <linearGradient id={`${id}pillow-v`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopOpacity=".1" />
          <stop offset=".1" stopOpacity="0" />
          <stop offset=".9" stopOpacity="0" />
          <stop offset="1" stopOpacity=".12" />
        </linearGradient>
        <linearGradient id={`${id}hi`} x1="0" x2="1">
          <stop offset=".1" stopColor="white" stopOpacity="0" />
          <stop offset=".18" stopColor="white" stopOpacity=".75" />
          <stop offset=".27" stopColor="white" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${id}sweep`} x1="0" x2="1">
          <stop offset="0" stopColor="white" stopOpacity="0" />
          <stop offset=".5" stopColor="white" stopOpacity=".9" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </linearGradient>
        <pattern id={`${id}crimp`} width="4" height="4" patternUnits="userSpaceOnUse">
          <rect width="1.6" height="4" fillOpacity=".12" />
        </pattern>
        <path id={`${id}pz`} d={PUZZLE} />
      </defs>
      <g clipPath={url('clip')}>
        <rect width="200" height="290" fill={url('pearl')} />
        {PIECES.map(([css, x, y, s, a]) => (
          <use
            key={css}
            href={`#${id}pz`}
            style={{ fill: `color-mix(in oklab, var(--color-rarity-${css}) 80%, white)` }}
            stroke="white"
            strokeOpacity=".75"
            strokeWidth="4"
            transform={`translate(${x} ${y}) scale(${s}) rotate(${a} 50 50)`}
          />
        ))}
        <rect width="200" height="290" fill={url('hi')} />
        {/* Pièce sombre au centre, sans lettre : la marque s'écrit en entier dessous. Préfixe accent-edge sur la nacre, sous 4,5:1 :
            un logotype, exempté de contraste (WCAG 1.4.3), dans un dessin aria-hidden. */}
        <use href={`#${id}pz`} fill="var(--color-surface)" transform="translate(40 62) scale(1.2)" />
        <BrandText x={100} y={204} max={24} width={230} prefixFill="var(--color-accent-edge)" fill="var(--color-surface)" />
        <rect width="200" height="290" fill={url('pillow')} />
        <rect width="200" height="290" fill={url('pillow-v')} />
        <rect width="200" height="16" fill="white" fillOpacity=".5" />
        <rect width="200" height="16" fill={url('crimp')} />
        <rect y="274" width="200" height="16" fill="white" fillOpacity=".5" />
        <rect y="274" width="200" height="16" fill={url('crimp')} />
        <path d="M0 16.5H200M0 273.5H200" stroke="black" strokeOpacity=".1" />
        <g className="pack-sweep">
          <rect y="-60" width="80" height="420" fill={url('sweep')} opacity=".75" transform="rotate(20 40 150)" />
        </g>
      </g>
      <path d={EDGE} fill="none" stroke="black" strokeOpacity=".14" />
    </svg>
  )
}
