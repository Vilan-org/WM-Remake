'use client'

import { ArrowRightLeft, Bookmark, Layers, Lock, Minus, Plus, Search, Send, Users } from 'lucide-react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useEffectEvent, useId, useRef, useState, type FormEvent } from 'react'
import { Card, copyFace, type CardFace } from '@/components/card/Card'
import { faceOf, type OwnedItem } from '@/components/card/CardModal'
import { PickBox } from '@/components/card/PickBox'
import { SIZES } from '@/components/card/sizes'
import { PageHeader } from '@/components/shell/PageHeader'
import { navEntry } from '@/components/shell/nav'
import { useShop } from '@/components/shop/ShopProvider'
import { Avatar } from '@/components/ui/Avatar'
import { BackLink } from '@/components/ui/BackLink'
import { ghost, iconBtn, link, playAgain } from '@/components/ui/button'
import { Empty, EmptyIcon } from '@/components/ui/Empty'
import { controlFrame, fieldBox, fieldHint, fieldInput, fieldLabel, wUnit } from '@/components/ui/field'
import { HelpDialog } from '@/components/ui/HelpDialog'
import { LOAD_FAILED, LoadError } from '@/components/ui/LoadError'
import { Loading } from '@/components/ui/Loading'
import { Notice } from '@/components/ui/Notice'
import { Pagination } from '@/components/ui/Pagination'
import { Tabs } from '@/components/ui/Tabs'
import { toast } from '@/components/ui/toast'
import { WCoin } from '@/components/ui/WCoin'
import { api, ApiError, apiOnce, calendarTz, unsure, userMessage } from '@/lib/api'
import { cartes, formatAgo, formatInt, formatW } from '@/lib/format'
import { acceptedFriends, type Player } from '@/lib/friends'
import { useOnScreen } from '@/lib/on-screen'
import { ownId, readFriendships } from '@/lib/reads'
import { buildBody, invertTrade, sideCount, type Picks } from './compose'
import { Swap } from './parts'
import { TradeRules } from './TradeRules'
import { MAX_CARDS, MAX_WB, type Trade } from './types'

const entry = navEntry('/trades')
// 12 cartes par page (M PAR_PAGE, E15) : quatre rangées de trois au bureau.
const PAGE = 12
// Réponse perdue, 5xx ou corps illisible : l'échange a pu être créé ; relancé avec le même corps, il garde sa clé (apiOnce) et le serveur
// rejoue sa réponse.
const UNSURE = 'L\'envoi n\'a pas été confirmé\u00a0: l\'échange a peut-être été proposé. Réessaie, il ne sera pas créé deux fois.'

type Copy = OwnedItem & { count: number }
type Collection = { collection: Copy[]; total: number; pendingTradeCardIds: string[] }
// Un panneau : filtre appliqué, page affichée (base 0), ses copies.
type Side = { q: string; page: number; items: Copy[]; total: number; pending: string[] }
type Which = 'offer' | 'ask'
// Composer refusé : son texte et sa sortie.
type Blocked = { text: string; href: string; label: string }

const NOT_FRIENDS: Blocked = { text: 'Vous devez être amis pour échanger', href: '/friends', label: 'Amis' }
const CLOSED: Blocked = { text: 'Cet échange n\'est plus en attente (déjà traité)', href: '/trades', label: 'Retour aux échanges' }
const MISSING: Blocked = { text: 'Échange introuvable', href: '/trades', label: 'Retour aux échanges' }
// Côtés (M .side-tabs) : ses cartes d'abord, comme la maquette.
const SIDES = [{ id: 'ask', label: 'Ses cartes' }, { id: 'offer', label: 'Tes cartes' }] as const

// /api/my-collection : la mienne, ou celle d'un ami (owned_by). Échec ou 2xx au corps illisible (api() rend null) → null.
const readCollection = (params: Record<string, string>) =>
  api<Collection | null>(`/api/my-collection?${new URLSearchParams(params)}`).then((r) => (Array.isArray(r?.collection) ? r : null), () => null)
// Une page d'un côté, sous son filtre.
const readPage = (owner: string | null, q: string, page: number) =>
  readCollection({ ...(owner === null ? {} : { owned_by: owner }), ...(q ? { q } : {}), page: String(page), limit: String(PAGE) })
// card_id des cartes de l'ami qui sont dans ma liste de souhaits (wishlisted_by, 1710_wm_friends.sql).
// shortcut: 50 copies au plus (plafond de wm.my_collection) ; au-delà, des marques manquent : lire la suite si une liste de souhaits dépasse.
const readWishedAmong = (owner: string, me: string) =>
  readCollection({ owned_by: owner, wishlisted_by: me, limit: '50' }).then((r) => r && r.collection.map((c) => c.card_id))
const sideOf = (q: string, r: Collection): Side => ({ q, page: 0, items: r.collection, total: r.total, pending: r.pendingTradeCardIds })
// « 1 carte + 20 W », « rien » (M .recap-c).
const what = (n: number, w: number) => [n ? cartes(n) : '', w ? formatW(w) : ''].filter(Boolean).join(' + ') || 'rien'

// Exemplaires d'une pile, tapés : la saisie reste telle quelle jusqu'à la sortie du champ (vidé : 1), le choix est déjà borné à [1, max].
function Quantity({ n, max, off, onSet }: { n: number; max: number; off: boolean; onSet: (n: number) => void }) {
  const [text, setText] = useState<string | null>(null)
  const clamp = (t: string) => Math.min(Math.max(Number(t), 1), max)
  return (
    <input
      type="text"
      inputMode="numeric"
      aria-label={`Exemplaires, ${formatInt(max)} au plus`}
      value={text !== null && clamp(text) === n ? text : n}
      readOnly={off}
      onFocus={(e) => e.target.select()}
      // Safari efface au relâchement la sélection posée au focus, sauf relâchement empêché ; les clics suivants placent le curseur.
      onMouseDown={(e) => {
        const el = e.currentTarget
        if (document.activeElement !== el) el.addEventListener('mouseup', (up) => up.preventDefault(), { once: true })
      }}
      onChange={(e) => {
        const digits = e.target.value.replace(/\D/g, '')
        // « 0 » n'est pas gardé : le champ montre l'exemplaire resté choisi (la case de la carte le retire).
        setText(digits && !Number(digits) ? null : digits)
        onSet(clamp(digits))
      }}
      onBlur={() => setText(null)}
      className={`${controlFrame} size-11 px-1 text-center text-[13px] font-bold tabular-nums`}
    />
  )
}

// /trades/new[?with=<ami>[&parent=<échange>]] (M4-15, P18 ; M6c : M echange?etat=proposer). La composition est remontée pour un autre ami
// ou un autre parent (ses choix repartent de zéro, comme la maquette qui recharge la page) ; l'en-tête (retour, titre, aide, liste des
// amis) reste monté au-dessus : la liste garde le focus quand on y change d'ami, aux flèches d'une liste fermée comprises.
export function TradeComposer() {
  const router = useRouter()
  // Cachée par Activity, la page se rend avec l'adresse de la page visible (comme /dms, dms-client.tsx) : seule celle de /trades/new fait
  // foi, et /trades/new nu (« Proposer un échange ») repart de la liste des amis (preserving-ui-state.md).
  const pathname = usePathname()
  const params = useSearchParams()
  const w = params.get('with') ?? ''
  const p = params.get('parent') ?? ''
  const [url, setUrl] = useState({ w, p })
  // Composition affichée : celle de l'adresse, ou l'ami que la liste vient de choisir (un select contrôlé suit son état tout de suite,
  // l'adresse suit par router.replace).
  const [shown, setShown] = useState({ w, p })
  if (pathname === '/trades/new' && (w !== url.w || p !== url.p)) {
    setUrl({ w, p })
    setShown({ w, p })
  }
  // Mes amis, lus par la composition : null tant qu'elle n'en affiche pas (lecture, refus, « Réessayer »).
  const [friends, setFriends] = useState<Player[] | null>(null)
  // Envoi en cours : la liste est figée avec le reste (un autre ami remonterait la composition, et l'issue de l'envoi serait perdue).
  const [sending, setSending] = useState(false)
  const friend = friends?.find((f) => f.id === shown.w) ?? null
  const parentId = shown.p || undefined
  return (
    <div className="space-y-6 max-md:space-y-4">
      <div className="space-y-2">
        <BackLink href="/trades">Retour aux échanges</BackLink>
        <PageHeader title={parentId ? 'Contre-offre' : 'Nouvel échange'} icon={entry.icon}>
          <div className="flex min-w-0 items-center gap-2 max-md:w-full">
            <HelpDialog>
              <TradeRules />
            </HelpDialog>
            {friends && (parentId && friend ? (
              // Contre-offre : l'ami est celui de l'offre d'origine (M .ami-sel.fixe).
              <p className="flex min-w-0 items-center gap-2.5 font-semibold">
                <span aria-hidden="true" className="text-[var(--color-foreground)]/70">À</span>
                <Avatar url={friend.avatar_url} name={friend.username} size="xs" />
                <span className="min-w-0 wrap-anywhere">{friend.username}</span>
              </p>
            ) : (
              // Choix de l'ami dans la liste (M .ami-sel) : un autre ami passe par ?with, ses choix repartent de zéro.
              <label className={`${fieldBox} md:w-60 max-md:flex-1`}>
                <span aria-hidden="true" className="font-semibold text-[var(--color-foreground)]/70">À</span>
                {friend ? <Avatar url={friend.avatar_url} name={friend.username} size="xs" /> : <Users aria-hidden="true" className="size-5 shrink-0 text-[var(--color-foreground)]/70" />}
                <select
                  aria-label="Ami à qui proposer l'échange"
                  aria-disabled={sending || undefined}
                  value={friend?.id ?? ''}
                  onChange={(e) => {
                    if (sending) return
                    setShown({ w: e.target.value, p: '' })
                    router.replace(`/trades/new?with=${e.target.value}`)
                  }}
                  className={`${fieldInput} text-sm font-semibold`}
                >
                  {!friend && <option value="" disabled>Choisis un ami</option>}
                  {friends.map((f) => <option key={f.id} value={f.id}>{f.username}</option>)}
                </select>
              </label>
            ))}
          </div>
        </PageHeader>
        {/* Sous-titre (M .phead-sub, masqué au téléphone comme la maquette, où l'ami se lit dans la liste). */}
        {friend && <p className="text-[15px] text-[var(--color-foreground)]/70 wrap-anywhere max-md:hidden">{`Échange avec ${friend.username}`}</p>}
      </div>
      <Composer key={`${shown.w}/${shown.p}`} withId={shown.w} parentId={parentId} onFriends={setFriends} sending={sending} setSending={setSending} />
    </div>
  )
}

function Composer({ withId, parentId, onFriends, sending, setSending }: {
  withId: string
  parentId?: string
  onFriends: (friends: Player[] | null) => void
  sending: boolean
  setSending: (sending: boolean) => void
}) {
  const id = useId()
  const router = useRouter()
  const { state: shop, reload } = useShop()
  // Moi, l'ami de ?with (null sans lui : la liste le fait choisir), l'offre à laquelle répond la contre-offre.
  const [head, setHead] = useState<{ me: string; friend: Player | null; parent: Trade | null } | null>(null)
  const [blocked, setBlocked] = useState<Blocked | null>(null)
  const [failed, setFailed] = useState(false)
  const [sides, setSides] = useState<Record<Which, Side> | null>(null)
  const [picks, setPicks] = useState<Record<Which, Picks>>({ offer: {}, ask: {} })
  const [wb, setWb] = useState<Record<Which, string>>({ offer: '', ask: '' })
  // user_card_id → card_id et face, des pages lues et des éléments du parent ; jamais d'entrée retirée (P18).
  const [known, setKnown] = useState<{ cardOf: Record<string, string>; faces: Record<string, CardFace> }>({ cardOf: {}, faces: {} })
  // Copies du parent : la contre-offre le clôt, son verrou ne compte pas pour elles.
  const [parentCopies, setParentCopies] = useState<string[]>([])
  // card_id des cartes de l'ami que je souhaite.
  const [wished, setWished] = useState<string[]>([])
  // Côté montré au téléphone (M .side-tabs) ; les deux au bureau.
  const [side, setSide] = useState<Which>('ask')
  // Envoi en cours (sending, tenu par l'en-tête) : aria-disabled et garde, jamais disabled. Lecture d'un panneau en cours (filtre, page) :
  // busy, une garde.
  const [error, setError] = useState<string | null>(null)
  const busy = useRef({ offer: false, ask: false })
  const inflight = useRef(false)
  const onScreen = useOnScreen()
  const keys = useRef(new Map<string, string>())
  // Générations : une lecture tardive n'écrase pas une plus récente ; la lecture de la page relance les deux panneaux en page 0.
  const gens = useRef({ head: 0, offer: 0, ask: 0 })
  const prefilled = useRef(false)
  // Cible du focus quand l'élément focalisé disparaît (« Réessayer », case d'une liste remplacée, « Retirer ») : gardée jusqu'à ce
  // qu'elle existe, prise seulement si le focus est tombé sur body.
  const refocus = useRef<(() => HTMLElement | null | undefined) | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const retryButton = useRef<HTMLButtonElement>(null)
  const exit = useRef<HTMLAnchorElement>(null)

  const learn = (cardOf: Record<string, string>, faces: Record<string, CardFace>) =>
    setKnown((k) => ({ cardOf: { ...k.cardOf, ...cardOf }, faces: { ...k.faces, ...faces } }))
  // Une page lue : card_id et faces retenus ; un choix au-delà de sa pile (parent prérempli, pile réduite depuis) ramené à son count.
  const reveal = (w: Which, items: Copy[]) => {
    learn(Object.fromEntries(items.map((c) => [c.id, c.card_id])), Object.fromEntries(items.map((c) => [c.id, faceOf(c)])))
    // Pendant l'envoi, les choix restent ceux envoyés ; la lecture suivante bornera.
    if (inflight.current) return
    // Un choix ramené change le corps, donc la clé : l'alerte d'un envoi incertain (« pas créé deux fois ») ne vaut plus.
    if (items.some((c) => (picks[w][c.id] ?? 0) > c.count)) setError(null)
    setPicks((p) => ({ ...p, [w]: { ...p[w], ...Object.fromEntries(items.filter((c) => (p[w][c.id] ?? 0) > c.count).map((c) => [c.id, c.count])) } }))
  }

  // Lue à chaque affichage (Activity compris) et sur « Réessayer » : mes amis (session du navigateur, P16), le parent, la page 0 de chaque
  // panneau sous son filtre, mes souhaits chez l'ami. Sans ?with, les amis seuls. Les choix restent ; la contre-offre n'est préremplie qu'une fois.
  const load = () => {
    const g = ++gens.current.head
    // Un panneau relu ou filtré après ce départ garde sa lecture, plus récente : celle-ci ne l'écrase pas.
    const go = ++gens.current.offer
    const ga = ++gens.current.ask
    const qs = { offer: sides?.offer.q ?? '', ask: sides?.ask.q ?? '' }
    const session = ownId()
    void Promise.all([
      readFriendships(),
      session,
      parentId
        ? api<{ trade: Trade } | null>(`/api/trades/${encodeURIComponent(parentId)}`).then((r) => r?.trade ?? null,
          (e) => (e instanceof ApiError && (e.status === 404 || e.status === 400) ? 'missing' as const : null))
        : undefined,
      withId ? readPage(null, qs.offer, 0) : undefined,
      withId ? readPage(withId, qs.ask, 0) : undefined,
      withId ? session.then((me) => (me ? readWishedAmong(withId, me) : null)) : undefined,
    ]).then(([rows, me, parent, offer, ask, wish]) => {
      if (g !== gens.current.head) return
      const fresh = { offer: go === gens.current.offer, ask: ga === gens.current.ask }
      for (const w of ['offer', 'ask'] as const) if (fresh[w]) busy.current[w] = false
      const friends = rows && me ? acceptedFriends(rows, me) : null
      const friend = friends?.find((p) => p.id === withId) ?? null
      // Refus : l'en-tête n'a plus d'ami ni de liste au-dessus de son texte.
      const stop = (b: Blocked) => {
        setBlocked(b)
        setFailed(false)
        onFriends(null)
      }
      // Aucun ami, ou ?with d'un non-ami : rien à proposer.
      if (friends && (!friends.length || (withId && !friend))) return stop(NOT_FRIENDS)
      if (parent === 'missing') return stop(MISSING)
      if (!friends || !me || parent === null || (withId && (!offer || !ask || !wish))) {
        // « Réessayer » seul, sans liste au-dessus ; une relecture d'Activity en échec garde la page déjà lue (et son en-tête).
        if (!head) onFriends(null)
        return setFailed(true)
      }
      // Une contre-offre va à l'initiateur du parent : un autre `with` est traité comme un non-ami.
      if (parent && parent.initiator_id !== withId) return stop(NOT_FRIENDS)
      // P3 : un pending échu arrive déjà en expired.
      if (parent && parent.status !== 'pending') return stop(CLOSED)
      setBlocked(null)
      setFailed(false)
      setHead({ me, friend, parent: parent ?? null })
      onFriends(friends)
      if (!offer || !ask || !wish) return
      setWished(wish)
      setSides((s) => ({
        offer: s && !fresh.offer ? s.offer : sideOf(qs.offer, offer),
        ask: s && !fresh.ask ? s.ask : sideOf(qs.ask, ask),
      }))
      setParentCopies(parent ? parent.items.map((i) => i.user_card_id) : [])
      if (parent && !prefilled.current) {
        prefilled.current = true
        const inv = invertTrade(parent, me)
        // Copies du parent hors des pages lues comprises : leur card_id et leur face viennent de lui.
        learn(inv.cardOf, Object.fromEntries(parent.items.map((i) => [i.user_card_id, copyFace(i)])))
        setPicks({ offer: inv.offer, ask: inv.ask })
        setWb({ offer: inv.wbOffer ? String(inv.wbOffer) : '', ask: inv.wbAsk ? String(inv.wbAsk) : '' })
      }
      // Après le préremplissage : ses quantités sont bornées aux piles lues.
      if (fresh.offer) reveal('offer', offer.collection)
      if (fresh.ask) reveal('ask', ask.collection)
    })
  }
  const onShow = useEffectEvent(load)
  useEffect(() => {
    onShow()
    // Cachée ou remontée pour un autre ami : la lecture en vol n'écrit plus rien, ni l'en-tête (le retour relit).
    const g = gens.current
    return () => void g.head++
  }, [])

  useEffect(() => {
    const target = refocus.current?.()
    if (!target) return
    refocus.current = null
    if (document.activeElement === document.body) target.focus()
  })

  // Filtre (page 0, choix gardés) ou autre page d'un panneau : la liste remplacée. Échec : un toast, le panneau reste tel quel.
  async function readSide(w: Which, q: string, page: number) {
    const g = ++gens.current[w]
    busy.current[w] = true
    const r = await readPage(w === 'offer' ? null : withId, q, page)
    if (g !== gens.current[w]) return
    busy.current[w] = false
    if (!r) return toast(LOAD_FAILED)
    reveal(w, r.collection)
    // Une case de l'ancienne liste focalisée pendant la lecture disparaît avec elle : le focus revient au filtre. Le bouton de page
    // pressé, lui, reste (Pagination, aria-disabled sur la dernière page).
    refocus.current = () => root.current?.querySelector<HTMLElement>(`[data-side="${w}"] input[type="search"]`)
    setSides((s) => s && { ...s, [w]: { q, page, total: r.total, pending: r.pendingTradeCardIds, items: r.collection } })
  }

  // Ni filtre ni page pendant l'envoi : leur lecture bornerait un choix, donc changerait le corps envoyé.
  function filter(e: FormEvent<HTMLFormElement>, w: Which) {
    e.preventDefault()
    if (inflight.current) return
    void readSide(w, String(new FormData(e.currentTarget).get('q') ?? '').trim(), 0)
  }

  function turn(w: Which, page: number) {
    if (busy.current[w] || inflight.current || !sides) return
    void readSide(w, sides[w].q, page)
  }

  // Toute modification fait un autre corps, donc une autre clé : l'alerte d'un envoi incertain (« pas créé deux fois ») ne vaut plus.
  // Rien pendant l'envoi : une issue inconnue doit valoir pour le corps envoyé, que la relance renvoie sous la même clé.
  const setQty = (w: Which, copy: string, n: number) => {
    if (inflight.current) return
    setError(null)
    setPicks((p) => ({ ...p, [w]: { ...p[w], [copy]: n } }))
  }

  const remove = (w: Which, copy: string, i: number) => {
    if (inflight.current) return
    // La ligne disparaît sous le focus : le « Retirer » qui prend sa place, sinon le filtre du panneau.
    refocus.current = () => {
      const panel = root.current?.querySelector(`[data-side="${w}"]`)
      const buttons = panel?.querySelectorAll<HTMLElement>('[data-picks] button')
      return buttons?.[Math.min(i, buttons.length - 1)] ?? panel?.querySelector<HTMLElement>('input[type="search"]')
    }
    setQty(w, copy, 0)
  }

  const setAmount = (w: Which, text: string) => {
    if (inflight.current) return
    setError(null)
    setWb((x) => ({ ...x, [w]: text.replace(/\D/g, '') }))
  }

  // Au moins une carte (règle de wm.create_trade, 1720_wm_trade_create.sql).
  const empty = !sideCount(picks.offer) && !sideCount(picks.ask)

  async function send() {
    if (inflight.current || empty || !head?.friend) return
    const friend = head.friend
    inflight.current = true
    setSending(true)
    setError(null)
    const body = JSON.stringify(buildBody({
      recipientId: friend.id, me: head.me, offer: picks.offer, ask: picks.ask, cardOf: known.cardOf,
      wbOffer: Number(wb.offer), wbAsk: Number(wb.ask), parentId,
    }))
    try {
      // Intention = corps complet (P18) : la relance d'un même corps rejoue, un corps changé est une nouvelle demande.
      const t = await apiOnce<Trade | null>(keys.current, body, '/api/trades', { method: 'POST', body, headers: calendarTz() })
      // 2xx au corps illisible : clé gardée par apiOnce, une issue inconnue comme un 5xx.
      if (!t?.id) throw new Error('Réponse illisible')
      toast(parentId ? 'Contre-offre envoyée.' : `Échange proposé à ${friend.username}.`)
      // Page gardée par Activity : au retour, plus de choix, donc aucun second envoi du même échange.
      setPicks({ offer: {}, ask: {} })
      setWb({ offer: '', ask: '' })
      // Compteur Échanges de la barre (E6).
      void reload()
      if (onScreen.current) router.push(`/trades/${t.id}`)
    } catch (e) {
      // Refus : le message du serveur. Issue inconnue : la clé reste ; un 503 codé (BUSY) garde son texte.
      setError(userMessage(e, unsure(e) ? UNSURE : 'L\'action n\'a pas abouti.'))
    } finally {
      inflight.current = false
      setSending(false)
    }
  }

  function retry() {
    refocus.current = () => retryButton.current ?? exit.current ?? root.current?.querySelector<HTMLElement>('input[type="search"]')
    setFailed(false)
    load()
  }

  // Un côté (M .picker) : son titre (compteur et plafond du contrat), ses wikibidous, son filtre, ses cartes en cases (12 par page) et
  // tous ses choix (« Tes choix »). Ses cartes (l'ami) d'abord, puis les miennes.
  const panel = (w: Which, friend: Player) => {
    const s = sides![w]
    const p = picks[w]
    const mine = w === 'offer'
    const chosen = Object.keys(p).filter((c) => p[c] > 0)
    const label = mine ? 'Filtrer mes cartes' : 'Filtrer ses cartes'
    const sid = `${id}-${w}`
    return (
      <section
        id={sid}
        data-side={w}
        aria-labelledby={`${sid}-t`}
        className={`card-frame panel grid min-w-0 content-start gap-3.5 ${side === w ? '' : 'max-lg:hidden'}`}
      >
        <div className="panel-h mb-0">
          <div className="flex min-w-0 items-center gap-2">
            <Avatar url={mine ? shop?.nav.avatar_url ?? null : friend.avatar_url} name={mine ? shop?.nav.username ?? '?' : friend.username} size="xs" />
            <h2 id={`${sid}-t`} className="min-w-0 wrap-anywhere">{`${mine ? 'Tu offres' : 'Tu demandes'} (${formatInt(sideCount(p))}/${formatInt(MAX_CARDS)})`}</h2>
          </div>
          <small className="shrink-0 tabular-nums">{cartes(s.total)}</small>
        </div>
        {/* Deux champs sur trois rangées partagées (sous-grilles, Baseline 2023) : un libellé sur deux lignes au téléphone garde les cadres
            alignés. */}
        <div className="grid grid-cols-[minmax(0,10.5rem)_minmax(0,1fr)] grid-rows-[auto_auto_auto] gap-x-2.5 gap-y-1.5 max-md:grid-cols-[7.5rem_minmax(0,1fr)]">
          <div className="row-span-3 grid min-w-0 grid-rows-subgrid">
            <label htmlFor={`${sid}-wb`} className={`${fieldLabel} self-end`}>{mine ? 'Wikibidous offerts' : 'Wikibidous demandés'}</label>
            <div className={fieldBox}>
              <WCoin className="size-5 shrink-0 text-[var(--color-coin)]" />
              {/* Chiffres seuls, 5 au plus (R:600) ; le plafond (MAX_WB) est celui du serveur (400 en alerte). Vide = 0. */}
              <input
                id={`${sid}-wb`}
                inputMode="numeric"
                maxLength={5}
                autoComplete="off"
                placeholder="0"
                value={wb[w]}
                readOnly={sending}
                aria-describedby={mine ? `${id}-balance` : undefined}
                onChange={(e) => setAmount(w, e.target.value)}
                // maxLength couperait « 10 000 » collé avant le retrait de l'espace : le texte collé à la sélection, les chiffres seuls, puis les
                // 5 premiers ; un texte sans chiffre ne change rien.
                onPaste={(e) => {
                  e.preventDefault()
                  const t = e.currentTarget
                  const clip = e.clipboardData.getData('text')
                  if (!/\d/.test(clip)) return
                  setAmount(w, (t.value.slice(0, t.selectionStart ?? 0) + clip + t.value.slice(t.selectionEnd ?? t.value.length)).replace(/\D/g, '').slice(0, 5))
                }}
                className={`${fieldInput} font-[family-name:var(--font-heading)] text-[17px] font-bold tabular-nums`}
              />
              <span aria-hidden="true" className={wUnit}>W</span>
            </div>
            {/* Rappel du solde (M « Ton solde ») : celui de la coquille, relu à chaque navigation et après un achat ; le serveur reste juge (409). */}
            <p id={mine ? `${id}-balance` : undefined} className={`min-h-[18px] ${fieldHint}`}>
              {mine && shop ? `${formatW(shop.me.balance)} disponibles` : ''}
            </p>
          </div>
          {/* Envoi sur Entrée (un seul champ : soumission implicite) ; le panneau revient en page 0, les choix restent. Pas le texte de la
              recherche de la Collection (règle 9). */}
          {/* Deux recherches sur la page : chacune nommée par son côté. */}
          <form role="search" aria-label={label} onSubmit={(e) => filter(e, w)} className="row-span-3 grid min-w-0 grid-rows-subgrid">
            <label htmlFor={`${sid}-q`} className={`${fieldLabel} self-end`}>{label}</label>
            <div className={fieldBox}>
              <Search aria-hidden="true" className="size-[18px] shrink-0 text-[var(--color-foreground)]/60" />
              <input id={`${sid}-q`} type="search" name="q" placeholder="Titre ou catégorie" className={`${fieldInput} text-sm text-ellipsis`} />
            </div>
          </form>
        </div>
        <p className={`${fieldHint} tabular-nums`}>
          <b className="font-bold text-[var(--color-foreground)]">{formatInt(Number(wb[w]) || 0)}</b>
          {` / ${formatW(MAX_WB)} au plus`}
        </p>
        {s.items.length ? (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(8.25rem,1fr))] gap-x-3 gap-y-4">
            {s.items.map((c) => {
              const face = faceOf(c)
              const n = p[c.id] ?? 0
              const lock = (s.pending.includes(c.id) || s.pending.includes(c.card_id)) && !parentCopies.includes(c.id)
              const wish = !mine && wished.includes(c.card_id)
              const mark = `${sid}-${c.id}`
              return (
                <li key={c.id} className="grid content-start gap-1.5">
                  <div className="@container relative">
                    <Card card={face} size="scene" count={c.count} isShiny={c.is_shiny} />
                    <PickBox
                      label={`${mine ? 'Donner' : 'Demander'} ${face.wikipedia_title}`}
                      checked={n > 0}
                      off={sending}
                      dim={false}
                      describedBy={lock || wish ? mark : undefined}
                      onToggle={() => setQty(w, c.id, n ? 0 : 1)}
                    />
                  </div>
                  {/* Plusieurs exemplaires d'une pile cochée : le pas à pas et la saisie (la maquette n'en prend qu'un) ; le total est sur la carte. */}
                  {n > 0 && c.count > 1 && (
                    <div role="group" aria-label={`Quantité de ${face.wikipedia_title}`} className="flex items-center justify-center">
                      <button type="button" aria-label="Un de moins" aria-disabled={n <= 1 || sending || undefined} onClick={() => { if (n > 1) setQty(w, c.id, n - 1) }} className={`${iconBtn} aria-disabled:opacity-50`}>
                        <Minus className="size-4" />
                      </button>
                      <Quantity n={n} max={c.count} off={sending} onSet={(v) => setQty(w, c.id, v)} />
                      <button type="button" aria-label="Un de plus" aria-disabled={n >= c.count || sending || undefined} onClick={() => { if (n < c.count) setQty(w, c.id, n + 1) }} className={`${iconBtn} aria-disabled:opacity-50`}>
                        <Plus className="size-4" />
                      </button>
                      {/* Effet d'« Un de plus » et « Un de moins », annoncé : le champ n'est pas une région vivante. */}
                      <output className="sr-only">{`${formatInt(n)} / ${formatInt(c.count)}`}</output>
                    </div>
                  )}
                  {(lock || wish) && (
                    // M4-2 : marquée, toujours offrable (la seconde acceptation échouera si la première passe).
                    <p id={mark} className={`flex items-center justify-center gap-1 text-center text-[11.5px] leading-tight ${lock ? 'text-amber-600' : 'text-blue-400'}`}>
                      {lock ? <Lock aria-hidden="true" className="size-3 shrink-0" /> : <Bookmark aria-hidden="true" className="size-3 shrink-0" />}
                      {lock ? 'Déjà dans un échange' : 'Dans ta liste de souhaits'}
                    </p>
                  )}
                </li>
              )
            })}
          </ul>
        ) : (
          <p className={fieldHint}>Aucune carte.</p>
        )}
        {/* E15 : des pages au lieu de « Charger la suite » ; les choix des autres pages restent (« Tes choix »). */}
        <Pagination label={`Pagination de ${mine ? 'mes' : 'ses'} cartes`} page={s.page} totalPages={Math.ceil(s.total / PAGE)} onPage={(page) => turn(w, page)} />
        {/* Tous les choix, ceux hors de la page affichée compris (contre-offre, filtre, autre page) (P18). */}
        {chosen.length > 0 && (
          <ul data-picks aria-label="Tes choix" className="space-y-2 border-t border-[var(--color-border)] pt-3">
            {chosen.map((c, i) => (
              <li key={c} className="flex flex-wrap items-center justify-between gap-2">
                <span id={`${sid}-pick-${c}`} className="min-w-0 text-sm wrap-anywhere">{`${known.faces[c]?.wikipedia_title} ×${formatInt(p[c])}`}</span>
                <button type="button" aria-disabled={sending || undefined} aria-describedby={`${sid}-pick-${c}`} onClick={() => remove(w, c, i)} className={ghost}>Retirer</button>
              </li>
            ))}
          </ul>
        )}
      </section>
    )
  }

  // Ce que donne un côté (M .recap-c) : ses cartes en piles (quatre au plus), « 1 carte + 20 W » ou « rien ».
  const given = (w: Which, title: string) => {
    const chosen = Object.keys(picks[w]).filter((c) => picks[w][c] > 0)
    const gets = w === 'ask'
    return (
      <div className="flex min-w-0 items-center gap-3">
        <ul aria-hidden="true" className="flex shrink-0 max-md:hidden">
          {chosen.length ? chosen.slice(0, 4).map((c, i) => (
            <li key={c} className={i ? '-ml-9' : ''}>{known.faces[c] && <Card card={known.faces[c]} size="mini" />}</li>
          )) : <li className={`block ${SIZES.mini.root} border-2 border-dashed border-[var(--color-foreground)]/30`} />}
          {chosen.length > 4 && <li className="-ml-6 self-center rounded-md bg-black/65 px-1.5 text-xs font-bold">{`+${formatInt(chosen.length - 4)}`}</li>}
        </ul>
        <div className="min-w-0">
          <h3 className={`text-xs font-semibold tracking-[0.06em] uppercase wrap-anywhere max-md:text-[11px] ${gets ? 'text-[var(--color-accent-light)]' : 'text-[var(--color-foreground)]/70'}`}>{title}</h3>
          <p className="text-[13px] font-bold tabular-nums">{what(sideCount(picks[w]), Number(wb[w]) || 0)}</p>
        </div>
      </div>
    )
  }

  const friend = head?.friend
  const ready = blocked || failed || (head && (!withId || sides))
  return (
    <div ref={root} data-ready={ready ? '' : undefined} className="space-y-6 max-md:space-y-4">
      {blocked ? (
        <div className="card-frame mx-auto flex max-w-md flex-col items-center gap-3 p-6 text-center">
          <p className="text-sm">{blocked.text}</p>
          <Link ref={exit} href={blocked.href} className={link}>{blocked.label}</Link>
        </div>
      ) : head && !withId ? (
        <div className="card-frame">
          <Empty title={'À qui proposer l\'échange\u202f?'} art={<EmptyIcon icon={Users} />}>
            Choisis un ami dans la liste pour voir ses cartes et les tiennes.
          </Empty>
        </div>
      ) : head && friend && sides ? (
        <>
          {head.parent && (
            // Contre-offre (M .avis.contre) : l'offre à laquelle elle répond ; le détail de la phrase reste au bureau.
            <Notice
              kind="info"
              icon={ArrowRightLeft}
              action={<Link href={`/trades/${head.parent.id}`} className={`${link} shrink-0 self-center`}>Voir son offre</Link>}
            >
              {'En réponse à l\'offre de '}
              <b>{friend.username}</b>
              <span className="max-md:hidden">
                {' ('}
                <time dateTime={head.parent.created_at}>{formatAgo(head.parent.created_at)}</time>
                {'). Change ce que tu veux puis envoie\u00a0: son offre passera en «\u00a0Contre-offre\u00a0»'}
              </span>
              .
            </Notice>
          )}
          {/* Un côté à la fois au téléphone (M .side-tabs), les deux régions restent montées. */}
          <Tabs<Which>
            label="Côté de l'échange"
            tabs={SIDES}
            value={side}
            onChange={setSide}
            counts={{ ask: sideCount(picks.ask), offer: sideCount(picks.offer) }}
            controls={{ ask: `${id}-ask`, offer: `${id}-offer` }}
            className="lg:hidden"
          />
          {/* Ses cartes, les flèches, les miennes (M .pick-lay) ; un contrôle focalisé reste au-dessus du récapitulatif collé. isolate : les
              z-index des tuiles (case, carte) restent dans ce bloc, sous le récapitulatif (z-10), lui-même sous les modales (z-50). */}
          <div className="isolate grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_40px_minmax(0,1fr)] [&_button]:scroll-mb-48 [&_input]:scroll-mb-48">
            {panel('ask', friend)}
            <Swap className="mt-4 size-10 max-lg:hidden" icon="size-5" />
            {panel('offer', friend)}
          </div>
          {/* Récapitulatif collé en bas de main (M .recap) : ce que chacun donne, et l'envoi. */}
          <section
            aria-labelledby={`${id}-recap`}
            className="dock -mb-4 grid gap-x-4 gap-y-2.5 shadow-[0_-18px_30px_-18px_rgb(0_0_0/0.9)] md:-mb-6 md:grid-cols-[minmax(0,1fr)_36px_minmax(0,1fr)_auto] md:items-center md:pt-3.5 md:pb-4"
          >
            <div className="flex items-center gap-3 max-md:sr-only md:col-span-full">
              {/* h2 : les h3 « X te donne », « Tu donnes » sont à lui, pas au dernier panneau. */}
              <h2 id={`${id}-recap`} className="eyebrow shrink-0"><Layers />Récapitulatif</h2>
              <div className="min-w-0 flex-1">
                <Notice kind="info" small>
                  {`Rien n'est mis de côté\u00a0: les cartes et les W des deux côtés seront revérifiés quand ${friend.username} acceptera.`}
                </Notice>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 md:contents">
              <div className="grid min-w-24 flex-1 gap-1 md:contents">
                {given('ask', `${friend.username} te donne`)}
                <Swap className="size-9 max-md:hidden" icon="size-[18px]" />
                {given('offer', 'Tu donnes')}
              </div>
              <button
                type="button"
                aria-disabled={empty || sending || undefined}
                // Inactif sans carte : sa raison.
                aria-describedby={empty ? `${id}-need` : undefined}
                onClick={() => void send()}
                className={`${playAgain} max-md:min-h-[52px] max-md:min-w-0 max-md:grow max-md:px-4 max-md:text-[17px]`}
              >
                <Send aria-hidden="true" className="size-[22px] shrink-0" />
                {parentId ? 'Envoyer la contre-offre' : 'Proposer l\'échange'}
              </button>
            </div>
            <p id={`${id}-need`} hidden>Ajoute au moins une carte.</p>
            {error && <p role="alert" className="text-sm font-medium text-red-400 md:col-span-full">{error}</p>}
          </section>
        </>
      ) : failed ? (
        <LoadError ref={retryButton} onRetry={retry} />
      ) : (
        <Loading label="Chargement de l'échange" />
      )}
    </div>
  )
}
