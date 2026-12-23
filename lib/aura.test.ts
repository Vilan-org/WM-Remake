import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, test } from 'vitest'
import { Aura } from '@/components/fx/Aura'
import type { RarityCss } from '@/lib/rarity'
import { NIV, PALIERS, TIMING, ceremonyClass, eclats, rayons, suite } from './aura'

// La table de M (M/aura.js:46-73, M/aura.css:48-65), palier par palier.
const OMBRES: Record<RarityCss, string> = {
  c: '0 0 0 1.5px rgb(184 242 213 / .72), 0 0 26px 2px rgb(184 242 213 / .36), 0 12px 44px -8px rgb(127 224 180 / .36)',
  pc: '0 0 0 1.5px rgb(177 207 242 / .76), 0 0 30px 3px rgb(177 207 242 / .4), 0 14px 50px -8px rgb(111 163 236 / .42)',
  r: '0 0 0 1.5px rgb(198 167 242 / .8), 0 0 34px 4px rgb(198 167 242 / .44), 0 16px 56px -6px rgb(155 120 238 / .48)',
  sr: '0 0 0 1.5px #ffc2db, 0 0 38px 4px rgb(237 111 163 / .46), 0 16px 62px -6px rgb(224 80 142 / .52)',
  ur: '0 0 0 1.5px #ffd2a0, 0 0 42px 5px rgb(250 153 49 / .48), 0 18px 66px -6px rgb(239 106 44 / .56)',
  l: '0 0 0 1.5px #fff1a6, 0 0 46px 6px rgb(255 225 68 / 0.5), 0 18px 70px -6px rgb(250 153 49 / 0.6)',
}
const A_SR = { n: 8, depart: 7, largeur: 0.75, tr: 120, fin: '70%', flou: '10px' }
const A_UR = { n: 10, depart: 13, largeur: 1.2, tr: 100 }
const A_L = { n: 12, depart: 7, largeur: 1.1, tr: 60 }
const B_L = { n: 9, depart: 29, tr: 160, flou: '11px' }
const RAIS_L = { n: 10, depart: 53, largeur: 1.2, tr: 60, flou: '6px', fin: '92%' }
const BRUME = ['brume', 'nappe n1', 'nappe n2']
const TABLE = {
  c: { ceremonie: 'lumiere', couches: ['halo', 'grain'], eclats: 0, eclat: undefined, temps: [0, 0.55, 0.22] },
  pc: { ceremonie: 'lumiere souffle', couches: ['brume', 'nappe n1', 'halo', 'grain'], eclats: 0, eclat: undefined, temps: [0, 0.6, 0.28] },
  r: { ceremonie: 'lumiere iris', couches: [...BRUME, 'halo', 'scint', 'grain'], eclats: 12, eclat: undefined, temps: [0.15, 0.75, 0.45] },
  sr: { ceremonie: 'lumiere iris', couches: ['rayons a', ...BRUME, 'halo', 'scint', 'grain', 'eclat'], eclats: 18, eclat: 0.5, temps: [0.2, 0.9, 0.55], a: A_SR },
  ur: {
    ceremonie: 'lumiere iris anticipe vignette', couches: ['rayons a', ...BRUME, 'halo', 'coeur', 'scint', 'grain', 'eclat', 'onde'],
    eclats: 24, eclat: 0.65, temps: [0.35, 0.95, 0.72], a: A_UR,
  },
  l: {
    ceremonie: 'lumiere iris anticipe vignette', couches: ['rayons b', 'rayons a', ...BRUME, 'rais', 'halo', 'coeur', 'scint', 'grain', 'eclat', 'onde'],
    eclats: 32, eclat: 0.8, temps: [0.5, 1, 0.88], a: A_L, b: B_L, rais: RAIS_L,
  },
} as const
const TIERS = Object.keys(TABLE) as RarityCss[]

const html = (rarity: RarityCss, variant?: 'scene' | 'vedette' | 'vitrine', child?: string) =>
  renderToStaticMarkup(createElement(Aura, { rarity, variant }, child && createElement('b', null, child)))
// Calques rendus, dans l'ordre du DOM (du fond vers la carte), sans les enveloppes ni les éclats eux-mêmes.
const layers = (h: string) => [...h.matchAll(/class="([^"]+)"/g)].map((m) => m[1]).filter((c) => !['aura', 'scene', 'tourne', 'eti'].includes(c))

describe('suite (Park-Miller)', () => {
  it('rend la même suite deux fois, dans [0, 1)', () => {
    const a = suite(42), b = suite(42)
    const xs = Array.from({ length: 1000 }, () => a())
    expect(Array.from({ length: 1000 }, () => b())).toEqual(xs)
    for (const x of xs) expect(x >= 0 && x < 1).toBe(true)
  })
})

describe('rayons', () => {
  const grille = [8, 9, 10, 12].flatMap((n) => [7, 13, 29, 53].flatMap((d) => [0.75, 1, 1.1, 1.2].map((l) => [n, d, l])))
  const table = [A_SR, A_UR, A_L, B_L, RAIS_L].map((r) => [r.n, r.depart, 'largeur' in r ? r.largeur : 1])
  test.each([...grille, ...table])('rayons(%i, %i, %f) : 3n arrêts strictement croissants dans ]0, 360[', (n, d, l) => {
    const { css, angles } = rayons(n, d, l)
    expect(css.startsWith('conic-gradient(in oklab, ')).toBe(true)
    // Les arrêts tels que le navigateur les lit (arrondis au centième), et les angles exacts.
    const arrets = [...css.matchAll(/(-?[\d.]+)deg/g)].map((m) => Number(m[1]))
    for (const v of [arrets, angles]) {
      expect(v).toHaveLength(3 * n)
      v.forEach((x, i) => expect(x > 0 && x < 360 && (i === 0 || x > v[i - 1])).toBe(true))
    }
    expect(css.match(/var\(--rayon\)/g)).toHaveLength(n)
  })
})

describe('eclats', () => {
  it('aucun éclat sur la carte ni au-dessus de son bord haut, mesures de M', () => {
    for (const e of eclats(40, 23)) {
      expect(e.y >= -0.62 && (Math.abs(e.x) >= 0.58 || Math.abs(e.y) >= 0.78)).toBe(true)
      expect(e.s >= 9 && e.s <= 18 && e.t >= 2.6 && e.t <= 6 && e.dl <= 0 && e.dl >= -6 && e.i >= 0.6 && e.i <= 1).toBe(true)
    }
  })
  it.each([12, 18, 24, 32])('eclats(%i, 23) en rend autant', (n) => expect(eclats(n, 23)).toHaveLength(n))
})

describe('PALIERS : la table de M', () => {
  test.each(TIERS)('%s : cérémonie, rayons, éclats, flash, temps, ombres', (r) => {
    const t = TABLE[r], p = PALIERS[r]
    expect(ceremonyClass(r)).toBe(t.ceremonie)
    expect([p.a, p.b, p.rais]).toEqual(['a' in t ? t.a : undefined, 'b' in t ? t.b : undefined, 'rais' in t ? t.rais : undefined])
    expect([p.eclats, p.eclat]).toEqual([t.eclats, t.eclat])
    expect([p.tCarte, p.dCarte, p.tImpact]).toEqual(t.temps)
    expect(TIMING[r]).toBe(t.temps[2])
    expect(p.ombres).toBe(OMBRES[r])
  })
  it('rayons courts en SR, longs dès UR ; b et rais seulement en L ; souffle en PC seul ; iris dès R ; anticipe et vignette dès UR', () => {
    expect(PALIERS.sr.a).toMatchObject({ largeur: 0.75, fin: '70%' })
    for (const r of ['ur', 'l'] as const) expect(PALIERS[r].a?.largeur).toBeGreaterThan(1)
    for (const r of TIERS) {
      const cls = ceremonyClass(r).split(' ')
      expect([!!PALIERS[r].b, !!PALIERS[r].rais]).toEqual([r === 'l', r === 'l'])
      expect(cls.includes('souffle')).toBe(r === 'pc')
      expect(cls.includes('iris')).toBe(NIV[r] >= 3)
      expect([cls.includes('anticipe'), cls.includes('vignette')]).toEqual([NIV[r] >= 5, NIV[r] >= 5])
    }
  })
})

describe('Aura', () => {
  test.each(TIERS)('%s (scène) : calques de la table dans l\'ordre de M, décor caché aux lecteurs d\'écran', (r) => {
    const h = html(r)
    expect(h.startsWith(`<div class="aura" data-rarete="${r}" data-variant="scene"><div class="scene" aria-hidden="true">`)).toBe(true)
    expect(layers(h)).toEqual(TABLE[r].couches)
    // Rayons de M à départs fixes : mêmes rayons pour toutes les cartes du palier.
    for (const k of ['a', 'b', 'rais'] as const) {
      const p = PALIERS[r][k]
      if (!p) continue
      expect(h).toContain(`<div class="tourne" style="--tr:${p.tr}s"><i style="--conique:${rayons(p.n, p.depart, p.largeur).css}${p.flou ? `;--flou:${p.flou}` : ''}${p.fin ? `;--fin:${p.fin}` : ''}"></i></div>`)
    }
  })
  test.each(TIERS)('%s : éclats de M, un tiers allumé au repos', (r) => {
    const etis = [...html(r).matchAll(/<i class="eti" style="([^"]+)"/g)].map((m) => m[1])
    const attendus = eclats(TABLE[r].eclats, 23)
    expect(etis).toHaveLength(attendus.length)
    etis.forEach((s, k) => {
      const e = attendus[k]
      expect(s).toBe(`--x:${e.x.toFixed(3)};--y:${e.y.toFixed(3)};--s:${e.s.toFixed(1)}px;--t:${e.t.toFixed(2)}s;--dl:${e.dl.toFixed(2)}s;--i:${e.i.toFixed(2)};--o0:${k % 3 ? 0 : e.i.toFixed(2)}`)
    })
  })
  it('chaque palier ajoute des calques à celui d\'avant', () => {
    const tri = [...TIERS].sort((x, y) => NIV[x] - NIV[y])
    tri.slice(1).forEach((r, k) => expect(layers(html(r))).toEqual(expect.arrayContaining(layers(html(tri[k])))))
  })
  test.each(['vedette', 'vitrine'] as const)('%s : aura adoucie de la vitrine de M, nappes et halo seulement', (v) => {
    expect(layers(html('c', v))).toEqual(['halo'])
    expect(layers(html('pc', v))).toEqual(['brume', 'nappe n1', 'halo'])
    for (const r of ['r', 'sr', 'ur', 'l'] as const) expect(layers(html(r, v))).toEqual([...BRUME, 'halo'])
    expect(html('l', v)).toContain(`data-variant="${v}"`)
  })
  it('les enfants (la carte) sont hors du décor', () => {
    expect(html('sr', 'vedette', 'carte')).toMatch(/<\/div><b>carte<\/b><\/div>$/)
  })
})

// Feuille de l'aura, lue comme texte (sans commentaires).
const css = readFileSync(new URL('../app/aura.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
function bloc(src: string, from: number): [string, number] {
  const open = src.indexOf('{', from)
  for (let i = open, n = 0; i < src.length; i++) {
    if (src[i] === '{') n++
    else if (src[i] === '}' && --n === 0) return [src.slice(open + 1, i), i + 1]
  }
  throw new Error(`accolade non fermée après ${from}`)
}
const MOUVEMENT = /@media\s*\(prefers-reduced-motion:\s*no-preference\)/
let reste = css, hors = '', mouvement = ''
for (let i; (i = reste.search(MOUVEMENT)) >= 0;) {
  const [dedans, fin] = bloc(reste, i)
  hors += reste.slice(0, i)
  mouvement += dedans
  reste = reste.slice(fin)
}
hors += reste

describe('app/aura.css', () => {
  test.each(TIERS)('[data-rarete="%s"] pose les ombres, les temps et le flash de PALIERS', (r) => {
    const decl = css.match(new RegExp(`\\[data-rarete="${r}"\\]\\s*\\{([^}]*)\\}`))?.[1] ?? ''
    const val = (v: string) => decl.match(new RegExp(`${v}:\\s*([^;]+);`))?.[1].replace(/\s+/g, ' ').trim()
    const p = PALIERS[r]
    expect(val('--ombres')).toBe(p.ombres)
    expect(['--t-carte', '--d-carte', '--t-impact'].map((v) => parseFloat(val(v) ?? ''))).toEqual([p.tCarte, p.dCarte, p.tImpact])
    expect(val('--eclat') && parseFloat(val('--eclat')!)).toBe(p.eclat)
  })
  it('garde du mouvement : images-clés en transform et opacity, toute animation sous no-preference, grain immobile, éclats figés à --o0', () => {
    expect(mouvement).not.toBe('')
    expect(hors).not.toMatch(/@keyframes/)
    expect(hors).not.toMatch(/(^|[\s;{])animation(-[a-z-]+)?\s*:/)
    const cles = [...mouvement.matchAll(/@keyframes\s+([\w-]+)/g)]
    expect(cles.length).toBeGreaterThan(0)
    for (const m of cles) {
      const props = [...bloc(mouvement, m.index)[0].matchAll(/([\w-]+)\s*:/g)].map((p) => p[1])
      expect(props.length, m[1]).toBeGreaterThan(0)
      for (const p of props) expect(['transform', 'opacity'], `${m[1]} : ${p}`).toContain(p)
    }
    expect(mouvement).not.toMatch(/\.grain\b/)
    expect(hors.match(/\.eti\s*\{([^}]*)\}/)?.[1]).toMatch(/opacity:\s*var\(--o0\)/)
    expect(mouvement.match(/\.rayons\.b \.tourne\s*\{([^}]*)\}/)?.[1]).toMatch(/\breverse\b/)
  })
})
