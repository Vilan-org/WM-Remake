'use client'

import { ArrowLeftRight, ArrowRight, ArrowRightLeft, Check, CircleAlert, Info, Lock, MessageCircle, Plus, Undo2, User, X, type LucideIcon } from 'lucide-react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { Fragment, useEffect, useEffectEvent, useId, useRef, useState, type ReactNode, type Ref } from 'react'
import { Card } from '@/components/card/Card'
import { Bubble } from '@/components/dms/Bubble'
import type { Thread } from '@/components/dms/types'
import type { Mine } from '@/components/market/types'
import { PageHeader } from '@/components/shell/PageHeader'
import { useShop } from '@/components/shop/ShopProvider'
import { navEntry } from '@/components/shell/nav'
import { Chip, itemFace } from '@/components/trades/ItemChips'
import { STATUS_ICON, statusPill } from '@/components/trades/TradeCard'
import { TradeDetailRules } from '@/components/trades/TradeRules'
import { counterHref, peerOf, sensOf, STATUS_LABEL, type Trade, type TradeItem, type TradeStatus } from '@/components/trades/types'
import { useTradeAction } from '@/components/trades/useTradeAction'
import { Amount } from '@/components/ui/Amount'
import { Avatar } from '@/components/ui/Avatar'
import { BackLink } from '@/components/ui/BackLink'
import { dangerLine, line, link, linkAccent, play, quiet } from '@/components/ui/button'
import { Countdown } from '@/components/ui/Countdown'
import { HelpDialog } from '@/components/ui/HelpDialog'
import { LoadError } from '@/components/ui/LoadError'
import { Loading } from '@/components/ui/Loading'
import { ReadError } from '@/components/ui/Section'
import { api, ApiError } from '@/lib/api'
import { formatAgo, formatInt, wikibidous } from '@/lib/format'
import { usePoll } from '@/lib/poll'
import { createBrowserSupabase } from '@/lib/supabase/browser'

const entry = navEntry('/trades')

// Phrase de fin d'une offre close (M echange, FIN), selon que le joueur l'a reçue ; `p` : l'autre joueur. Seul le destinataire d'une
// offre peut y répondre par une contre-offre (1720_wm_trade_create.sql).
const END: Record<Exclude<TradeStatus, 'pending'>, (received: boolean, p: string) => string> = {
  accepted: (r, p) => `${r ? 'Tu as accepté cette offre' : `${p} a accepté ton offre`}\u00a0: les cartes et les W ont changé de main.`,
  declined: (r, p) => (r ? 'Tu as refusé cette offre.' : `${p} a refusé ton offre.`),
  cancelled: (r, p) => (r ? `${p} a annulé son offre.` : 'Tu as annulé cette offre avant sa réponse.'),
  countered: (r, p) => `${r ? 'Tu as répondu' : `${p} a répondu`} à cette offre par une contre-offre.`,
  expired: (r, p) => (r ? 'Cette offre a expiré sans ta réponse.' : `Cette offre a expiré sans réponse de ${p}.`),
}

// Avertissements de la scène (M .avis) : verrou (ambre), wikibidous seuls (info), vente (rouge, role=alert). Icône décorative.
const NOTICE: Record<'lock' | 'info' | 'sale', [LucideIcon, string, string]> = {
  lock: [Lock, 'bg-amber-400/7 shadow-[inset_0_0_0_1px_rgb(251_191_36/0.28)]', 'text-amber-400'],
  info: [Info, 'bg-[var(--color-surface-light)]', 'text-[var(--color-accent-light)]'],
  sale: [CircleAlert, 'bg-red-400/8 shadow-[inset_0_0_0_1px_rgb(248_113_113/0.35)]', 'text-red-400'],
}
function Notice({ kind, children }: { kind: keyof typeof NOTICE; children: ReactNode }) {
  const [Icon, box, tone] = NOTICE[kind]
  return (
    <div role={kind === 'sale' ? 'alert' : undefined} className={`flex gap-2.5 rounded-[14px] px-3.5 py-3 text-[13.5px] leading-[1.45] text-[var(--color-foreground)]/80 [&_b]:font-semibold [&_b]:text-[var(--color-foreground)] ${box}`}>
      <Icon aria-hidden="true" className={`mt-px size-[19px] shrink-0 ${tone}`} />
      <p className="min-w-0 flex-1 wrap-anywhere">{children}</p>
    </div>
  )
}

// « A », « A et B », « A, B et C » : titres de cartes en gras.
const titles = (ts: string[]) => ts.map((t, i) => (
  <Fragment key={i}>{i === 0 ? '' : i === ts.length - 1 ? ' et ' : ', '}<b>{t}</b></Fragment>
))

// Mes copies parties au marché (M avis.err) : un élément de mon côté dont la copie n'a plus assez d'unités dans ma collection (RLS de
// user_cards : les miennes seulement), alors qu'une de mes ventes en cours porte cette pile (auctions.user_card_id, 1700). Le verrou d'échange interdit d'ordinaire cette
// vente ; si elle a eu lieu, l'acceptation échouera (« Vous ne possédez pas cette carte ») : annulée, la vente rendrait la copie sous un
// autre id (M3-7). Une lecture en échec ne dit rien : le serveur revérifie tout à l'acceptation.
async function soldTitles(mine: TradeItem[]): Promise<string[]> {
  const need = new Map<string, number>()
  for (const i of mine) need.set(i.user_card_id, (need.get(i.user_card_id) ?? 0) + 1)
  if (!need.size) return []
  const { data, error } = await createBrowserSupabase().from('user_cards').select('id,count').in('id', [...need.keys()])
  if (error || !data) return []
  const held = new Map((data as { id: string; count: number }[]).map((r) => [r.id, r.count]))
  const short = mine.filter((i) => (held.get(i.user_card_id) ?? 0) < need.get(i.user_card_id)!)
  if (!short.length) return []
  const r = await api<Mine | null>('/api/marketplace/mine').catch(() => null)
  const sold = new Set(Array.isArray(r?.auctions) ? r.auctions.map((a) => a.user_card_id) : [])
  return [...new Set(short.filter((i) => sold.has(i.user_card_id)).map((i) => i.card.wikipedia_title))]
}

// /trades/[id] (M4-15, M6c : M echange) : retour, en-tête et son aide, sous-titre (contre-offre ↔ origine, date, statut focalisable),
// face-à-face, avertissements, actions ou phrase de fin, aparté « Avec X ». Aucun id fixe : ceux de useId() seulement.
export function TradeClient() {
  const { id } = useParams<{ id: string }>()
  const hid = useId()
  const [trade, setTrade] = useState<Trade | null>(null)
  // Joueur de la session du navigateur (P16) : undefined tant qu'elle n'est pas lue.
  const [uid, setUid] = useState<string | null>()
  const [missing, setMissing] = useState(false)
  const [failed, setFailed] = useState(false)
  // Fil avec l'autre joueur (GET /api/chat/[peerId], sans marquage lu) : ses deux derniers messages dans l'aparté.
  const [chat, setChat] = useState<Thread | null>(null)
  const [chatFailed, setChatFailed] = useState(false)
  // Titres de mes cartes parties au marché, et l'échange pour lequel la vérification est faite (data-ready l'attend).
  const [sold, setSold] = useState<{ id: string; titles: string[] } | null>(null)
  const status = useRef<HTMLParagraphElement>(null)
  const retryButton = useRef<HTMLButtonElement>(null)
  const back = useRef<HTMLAnchorElement>(null)
  const peerTitle = useRef<HTMLHeadingElement>(null)
  const retried = useRef(false)
  const chatRetried = useRef(false)
  // Lectures parties avant cet instant (performance.now) jetées : un poll en vol déferait la réponse d'une écriture (auction-client.tsx).
  const hold = useRef(0)
  // Mon avatar : celui de la coquille (nav de la boutique) ; celui de l'autre joueur vient de son fil.
  const { state: shop } = useShop()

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

  // L'autre participant, d'après la session (P16) : l'aparté, « Message à » et « Proposer un autre échange » le visent.
  const peer = trade && uid ? peerOf(trade, uid) : null
  const recipient = pending && !!uid && trade.recipient_id === uid
  const initiator = pending && !!uid && trade.initiator_id === uid

  const readChat = (peerId: string) => api<Thread | null>(`/api/chat/${peerId}`).then(
    (r) => {
      if (!Array.isArray(r?.messages) || !r.peer) return setChatFailed(true)
      setChat(r)
      setChatFailed(false)
    },
    () => setChatFailed(true),
  )
  // Relu à chaque affichage, une fois l'autre joueur connu.
  const onPeer = useEffectEvent((peerId: string) => void readChat(peerId))
  const peerId = peer?.id
  useEffect(() => {
    if (peerId) onPeer(peerId)
  }, [peerId])

  // Vente de mes cartes : vérifiée à chaque affichage d'une offre en attente (Activity compris), pas à chaque poll.
  const checkSale = useEffectEvent(() => {
    if (!trade || !uid) return
    const t = trade
    void soldTitles(t.items.filter((i) => i.offered_by === uid)).catch((): string[] => []).then((titles) => setSold({ id: t.id, titles }))
  })
  const saleFor = pending && uid ? trade.id : null
  useEffect(() => {
    if (saleFor) checkSale()
  }, [saleFor])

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
  // « Réessayer » de l'aparté disparu sous le clic : le focus va au titre de l'aparté.
  useEffect(() => {
    if (!chat && !chatFailed) return
    const want = chatRetried.current
    chatRetried.current = false
    if (want && document.activeElement === document.body) peerTitle.current?.focus()
  }, [chat, chatFailed])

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

  const chatDone = !peer || chat || chatFailed
  const saleDone = !pending || !uid || sold?.id === trade.id
  const ready = (trade && uid !== undefined && chatDone && saleDone) || failed || missing
  return (
    <div data-ready={ready ? '' : undefined} className="space-y-6 max-md:space-y-4">
      {missing ? (
        <div className="card-frame mx-auto flex max-w-md flex-col items-center gap-3 p-6 text-center">
          <h1 className="text-xl font-bold">Échange introuvable</h1>
          <Link ref={back} href="/trades" className={link}>Retour aux échanges</Link>
        </div>
      ) : !trade ? (
        <>
          <BackLink href="/trades">Retour aux échanges</BackLink>
          {failed ? <LoadError ref={retryButton} onRetry={retry} /> : <Loading label="Chargement de l'échange" />}
        </>
      ) : (
        <>
          <div className="space-y-2">
            <BackLink href="/trades">Retour aux échanges</BackLink>
            <PageHeader title="Détail de l'échange" icon={entry.icon}>
              {/* Aide (M echange--aide) : avant de répondre à une offre reçue, bon à savoir sur une offre envoyée. */}
              <HelpDialog title={uid === trade.recipient_id ? 'Avant de répondre' : 'Bon à savoir'}>
                <TradeDetailRules received={uid === trade.recipient_id} peer={peer?.username ?? trade.recipient.username} />
              </HelpDialog>
            </PageHeader>
            <Subtitle trade={trade} me={uid} statusRef={status} />
            {/* Seule échéance ciblable de la page (time.text-amber-600, R§6.8) ; une offre close n'en a plus (M echange--e10). */}
            {pending && (
              <p className="flex flex-wrap gap-x-2 text-sm">
                <span className="text-[var(--color-foreground)]/70">Expire dans</span>
                <Countdown endAt={trade.expires_at} />
              </p>
            )}
          </div>

          {/* Scène à gauche, aparté de 372 px à droite dès 1180 px (M .ech-lay), dessous avant. */}
          <div className="grid items-start gap-6 max-md:gap-4 min-[1180px]:grid-cols-[minmax(0,1fr)_372px]">
            <section aria-label="Contenu de l'offre" className="duel trade-scene min-w-0">
              <Scene
                trade={trade}
                me={uid ?? undefined}
                avatar={(who) => (who === uid ? shop?.nav.avatar_url : who === peer?.id ? chat?.peer.avatar_url : null) ?? null}
              />
              {pending && peer && uid && (
                <Notices trade={trade} me={uid} peer={peer.username} sold={sold?.id === trade.id ? sold.titles : []} />
              )}
              {peer && (
                <div className="flex flex-wrap items-center gap-2.5 border-t border-[var(--color-border)] pt-4 max-md:grid max-md:grid-cols-2 max-md:gap-2 max-md:pt-3.5">
                  {recipient ? (
                    <>
                      <button type="button" aria-disabled={busy || undefined} onClick={() => void act(trade, 'decline')} className={dangerLine}>
                        <X aria-hidden="true" className="size-[18px]" />
                        Refuser
                      </button>
                      <Link href={counterHref(trade)} className={line}>
                        <ArrowRightLeft aria-hidden="true" className="size-[18px]" />
                        Contre-offre
                      </Link>
                      {/* Le bouton de jeu de l'écran (M .btn-play) : à droite au bureau, en tête au téléphone (M .scene-f). */}
                      <button
                        type="button"
                        aria-disabled={busy || undefined}
                        onClick={() => void act(trade, 'accept')}
                        className={`${play} ml-auto max-md:order-first max-md:col-span-2 max-md:mb-1 max-md:ml-0 max-md:min-w-0 max-md:text-xl`}
                      >
                        <Check aria-hidden="true" className="size-6 shrink-0" />
                        Accepter l&apos;échange
                      </button>
                    </>
                  ) : initiator ? (
                    <>
                      <p className="min-w-0 flex-1 text-sm text-[var(--color-foreground)]/80 wrap-anywhere max-md:col-span-2">
                        {`En attente de la réponse de ${peer.username}.`}
                      </p>
                      <button type="button" aria-disabled={busy || undefined} onClick={() => void act(trade, 'cancel')} className={`${quiet} max-md:col-span-2 max-md:justify-center`}>
                        <Undo2 aria-hidden="true" className="size-[18px]" />
                        Annuler
                      </button>
                    </>
                  ) : trade.status !== 'pending' && (
                    <>
                      <p className="min-w-0 flex-1 text-sm text-[var(--color-foreground)]/80 wrap-anywhere max-md:col-span-2">
                        {END[trade.status](uid === trade.recipient_id, peer.username)}
                      </p>
                      {trade.counter_trade_id ? (
                        <Link href={`/trades/${trade.counter_trade_id}`} className={`${line} max-md:col-span-2`}>
                          <ArrowRightLeft aria-hidden="true" className="size-[18px]" />
                          Voir sa contre-offre
                        </Link>
                      ) : (
                        <Link href={`/trades/new?with=${peer.id}`} className={`${line} max-md:col-span-2`}>
                          <Plus aria-hidden="true" className="size-[18px]" />
                          Proposer un autre échange
                        </Link>
                      )}
                    </>
                  )}
                </div>
              )}
              {error && (error.status === null || error.status === trade.status) && (
                <p role="alert" className="text-sm font-medium text-red-400">{error.text}</p>
              )}
            </section>

            {peer && (
              // Aparté (M .ech-aside, « Avec X ») : l'autre joueur et ses deux derniers messages ; « Message à X » mène au fil. Sans présence,
              // guilde ni PRO avant les Tasks 24 et 26.
              <section aria-labelledby={`${hid}-peer`} className="card-frame panel">
                <div className="panel-h">
                  <h2 ref={peerTitle} id={`${hid}-peer`} tabIndex={-1} className="min-w-0 wrap-anywhere outline-none"><User />{`Avec ${peer.username}`}</h2>
                  {chat?.isFriend && <small>Ami</small>}
                </div>
                <div className="mb-3.5 flex items-center gap-3">
                  <Avatar url={chat?.peer.avatar_url ?? null} name={peer.username} size="ml" />
                  <b className="min-w-0 font-[family-name:var(--font-heading)] text-[17px] leading-tight font-bold wrap-anywhere">{peer.username}</b>
                </div>
                {chat ? (
                  chat.messages.length > 0 && (
                    <ol aria-label={`Derniers messages avec ${peer.username}`} className="mb-3 space-y-1.5">
                      {chat.messages.slice(-2).map((m) => (
                        <Bubble key={m.id} mine={m.sender_id === uid} name={peer.username} content={m.content} at={m.created_at} />
                      ))}
                    </ol>
                  )
                ) : chatFailed ? (
                  <div className="mb-3">
                    <ReadError onRetry={() => {
                      chatRetried.current = true
                      setChatFailed(false)
                      void readChat(peer.id)
                    }}
                    >
                      {`Tes derniers messages avec ${peer.username} n'ont pas pu être chargés.`}
                    </ReadError>
                  </div>
                ) : (
                  <Loading label="Chargement des messages" />
                )}
                {chat?.messages.length ? (
                  <Link href={`/dms?with=${peer.id}`} className={`${link} gap-1.5 wrap-anywhere`}>
                    {`Message à ${peer.username}`}
                    <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
                  </Link>
                ) : (
                  <Link href={`/dms?with=${peer.id}`} className={`${line} w-full wrap-anywhere`}>
                    <MessageCircle aria-hidden="true" className="size-[18px] shrink-0" />
                    {`Message à ${peer.username}`}
                  </Link>
                )}
              </section>
            )}
          </div>
        </>
      )}
    </div>
  )
}

// Sous-titre (M .phead-sub) : qui propose à qui (« De X à Y », texte de l'app) ou, pour une contre-offre, le lien vers l'offre d'origine ;
// la date de l'offre ; le statut, cible du focus quand les actions disparaissent (`main p[tabindex="-1"]`).
function Subtitle({ trade: t, me, statusRef }: { trade: Trade; me: string | null | undefined; statusRef: Ref<HTMLParagraphElement> }) {
  const Icon = STATUS_ICON[t.status]
  const origin = t.parent_trade_id && `/trades/${t.parent_trade_id}`
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[15px] text-[var(--color-foreground)]/70">
      <p className="min-w-0 wrap-anywhere">
        {origin && me === t.recipient_id ? (
          <>{`Contre-offre de ${t.initiator.username} à `}<Link href={origin} className={linkAccent}>ton offre</Link></>
        ) : origin && me === t.initiator_id ? (
          <>{'Ta contre-offre à '}<Link href={origin} className={linkAccent}>{`l'offre de ${t.recipient.username}`}</Link></>
        ) : (
          `De ${t.initiator.username} à ${t.recipient.username}`
        )}
        {' · '}
        <time dateTime={t.created_at}>{formatAgo(t.created_at)}</time>
      </p>
      <p ref={statusRef} tabIndex={-1} className={`${statusPill(t.status)} outline-none`}>
        <Icon aria-hidden="true" className="size-[13px]" />
        {STATUS_LABEL[t.status].text}
      </p>
    </div>
  )
}

// Face-à-face (M .scene-b) : l'initiateur à gauche (« X offre »), le destinataire à droite (« En échange de »), libellés de l'app ;
// en-têtes sur une rangée, cartes sur la suivante, la flèche centrée sur la hauteur d'une carte (0,7 × sa largeur). Une carte de 196 px,
// 140 px dès qu'un côté en a plusieurs ; au téléphone, la largeur de la colonne (160 px au plus). Sous chaque carte, sa puce (R§6.8).
function Scene({ trade: t, me, avatar }: { trade: Trade; me: string | undefined; avatar: (who: string) => string | null }) {
  const sides = [
    { who: t.initiator, label: `${t.initiator.username} offre`, wb: t.initiator_wikibidous, col: 'col-start-1' },
    { who: t.recipient, label: 'En échange de', wb: t.recipient_wikibidous, col: 'col-start-3' },
  ].map((s) => ({ ...s, items: t.items.filter((i) => i.offered_by === s.who.id), sens: sensOf(t, s.who.id, me) }))
  const several = sides.some((s) => s.items.length > 1)
  return (
    <div className={`@container grid grid-cols-[minmax(0,1fr)_56px_minmax(0,1fr)] gap-x-3 gap-y-3.5 max-md:grid-cols-[minmax(0,1fr)_28px_minmax(0,1fr)] max-md:gap-1 ${several ? 'md:grid-cols-[minmax(0,1fr)_44px_minmax(0,1fr)] md:gap-x-2' : ''}`}>
      {sides.map((s) => (
        <Fragment key={s.col}>
          <div className={`${s.col} row-start-1 flex min-h-11 min-w-0 items-center gap-2.5 justify-self-center max-md:min-h-0 max-md:items-start max-md:gap-2 max-md:justify-self-start`}>
            <Avatar url={avatar(s.who.id)} name={s.who.username} size="md" />
            <div className="min-w-0">
              <h2 className="font-[family-name:var(--font-heading)] text-base leading-tight font-bold wrap-anywhere max-md:text-sm">{s.label}</h2>
              {s.sens && (
                <p className={`text-[12.5px] font-semibold max-md:text-xs ${s.sens.gets ? 'text-[var(--color-accent-light)]' : 'text-[var(--color-foreground)]/70'}`}>
                  {s.sens.text}
                </p>
              )}
            </div>
          </div>
          <div className={`${s.col} row-start-2 flex min-w-0 flex-col items-center gap-3.5 max-md:items-stretch max-md:gap-2.5`}>
            {s.items.length > 0 && (
              <div className="flex flex-wrap justify-center gap-3.5 max-md:gap-2.5">
                {s.items.map((i, n) => (
                  // Une unité par élément : la même copie peut revenir, l'ordre de la réponse (P7) est la seule clé stable.
                  <div key={n} className={`@container grid gap-2 ${several ? 'w-[140px]' : 'w-[196px]'} max-md:mx-auto max-md:w-full max-md:max-w-40`}>
                    <Card card={itemFace(i)} size="scene" isShiny={i.is_shiny} />
                    <Chip item={i} className="text-center" />
                  </div>
                ))}
              </div>
            )}
            {s.wb > 0 && (
              <div className="flex items-center justify-center gap-2.5 self-center rounded-[14px] bg-[var(--color-coin)]/8 px-3.5 py-2.5 shadow-[inset_0_0_0_1px_rgb(252_211_77/0.25)] max-md:gap-1.5 max-md:self-stretch max-md:px-2.5 max-md:py-2">
                <Amount n={s.wb} size="lg" />
                <small aria-hidden="true" className="text-[12.5px] text-[var(--color-foreground)]/70 max-md:hidden">{wikibidous(s.wb)}</small>
              </div>
            )}
            {!s.items.length && !s.wb && <p className="py-2.5 text-[13px] text-[var(--color-foreground)]/70">Rien</p>}
          </div>
        </Fragment>
      ))}
      {/* Les flèches de l'original (lucide arrow-left-right, R§6.8) dans leur rond (M .scene .swap), décoratives. Au téléphone, calées sur
          la grille même (100cqi, moins sa colonne de 28 px et ses deux écarts de 4 px) : les marges de la coquille n'y entrent pas. */}
      <div
        aria-hidden="true"
        className={`col-start-2 row-start-2 grid place-items-center self-start ${several ? 'mt-[76px]' : 'mt-[109px]'} max-md:mt-[calc(min(160px,(100cqi_-_36px)/2)*0.7_-_18px)]`}
      >
        <span className={`grid size-14 place-items-center rounded-full bg-[var(--color-background)] text-[var(--color-accent-light)] shadow-[inset_0_0_0_2px_rgb(52_211_153/0.45),0_0_24px_-6px_rgb(52_211_153/0.5)] ${several ? 'md:size-11' : ''} max-md:relative max-md:z-[1] max-md:-mx-1 max-md:size-9`}>
          <ArrowLeftRight className="size-[26px] max-md:size-5" />
        </span>
      </div>
    </div>
  )
}

// Avertissements d'une offre en attente, calculés (M .avis) : ma carte partie au marché ; mes cartes verrouillées ; mes wikibidous seuls,
// pas mis de côté. `qui` : celui dont l'acceptation déclenche la vérification.
function Notices({ trade: t, me, peer, sold }: { trade: Trade; me: string; peer: string; sold: string[] }) {
  const mine = [...new Set(t.items.filter((i) => i.offered_by === me).map((i) => i.card.wikipedia_title))]
  const wb = me === t.initiator_id ? t.initiator_wikibidous : t.recipient_wikibidous
  const qui = me === t.recipient_id ? 'tu acceptes' : `${peer} accepte`
  const many = mine.length > 1
  return (
    <>
      {sold.length > 0 && (
        <Notice kind="sale">
          {titles(sold)}
          {` ${sold.length > 1 ? 'sont' : 'est'} en vente au marché et tu n'en as plus d'autre copie\u00a0: l'échange échouera s'il est accepté.`}
        </Notice>
      )}
      {mine.length > 0 ? (
        <Notice kind="lock">
          {titles(mine)}
          {` ${many ? 'sont verrouillées' : 'est verrouillée'} tant que cette offre est en attente\u00a0: tu ne peux ni ${many ? 'les' : 'la'} vendre ni ${many ? 'les' : 'la'} défausser. Rien n'est mis de côté pour autant\u00a0: ${wb ? 'tes cartes et tes W sont revérifiés' : 'tes cartes sont revérifiées'} quand ${qui}.`}
        </Notice>
      ) : wb > 0 && (
        <Notice kind="info">{`Tes ${formatInt(wb)}\u202fW ne sont pas mis de côté\u00a0: ils sont revérifiés quand ${qui}.`}</Notice>
      )}
    </>
  )
}
