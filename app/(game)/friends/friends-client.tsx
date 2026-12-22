'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  ArrowRightLeft, Castle, Check, CheckCheck, Ellipsis, Handshake, Hourglass, Inbox, MessageCircle, Search, Send, Swords, Undo2, User, UserMinus,
  UserPlus, X, type LucideIcon,
} from 'lucide-react'
import { Fragment, useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react'
import { QuotaPanel } from '@/components/battle/LobbyDialogs'
import type { Quota } from '@/components/battle/types'
import { DM_MAX } from '@/components/dms/types'
import { useShop } from '@/components/shop/ShopProvider'
import { PageHeader } from '@/components/shell/PageHeader'
import { navEntry } from '@/components/shell/nav'
import { Avatar } from '@/components/ui/Avatar'
import { Badge } from '@/components/ui/Badge'
import { dangerLine, flat, iconLine, line, lineSm, okLine, quiet } from '@/components/ui/button'
import { Empty } from '@/components/ui/Empty'
import { fieldBox, fieldHint, fieldInput } from '@/components/ui/field'
import { HelpDialog } from '@/components/ui/HelpDialog'
import { LoadError } from '@/components/ui/LoadError'
import { Loading } from '@/components/ui/Loading'
import { Online, PlayerName } from '@/components/ui/PlayerName'
import { rule, RuleList, type Rule } from '@/components/ui/RuleList'
import { ReadError } from '@/components/ui/Section'
import { SheetDialog } from '@/components/ui/SheetDialog'
import { Tabs } from '@/components/ui/Tabs'
import { keyIndex } from '@/components/ui/tabs'
import { toastWrite } from '@/components/ui/toast'
import { api, userMessage } from '@/lib/api'
import { challengeToast, readBattleList } from '@/lib/challenge'
import { formatAgo, formatInt, plural } from '@/lib/format'
import { friendAdd, friendAnswer, friendRemove, otherSide, relationOf, RELATION_STATUS, sentSince, type Friendship as Row, type Player } from '@/lib/friends'
import { unreadStore } from '@/lib/notifications'
import { byPresence } from '@/lib/presence'
import { createBrowserSupabase } from '@/lib/supabase/browser'

const entry = navEntry('/friends')
const TABS = [{ id: 'friends', label: 'Mes amis' }, { id: 'requests', label: 'Demandes' }] as const
type Tab = (typeof TABS)[number]['id']
// Onglets en haut ; dessous, au téléphone et jusqu'à 1180 px : « Ajouter un ami », l'onglet choisi, les défis du jour ; dès 1180 px,
// l'onglet à gauche et une colonne de 372 px à droite (M .amis-lay). Tabs rend la liste d'onglets et le panneau en frères : le panneau
// prend l'aire col, la ligne 3 (1fr) absorbe sa hauteur sous « Ajouter un ami ». Colonnes à minmax(0, …) et enfants à min-w-0
// (M .com-lay) : un contenu large ne fait jamais déborder la page à 360 px.
const LAYOUT = "grid grid-cols-[minmax(0,1fr)] items-start gap-6 max-md:gap-4 [grid-template-areas:'tabs'_'add'_'col'_'side'] [&>*]:min-w-0 [&>[role=tabpanel]]:[grid-area:col] min-[1180px]:grid-cols-[minmax(0,1fr)_372px] min-[1180px]:grid-rows-[auto_auto_1fr] min-[1180px]:[grid-template-areas:'tabs_tabs'_'col_add'_'col_side']"
// Une ligne (M .row) : qui, puis ses actions ; au téléphone, les actions d'une demande passent dessous, alignées sur le pseudo (M .dem .acts).
const ROW = 'relative flex min-h-[60px] flex-wrap items-center gap-x-3 gap-y-2 py-2.5'
const ACTS = 'flex gap-2 max-md:w-full max-md:pl-[50px] max-md:[&>*]:flex-1 max-md:[&>*]:justify-center'
// Élément du menu « … » (M .ami-menu a) : flat sur toute la largeur ; dangerItem : « Retirer de mes amis », en rouge.
const ITEM = 'flex w-full gap-2.5 rounded-[10px] text-left [&_svg]:size-[18px] [&_svg]:shrink-0'
const plainItem = flat(`${ITEM} [&_svg]:text-[var(--color-foreground)]/60`)
const dangerItem = flat(ITEM, 'text-red-300')

// Règles de « Comment ça marche ? » (M amis--aide, « Entre amis »).
const RULES: Rule[] = [
  [UserPlus, 'accent', rule('Une demande, puis son accord.', 'Cherche son pseudo dans «\u00a0Ajouter un ami\u00a0»\u00a0: il devra accepter ta demande.')],
  [MessageCircle, 'accent', rule('Messages privés.', `Réservés aux amis, ${formatInt(DM_MAX)} caractères au plus.`)],
  [Handshake, 'accent', rule('Échanges.', 'Des cartes et des wikibidous de chaque côté, seulement entre amis.')],
  [Swords, 'accent', rule('Batailles.', 'Défie un ami\u00a0: 3 cartes chacun, un QCM sur l\'article de la carte qui attaque.')],
  [Castle, 'accent', rule('Guilde.', 'Un membre ne peut inviter qu\'un ami\u00a0: ajoute-le d\'abord.')],
]

type Friendship = Row<Player> & { id: string; status: 'pending' | 'accepted'; addressee_id: string; created_at: string }
type Part = 'received' | 'sent' | 'friends'
// Après une relecture, si le focus est tombé sur body : la ligne de ce rang dans sa section (la suivante a pris sa place), ou la première
// de ces amitiés ; dans la ligne, le contrôle de même nom (« Refuser » → « Refuser », « … » → « … »), sinon le premier ; à défaut, l'état
// vide. 'search' : un contrôle de « Ajouter un ami » disparu (« Ajouter » devenu « En attente ») → le champ de recherche.
type Focus = { part: Part; row: number | string[]; name?: string } | 'search'
const SHORT = 'La recherche demande au moins 2 caractères'

// Sections d'après le joueur de la session du navigateur (P16).
const split = (me: string, rows: Friendship[]): Record<Part, Friendship[]> => ({
  received: rows.filter((f) => f.status === 'pending' && f.addressee_id === me),
  sent: rows.filter((f) => f.status === 'pending' && f.requester_id === me),
  friends: rows.filter((f) => f.status === 'accepted'),
})
// Nom d'un contrôle pour le retrouver dans une autre ligne : son texte, ou data-k pour une icône seule (« … »).
const nameOf = (c: Element) => (c as HTMLElement).dataset.k ?? c.textContent ?? undefined
// Éléments d'un menu « … » ouvert, dans l'ordre.
const menuItems = (menu: HTMLElement | null) => [...(menu?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? [])]

// /friends (M4-15, M amis.html) : onglets « Mes amis » et « Demandes » (reçues, envoyées), colonne « Ajouter un ami » (recherche, statut
// de relation de chaque joueur trouvé), défis du jour ; actions d'un ami dans un menu « … » (E16). Seul id fixe : #friend-list-search (R§6.8).
export function FriendsClient() {
  const id = useId()
  const router = useRouter()
  const { reload } = useShop()
  const [tab, setTab] = useState<Tab>('friends')
  const [data, setData] = useState<{ me: string; rows: Friendship[] } | null>(null)
  const [failed, setFailed] = useState(false)
  // Défis du jour (GET /api/battles) : undefined tant qu'ils ne sont pas lus, null en échec.
  const [quota, setQuota] = useState<Quota | null>()
  const [text, setText] = useState('')
  // Dernière recherche aboutie : son texte (en-tête des résultats) et les joueurs trouvés.
  const [hits, setHits] = useState<{ q: string; users: Player[] } | null>(null)
  // Recherches finies : clé du texte de la région status, remonté (donc annoncé) même quand le compte ne change pas.
  const [searches, setSearches] = useState(0)
  // Recherche trop courte ou refusée.
  const [note, setNote] = useState<string | null>(null)
  // Amitié dont le menu « … » est ouvert.
  const [menu, setMenu] = useState<string | null>(null)
  // Amitié de la modale de retrait et son rang dans « Amis » à l'ouverture.
  const [confirm, setConfirm] = useState<{ f: Friendship; i: number } | null>(null)
  // Une action à la fois, jusqu'à sa relecture : aria-disabled et garde, jamais disabled.
  const [busy, setBusy] = useState(false)
  const inflight = useRef(false)
  const keys = useRef(new Map<string, string>())
  // Générations : une réponse tardive n'écrase pas celle d'une recherche, ou d'une lecture, plus récente.
  const searchGen = useRef(0)
  const readGen = useRef(0)
  const quotaGen = useRef(0)
  const applied = useRef(0)
  const refocus = useRef<Focus | null>(null)
  // Cible d'une action ou de « Réessayer », et la génération de sa lecture : prise par cette lecture ou une plus récente, jamais effacée
  // par une relecture de fond.
  const pending = useRef<{ g: number; focus: Focus } | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const addBox = useRef<HTMLElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const retryButton = useRef<HTMLButtonElement>(null)
  const quotaTitle = useRef<HTMLHeadingElement>(null)
  // Page affichée : Activity la cache sans la démonter ; un défi qui aboutit tard n'emmène pas ailleurs un joueur parti entre-temps.
  const onScreen = useRef(false)
  // Section de l'onglet affiché : la cible de « Réessayer ».
  const first: Part = tab === 'friends' ? 'friends' : 'received'

  // Relecture de fond, sans cible : celle de l'élément focalisé (sa section, son rang, son nom), une ligne pouvant changer de section
  // sous lui ; « Réessayer » → la section de l'onglet affiché ; « Ajouter un ami » → son champ ; ailleurs, aucune.
  const focused = (): Focus | null => {
    const el = document.activeElement
    if (el && el === retryButton.current) return { part: first, row: 0 }
    if (el && addBox.current?.contains(el)) return 'search'
    const box = el?.closest<HTMLElement>('[data-part]')
    if (!el || !box || !root.current?.contains(box)) return null
    const row = [...box.querySelectorAll(':scope > ul > li')].findIndex((li) => li.contains(el))
    return { part: box.dataset.part as Part, row: Math.max(row, 0), name: nameOf(el) }
  }

  // Sans polling propre (Q25 : la cloche signale les demandes) : lue à chaque affichage (Activity compris), à chaque lecture de la cloche,
  // après chaque action et sur « Réessayer ». keep : relecture de fond, dont l'échec laisse la page telle quelle (comme /trades).
  const read = (focus: Focus | null = null, keep = false) => {
    const g = ++readGen.current
    if (focus) pending.current = { g, focus }
    return Promise.all([api<{ friendships: Friendship[] }>('/api/friends'), createBrowserSupabase().auth.getSession()]).then(
      // Corps illisible (api() rend null pour un 2xx qui n'est pas du JSON) : lecture en échec, jamais une exception qui bloquerait act().
      ([r, { data: auth }]) => (auth.session && Array.isArray(r?.friendships) ? { me: auth.session.user.id, rows: r.friendships } : null),
      () => null,
    ).then((next) => {
      // Partie avant la dernière appliquée (première lecture lente, réaffichage par Activity) : elle déferait la relecture d'une action.
      if (g < applied.current || (!next && keep)) return
      applied.current = g
      // État du serveur relu : une relance est une nouvelle intention, refusée par l'état de la ligne si elle a déjà eu lieu. Une clé
      // gardée rejouerait l'ancien succès (« Ajouter » après un retrait : la réponse stockée, et aucune demande créée).
      if (next) keys.current.clear()
      const p = pending.current && g >= pending.current.g ? pending.current.focus : null
      if (p) pending.current = null
      // Une cible non consommée (fermeture de la modale) reste si rien de focalisé n'est à suivre.
      refocus.current = p ?? focused() ?? refocus.current
      if (next) setData(next)
      setFailed(!next)
    })
  }
  // Défis du jour, dans le fuseau du navigateur (readBattleList) : à chaque affichage et après un défi ; un 2xx illisible ou sans quota
  // est un échec, que le panneau dit avec « Réessayer ».
  const readQuota = () => {
    const g = ++quotaGen.current
    return readBattleList().catch(() => null).then((r) => {
      if (g === quotaGen.current) setQuota(r?.challenge_quota ?? null)
    })
  }
  // Version du poller partagé de la cloche (M4-13), aucun de plus : une relecture par passage (30 s, onglet visible), même à « 9+ » ;
  // abonnement retiré au démontage et au masquage par Activity. À froid, la première lecture de la cloche en fait une seconde (admise).
  const version = useSyncExternalStore(unreadStore().subscribe, unreadStore().getVersion, () => 0)
  // Liste affichée : relecture de fond ; sans liste (première lecture), son échec montre la carte d'erreur.
  const onShow = useEffectEvent(() => void read(null, data !== null))
  useEffect(() => onShow(), [version])
  const onMount = useEffectEvent(() => void readQuota())
  useEffect(() => {
    onScreen.current = true
    onMount()
    return () => { onScreen.current = false }
  }, [])
  // Page quittée puis gardée par Activity (Cache Components) : on ne la retrouve pas avec un menu ouvert.
  useLayoutEffect(() => () => setMenu(null), [])

  // Relecture rendue, ou modale fermée : une ligne disparue sous le focus le passe à sa voisine ou à l'état vide (modale déjà démontée,
  // son focus rendu au « … » de la ligne s'il existe encore), une lecture en échec au « Réessayer ». Rien si le joueur a mis le
  // focus ailleurs pendant la requête.
  useEffect(() => {
    const f = refocus.current
    refocus.current = null
    if (!f || document.activeElement !== document.body) return
    if (failed || !data) return retryButton.current?.focus()
    if (f === 'search') return field.current?.focus()
    const { part, row, name } = f
    const rows = split(data.me, data.rows)[part]
    const i = Array.isArray(row) ? rows.findIndex((x) => row.includes(x.id)) : row
    const box = root.current?.querySelector(`[data-part="${part}"]`)
    const items = box?.querySelectorAll(':scope > ul > li')
    const controls = [...(items?.[Math.min(Math.max(i, 0), items.length - 1)]?.querySelectorAll<HTMLElement>('a, button') ?? [])]
    // Section sous l'autre onglet : le champ de recherche, jamais body.
    ;(controls.find((c) => nameOf(c) === name) ?? controls[0] ?? box?.querySelector<HTMLElement>('[tabindex="-1"]') ?? field.current)?.focus()
  }, [data, failed, confirm])

  async function search(e: FormEvent) {
    e.preventDefault()
    const q = text.trim()
    const g = ++searchGen.current
    // Seuil du serveur (wm.friend_search) en caractères : refusé sur place, sans requête.
    if ([...q].length < 2) {
      setHits(null)
      return setNote(SHORT)
    }
    setNote(null)
    try {
      const r = await api<{ users: Player[] }>(`/api/friends/search?${new URLSearchParams({ q })}`)
      if (g !== searchGen.current) return
      setHits({ q, users: r.users })
      setSearches((n) => n + 1)
    } catch (err) {
      if (g !== searchGen.current) return
      setHits(null)
      setNote(userMessage(err, 'La recherche n\'a pas abouti.'))
    }
  }

  // Relue même après un refus : la demande a pu changer ailleurs. Une issue inconnue (2xx au corps illisible compris : apiOnce rend null)
  // garde sa clé : la relance rejoue, jusqu'à la prochaine relecture réussie.
  async function act<T>(intent: string, path: string, init: RequestInit, done: string | ((r: T) => string), focus: Focus | null = null) {
    if (inflight.current) return
    inflight.current = true
    setBusy(true)
    await toastWrite(keys.current, intent, path, init, done)
    // Modale démontée avant la relecture : elle rend le focus au « … » de la ligne, que la relecture retire ensuite.
    setConfirm(null)
    await read(focus)
    inflight.current = false
    setBusy(false)
  }

  // Accepter ou refuser : les demandes reçues changent, la boutique est relue (compteur Amis de la coquille, J12).
  const answer = (f: Friendship, action: 'accept' | 'decline', name: string, focus: Focus) =>
    void act(...friendAnswer(f.id, action, name), focus).then(reload)
  const remove = (f: Friendship, part: Part, i: number, name: string, done?: string) =>
    act(...friendRemove(f.id, done), { part, row: i, name })

  // « Défier » du menu (lobby, profil) : l'arène si la page est encore affichée et le toast ; un refus (quota, 429) ou une issue inconnue
  // en toast, le focus resté au « … ». Le quota est relu dans tous les cas.
  async function challenge(p: Player) {
    if (inflight.current) return
    inflight.current = true
    setBusy(true)
    await challengeToast(router, keys.current, p, onScreen)
    void readQuota()
    inflight.current = false
    setBusy(false)
  }

  // Chargement jusqu'à la relecture : jamais l'ancienne liste et ses boutons actifs. Le bouton disparaît pendant la relecture : le focus va
  // ensuite à la section de l'onglet affiché.
  function retry() {
    setData(null)
    setFailed(false)
    void read({ part: first, row: 0 })
  }
  // « Réessayer » des défis disparaît : le focus va au titre du panneau.
  function retryQuota() {
    quotaTitle.current?.focus()
    setQuota(undefined)
    void readQuota()
  }

  // Échap, voile, croix ou « Annuler », jamais pendant le retrait. Une relecture a pu retirer la ligne d'origine sous la modale : le focus
  // rendu tombe alors sur body, et l'effet le passe au « … » de la ligne de même rang.
  const close = () => {
    if (inflight.current || !confirm) return
    refocus.current = { part: 'friends', row: confirm.i, name: 'more' }
    setConfirm(null)
  }

  const me = data?.me ?? ''
  const s = data && split(me, data.rows)
  // Chaque ligne montre l'autre joueur.
  const other = (f: Friendship) => otherSide(f, me)
  // Lien avec un joueur trouvé (statut de relation de la recherche). Amitiés non lues (chargement, échec) : aucun statut affirmé, « Ajouter »
  // seul.
  const tie = (p: Player) => (data !== null && !failed ? relationOf(data.rows, p.id, me) : undefined)
  // Amis en ligne d'abord (M amis : « En ligne · 4 », « Hors ligne · 5 ») ; présence servie aux seuls amis (wm.presence, 2500, O8).
  const online = s && byPresence(s.friends, other)

  return (
    <div ref={root} data-ready={(data || failed) && quota !== undefined ? '' : undefined} className="space-y-6 max-md:space-y-4">
      <PageHeader title={entry.title} icon={entry.icon}>
        <HelpDialog title="Entre amis">
          <RuleList rules={RULES} />
        </HelpDialog>
      </PageHeader>

      <div className={LAYOUT}>
        {s && !failed ? (
          <Tabs<Tab>
            label="Amis et demandes"
            tabs={TABS}
            value={tab}
            onChange={setTab}
            counts={{ friends: s.friends.length, requests: s.received.length }}
            alert={{ requests: 'à traiter' }}
            className="[grid-area:tabs]"
          >
            {tab === 'friends' ? (
              <Section part="friends" title="Amis" empty="Tu n'as pas encore d'amis. Cherche un joueur par son pseudo." rows={s.friends} groups={online}>
                {(f, i, desc) => {
                  const o = other(f)
                  return (
                    <>
                      {/* Lien étiré du pseudo vers le profil (M .ami-who) ; Message et Échanger (R§2.2) décrits par le pseudo. */}
                      <Link href={`/profile/${encodeURIComponent(o.username)}`} className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-xl [&:hover_b]:underline">
                        <Avatar url={o.avatar_url} name={o.username} size="md" />
                        <Name p={o} desc={desc} />
                      </Link>
                      <div className="flex gap-2 max-md:gap-1">
                        <Link href={`/dms?with=${o.id}`} aria-describedby={desc} className={lineSm}>
                          <MessageCircle aria-hidden="true" className="size-[18px] shrink-0" />
                          <span className="max-md:sr-only">Message</span>
                        </Link>
                        <Link href={`/trades/new?with=${o.id}`} aria-describedby={desc} className={lineSm}>
                          <ArrowRightLeft aria-hidden="true" className="size-[18px] shrink-0" />
                          <span className="max-md:sr-only">Échanger</span>
                        </Link>
                        <FriendMenu name={o.username} open={menu === f.id} setOpen={(v) => setMenu(v ? f.id : null)}>
                          <Link role="menuitem" tabIndex={-1} href={`/profile/${encodeURIComponent(o.username)}`} className={plainItem}>
                            <User aria-hidden="true" />
                            Voir le profil
                          </Link>
                          <button type="button" role="menuitem" tabIndex={-1} aria-disabled={busy || undefined} onClick={() => { if (!busy) void challenge(o) }} className={plainItem}>
                            <Swords aria-hidden="true" />
                            <span className="min-w-0 wrap-anywhere">{`Défier ${o.username}`}</span>
                          </button>
                          {/* Inactif pendant une action : sa fin ferme la modale (act). */}
                          <button type="button" role="menuitem" tabIndex={-1} aria-disabled={busy || undefined} onClick={() => { if (!busy) setConfirm({ f, i }) }} className={dangerItem}>
                            <UserMinus aria-hidden="true" />
                            Retirer de mes amis
                          </button>
                        </FriendMenu>
                      </div>
                    </>
                  )
                }}
              </Section>
            ) : (
              <div className="grid gap-5 max-md:gap-4">
                <Section
                  part="received"
                  title="Demandes reçues"
                  icon={Inbox}
                  empty="Aucune demande reçue."
                  rows={s.received}
                  head={s.received.length > 0 && (
                    <button
                      type="button"
                      aria-disabled={busy || undefined}
                      onClick={() => void act<{ accepted: number }>('accept-all', '/api/friends/accept-all', { method: 'POST' },
                        (r) => `${formatInt(r.accepted)} ${plural(r.accepted, 'demande')} ${plural(r.accepted, 'acceptée')}.`,
                        // Les amis ajoutés sont sous l'autre onglet : le focus reste ici, à l'état vide des reçues.
                        { part: 'received', row: 0 }).then(reload)}
                      className={`${quiet} -my-1.5 shrink-0 whitespace-nowrap`}
                    >
                      <CheckCheck aria-hidden="true" className="size-[18px] shrink-0" />
                      Tout accepter
                    </button>
                  )}
                >
                  {(f, i, desc) => (
                    <>
                      <Who p={other(f)} desc={desc}>{`Demande reçue ${formatAgo(f.created_at)}`}</Who>
                      <div className={ACTS}>
                        <button type="button" aria-disabled={busy || undefined} aria-describedby={desc} onClick={() => answer(f, 'accept', other(f).username, { part: 'received', row: i, name: 'Accepter' })} className={okLine}>
                          <Check aria-hidden="true" className="size-[18px] shrink-0" />
                          Accepter
                        </button>
                        <button type="button" aria-disabled={busy || undefined} aria-describedby={desc} onClick={() => answer(f, 'decline', other(f).username, { part: 'received', row: i, name: 'Refuser' })} className={dangerLine}>
                          <X aria-hidden="true" className="size-[18px] shrink-0" />
                          Refuser
                        </button>
                      </div>
                    </>
                  )}
                </Section>
                <Section
                  part="sent"
                  title="Demandes envoyées"
                  icon={Send}
                  empty="Aucune demande envoyée."
                  rows={s.sent}
                  head={s.sent.length > 0 && <small>{`${formatInt(s.sent.length)} en attente`}</small>}
                >
                  {(f, i, desc) => (
                    <>
                      <Who p={other(f)} desc={desc}>{sentSince(f.created_at)}</Who>
                      <div className={ACTS}>
                        <button type="button" aria-disabled={busy || undefined} aria-describedby={desc} onClick={() => void remove(f, 'sent', i, 'Retirer')} className={quiet}>
                          <Undo2 aria-hidden="true" className="size-[18px] shrink-0" />
                          Retirer
                        </button>
                      </div>
                    </>
                  )}
                </Section>
              </div>
            )}
          </Tabs>
        ) : (
          <div className="[grid-area:col]">
            {failed ? <LoadError ref={retryButton} onRetry={retry} /> : <Loading label="Chargement des amis" />}
          </div>
        )}

        {/* Ajouter un ami (M .ajout) : recherche de pseudo, puis le statut de chaque joueur trouvé, croisé avec les amitiés lues. */}
        <section ref={addBox} aria-labelledby={`${id}-add`} className="card-frame panel [grid-area:add]">
          <div className="panel-h">
            <h2 id={`${id}-add`}><UserPlus />Ajouter un ami</h2>
          </div>
          <form role="search" onSubmit={search} className="flex gap-2">
            <label className={`${fieldBox} flex-1`}>
              <Search aria-hidden="true" className="size-5 shrink-0 text-[var(--color-foreground)]/60" />
              <input
                ref={field}
                id="friend-list-search"
                type="search"
                aria-label="Rechercher un joueur"
                placeholder="Rechercher un joueur…"
                value={text}
                onChange={(e) => {
                  setText(e.target.value)
                  setNote(null)
                }}
                aria-invalid={note === SHORT || undefined}
                aria-describedby={note ? `${id}-hint ${id}-note` : `${id}-hint`}
                className={`${fieldInput} text-sm`}
              />
            </label>
            <button type="submit" className={`${line} h-[46px] max-md:px-3`}>Rechercher</button>
          </form>
          <p id={`${id}-hint`} className={`mt-1.5 ${fieldHint}`}>{'2\u00a0caractères au moins. Il recevra ta demande et devra l\'accepter.'}</p>
          {note && <p id={`${id}-note`} role="alert" className="mt-3 text-sm font-medium text-red-400">{note}</p>}
          {/* Région présente dès le rendu, vide d'abord : le résultat de chaque recherche aboutie y est annoncé (un refus, par l'alerte). */}
          <div role="status">
            {hits && (hits.users.length
              ? <p key={searches} className="sr-only">{`${formatInt(hits.users.length)} ${plural(hits.users.length, 'joueur')} ${plural(hits.users.length, 'trouvé')}.`}</p>
              : <p key={searches} className="mt-3 text-sm">Aucun joueur ne correspond.</p>)}
          </div>
          {!!hits?.users.length && (
            <div className="mt-3.5 border-t border-[var(--color-border)] pt-3">
              <p className="mb-1 text-[13px] text-[var(--color-foreground)]/70 wrap-anywhere">
                <b className="font-semibold text-[var(--color-foreground)]">{`${formatInt(hits.users.length)}\u00a0${plural(hits.users.length, 'joueur')}`}</b>
                {` pour «\u00a0${hits.q}\u00a0»`}
              </p>
              <ul aria-label="Résultats de la recherche" className="divide-y divide-[var(--color-border)]">
                {hits.users.map((p) => {
                  const r = tie(p)
                  const desc = `${id}-hit-${p.id}`
                  const action = !r || r.kind === 'none' ? (
                    <button type="button" aria-disabled={busy || undefined} aria-describedby={desc} onClick={() => void act(...friendAdd(p), 'search')} className={line}>
                      <UserPlus aria-hidden="true" className="size-[18px] shrink-0" />
                      Ajouter
                    </button>
                  ) : r.kind === 'friend' ? <Badge tone="accent"><Check aria-hidden="true" />Déjà ami</Badge>
                    : r.kind === 'sent' ? <Badge tone="gold"><Hourglass aria-hidden="true" />En attente</Badge>
                      : (
                        <button type="button" aria-disabled={busy || undefined} aria-describedby={desc} onClick={() => answer(r.f, 'accept', p.username, 'search')} className={okLine}>
                          <Check aria-hidden="true" className="size-[18px] shrink-0" />
                          Accepter
                        </button>
                      )
                  return (
                    <li key={p.id} className={ROW}>
                      <Who p={p} desc={desc}>{r && RELATION_STATUS[r.kind]}</Who>
                      {action}
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
        </section>

        <div className="[grid-area:side]">
          <QuotaPanel quota={quota ?? undefined} id={id} titleRef={quotaTitle}>
            {quota === null && <ReadError onRetry={retryQuota}>Tes défis du jour n&apos;ont pas pu être chargés.</ReadError>}
          </QuotaPanel>
        </div>
      </div>

      {confirm && s && (
        <SheetDialog
          onClose={close}
          icon={UserMinus}
          title={`Retirer ${other(confirm.f).username} de tes amis\u202f?`}
          closeLabel="Fermer la fenêtre de retrait"
          narrow
          body="flex items-center gap-4 text-sm leading-relaxed text-[var(--color-foreground)]/80"
          footer={
            <>
              <button type="button" aria-disabled={busy || undefined} onClick={close} className={quiet}>Annuler</button>
              <button
                type="button"
                aria-disabled={busy || undefined}
                // Rang relu à la confirmation : une relecture a pu décaler les lignes depuis l'ouverture.
                onClick={() => {
                  const i = s.friends.findIndex((f) => f.id === confirm.f.id)
                  void remove(confirm.f, 'friends', i < 0 ? confirm.i : i, 'more', `${other(confirm.f).username} a été retiré de tes amis.`)
                }}
                className={dangerLine}
              >
                <UserMinus aria-hidden="true" className="size-[18px] shrink-0" />
                Retirer
              </button>
            </>
          }
        >
          <Avatar url={other(confirm.f).avatar_url} name={other(confirm.f).username} size="ml" />
          <div className="min-w-0 space-y-2">
            <p className="wrap-anywhere">{`${other(confirm.f).username} ne sera plus dans tes amis. Vous ne pourrez plus vous écrire, échanger ni vous défier. Pour redevenir amis, l'un de vous devra envoyer une nouvelle demande.`}</p>
            <p>Les échanges en attente entre vous seront annulés.</p>
          </div>
        </SheetDialog>
      )}
    </div>
  )
}

// Un joueur dans une ligne (M .row) : avatar, pseudo (l'id `desc` : la description des contrôles de la ligne, dont le nom reste le texte
// visible) et une ligne d'état (« Demande reçue hier », « Pas encore ami »).
function Who({ p, desc, children }: { p: Player; desc: string; children?: string | null | false }) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-3">
      <Avatar url={p.avatar_url} name={p.username} size="md" />
      <Name p={p} desc={desc}>{children}</Name>
    </span>
  )
}

// Pseudo (l'id `desc`), sa pastille PRO, puis la ligne d'état, sa présence et sa guilde (M .row .who small : « En ligne · Les Notes de bas
// de page ») quand le serveur les montre (wm.player_tags : ami, ou profil public ; wm.presence : ami).
function Name({ p, desc, children }: { p: Player; desc: string; children?: string | null | false }) {
  return <PlayerName p={p} id={desc} seen={p} sub={[children, p.guild?.name].filter(Boolean).join(' · ')} />
}

// Une section dans son panneau : son titre (et « Tout accepter »), ses lignes, ou son état vide focalisable quand une ligne disparaît.
// Avec une icône, l'en-tête de panneau (M .panel-h) ; sans, la liste d'amis, son titre lu seul et ses deux groupes [en ligne, hors ligne]
// sous leurs sur-titres (M .sous) : leurs lignes à la suite (ul frères, rang de children compté sur les deux), en ligne d'abord.
function Section({ part, title, icon: Icon, empty, rows, groups, head, children }: {
  part: Part
  title: string
  icon?: LucideIcon
  empty: string
  rows: Friendship[]
  groups?: [Friendship[], Friendship[]] | null
  head?: ReactNode
  children: (f: Friendship, i: number, desc: string) => ReactNode
}) {
  const id = useId()
  return (
    <section data-part={part} className="card-frame panel max-md:px-3.5">
      {Icon ? (
        <div className="panel-h">
          <h2><Icon />{title}</h2>
          {head}
        </div>
      ) : (
        // Lu seul au-dessus des sur-titres de ses groupes ; visible (M .sous) sur la liste vide, qui n'en a pas.
        <h2 className={rows.length ? 'sr-only' : 'eyebrow mb-1'}>{title}</h2>
      )}
      {rows.length ? (
        (groups ?? [rows]).map((list, j) => list.length > 0 && (
          <Fragment key={j}>
            {groups && (
              <h3 className="eyebrow mb-1 mt-4 first-of-type:mt-0">
                {j ? `Hors ligne · ${formatInt(list.length)}` : <Online>{`En ligne · ${formatInt(list.length)}`}</Online>}
              </h3>
            )}
            <ul className="divide-y divide-[var(--color-border)]">
              {/* Rang dans la section, groupes à la suite : celui des lignes du DOM (`:scope > ul > li`, focused et refocus). */}
              {list.map((f, k) => <li key={f.id} className={ROW}>{children(f, (j && groups![0].length) + k, `${id}-${f.id}`)}</li>)}
            </ul>
          </Fragment>
        ))
      ) : (
        <Empty title={empty} />
      )}
    </section>
  )
}

// Menu « … » d'un ami (E16, M .ami-menu) : bouton aria-haspopup="menu" ; ouvert (Entrée, Espace, clic : le premier élément ; flèche
// haut : le dernier), flèches en boucle, Début et Fin ; Échap le ferme et rend le focus au bouton, Tab aussi avant de passer à la suite ;
// le focus sorti du menu (clic ailleurs) le ferme. Un élément actif choisi : son action, puis le focus rendu au bouton et le menu fermé
// (la modale de retrait, montée ensuite, rendra le focus au bouton).
function FriendMenu({ name, open, setOpen, children }: { name: string; open: boolean; setOpen: (open: boolean) => void; children: ReactNode }) {
  const id = useId()
  const button = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  // Rang de l'élément focalisé à l'ouverture : 0 (le premier) ou -1 (le dernier).
  const start = useRef(0)
  useEffect(() => {
    if (open) menuItems(list.current).at(start.current)?.focus()
  }, [open])
  const show = (at: number) => {
    start.current = at
    setOpen(true)
  }
  const done = () => {
    button.current?.focus()
    setOpen(false)
  }
  return (
    <div className="relative">
      <button
        ref={button}
        type="button"
        // tabindex explicite : Safari focalise alors le bouton au clic, sinon le blur du menu ouvert le fermerait et ce clic le rouvrirait.
        tabIndex={0}
        data-k="more"
        aria-label={`Autres actions pour ${name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? `${id}-menu` : undefined}
        onClick={() => (open ? setOpen(false) : show(0))}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
          e.preventDefault()
          show(e.key === 'ArrowDown' ? 0 : -1)
        }}
        className={`${iconLine} aria-expanded:border-[var(--color-accent)] aria-expanded:bg-[var(--color-surface-light)]`}
      >
        <Ellipsis aria-hidden="true" className="size-5" />
      </button>
      {open && (
        <div
          ref={list}
          id={`${id}-menu`}
          role="menu"
          aria-label={`Actions pour ${name}`}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              return done()
            }
            // Le focus repris par le bouton, Tab passe ensuite à ce qui le suit (Maj+Tab, à ce qui le précède).
            if (e.key === 'Tab') return done()
            const all = menuItems(list.current)
            const j = keyIndex(e.key, all.indexOf(document.activeElement as HTMLElement), all.length, ['ArrowUp', 'ArrowDown'])
            if (j === undefined) return
            e.preventDefault()
            all[j].focus()
          }}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget) && e.relatedTarget !== button.current) setOpen(false)
          }}
          // Après l'action de l'élément (phase de bouillonnement) : fermé dès la capture, le menu serait démonté avant elle.
          onClick={(e) => {
            if ((e.target as Element).closest('[role=menuitem]:not([aria-disabled])')) done()
          }}
          className="absolute top-[calc(100%+6px)] right-0 z-20 grid w-[236px] rounded-[14px] border border-[var(--color-border)] bg-[var(--color-surface)] p-1.5 shadow-[0_18px_40px_-12px_rgb(0_0_0/0.8)]"
        >
          {children}
        </div>
      )}
    </div>
  )
}
