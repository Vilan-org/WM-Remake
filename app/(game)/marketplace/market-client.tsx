'use client'

import { ArrowDownWideNarrow, BookOpen, ChevronDown, Clock, Gavel, Plus, Search, Sparkles, Timer, TriangleAlert, Trophy, X, type LucideIcon } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useEffectEvent, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { SIZES } from '@/components/card/sizes'
import { AuctionRow, AuctionTile } from '@/components/market/AuctionTile'
import { appendPage, mergeReread, type List, type Page } from '@/components/market/pages'
import type { Auction, MineLists } from '@/components/market/types'
import { PageHeader } from '@/components/shell/PageHeader'
import { navEntry } from '@/components/shell/nav'
import { useShop } from '@/components/shop/ShopProvider'
import { line, lineIcon, play, proLine } from '@/components/ui/button'
import { Empty, EmptyIcon } from '@/components/ui/Empty'
import { fieldBox, fieldInput } from '@/components/ui/field'
import { LoadError } from '@/components/ui/LoadError'
import { Loading } from '@/components/ui/Loading'
import { ProBadge } from '@/components/ui/ProBadge'
import { RarityChips } from '@/components/ui/RarityChips'
import { Tabs } from '@/components/ui/Tabs'
import { toast } from '@/components/ui/toast'
import { WCoin } from '@/components/ui/WCoin'
import { api, userMessage } from '@/lib/api'
import { formatInt, formatW } from '@/lib/format'
import { usePoll } from '@/lib/poll'
import type { RarityCode } from '@/lib/rarity'

const entry = navEntry('/marketplace')
// Pages de 50 (P17) ; la liste de l'onglet visible est relue toutes les 15 s (C15, D§9.5).
const PAGE = 50
const POLL_MS = 15_000
const TABS = [
  { id: 'browse', label: 'Parcourir' }, { id: 'selling', label: 'Mes ventes' }, { id: 'bidding', label: 'Mes enchères' },
  { id: 'won', label: 'Gagnées' }, { id: 'history', label: 'Historique' },
] as const
type Tab = (typeof TABS)[number]['id']
type MineTab = Exclude<Tab, 'browse'>
// Onglet choisi : les classes du contrat (R§6.8, e2e/marketplace.spec.ts:11), ajoutées au dessin commun de Tabs.
const ACTIVE = 'border-b-2 border-amber-500 text-amber-600'
const SORTS = [['recent', 'Récentes'], ['price_asc', 'Prix croissant'], ['price_desc', 'Prix décroissant'], ['ending_soon', 'Fin proche']] as const
// Lien de chaque enchère, tuile ou ligne (focus rendu par rang).
const LINKS = '[id^="marketplace-auction-"] > a'
// Refus du serveur à la mise en vente (wm.create_auction, 409), dit à l'avance (M marche--quota).
const limit = (max: number) => `Limite de ${formatInt(max)} enchères actives atteinte.`

// Un 200 illisible (corps null) est un échec (règle 12) : jamais posé dans mine, dont les compteurs d'avant restent.
const readMine = async (page: number) => {
  const r = await api<MineLists | null>(`/api/marketplace?mine=1&page=${page}`)
  if (!r?.counts) throw new Error('Réponse illisible')
  return r
}

// /marketplace (M3-24, M6c : M marche) : en-tête avec solde et « Vendre une carte », onglets comptés, et la liste de l'onglet visible,
// seule montée (M3-2).
// shortcut: onglet et filtres en mémoire et non dans l'adresse (comme /global-collection) ; les passer en ?tab/q/sort/rarity si on le demande.
export function MarketClient() {
  const id = useId()
  const { state: shop, failed: shopFailed, reload } = useShop()
  const [tab, setTab] = useState<Tab>('browse')
  // Compteurs des onglets, quota, mes mises : page 1 de ?mine=1, lecture par joueur non cachée, sans polling sur Parcourir (M3-R14).
  const [mine, setMine] = useState<MineLists | null>(null)
  const [q, setQ] = useState('')
  const [text, setText] = useState('')
  const [tooShort, setTooShort] = useState(false)
  const [sort, setSort] = useState('recent')
  const [rarity, setRarity] = useState<RarityCode[]>([])
  const field = useRef<HTMLInputElement>(null)
  const top = useRef<HTMLDivElement>(null)
  // « Parcourir le marché » d'un état vide disparaît avec son panneau : l'onglet choisi prend le focus une fois rendu (règle 11).
  const toTab = useRef(false)

  // Page 1 de mes mises pour Parcourir : une seule lecture en vol (pages d'une relecture, retour d'Activity). Échec : celle d'avant reste.
  const reading = useRef<Promise<void> | null>(null)
  const rereadMine = () => (reading.current ??= readMine(1).then(setMine, () => {}).finally(() => { reading.current = null }))
  // Relue à chaque affichage (Activity comprise) ; un onglet du joueur la relit déjà avec sa liste.
  const onShow = useEffectEvent(() => { if (tab === 'browse') void rereadMine() })
  useEffect(() => void onShow(), [])

  useEffect(() => {
    if (!toTab.current) return
    toTab.current = false
    top.current?.querySelector<HTMLElement>('[role=tab][aria-selected="true"]')?.focus()
  }, [tab])

  const sp = new URLSearchParams({ sort })
  if (q) sp.set('q', q)
  for (const r of rarity) sp.append('rarity', r)
  const query = sp.toString()
  // Une de mes mises dont le prix relu est monté (surenchère, ou ma mise d'ailleurs) : mes mises relues avant d'afficher la page, réservés et
  // alerte suivent ; sinon aucune lecture par joueur (M3-R14). Leur échec ne fait pas échouer la liste : celles d'avant restent.
  const loadBrowse = async (page: number): Promise<Page> => {
    const r = await api<{ auctions: Auction[]; hasMore: boolean }>(`/api/marketplace?${query}&page=${page}`)
    if (r.auctions.some((a) => (a.current_bid ?? 0) > (myBids.get(a.id)?.current_bid ?? Infinity))) await rereadMine()
    return { items: r.auctions, more: r.hasMore }
  }
  // Une page de ?mine=1 porte toutes les listes : celle de l'onglet, et les compteurs à la page 1 (« page × 50 < count », P17 ; « Mes
  // enchères » garde les terminées, que son compteur ignore : une page pleine). Gagnées : l'état « Gagnée » de « Mes enchères », que la
  // liste ne porte pas.
  // shortcut: à 50, 100… enchères misées tout juste, la suite est une page vide ; un « biddingHasMore » du serveur si cela gêne.
  const loadMine = (t: MineTab) => async (page: number): Promise<Page> => {
    const r = await readMine(page)
    if (page === 1) setMine(r)
    return { items: t === 'won' ? r.won.map((a) => ({ ...a, my_state: 'won' as const })) : r[t], more: t === 'bidding' ? r.bidding.length === PAGE : page * PAGE < r.counts[t] }
  }

  // Mes mises (page 1 : les 50 dernières) : surenchéri, en alerte. Réservé : mes mises en tête, débitées à la mise (wm.place_bid), toutes
  // pages, sommées par le serveur (2460).
  const bids = mine?.bidding ?? []
  const reserved = mine?.reserved ?? 0
  const outbid = bids.filter((a) => a.my_state === 'outbid').length
  const myBids = new Map(bids.map((a) => [a.id, a]))
  // Réservés ou surenchéris changés depuis la lecture d'avant : une mise a été placée ou rendue, le solde affiché à côté se relit.
  const held = mine && `${reserved}|${outbid}`
  const wasHeld = useRef(held)
  useEffect(() => {
    if (wasHeld.current && held !== wasHeld.current) void reload()
    wasHeld.current = held
  }, [held, reload])
  // Tuile de Parcourir : la plus fraîche des deux lectures (liste en cache jusqu'à 3 s, mes mises non ; le prix d'une enchère misée ne fait
  // que monter), sans « Ta mise » ; je mène si et seulement si son prix est ma dernière mise (une mise dépasse le prix, wm.min_next_bid).
  const mark = (a: Auction): Auction => {
    const m = myBids.get(a.id)
    if (!m) return a
    const b = (m.current_bid ?? 0) > (a.current_bid ?? 0) ? { ...m, my_last_bid: undefined } : a
    return { ...b, my_state: b.current_bid === m.my_last_bid ? 'leading' : 'outbid' }
  }
  const full = !!mine && mine.sellingCount >= mine.maxConcurrentAuctions
  const free = mine ? Math.max(0, mine.maxConcurrentAuctions - mine.sellingCount) : 0

  function submit(e: FormEvent) {
    e.preventDefault()
    const v = text.trim()
    if (!v) return
    // Seuil du serveur (wm.market_list) en caractères : refusé sur place, sans requête (global-client.tsx).
    if ([...v].length < 2) return setTooShort(true)
    setQ(v)
  }

  function onText(v: string) {
    setText(v)
    setTooShort(false)
    // Champ vidé (croix du champ de recherche comprise) : retour à toutes les enchères.
    if (!v.trim() && q) setQ('')
  }

  // « Effacer la recherche » (M marche--vide) : champ, recherche et raretés ; le focus au champ, le bouton disparaissant avec la liste.
  function clear() {
    setText('')
    setQ('')
    setRarity([])
    setTooShort(false)
    field.current?.focus()
  }
  function browse() {
    toTab.current = true
    setTab('browse')
  }
  const toMarket = (
    <button type="button" onClick={browse} className={play}>
      <Gavel aria-hidden="true" className="size-6 shrink-0" />
      Parcourir le marché
    </button>
  )
  const toCollection = (label: string) => (
    <Link href="/collection" className={play}>
      <BookOpen aria-hidden="true" className="size-6 shrink-0" />
      {label}
    </Link>
  )
  // États vides (P21) : la phrase de l'app en titre (J4), le texte et l'action de la maquette (M marche--<onglet>-vide).
  const EMPTY: Record<MineTab, Empties> = {
    selling: {
      title: 'Tu n\'as aucune vente en cours.', icon: Gavel, action: toCollection('Choisir une carte'),
      text: `Ouvre une carte de ta collection, puis «\u00a0Mettre aux enchères\u00a0».${mine ? ` Tu peux en vendre ${formatInt(mine.maxConcurrentAuctions)} à la fois.` : ''}`,
    },
    bidding: { title: 'Tu n\'as encore misé sur aucune enchère.', icon: Gavel, action: toMarket, text: 'Ta mise est réservée sur ton solde, puis rendue si on te surenchérit.' },
    won: { title: 'Tu n\'as encore remporté aucune enchère.', icon: Trophy, action: toMarket },
    history: { title: 'Aucune vente terminée.', icon: Clock, action: toCollection('Choisir une carte à vendre'), text: 'Tes ventes conclues et tes cartes invendues s\'afficheront ici.' },
  }

  return (
    <>
      <div className="space-y-1">
        <PageHeader title={entry.title} icon={entry.icon}>
          <div className="flex items-center gap-3">
            {/* Solde là où l'on mise (M .mk-solde), au bureau ; au téléphone, l'en-tête de la coquille le montre déjà : les réservés seuls. */}
            {shop && !shopFailed && (
              <p className="flex h-[52px] items-center gap-2.5 rounded-[14px] border border-[var(--color-border)] bg-[var(--color-surface)] pr-4 pl-3 leading-tight max-md:hidden">
                <WCoin className="size-[26px] shrink-0 text-[var(--color-coin)]" />
                <span>
                  <b className="block font-[family-name:var(--font-heading)] text-[17px] font-extrabold tabular-nums">{formatW(shop.me.balance)}</b>
                  <small className="block text-xs whitespace-nowrap text-[var(--color-foreground)]/70">
                    {`disponibles${reserved ? ` · ${formatW(reserved)} réservés` : ''}`}
                  </small>
                </span>
              </p>
            )}
            {reserved > 0 && (
              <p className="grid justify-items-end leading-tight md:hidden">
                <b className="font-[family-name:var(--font-heading)] text-sm font-extrabold tabular-nums">{formatW(reserved)}</b>
                <small className="text-[11.5px] text-[var(--color-foreground)]/70">réservés</small>
              </p>
            )}
            {/* La mise en vente part d'une carte de la collection (SellBox) ; quota atteint : inactif (aria-disabled et garde, règle 10). */}
            <Link
              href="/collection"
              aria-disabled={full || undefined}
              aria-describedby={full ? `${id}-limit` : undefined}
              onClick={(e) => { if (full) e.preventDefault() }}
              className={`${line} shrink-0`}
            >
              <Plus aria-hidden="true" className={lineIcon} />
              <span>Vendre<span className="max-md:sr-only"> une carte</span></span>
            </Link>
            {full && mine && <span id={`${id}-limit`} className="sr-only">{limit(mine.maxConcurrentAuctions)}</span>}
          </div>
        </PageHeader>
        <p className="text-sm text-[var(--color-foreground)]/70">Enchérissez sur des cartes ou vendez les vôtres contre des wikis.</p>
      </div>

      <div ref={top} className="space-y-6">
        <Tabs<Tab>
          label="Vues du marché"
          tabs={TABS}
          value={tab}
          onChange={setTab}
          classNameActive={ACTIVE}
          counts={mine ? {
            selling: `${formatInt(mine.sellingCount)}\u202f/\u202f${formatInt(mine.maxConcurrentAuctions)}`,
            bidding: mine.counts.bidding,
            history: mine.counts.history,
          } : undefined}
          alert={outbid ? { bidding: `dont ${formatInt(outbid)} où tu es surenchéri` } : undefined}
        >
          {tab === 'browse' ? (
            <div className="space-y-6">
              <div className="grid gap-x-3 gap-y-4 sm:grid-cols-[minmax(0,1fr)_220px]">
                <form role="search" onSubmit={submit} className={fieldBox}>
                  <Search aria-hidden="true" className="size-5 shrink-0 text-[var(--color-foreground)]/60" />
                  {/* Envoi sur Entrée (un seul champ : soumission implicite). */}
                  <input
                    ref={field}
                    type="search"
                    aria-label="Rechercher une enchère"
                    placeholder="Rechercher une enchère…"
                    value={text}
                    onChange={(e) => onText(e.target.value)}
                    aria-invalid={tooShort || undefined}
                    aria-describedby={tooShort ? `${id}-search-error` : undefined}
                    className={`${fieldInput} text-sm`}
                  />
                </form>
                <label className={fieldBox}>
                  <ArrowDownWideNarrow aria-hidden="true" className="size-[18px] shrink-0 text-[var(--color-foreground)]/70" />
                  <select aria-label="Trier les enchères" value={sort} onChange={(e) => setSort(e.target.value)} className={`${fieldInput} text-sm`}>
                    {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </label>
                {tooShort && <p id={`${id}-search-error`} role="alert" className="text-sm font-medium text-red-400 sm:col-span-2">La recherche demande au moins 2 caractères</p>}
                <div className="sm:col-span-2">
                  <RarityChips value={rarity} onChange={setRarity} />
                </div>
              </div>
              <AuctionList
                key={query}
                load={loadBrowse}
                mark={mark}
                empty={q || rarity.length
                  ? {
                      title: 'Aucune enchère ne correspond à ta recherche.', icon: Search,
                      action: (
                        <button type="button" onClick={clear} className={line}>
                          <X aria-hidden="true" className={lineIcon} />
                          Effacer la recherche
                        </button>
                      ),
                    }
                  : { title: 'Aucune enchère en cours.', icon: Gavel }}
              />
            </div>
          ) : (
            <div className="space-y-6">
              {tab === 'selling' && mine && <Quota mine={mine} />}
              <AuctionList
                key={tab}
                load={loadMine(tab)}
                empty={EMPTY[tab]}
                rows={tab === 'bidding'
                  ? { title: 'Terminées', icon: Clock, sub: 'Ta mise est rendue dès qu\'on te surenchérit.' }
                  : tab === 'history' ? { title: 'Tes ventes terminées', icon: Gavel, all: true } : undefined}
                extra={tab === 'selling' && free > 0 && <Slots n={free} />}
              />
            </div>
          )}
        </Tabs>
      </div>
    </>
  )
}

type Empties = { title: string; icon: LucideIcon; text?: string; action?: ReactNode }

// Ventes simultanées (M .mk-quota) : « n / max », un segment par vente possible, rouges au quota atteint, avec le refus du serveur dit à
// l'avance ; le plafond Pro (règles de la boutique) et « Voir l'abonnement » (J4, le « Passer Pro » de la maquette) à qui ne l'a pas.
function Quota({ mine: { sellingCount: n, maxConcurrentAuctions: max } }: { mine: MineLists }) {
  const { state, openShop } = useShop()
  const pro = state?.rules.max_concurrent_auctions.pro
  const upsell = pro !== undefined && max < pro
  const full = n >= max
  return (
    <section
      aria-label="Ventes simultanées"
      className={`card-frame flex flex-wrap items-center gap-x-5 gap-y-3 px-[18px] py-3.5 max-md:gap-x-3.5 max-md:px-3.5 max-md:py-3 ${full ? 'inset-ring inset-ring-red-400/40' : ''}`}
    >
      <p className="flex items-baseline gap-2">
        <b className="font-[family-name:var(--font-heading)] text-[26px] leading-none font-extrabold tabular-nums">{`${formatInt(n)}\u202f/\u202f${formatInt(max)}`}</b>
        {' '}
        <span className="text-[var(--color-foreground)]/70">ventes en cours</span>
      </p>
      {/* Jauge à segments du stock de paquets (.stock-segs, .on) ; au quota, rouges (utilitaire, sur la classe de composant), libres cerclés. */}
      <div data-quota-bar aria-hidden="true" className="stock-segs min-w-40 flex-1 md:max-w-80">
        {Array.from({ length: max }, (_, i) => (
          <span key={i} className={i >= n ? 'inset-ring inset-ring-[var(--color-border)]' : full ? 'on bg-red-400' : 'on'} />
        ))}
      </div>
      {upsell && (
        <p className="inline-flex items-center gap-2 text-[13px] text-[var(--color-foreground)]/70 md:ml-auto">
          <ProBadge />
          {` ${formatInt(pro)} ventes à la fois`}
        </p>
      )}
      {full && (
        <div className="flex basis-full flex-wrap items-center gap-3 border-t border-[var(--color-border)] pt-3 text-[13.5px] leading-snug">
          <TriangleAlert aria-hidden="true" className="size-5 shrink-0 text-red-400" />
          <p className="min-w-0 flex-1 text-[var(--color-foreground)]/80">
            <b className="text-red-300">{limit(max)}</b>
            {' Pour en lancer une autre, attends qu\'une vente se termine ou annule une vente sans mise.'}
          </p>
          {upsell && (
            <button type="button" onClick={openShop} className={`${proLine} max-md:w-full`}>
              <Sparkles aria-hidden="true" className={lineIcon} />
              Voir l&apos;abonnement
            </button>
          )}
        </div>
      )}
    </section>
  )
}

// Emplacements libres (M .mk-slot), vers la collection d'où part la mise en vente : une tuile chacun, au cadre d'une tuile d'enchère
// (bordure, p-3, contenu à la taille de la carte de grille : SIZES) ; au téléphone, une seule ligne qui les compte. Des liens, enfants de la
// grille après les tuiles : hors de div[id^="marketplace-auction-"] (R§6.8).
function Slots({ n }: { n: number }) {
  const slot = 'grid items-center rounded-2xl border border-dashed border-[var(--color-foreground)]/30 text-[var(--color-foreground)]/70 transition-colors hover:border-[var(--color-accent)] hover:bg-[var(--color-accent)]/5 hover:text-[var(--color-foreground)]'
  const icon = (
    <span aria-hidden="true" className="grid size-12 shrink-0 place-items-center rounded-2xl bg-[var(--color-accent)]/10 text-[var(--color-accent-light)] max-sm:row-span-2">
      <Plus className="size-6" />
    </span>
  )
  const body = (title: string) => (
    <>
      {icon}
      <b className="font-[family-name:var(--font-heading)] text-[15px] leading-tight font-bold text-[var(--color-foreground)]">{title}</b>
      <small className="text-[12.5px] leading-snug">Choisis une carte dans ta collection</small>
    </>
  )
  const s = n > 1 ? 's' : ''
  return (
    <>
      {Array.from({ length: n }, (_, i) => (
        <Link key={i} href="/collection" className={`${slot} place-content-center p-3 max-sm:hidden`}>
          <span className={`${SIZES.grid.root} grid content-center justify-items-center gap-2 text-center`}>{body('Emplacement libre')}</span>
        </Link>
      ))}
      <Link href="/collection" className={`${slot} w-full grid-cols-[auto_minmax(0,1fr)] gap-x-3.5 gap-y-0.5 p-4 text-left sm:hidden`}>
        {body(`${formatInt(n)} emplacement${s} libre${s}`)}
      </Link>
    </>
  )
}

// Liste paginée d'un onglet : lue à chaque affichage, relue toutes les 15 s (pages déjà chargées, de la première à la dernière),
// « Charger la suite » ajoute la page suivante au DOM (P17). Remontée par sa clé à chaque changement d'onglet ou de requête.
// Tuiles du contrat dans la grille (mark : mes mises marquées sur Parcourir ; extra : enfants ajoutés après elles) ; rows : les enchères
// en lignes, toutes (« Historique ») ou les terminées sous les tuiles (« Mes enchères »).
function AuctionList({ load, empty, mark, rows, extra }: {
  load: (page: number) => Promise<Page>
  empty: Empties
  mark?: (a: Auction) => Auction
  rows?: { title: string; icon: LucideIcon; sub?: string; all?: boolean }
  extra?: ReactNode
}) {
  const titleId = useId()
  const [data, setData] = useState<List | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const retryButton = useRef<HTMLButtonElement>(null)
  const moreButton = useRef<HTMLButtonElement>(null)
  const emptyState = useRef<HTMLParagraphElement>(null)
  // « Réessayer » en cours : un second clic ne relance rien.
  const retrying = useRef(false)
  // Enchère à focaliser si l'élément focalisé disparaît (« Charger la suite » à la dernière page, « Réessayer », ou une enchère et « Charger
  // la suite » retirés par une relecture) : son rang dans le DOM, ou son id (première de la page ajoutée) ; jamais le focus sur body.
  const refocus = useRef<number | string | null>(null)

  // Relecture automatique (affichage, retour sur l'onglet, polling) : après n pages relues ensemble, plus rien pendant n − 1 s. Une page par
  // seconde en moyenne, la moitié de la limite du marché (lib/read-limit.ts) : ouvrir des enchères une à une d'une longue liste ne l'épuise pas.
  // shortcut: au-delà de 60 pages (3 000 enchères chargées), la relecture dépasse la réserve et la liste ne bouge plus ; relire alors par lots.
  const quietUntil = useRef(0)
  const reread = () => {
    const n = data?.pages ?? 1
    quietUntil.current = performance.now() + (n - 1) * 1_000
    return Promise.all(Array.from({ length: n }, (_, i) => load(i + 1))).then(
      (all) => {
        // Une enchère réglée ou retirée sort de la liste, « Charger la suite » aussi s'il n'y a plus de page : leur rang (celui du bouton
        // suit la dernière enchère) va à l'effet ci-dessous, qui ne bouge le focus que s'il est tombé sur body.
        const links = [...(list.current?.querySelectorAll(LINKS) ?? [])]
        const i = links.findIndex((l) => l === document.activeElement)
        if (i >= 0) refocus.current = i
        else if (moreButton.current && moreButton.current === document.activeElement) refocus.current = links.length
        setData((d) => mergeReread(d, n, all))
        setFailed(null)
      },
      // Affiché seulement sans liste ; une relecture en échec garde la liste d'avant.
      (e) => setFailed(userMessage(e, 'Les enchères n\'ont pas pu être chargées.')),
    )
  }
  const rereadDue = () => (performance.now() < quietUntil.current ? undefined : reread())
  const onShow = useEffectEvent(rereadDue)
  useEffect(() => void onShow(), [])
  usePoll(rereadDue, POLL_MS)

  async function more() {
    if (!data || busy) return
    const n = data.pages
    const first = data.items.length
    setBusy(true)
    try {
      const p = await load(n + 1)
      // Posé seulement maintenant : une relecture rendue entre-temps l'aurait consommé, bouton encore là. Par id : dans « Mes enchères »,
      // tuiles en cours puis lignes terminées, le rang du DOM ne suit pas l'ordre des données.
      const known = new Set(data.items.map((a) => a.id))
      refocus.current = p.items.find((a) => !known.has(a.id))?.id ?? first
      setData((d) => appendPage(d, n, p))
    } catch (e) {
      toast(userMessage(e, 'La suite n\'a pas pu être chargée.'))
    }
    setBusy(false)
  }

  // Liste arrivée : l'enchère de rang i (la dernière au-delà) ou d'id i (sortie entre-temps : la première), ou l'état vide ; « Réessayer » de
  // nouveau en échec : le bouton revenu.
  useEffect(() => {
    const i = refocus.current
    if (i === null || (!data && !failed)) return
    refocus.current = null
    if (document.activeElement !== document.body) return
    if (!data) {
      retryButton.current?.focus()
      return
    }
    const links = list.current?.querySelectorAll<HTMLElement>(LINKS)
    const el = typeof i === 'string' ? list.current?.querySelector<HTMLElement>(`[id="marketplace-auction-${i}"] > a`) : links?.[Math.min(i, data.items.length - 1)]
    const target = el ?? links?.[0] ?? emptyState.current
    target?.focus()
  }, [data, failed])

  // Le chargement s'affiche pendant la relance ; un nouvel échec remonte une région role=alert neuve, donc relue.
  function retry() {
    if (retrying.current) return
    retrying.current = true
    refocus.current = 0
    setFailed(null)
    void reread().finally(() => { retrying.current = false })
  }

  if (!data && !failed) return <Loading label="Chargement des enchères" />
  const asRow = (a: Auction) => !!rows && (!!rows.all || a.status !== 'active')
  const tiles = data?.items.filter((a) => !asRow(a)) ?? []
  const lines = data?.items.filter(asRow) ?? []
  const Icon = rows?.icon
  return (
    <div ref={list} data-ready="" className="space-y-6">
      {!data ? (
        <LoadError ref={retryButton} onRetry={retry} text={failed ?? undefined} />
      ) : !data.items.length ? (
        <div className="card-frame">
          <Empty ref={emptyState} large title={empty.title} art={<EmptyIcon icon={empty.icon} />} action={empty.action}>{empty.text}</Empty>
        </div>
      ) : (
        <>
          {tiles.length > 0 && (
            <>
              {rows && !rows.all && <p className="eyebrow"><Timer aria-hidden="true" />En cours</p>}
              <div className="flex flex-wrap justify-center gap-3">
                {tiles.map((a) => <AuctionTile key={a.id} auction={mark ? mark(a) : a} />)}
                {extra}
              </div>
            </>
          )}
          {rows && Icon && lines.length > 0 && (
            <section aria-labelledby={titleId} className="card-frame panel">
              <div className="panel-h">
                <h2 id={titleId}><Icon aria-hidden="true" />{rows.title}</h2>
                {rows.sub && <small className="max-md:hidden">{rows.sub}</small>}
              </div>
              <ul className="divide-y divide-[var(--color-border)]">
                {lines.map((a) => <li key={a.id}><AuctionRow auction={a} /></li>)}
              </ul>
            </section>
          )}
          {data.more && (
            <div className="flex justify-center">
              {/* aria-disabled (curseur et texte de line) et la garde de more() pendant la requête, jamais disabled (le focus tomberait sur
                  body, D§7.0). */}
              <button ref={moreButton} type="button" aria-disabled={busy || undefined} onClick={() => void more()} className={line}>
                Charger la suite
                <ChevronDown aria-hidden="true" className={lineIcon} />
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
