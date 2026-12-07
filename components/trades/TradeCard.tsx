import { ArrowLeftRight, ArrowRight, ArrowRightLeft, Check, Clock, Hourglass, MessageCircle, Undo2, X, type LucideIcon } from 'lucide-react'
import Link from 'next/link'
import { useId } from 'react'
import { Avatar } from '@/components/ui/Avatar'
import { dangerLine, line, okLine, quiet } from '@/components/ui/button'
import { WCoin } from '@/components/ui/WCoin'
import { formatAgo, formatInt, wikibidous } from '@/lib/format'
import { ItemChips } from './ItemChips'
import { counterHref, peerOf, STATUS_LABEL, type Trade, type TradeStatus } from './types'
import type { TradeAction } from './useTradeAction'

// Icône de la pastille de statut (M .badge) : décorative, le texte « · Statut » porte le sens.
const STATUS_ICON: Record<TradeStatus, LucideIcon> = {
  pending: Hourglass, accepted: Check, declined: X, cancelled: Undo2, expired: Clock, countered: ArrowRightLeft,
}
// Sens pour le joueur (M .sens) : au présent tant que l'offre attend, au passé une fois acceptée, rien sinon (rien n'a changé de main).
const SENS: Partial<Record<TradeStatus, [string, string]>> = { pending: ['tu reçois', 'tu donnes'], accepted: ['tu as reçu', 'tu as donné'] }

// Les deux côtés d'un échange, « <pseudo> offre » ⇄ « En échange de » (M .offre-b) : vignettes et puces, wikibidous (au-dessus de 0),
// et, quand le joueur `me` est connu, ce qu'il reçoit (en accent clair) ou donne. Des span seulement : la carte de la liste les rend
// dans son bouton ; le détail les reprend.
export function TradeSides({ trade: t, me }: { trade: Trade; me?: string }) {
  const side = (who: string, title: string, wb: number) => {
    const sens = me && SENS[t.status]
    const gets = !!sens && who !== me
    const tone = gets ? 'text-[var(--color-accent-light)]' : 'text-[var(--color-foreground)]/70'
    return (
      <span className="flex min-w-0 flex-col gap-2.5 max-md:gap-2">
        <span className="flex items-baseline justify-between gap-2 max-md:flex-col max-md:gap-0">
          <span className={`min-w-0 text-[11.5px] leading-4 font-semibold tracking-[0.07em] uppercase wrap-anywhere ${tone}`}>{title}</span>
          {sens && <span className={`shrink-0 text-xs font-semibold ${tone}`}>{sens[gets ? 0 : 1]}</span>}
        </span>
        <ItemChips items={t.items.filter((i) => i.offered_by === who)} />
        {wb > 0 && (
          <span className="flex min-w-0 items-center gap-2.5 max-md:gap-2">
            <span className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-[var(--color-coin)]/12 max-md:h-11">
              <WCoin className="size-7 text-[var(--color-coin)]" />
            </span>
            <span className="min-w-0 font-[family-name:var(--font-heading)] text-base font-extrabold tabular-nums wrap-anywhere">{`${formatInt(wb)} ${wikibidous(wb)}`}</span>
          </span>
        )}
      </span>
    )
  }
  return (
    <span className="grid grid-cols-[minmax(0,1fr)_40px_minmax(0,1fr)] gap-2.5 max-md:grid-cols-[minmax(0,1fr)_24px_minmax(0,1fr)] max-md:gap-0">
      {side(t.initiator_id, `${t.initiator.username} offre`, t.initiator_wikibidous)}
      {/* Les flèches de l'original (lucide arrow-left-right, R§6.8) dans leur rond (M .swap), décoratives. */}
      <span className="grid place-items-center">
        <span className="relative z-[1] grid size-10 place-items-center rounded-full bg-[var(--color-background)] text-[var(--color-accent-light)] shadow-[inset_0_0_0_1px_var(--color-border)] max-md:-mx-1.5 max-md:size-9">
          <ArrowLeftRight aria-hidden="true" className="size-5" />
        </span>
      </span>
      {side(t.recipient_id, 'En échange de', t.recipient_wikibidous)}
    </span>
  )
}

// Offre de /trades (DOM du contrat, R§6.8 ; M .offre) : div.card-frame.p-4 > button au nom figé, qui mène au détail ; aria-describedby
// distingue les offres entre elles. Les actions (M .offre-f) sont voisines du bouton, chacune décrite comme lui : Accepter, Refuser et
// Contre-offre pour une offre reçue en attente, Annuler pour une offre envoyée, « Message à X » toujours (E17).
export function TradeCard({ trade: t, me, onOpen, onAct, busy }: {
  trade: Trade
  me: string
  onOpen: () => void
  onAct: (a: TradeAction) => void
  busy: boolean
}) {
  const id = useId()
  const status = STATUS_LABEL[t.status]
  const Icon = STATUS_ICON[t.status]
  const ago = formatAgo(t.created_at)
  const pending = t.status === 'pending'
  const peer = peerOf(t, me)
  const off = busy || undefined
  // Au téléphone, les actions d'une offre en attente sur deux colonnes, centrées (M .offre-f).
  const grid = pending ? 'max-md:grid max-md:grid-cols-2 max-md:gap-2 max-md:pt-3' : 'max-md:pt-1.5'
  return (
    <div className="card-frame p-4 grid gap-3.5 transition-colors hover:bg-[var(--color-surface-light)] max-md:gap-3 max-md:px-3 max-md:py-3.5">
      <button type="button" aria-label="Voir le détail de l'échange" aria-describedby={id} onClick={onOpen} className="grid w-full gap-3.5 rounded-xl text-left max-md:gap-3">
        <span className="flex min-w-0 items-center gap-3 max-md:gap-2.5">
          <Avatar url={null} name={t.initiator.username} size="md" />
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-[var(--color-foreground)]/70">
            <span className="basis-full font-[family-name:var(--font-heading)] text-base leading-tight font-bold text-[var(--color-foreground)] wrap-anywhere">
              {`De ${t.initiator.username}`}
            </span>
            {/* L'élément coloré du contrat (P17) est la pastille ; « · » gardé, l'icône avant lui. Contour seul : sur un fond teinté, l'ambre
                de « En attente » passerait sous 4,5:1 au survol (lib/contrast.test.ts). */}
            <span className={`${status.className} inline-flex h-[22px] shrink-0 items-center gap-1 rounded-full border border-current/30 px-2 text-[11.5px] font-bold`}>
              <Icon aria-hidden className="size-[13px]" />
              {`· ${status.text}`}
            </span>
            <time dateTime={t.created_at}>{ago}</time>
          </span>
          <span aria-hidden="true" className="inline-flex min-h-11 shrink-0 items-center gap-1 text-[13px] font-semibold text-[var(--color-accent-light)]">
            <span className="max-md:hidden">Détail</span>
            <ArrowRight className="size-4 max-md:size-5" />
          </span>
        </span>
        <TradeSides trade={t} me={me} />
        <span id={id} className="sr-only">{`De ${t.initiator.username} · ${status.text} · ${ago}`}</span>
      </button>
      <div className={`flex flex-wrap items-center gap-2.5 border-t border-[var(--color-border)] pt-3.5 ${grid}`}>
        {pending && t.recipient_id === me && (
          <>
            <button type="button" aria-describedby={id} aria-disabled={off} onClick={() => onAct('accept')} className={okLine}>
              <Check aria-hidden className="size-[18px]" />
              Accepter
            </button>
            <button type="button" aria-describedby={id} aria-disabled={off} onClick={() => onAct('decline')} className={dangerLine}>
              <X aria-hidden className="size-[18px]" />
              Refuser
            </button>
            <Link href={counterHref(t)} aria-describedby={id} className={line}>
              <ArrowRightLeft aria-hidden className="size-[18px]" />
              Contre-offre
            </Link>
          </>
        )}
        {pending && t.initiator_id === me && (
          <button type="button" aria-describedby={id} aria-disabled={off} onClick={() => onAct('cancel')} className={`${quiet} max-md:justify-center`}>
            <Undo2 aria-hidden className="size-[18px]" />
            Annuler
          </button>
        )}
        {peer && (
          <Link href={`/dms?with=${peer.id}`} aria-describedby={id} className={`${quiet} ml-auto min-w-0 wrap-anywhere max-md:ml-0 max-md:justify-center`}>
            <MessageCircle aria-hidden className="size-[18px] shrink-0" />
            {/* Au téléphone, « à X » reste lu (sr-only) tant que l'offre attend : la place manque à côté des autres actions. Un seul
                élément de texte : le gap du lien doublerait l'espace entre « Message » et « à X ». */}
            <span>Message<span className={pending ? 'max-md:sr-only' : undefined}>{` à ${peer.username}`}</span></span>
          </Link>
        )}
      </div>
    </div>
  )
}
