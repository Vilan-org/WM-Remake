'use client'

import { ArrowLeft, Bookmark, Clock, Crown, Gavel, Maximize2, Sparkles, Timer, TrendingDown, TrendingUp, Trophy, Undo2 } from 'lucide-react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore, type FormEvent } from 'react'
import { Card, PASTILLE } from '@/components/card/Card'
import { BidBox, type BidResult } from '@/components/market/BidBox'
import { MarketPanel } from '@/components/market/MarketPanel'
import { auctionFace, type Auction } from '@/components/market/types'
import { PageHeader } from '@/components/shell/PageHeader'
import { navEntry } from '@/components/shell/nav'
import { useShop } from '@/components/shop/ShopProvider'
import { Amount } from '@/components/ui/Amount'
import { AmountField } from '@/components/ui/AmountField'
import { Avatar } from '@/components/ui/Avatar'
import { BackLink } from '@/components/ui/BackLink'
import { Badge, RarityTag } from '@/components/ui/Badge'
import { dangerLine, iconLine, line, linkAccent, playSm, pressed } from '@/components/ui/button'
import { Countdown } from '@/components/ui/Countdown'
import { Empty, EmptyIcon } from '@/components/ui/Empty'
import { fieldHint } from '@/components/ui/field'
import { Loading } from '@/components/ui/Loading'
import { Notice } from '@/components/ui/Notice'
import { SheetDialog } from '@/components/ui/SheetDialog'
import { toast } from '@/components/ui/toast'
import { api, ApiError, apiOnce, unsure, userMessage } from '@/lib/api'
import { serverNow, subscribeClock } from '@/lib/clock'
import { formatAgo, formatInt, formatTime, formatW, profileHref, wikibidous } from '@/lib/format'
import { useOnScreen } from '@/lib/on-screen'
import { usePoll } from '@/lib/poll'
import { rarityOf } from '@/lib/rarity'
import { ownId } from '@/lib/reads'
import { readWished, saveWished, WISH_FAILED } from '@/lib/wishlist'

type Bid = { amount: number; placed_at: string; bidder: { username: string; avatar_url: string | null } }
type Detail = { auction: Auction; bids: Bid[] }

const entry = navEntry('/marketplace')
// Le cache partagé du détail peut servir l'état d'avant une écriture pendant 2 s (profil auction, M3-22).
const STALE_MS = 2_000
// Réponse perdue ou 5xx : l'action a pu avoir lieu ; relancée, elle garde sa clé (apiOnce) et le serveur rejoue sa réponse.
const UNSURE = 'L\'action n\'a pas été confirmée\u00a0: elle a peut-être eu lieu. L\'enchère se met à jour.'
const UNREAD = 'L\'enchère n\'a pas pu être chargée.'
// Chiffre clé (M .ench-kpi) et bloc de gestion du vendeur (M .ench-g) : surface claire dans le panneau.
const kpi = 'grid content-start gap-1 rounded-[14px] bg-[var(--color-surface-light)] px-4 py-3.5 outline-none max-lg:p-3'
const kpiSub = 'text-[13px] text-[var(--color-foreground)]/70 tabular-nums'
const box = 'grid content-start gap-2.5 rounded-[14px] bg-[var(--color-surface-light)] p-4 max-lg:p-3.5'
const boxTitle = 'flex items-center gap-2 text-[15px] leading-tight font-bold [&_svg]:size-[18px] [&_svg]:shrink-0 [&_svg]:text-[var(--color-accent-light)]'
const boxText = 'text-[13px] leading-snug text-[var(--color-foreground)]/70'
// Cellule de la grille du téléphone (M .ench, < 1 024 px) : toute la largeur, sous la carte et la ligne de rareté ; min-w-0 : sa largeur
// minimale (champ, chiffres clés) ne doit pas élargir la colonne flexible qu'elle traverse.
const wide = 'min-w-0 max-lg:col-span-2'

const mises = (n: number) => `${formatInt(n)} mise${n > 1 ? 's' : ''}`

// Le refus d'une action tombe quand une lecture change ces champs : il ne vaut plus pour l'enchère affichée.
const keyOf = (x?: Auction) => (x ? `${x.end_at}|${x.status}|${x.current_bid}` : '')

// Instant t passé sur l'horloge du serveur, relu par l'horloge partagée : rendu seulement quand la réponse change.
const usePassed = (t: number) => useSyncExternalStore(subscribeClock, () => serverNow() >= t, () => false)

// /marketplace/[auctionId] (M3-24 ; M enchere, M6c). Aucun id d'élément (M3-2) : aria-label et data-* seulement.
export function AuctionClient() {
  const { auctionId: id } = useParams<{ auctionId: string }>()
  const router = useRouter()
  // Pseudo de la session (lu par la boutique) : « toi » dans l'historique, et ma dernière mise quand on me surenchérit.
  const name = useShop().state?.nav.username ?? null
  const [detail, setDetail] = useState<Detail | null>(null)
  const [missing, setMissing] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  // Joueur de la session du navigateur (P18) : la réponse du détail est la même pour tous.
  const [uid, setUid] = useState<string | null>(null)
  const [wished, setWished] = useState<boolean | null>(null)
  const [wishing, setWishing] = useState(false)
  const [analysis, setAnalysis] = useState(false)
  // Carte en grand dans une feuille (téléphone, M enchere--carte).
  const [zoom, setZoom] = useState(false)
  // Formulaire « Baisser le prix » : null fermé, sinon la valeur du champ.
  const [newPrice, setNewPrice] = useState<string | null>(null)
  // « Retirer », « Valider » et « Finaliser la vente » : une requête à la fois, aria-disabled et garde, jamais disabled (D§7.0).
  const [busy, setBusy] = useState(false)
  // Refus d'une action, affiché tant que l'enchère reste dans l'état relu juste après (key).
  const [error, setError] = useState<{ text: string; key: string } | null>(null)
  // Relecture programmée après une écriture (STALE_MS) : un minuteur d'effet, coupé au démontage et au masquage par Activity.
  const [reread, setReread] = useState(0)
  const inflight = useRef(false)
  const onScreen = useOnScreen()
  const keys = useRef(new Map<string, string>())
  // Lectures parties avant cet instant (performance.now) jetées : elles déferaient la réponse d'une écriture.
  const hold = useRef(0)
  const cancelButton = useRef<HTMLButtonElement>(null)
  const outcome = useRef<HTMLDivElement>(null)
  const price = useRef<HTMLDivElement>(null)
  const a = detail?.auction
  // État affiché au dernier rendu : celui auquel un refus s'applique au moment où il arrive.
  const shown = useRef(a)
  useEffect(() => { shown.current = a })

  // Rend le détail appliqué, ou null (lecture jetée ou en échec).
  const read = () => {
    const started = performance.now()
    return api<Detail | null>(`/api/marketplace/${id}`).then(
      (d) => {
        if (started < hold.current) return null
        // Un 2xx illisible est une lecture en échec (règle 12) : l'enchère affichée, le montant tapé et le focus restent.
        if (!d?.auction) {
          setFailed(UNREAD)
          return null
        }
        setDetail(d)
        setFailed(null)
        return d
      },
      (e) => {
        // Inconnue ou retirée (404), adresse invalide (400) : « Auction not found ». Autre échec : l'enchère affichée reste.
        if (e instanceof ApiError && (e.status === 404 || e.status === 400)) setMissing(true)
        else setFailed(userMessage(e, UNREAD))
        return null
      },
    )
  }
  // Lue à chaque affichage (Activity compris), puis toutes les 2 s sous 2 min restantes, sinon 10 s (C15) ; plus rien une fois réglée.
  const onShow = useEffectEvent(read)
  useEffect(() => void onShow(), [])
  usePoll(read, () => (!a || Date.parse(a.end_at) - serverNow() < 120_000 ? 2_000 : 10_000), !missing && (!a || a.status === 'active'))
  const onReread = useEffectEvent(read)
  useEffect(() => {
    if (!reread) return
    const t = setTimeout(() => void onReread(), STALE_MS + 100)
    return () => clearTimeout(t)
  }, [reread])

  useEffect(() => {
    void ownId().then(setUid)
  }, [])
  const cardId = a?.card_id
  useEffect(() => {
    if (!cardId) return
    let live = true
    // Lecture en échec : dit, et l'état reste inconnu, affiché comme absent (un ajout en double revient en 23505, traité comme réussi).
    void readWished(cardId).then((w) => {
      if (!live) return
      if (w === null) toast('Ta liste de souhaits n\'a pas pu être lue.')
      else setWished(w)
    })
    return () => { live = false }
  }, [cardId])

  const ended = usePassed(a ? Date.parse(a.end_at) : NaN)
  // Baisse permise après la moitié de la durée (D§6.4), comptée sur end_at − created_at.
  const mid = a ? (Date.parse(a.created_at) + Date.parse(a.end_at)) / 2 : NaN
  const half = usePassed(mid)

  const me = (who: string | null | undefined) => !!uid && who === uid
  const active = a?.status === 'active'
  const seller = me(a?.seller_id)
  const leading = active && me(a?.current_bidder_id)
  const maxPrice = a ? Math.floor(a.listing_base_amount / 2) : 0
  const canCancel = seller && active && a?.current_bid === null
  // P25 : sans baisse possible (maxPrice < 1), pas de bouton.
  const canReprice = canCancel && a?.base_repriced_at === null && half && maxPrice >= 1
  const canSettle = active && ended

  // Un contrôle disparaît sous le focus (réglée sous les yeux du joueur ; refus relu, ou polling, qui montre une mise arrivée ou une fin
  // repoussée) : « Miser », « Retirer », « Baisser le prix », « Nouveau prix », « Valider » ou « Finaliser la vente ». Le focus va au
  // résultat s'il y en a un, sinon au prix, jamais sur body.
  const before = useRef([active, canCancel, canReprice, canSettle])
  useEffect(() => {
    const now = [active, canCancel, canReprice, canSettle]
    const lost = before.current.some((on, i) => on && !now[i])
    before.current = now
    if (lost && document.activeElement === document.body) (outcome.current?.textContent ? outcome : price).current?.focus()
  }, [active, canCancel, canReprice, canSettle])

  // Réponse d'une écriture (ou patch d'un refus) : affichée, lectures du cache d'avant jetées, relecture une fois ce cache périmé.
  const apply = (patch: Partial<Auction>) => {
    hold.current = performance.now() + STALE_MS
    setDetail((d) => d && { ...d, auction: { ...d.auction, ...patch } })
    setReread((n) => n + 1)
  }
  // Sans patch (issue inconnue) : relue tout de suite, peut-être du cache d'avant, puis une fois ce cache périmé ; hold ne bouge pas.
  const sync = (patch?: Partial<Auction>) => {
    if (patch) return apply(patch)
    void read()
    setReread((n) => n + 1)
  }

  async function act<T>(intent: string, path: string, init: RequestInit, done: (r: T) => void) {
    if (inflight.current) return
    inflight.current = true
    setBusy(true)
    setError(null)
    try {
      done(await apiOnce<T>(keys.current, intent, path, init))
    } catch (e) {
      // Affiché tout de suite sur l'état montré au refus, puis rattaché à l'état d'une vraie relecture.
      const err = { text: userMessage(e, unsure(e) ? UNSURE : 'L\'action n\'a pas abouti.'), key: keyOf(shown.current) }
      setError(err)
      // Un refus vient souvent d'un état changé (mise arrivée, réglée ailleurs) : relu tout de suite, hors du verrou (api() est sans délai).
      void read().then((d) => d && setError((x) => (x === err ? { ...err, key: keyOf(d.auction) } : x)))
      if (unsure(e)) setReread((n) => n + 1)
    } finally {
      inflight.current = false
      setBusy(false)
    }
  }

  const cancel = () => act('cancel', `/api/marketplace/${id}`, { method: 'DELETE' }, () => {
    toast('Enchère retirée\u00a0: la carte est revenue dans ta collection.')
    if (onScreen.current) router.push('/marketplace')
  })

  function reprice(e: FormEvent) {
    e.preventDefault()
    void act<{ base_amount: number; base_repriced_at: string }>('reprice', `/api/marketplace/${id}/reprice`, {
      method: 'POST',
      body: JSON.stringify({ new_base_amount: Number(newPrice) }),
    }, (r) => {
      toast(`Prix baissé à ${formatInt(r.base_amount)} ${wikibidous(r.base_amount)}`)
      setNewPrice(null)
      apply({ base_amount: r.base_amount, base_repriced_at: r.base_repriced_at })
      // « Baisser le prix » et « Valider » disparaissent : le focus passe à « Retirer », jamais sur body.
      requestAnimationFrame(() => cancelButton.current?.focus())
    })
  }

  const settle = () => act<{ auction: Auction }>('settle', `/api/marketplace/${id}/settle`, { method: 'POST' }, (r) => apply(r.auction))

  // Ma mise compte tout de suite dans « n mises » ; l'historique suit à la relecture.
  const onBid = (r: BidResult) => apply({
    current_bid: r.current_bid, end_at: r.end_at, min_next_bid: r.min_next_bid, current_bidder_id: uid, bids_count: (a?.bids_count ?? 0) + 1,
  })

  async function toggleWish() {
    if (!a || wishing) return
    setWishing(true)
    const next = !wished
    if (await saveWished(a.card_id, next)) setWished(next)
    else toast(WISH_FAILED)
    setWishing(false)
  }

  const back = (
    <Link href="/marketplace" className={line}>
      <ArrowLeft className="size-[18px]" />
      Retour au marché
    </Link>
  )
  // Panneau seul au centre (M .ench-perdu) : enchère introuvable, ou première lecture en échec.
  const alone = 'card-frame panel mx-auto mt-6 grid max-w-[520px] justify-items-center gap-3 text-center md:mt-10'
  // En anglais, comme l'original (parité D§8.2, J7) ; l'explication de M en dessous.
  if (missing) {
    return (
      <div className={alone}>
        <EmptyIcon icon={Gavel} />
        <h1 className="text-xl font-bold">Auction not found</h1>
        <p className="text-sm text-[var(--color-foreground)]/70">Elle a peut-être été retirée par son vendeur.</p>
        {back}
      </div>
    )
  }
  if (!a || !detail) {
    if (!failed) return <Loading label="Chargement de l'enchère" />
    // Le polling relance la lecture toutes les 2 s tant que rien n'est chargé.
    return (
      <div className={alone}>
        <p role="alert" className="text-sm">{failed}</p>
        {back}
      </div>
    )
  }

  const title = a.card.wikipedia_title
  const r = rarityOf(a.snapshot_rarity)
  const amount = a.current_bid ?? a.base_amount
  // Surenchéri (M enchere--surencheri) : une de mes mises est dans l'historique, et la tête est à un autre. Mise la plus récente en premier.
  const myLast = name ? detail.bids.find((b) => b.bidder.username === name) : undefined
  const head = detail.bids[0]
  const outbid = active && !leading && myLast && head.bidder.username !== name ? { head, mine: myLast.amount } : null
  // Pourquoi pas de baisse (M enchere--v1, --creee) ; sans raison ici, le bouton est là.
  const repriceWhy = a.current_bid !== null ? 'Impossible\u00a0: il y a déjà des mises.'
    : a.base_repriced_at !== null ? 'Prix déjà baissé\u00a0: une seule baisse par vente.'
      : maxPrice < 1 ? 'Impossible\u00a0: la mise de départ est déjà au plus bas.'
        : `Possible à partir de ${formatTime(new Date(mid).toISOString())}, à la moitié de la durée.`
  return (
    <>
      <BackLink href="/marketplace">Retour au marché</BackLink>
      <PageHeader title={title} icon={entry.icon}>
        <div className="flex shrink-0 gap-2.5">
          {/* Bouton bascule (APG) : libellé fixe, l'état est dans aria-pressed (icône remplie). */}
          <button
            type="button"
            aria-label="Liste de souhaits"
            aria-pressed={!!wished}
            aria-disabled={wishing || undefined}
            onClick={() => void toggleWish()}
            className={`${iconLine} ${pressed}`}
          >
            <Bookmark className="size-5" />
          </button>
          <button type="button" aria-label="Analyse du marché" aria-haspopup="dialog" onClick={() => setAnalysis(true)} className={iconLine}>
            <TrendingUp className="size-5" />
          </button>
        </div>
      </PageHeader>
      {/* M .ench : la carte à gauche, le reste à droite dès 1 024 px ; dessous, la carte réduite et la ligne de rareté côte à côte, le reste
          sur toute la largeur (colonne de droite en display: contents, une simple div). */}
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3.5 gap-y-4 lg:grid-cols-[18rem_minmax(0,1fr)] lg:items-start lg:gap-x-8 lg:gap-y-5">
        <div className="max-lg:hidden">
          <Card card={auctionFace(a)} isShiny={a.is_shiny} />
        </div>
        <div className="relative self-start lg:hidden">
          <Card card={auctionFace(a)} size="grid" isShiny={a.is_shiny} />
          {/* Toute la carte réduite ouvre la feuille ; la pastille à côté de celle de « Brillante ». */}
          <button type="button" aria-label={`Voir ${title} en grand`} onClick={() => setZoom(true)} className="absolute inset-0 z-40 rounded-2xl">
            <span aria-hidden="true" className={`absolute top-2 ${a.is_shiny ? 'right-10' : 'right-2'} ${PASTILLE} text-white`}>
              <Maximize2 className="size-[15px]" />
            </span>
          </button>
        </div>
        <div className="flex min-w-0 flex-col gap-5 max-lg:contents">
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-sm text-[var(--color-foreground)]/80 max-lg:min-w-0 max-lg:flex-col max-lg:items-start max-lg:gap-2 max-lg:self-center max-lg:text-[13px]">
            <span className="inline-flex items-center gap-2">
              <RarityTag code={r.code} />
              <span className="font-semibold" style={{ color: `var(--color-rarity-${r.css})` }}>{r.label}</span>
            </span>
            {a.is_shiny && (
              <span className="inline-flex items-center gap-1.5 font-semibold text-amber-200">
                <Sparkles aria-hidden="true" className="size-4" />
                Brillante
              </span>
            )}
            <span className="inline-flex max-w-full min-w-0 items-center gap-2">
              <Avatar url={a.seller.avatar_url} name={a.seller.username} size="xs" />
              {seller ? <span>Mise en vente par toi</span> : (
                <span className="min-w-0 wrap-anywhere">
                  {'Vendu par '}
                  <Link href={profileHref(a.seller.username)} className={linkAccent}>{a.seller.username}</Link>
                </span>
              )}
            </span>
          </div>
          {active && seller && (
            <div className={wide}>
              <Notice kind="info" icon={Gavel}><b>C&apos;est ta vente.</b> Tu ne peux pas miser dessus.</Notice>
            </div>
          )}
          <div ref={outcome} tabIndex={-1} className={`grid gap-2 outline-none empty:hidden ${wide}`}>
            {leading && (
              <Notice kind="lead">
                <b>Tu es en tête</b>
                {` avec ${formatW(a.current_bid ?? 0)}, réservés sur ton solde. Ils te reviennent si quelqu'un te surenchérit.`}
              </Notice>
            )}
            {outbid && (
              <Notice kind="outbid">
                <b>Tu as été surenchéri.</b>
                {` ${outbid.head.bidder.username} a misé ${formatW(outbid.head.amount)} `}
                <time dateTime={outbid.head.placed_at}>{formatAgo(outbid.head.placed_at)}</time>
                {`. Tes ${formatW(outbid.mine)} te sont rendus.`}
              </Notice>
            )}
            {a.status === 'settled_sold' && (
              <Notice kind={me(a.winner_id) ? 'lead' : 'info'} icon={Trophy}>
                {me(a.winner_id) && <><b>Remportée</b>{' · '}</>}
                <span>{`Vendue pour ${formatInt(a.final_price ?? 0)} ${wikibidous(a.final_price ?? 0)}`}</span>
              </Notice>
            )}
            {a.status === 'settled_unsold' && <Notice kind="info" icon={Gavel}>Invendue</Notice>}
          </div>
          <section className={`card-frame panel grid gap-[18px] max-lg:gap-3.5 max-lg:p-3.5 ${wide}`}>
            <div className="grid grid-cols-2 gap-2.5">
              <div ref={price} tabIndex={-1} className={kpi}>
                <p className="grid gap-1">
                  <span className={fieldHint}>{a.current_bid === null ? 'Mise de départ' : 'Mise actuelle'}</span>
                  {' '}
                  <Amount n={amount} size="lg" />
                </p>
                <p className={kpiSub}>
                  {a.bids_count ? (
                    <>
                      {mises(a.bids_count)}
                      <span className="whitespace-nowrap max-lg:block"><span className="max-lg:hidden">{' · '}</span>{`départ ${formatW(a.base_amount)}`}</span>
                    </>
                  ) : 'Aucune mise'}
                </p>
              </div>
              <div className={kpi}>
                <p className="grid gap-1">
                  <span className={fieldHint}>Durée</span>
                  {' '}
                  <span className="inline-flex items-center gap-2 font-[family-name:var(--font-heading)] text-xl font-extrabold text-amber-600 lg:text-2xl">
                    <Timer aria-hidden="true" className="size-5 shrink-0 lg:size-6" />
                    <Countdown endAt={a.end_at} over={!active} />
                  </span>
                </p>
                {active && <p className={kpiSub}>{`fin à ${formatTime(a.end_at)}`}</p>}
              </div>
            </div>
            {active && uid && !seller && <BidBox auction={a} leading={leading} onBid={onBid} onSync={sync} />}
            {active && seller && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className={box}>
                  <h2 className={boxTitle}><TrendingDown />Baisser le prix</h2>
                  {canReprice ? (
                    <>
                      <p className={boxText}>{`Une seule fois, tant que personne n'a misé\u00a0: ${formatW(maxPrice)} au plus, la moitié de ta mise de départ.`}</p>
                      <button
                        type="button"
                        aria-expanded={newPrice !== null}
                        onClick={() => setNewPrice(newPrice === null ? String(maxPrice) : null)}
                        className={`${line} justify-self-start`}
                      >
                        Baisser le prix
                      </button>
                      {newPrice !== null && (
                        <form onSubmit={reprice} className="flex gap-2">
                          <AmountField label="Nouveau prix" max={maxPrice} autoFocus value={newPrice} onChange={(e) => setNewPrice(e.target.value)} />
                          <button type="submit" aria-disabled={busy || undefined} className={`${line} shrink-0`}>Valider</button>
                        </form>
                      )}
                    </>
                  ) : <p className={boxText}>{repriceWhy}</p>}
                </div>
                <div className={box}>
                  <h2 className={boxTitle}><Undo2 />Retirer la vente</h2>
                  <p className={`${boxText} wrap-anywhere`}>
                    {canCancel
                      ? `Possible tant que personne n'a misé\u00a0: ${title} revient dans ta collection.`
                      : 'Une enchère en cours ne peut pas être retirée\u00a0: quelqu\'un a déjà misé.'}
                  </p>
                  {canCancel && (
                    <button
                      ref={cancelButton}
                      type="button"
                      aria-disabled={busy || undefined}
                      onClick={() => void cancel()}
                      className={`${dangerLine} justify-self-start`}
                    >
                      Retirer
                    </button>
                  )}
                </div>
              </div>
            )}
            {canSettle && (
              <button type="button" aria-disabled={busy || undefined} onClick={() => void settle()} className={`${playSm} justify-self-start`}>
                <Gavel aria-hidden="true" className="size-5" />
                Finaliser la vente
              </button>
            )}
            {error?.key === keyOf(a) && <p role="alert" className="text-sm font-medium text-red-400">{error.text}</p>}
          </section>
          <section aria-label="Historique des mises" className={`card-frame panel ${wide}`}>
            <div className="panel-h">
              <h2><Clock />Historique des mises</h2>
              {a.bids_count > 0 && <small>{mises(a.bids_count)}</small>}
            </div>
            {/* Ma mise compte tout de suite (bids_count) : jusqu'à la relecture de l'historique (2 s plus tard), ni « Aucune mise » ni liste vide. */}
            {detail.bids.length > 0 ? (
              <ol aria-label="Historique des mises" className="divide-y divide-[var(--color-border)]">
                {detail.bids.map((b) => {
                  const toi = b.bidder.username === name
                  // La mise qui vaut la mise actuelle (les mises montent strictement) : aucune ligne juste après la mienne, pas encore relue.
                  const top = b.amount === a.current_bid
                  return (
                    <li key={`${b.placed_at}-${b.amount}`}>
                      {/* Pseudo dans l'adresse par encodeURIComponent (règle 6) ; le mien mène à mon profil. */}
                      <Link
                        href={toi ? '/profile' : profileHref(b.bidder.username)}
                        className="flex min-h-14 items-center gap-3 rounded-xl p-2 transition-colors hover:bg-[var(--color-surface-light)]"
                      >
                        <Avatar url={b.bidder.avatar_url} name={b.bidder.username} size="md" />
                        <span className="grid min-w-0 flex-1">
                          <b className="flex min-w-0 items-baseline gap-1.5 font-semibold">
                            <span className="min-w-0 wrap-anywhere">{b.bidder.username}</span>
                            {toi && <span className="text-[11px] font-bold text-[var(--color-accent-light)]">toi</span>}
                          </b>
                          <time dateTime={b.placed_at} className="text-xs text-[var(--color-foreground)]/70">{formatAgo(b.placed_at)}</time>
                        </span>
                        {/* Au téléphone, la couronne seule : la place va au pseudo. */}
                        {top && active && <Badge tone="accent"><Crown aria-hidden="true" /><span className="max-md:sr-only">En tête</span></Badge>}
                        <span className={top ? undefined : 'text-[var(--color-foreground)]/70'}><Amount n={b.amount} /></span>
                      </Link>
                    </li>
                  )
                })}
              </ol>
            ) : a.bids_count === 0 && (
              <Empty title="Aucune mise pour l'instant" art={<EmptyIcon icon={Gavel} />}>
                {`La première mise doit atteindre ${formatW(a.base_amount)}.`}
              </Empty>
            )}
          </section>
        </div>
      </div>
      {analysis && (
        <SheetDialog onClose={() => setAnalysis(false)} icon={TrendingUp} title="Analyse du marché" closeLabel="Fermer l'analyse du marché" body="">
          <MarketPanel cardId={a.card_id} />
        </SheetDialog>
      )}
      {zoom && (
        <SheetDialog onClose={() => setZoom(false)} title={title} closeLabel="Fermer la carte" body="grid justify-items-center">
          <Card card={auctionFace(a)} isShiny={a.is_shiny} />
        </SheetDialog>
      )}
    </>
  )
}
