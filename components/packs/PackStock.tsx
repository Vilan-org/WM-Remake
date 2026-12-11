'use client'

import { Layers, Puzzle, Timer } from 'lucide-react'
import { useEffect, useEffectEvent, useId, useSyncExternalStore, type CSSProperties, type ReactNode, type Ref } from 'react'
import { HowItWorks } from '@/components/packs/HowItWorks'
import { PackArt } from '@/components/packs/PackArt'
import { useShop } from '@/components/shop/ShopProvider'
import { line, play, playOff } from '@/components/ui/button'
import { pic } from '@/components/ui/panel'
import { serverNow, subscribeClock } from '@/lib/clock'
import { cartes, every, formatCountdown, formatInt } from '@/lib/format'
import { isPro } from '@/lib/shop'

// period : écart entre deux paquets (next − last), plafond de l'affichage du compte à rebours.
export type Stock = { remaining: number; cap: number; nextAt: number | null; period: number | null }

// Temps avant le prochain paquet (ms), à l'horloge partagée (lib/clock.ts) ; onElapsed à l'échéance : le parent relit le stock.
// Seule horloge du stock : la scène et la ligne du récapitulatif la lisent (jamais ensemble, l'une remplace l'autre).
function useNextPack(nextAt: number | null, period: number | null, onElapsed: () => void) {
  // Date est tronquée à la seconde : le serveur est en moyenne 500 ms après serverNow(). L'affichage vise ce milieu,
  // la relecture du stock attend la borne basse (lib/clock.ts) : elle ne demande jamais un paquet pas encore régénéré.
  const left = useSyncExternalStore(subscribeClock, () => (nextAt === null ? 0 : Math.ceil((nextAt - serverNow() - 500) / 1000)), () => 0)
  const elapsed = useEffectEvent(onElapsed)
  useEffect(() => {
    if (nextAt !== null && serverNow() >= nextAt) elapsed()
  }, [left, nextAt])
  // Jamais plus que la période : l'estimation peut retarder d'une seconde (« 10:01 » sinon).
  return Math.min(left * 1000, period ?? Infinity)
}

const TIMER = 'font-mono font-semibold text-[var(--color-accent)]'

// Ligne de stock du récapitulatif (M .stock-mini) : « 3 / 10 paquets disponibles · prochain dans 1:31 ».
export function StockLine({ remaining, cap, nextAt, period, onElapsed }: Stock & { onElapsed: () => void }) {
  const ms = useNextPack(nextAt, period, onElapsed)
  return (
    <p className="text-[13px] text-[var(--color-foreground)]/70">
      <b className="font-[family-name:var(--font-heading)] text-[15px] font-extrabold text-[var(--color-accent)]">{formatInt(remaining)}</b>
      {` / ${formatInt(cap)} paquets disponibles · `}
      {nextAt === null ? 'réserve pleine' : <>prochain dans <span className={TIMER}>{formatCountdown(ms)}</span></>}
    </p>
  )
}

type Props = Stock & {
  busy: boolean
  onOpen: () => void
  // Échéance du prochain paquet atteinte : le parent relit le stock.
  onElapsed: () => void
  openRef: Ref<HTMLButtonElement>
}

// Scène du repos de /pulls (R§2.2, M paquets.html .stage) : chip du paquet et aide en haut, toujours là (elles ne lisent que la
// boutique : stock en cours de lecture ou illisible compris), puis children (PackStock, ou le chargement et l'échec du stock).
export function PackScene({ empty, children }: { empty: boolean; children: ReactNode }) {
  const title = useId()
  const { state } = useShop()
  return (
    <section aria-labelledby={title} className={`pack-stage w-full flex-1${empty ? ' vide' : ''}`}>
      <h2 id={title} className="sr-only">Ouvrir un paquet</h2>
      <div className="absolute top-4 right-3.5 left-[18px] flex items-center justify-between gap-3 max-md:top-2.5 max-md:right-1 max-md:left-3">
        <span className="inline-flex h-8 items-center gap-[7px] rounded-full bg-[var(--color-accent)]/10 px-3 text-[13px] font-semibold text-[var(--color-accent-light)]">
          <Layers className="size-4 shrink-0" />
          {state ? `Paquet standard · ${cartes(state.rules.pack_size)}` : 'Paquet standard'}
        </span>
        <HowItWorks />
      </div>
      {children}
    </section>
  )
}

// Contenu de la scène, stock lu : paquet sur son socle, « Ouvrir », stock avec compte à rebours et barre de 10 segments (le segment en
// charge suit la régénération), bandeau à stock vide (E18 : sans « Recharger »).
export function PackStock({ remaining, cap, nextAt, period, busy, onOpen, onElapsed, openRef }: Props) {
  const ms = useNextPack(nextAt, period, onElapsed)
  const empty = remaining < 1
  const notice = empty && !busy
  // Les WB n'achètent pas de paquets (G7) : seul l'abonnement relance le stock, donc rien pour un Pro ni pour un VIP.
  const { state, openShop } = useShop()
  const upsell = notice && state && !isPro(state.me) ? state.rules.pack_period_s.pro : null
  // Part déjà régénérée du prochain paquet, dans le segment qui suit les pleins.
  const charge = nextAt !== null && period ? 1 - ms / period : null

  return (
    <>
      <div aria-hidden="true" className="pack-zone">
        <div className="stage-beam" />
        <div className="stage-pedestal"><i /></div>
        <div className="stage-shadow" />
        <div className="pack-float">
          {/* Le paquet tremble pendant l'ouverture (rotate, jamais en mouvement réduit). */}
          <div className={`pack-tilt${busy ? ' motion-safe:animate-pack-shake' : ''}`}>
            <PackArt size="fill" />
          </div>
        </div>
      </div>
      {/* Jamais disabled pendant la requête (le focus tomberait sur body) : aria-disabled et la garde du parent. */}
      <button
        ref={openRef}
        type="button"
        disabled={empty}
        aria-disabled={busy || undefined}
        onClick={onOpen}
        className={`${play} ${playOff} max-md:w-full max-md:max-w-[360px] max-md:min-h-[58px]`}
      >
        {busy ? 'Ouverture…' : 'Ouvrir'}
      </button>
      <div className="card-frame stock-box">
        <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-3">
          <p className="text-[15px] font-bold text-[var(--color-foreground)]/70">
            <b className={`font-[family-name:var(--font-heading)] text-[26px] font-extrabold tabular-nums max-md:text-2xl ${empty ? '' : 'text-[var(--color-accent)]'}`}>{remaining}</b>
            <span className="font-[family-name:var(--font-heading)] text-xl text-[var(--color-foreground)]/60">{` / ${cap}`}</span>
            {' paquets disponibles'}
          </p>
          <p className="inline-flex items-center gap-1.5 text-sm text-[var(--color-foreground)]/70">
            {nextAt === null ? 'Réserve pleine' : (
              <>
                <Timer className="size-4 shrink-0 text-[var(--color-accent)]" />
                Prochain dans <span className={`${TIMER} text-[15px]`}>{formatCountdown(ms)}</span>
              </>
            )}
          </p>
        </div>
        {/* Doublon visuel du nombre ci-dessus : caché aux lecteurs d'écran. */}
        <div data-stock-bar="" aria-hidden="true" className="stock-segs">
          {Array.from({ length: cap }, (_, k) => (
            <span
              key={k}
              // flex-1 et rounded-full d'origine gardés (règle 1), neutres : sans effet dans la grille, même rayon que .stock-segs.
              className={`flex-1 rounded-full${k < remaining ? ' on' : k === remaining && charge !== null ? ' charge' : ''}`}
              style={k === remaining && charge !== null ? { '--p': `${Math.round(charge * 100)}%` } as CSSProperties : undefined}
            />
          ))}
        </div>
      </div>
      {/* Le libellé d'un bouton déjà focalisé n'est pas toujours relu : l'état passe aussi par une région polie, toujours présente,
          stock vide compris (dernier paquet ouvert dans un autre onglet : la réponse 403 le dit ici). À stock vide, elle titre le
          bandeau de M (.refill), rendu sans « Recharger » (E18, V8). */}
      <div className={notice ? 'stock-notice' : 'contents'}>
        {notice && (
          <span aria-hidden="true" className={`${pic} bg-[var(--color-coin)]/15 text-[var(--color-coin)]`}>
            <Puzzle className="size-5" />
          </span>
        )}
        <div className={notice ? 'min-w-0 flex-1' : 'contents'}>
          <p role="status" className={notice ? 'font-[family-name:var(--font-heading)] text-[14.5px] leading-[1.3] font-bold' : 'sr-only'}>
            {busy ? 'Ouverture du paquet…' : empty ? 'Plus de paquets disponibles' : ''}
          </p>
          {notice && <p className="mt-0.5 text-[12.5px] leading-[1.35] text-[var(--color-foreground)]/70">Attends le prochain paquet gratuit.</p>}
          {upsell !== null && <p className="mt-0.5 text-[12.5px] leading-[1.35] text-[var(--color-foreground)]/70">{`Avec Pro, un paquet revient ${every(upsell)}.`}</p>}
        </div>
        {upsell !== null && (
          <button type="button" onClick={openShop} aria-haspopup="dialog" className={`${line} bg-[var(--color-surface)] max-sm:w-full`}>
            Voir l&apos;abonnement
          </button>
        )}
      </div>
    </>
  )
}
