// Ordre d'affichage L…C ; `css` suffixe glow-*, rarity-bg-* et --color-rarity-* (app/globals.css).
export const RARITY = [
  { code: 'L', label: 'Légendaire', css: 'l' },
  { code: 'UR', label: 'Ultra rare', css: 'ur' },
  { code: 'SR', label: 'Super rare', css: 'sr' },
  { code: 'R', label: 'Rare', css: 'r' },
  { code: 'PC', label: 'Peu commune', css: 'pc' },
  { code: 'C', label: 'Commune', css: 'c' },
] as const

export type RarityCode = (typeof RARITY)[number]['code']
// Palier en minuscules (glow-*, data-rarete, aura).
export type RarityCss = (typeof RARITY)[number]['css']

export const rarityOf = (code: RarityCode) => RARITY.find((r) => r.code === code) ?? RARITY[5]
// Encre du badge de rareté (R§6.4) sur la teinte du palier : badge de la carte, vignette, pastille RarityTag (lib/contrast.test.ts).
export const rarityInk = (css: RarityCss) => ({ backgroundColor: `var(--color-rarity-${css})`, color: 'rgb(13,17,23)' })

// Nombre de cartes par rareté présente, de L à C : bilan du récapitulatif d'un paquet, « Ton dernier paquet » (Task 18).
export const rarityTally = (codes: RarityCode[]) =>
  RARITY.map((r) => ({ ...r, n: codes.filter((c) => c === r.code).length })).filter((r) => r.n > 0)

// Vues humaines mensuelles de l'article fr.wikipedia (R§5.2). Partagé par le pipeline catalog/ (lancé
// par Node sans alias), « Comment ça marche ? » et /credits : ce fichier reste sans import.
export const MIN_VIEWS = { L: 20_000, UR: 5_000, SR: 1_000, R: 250, PC: 50 } as const

// Seuil affiché d'une rareté : C est sous celui de PC, les autres sont dès le leur (révélation, « Comment ça marche ? », /credits).
export const threshold = (code: RarityCode) =>
  code === 'C' ? { below: true, views: MIN_VIEWS.PC } : { below: false, views: MIN_VIEWS[code] }

// Seuil inclus dans la rareté supérieure : 250 vues → R.
export const rarityForViews = (views: number): RarityCode =>
  RARITY.find((r) => r.code !== 'C' && views >= MIN_VIEWS[r.code])?.code ?? 'C'
