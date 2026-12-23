'use client'

import { Check, Flag, Layers, RotateCcw, Swords, Trophy } from 'lucide-react'
import Link from 'next/link'
import { useId } from 'react'
import { Card } from '@/components/card/Card'
import { Avatar } from '@/components/ui/Avatar'
import { line, playSm } from '@/components/ui/button'
import { formatInt, plural, wikibidous } from '@/lib/format'
import type { Player } from '@/lib/friends'
import { toFace, type FrozenCard, type PlayerState } from './types'

// Texte d'appoint de l'arène et du choix des cartes ; il cite souvent le pseudo adverse (texte libre, 24 caractères sans espace) : wrap-anywhere.
export const hint = 'text-sm text-[var(--color-foreground)]/70 wrap-anywhere'
// Ligne d'état d'un écran de l'arène, en titre de panneau (M .a-titre) : cible du focus (data-line).
export const stateTitle = 'font-[family-name:var(--font-heading)] text-2xl leading-tight font-extrabold outline-none wrap-anywhere md:text-[28px]'

// Carte d'attaque en grand à gauche du panneau (M .a-carte) : grande (lg) dès 1 180 px, sinon de grille, à côté de son texte.
// `who` : « Tu attaques avec », précédé de l'avatar de `by` (2430) ; `cost` : ce que coûte une erreur au défenseur (errorCost, signé),
// absent sans les règles.
export function AttackCard({ who, by, card, against, cost }: { who: string; by: Player; card: FrozenCard; against: string; cost: string | null }) {
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] content-start items-center gap-x-4 gap-y-3 min-[1180px]:grid-cols-1 min-[1180px]:justify-items-center min-[1180px]:text-center">
      <p className="col-start-2 inline-flex items-center gap-2 self-end font-semibold min-[1180px]:col-start-1">
        <Avatar url={by.avatar_url} name={by.username} size="xs" />
        {who}
      </p>
      <div className="row-span-2 row-start-1 min-[1180px]:row-span-1 min-[1180px]:row-start-auto">
        <div className="hidden min-[1180px]:block"><Card card={toFace(card)} size="lg" /></div>
        <div className="min-[1180px]:hidden"><Card card={toFace(card)} size="grid" /></div>
      </div>
      {cost && (
        <p className={`col-start-2 self-start min-[1180px]:col-start-1 ${hint}`}>
          {`Chaque erreur de ${against}\u00a0: `}
          <b className="whitespace-nowrap text-red-300">{cost}</b>
        </p>
      )}
    </div>
  )
}

// La page se relit seule (sondage de l'arène) : un point qui bat (opacité seulement, arrêté sous prefers-reduced-motion) et la phrase.
export function LiveNote() {
  return (
    <p className={`flex items-center gap-2.5 ${hint}`}>
      <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full bg-[var(--color-accent)] ring-4 ring-[var(--color-accent)]/20 motion-safe:animate-pulse" />
      La page se met à jour toute seule.
    </p>
  )
}

// Choix de la carte d'attaque (M arene--attaque) : une radio native par carte pas encore utilisée (même name : un arrêt de tabulation,
// les flèches pour choisir), nommée par son titre, décrite par son ATK, le coût d'une erreur et ses vues (2430) ; une carte déjà jouée
// reste en ligne, éteinte, « Déjà utilisée » (sans radio). « Attaquer avec <titre> » envoie la carte cochée. La ligne d'état nomme le groupe.
export function AttackChoice({ player, used, against, questions, cost, views, selected, busy, onSelect, onAttack }: {
  player: PlayerState
  // Tour où une carte a attaqué, s'il est connu (journal) : « A déjà attaqué au tour n ».
  used: (card: string) => number | undefined
  against: string
  questions: number | null
  cost: (atk: number) => string | null
  // Vues actuelles de mes cartes (views du détail, 2430) ; absentes d'une réponse d'avant 2430 : rien.
  views?: Record<string, number>
  selected: string | null
  busy: boolean
  onSelect: (card: string) => void
  onAttack: (card: string) => void
}) {
  const id = useId()
  const pick = player.cards.find((c) => c.id === selected)
  const first = player.cards.find((c) => !player.usedCardIds.includes(c.id))
  return (
    <>
      <p id={`${id}-line`} data-line="" tabIndex={-1} className={stateTitle}>{'À toi d\'attaquer\u00a0: choisis une carte.'}</p>
      <p className={hint}>
        {questions ? `${against} répondra à ${formatInt(questions)} questions sur l'article de ta carte.` : `${against} répondra à des questions sur l'article de ta carte.`}
      </p>
      <div role="radiogroup" aria-labelledby={`${id}-line`} className="grid gap-3">
        {player.cards.map((c) => {
          const row = 'flex min-h-[76px] items-center gap-4 rounded-2xl border px-4 py-2.5'
          if (player.usedCardIds.includes(c.id)) {
            const t = used(c.id)
            return (
              <div key={c.id} className={`${row} border-[var(--color-border)] text-[var(--color-foreground)]/70`}>
                <span className="opacity-60 grayscale-[0.8]"><Card card={toFace(c)} size="mini" /></span>
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <b className="font-[family-name:var(--font-heading)] wrap-anywhere">{c.wikipedia_title}</b>
                  {t !== undefined && <span className="text-sm">{`A déjà attaqué au tour ${formatInt(t)}`}</span>}
                </span>
                <span className="flex shrink-0 items-center gap-1 text-sm font-semibold"><Check aria-hidden="true" className="size-4" />Déjà utilisée</span>
              </div>
            )
          }
          const price = cost(c.atk)
          const seen = views?.[c.id]
          return (
            <label key={c.id} className={`${row} cursor-pointer border-[var(--color-border)] bg-[var(--color-surface-light)]/40 transition-colors hover:bg-[var(--color-surface-light)] has-checked:border-[var(--color-accent)] has-checked:bg-[var(--color-accent)]/10 has-checked:shadow-[0_0_0_1px_var(--color-accent)]`}>
              <input
                type="radio"
                name={id}
                value={c.id}
                checked={selected === c.id}
                // Premier contrôle utile de l'écran, pour l'arène qui y mène le focus : la carte cochée d'office.
                data-first={c === first ? '' : undefined}
                aria-labelledby={`${id}-${c.id}`}
                aria-describedby={seen === undefined ? `${id}-${c.id}-d` : `${id}-${c.id}-d ${id}-${c.id}-v`}
                onChange={() => { if (!busy) onSelect(c.id) }}
                className="size-5 shrink-0 cursor-pointer accent-[var(--color-accent)]"
              />
              <Card card={toFace(c)} size="mini" />
              {/* Vues à droite (M .meta), sous la description au téléphone. */}
              <span className="grid min-w-0 flex-1 gap-0.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-x-4">
                <b id={`${id}-${c.id}`} className="font-[family-name:var(--font-heading)] wrap-anywhere">{c.wikipedia_title}</b>
                <span id={`${id}-${c.id}-d`} className={`${hint} sm:col-start-1`}>
                  {`${formatInt(c.atk)} ATK`}
                  {price && <>{` · chaque erreur de ${against}\u00a0: `}<b className="whitespace-nowrap text-red-300">{price}</b></>}
                </span>
                {seen !== undefined && (
                  <span id={`${id}-${c.id}-v`} className={`${hint} tabular-nums sm:col-start-2 sm:row-span-2 sm:row-start-1 sm:self-center`}>
                    {`${formatInt(seen)} ${plural(seen, 'vue')}`}
                  </span>
                )}
              </span>
            </label>
          )
        })}
      </div>
      {pick && (
        <button type="button" aria-disabled={busy || undefined} onClick={() => { if (!busy) onAttack(pick.id) }} className={`${playSm} self-end max-sm:w-full`}>
          <Swords aria-hidden="true" className="size-5 shrink-0" />
          <span className="min-w-0 wrap-anywhere">{`Attaquer avec ${pick.wikipedia_title}`}</span>
        </button>
      )}
    </>
  )
}

// Fin de partie (M arene--fin, arene--defaite) : Victoire ou Défaite (cible du focus), la raison, le deck gagnant, la part de PV de chacun, les
// gains (« +50 wikibidous », points de guilde), « Revanche » (un nouveau défi, E13) et « Retour aux batailles ».
export function Result({ won, why, theirs, me, them, reward, guildPoints, limit, busy, onRematch }: {
  won: boolean
  why: string
  theirs: string
  me: PlayerState
  them: PlayerState
  reward: number | null
  guildPoints: number
  // Défis du jour du joueur (quota lu au lobby) : la note de « Revanche ».
  limit: number | null
  busy: boolean
  onRematch: () => void
}) {
  const id = useId()
  const deck = won ? 'Ton deck' : `Le deck de ${theirs}`
  // Points de guilde : ceux du gagnant seulement.
  const guild = won && guildPoints > 0
  const pct = (p: PlayerState) => formatInt(p.maxHp ? Math.round((100 * Math.max(0, p.currentHp)) / p.maxHp) : 0)
  const ratio = (p: PlayerState, who: string, right?: boolean) => (
    <p className={`grid ${right ? 'justify-items-end text-right' : ''}`}>
      <b className={`font-[family-name:var(--font-heading)] text-[34px] leading-tight font-extrabold ${right ? '' : 'text-[var(--color-accent-light)]'}`}>{`${pct(p)}\u00a0%`}</b>
      <span className={hint}>{`${who} · ${formatInt(Math.max(0, p.currentHp))} PV sur ${formatInt(p.maxHp)}`}</span>
    </p>
  )
  const gain = 'grid content-start gap-1 rounded-2xl bg-[var(--color-surface-light)]/60 px-5 py-4 text-sm text-[var(--color-foreground)]/80 [&>b]:font-[family-name:var(--font-heading)] [&>b]:text-[28px] [&>b]:leading-tight [&>b]:font-extrabold [&>b]:text-[var(--color-foreground)]'
  return (
    <div className="grid gap-5">
      <div className="grid gap-1.5">
        <h2 data-line="" data-first="" tabIndex={-1} className="inline-flex items-center gap-3 font-[family-name:var(--font-heading)] text-[40px] leading-tight font-extrabold outline-none max-sm:text-[32px]">
          {won ? <Trophy aria-hidden="true" className="size-9 shrink-0 text-amber-400" /> : <Flag aria-hidden="true" className="size-9 shrink-0 text-red-400" />}
          {won ? 'Victoire\u202f!' : 'Défaite'}
        </h2>
        <p className={hint}>{why}</p>
      </div>
      <section aria-labelledby={`${id}-deck`} className="grid gap-3">
        <h3 id={`${id}-deck`} className="eyebrow wrap-anywhere"><Trophy aria-hidden="true" />{deck}</h3>
        <ul aria-label={deck} className="flex flex-wrap justify-center gap-3">
          {(won ? me : them).cards.map((c) => <li key={c.id}><Card card={toFace(c)} size="grid" /></li>)}
        </ul>
      </section>
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 rounded-2xl bg-[var(--color-surface-light)]/60 px-5 py-4">
        {ratio(me, 'Toi')}
        <span aria-hidden="true" className="font-[family-name:var(--font-heading)] font-bold text-[var(--color-foreground)]/70">vs</span>
        {ratio(them, theirs, true)}
      </div>
      {(reward !== null || guild) && (
        <div className="grid gap-3 sm:grid-cols-2">
          {reward !== null && <p className={gain}><b>{`+${formatInt(reward)}`}</b>{` ${wikibidous(reward)}`}</p>}
          {guild && <p className={gain}><b>{`+${formatInt(guildPoints)}`}</b>{' points pour ta guilde'}</p>}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" aria-disabled={busy || undefined} onClick={() => { if (!busy) onRematch() }} className={`${playSm} max-sm:flex-1`}>
          <RotateCcw aria-hidden="true" className="size-5 shrink-0" />
          Revanche
        </button>
        <Link href="/battle" className={line}>Retour aux batailles</Link>
      </div>
      {limit !== null && <p className={hint}>{`La revanche est un nouveau défi\u00a0: il compte dans tes ${formatInt(limit)} défis du jour.`}</p>}
    </div>
  )
}

// Déroulé de la partie (M .deroule) : une phrase par tour, numérotée par compteur CSS (.steps) hors du texte de la ligne ; le role=log
// existe dès le premier écran de partie, pour que chaque tour ajouté soit annoncé. Le panneau est le div[role=log] d'avant le M6c, qui
// garde sa classe card-frame (règle P6a 1 ; son p-4 devient .panel).
export function TurnLog({ lines, questions }: { lines: { n: number; text: string }[]; questions: number | null }) {
  return (
    <div role="log" aria-label="Déroulé de la bataille" className="card-frame panel">
      <div className="panel-h">
        <h2><Layers aria-hidden="true" />Déroulé</h2>
        {questions !== null && <small>{`${formatInt(questions)} questions par attaque`}</small>}
      </div>
      <ol className="steps grid gap-2.5">
        {lines.map((l) => (
          <li key={l.n} className="grid grid-cols-[28px_minmax(0,1fr)] items-start gap-2.5 text-sm leading-[1.45] wrap-anywhere">{l.text}</li>
        ))}
      </ol>
      {!lines.length && <p className={hint}>Aucun tour joué pour l&apos;instant.</p>}
    </div>
  )
}
