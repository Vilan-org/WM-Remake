'use client'

import { Bookmark, Shield, Sparkles, Star, Swords, Users } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { BrandText } from '@/components/ui/brand-art'
import { brand } from '@/lib/brand'
import { formatInt, profileHref } from '@/lib/format'
import { usePrefs } from '@/lib/prefs'
import { rarityInk, rarityOf, type RarityCode } from '@/lib/rarity'
import { LINE, SIZES } from './sizes'

export { SIZES }

// Pastille posée dans le coin d'une carte (M .pastille) : disque sombre de 28 px, liseré de 1 px ; seul l'intérieur change.
// « Brillante », signet de la liste de souhaits (catalogue), agrandir la carte d'une enchère.
export const PASTILLE = 'grid size-7 place-items-center rounded-full border border-white/30 bg-[var(--color-background)]/75 shadow-[0_2px_6px_rgb(0_0_0/0.45)]'

// Ce que la carte affiche. Copie possédée : rareté, titre et stats du snapshot (C11) ; catalogue : la carte telle quelle.
export type CardFace = {
  wikipedia_title: string
  rarity: RarityCode
  category?: string | null
  atk?: number | null
  def?: number | null
  image_url?: string | null
  hide_image?: boolean | null
  nsfw_image?: boolean | null
}

type Props = {
  card: CardFace
  size?: keyof typeof SIZES
  owned?: boolean
  starred?: boolean
  onToggleStar?: () => void
  // Étoile inactive mais focalisable (aria-disabled) : le parent garde aussi onToggleStar.
  starOff?: boolean
  count?: number
  isShiny?: boolean
  friendOwner?: string
  onClick?: () => void
  // Clic inactif mais focalisable (aria-disabled, un choix en cours) : le parent garde aussi onClick et sa garde.
  clickOff?: boolean
  // Modale : le p porte l'extrait de l'article au lieu de la description courte.
  excerpt?: string | null
  // Signet de la liste de souhaits (catalogue, M .pastille.souhait) : bouton bascule en fin de carte ; wishOff : écriture en cours.
  wished?: boolean
  onToggleWish?: () => void
  wishOff?: boolean
}

// Image affichée selon ses drapeaux (une image qui ne charge pas est masquée à part, `broken`) ; la modale ne demande le crédit qu'à cette condition (card_credits ne lit pas les drapeaux).
export const showsImage = (card: Pick<CardFace, 'image_url' | 'hide_image' | 'nsfw_image'>, hideSensitive: boolean): boolean =>
  !!card.image_url && !card.hide_image && !(card.nsfw_image && hideSensitive)

// La copie d'un autre ne porte que sa rareté figée (C11) : titre et stats restent ceux de la carte ; de même l'élément d'un échange (P2,
// carte complète depuis 2450). Le faceOf de CardModal lit une copie à soi.
export const copyFace = (c: { card: Omit<CardFace, 'rarity'>; snapshot_rarity: RarityCode }): CardFace => ({ ...c.card, rarity: c.snapshot_rarity })

// Carte d'une page connectée : préférence « Masquer les images sensibles » lue (usePrefs).
export function Card(props: Props) {
  return <CardView {...props} hideSensitive={usePrefs().hideSensitive} />
}

// DOM de R§6.4 : classes, ordre des enfants et aria-label sont un contrat avec les extensions (docs/DESIGN.md). Sans lecture de préférence :
// l'accueil public (aucune session, Task 17) la rend avec des cartes déjà sans image sensible ni masquée.
export function CardView({ card, size = 'lg', owned, starred, onToggleStar, starOff, count = 1, isShiny, friendOwner, onClick, clickOff, excerpt, wished, onToggleWish, wishOff, hideSensitive }: Props & { hideSensitive: boolean }) {
  // Miniature introuvable ou refusée (fichier Commons supprimé) : l'emblème plutôt que l'icône d'image cassée.
  const [broken, setBroken] = useState<string | null>(null)
  const r = rarityOf(card.rarity)
  const color = `var(--color-rarity-${r.css})`
  const ink = rarityInk(r.css)
  const title = card.wikipedia_title
  const image = showsImage(card, hideSensitive) && card.image_url !== broken && card.image_url
  if (size === 'mini') {
    // Vignette : une seule image nommée (role=img), sans h3 ni classe glow- (un div[class*="glow-"] porte toujours un h3, R§6.8) ;
    // jamais la seule porte vers la fiche, donc ni bouton, ni favori, ni stats ; « Brillante » dans son nom et en étincelles. Des span seulement (contenu phrasé, MDN) : elle se pose
    // dans le bouton d'une offre d'échange.
    return (
      <span className={`block ${SIZES.mini.root} relative overflow-hidden border`} role="img" aria-label={`${title}, ${r.label}${isShiny ? ', Brillante' : ''}`} style={{ borderColor: color }}>
        <span className={`absolute inset-0 rarity-bg-${r.css}`} />
        <span className="absolute inset-x-0 top-0 h-[62%] bg-black/20">
          {image ? <Thumb src={image} alt="" onBroken={setBroken} /> : <Emblem mini />}
        </span>
        <span className="absolute top-1 left-1 rounded px-1 text-[9px] leading-[14px] font-bold" style={ink}>
          {r.code}
        </span>
        {isShiny && <Sparkles aria-hidden="true" className="absolute top-1 right-1 size-3 text-[var(--color-coin)] drop-shadow-[0_1px_2px_rgb(0_0_0/0.6)]" />}
        <span
          className="absolute inset-x-0 top-[62%] px-1 pt-[3px] text-center text-[8px] leading-[1.1] font-bold text-black line-clamp-2 wrap-break-word hyphens-auto"
          style={{ fontFamily: 'var(--font-heading)' }}
        >
          {title}
        </span>
      </span>
    )
  }
  const s = SIZES[size]
  const text = excerpt ?? card.category
  return (
    <div
      className={`${s.root} glow-${r.css} relative rounded-2xl overflow-hidden cursor-pointer hover:z-10 transition-all duration-300 hover:scale-105 motion-reduce:hover:scale-100`}
      onClick={onClick}
      // Carte non cliquable (modale, révélation) : les classes du contrat restent, l'invitation au clic non.
      style={onClick ? undefined : { cursor: 'default', scale: 'none' }}
    >
      {/* 1. Fond de rareté en CSS (D§8.5), à la place de l'img de fond d'origine. */}
      <div className={`absolute inset-0 rarity-bg-${r.css}`} aria-hidden="true" />
      <div className="absolute inset-0 bg-gradient-to-b from-black/10 via-transparent to-transparent pointer-events-none z-10" />
      <div className="absolute top-0 left-0 right-0 h-[45%] z-20 bg-black/20">
        {image ? (
          <div className="relative h-full w-full min-h-0">
            <Thumb src={image} alt={title} onBroken={setBroken} />
            <div className="absolute bottom-0 left-0 right-0 h-12 bg-gradient-to-t from-black/50 to-transparent" />
          </div>
        ) : (
          <Emblem />
        )}
      </div>
      <div
        className="absolute top-2 left-2 px-2 py-0.5 rounded-md text-xs font-bold z-30"
        style={{ ...ink, boxShadow: `0 0 10px ${color}99` }}
      >
        {r.code}
      </div>
      {(owned || count > 1 || isShiny) && (
        <div className="absolute top-2 right-2 z-30 flex flex-col items-end gap-1">
          {owned && (
            <button
              type="button"
              aria-label={starred ? 'Retirer des favoris' : 'Ajouter aux favoris'}
              disabled={!onToggleStar}
              aria-disabled={starOff || undefined}
              onClick={(e) => {
                e.stopPropagation()
                onToggleStar?.()
              }}
              // Anneau de focus à l'intérieur : la carte (overflow-hidden) le couperait. ::after agrandit la cible vers l'intérieur de la carte, à 44 px au moins (D§8.6).
              className="relative -m-2 inline-flex items-center justify-center rounded-full p-2 after:absolute after:top-0 after:right-0 after:-bottom-1.5 after:-left-1.5 focus-visible:-outline-offset-2 disabled:cursor-default aria-disabled:cursor-progress"
            >
              <Star
                className={`${s.star} drop-shadow-[0_1px_2px_rgb(0_0_0/0.6)] ${starred ? 'text-amber-200' : 'text-amber-200/65'}`}
                fill={starred ? 'currentColor' : 'none'}
              />
            </button>
          )}
          {count > 1 && (
            <span className="rounded-md bg-black/65 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white tabular-nums">x{count}</span>
          )}
          {isShiny && (
            // Point « Brillante » (M .pastille.or) : le glyphe ✨ reste dans le DOM, en sr-only, pour qui le lit dans le texte de la carte ;
            // les classes d'origine restent en tête (règle 1).
            <span
              className={`text-sm leading-none drop-shadow-[0_1px_2px_rgb(0_0_0/0.6)] ${PASTILLE} text-[var(--color-coin)]`}
              role="img"
              aria-label="Brillante"
              title="Brillante"
            >
              <Sparkles className="size-[15px]" />
              <span className="sr-only">✨</span>
            </span>
          )}
        </div>
      )}
      <div className="absolute top-[45%] left-0 right-0 bottom-0 flex min-h-0 flex-col p-3 z-20">
        <h3 className={`shrink-0 font-bold leading-tight line-clamp-2 text-black ${s.h3}`} style={{ fontFamily: 'var(--font-heading)' }}>
          {title}
          {/* Accès clavier : un bouton sans texte (h3.textContent reste le titre) étendu sur la zone texte. */}
          {onClick && <button type="button" aria-label={title} aria-disabled={clickOff || undefined} className="absolute inset-0 outline-none" />}
        </h3>
        {/* neutral-900/90 partout, extrait de la modale compris : le neutral-800/88 d'origine fait 4,45:1 sur SR (lib/contrast.test.ts). */}
        {text && <p className={`${excerpt ? 'text-[10px] line-clamp-[10]' : s.p} text-neutral-900/90`}>{text}</p>}
        <div className="mt-auto">
          {/* Au-dessus du bouton du h3 (z-10) ; boîte de 44 × 44 px au moins (D:751) qui monte de 28 px sur la description, pastille en bas,
              à sa place. stopPropagation : la racine ouvrirait la modale. */}
          {friendOwner && (
            <Link
              href={profileHref(friendOwner)}
              aria-label={`Profil de ${friendOwner}`}
              onClick={(e) => e.stopPropagation()}
              className="relative z-10 inline-flex min-h-11 min-w-11 max-w-full items-end -mt-7"
            >
              <span className="mb-1 inline-flex max-w-full items-center gap-1 rounded-full bg-sky-300/65 px-1.5 py-0.5 text-[9px] font-semibold text-black">
                <Users className="size-3 shrink-0" />
                <span className="truncate">{friendOwner}</span>
              </span>
            </Link>
          )}
          {/* svg puis span.font-bold, côte à côte (R§6.4) : l'étiquette sr-only passe avant l'icône. Stat inconnue (face sans stats ; un
              échange les porte depuis 2450) : « — », jamais un 0 inventé, caché aux lecteurs d'écran, qui lisent « ATK inconnue ». */}
          <div className={`flex w-full items-center justify-between border-t border-black/20 pt-1 py-1 ${s.stats}`}>
            <span className="inline-flex items-center gap-1">
              <span className="sr-only">{card.atk == null ? 'ATK inconnue' : 'ATK'}</span>
              <Swords className={`${s.icon} text-red-800`} />
              <span className="font-bold text-black/90 tabular-nums" aria-hidden={card.atk == null || undefined}>{card.atk == null ? '—' : formatInt(card.atk)}</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="sr-only">{card.def == null ? 'DEF inconnue' : 'DEF'}</span>
              <Shield className={`${s.icon} text-blue-800`} />
              <span className="font-bold text-black/90 tabular-nums" aria-hidden={card.def == null || undefined}>{card.def == null ? '—' : formatInt(card.def)}</span>
            </span>
          </div>
        </div>
      </div>
      {r.code === 'L' && (
        <div className="absolute inset-0 z-40 overflow-hidden pointer-events-none">
          <div className="legendary-shimmer-sheen" aria-hidden="true" />
        </div>
      )}
      {/* Ajouts du M6c, en fin (règle 1 : un frère ajouté, jamais entre des enfants du contrat). Liseré intérieur de la teinte foncée,
          sous le badge et le favori ; reflet des SR, UR et L sous le texte, au-dessus du fond seulement (l'encre garde son contraste). */}
      <div
        className={`card-line pointer-events-none absolute ${LINE} border-[1.5px] z-[25]`}
        aria-hidden="true"
        style={{ borderColor: `color-mix(in srgb, var(--color-rarity-${r.css}-dark) 42%, transparent)` }}
      />
      {['SR', 'UR', 'L'].includes(r.code) && <div className="card-sheen pointer-events-none absolute inset-0 z-[1]" aria-hidden="true" />}
      {/* Signet, dernier enfant (R§6.8 : jamais d'enveloppe autour d'une carte de grille), hors des boîtes du contrat : bouton bascule de
          44 px dans le coin, nom fixe et état dans aria-pressed ; la pastille de 28 px dedans, remplie d'émeraude dans la liste.
          stopPropagation, sinon la racine ouvrirait la fiche. Anneau de focus à l'intérieur, sinon la carte (overflow-hidden) le couperait. */}
      {onToggleWish && (
        <button
          type="button"
          aria-label={`${title} dans ta liste de souhaits`}
          aria-pressed={!!wished}
          aria-disabled={wishOff || undefined}
          title="Liste de souhaits"
          onClick={(e) => {
            e.stopPropagation()
            onToggleWish()
          }}
          className="absolute top-0 right-0 z-30 grid size-11 place-items-center rounded-full text-white focus-visible:-outline-offset-4 aria-pressed:text-[var(--color-accent-light)] aria-pressed:[&_svg]:fill-current aria-disabled:cursor-progress hover:[&>span]:bg-[var(--color-background)]/90"
        >
          <span className={PASTILLE}>
            <Bookmark className="size-[15px]" />
          </span>
        </button>
      )}
    </div>
  )
}

// Miniature Wikimedia en lien direct, sans l'optimiseur de Next (D§8.5).
function Thumb({ src, alt, onBroken }: { src: string; alt: string; onBroken: (src: string) => void }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      crossOrigin="anonymous"
      loading="lazy"
      decoding="async"
      className="h-full w-full object-cover"
      style={{ objectPosition: 'center 28%' }}
      onError={() => onBroken(src)}
      // Erreur survenue avant l'hydratation : onError ne la verra jamais.
      ref={(el) => { if (el?.complete && !el.naturalWidth) onBroken(src) }}
    />
  )
}

// Sans image : l'emblème de notre marque (jamais le logo d'origine), à 70 % comme l'original ; plus large dans la vignette de 56 px.
function Emblem({ mini }: { mini?: boolean }) {
  // Dans la vignette, des span (phrasé) ; block rend sa largeur à la boîte de l'emblème.
  const Box = mini ? 'span' : 'div'
  return (
    <Box className="relative flex h-full w-full items-center justify-center p-1.5">
      <Box className={`relative block aspect-[4/3] ${mini ? 'w-[86%]' : 'w-[52%] min-w-[4rem] max-w-[9rem]'}`}>
        <svg role="img" aria-label={brand.name} viewBox="0 0 120 90" className="size-full text-black opacity-70">
          <rect x="1.5" y="1.5" width="117" height="87" rx="14" fill="white" fillOpacity="0.45" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
          <BrandText x={60} y={46} max={28} width={170} prefixFill="var(--color-accent-foreground)" />
        </svg>
      </Box>
    </Box>
  )
}
