import { Check, Crown, Timer, TriangleAlert, X } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { Card } from '@/components/card/Card'
import { Amount } from '@/components/ui/Amount'
import { Avatar } from '@/components/ui/Avatar'
import { Badge } from '@/components/ui/Badge'
import { Countdown } from '@/components/ui/Countdown'
import { frameless } from '@/components/ui/panel'
import { formatAgo, formatInt, formatW, wikibidous } from '@/lib/format'
import { auctionFace, type Auction } from './types'

// « Mes enchères » (R§5.5, P21) : texte, icône, ruban posé au-dessus de la carte (M .mk-flag, la pastille « Nouvelle » de la collection :
// .ribbon.tile-new) et liseré de la tuile (M .mk-tile.is-*). Couples encre / fond de lib/contrast.test.ts : encre sur émeraude, sur red-400,
// sur green-400, /80 sur surface claire (le neutre de Badge) ; une enchère perdue est terminée : dans « Mes enchères », elle passe en ligne.
const STATE = {
  leading: ['En tête', Crown, '', 'border-[var(--color-accent)]/60'],
  outbid: ['Surenchéri', TriangleAlert, 'bg-red-400 text-[var(--color-alert-foreground)]', 'border-red-400/60'],
  won: ['Gagnée', Check, 'bg-green-400', 'border-green-400/35'],
  lost: ['Perdue', X, 'bg-[var(--color-surface-light)] text-[var(--color-foreground)]/80', ''],
} as const

const label = 'text-[var(--color-foreground)]/70'

// Issue d'une vente terminée (« Historique », « Gagnées », P21) ; le détail d'une retirée répond 404 (M3-16), le lien reste celui du contrat.
function outcome(a: Auction): [string, string?] | null {
  if (a.status === 'settled_sold') return [`Vendue pour ${formatInt(a.final_price ?? 0)} ${wikibidous(a.final_price ?? 0)}`]
  if (a.status === 'settled_unsold') return ['Invendue', label]
  return a.status === 'cancelled' ? ['Retirée', label] : null
}

// DOM du contrat (R§6.8, M3-24) : div#marketplace-auction-<id> > a.card-frame.block.p-3, rendu dans la seule liste de l'onglet visible (M3-2).
// Aucun contrôle dans le lien (P30) : ni owned (étoile des favoris), ni onClick sur Card ; *:cursor-pointer! couvre son curseur inline.
// Dessin « jeu » (M .mk-tile) : ruban d'état, mise et durée (dl), « Ta mise » dans « Mes enchères », vendeur à côté de son avatar (2460 ;
// son initiale sans image). Sous sm, la carte touche la tuile : deux tuiles par rangée dès 360 px (carte de 43vw, R§6.4).
export function AuctionTile({ auction: a }: { auction: Auction }) {
  const state = a.my_state && STATE[a.my_state]
  const Icon = state && state[1]
  const ended = outcome(a)
  const amount = a.current_bid ?? a.base_amount
  return (
    <div id={`marketplace-auction-${a.id}`}>
      <Link
        href={`/marketplace/${a.id}`}
        className={`card-frame block p-3 relative max-sm:p-0 transition-colors hover:bg-[var(--color-surface-light)] *:cursor-pointer!${state ? ` ${state[3]}` : ''}`}
      >
        <Card size="grid" card={auctionFace(a)} isShiny={a.is_shiny} />
        {state && Icon && (
          <span className={`ribbon tile-new top-0.5 gap-1 max-sm:-top-2.5 ${state[2]}`}>
            <Icon aria-hidden="true" className="size-3 shrink-0" strokeWidth={2.6} />
            {state[0]}
          </span>
        )}
        {/* w-0 min-w-full : la largeur de la tuile est celle de la carte, un long pseudo est tronqué au lieu de l'élargir. */}
        <div className="mt-3 w-0 min-w-full space-y-1.5 text-sm max-sm:mt-2 max-sm:px-2 max-sm:pb-2.5">
          {(a.owned || ended) && (
            <div className="flex flex-wrap gap-x-2 text-xs font-semibold">
              {a.owned && <p className="text-[var(--color-accent-light)]">Possédée</p>}
              {ended && <p className={ended[1]}>{ended[0]}</p>}
            </div>
          )}
          {/* Libellés sur une ligne, valeurs sur la suivante (M .mk-l, .mk-p), chaque paire gardée dans l'ordre du DOM (lue libellé puis
              valeur) : flex et order, la ligne coupée par ::after ; une durée trop longue passe dessous, à droite. */}
          <dl className="flex flex-wrap items-center justify-between gap-x-1.5 gap-y-0.5 after:order-3 after:basis-full after:content-['']">
            <dt className={`order-1 text-xs ${label}`}>{a.current_bid === null ? 'Mise de départ' : 'Mise actuelle'}</dt>
            <dd className="order-4"><Amount n={amount} /></dd>
            <dt className={`order-2 text-xs ${label}`}>Durée</dt>
            <dd className="order-5 ml-auto inline-flex items-center gap-1 text-xs font-bold whitespace-nowrap text-amber-600">
              <Timer aria-hidden="true" className="size-3.5 shrink-0" />
              <Countdown endAt={a.end_at} over={a.status !== 'active'} />
            </dd>
          </dl>
          {a.my_last_bid !== undefined && (
            <p className={`flex flex-wrap items-center gap-x-1 text-[12.5px] ${label}`}>
              {'Ta mise\u00a0: '}
              <Amount n={a.my_last_bid} size="sm" />
            </p>
          )}
          <div className="flex min-h-7 items-center gap-1.5">
            <Avatar url={a.seller.avatar_url} name={a.seller.username} size="xs" />
            {/* Une seule ligne (la maquette .mk-who2 cède au contrat R§6.8) : innerText, et pas seulement textContent, reste « Vendu par X ». */}
            <p className="truncate min-w-0 flex-1 text-[12.5px] leading-tight font-semibold">
              <span className={`text-[11.5px] font-normal ${label}`}>Vendu par </span>
              {a.seller.username}
            </p>
          </div>
        </div>
      </Link>
    </div>
  )
}

// Enchère terminée en ligne (M .row de « Terminées » et de « Tes ventes terminées ») : vignette, titre, ce qui s'est passé, issue et
// prix. Elle garde l'id du contrat et a.card-frame vers l'enchère (R§6.8, règle 1), son cadre effacé (« Historique », « Mes enchères » ;
// détail d'une retirée : 404, M3-16).
export function AuctionRow({ auction: a }: { auction: Auction }) {
  const date = a.settled_at && <time dateTime={a.settled_at}>{formatAgo(a.settled_at)}</time>
  const price = a.final_price ?? a.current_bid
  const [badge, sub]: [ReactNode, ReactNode] =
    a.my_state === 'won' ? [<Badge key="b" tone="win"><Check />Gagnée</Badge>, <>{`Vendu par ${a.seller.username} · `}{date}</>]
    : a.my_state === 'lost' ? [<Badge key="b" tone="alert"><X />Perdue</Badge>,
      <>{`Ta mise\u00a0: ${formatW(a.my_last_bid ?? 0)} · remportée par ${a.current_bidder?.username ?? '—'} · `}{date}</>]
    : a.status === 'settled_sold' ? [<Badge key="b" tone="win"><Check />Vendue</Badge>, <>{`Achetée par ${a.current_bidder?.username ?? '—'} · `}{date}</>]
    : a.status === 'settled_unsold' ? [<Badge key="b" tone="neutral">Invendue</Badge>, <>{'Personne n\'a misé\u00a0: revenue dans ta collection · '}{date}</>]
    : [<Badge key="b" tone="muted">Retirée</Badge>, 'Revenue dans ta collection']
  return (
    <div id={`marketplace-auction-${a.id}`}>
      <Link href={`/marketplace/${a.id}`} className={`${frameless} flex items-center gap-3 rounded-xl p-2 transition-colors hover:bg-[var(--color-surface-light)] max-sm:items-start`}>
        <Card size="mini" card={auctionFace(a)} />
        <span className="min-w-0 flex-1">
          <b className="block font-semibold wrap-anywhere">{a.card.wikipedia_title}</b>
          <small className={`block text-[13px] ${label}`}>{sub}</small>
        </span>
        <span className="flex shrink-0 items-center gap-2.5 max-sm:flex-col max-sm:items-end max-sm:gap-1.5">
          {badge}
          {a.status === 'settled_sold' && price !== null && <Amount n={price} />}
        </span>
      </Link>
    </div>
  )
}
