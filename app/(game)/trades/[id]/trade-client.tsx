'use client'

import { MessageCircle } from 'lucide-react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { PageHeader } from '@/components/shell/PageHeader'
import { navEntry } from '@/components/shell/nav'
import { TradeSides } from '@/components/trades/TradeCard'
import { counterHref, peerOf, STATUS_LABEL, type Trade } from '@/components/trades/types'
import { useTradeAction } from '@/components/trades/useTradeAction'
import { ghost, link, primary } from '@/components/ui/button'
import { Countdown } from '@/components/ui/Countdown'
import { LoadError } from '@/components/ui/LoadError'
import { Loading } from '@/components/ui/Loading'
import { api, ApiError } from '@/lib/api'
import { usePoll } from '@/lib/poll'
import { createBrowserSupabase } from '@/lib/supabase/browser'

const entry = navEntry('/trades')

// /trades/[id] (M4-15). Aucun id d'élément : le statut est la cible du focus quand les actions disparaissent.
export function TradeClient() {
  const { id } = useParams<{ id: string }>()
  const [trade, setTrade] = useState<Trade | null>(null)
  // Joueur de la session du navigateur (P16) : undefined tant qu'elle n'est pas lue.
  const [uid, setUid] = useState<string | null>()
  const [missing, setMissing] = useState(false)
  const [failed, setFailed] = useState(false)
  const status = useRef<HTMLParagraphElement>(null)
  const retryButton = useRef<HTMLButtonElement>(null)
  const back = useRef<HTMLAnchorElement>(null)
  const retried = useRef(false)
  // Lectures parties avant cet instant (performance.now) jetées : un poll en vol déferait la réponse d'une écriture (auction-client.tsx).
  const hold = useRef(0)

  const read = () => {
    const started = performance.now()
    return api<{ trade: Trade } | null>(`/api/trades/${id}`).then(
      (r) => {
        if (started < hold.current) return
        // 2xx au corps illisible (portail captif, connexion coupée après les en-têtes : api() rend null) ou sans `trade` : une lecture en échec.
        if (!r?.trade) return setFailed(true)
        setTrade(r.trade)
        setFailed(false)
      },
      (e) => {
        if (started < hold.current) return
        // Inconnu ou étranger (404), adresse invalide (400) : « Échange introuvable ». Autre échec : l'échange affiché reste.
        if (e instanceof ApiError && (e.status === 404 || e.status === 400)) setMissing(true)
        else setFailed(true)
      },
    )
  }
  // Lu à chaque affichage (Activity compris), puis toutes les 20 s tant qu'il est en attente (M4-15).
  const onShow = useEffectEvent(() => void read())
  useEffect(() => onShow(), [])
  useEffect(() => {
    void createBrowserSupabase().auth.getSession().then(({ data }) => setUid(data.session?.user.id ?? null))
  }, [])
  const pending = trade?.status === 'pending'
  usePoll(read, 20_000, pending)

  // L'autre participant, d'après la session (P16) : « Message à » mène à son fil.
  const peer = trade && uid ? peerOf(trade, uid) : null
  const recipient = pending && !!uid && trade.recipient_id === uid
  const initiator = pending && !!uid && trade.initiator_id === uid
  // Les actions disparaissent sous le focus (action faite, refus relu, poll) ou « Réessayer » sous le clic : le focus tombé sur body va
  // au statut, au « Réessayer » revenu, ou à « Retour aux échanges ». Rien si le joueur l'a mis ailleurs.
  const had = useRef(false)
  useEffect(() => {
    const lost = had.current && !(recipient || initiator)
    had.current = recipient || initiator
    if (!trade && !failed && !missing) return
    const want = lost || retried.current
    retried.current = false
    if (want && document.activeElement === document.body) (missing ? back : trade ? status : retryButton).current?.focus()
  }, [recipient, initiator, trade, failed, missing])

  // Une action à la fois (aria-disabled et garde, jamais disabled) ; un poll parti avant la réponse est jeté. Un refus relit l'échange.
  const { act, busy, error } = useTradeAction({
    applied: (t) => {
      hold.current = performance.now()
      setTrade(t)
    },
    refused: () => {
      hold.current = performance.now()
      return read()
    },
  })

  function retry() {
    retried.current = true
    setFailed(false)
    void read()
  }

  const ready = (trade && uid !== undefined) || failed || missing
  return (
    <div data-ready={ready ? '' : undefined} className="space-y-6">
      {missing ? (
        <div className="card-frame mx-auto flex max-w-md flex-col items-center gap-3 p-6 text-center">
          <h1 className="text-xl font-bold">Échange introuvable</h1>
          <Link ref={back} href="/trades" className={link}>Retour aux échanges</Link>
        </div>
      ) : !trade ? (
        failed ? (
          <LoadError ref={retryButton} onRetry={retry} />
        ) : (
          <Loading label="Chargement de l'échange" />
        )
      ) : (
        <>
          <PageHeader title="Détail de l'échange" icon={entry.icon} />
          <div className="card-frame space-y-4 p-4">
            <p className="wrap-anywhere">{`De ${trade.initiator.username} à ${trade.recipient.username}`}</p>
            {peer && (
              <Link href={`/dms?with=${peer.id}`} className={`${link} gap-2 wrap-anywhere`}>
                <MessageCircle className="size-4 shrink-0" />
                {`Message à ${peer.username}`}
              </Link>
            )}
            <p ref={status} tabIndex={-1} className={`font-semibold outline-none ${STATUS_LABEL[trade.status].className}`}>
              {STATUS_LABEL[trade.status].text}
            </p>
            <p className="flex flex-wrap gap-x-2 text-sm">
              <span className="text-[var(--color-foreground)]/70">Expire dans</span>
              <Countdown endAt={trade.expires_at} over={trade.status !== 'pending'} />
            </p>
            <TradeSides trade={trade} me={uid ?? undefined} />
          </div>
          {recipient && (
            <div className="flex flex-wrap gap-3">
              <button type="button" aria-disabled={busy || undefined} onClick={() => void act(trade, 'accept')} className={primary}>Accepter</button>
              <button type="button" aria-disabled={busy || undefined} onClick={() => void act(trade, 'decline')} className={ghost}>Refuser</button>
              <Link href={counterHref(trade)} className={ghost}>Contre-offre</Link>
            </div>
          )}
          {initiator && (
            <button type="button" aria-disabled={busy || undefined} onClick={() => void act(trade, 'cancel')} className={ghost}>Annuler</button>
          )}
          {error && (error.status === null || error.status === trade.status) && (
            <p role="alert" className="text-sm font-medium text-red-400">{error.text}</p>
          )}
          {(trade.parent_trade_id || trade.counter_trade_id) && (
            <div className="flex flex-wrap gap-x-6">
              {trade.parent_trade_id && <Link href={`/trades/${trade.parent_trade_id}`} className={link}>Voir l&apos;offre d&apos;origine</Link>}
              {trade.counter_trade_id && <Link href={`/trades/${trade.counter_trade_id}`} className={link}>Voir la contre-offre</Link>}
            </div>
          )}
        </>
      )}
    </div>
  )
}
