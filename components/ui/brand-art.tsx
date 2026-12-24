import { brand } from '@/lib/brand'

// Pièce de puzzle (deux tenons, deux mortaises) dessinée par nous dans un carré de 100 : motif du dos de carte, pièces du paquet.
export const PUZZLE = 'M15 15H43a10 10 0 1 1 14 0H85V43a10 10 0 1 1 0 14V85H57a10 10 0 1 0-14 0H15V57a10 10 0 1 0 0-14Z'

// Mot-marque en SVG (emblème de carte, dos, paquet), jamais un monogramme : préfixe teinté puis reste de la marque configurée,
// centré sur (x, y) ; la taille baisse avec la longueur du nom pour tenir dans `width` unités.
export function BrandText({ x, y, max, width, prefixFill, fill = 'currentColor' }: {
  x: number
  y: number
  max: number
  width: number
  prefixFill: string
  fill?: string
}) {
  return (
    <text
      x={x}
      y={y}
      textAnchor="middle"
      // Centre de Rubik en clair : Safari n'étend pas dominant-baseline au tspan du préfixe, qui se décale.
      dy="0.3425em"
      fontSize={Math.min(max, width / brand.name.length)}
      fontWeight="800"
      fill={fill}
      style={{ fontFamily: 'var(--font-heading)' }}
    >
      {brand.prefix && <tspan fill={prefixFill}>{brand.prefix}</tspan>}
      {brand.rest}
    </text>
  )
}
