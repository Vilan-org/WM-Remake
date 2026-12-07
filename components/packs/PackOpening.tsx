'use client'

import { ArrowRight, ChevronLeft, ChevronRight, Layers, Sparkles } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore, type PointerEvent, type ReactNode, type Ref } from 'react'
import { Card, type CardFace } from '@/components/card/Card'
import { CardBack } from '@/components/card/CardBack'
import { Aura } from '@/components/fx/Aura'
import { StockLine, type Stock } from '@/components/packs/PackStock'
import { Badge, RarityTag } from '@/components/ui/Badge'
import { ghostSm, line, play, playAgain } from '@/components/ui/button'
import { NIV, TIMING, ceremonyClass } from '@/lib/aura'
import { cartes, formatInt } from '@/lib/format'
import { RARITY, rarityOf, threshold, type RarityCode } from '@/lib/rarity'
import { playFlip, playLegendary } from '@/lib/sounds'

// Carte d'un paquet (wm.draw_cards) : rarity, titre et stats sont déjà ceux du snapshot de la copie.
export type CardInPack = CardFace & {
  id: string
  card_id: string
  user_card_id: string
  rarity: RarityCode
  is_shiny: boolean
  is_new: boolean
  wikipedia_url: string
}

const SWIPE_PX = 80 // seuil du balayage (D§8.5)
const TIER: Partial<Record<RarityCode, string>> = { SR: 'sr', UR: 'ur', L: 'l' }

const REDUCE = '(prefers-reduced-motion: reduce)'
function onMotionChange(cb: () => void) {
  const query = matchMedia(REDUCE)
  query.addEventListener('change', cb)
  return () => query.removeEventListener('change', cb)
}
const useReducedMotion = () => useSyncExternalStore(onMotionChange, () => matchMedia(REDUCE).matches, () => false)

const spoken = (c: CardInPack) =>
  `${c.wikipedia_title}, ${rarityOf(c.rarity).label}${c.is_shiny ? ', Brillante' : ''}${c.is_new ? ', Nouvelle' : ''}`

type Props = {
  cards: CardInPack[]
  // Nom du paquet (sur-titre du récapitulatif) : « Paquet standard », « Paquet PRO du jour » ou celui du paquet offert.
  name: string
  // Stock du repos, lu par le récapitulatif (null : pas encore lu) ; onElapsed : son échéance passée, le parent le relit.
  stock: Stock | null
  onElapsed: () => void
  // « Ouvrir un autre paquet » : le parent revient au repos et relance l'ouverture (vérification, erreurs et 429 s'y affichent).
  onOpenAnother: () => void
  onDone: () => void
}

// -mt, -mx : le fond de la scène part du haut de main et va d'un bord à l'autre ; ces marges annulent le p-4 md:p-6 de
// app/(game)/pulls/page.tsx (à changer ensemble). Révélation et récapitulatif.
const SCENE = '-mx-4 -mt-4 md:-mx-6 md:-mt-6'

// Révélation carte par carte (R§2.2, D§8.5), puis récapitulatif. Paquet vide (variante `cards: []` de R§3.1) : rien à révéler, retour au repos.
export function PackOpening(props: Props) {
  return props.cards.length ? <Reveal {...props} /> : <Skip onDone={props.onDone} />
}

function Skip({ onDone }: { onDone: () => void }) {
  const done = useEffectEvent(onDone)
  useEffect(() => done(), [])
  return null
}

// Classes du relevé d'origine : contrat, ne pas renommer.
function Reveal(props: Props) {
  const { cards } = props
  const reduced = useReducedMotion()
  const [index, setIndex] = useState(0)
  const [seen, setSeen] = useState(1)
  // La carte affichée vient d'être révélée (et non revue) : seule une révélation joue la cinématique L.
  const [fresh, setFresh] = useState(true)
  const [recap, setRecap] = useState(false)
  const [drag, setDrag] = useState<{ x: number; dx: number } | null>(null)
  // Région aria-live remplie après le montage : une région déjà pleine à son apparition n'est pas annoncée.
  const [announce, setAnnounce] = useState(false)
  const played = useRef(false)
  const lost = useRef<Element | null>(null)
  const prevBtn = useRef<HTMLButtonElement>(null)
  const nextBtn = useRef<HTMLButtonElement>(null)
  const row = useRef<HTMLOListElement>(null)
  const scene = useRef<HTMLElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const card = cards[index]
  const code = card.rarity
  const css = rarityOf(code).css
  const left = cards.length - seen
  const last = index === cards.length - 1
  const tier = TIER[code]
  const seuil = threshold(code)
  const cinematic = !reduced && fresh && code === 'L'

  // Son à l'impact de la cérémonie (--t-impact de app/aura.css), tout de suite sans mouvement ; `elapsed` : ms déjà passées depuis l'apparition.
  const sound = (c: CardInPack, first: boolean, elapsed = 0) => {
    clearTimeout(timer.current)
    const at = reduced ? 0 : TIMING[rarityOf(c.rarity).css] * 1000 - elapsed
    timer.current = setTimeout(first && c.rarity === 'L' ? playLegendary : playFlip, Math.max(0, at))
  }
  useEffect(() => () => clearTimeout(timer.current), [])

  // n ≤ seen : on revoit une carte, ou on révèle la suivante ; jamais de saut par-dessus une carte cachée.
  function go(n: number) {
    if (n < 0 || n >= cards.length || n > seen || n === index) return
    lost.current = document.activeElement
    setIndex(n)
    setFresh(n === seen)
    if (n === seen) setSeen(n + 1)
    sound(cards[n], n === seen)
  }

  // « Carte précédente » désactivé sous le focus (retour à la première carte) : le focus passe au grand bouton, jamais à body.
  useEffect(() => {
    const el = lost.current
    lost.current = null
    if (el instanceof HTMLButtonElement && el.disabled) nextBtn.current?.focus()
  }, [index])

  // Paquet ouvert plus bas dans la page (Pro du jour, paquets offerts) : la cérémonie s'ouvre en haut de main, son en-tête en vue ;
  // avant l'affichage, sans saut visible.
  useLayoutEffect(() => {
    scene.current?.scrollIntoView({ block: 'start' })
  }, [])

  // Paquet Pro du jour : la rangée défile seule et garde la carte montrée entière, cerclage compris (marge : scroll-padding-inline de
  // .pack-row, plus sa bordure) ; jamais main ni la page, que scrollIntoView ferait aussi défiler (son option container n'est pas Baseline).
  useEffect(() => {
    const el = row.current
    const li = el?.children[index]
    if (!el || !li || el.scrollWidth <= el.clientWidth) return
    const pad = parseFloat(getComputedStyle(el).scrollPaddingInlineStart) + el.clientLeft
    const view = el.getBoundingClientRect(), cur = li.getBoundingClientRect()
    if (cur.left < view.left + pad) el.scrollLeft -= view.left + pad - cur.left
    else if (cur.right > view.right - pad) el.scrollLeft += cur.right - view.right + pad
  }, [index])

  // Ré-exécuté au retour sur la page gardée par Activity : le son et le focus initiaux, une seule fois.
  const shown = useEffectEvent(() => {
    setAnnounce(true)
    if (played.current) return
    played.current = true
    // Grand bouton, jamais désactivé : « Suivante », ou « Continuer » dans un paquet d'une carte. preventScroll : sur un écran trop bas
    // pour toute la cérémonie, le compteur et la carte restent en vue à l'arrivée (Chrome ferait défiler main jusqu'au bouton).
    nextBtn.current?.focus({ preventScroll: true })
    sound(cards[0], true, 250)
  })
  useEffect(() => {
    const t = setTimeout(() => shown(), 250)
    return () => clearTimeout(t)
  }, [])

  // ← → partout sur la page, sauf dans un champ ou une modale ouverte par-dessus.
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (recap || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return
    if ((e.target as Element).closest?.('dialog, [role=dialog], input, textarea, select, [contenteditable]')) return
    if (e.key === 'ArrowRight') go(index + 1)
    else if (e.key === 'ArrowLeft') go(index - 1)
    else return
    e.preventDefault()
  })
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey(e)
    document.addEventListener('keydown', listener)
    return () => document.removeEventListener('keydown', listener)
  }, [])

  const release = (e: PointerEvent) => {
    if (!drag) return
    const dx = e.clientX - drag.x
    setDrag(null)
    if (dx <= -SWIPE_PX) go(index + 1)
    else if (dx >= SWIPE_PX) go(index - 1)
  }

  if (recap) return <Recap {...props} reduced={reduced} />

  return (
    // Cérémonie au dessin de M (E7, E19) : isolate, la lumière (z-index -1) passe sous tout son contenu ; clip, l'aura ne fait jamais
    // défiler la page en largeur ; SCENE : bord à bord dans main ; l'en-tête de la page sort de la vue (app/globals.css).
    <section
      ref={scene}
      data-rarete={css}
      data-motion={reduced ? 'reduced' : 'full'}
      className={`ceremony ${ceremonyClass(css)} ${SCENE}`}
    >
      <p className="cer-count">
        Carte <b>{index + 1}</b> / {cards.length}
      </p>
      <p className="cer-rarity">
        {rarityOf(code).label}
        {card.is_shiny && (
          <>
            {' '}
            <Badge tone="gold"><Sparkles />Brillante</Badge>
          </>
        )}
      </p>
      {/* Seuil de la rareté (M SEUIL) ; les vues de la carte s'y ajoutent à la Task 18. */}
      <p className="cer-views">{`une ${code} ${seuil.below ? 'sous' : 'dès'} ${formatInt(seuil.views)}`}</p>
      {/* Gestes sur ce cadre fixe, pas sur la carte : pendant son pivot, la carte vue de profil n'offre aucune prise au pointeur. */}
      <div
        className="cer-stage relative inline-flex max-w-[min(100vw-2rem,28rem)] justify-center touch-none"
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          setDrag({ x: e.clientX, dx: 0 })
        }}
        onPointerMove={(e) => { if (drag) setDrag({ x: drag.x, dx: e.clientX - drag.x }) }}
        onPointerUp={release}
        onPointerCancel={() => setDrag(null)}
      >
        {cinematic && <div key={`cinematic-${index}`} data-cinematic="" aria-hidden="true" className="legendary-cinematic" />}
        {tier && <div key={`glow-${index}`} aria-hidden="true" className={`reveal-glow reveal-glow-${tier} animate-reveal-glow`} />}
        {/* Hors de l'élément qui tourne : l'aura ne pivote pas avec la carte ; clé par carte, ses animations repartent. */}
        <Aura key={`aura-${index}`} rarity={css} />
        <div
          key={index}
          className="animate-card-flip relative touch-none cursor-grab active:cursor-grabbing select-none *:cursor-[inherit]!"
          style={{
            translate: drag ? `${drag.dx}px 0` : undefined,
            rotate: drag && !reduced ? `${drag.dx / 30}deg` : undefined,
          }}
        >
          {/* Seul élément qui tourne (app/globals.css) : le dos pendant l'attente, puis la face. */}
          <div className="retourne *:cursor-[inherit]!">
            <Card card={card} isShiny={card.is_shiny} />
            <div className="dos" aria-hidden="true">
              <CardBack size="lg" />
            </div>
          </div>
          {card.is_new && <span className="ribbon">Nouvelle</span>}
        </div>
      </div>

      <div className="cer-controls">
        <RoundButton ref={prevBtn} label="Carte précédente" disabled={index === 0} onClick={() => go(index - 1)}>
          <ChevronLeft className="size-6" />
        </RoundButton>
        <ol ref={row} aria-label={`Les ${cards.length} cartes du paquet`} className="pack-row">
          {cards.map((c, k) => (
            <li key={k} className={k === index ? 'cur' : k < seen ? 'seen' : undefined}>
              {/* Vignette à côté du bouton, pas dedans : son texte visible, absent du nom figé « Aller à la carte N », ferait lever
                  label-content-name-mismatch (WCAG 2.5.3) ; le bouton, vide, la couvre. Elle prend la largeur de la case (60 px, 44 au téléphone). */}
              <div aria-hidden="true" className="*:w-full *:h-auto *:aspect-[56/78]">
                {k < seen ? <Card card={c} size="mini" isShiny={c.is_shiny} /> : <CardBack size="mini" />}
              </div>
              <button
                type="button"
                aria-label={`Aller à la carte ${k + 1}`}
                aria-current={k === index ? 'step' : undefined}
                disabled={k >= seen}
                onClick={() => go(k)}
              />
            </li>
          ))}
        </ol>
        <div className="next-wrap">
          {/* Jamais désactivé (règle 10) : « Suivante » (nom « Carte suivante »), puis « Continuer » sur la dernière carte, le focus gardé. */}
          <button
            ref={nextBtn}
            type="button"
            aria-label={last ? undefined : 'Carte suivante'}
            onClick={() => (last ? setRecap(true) : go(index + 1))}
            className={`${play} md:min-h-[58px] md:min-w-[210px] md:text-[21px] max-md:min-h-[54px] max-md:min-w-0 max-md:flex-1 max-md:text-[19px]`}
          >
            {last ? 'Continuer' : <>Suivante<ChevronRight className="size-6" /></>}
          </button>
          {left > 0 && <p>{`Encore ${left}\u00a0carte${left > 1 ? 's' : ''}`}</p>}
        </div>
      </div>

      <p aria-live="polite" className="sr-only">
        {announce && `Carte ${index + 1} / ${cards.length} : ${spoken(card)}`}
      </p>
    </section>
  )
}

function RoundButton({ ref, label, disabled, onClick, children }: { ref: Ref<HTMLButtonElement>; label: string; disabled: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      // Fond graphite voilé et 44 px au téléphone (M .round), ajoutés en fin (règle 1).
      className="w-12 h-12 shrink-0 inline-flex items-center justify-center rounded-full border border-[var(--color-foreground)]/40 transition-colors hover:enabled:bg-[var(--color-surface-light)] disabled:opacity-20 bg-[var(--color-background)]/60 max-md:size-11"
    >
      {children}
    </button>
  )
}

// Récapitulatif « Ton paquet » (M revelation.html:84-101, E19, V10) : la scène teintée par la meilleure carte, sans aura ni enveloppe
// autour des cartes (un seul div[class*="glow-"] par carte, sans arrêt de tabulation), bilan, puis les actions. Nom de région gardé.
function Recap({ cards, name, stock, onElapsed, onOpenAnother, onDone, reduced }: Props & { reduced: boolean }) {
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => title.current?.focus(), [])
  // Meilleur palier du paquet (jamais vide ici : un paquet sans carte ne s'ouvre pas).
  const best = cards.map((c) => rarityOf(c.rarity).css).reduce((b, r) => (NIV[b] < NIV[r] ? r : b))
  const fresh = cards.filter((c) => c.is_new).length
  const twins = cards.length - fresh
  // Stock vide ou pas encore lu : le bouton reste focalisable, sans effet (aria-disabled et sa garde).
  const off = !stock || stock.remaining < 1
  return (
    <section aria-label="Récapitulatif" data-rarete={best} data-motion={reduced ? 'reduced' : 'full'} className={`ceremony ${ceremonyClass(best)} recap ${SCENE} animate-fade-in-up`}>
      <p className="cer-count">
        <Layers aria-hidden="true" />
        {`${name} · ${cartes(cards.length)} ${cards.length > 1 ? 'vues' : 'vue'}`}
      </p>
      <h2 ref={title} tabIndex={-1}>Ton paquet</h2>
      <ol aria-label={`Les ${cards.length} cartes du paquet, dans l'ordre de l'ouverture`} className="recap-cards">
        {cards.map((c, k) => (
          <li key={k}>
            <Card card={c} size="recap" isShiny={c.is_shiny} />
            {c.is_new && <span className="ribbon">Nouvelle</span>}
            <small>{`Carte ${k + 1}${c.is_new ? '' : ' · doublon'}`}</small>
          </li>
        ))}
      </ol>
      <div className="recap-bilan">
        <p className="eyebrow">
          <Layers aria-hidden="true" />
          Bilan
        </p>
        <ul aria-label="Cartes par rareté" className="flex flex-wrap justify-center gap-2">
          {RARITY.map((r) => ({ ...r, n: cards.filter((c) => c.rarity === r.code).length })).filter((r) => r.n > 0).map((r) => (
            <li
              key={r.code}
              className="inline-flex h-[34px] items-center gap-[7px] rounded-full border pr-[13px] pl-2 text-[13px] font-semibold text-[var(--color-foreground)]/80 tabular-nums"
              style={{
                borderColor: `color-mix(in oklab, var(--color-rarity-${r.css}) 38%, transparent)`,
                backgroundColor: `color-mix(in oklab, var(--color-rarity-${r.css}) 9%, transparent)`,
              }}
            >
              <span aria-hidden="true"><RarityTag code={r.code} /></span>
              {formatInt(r.n)}
              <span className="sr-only">{` ${r.label.toLowerCase()}${r.n > 1 ? 's' : ''}`}</span>
            </li>
          ))}
        </ul>
        <span aria-hidden="true" className="sep" />
        <p>
          <Badge tone="solid">{`${formatInt(fresh)} nouvelle${fresh > 1 ? 's' : ''}`}</Badge>
          {`${formatInt(twins)}\u00a0doublon${twins > 1 ? 's' : ''}`}
        </p>
      </div>
      <div className="recap-actions">
        <div>
          <button
            type="button"
            aria-disabled={off || undefined}
            onClick={() => { if (!off) onOpenAnother() }}
            className={`${playAgain} md:min-w-[300px] max-md:min-h-14 max-md:min-w-0 max-md:text-xl`}
          >
            Ouvrir un autre paquet
          </button>
          {stock && <StockLine {...stock} onElapsed={onElapsed} />}
        </div>
        <Link href="/collection" className={`${line} md:min-h-[60px] md:rounded-2xl md:px-[22px] md:text-[15px] max-md:min-h-12`}>
          Voir dans la collection
          <ArrowRight aria-hidden="true" className="size-[18px]" />
        </Link>
      </div>
      {/* Absent de M, gardé (aucune fonction ne disparaît) : rend le focus à « Ouvrir ». */}
      <button type="button" onClick={onDone} className={`${ghostSm} mt-5`}>
        Retour aux paquets
      </button>
    </section>
  )
}
