'use client'

import { ArrowRightLeft, Check, Clock, Flag, Hourglass, Lock, Medal, MessageCircle, Pencil, Search, Sparkles, Swords, TrendingUp, Trophy, UserPlus, Users, X } from 'lucide-react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { Card, copyFace } from '@/components/card/Card'
import { CardModal, type CatalogCard } from '@/components/card/CardModal'
import { GuildMeta, Hero, MetaItem, RarityList, RarityStats, RecentAchievements, SHOWCASE_PANEL, ShowcaseStage, StatTiles } from '@/components/profile/parts'
import { ReportModal } from '@/components/profile/ReportModal'
import { type CopyFace, type ProfileView as View, type ShowcaseItem } from '@/components/profile/types'
import { SECTIONS } from '@/components/settings/sections'
import { PageHeader } from '@/components/shell/PageHeader'
import { navEntry } from '@/components/shell/nav'
import { Badge, chip } from '@/components/ui/Badge'
import { line, lineIcon, playSm, playSmIdle, quiet, softTone } from '@/components/ui/button'
import { Empty, EmptyIcon } from '@/components/ui/Empty'
import { split } from '@/components/ui/panel'
import { fieldBox, fieldHint, fieldInput } from '@/components/ui/field'
import { LOAD_FAILED, LoadError } from '@/components/ui/LoadError'
import { Loading } from '@/components/ui/Loading'
import { Pagination } from '@/components/ui/Pagination'
import { seenLine } from '@/components/ui/PlayerName'
import { ProBadge } from '@/components/ui/ProBadge'
import { ReadError, Section } from '@/components/ui/Section'
import { Tabs } from '@/components/ui/Tabs'
import { toastWrite } from '@/components/ui/toast'
import { api, ApiError, UNSURE, unsure, userMessage } from '@/lib/api'
import { afterChallenge, challengeFriend } from '@/lib/challenge'
import { formatAgoIn, formatInt, ordinal, plural } from '@/lib/format'
import { friendAdd, friendAnswer, friendRemove, RELATION_STATUS, sentSince } from '@/lib/friends'
import { seenText } from '@/lib/presence'
import { profileStatsOf, rarityCountsOf, type RarityCounts } from '@/lib/reads'

const entry = navEntry('/profile')
type Tab = 'showcase' | 'collection'
const TABS = [{ id: 'showcase', label: 'Vitrine' }, { id: 'collection', label: 'Collection' }] as const
const LIMIT = 50
const grid = 'flex flex-wrap justify-center gap-3 sm:gap-[22px] md:gap-[26px]'
// Actions d'un ami (M .p-acts .btn-line) : l'une sous l'autre ; au téléphone, trois colonnes, l'icône au-dessus du libellé.
const heroLine = `${line} max-md:min-h-14 max-md:flex-col max-md:gap-0.5 max-md:px-1 max-md:text-center max-md:text-[12.5px] max-md:leading-tight`
// Note sous les actions (M .p-acts .hint), centrée.
const hint = `${fieldHint} text-center leading-[1.4] md:max-w-[236px] md:justify-self-center`

type CollectionPage = { collection: CopyFace[]; total: number; rarityCounts?: unknown }
// Vitrine et raretés d'une vue permise : lues, refusées (403 : le profil est passé privé depuis sa lecture) ou en échec.
type Extra = { showcase: ShowcaseItem[]; counts: RarityCounts } | 'private' | 'failed'

// Lecture qui suit le profil : 403 → 'private' ; autre échec → null, comme un 2xx au corps illisible (api() rend null).
const follow = <T,>(path: string) => api<T | null>(path).catch((e) => (e instanceof ApiError && e.status === 403 ? 'private' as const : null))

// /profile/[username] (M4b-24 ; dessin « jeu » de M profil.html, Task 16c du M6c) : ligne d'en-tête « Profil » et « Signaler » ; héros (le
// pseudo en h1, « Ami », méta, bio, actions d'amitié) ; onglets Vitrine (vitrine sur l'aura, raretés) et Collection quand la vue est
// permise, sinon le bloc « réservé aux amis » ; « Joueur introuvable ». PRO et guilde (Task 24) ; rang, statistiques et succès récents lus
// avec le profil (wm.profile_get, Task 25) ; présence d'un ami ou d'un membre de sa guilde (Task 26). Aucun polling : relu à chaque affichage (Activity compris), après chaque action et sur « Réessayer ».
export function ProfileView() {
  // Cachée par Activity, la page se rend avec les paramètres de la page visible : son pseudo est figé au montage. Il arrive encodé
  // (get-dynamic-param.js) et va tel quel dans les URL de l'API ; l'écran prend profile.username de la réponse.
  const { username: u } = useParams<{ username: string }>()
  const [username] = useState(u)
  const id = useId()
  const router = useRouter()
  const [view, setView] = useState<View | null>(null)
  const [extra, setExtra] = useState<Extra | null>(null)
  const [missing, setMissing] = useState(false)
  const [failed, setFailed] = useState(false)
  const [tab, setTab] = useState<Tab>('showcase')
  const [open, setOpen] = useState<CatalogCard | null>(null)
  const [reporting, setReporting] = useState(false)
  // Une action à la fois, jusqu'à sa relecture : aria-disabled et garde, jamais disabled.
  const [busy, setBusy] = useState(false)
  // Échec du dernier « Défier » (role=alert sous les actions), effacé par le défi suivant ou une relecture réussie.
  const [error, setError] = useState<string | null>(null)
  const inflight = useRef(false)
  const keys = useRef(new Map<string, string>())
  // Génération : une lecture tardive n'écrase pas une plus récente (réaffichage pendant la relecture d'une action).
  const gen = useRef(0)
  // Génération courante au dernier « Défier » : une lecture partie avant lui n'efface ni son alerte ni sa clé.
  const since = useRef(0)
  const title = useRef<HTMLHeadingElement>(null)
  const lost = useRef<HTMLHeadingElement>(null)
  const retryButton = useRef<HTMLButtonElement>(null)
  const actions = useRef<HTMLDivElement>(null)
  // Cible du focus après la lecture que l'on attend, s'il est tombé sur body : le contrôle d'amitié (action) ou le h1 (« Réessayer »).
  const refocus = useRef<'act' | 'retry' | null>(null)
  // Page affichée : Activity la cache sans la démonter ; une réponse tardive d'un défi n'emmène pas ailleurs un joueur parti entre-temps.
  const onScreen = useRef(false)

  const readExtra = (g: number) => Promise.all([
    follow<{ showcase: ShowcaseItem[] }>(`/api/profile/${username}/showcase`),
    // Seulement pour rarityCounts : l'onglet « Collection » lit ses propres pages.
    follow<CollectionPage>(`/api/profile/${username}/collection?page=0&stats=1`),
  ]).then(([s, c]) => {
    if (g !== gen.current) return
    if (s === 'private' || c === 'private') return setExtra('private')
    // Emplacements déjà triés par position (B2, wm.showcase_json) ; raretés gardées comme celles de soi (un objet de nombres).
    const counts = rarityCountsOf(c?.rarityCounts)
    setExtra(Array.isArray(s?.showcase) && counts ? { showcase: s.showcase, counts } : 'failed')
  })

  const read = () => {
    const g = ++gen.current
    return api<View | null>(`/api/profile/${username}`).then((r) => {
      if (g !== gen.current) return
      // 2xx au corps illisible ou sans profile : une lecture en échec ; le profil affiché reste.
      if (!r?.profile) return setFailed(true)
      // État du serveur relu : une relance est une nouvelle intention, refusée par l'amitié relue si elle a déjà eu lieu (un défi déjà
      // ouvert : 409 et sa bataille).
      if (g > since.current) {
        keys.current.clear()
        setError(null)
      }
      setView(r)
      setMissing(false)
      setFailed(false)
      if (r.isOwn || r.isFriend || r.profile.is_public) return readExtra(g)
      setExtra(null)
    }, (e) => {
      if (g !== gen.current) return
      // Inconnu (404) ou pseudo invalide (400) : « Joueur introuvable ». Autre échec : le profil affiché reste.
      if (e instanceof ApiError && (e.status === 404 || e.status === 400)) setMissing(true)
      else setFailed(true)
    })
  }
  const onShow = useEffectEvent(() => void read())
  useEffect(() => {
    onScreen.current = true
    onShow()
    return () => { onScreen.current = false }
  }, [])

  // Le contrôle focalisé a disparu (action faite, « Réessayer » sous le clic) : le focus tombé sur body va au contrôle d'amitié revenu, au
  // h1, à « Joueur introuvable » ou au « Réessayer » revenu. Rien si le joueur l'a mis ailleurs.
  useEffect(() => {
    const want = refocus.current
    if (!want || (!view && !failed && !missing)) return
    refocus.current = null
    if (document.activeElement !== document.body) return
    if (missing) lost.current?.focus()
    else if (!view) retryButton.current?.focus()
    else if (want === 'act') actions.current?.querySelector<HTMLElement>('a, button, [tabindex]')?.focus()
    else title.current?.focus()
  }, [view, failed, missing])

  // Relue même après un refus : l'amitié a pu changer ailleurs. Issue inconnue : la clé reste (apiOnce), jusqu'à la relecture réussie.
  async function act(intent: string, path: string, init: RequestInit, done: string) {
    if (inflight.current) return
    inflight.current = true
    setBusy(true)
    await toastWrite(keys.current, intent, path, init, done)
    refocus.current = 'act'
    await read()
    inflight.current = false
    setBusy(false)
  }

  // « Défier » (M5a-15), même suite que le lobby. Échec : l'alerte, « Défier » reste et garde le focus ; issue inconnue : clé gardée
  // (apiOnce), la relance rejoue. Aucune relecture : le profil ne montre aucune bataille.
  async function challenge(to: { id: string; username: string }) {
    if (inflight.current) return
    inflight.current = true
    since.current = gen.current
    setBusy(true)
    setError(null)
    try {
      // onScreen lu après la réponse : une réponse tardive n'emmène pas ailleurs un joueur parti entre-temps.
      const r = await challengeFriend(keys.current, to.id)
      afterChallenge(router, r, to.username, onScreen.current)
    } catch (e) {
      setError(userMessage(e, unsure(e) ? UNSURE : 'L\'action n\'a pas abouti.'))
    }
    inflight.current = false
    setBusy(false)
  }

  function retry() {
    refocus.current = 'retry'
    setFailed(false)
    void read()
  }

  // « Réessayer » d'un panneau disparaît pendant la relecture : le focus passe au h1, jamais sur body. Génération courante : une relecture du
  // profil en vol (après une action) n'est pas jetée.
  function retryExtra() {
    title.current?.focus()
    setFailed(false)
    setExtra(null)
    void readExtra(gen.current)
  }

  // Onglet « Collection » refusé (403) : le profil est passé privé depuis sa lecture. Les onglets disparaissent avec le focus qu'ils tenaient,
  // qui passe au h1.
  function turnedPrivate() {
    const a = document.activeElement
    if (a === document.body || a?.closest('[role="tablist"], [role="tabpanel"]')) title.current?.focus()
    setExtra('private')
  }

  const allowed = !!view && (view.isOwn || view.isFriend || view.profile.is_public)
  const ready = missing || failed || (allowed ? extra !== null : !!view)
  const shown = allowed && extra !== 'private'
  const p = view?.profile
  const seen = p && seenText(p)
  const f = view?.friendship
  const stats = profileStatsOf(view?.stats)
  // Pseudo cherché, tel que tapé : l'adresse le porte encodé ; un encodage invalide reste tel quel.
  const asked = () => {
    try {
      return decodeURIComponent(username)
    } catch {
      return username
    }
  }
  return (
    <div data-ready={ready ? '' : undefined} className="space-y-6 max-md:space-y-4">
      {/* Ligne d'en-tête de M : « Profil » (le h1 est le pseudo, dans le héros), puis « Signaler » ou, chez soi, « Modifier mon profil ». */}
      <PageHeader plain title={entry.title} icon={entry.icon}>
        {view && !missing && (view.isOwn ? (
          <Link href={`/settings#${SECTIONS.profile.id}`} className={line}>
            <Pencil aria-hidden="true" className={lineIcon} />
            Modifier mon profil
          </Link>
        ) : (
          <button type="button" onClick={() => setReporting(true)} className={quiet}>
            <Flag aria-hidden="true" className={lineIcon} />
            Signaler
          </button>
        ))}
      </PageHeader>

      {missing ? (
        <div className="card-frame panel">
          <Empty
            h1={lost}
            title="Joueur introuvable"
            art={<EmptyIcon icon={Search} />}
            action={(
              <Link href="/friends" className={line}>
                <Users aria-hidden="true" className={lineIcon} />
                Chercher un joueur
              </Link>
            )}
          >
            <p className="wrap-anywhere">{`Aucun joueur ne s'appelle «\u00a0${asked()}\u00a0». Vérifie l'orthographe\u00a0: il a peut-être changé de pseudo.`}</p>
          </Empty>
        </div>
      ) : !view || !p ? (
        failed ? <LoadError ref={retryButton} onRetry={retry} /> : <Loading label="Chargement du profil" />
      ) : (
        <>
          <Hero
            id={`${id}-name`}
            name={p.username}
            avatar={p.avatar_url}
            h1={title}
            badges={<>{view.isFriend && <Badge tone="accent">Ami</Badge>}{p.pro && <ProBadge />}</>}
            since={shown ? p.created_at : undefined}
            meta={shown ? (
              <>
                {/* Présence (M profil d'un ami : « ● En ligne » en tête de la méta, le point pour icône ; « Vu il y a 2 h » avec l'horloge, comme
                    les autres éléments), servie à un ami, ou à un membre de sa guilde quand le profil est public. */}
                {p.online ? seenLine(p) : seen && <MetaItem icon={Clock}>{seen}</MetaItem>}
                <GuildMeta guild={p.guild} />
                {/* Rang au classement des victoires de la semaine (M « 7ᵉ au classement »), rien hors classement. */}
                {view.rank ? <MetaItem icon={Medal}>{`${ordinal(view.rank)} au classement`}</MetaItem> : null}
              </>
            ) : <MetaItem icon={Lock}>Profil réservé à ses amis</MetaItem>}
            bio={shown ? p.bio ?? null : undefined}
          >
            {!view.isOwn && (
              <div className="grid gap-2">
                {/* Le premier contrôle est celui de l'amitié : la cible du focus après une action. */}
                <div ref={actions} className={`grid gap-2${view.isFriend ? ' max-md:grid-cols-3' : ''}`}>
                  {view.isFriend ? (
                    <>
                      <Link href={`/dms?with=${p.id}`} className={heroLine}>
                        <MessageCircle aria-hidden="true" className={lineIcon} />
                        Message
                      </Link>
                      <Link href={`/trades/new?with=${p.id}`} className={heroLine}>
                        <ArrowRightLeft aria-hidden="true" className={lineIcon} />
                        Proposer un échange
                      </Link>
                      <button type="button" aria-disabled={busy || undefined} onClick={() => void challenge(p)} className={heroLine}>
                        <Swords aria-hidden="true" className={lineIcon} />
                        Défier
                      </button>
                    </>
                  ) : !f ? (
                    <>
                      <button type="button" aria-disabled={busy || undefined} onClick={() => void act(...friendAdd(p))} className={playSm}>
                        <UserPlus aria-hidden="true" className="size-5 shrink-0" />
                        Ajouter en ami
                      </button>
                      <p className={hint}>{'Messages, échanges et batailles\u00a0: entre amis seulement.'}</p>
                    </>
                  ) : f.requester_id === p.id ? (
                    <>
                      <div className="grid grid-cols-2 gap-2">
                        <button type="button" aria-disabled={busy || undefined} onClick={() => void act(...friendAnswer(f.id, 'accept', p.username))} className={`${playSm} px-3 text-center leading-tight max-md:px-2`}>
                          {/* Au téléphone, sans l'icône : le libellé de l'app (J4) tient sur deux lignes dans sa demi-largeur. */}
                          <Check aria-hidden="true" className="size-5 shrink-0 max-md:hidden" />
                          Accepter sa demande
                        </button>
                        <button type="button" aria-disabled={busy || undefined} onClick={() => void act(...friendAnswer(f.id, 'decline', p.username))} className={line}>
                          <X aria-hidden="true" className={lineIcon} />
                          Refuser
                        </button>
                      </div>
                      {/* Un mois abrégé (« le 3 déc. ») porte déjà le point final. */}
                      <p className={`${hint} wrap-anywhere`}>{`${p.username} t'a demandé en ami ${formatAgoIn(f.created_at)}.`.replace(/\.\.$/, '.')}</p>
                    </>
                  ) : (
                    <>
                      {/* Texte focalisable, jamais un bouton disabled : la cible du focus après « Ajouter en ami » (M : le bouton de jeu éteint). */}
                      <p tabIndex={-1} className={`${playSmIdle} outline-none`}>
                        <Hourglass aria-hidden="true" className="size-5 shrink-0" />
                        {RELATION_STATUS.sent}
                      </p>
                      <button type="button" aria-disabled={busy || undefined} onClick={() => void act(...friendRemove(f.id))} className={`${quiet} justify-center`}>
                        <X aria-hidden="true" className={lineIcon} />
                        Annuler la demande
                      </button>
                      <p className={hint}>{sentSince(f.created_at)}</p>
                    </>
                  )}
                </div>
                {error && <p role="alert" className="text-sm font-medium text-red-400">{error}</p>}
              </div>
            )}
          </Hero>

          {shown ? (
            // Onglets de /trades ; seul le panneau de l'onglet actif est monté. shortcut: onglet en mémoire et non dans l'adresse (B13).
            <Tabs<Tab> label="Vues du profil" tabs={TABS} value={tab} onChange={setTab}>
              {tab === 'collection' ? (
                <Collection
                  username={username}
                  counts={extra && extra !== 'failed' ? extra.counts : null}
                  onOpen={setOpen}
                  onRetry={() => title.current?.focus()}
                  onPrivate={turnedPrivate}
                />
              ) : (
                <div className="space-y-6 max-md:space-y-4">
                  <Section
                    id={`${id}-showcase`}
                    title="Vitrine"
                    icon={Sparkles}
                    className={SHOWCASE_PANEL}
                    action={<small className="min-w-0 text-[12.5px] text-[var(--color-foreground)]/70 wrap-anywhere">{`Les cartes choisies par ${p.username}`}</small>}
                  >
                    {!extra && !failed ? (
                      <Loading label="Chargement de la vitrine" />
                    ) : !extra || extra === 'failed' ? (
                      // Vitrine ou raretés en échec, ou profil relu en échec avant elles : jamais un chargement sans fin.
                      <ReadError onRetry={retryExtra}>{LOAD_FAILED}</ReadError>
                    ) : extra.showcase.length ? (
                      <ShowcaseStage slots={extra.showcase} onOpen={setOpen} />
                    ) : (
                      <p className="py-6 text-center text-sm text-[var(--color-foreground)]/70">Aucune carte en vitrine.</p>
                    )}
                  </Section>
                  {/* Compteurs (wm.profile_get, O10) et raretés (lues avec la vitrine) ; succès récents à droite, comme /profile. */}
                  <div className={split}>
                    {(stats || (extra && extra !== 'failed')) && (
                      <Section id={`${id}-stats`} title="Statistiques" icon={TrendingUp}>
                        {stats && <StatTiles stats={stats} />}
                        {extra && extra !== 'failed' && <RarityStats counts={extra.counts} contract />}
                      </Section>
                    )}
                    {view.recent_achievements && (
                      <Section id={`${id}-ach`} title="Succès récents" icon={Trophy}>
                        <RecentAchievements list={view.recent_achievements} own={view.isOwn} />
                      </Section>
                    )}
                  </div>
                </div>
              )}
            </Tabs>
          ) : (
            <div className="card-frame panel">
              <Empty title="Ce profil est réservé aux amis." art={<EmptyIcon icon={Lock} />}>
                <p className="wrap-anywhere">
                  {`${p.username} ne montre sa vitrine et sa collection qu'à ses amis.`}
                  {!f && ' Envoie-lui une demande\u00a0: s\'il l\'accepte, tu verras tout son profil.'}
                </p>
              </Empty>
            </div>
          )}
        </>
      )}

      {/* Carte du catalogue (B2 : l'objet card porte id et wikipedia_url) : la modale en donne l'auteur et la licence de l'image (D:101). */}
      {open && <CardModal item={open} onClose={() => setOpen(null)} />}
      {reporting && p && <ReportModal user={p} onClose={() => setReporting(false)} />}
    </div>
  )
}

// Onglet « Collection » (M profil.html?etat=collection, en panneau) : une recherche, les cartes différentes et leurs raretés (counts, lues
// avec la vitrine ; rien sans elles), puis 50 copies par page (wm.profile_collection), en base 0. Lu à chaque affichage (Activity compris),
// à chaque page, recherche ou « Réessayer » ; une réponse d'une requête quittée est jetée. 403 : le parent passe à l'état privé.
function Collection({ username, counts, onOpen, onRetry, onPrivate }: {
  username: string
  counts: RarityCounts | null
  onOpen: (card: CatalogCard) => void
  onRetry: () => void
  onPrivate: () => void
}) {
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  const [page, setPage] = useState(0)
  const [reload, setReload] = useState(0)
  const [data, setData] = useState<{ key: string; q: string; items: CopyFace[]; total: number } | null>(null)
  const [failedKey, setFailedKey] = useState<string | null>(null)
  const query = new URLSearchParams({ page: String(page), ...(q ? { q } : {}) }).toString()
  const key = `${query}#${reload}`
  // Page changée : la grille et la pagination laissent place à « Réessayer » ou au texte vide si elle revient en échec ou vide. Le focus
  // tombé sur body va alors au « Réessayer », sinon à la première carte ou au texte (comme /global-collection).
  const refocus = useRef(false)
  const retryButton = useRef<HTMLButtonElement>(null)
  const results = useRef<HTMLDivElement>(null)
  const empty = useRef<HTMLParagraphElement>(null)
  const privateNow = useEffectEvent(onPrivate)

  useEffect(() => {
    let live = true
    api<CollectionPage | null>(`/api/profile/${username}/collection?${query}`).then(
      (r) => {
        if (!live) return
        if (Array.isArray(r?.collection)) setData({ key, q, items: r.collection, total: r.total })
        else setFailedKey(key)
      },
      (e) => {
        if (!live) return
        if (e instanceof ApiError && e.status === 403) privateNow()
        else setFailedKey(key)
      },
    )
    return () => {
      live = false
      setFailedKey(null)
    }
  }, [username, query, q, key])

  useEffect(() => {
    if (!refocus.current || (failedKey !== key && data?.key !== key)) return
    refocus.current = false
    if (document.activeElement !== document.body) return
    ;(failedKey === key ? retryButton.current : results.current?.querySelector<HTMLElement>('h3 > button') ?? empty.current)?.focus()
  }, [failedKey, key, data])

  const search = (v: string) => {
    setPage(0)
    setQ(v)
  }

  const distinct = counts ? Object.values(counts).reduce((a, n) => a + n, 0) : 0
  return (
    // Panneau dès md ; au téléphone, sans cadre ni marge : deux cartes de grille par rangée, comme /global-collection.
    <div className="card-frame panel space-y-6 max-md:space-y-4 max-md:border-0 max-md:bg-transparent max-md:p-0">
      <div className="flex flex-wrap items-center gap-2.5">
        <form role="search" onSubmit={(e) => { e.preventDefault(); search(text.trim()) }} className={`${fieldBox} min-w-[min(100%,16rem)] flex-1`}>
          <Search aria-hidden="true" className="size-5 shrink-0 text-[var(--color-foreground)]/60" />
          <input
            type="search"
            aria-label="Rechercher dans sa collection"
            placeholder="Rechercher dans sa collection…"
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              // Champ vidé (croix comprise) : retour à toute la collection.
              if (!e.target.value.trim() && q) search('')
            }}
            className={`${fieldInput} text-sm`}
          />
        </form>
        {counts && (
          <>
            {/* M .chip.all : le total des cartes différentes, à côté des raretés. */}
            <p className={`${chip} ${softTone} px-[13px] whitespace-nowrap`}>
              {`${formatInt(distinct)} ${plural(distinct, 'différente')}`}
            </p>
            <RarityList counts={counts} />
          </>
        )}
      </div>
      {failedKey === key ? (
        <LoadError ref={retryButton} onRetry={() => {
          // « Réessayer » disparaît pendant la relecture : le focus passe au h1, jamais sur body.
          onRetry()
          setReload((n) => n + 1)
        }} />
      ) : !data ? (
        <Loading label="Chargement de la collection" />
      ) : data.items.length ? (
        <>
          <div ref={results} className={grid}>
            {data.items.map((c) => (
              <Card key={c.id} card={copyFace(c)} size="grid" count={c.count} isShiny={c.is_shiny} onClick={() => onOpen(c.card)} />
            ))}
          </div>
          <Pagination
            page={page}
            totalPages={Math.ceil(data.total / LIMIT)}
            onPage={(n) => {
              refocus.current = true
              setPage(n)
              document.querySelector('main')?.scrollTo({ top: 0 })
            }}
          />
        </>
      ) : (
        <p ref={empty} tabIndex={-1} className="card-frame p-6 text-center text-sm outline-none">{data.q ? 'Aucune carte ne correspond à ces filtres.' : 'Sa collection est vide.'}</p>
      )}
    </div>
  )
}
