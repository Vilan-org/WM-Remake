import type { ComponentProps } from 'react'
import { formatInt, plural } from '@/lib/format'
import { rarityInk, rarityOf, type RarityCode } from '@/lib/rarity'

// Teintes de M .badge, couples mesurés dans lib/contrast.test.ts : accent (En tête, Accepté), plein (M .badge.new : « 3 nouvelles »,
// l'encre du bouton principal), or (À réclamer), alerte (Surenchéri, Refusé, Défaite), neutre (Annulé), contour (neutre posé sur la surface claire, qui avalerait son fond), PRO (ProBadge ; proOn : sur un onglet choisi),
// victoire (M .badge.ok, le text-green-400 du contrat de /battle), éteint (Annulée de /battle, son /60). Exportées : le compteur
// d'onglet (Tabs) et les pastilles de pièce (pic) reprennent ces teintes.
export const TONES = {
  accent: 'bg-[var(--color-accent)]/15 text-[var(--color-accent-light)]',
  solid: 'bg-[var(--color-accent)] text-[var(--color-accent-foreground)]',
  gold: 'bg-[var(--color-coin)]/15 text-[var(--color-coin)]',
  alert: 'bg-red-400/15 text-red-300',
  neutral: 'bg-[var(--color-surface-light)] text-[var(--color-foreground)]/80',
  outline: 'inset-ring inset-ring-[var(--color-foreground)]/40 text-[var(--color-foreground)]/80',
  pro: 'bg-violet-500/20 text-violet-300',
  proOn: 'bg-[var(--color-accent-foreground)] text-violet-300',
  win: 'bg-green-400/12 text-green-400',
  muted: 'bg-[var(--color-surface-light)] text-[var(--color-foreground)]/60',
}

// Pastille d'état en ligne (M .badge) : 22 px, une icône lucide facultative de 13 px dans children. Les autres attributs vont au span
// (« Réclamé le … » des succès : data-claimed et tabIndex, cible du focus après la réclamation ; aria-hidden à côté d'un texte sr-only).
export function Badge({ tone, children, ...rest }: { tone: keyof typeof TONES } & Omit<ComponentProps<'span'>, 'className'>) {
  return (
    <span {...rest} className={`inline-flex h-[22px] shrink-0 items-center gap-1 rounded-full px-2 text-[11.5px] leading-none font-bold whitespace-nowrap tabular-nums outline-none [&_svg]:size-[13px] ${TONES[tone]}`}>
      {children}
    </span>
  )
}

// Sa propre ligne d'un classement (joueurs, guildes) : « Toi » ou « Ta guilde » à l'œil, « (toi) » ou « (ta guilde) » à l'oreille.
export function SelfMark({ label }: { label: string }) {
  return (
    <>
      <span className="sr-only">{` (${label.toLowerCase()})`}</span>
      <Badge tone="solid" aria-hidden="true">{label}</Badge>
    </>
  )
}

// « Chef » d'une guilde, à côté du pseudo du chef : héros et membres de /guild, auteur d'un message du chat de guilde.
export function ChefPill() {
  return <span className="rounded-full border border-[var(--color-accent)] px-2 py-0.5 text-xs font-semibold text-[var(--color-accent-light)]">Chef</span>
}

// Gain d'une défausse en pastille (« +n W »), hors du nom de son bouton : la teinte or sur un bouton bordé (barre de sélection) ;
// sur le bouton rouge (danger), un voile sombre sous son texte blanc (lib/contrast.test.ts).
export function Gain({ n, onDanger }: { n: number; onDanger?: boolean }) {
  return <span aria-hidden="true" className={`rounded-full px-1.5 text-xs font-bold ${onDanger ? 'bg-black/25' : TONES.gold}`}>+{formatInt(n)}{'\u202f'}W</span>
}

// Code de rareté en pastille (M .rar, .chip .code) : l'encre du badge de la carte (R§6.4) sur la teinte du palier. Aide, RarityCount.
export function RarityTag({ code }: { code: RarityCode }) {
  return (
    <span
      className="rounded-md px-1.5 font-[family-name:var(--font-heading)] text-[11px] leading-[1.4] font-extrabold"
      style={rarityInk(rarityOf(code).css)}
    >
      {code}
    </span>
  )
}

// Coque d'une pastille de liste (M .chip) : 34 px en rond, liseré, 13 px semi-gras à /80, chiffres alignés ; teinte et marges chez
// l'appelant. RarityCount (la teinte du palier), le total « n différentes » du profil d'un autre (softTone).
export const chip = 'inline-flex h-[34px] items-center rounded-full border text-[13px] font-semibold text-[var(--color-foreground)]/80 tabular-nums'

// Compte d'une rareté en pastille de liste (M .chip.r-x) : liseré et fond de la teinte du palier, le code (muet), le nombre, puis le nom
// accordé pour les lecteurs d'écran (« 1 rare », « 2 communes »). Bilan du récapitulatif d'un paquet, statistiques de /profile.
export function RarityCount({ code, n }: { code: RarityCode; n: number }) {
  const r = rarityOf(code)
  return (
    <li
      className={`${chip} gap-[7px] pr-[13px] pl-2`}
      style={{
        borderColor: `color-mix(in oklab, var(--color-rarity-${r.css}) 38%, transparent)`,
        backgroundColor: `color-mix(in oklab, var(--color-rarity-${r.css}) 9%, transparent)`,
      }}
    >
      <span aria-hidden="true"><RarityTag code={code} /></span>
      {formatInt(n)}
      <span className="sr-only">{` ${plural(n, r.label.toLowerCase())}`}</span>
    </li>
  )
}
