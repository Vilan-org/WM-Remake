import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'

const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8')
const theme = css.match(/@theme[^{]*\{([^}]*)\}/)?.[1] ?? ''

function resolve(token: string): string {
  if (token.startsWith('#')) return token
  const m = theme.match(new RegExp(`(?:^|\\s)${token}:\\s*(#[0-9a-f]{6})\\s*;`))
  if (!m) throw new Error(`${token} absent du bloc @theme (ou pas en hex à 6 chiffres)`)
  return m[1]
}

// WCAG 2.2, luminance relative et rapport de contraste.
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const RARITIES = ['c', 'pc', 'r', 'sr', 'ur', 'l']
const pairs: [fg: string, bg: string, min: number][] = [
  ['--color-foreground', '--color-background', 4.5],
  ['--color-foreground', '--color-surface', 4.5],
  ['--color-accent', '--color-background', 4.5],
  ['--color-accent-foreground', '--color-accent', 4.5], // boutons primary, play et playSm (#062b1e sur #34d399)
  ['#1a1033', '#a78bfa', 4.5], // bouton proCta
  ['--color-coin', '--color-surface', 4.5], // montants en pièce sur le panneau
  ...RARITIES.map(r => ['#0d1117', `--color-rarity-${r}`, 4.5] as [string, string, number]), // texte du badge, R§6.4
  // Règle des teintes foncées (docs/DESIGN.md) : texte blanc dessus, sauf L (orange clair) qui prend l'encre noire.
  ...RARITIES.slice(0, 5).map(r => ['#ffffff', `--color-rarity-${r}-dark`, 4.5] as [string, string, number]),
  ['#0d1117', '--color-rarity-l-dark', 4.5],
]

// Fusion d'un texte à opacité `a` sur un fond opaque, comme le navigateur (sRGB).
function over(fg: string, a: number, bg: string): string {
  const ch = (h: string, i: number) => parseInt(h.slice(i, i + 2), 16)
  return '#' + [1, 3, 5].map(i => Math.round(a * ch(fg, i) + (1 - a) * ch(bg, i)).toString(16).padStart(2, '0')).join('')
}

// Fonds recréés (D§8.5) : le texte noir de la carte (Card.tsx) doit tenir sur chacun.
const bgRules = css.slice(css.indexOf('.rarity-bg-c,'), css.indexOf('.legendary-shimmer-sheen {'))
const cardInk: [label: string, fg: string, a: number][] = [
  ['titre et stats, text-black', '#000000', 1],
  ['stats, text-black/90', '#000000', 0.9],
  // neutral-900 de Tailwind 4 : oklch(20.5% 0 0). Sert aussi à l'extrait de la modale : le neutral-800/88 d'origine fait 4,45:1 sur SR.
  ['description et extrait, text-neutral-900/90', '#171717', 0.9],
]

describe('fonds de rareté recréés', () => {
  it('ne posent que des voiles blancs : leur point le plus sombre est la couleur de rareté', () => {
    for (const r of RARITIES) expect(bgRules).toContain(`.rarity-bg-${r}`)
    expect(bgRules).toContain('rgb(255 255 255 /')
    expect(bgRules.match(/rgb\((?!255 255 255 )[^)]*\)/g)).toBeNull()
    expect(bgRules.match(/stroke='(?!white')[^']*'/g)).toBeNull()
    expect(bgRules).not.toMatch(/#[0-9a-f]{3,6}\b|black/i)
  })
  // Pire cas : la couleur de rareté sous le dégradé from-black/10 de la carte (il ne vaut plus que 1 % au bord de la zone texte).
  it.each(RARITIES.flatMap(r => cardInk.map(([label, fg, a]) => [r, label, fg, a] as const)))(
    'rarity-bg-%s : %s ≥ 4,5:1', (r, _label, fg, a) => {
      const bg = over('#000000', 0.1, resolve(`--color-rarity-${r}`))
      expect(contrast(over(fg, a, bg), bg)).toBeGreaterThanOrEqual(4.5)
    })
})

// Textes colorés de la modale de carte, sur le panneau card-frame.
const modalPairs: [fg: string, bg: string, min: number][] = [
  ...RARITIES.map(r => [`--color-rarity-${r}`, '--color-surface', 4.5] as [string, string, number]), // libellé de rareté
  ['#ff6467', '--color-surface', 4.5], // ATK, red-400 de Tailwind 4 (le red-700 d'origine fait 2,7:1)
  ['#51a2ff', '--color-surface', 4.5], // DEF, blue-400 (le blue-700 d'origine fait 2,6:1)
  ['#c4b4ff', over('#8e51ff', 0.2, resolve('--color-surface-light')), 4.5], // PRO : violet-300 sur violet-500/20
  ['#c4b4ff', '--color-accent-foreground', 4.5], // PRO, onglet Marché actif
  ['--color-accent', over(resolve('--color-accent'), 0.1, resolve('--color-surface')), 4.5], // « Ajouter à ma liste de souhaits », accent doux
  ['--color-accent-light', over(resolve('--color-accent'), 0.15, resolve('--color-surface-light')), 4.5], // option active de la liste d'étiquettes
  // Contours seuls repères (WCAG 1.4.11) : champ d'étiquette et bouton « Défausser », blanc cassé à 40 %.
  [over(resolve('--color-foreground'), 0.4, resolve('--color-surface-light')), '--color-surface-light', 3],
  [over(resolve('--color-foreground'), 0.4, resolve('--color-surface')), '--color-surface', 3],
]

describe('modale de carte', () => {
  it.each(modalPairs)('%s sur %s ≥ %s:1', (fg, bg, min) =>
    expect(contrast(resolve(fg), resolve(bg))).toBeGreaterThanOrEqual(min))
})

describe('jetons de design', () => {
  it('le calcul de contraste suit WCAG', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5)
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2)
  })
  it.each(pairs)('%s sur %s ≥ %s:1', (fg, bg, min) =>
    expect(contrast(resolve(fg), resolve(bg))).toBeGreaterThanOrEqual(min))
  it('valeurs imposées par le recap §6.1', () => {
    expect(resolve('--color-background')).toBe('#0d0d0d')
    expect(resolve('--color-accent')).toBe('#34d399')
    expect(RARITIES.map(r => resolve(`--color-rarity-${r}`)))
      .toEqual(['#b8f2d5', '#b1cff2', '#c6a7f2', '#ed6fa3', '#fa9931', '#ffe144'])
    expect(RARITIES.map(r => resolve(`--color-rarity-${r}-dark`)))
      .toEqual(['#2b7d58', '#2c5c99', '#6439b8', '#a8235b', '#9a4f05', '#fa9931'])
  })
})

// /pulls (PackStock, PackOpening, ProDailyBlock) : textes et repères sur la page (graphite) ou le panneau.
const fg = (a: number, bg: string) => over(resolve('--color-foreground'), a, resolve(bg))
// Fond de la cérémonie au centre (app/aura.css) : la teinte extérieure --h2 de la rareté à 7 % sur le graphite ; rangée des cartes à 80 %.
const aura = readFileSync(new URL('../app/aura.css', import.meta.url), 'utf8')
const FOND = (r: string) => {
  // En hex, ou un jeton du thème (var(--color-…)).
  const m = aura.match(new RegExp(`\\[data-rarete="${r}"\\]\\s*\\{[^}]*--h2:\\s*(?:(#[0-9a-f]{6})|var\\((--[\\w-]+)\\))`))
  if (!m) throw new Error(`--h2 de ${r} absent de app/aura.css`)
  return over(resolve(m[1] ?? m[2]), 0.07, resolve('--color-background'))
}
const ROW = over(resolve('--color-surface'), 0.8, resolve('--color-background'))
const BILAN = (r: string) => over(resolve('--color-surface'), 0.85, FOND(r))
const pullsPairs: [label: string, fg: string, bg: string, min: number][] = [
  ['compteur « Carte » et libellés, /70 sur la page', fg(0.7, '--color-background'), '--color-background', 4.5],
  ['« paquets disponibles », /70 sur le panneau', fg(0.7, '--color-surface'), '--color-surface', 4.5],
  ['bouton désactivé (Ouvrir), /60 sur surface claire', fg(0.6, '--color-surface-light'), '--color-surface-light', 4.5],
  ['« Nouvelle », émeraude clair sur émeraude à 15 %', '--color-accent-light', over(resolve('--color-accent'), 0.15, resolve('--color-background')), 4.5],
  ['« Brillante », amber-200 sur amber-300 à 15 %', '#fee685', over('#ffd236', 0.15, resolve('--color-background')), 4.5],
  ['« Réservé aux membres Pro », violet-300 sur le panneau', '#c4b4ff', '--color-surface', 4.5],
  ['« Récupérer », violet-200 sur violet-500 à 20 %', '#ddd6ff', over('#8e51ff', 0.2, resolve('--color-surface')), 4.5],
  ['erreur, red-400 sur la page', '#ff6467', '--color-background', 4.5],
  // Bouton en cours (aria-disabled:opacity-80) : texte et fond fondus ensemble sur la page ou le panneau.
  ['« Ouverture… », opacité 80 %', over(resolve('--color-accent-foreground'), 0.8, resolve('--color-background')), over(resolve('--color-accent'), 0.8, resolve('--color-background')), 4.5],
  ['« Récupération… », opacité 80 %', over('#ddd6ff', 0.8, resolve('--color-surface')), over(over('#8e51ff', 0.2, resolve('--color-surface')), 0.8, resolve('--color-surface')), 4.5],
  // Repères non textuels (WCAG 1.4.11) : contour des boutons ronds et points des cartes vues (sous la rangée, sur sa bande à 80 %).
  ['contour des boutons ronds, /40', fg(0.4, '--color-background'), '--color-background', 3],
  ['point d\'une carte vue, /60 sur la rangée', over(resolve('--color-foreground'), 0.6, ROW), ROW, 3],
  // Cérémonie (E19) : textes sur son fond au plus clair, pour chaque rareté.
  ...RARITIES.flatMap((r) => [
    [`compteur « Carte N / n », /70 sur le fond ${r}`, over(resolve('--color-foreground'), 0.7, FOND(r)), FOND(r), 4.5],
    // Numéro du compteur en accent (22 px, 20 au téléphone, extra-gras : grand texte) ; « Brillante » en Badge gold à côté du nom.
    [`numéro du compteur, accent sur le fond ${r}`, '--color-accent', FOND(r), 3],
    [`« Brillante », pièce sur pièce à 15 % sur le fond ${r}`, '--color-coin', over(resolve('--color-coin'), 0.15, FOND(r)), 4.5],
    [`ligne des seuils, /80 sur le fond ${r}`, over(resolve('--color-foreground'), 0.8, FOND(r)), FOND(r), 4.5],
    [`« Encore N cartes », /70 sur le fond ${r}`, over(resolve('--color-foreground'), 0.7, FOND(r)), FOND(r), 4.5],
    // Nom de rareté en grand texte (30 px, 24 au téléphone, gras) : 3:1.
    [`nom « ${r} » dans sa teinte sur son fond`, `--color-rarity-${r}`, FOND(r), 3],
    // Récapitulatif (Task 9) : légende « Carte k » sous chaque carte ; « n doublons » sur le bilan (surface à 85 % sur le fond).
    [`légende « Carte k », /60 sur le fond ${r}`, over(resolve('--color-foreground'), 0.6, FOND(r)), FOND(r), 4.5],
    [`« n doublons », /80 sur le bilan du fond ${r}`, over(resolve('--color-foreground'), 0.8, BILAN(r)), BILAN(r), 4.5],
    // Aide « Comment ça marche ? » : nom du palier dans sa teinte sur l'échelle (surface claire).
    [`nom « ${r} » de l'échelle de l'aide, sur surface claire`, `--color-rarity-${r}`, '--color-surface-light', 4.5],
  ] as [string, string, string, number][]),
  // Pastilles du bilan : texte /80 sur la teinte de la rareté à 9 %, sur le bilan de n'importe quel fond (celui de la meilleure carte).
  ...RARITIES.flatMap((r) => RARITIES.map((b) => {
    const chip = over(resolve(`--color-rarity-${r}`), 0.09, BILAN(b))
    return [`pastille ${r} du bilan, /80 sur sa teinte à 9 %, fond ${b}`, over(resolve('--color-foreground'), 0.8, chip), chip, 4.5] as [string, string, string, number]
  })),
]

describe('page des paquets', () => {
  it.each(pullsPairs)('%s', (_label, a, b, min) => expect(contrast(resolve(a), resolve(b))).toBeGreaterThanOrEqual(min))
})

// /collection : pastilles de rareté (fond inline inerte, donc le graphite dessous), pleines ou atténuées dès qu'un filtre est posé.
// L'opacity-50 d'origine ferait 2,5:1 pour SR : 80 % est le plus bas qui tienne 4,5:1 pour les six raretés.
describe('page de la collection', () => {
  it.each(RARITIES.flatMap(r => [1, 0.8].map(a => [r, a] as const)))('pastille %s à l\'opacité %s ≥ 4,5:1', (r, a) => {
    const bg = resolve('--color-background')
    expect(contrast(over(resolve(`--color-rarity-${r}`), a, bg), bg)).toBeGreaterThanOrEqual(4.5)
  })
  it.each(RARITIES)('pastille %s pressée, sur sa teinte à 20 % ≥ 4,5:1', (r) => {
    const c = resolve(`--color-rarity-${r}`)
    expect(contrast(c, over(c, 0.2, resolve('--color-background')))).toBeGreaterThanOrEqual(4.5)
  })
  it('l\'opacity-50 d\'origine échouerait (SR)', () => {
    const bg = resolve('--color-background')
    expect(contrast(over(resolve('--color-rarity-sr'), 0.5, bg), bg)).toBeLessThan(4.5)
  })
  // RarityCount (récapitulatif d'un paquet, statistiques d'un profil) : /80 sur la teinte du palier à 9 %, posée sur la page ou le panneau.
  it.each(RARITIES.flatMap((r) => ['--color-background', '--color-surface'].map((on) => [r, on] as const)))('compte de la rareté %s, /80 sur sa teinte à 9 %% de %s ≥ 4,5:1', (r, on) => {
    const chip = over(resolve(`--color-rarity-${r}`), 0.09, resolve(on))
    expect(contrast(over(resolve('--color-foreground'), 0.8, chip), chip)).toBeGreaterThanOrEqual(4.5)
  })
  it('bouton désactivé (pagination, sélection vide), /60 sur la page et sur le panneau', () => {
    expect(contrast(fg(0.6, '--color-background'), resolve('--color-background'))).toBeGreaterThanOrEqual(4.5)
    expect(contrast(fg(0.6, '--color-surface'), resolve('--color-surface'))).toBeGreaterThanOrEqual(4.5)
  })
  it('contour d\'une pastille pressée (sa couleur) ≥ 3:1 sur le graphite', () => {
    for (const r of RARITIES) expect(contrast(resolve(`--color-rarity-${r}`), resolve('--color-background'))).toBeGreaterThanOrEqual(3)
  })
  // Confirmation de la défausse en masse (SelectionBar) : blanc sur red-700, red-800 au survol, opacité 80 % en cours, sur le panneau.
  it('« Défausser » de la confirmation, blanc sur rouge ≥ 4,5:1 au repos, au survol et en cours', () => {
    const surface = resolve('--color-surface')
    expect(contrast('#ffffff', '#c10007')).toBeGreaterThanOrEqual(4.5)
    expect(contrast('#ffffff', '#9f0712')).toBeGreaterThanOrEqual(4.5)
    expect(contrast(over('#ffffff', 0.8, surface), over('#c10007', 0.8, surface))).toBeGreaterThanOrEqual(4.5)
  })
  // Task 10 : « Nouvelles » (pill, sur la page), gain « +n W » (Gain), panneau de confirmation de la défausse dans la modale.
  const page = resolve('--color-background')
  const accentOn = (a: number) => over(resolve('--color-accent'), a, page)
  const confirm = over('#ff6467', 0.07, resolve('--color-surface'))
  it.each([
    ['« Nouvelles » au repos, texte sur émeraude à 10 %', '--color-foreground', accentOn(0.1)],
    ['« Nouvelles » survolée, texte sur émeraude à 20 %', '--color-foreground', accentOn(0.2)],
    ['« Nouvelles » pressée (pressedTone), émeraude clair sur émeraude à 15 %', '--color-accent-light', accentOn(0.15)],
    ['« +n W » de la barre, pièce sur pièce à 15 % sur surface claire', '--color-coin', over(resolve('--color-coin'), 0.15, resolve('--color-surface-light'))],
    ['« +n W » sur « Défausser », blanc sur voile noir à 25 % sur red-700', '#ffffff', over('#000000', 0.25, '#c10007')],
    ['« +n W » sur « Défausser » survolé, blanc sur voile noir à 25 % sur red-800', '#ffffff', over('#000000', 0.25, '#9f0712')],
    ['titre de la confirmation, texte sur red-400 à 7 % sur le panneau', '--color-foreground', confirm],
    ['« Tu gagneras… », /80 sur red-400 à 7 % sur le panneau', over(resolve('--color-foreground'), 0.8, confirm), confirm],
  ])('%s ≥ 4,5:1', (_label, c, bg) => expect(contrast(resolve(c), resolve(bg))).toBeGreaterThanOrEqual(4.5))
})

// /settings et /global-collection : textes dans les panneaux card-frame des sections et de l'en-tête du catalogue.
describe('paramètres et catalogue', () => {
  it.each([
    ['« Pseudo modifié. », émeraude clair sur le panneau', '--color-accent-light', '--color-surface'],
    ['erreur de champ (FormError), red-300 sur le panneau', '#ffa2a2', '--color-surface'],
    ['aide sous un champ ou une case, /70 sur le panneau', fg(0.7, '--color-surface'), '--color-surface'],
    ['bouton principal inactif, /60 sur surface claire', fg(0.6, '--color-surface-light'), '--color-surface-light'],
  ])('%s ≥ 4,5:1', (_label, c, bg) => expect(contrast(resolve(c), resolve(bg))).toBeGreaterThanOrEqual(4.5))
  // Signet d'une carte du catalogue (Card.tsx, PASTILLE) : pastille de la page à 75 % sur l'image, au pire sur du blanc ; icône
  // (non textuelle, WCAG 1.4.11) blanche au repos, émeraude claire une fois pressée.
  it('icône du signet sur sa pastille, au repos et pressée ≥ 3:1', () => {
    const pastille = over(resolve('--color-background'), 0.75, '#ffffff')
    for (const c of ['#ffffff', '--color-accent-light']) expect(contrast(resolve(c), pastille)).toBeGreaterThanOrEqual(3)
  })
  it('case cochée (accent natif) sur le panneau ≥ 3:1, onglet actif (accent sur la page) ≥ 4,5:1', () => {
    expect(contrast(resolve('--color-accent'), resolve('--color-surface'))).toBeGreaterThanOrEqual(3)
    expect(contrast(resolve('--color-accent'), resolve('--color-background'))).toBeGreaterThanOrEqual(4.5)
  })
})

// /marketplace : onglet actif (amber-600, sur la page) ; tuiles card-frame, au repos (surface) et survolées (surface claire).
describe('page du marché', () => {
  it('onglet actif, amber-600 sur la page ≥ 4,5:1', () => expect(contrast('#e17100', resolve('--color-background'))).toBeGreaterThanOrEqual(4.5))
  it.each(['--color-surface', '--color-surface-light'].flatMap((bg) => [
    ['compte à rebours, amber-600', bg, '#e17100'],
    ['libellés, /70', bg, fg(0.7, bg)],
    ['« Possédée », « En tête », « Gagnée », émeraude clair', bg, '--color-accent-light'],
    ['« Surenchéri », red-300', bg, '#ffa2a2'],
  ]))('%s, sur %s ≥ 4,5:1', (_label, bg, c) => expect(contrast(resolve(c), resolve(bg))).toBeGreaterThanOrEqual(4.5))
  // M6c (Task 13a) : rubans des tuiles (encre sur leur teinte, « Perdue » au neutre de Badge), message du quota (/80 et red-300 sur le
  // panneau), emplacements libres (/70 sur la page).
  it.each([
    ['ruban « En tête », encre sur émeraude', '--color-accent-foreground', '--color-accent'],
    ['ruban « Surenchéri », encre sur red-400', '--color-alert-foreground', '#ff6467'],
    ['ruban « Gagnée », encre sur green-400', '--color-accent-foreground', '#05df72'],
    ['ruban « Perdue », /80 sur surface claire', fg(0.8, '--color-surface-light'), '--color-surface-light'],
    ['message du quota, /80 sur le panneau', fg(0.8, '--color-surface'), '--color-surface'],
    ['emplacement libre, /70 sur la page', fg(0.7, '--color-background'), '--color-background'],
  ])('%s ≥ 4,5:1', (_label, c, bg) => expect(contrast(resolve(c), resolve(bg))).toBeGreaterThanOrEqual(4.5))
})

// /marketplace/[auctionId] : états et lien posés sur la page (graphite), hors des panneaux.
describe('détail d\'une enchère', () => {
  it.each([
    ['« En tête », « Remportée », « Retour au marché », émeraude clair', resolve('--color-accent-light')],
    ['« Invendue », /70', fg(0.7, '--color-background')],
  ])('%s sur la page ≥ 4,5:1', (_label, c) => expect(contrast(c, resolve('--color-background'))).toBeGreaterThanOrEqual(4.5))
  // M6c (Task 13b) : ligne de rareté et vendeur, bandeaux (Notice) sur la page ; chiffres clés, gestion du vendeur et champ sur surface
  // claire ; aide, notes, historique dans le panneau.
  const page = resolve('--color-background')
  const lead = over(resolve('--color-accent'), 0.1, page)
  const outbid = over('#ff6467', 0.1, page)
  const verif = over('#ffb900', 0.07, resolve('--color-surface'))
  const redLine = over('#ff6467', 0.08, resolve('--color-surface-light'))
  it.each([
    ...RARITIES.map((r) => [`nom de rareté « ${r} » sur la page`, resolve(`--color-rarity-${r}`), page]),
    ['ligne de rareté et vendeur, /80 sur la page', fg(0.8, '--color-background'), page],
    ['« Brillante », amber-200 sur la page', '#fee685', page],
    ['bandeau « Tu es en tête », /80 sur émeraude à 10 %', over(resolve('--color-foreground'), 0.8, lead), lead],
    ['bandeau « Surenchéri », /80 sur red-400 à 10 %', over(resolve('--color-foreground'), 0.8, outbid), outbid],
    ['bandeau de vérification, /80 sur ambre-400 à 7 % du panneau', over(resolve('--color-foreground'), 0.8, verif), verif],
    ['libellé et sous-ligne d\'un chiffre clé, /70 sur surface claire', fg(0.7, '--color-surface-light'), resolve('--color-surface-light')],
    ['« Retirer », red-300 sur red-400 à 8 % de la surface claire', '#ffa2a2', redLine],
    ['aide, notes et dates de l\'historique, /70 sur le panneau', fg(0.7, '--color-surface'), resolve('--color-surface')],
    ['« toi » et « Boutique », émeraude clair sur le panneau', resolve('--color-accent-light'), resolve('--color-surface')],
  ])('%s ≥ 4,5:1', (_label, c, bg) => expect(contrast(c, bg)).toBeGreaterThanOrEqual(4.5))
})

// Boutons « jeu » (components/ui/button.ts) sur le panneau : claim au repos et survolé, état pressed, proCta en cours (opacité 80 %).
describe('boutons « jeu »', () => {
  const surface = resolve('--color-surface')
  const accent = (a: number) => over(resolve('--color-accent'), a, surface)
  it.each([
    // Aussi la chip « Paquet standard · 5 cartes » en haut de la scène de /pulls (son fond y est encore --color-surface).
    ['claim au repos et chip du paquet, émeraude clair sur émeraude à 10 %', '--color-accent-light', accent(0.1)],
    ['claim survolé, émeraude clair sur émeraude à 20 %', '--color-accent-light', accent(0.2)],
    ['pressed, émeraude clair sur émeraude à 15 %', '--color-accent-light', accent(0.15)],
    ['proCta en cours, opacité 80 %', over('#1a1033', 0.8, surface), over('#a78bfa', 0.8, surface)],
  ])('%s ≥ 4,5:1', (_label, c, bg) => expect(contrast(resolve(c), resolve(bg))).toBeGreaterThanOrEqual(4.5))
})

// Primitives « jeu » (components/ui : Badge, Tabs, toast) sur la page et sur le panneau.
describe('primitives « jeu »', () => {
  const bgs = ['--color-background', '--color-surface']
  it.each(bgs.flatMap((bg) => [
    ['Badge gold, pièce sur pièce à 15 %', bg, '--color-coin', over(resolve('--color-coin'), 0.15, resolve(bg))],
    ['Badge alert, red-300 sur red-400 à 15 %', bg, '#ffa2a2', over('#ff6467', 0.15, resolve(bg))],
    ['Badge pro, violet-300 sur violet-500 à 20 %', bg, '#c4b4ff', over('#8e51ff', 0.2, resolve(bg))],
    ['Badge accent et compteur d\'onglet actif, émeraude clair sur émeraude à 15 %', bg, '--color-accent-light', over(resolve('--color-accent'), 0.15, resolve(bg))],
  ]))('%s, sur %s ≥ 4,5:1', (_label, _bg, c, b) => expect(contrast(resolve(c), resolve(b))).toBeGreaterThanOrEqual(4.5))
  it('Badge neutral et compteur d\'onglet, /80 sur surface claire ; toast, texte sur surface claire ≥ 4,5:1', () => {
    expect(contrast(fg(0.8, '--color-surface-light'), resolve('--color-surface-light'))).toBeGreaterThanOrEqual(4.5)
    expect(contrast(resolve('--color-foreground'), resolve('--color-surface-light'))).toBeGreaterThanOrEqual(4.5)
  })
})

// Dos de carte (CardBack) : mot-marque au premier plan et préfixe accent, sur le centre du graphite (point le plus clair) sous un trait du motif.
describe('dos de carte', () => {
  const back = readFileSync(new URL('../components/card/CardBack.tsx', import.meta.url), 'utf8')
  const accent = resolve('--color-accent')
  const [, mix] = back.match(/var\(--color-accent\) (\d+)%, var\(--color-surface\)/) ?? []
  const [, stroke, a] = back.match(/stroke='(#[0-9a-f]{6})' stroke-opacity='([.\d]+)'/) ?? []
  it('le trait du motif, en dur dans l\'image en data:, est l\'accent', () => expect(stroke).toBe(accent))
  it.each(['--color-foreground', '--color-accent'])('%s ≥ 4,5:1', (c) => {
    const bg = over(accent, Number(a), over(accent, Number(mix) / 100, resolve('--color-surface')))
    expect(contrast(resolve(c), bg)).toBeGreaterThanOrEqual(4.5)
  })
})

// Coquille « jeu » (components/shell : NavCount, Sidebar, SideFoot, Balance, AvatarMenu).
describe('coquille « jeu »', () => {
  const foot = over(resolve('--color-background'), 0.35, resolve('--color-surface'))
  it.each([
    ['compteur plein de la barre basse, encre sur pièce (Succès)', '--color-accent-foreground', '--color-coin'],
    ['compteur plein de la barre basse, encre sur émeraude', '--color-accent-foreground', '--color-accent'],
    ['intitulé de famille .nav-group, /60 sur le panneau', fg(0.6, '--color-surface'), '--color-surface'],
    ['« wikibidous » du solde du pied, /70 sur surface claire', fg(0.7, '--color-surface-light'), '--color-surface-light'],
    ['« wikibidous » du solde du pied survolé, /70 sur la bordure', fg(0.7, '--color-border'), '--color-border'],
    ['lien « Profil » du pied, /70 sur graphite à 35 %', over(resolve('--color-foreground'), 0.7, foot), foot],
    ['onglet actif de la barre basse, émeraude sur le panneau', '--color-accent', '--color-surface'],
    ['onglet inactif de la barre basse, /70 sur le panneau', fg(0.7, '--color-surface'), '--color-surface'],
    ['« Voir mon profil », émeraude clair sur surface claire', '--color-accent-light', '--color-surface-light'],
  ])('%s ≥ 4,5:1', (_label, c, bg) => expect(contrast(resolve(c), resolve(bg))).toBeGreaterThanOrEqual(4.5))
})

// Panneau de la cloche (NotificationPanel) : ligne non lue teintée (émeraude à 7 % sur le panneau, card-frame).
describe('panneau des notifications', () => {
  const unread = over(resolve('--color-accent'), 0.07, resolve('--color-surface'))
  it.each([
    ['texte d\'une ligne non lue', resolve('--color-foreground')],
    ['date d\'une ligne non lue, émeraude clair', resolve('--color-accent-light')],
    ['« Marquer comme lu », icône /70', over(resolve('--color-foreground'), 0.7, unread)],
  ])('%s sur la ligne teintée ≥ 4,5:1', (_label, c) => expect(contrast(c, unread)).toBeGreaterThanOrEqual(4.5))
})

// Lobby de /battle (battle-client.tsx, LobbyDialogs, Versus) : pastilles d'issue, bouton Refuser, échéances, et le duel mis en scène sur
// le haut (rouge à 10 % sur #18201c) et le bas (émeraude à 10 % sur #121614) de son dégradé (globals.css, .duel).
describe('lobby de bataille', () => {
  const panels = ['--color-surface', '--color-surface-light']
  it.each(panels.flatMap((bg) => [
    ['Badge win (Victoire), green-400 sur green-400 à 12 %', bg, '#05df72', over('#05df72', 0.12, resolve(bg))],
    ['« il y a… » et état d\'une ligne, /70', bg, fg(0.7, bg), bg],
    ['échéance d\'un défi (Countdown), amber-600', bg, '#e17100', bg],
    ['état « à toi » d\'une ligne, émeraude clair', bg, '--color-accent-light', bg],
  ]))('%s, sur %s ≥ 4,5:1', (_label, _bg, c, b) => expect(contrast(resolve(c), resolve(b))).toBeGreaterThanOrEqual(4.5))
  it.each([
    ['Badge muted (Annulée), /60 sur surface claire', fg(0.6, '--color-surface-light'), '--color-surface-light'],
    ['Refuser au repos, red-300 sur red-400 à 8 %', '#ffa2a2', over('#ff6467', 0.08, resolve('--color-surface'))],
    ['Refuser survolé, red-300 sur red-400 à 16 %', '#ffa2a2', over('#ff6467', 0.16, resolve('--color-surface'))],
    ['ami coché, émeraude clair sur émeraude à 10 %', '--color-accent-light', over(resolve('--color-accent'), 0.1, resolve('--color-surface'))],
    ['étapes « Ensuite » et « Si tu acceptes », /80 sur surface claire', fg(0.8, '--color-surface-light'), '--color-surface-light'],
  ])('%s ≥ 4,5:1', (_label, c, b) => expect(contrast(resolve(c), resolve(b))).toBeGreaterThanOrEqual(4.5))
  it.each([over('#f87171', 0.1, '#18201c'), over('#34d399', 0.1, '#121614')].flatMap((bg) => [
    ['date, /60', over(resolve('--color-foreground'), 0.6, bg), bg],
    ['tour et PV, /70', over(resolve('--color-foreground'), 0.7, bg), bg],
    ['ce qui m\'attend, /80', over(resolve('--color-foreground'), 0.8, bg), bg],
    ['dégâts par erreur, red-300', '#ffa2a2', bg],
    ['dernier coup, red-300 sur red-400 à 15 %', '#ffa2a2', over('#ff6467', 0.15, bg)],
    ['« toi », émeraude clair sur émeraude à 15 %', '--color-accent-light', over(resolve('--color-accent'), 0.15, bg)],
  ]))('duel : %s ≥ 4,5:1', (_label, c, b) => expect(contrast(resolve(c), resolve(b))).toBeGreaterThanOrEqual(4.5))
})

// Arène de /battle/[id] (arena-client.tsx, ArenaParts, QuizForm, DeckSlots) : tuiles du quiz, retour, bilan, attaque cochée, pastilles,
// fin de partie, bandeau (.hud, haut de son dégradé #171d1a) et bouton d'en-tête (headerAction, sur le fond de page).
describe('arène de bataille', () => {
  const surface = resolve('--color-surface')
  const tint = (hex: string, a: number) => over(hex, a, surface)
  const light = (a: number) => over(resolve('--color-surface-light'), a, surface)
  it.each([
    ['retour juste, green-300 sur green-400 à 8 %', '#7bf1a8', tint('#05df72', 0.08)],
    ['tuile juste, green-300 sur green-400 à 10 %', '#7bf1a8', tint('#05df72', 0.1)],
    ['retour faux, red-300 sur red-400 à 8 %', '#ffa2a2', tint('#ff6467', 0.08)],
    ['« Source : … » (2430), /80 sur green-400 à 8 %', over(resolve('--color-foreground'), 0.8, tint('#05df72', 0.08)), tint('#05df72', 0.08)],
    ['« Source : … » (2430), /80 sur red-400 à 8 %', over(resolve('--color-foreground'), 0.8, tint('#ff6467', 0.08)), tint('#ff6467', 0.08)],
    ['tuile fausse, red-300 sur red-400 à 10 %', '#ffa2a2', tint('#ff6467', 0.1)],
    ['pastille juste, green-300 sur green-400 à 15 %', '#7bf1a8', tint('#05df72', 0.15)],
    ['pastille fausse, red-300 sur red-400 à 15 %', '#ffa2a2', tint('#ff6467', 0.15)],
    ['pastille en cours, émeraude clair sur émeraude à 15 %', resolve('--color-accent-light'), tint(resolve('--color-accent'), 0.15)],
    ['lettre juste, encre sur green-400', '#062b1e', '#05df72'],
    ['lettre fausse, encre sur red-400', resolve('--color-alert-foreground'), '#ff6467'],
    ['tuile éteinte et carte libre, /70 sur surface claire à 40 %', over(resolve('--color-foreground'), 0.7, light(0.4)), light(0.4)],
    ['coût d\'une erreur, red-300 sur surface claire à 50 %', '#ffa2a2', light(0.5)],
    ['coût d\'une erreur, red-300 sur la carte cochée (émeraude à 10 %)', '#ffa2a2', tint(resolve('--color-accent'), 0.1)],
    ['description de la carte cochée, /70 sur émeraude à 10 %', over(resolve('--color-foreground'), 0.7, tint(resolve('--color-accent'), 0.1)), tint(resolve('--color-accent'), 0.1)],
    ['bilan, red-300 sur surface claire à 50 %', '#ffa2a2', light(0.5)],
    ['part de PV, émeraude clair sur surface claire à 60 %', resolve('--color-accent-light'), light(0.6)],
    ['gains, /80 sur surface claire à 60 %', over(resolve('--color-foreground'), 0.8, light(0.6)), light(0.6)],
    ['« vs » et PV restants, /70 sur surface claire à 60 %', over(resolve('--color-foreground'), 0.7, light(0.6)), light(0.6)],
    ['bandeau, /70 sur #171d1a', over(resolve('--color-foreground'), 0.7, '#171d1a'), '#171d1a'],
    ['bouton d\'en-tête, /80 sur le fond de page', fg(0.8, '--color-background'), resolve('--color-background')],
  ])('%s ≥ 4,5:1', (_label, c, b) => expect(contrast(c, b)).toBeGreaterThanOrEqual(4.5))
})

// Liste de /trades (TradeCard, trades-client.tsx) : offre sur le panneau, sur la surface claire au survol. Pastilles de statut à contour
// seul (sur un fond teinté, l'ambre passerait sous 4,5:1 au survol), sens et date, actions en ligne, compteur « Reçues » en alerte.
describe('liste des échanges', () => {
  const surface = resolve('--color-surface')
  const lightBg = resolve('--color-surface-light')
  const accent = (a: number, bg: string) => over(resolve('--color-accent'), a, bg)
  it.each([surface, lightBg].flatMap((bg) => [
    ['« · En attente », amber-600', '#e17100', bg],
    ['« · Accepté », green-400', '#05df72', bg],
    ['« · Refusé », red-400', '#ff6467', bg],
    ['« · Contre-offre », sky-400', '#00bcff', bg],
    ['« · Annulé » et « · Expiré », /60', over(resolve('--color-foreground'), 0.6, bg), bg],
    ['sens, date et libellé d\'un côté, /70', over(resolve('--color-foreground'), 0.7, bg), bg],
    ['côté reçu et « Détail », émeraude clair', resolve('--color-accent-light'), bg],
    ['Accepter (okLine), émeraude clair sur émeraude à 10 %', resolve('--color-accent-light'), accent(0.1, bg)],
    ['Accepter survolé, émeraude clair sur émeraude à 18 %', resolve('--color-accent-light'), accent(0.18, bg)],
    ['Refuser survolé (dangerLine), red-300 sur red-400 à 16 %', '#ffa2a2', over('#ff6467', 0.16, bg)],
    ['Annuler et « Message à X » (quiet), /80', over(resolve('--color-foreground'), 0.8, bg), bg],
    ['quiet en cours, /80 à 80 %', over(resolve('--color-foreground'), 0.64, bg), bg],
  ]))('%s ≥ 4,5:1', (_label, c, b) => expect(contrast(c, b)).toBeGreaterThanOrEqual(4.5))
  it('quiet survolé, texte sur surface claire ; compteur « Reçues » en alerte, blanc sur red-600 ≥ 4,5:1', () => {
    expect(contrast(resolve('--color-foreground'), lightBg)).toBeGreaterThanOrEqual(4.5)
    expect(contrast('#ffffff', '#e7000b')).toBeGreaterThanOrEqual(4.5)
  })
})

// Détail de /trades/[id] (trade-client.tsx) : sous-titre et pastille de statut sur le fond de page ; scène (.duel.trade-scene) au plus
// clair de son dégradé (émeraude à 10 % sur #18201c, or à 6 % sur #121614) : sens, phrase de fin, avertissements (verrou ambre-400 à 7 %,
// info sur surface claire, vente red-400 à 8 %), jeton des wikibidous (pièce à 8 %), Refuser (dangerLine).
describe('détail d\'un échange', () => {
  const page = resolve('--color-background')
  it.each([
    ['« · En attente », amber-600', '#e17100'],
    ['« Accepté », green-400', '#05df72'],
    ['« Refusé », red-400', '#ff6467'],
    ['« Contre-offre », sky-400', '#00bcff'],
    ['« Annulé » et « Expiré », /60', fg(0.6, '--color-background')],
    ['sous-titre, /70', fg(0.7, '--color-background')],
    ['lien « ton offre », émeraude clair', resolve('--color-accent-light')],
  ])('%s sur le fond de page ≥ 4,5:1', (_label, c) => expect(contrast(c, page)).toBeGreaterThanOrEqual(4.5))
  it.each([over('#34d399', 0.1, '#18201c'), over('#fcd34d', 0.06, '#121614')].flatMap((bg) => [
    ['libellé d\'un côté, texte', resolve('--color-foreground'), bg],
    ['sens donné, « Rien », /70', over(resolve('--color-foreground'), 0.7, bg), bg],
    ['sens reçu, émeraude clair', resolve('--color-accent-light'), bg],
    ['phrase de fin et « En attente de la réponse », /80', over(resolve('--color-foreground'), 0.8, bg), bg],
    ['verrou, /80 sur ambre-400 à 7 %', over(resolve('--color-foreground'), 0.8, over('#ffb900', 0.07, bg)), over('#ffb900', 0.07, bg)],
    ['info, /80 sur surface claire', fg(0.8, '--color-surface-light'), resolve('--color-surface-light')],
    ['vente, /80 sur red-400 à 8 %', over(resolve('--color-foreground'), 0.8, over('#ff6467', 0.08, bg)), over('#ff6467', 0.08, bg)],
    ['jeton, pièce sur pièce à 8 %', resolve('--color-coin'), over(resolve('--color-coin'), 0.08, bg)],
    ['jeton, « wikibidous » /70 sur pièce à 8 %', over(resolve('--color-foreground'), 0.7, over(resolve('--color-coin'), 0.08, bg)), over(resolve('--color-coin'), 0.08, bg)],
    ['Refuser, red-300 sur red-400 à 8 %', '#ffa2a2', over('#ff6467', 0.08, bg)],
  ]))('scène : %s ≥ 4,5:1', (_label, c, b) => expect(contrast(c, b)).toBeGreaterThanOrEqual(4.5))
})

// « Objectifs du jour » de /pulls (Task 20) : ligne en cours sur surface claire (titre, « 1 / 3 » /70, récompense en pastille or,
// « Réclamé » en Badge accent), ligne à réclamer (émeraude à 8 % sur le panneau, comme /achievements : titre, « 3 / 3 » /70), bonus
// sur le panneau (gras, suite /70, « 1 / 3 » /70) ; le code SR (encre du badge de la carte sur sa teinte) est mesuré en tête du fichier.
describe('objectifs du jour', () => {
  const row = resolve('--color-surface-light')
  const due = over(resolve('--color-accent'), 0.08, resolve('--color-surface'))
  it.each([
    ['ligne en cours : titre', '--color-foreground', row],
    ['ligne en cours : « 1 / 3 », /70', fg(0.7, '--color-surface-light'), row],
    ['récompense, pièce sur pièce à 15 % sur la ligne', '--color-coin', over(resolve('--color-coin'), 0.15, row)],
    ['« Réclamé », émeraude clair sur émeraude à 15 % sur la ligne', '--color-accent-light', over(resolve('--color-accent'), 0.15, row)],
    ['ligne à réclamer : « 3 / 3 », /70', over(resolve('--color-foreground'), 0.7, due), due],
    ['bonus : suite, /70 sur le panneau', fg(0.7, '--color-surface'), '--color-surface'],
  ])('%s ≥ 4,5:1', (_label, c, bg) => expect(contrast(resolve(c), resolve(bg))).toBeGreaterThanOrEqual(4.5))
})

// /achievements et /leaderboard (Task 14) : ligne à réclamer (émeraude à 8 % sur le panneau), « Pas encore atteint » (Badge muted),
// rang du lecteur dans la table (émeraude clair sur sa ligne à 8 %), en-têtes et rangs de la table, chiffres des socles du podium (Rubik
// 20-24 px extra-gras) sur surface claire.
describe('succès et classement', () => {
  const due = over(resolve('--color-accent'), 0.08, resolve('--color-surface'))
  it.each([
    ['ligne à réclamer : nom, texte', '--color-foreground', due],
    ['ligne à réclamer : description, /70', over(resolve('--color-foreground'), 0.7, due), due],
    ['« Réclamer » sur la ligne à réclamer, émeraude clair sur émeraude à 10 %', '--color-accent-light', over(resolve('--color-accent'), 0.1, due)],
    ['« Pas encore atteint » (Badge muted), /60 sur surface claire', fg(0.6, '--color-surface-light'), '--color-surface-light'],
    ['rang du lecteur, émeraude clair sur sa ligne', '--color-accent-light', due],
    ['« Toi » et « Ta guilde » (Badge solid), encre sur émeraude', '--color-accent-foreground', '--color-accent'],
    ['en-têtes de la table, /60 sur le panneau', fg(0.6, '--color-surface'), '--color-surface'],
    ['rang de la table, /70 sur le panneau', fg(0.7, '--color-surface'), '--color-surface'],
    ['socle du 1er, pièce sur surface claire', '--color-coin', '--color-surface-light'],
    ['socle du 2e, argent sur surface claire', '#cbd5e1', '--color-surface-light'],
    ['socle du 3e, cuivre sur surface claire', '#e3a46b', '--color-surface-light'],
  ])('%s ≥ 4,5:1', (_label, c, bg) => expect(contrast(resolve(c), resolve(bg))).toBeGreaterThanOrEqual(4.5))
})

// /dms (Task 15b) : conversation ouverte (émeraude à 8 % sur le panneau), date d'une non lue, séparateurs de jour et « nouveau message »,
// statut du pair, pastilles de contexte (surface claire), compteur et aide de la saisie, texte indicatif du champ ; au téléphone, le panneau
// est transparent : séparateurs sur le fond de page.
describe('messages', () => {
  const open = over(resolve('--color-accent'), 0.08, resolve('--color-surface'))
  it.each([
    ['conversation ouverte : pseudo', '--color-foreground', open],
    ['conversation ouverte : dernier message et date, /70', fg(0.7, '--color-surface'), open],
    ['conversation ouverte : date d\'une non lue, émeraude clair', '--color-accent-light', open],
    ['séparateur de jour et statut du pair, /60 sur le panneau', fg(0.6, '--color-surface'), '--color-surface'],
    ['séparateur de jour, /60 sur le fond de page', fg(0.6, '--color-background'), '--color-background'],
    ['« nouveau message », émeraude clair sur le panneau', '--color-accent-light', '--color-surface'],
    ['« nouveau message », émeraude clair sur le fond de page', '--color-accent-light', '--color-background'],
    ['pastille de contexte, /80 sur surface claire', fg(0.8, '--color-surface-light'), '--color-surface-light'],
    ['compteur et aide de la saisie, /70 sur le panneau', fg(0.7, '--color-surface'), '--color-surface'],
    ['texte indicatif du champ, /60 sur surface claire', fg(0.6, '--color-surface-light'), '--color-surface-light'],
  ])('%s ≥ 4,5:1', (_label, c, bg) => expect(contrast(resolve(c), resolve(bg))).toBeGreaterThanOrEqual(4.5))
})

// /guild (Task 15c) : tuile du rang du héros et ligne du lecteur dans « Entraide de la semaine » (émeraude à 8 % sur le panneau) ; le 1er
// de ces rangs en pièce. Les autres couples (tuiles d'invitation, demandes et vignettes sur surface claire, okLine, dangerLine, « Chef » et
// textes /70) sont déjà mesurés plus haut.
describe('guilde', () => {
  const own = over(resolve('--color-accent'), 0.08, resolve('--color-surface'))
  it.each([
    ['tuile du rang et ligne du lecteur : chiffre et pseudo', '--color-foreground', own],
    ['tuile du rang : « au classement », /70', over(resolve('--color-foreground'), 0.7, own), own],
    ['ligne du lecteur : rang, /70', over(resolve('--color-foreground'), 0.7, own), own],
    ['ligne du lecteur 1re : rang en pièce', '--color-coin', own],
  ])('%s ≥ 4,5:1', (_label, c, bg) => expect(contrast(resolve(c), resolve(bg))).toBeGreaterThanOrEqual(4.5))
})

// Profil d'un autre (Task 16c) : motifs de la boîte de signalement (tuile en surface claire ; cochée, l'accent à 8 % remplace son fond,
// sur le panneau de la boîte), « Demande envoyée » (la face de playSmIdle), total « n différentes » (softTone) sur le panneau et, au
// téléphone (onglet « Collection » sans cadre), sur le fond de page.
describe('profil d\'un autre', () => {
  const checked = over(resolve('--color-accent'), 0.08, resolve('--color-surface'))
  const total = (bg: string) => over(resolve('--color-accent'), 0.1, resolve(bg))
  it.each([
    ['motif : description, /70 sur surface claire', fg(0.7, '--color-surface-light'), '--color-surface-light'],
    ['motif coché : libellé', '--color-foreground', checked],
    ['motif coché : description, /70', over(resolve('--color-foreground'), 0.7, checked), checked],
    ['« Demande envoyée », /60 sur surface claire', fg(0.6, '--color-surface-light'), '--color-surface-light'],
    ['total « n différentes », /80 sur l\'accent à 10 % sur le panneau', over(resolve('--color-foreground'), 0.8, total('--color-surface')), total('--color-surface')],
    ['total « n différentes », /80 sur l\'accent à 10 % sur le fond de page', over(resolve('--color-foreground'), 0.8, total('--color-background')), total('--color-background')],
  ])('%s ≥ 4,5:1', (_label, c, bg) => expect(contrast(resolve(c), resolve(bg))).toBeGreaterThanOrEqual(4.5))
})

// Boutique et « Abonnement » de /settings (Task 16d) : bloc violet (proPanel, components/ui/panel.ts), lu dans le fichier ; ses quatre
// extrêmes (halo violet plein ou absent, sur le haut du dégradé ou sur le panneau) ; tuile des wikibidous et mentions sur le panneau.
describe('boutique', () => {
  const src = readFileSync(new URL('../components/ui/panel.ts', import.meta.url), 'utf8')
  const [, r, g, b, a, top] = src.match(/proPanel = '[^']*radial-gradient\([^,]*,rgb\((\d+)_(\d+)_(\d+)\/([.\d]+)\),transparent_60%\),linear-gradient\(160deg,(#[0-9a-f]{6}),var\(--color-surface\)_70%\)/) ?? []
  const halo = '#' + [r, g, b].map((c) => Number(c).toString(16).padStart(2, '0')).join('')
  const grounds = [top, resolve('--color-surface')].flatMap((base) => [base, over(halo, Number(a), base)])
  it('le bloc violet est lu dans panel.ts', () => expect(grounds).toHaveLength(4))
  it.each(grounds.flatMap((bg) => [
    ['titre, prix, statut et « Tu es membre Pro. »', bg, '--color-foreground'],
    ['avantages, /80', bg, over(resolve('--color-foreground'), 0.8, bg)],
    ['« par mois » et notes, /70', bg, over(resolve('--color-foreground'), 0.7, bg)],
    ['pastille PRO, violet-300 sur violet-500 à 20 %', bg, '#c4b4ff', over('#8e51ff', 0.2, bg)],
    ['« Voir l\'abonnement » (proLine), violet-300', bg, '#c4b4ff'],
    ['« Gérer mon abonnement », texte sur le voile noir à 30 %', bg, '--color-foreground', over('#000000', 0.3, bg)],
  ] as [string, string, string, string?][]))('%s, sur %s ≥ 4,5:1', (_label, bg, c, on) => expect(contrast(resolve(c), on ?? bg)).toBeGreaterThanOrEqual(4.5))
  it.each(grounds)('coche des avantages, violet-300 sur %s ≥ 3:1', (bg) => expect(contrast('#c4b4ff', bg)).toBeGreaterThanOrEqual(3))
  it.each([
    ['solde de l\'en-tête, mentions et prix de la tuile, /60 sur le panneau', 4.5, fg(0.6, '--color-surface'), '--color-surface'],
  ] as const)('%s ≥ %s:1', (_label, min, c, bg) => expect(contrast(resolve(c), resolve(bg))).toBeGreaterThanOrEqual(min))
})

// Pages publiques (Task 17) : en-tête collé (fond de page à 84 % sur lui-même : le fond), pied sur le panneau, marches de l'échelle des
// raretés (teinte à 20 % en haut, sur le fond de page), surtitres et faits de l'accueil, sommaire des textes légaux (softTone sur le fond).
const hues = [...readFileSync(new URL('../app/(public)/(site)/home-demos.tsx', import.meta.url), 'utf8').matchAll(/^const (?:SCI|HIS|ECH) = '(#[0-9a-f]{6})'$/gm)].map((m) => m[1])
const HUE_INK: Record<string, string> = { '#60a5fa': '#9ec8fe', '#fbbf24': '#fdd98e', '#34d399': '#95e5bf' }
describe('pages publiques', () => {
  it('trois teintes d\'étiquette lues dans home-demos.tsx', () => expect(hues).toHaveLength(3))
  const bg = resolve('--color-background')
  const accent = (a: number) => over(resolve('--color-accent'), a, bg)
  it.each([
    ['« Créer un compte » de l\'en-tête, émeraude clair sur émeraude à 12 %', '--color-accent-light', accent(0.12)],
    ['« Créer un compte » survolé ou courant, émeraude clair sur émeraude à 20 %', '--color-accent-light', accent(0.2)],
    ['« Se connecter » courant, émeraude clair sur émeraude à 8 %', '--color-accent-light', accent(0.08)],
    ['liens du pied, /70 sur le panneau', fg(0.7, '--color-surface'), '--color-surface'],
    ['mentions du pied, /60 sur le panneau', fg(0.6, '--color-surface'), '--color-surface'],
    ['faits et pied de l\'appel final, /60 sur le fond de page', fg(0.6, '--color-background'), bg],
    ['pastille du sommaire, texte sur l\'accent à 10 %', '--color-foreground', accent(0.1)],
    ...RARITIES.map((r) => [`marche ${r}, seuil sur sa teinte à 20 %`, '--color-foreground', over(resolve(`--color-rarity-${r}`), 0.2, bg)] as const),
    ...RARITIES.map((r) => [`marche ${r}, nom dans sa teinte, sur sa teinte à 20 %`, `--color-rarity-${r}`, over(resolve(`--color-rarity-${r}`), 0.2, bg)] as const),
    ...RARITIES.map((r) => [`marche ${r}, vues /70 sur sa teinte à 20 %`, over(resolve('--color-foreground'), 0.7, over(resolve(`--color-rarity-${r}`), 0.2, bg)), over(resolve(`--color-rarity-${r}`), 0.2, bg)] as const),
    // Étiquettes des démonstrations (home-demos.tsx, Tag) : color-mix(in oklab, teinte 62 %, white), calculé par Chromium (canvas), sur la
    // teinte à 13 % (26 % quand elle est choisie) posée sur le panneau. « Chaque erreur te coûte des PV » (red-300 sur le panneau) : FormError.
    // Teintes lues dans la source : une teinte changée n'a plus son encre ici, et le test le dit.
    ...hues.flatMap((hue) =>
      [0.13, 0.26].map((a) => [`étiquette ${hue} des démonstrations, sur sa teinte à ${a * 100} % du panneau`, HUE_INK[hue] ?? 'encre à calculer', over(hue, a, resolve('--color-surface'))] as const)),
  ] as const)('%s ≥ 4,5:1', (_label, c, on) => expect(contrast(resolve(c), resolve(on))).toBeGreaterThanOrEqual(4.5))
})
