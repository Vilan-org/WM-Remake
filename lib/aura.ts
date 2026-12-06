// Aura « brume » de la révélation (M6c, V5), portée de la maquette validée (M/aura.js:10-64, M/aura.css:44-65) : calcul pur,
// sans DOM. Rendue par components/fx/Aura.tsx, dessinée par app/aura.css. Effet sur les règles du jeu : aucun.
import type { RARITY } from '@/lib/rarity'

// Palier en minuscules, suffixe des classes glow-* (lib/rarity.ts).
export type Rarity = (typeof RARITY)[number]['css']

export const NIV: Record<Rarity, number> = { c: 1, pc: 2, r: 3, sr: 4, ur: 5, l: 6 }

// Suite pseudo-aléatoire fixe (Park-Miller) : mêmes rayons et mêmes éclats à chaque rendu, au serveur comme au client.
export function suite(depart: number): () => number {
  let e = depart
  return () => (e = (e * 16807) % 2147483647) / 2147483647
}

// Rayons coniques irréguliers, chacun symétrique (transparent a − w, couleur a, transparent a + w). Centre dans [0,25 ; 0,75] du pas
// et demi-largeur ≤ 0,24 du pas : les arrêts restent croissants, sans quoi le navigateur recrée un bord dur.
export function rayons(n: number, depart: number, largeur = 1): { css: string; angles: number[] } {
  const h = suite(depart), pas = 360 / n, arrets: string[] = [], angles: number[] = []
  for (let i = 0; i < n; i++) {
    const a = (i + 0.25 + h() * 0.5) * pas, w = pas * Math.min(0.24, (0.06 + h() * 0.14) * largeur), k = Math.round((0.35 + h() * 0.65) * 100)
    angles.push(a - w, a, a + w)
    arrets.push(`transparent ${(a - w).toFixed(2)}deg`, `color-mix(in oklab, var(--rayon) ${k}%, transparent) ${a.toFixed(2)}deg`, `transparent ${(a + w).toFixed(2)}deg`)
  }
  return { css: `conic-gradient(in oklab, ${arrets.join(', ')})`, angles }
}

export type Eclat = { x: number; y: number; s: number; t: number; dl: number; i: number }

// Éclats fins, en largeurs de carte depuis son centre (carte : ±0,5 × ±0,7) : jamais sur la carte, jamais au-dessus de son bord haut
// (rareté, vues). s taille en px, t période et dl retard en s, i intensité.
export function eclats(n: number, depart: number): Eclat[] {
  const h = suite(depart), out: Eclat[] = []
  while (out.length < n) {
    const a = h() * 2 * Math.PI, r = 1.06 + h() * 0.42
    const x = Math.cos(a) * 0.5 * r * 1.38, y = Math.sin(a) * 0.7 * r * 1.06 + 0.06
    if (y < -0.62 || (Math.abs(x) < 0.58 && Math.abs(y) < 0.78)) continue
    out.push({ x, y, s: 9 + h() * 9, t: 2.6 + h() * 3.4, dl: -h() * 6, i: 0.6 + h() * 0.4 })
  }
  return out
}

// Une couche de rayons : rayons(n, depart, largeur), un tour en tr secondes ; flou et fin du masque si autres que ceux de la feuille.
export type Rayons = { n: number; depart: number; largeur?: number; tr: number; fin?: string; flou?: string }

export type Palier = {
  ceremonie: string // classes de la scène de révélation (Task 8)
  nappes: 0 | 1 | 2 // nappes de brume
  a?: Rayons // rayons sous la brume
  b?: Rayons // seconde couche, en sens inverse
  rais?: Rayons // rayons vus à travers la brume
  coeur: boolean
  onde: boolean
  eclats: number // éclats fins autour de la carte (eclats(n, 23))
  eclat?: number // flash à l'impact, opacité de crête (--eclat)
  tCarte: number // retard du retournement (s)
  dCarte: number // durée du retournement (s)
  tImpact: number // instant de l'impact (s)
  ombres: string // lumière collée à la carte (--ombres)
}

// La table de M, recopiée telle quelle : chaque palier ajoute des couches à celui d'avant ; les mêmes valeurs dans app/aura.css
// (--ombres, --t-*, --eclat) sont tenues égales par lib/aura.test.ts.
export const PALIERS: Record<Rarity, Palier> = {
  c: {
    ceremonie: 'lumiere', nappes: 0, coeur: false, onde: false, eclats: 0, tCarte: 0, dCarte: 0.55, tImpact: 0.22,
    ombres: '0 0 0 1.5px rgb(184 242 213 / .72), 0 0 26px 2px rgb(184 242 213 / .36), 0 12px 44px -8px rgb(127 224 180 / .36)',
  },
  pc: {
    ceremonie: 'lumiere souffle', nappes: 1, coeur: false, onde: false, eclats: 0, tCarte: 0, dCarte: 0.6, tImpact: 0.28,
    ombres: '0 0 0 1.5px rgb(177 207 242 / .76), 0 0 30px 3px rgb(177 207 242 / .4), 0 14px 50px -8px rgb(111 163 236 / .42)',
  },
  r: {
    ceremonie: 'lumiere iris', nappes: 2, coeur: false, onde: false, eclats: 12, tCarte: 0.15, dCarte: 0.75, tImpact: 0.45,
    ombres: '0 0 0 1.5px rgb(198 167 242 / .8), 0 0 34px 4px rgb(198 167 242 / .44), 0 16px 56px -6px rgb(155 120 238 / .48)',
  },
  sr: {
    ceremonie: 'lumiere iris', nappes: 2, coeur: false, onde: false, eclats: 18, eclat: 0.5, tCarte: 0.2, dCarte: 0.9, tImpact: 0.55,
    a: { n: 8, depart: 7, largeur: 0.75, tr: 120, fin: '70%', flou: '10px' },
    ombres: '0 0 0 1.5px #ffc2db, 0 0 38px 4px rgb(237 111 163 / .46), 0 16px 62px -6px rgb(224 80 142 / .52)',
  },
  ur: {
    ceremonie: 'lumiere iris anticipe vignette', nappes: 2, coeur: true, onde: true, eclats: 24, eclat: 0.65, tCarte: 0.35, dCarte: 0.95, tImpact: 0.72,
    a: { n: 10, depart: 13, largeur: 1.2, tr: 100 },
    ombres: '0 0 0 1.5px #ffd2a0, 0 0 42px 5px rgb(250 153 49 / .48), 0 18px 66px -6px rgb(239 106 44 / .56)',
  },
  l: {
    ceremonie: 'lumiere iris anticipe vignette', nappes: 2, coeur: true, onde: true, eclats: 32, eclat: 0.8, tCarte: 0.5, dCarte: 1, tImpact: 0.88,
    a: { n: 12, depart: 7, largeur: 1.1, tr: 60 },
    b: { n: 9, depart: 29, tr: 160, flou: '11px' },
    rais: { n: 10, depart: 53, largeur: 1.2, tr: 60, flou: '6px', fin: '92%' },
    ombres: '0 0 0 1.5px #fff1a6, 0 0 46px 6px rgb(255 225 68 / 0.5), 0 18px 70px -6px rgb(250 153 49 / 0.6)',
  },
}

// Instant de l'impact (s) pour caler le son (playFlip, playLegendary) sur le --t-impact de la feuille.
export const TIMING = Object.fromEntries(Object.entries(PALIERS).map(([r, p]) => [r, p.tImpact])) as Record<Rarity, number>

export const ceremonyClass = (rarity: Rarity) => PALIERS[rarity].ceremonie
