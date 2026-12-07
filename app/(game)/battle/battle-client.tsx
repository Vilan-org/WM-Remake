'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowRight, Castle, ChevronRight, CircleSlash, CircleX, Clock, Hourglass, Swords, Target, Trophy } from 'lucide-react'
import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState } from 'react'
import { BattleRules } from '@/components/battle/BattleRules'
import { ChallengeDialog, QuotaLeft, ReceivedDialog, type Player } from '@/components/battle/LobbyDialogs'
import { battleLine, forget, isOpen, myTurn, readable, type Battle, type BattleList, type Reply } from '@/components/battle/types'
import { Versus } from '@/components/battle/Versus'
import { useShop } from '@/components/shop/ShopProvider'
import { PageHeader } from '@/components/shell/PageHeader'
import { navEntry } from '@/components/shell/nav'
import { Amount } from '@/components/ui/Amount'
import { Avatar } from '@/components/ui/Avatar'
import { Badge } from '@/components/ui/Badge'
import { line as lineBtn, link, playSm, stretched } from '@/components/ui/button'
import { Countdown } from '@/components/ui/Countdown'
import { HelpDialog } from '@/components/ui/HelpDialog'
import { LoadError } from '@/components/ui/LoadError'
import { Loading } from '@/components/ui/Loading'
import { Tabs } from '@/components/ui/Tabs'
import { api, ApiError, apiOnce, calendarTz, UNSURE, unsure, userMessage } from '@/lib/api'
import { afterChallenge, challengeFriend } from '@/lib/challenge'
import { serverNow } from '@/lib/clock'
import { formatAgo, formatInt, formatTime } from '@/lib/format'
import { usePoll } from '@/lib/poll'
import { createBrowserSupabase } from '@/lib/supabase/browser'

const entry = navEntry('/battle')
const TABS = [{ id: 'open', label: 'En cours' }, { id: 'closed', label: 'Terminées' }] as const
type Tab = (typeof TABS)[number]['id']
const EMPTY: Record<Tab, string> = { open: 'Aucune bataille en cours.', closed: 'Aucune bataille terminée.' }
// Issue d'une bataille close en pastille (M .badge.ok / .no) : couleurs du contrat (Victoire text-green-400, Annulée /60).
const ENDS = {
  Victoire: ['win', Trophy],
  Défaite: ['alert', CircleX],
  Annulée: ['muted', CircleSlash],
} as const
// Contrôles des lignes d'un onglet (et le bouton du duel) : leur rang retrouve le focus quand l'un disparaît.
const ROW = '[data-row]'

type Friendship = { status: 'pending' | 'accepted'; requester_id: string; requester: Player; addressee: Player }
// Échec du dernier défi : une issue inconnue porte l'ami et l'état de sa ligne au départ ; un refus du quota (429), son suivi par les relectures
// et son retry_after (ms, NaN s'il manque).
type Failure = { text: string; friend?: string; open?: boolean; quota?: 'wait' | 'full'; until?: number }

const openIn = (battles: Battle[], friend: string) => battles.find((b) => isOpen(b) && (b.challenger_id === friend || b.opponent_id === friend))

// /battle (M bataille.html) : à gauche les batailles (En cours, avec la partie où c'est à moi de jouer mise en scène, et Terminées, en
// onglets) ; à droite les défis du jour (quota, « Défier un ami » en modale, Pro) et les récompenses, lues dans la config (M5a-16).
// Deux lectures indépendantes, chacune avec son échec : /api/battles (au poll) et /api/friends avec la session du navigateur (P16).
// Aucun id fixe.
export function BattleClient() {
  const id = useId()
  const router = useRouter()
  const { openShop, reload } = useShop()
  const [tab, setTab] = useState<Tab>('open')
  const [list, setList] = useState<BattleList | null>(null)
  const [listFailed, setListFailed] = useState(false)
  // Joueur de la session, lu avec les amis : undefined tant qu'il n'est pas lu, null sans session.
  const [me, setMe] = useState<string | null>()
  const [friends, setFriends] = useState<Player[] | null>(null)
  const [friendsFailed, setFriendsFailed] = useState(false)
  // Modales : « Défier un ami » (l'ami choisi) et le défi reçu ouvert depuis sa ligne (instantané de la bataille, oublié une fois tranché).
  const [picking, setPicking] = useState(false)
  const [pick, setPick] = useState<string | null>(null)
  const [received, setReceived] = useState<Battle | null>(null)
  // Échec de la dernière réponse au défi reçu : refus du serveur, ou issue inconnue (unsure) que la relecture tranche.
  const [answerError, setAnswerError] = useState<{ text: string; unsure: boolean }>()
  // Une écriture à la fois : aria-disabled et garde, jamais disabled.
  const [busy, setBusy] = useState(false)
  // Échec du dernier défi (role=alert de la modale), effacé par la relecture qui change ce qu'il décrit (readBattles), sinon par le
  // défi suivant.
  const [error, setError] = useState<Failure | null>(null)
  const inflight = useRef(false)
  const keys = useRef(new Map<string, string>())
  // Générations : une lecture partie avant la dernière (poll lent, réaffichage) ne remet pas l'ancien état.
  const listGen = useRef(0)
  const friendsGen = useRef(0)
  const root = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const pickTitle = useRef<HTMLHeadingElement>(null)
  // Page affichée : Activity la cache sans la démonter ; une réponse tardive n'emmène pas ailleurs un joueur parti entre-temps.
  const onScreen = useRef(false)
  // Cibles du focus quand l'élément focalisé disparaît, armées par une lecture réussie, par « Réessayer » ou par l'ouverture du défi reçu,
  // consommées après le rendu seulement si le focus est perdu : rang du contrôle focalisé dans l'onglet (ou l'onglet), ami de la modale
  // (ou son titre).
  const listFocus = useRef<number | 'tab' | null>(null)
  const pickFocus = useRef<string | null>(null)

  // Page quittée puis gardée par Activity (Cache Components) : on ne la retrouve pas avec une modale ouverte.
  useLayoutEffect(() => () => {
    setPicking(false)
    setReceived(null)
  }, [])

  // Élément focalisé quand une lecture s'applique : dans la modale de défi, l'ami de son contrôle (ou l'ami coché) ; pour une lecture des
  // batailles, son rang dans l'onglet.
  const capture = (inPanel: boolean) => {
    const el = document.activeElement
    if (!el) return
    const dialog = pickTitle.current?.closest('[role=dialog]')
    if (dialog?.contains(el)) {
      // Le panneau lui-même n'a rien à rendre ; une cible déjà armée (« Réessayer ») l'emporte.
      // Hors d'une tuile (« Envoyer le défi », « Annuler ») : l'ami coché, la cible du focus si ce contrôle disparaît.
      if (el !== dialog) {
        pickFocus.current ??= (el.closest('[data-friend]') ?? dialog.querySelector('[data-friend]:checked'))?.getAttribute('data-friend') ?? 'title'
      }
      return
    }
    if (inPanel && root.current?.contains(el) && panel.current?.contains(el)) {
      listFocus.current = Math.max(0, [...panel.current.querySelectorAll(ROW)].indexOf(el))
    }
  }

  // Lue à chaque affichage (Activity compris) et toutes les 15 s, onglet visible, dans le fuseau du navigateur (sans l'en-tête, le quota
  // suivrait Paris). Un 2xx illisible ou incomplet est une lecture en échec ; un échec garde la liste affichée.
  const readBattles = () => {
    const g = ++listGen.current
    return api<BattleList | null>('/api/battles', { headers: calendarTz() }).catch(() => null).then((r) => {
      if (g !== listGen.current) return
      if (!r || !Array.isArray(r.battles) || !r.challenge_quota || !r.rules) return setListFailed(true)
      capture(true)
      // Bataille listée avec un ami, ouverte ou close : la clé de son défi est oubliée, faute de quoi elle rejouerait l'ancien 201. Une clé
      // neuve est sûre : une bataille déjà ouverte avec lui rend 409 et son battle_id.
      for (const b of r.battles) for (const u of [b.challenger_id, b.opponent_id]) keys.current.delete(`challenge:${u}`)
      // Défi reçu qui n'est plus en attente : la clé de « Accepter » ou « Refuser » est oubliée (une relance serait une nouvelle intention).
      for (const b of r.battles) forget(keys.current, b, me ?? '')
      const full = r.challenge_quota.used >= r.challenge_quota.limit
      setError((e) => {
        // Issue inconnue : effacée dès que la tuile de l'ami change (bataille ouverte ou non) ; elle ne revient pas si elle change encore.
        if (e?.friend) return !!openIn(r.battles, e.friend) !== e.open ? null : e
        // Refus du quota : effacé quand le quota relu repasse sous la limite après l'avoir montrée atteinte.
        if (e?.quota === 'wait' && full) return { ...e, quota: 'full' }
        // Refus de la borne glissante (le quota du jour reste sous la limite) : effacé une fois retry_after passé.
        if (e?.quota === 'wait' && serverNow() >= (e.until ?? NaN)) return null
        return e?.quota === 'full' && !full ? null : e
      })
      setList(r)
      setListFailed(false)
      // Défi reçu ouvert, relu accepté (une issue incertaine qui a abouti) : l'arène, page affichée. Une réponse en vol décide seule.
      const b = received && !inflight.current && r.battles.find((x) => x.id === received.id)
      if (b && b.status !== 'pending' && isOpen(b) && onScreen.current) router.push(`/battle/${encodeURIComponent(b.id)}`)
    })
  }

  // À chaque affichage et après chaque défi ; sans session, ou un 2xx illisible ou sans friendships : une lecture en échec.
  const readFriends = () => {
    const g = ++friendsGen.current
    return Promise.all([
      api<{ friendships: Friendship[] } | null>('/api/friends').catch(() => null),
      createBrowserSupabase().auth.getSession().then(({ data }) => data.session?.user.id ?? null, () => null),
    ]).then(([r, uid]) => {
      if (g !== friendsGen.current) return
      // Une session illisible après coup ne fait pas oublier le joueur déjà connu.
      setMe((m) => uid ?? m ?? null)
      if (!uid || !Array.isArray(r?.friendships)) return setFriendsFailed(true)
      capture(false)
      setFriends(r.friendships.filter((f) => f.status === 'accepted').map((f) => (f.requester_id === uid ? f.addressee : f.requester)))
      setFriendsFailed(false)
    })
  }

  const onShow = useEffectEvent(() => {
    void readBattles()
    void readFriends()
  })
  useEffect(() => {
    onScreen.current = true
    onShow()
    return () => { onScreen.current = false }
  }, [])
  usePoll(readBattles, 15_000)

  const shown = list && me ? { list, me } : null
  const listBad = listFailed || me === null
  const quota = list?.challenge_quota
  const full = !!quota && quota.used >= quota.limit
  const openWith = (friend: string) => (list ? openIn(list.battles, friend) : undefined)
  // L'ami coché : le choix du joueur s'il est encore libre, sinon le premier ami libre (M : un ami déjà choisi).
  const free = friends?.filter((f) => !openWith(f.id)) ?? []
  const chosen = free.find((f) => f.id === pick) ?? free[0]
  // Défi reçu montré tant qu'il attend ma réponse dans la liste relue ; tranché (accepté, refusé, retiré, échu, par une issue incertaine
  // qui a abouti ou ailleurs), le dialogue se ferme et le focus va au rang de sa ligne. Un refus du serveur reste dit jusqu'à ce que le
  // joueur ferme ; une réponse en cours décide seule.
  const live = received && list?.battles.find((b) => b.id === received.id)
  const answering = received && (busy || answerError?.unsure === false || live?.status === 'pending') ? received : null
  // Tranché, l'instantané est oublié : gardé, l'écriture suivante (busy, « Envoyer le défi ») rouvrirait son dialogue. Ajusté au rendu
  // (react.dev, useState, « Storing information from previous renders ») : la condition tombe dès le rendu suivant.
  if (received && !answering) setReceived(null)

  // « Réessayer » des batailles → l'onglet sélectionné, sinon le h1 ; un contrôle sorti de l'onglet sous le focus, ou le défi reçu fermé
  // quand sa ligne a disparu (Modal rendait le focus à un nœud détaché) → le contrôle de même rang, sinon l'état vide.
  useEffect(() => {
    const f = listFocus.current
    // En chargement (« Réessayer » vient d'être pressé), ou défi reçu encore ouvert : la cible attend.
    if (f === null || answering || (!(list && me) && !listFailed && me !== null)) return
    listFocus.current = null
    if (document.activeElement !== document.body) return
    if (f === 'tab') return void (root.current?.querySelector<HTMLElement>('[role=tab][aria-selected=true]') ?? heading.current)?.focus()
    const rows = panel.current?.querySelectorAll<HTMLElement>(ROW)
    ;(rows?.[Math.min(f, rows.length - 1)] ?? panel.current?.querySelector<HTMLElement>('[tabindex="-1"]'))?.focus()
  }, [list, me, listFailed, answering])

  // Modale de défi : « Réessayer » des amis → son titre ; la tuile de l'ami focalisé (ou coché) qui change (radio ↔ « Voir la bataille »),
  // ou « Envoyer le défi » qui disparaît → le contrôle de cet ami, sinon le titre. Le focus est perdu sur body, ou sur le panneau où
  // Modal le ramène.
  useEffect(() => {
    const f = pickFocus.current
    if (f === null || (!friends && !friendsFailed)) return
    pickFocus.current = null
    const dialog = pickTitle.current?.closest('[role=dialog]')
    if (document.activeElement !== document.body && document.activeElement !== dialog) return
    ;((f === 'title' ? null : dialog?.querySelector<HTMLElement>(`[data-friend="${f}"]`)) ?? pickTitle.current)?.focus()
  }, [friends, friendsFailed, list])

  async function challenge() {
    const f = chosen
    if (!f || inflight.current || full) return
    // Avant tout await : l'incertitude s'attache à la tuile telle qu'elle était au départ, jamais à une relecture faite pendant la requête.
    const open = !!openWith(f.id)
    inflight.current = true
    setBusy(true)
    setError(null)
    try {
      // onScreen lu après la réponse : une réponse tardive n'emmène pas ailleurs un joueur parti entre-temps.
      const r = await challengeFriend(keys.current, f.id)
      afterChallenge(router, r, f.username, onScreen.current)
    } catch (e) {
      const until = e instanceof ApiError && e.status === 429 ? Date.parse(String((e.body as { retry_after?: unknown } | null)?.retry_after)) : undefined
      // Issue inconnue : clé gardée (apiOnce), la relance rejoue ; l'alerte tombe quand la relecture change la tuile. Jamais de toast.
      setError(unsure(e)
        ? { text: userMessage(e, UNSURE), friend: f.id, open }
        : { text: userMessage(e, 'L\'action n\'a pas abouti.'), quota: until === undefined ? undefined : 'wait', until })
      void readBattles()
    } finally {
      inflight.current = false
      setBusy(false)
      // Compteur Bataille relu après toute issue, refus et incertitude compris.
      void reload()
    }
    void readFriends()
  }

  // « Accepter le défi » → l'arène (choix des cartes) ; « Refuser » → la modale fermée, la liste relue. Une clé par intention (apiOnce) ;
  // refus ou issue inconnue : l'alerte dans la modale, la liste relue derrière (elle tranche l'issue inconnue : answering, readBattles).
  async function answer(b: Battle, action: 'accept' | 'decline') {
    if (inflight.current) return
    inflight.current = true
    setBusy(true)
    setAnswerError(undefined)
    try {
      const r = await apiOnce<Reply | null>(keys.current, `${action}:${b.id}`, `/api/battles/${encodeURIComponent(b.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ action }),
      })
      // 2xx illisible : apiOnce a gardé la clé, l'issue est inconnue.
      if (!readable(r)) throw new Error('Réponse illisible')
      setReceived(null)
      if (action === 'accept') {
        if (onScreen.current) router.push(`/battle/${encodeURIComponent(b.id)}`)
        // Sans la relecture finale : sa fermeture tient encore received et mènerait une seconde fois à l'arène ; la page la refait à son
        // retour (Activity).
        return
      }
    } catch (e) {
      setAnswerError({ text: userMessage(e, unsure(e) ? UNSURE : 'L\'action n\'a pas abouti.'), unsure: unsure(e) })
    } finally {
      inflight.current = false
      setBusy(false)
      void reload()
    }
    void readBattles()
  }

  function openChallenge() {
    if (!full) setPicking(true)
  }

  function openReceived(b: Battle) {
    // Rang de sa ligne : la cible du focus à la fermeture si la ligne a disparu entre-temps (relue retirée, close ou acceptée).
    capture(true)
    listFocus.current ??= 0
    setAnswerError(undefined)
    setReceived(b)
  }

  function retryBattles() {
    listFocus.current = 'tab'
    setListFailed(false)
    void readBattles()
    // Sans joueur connu, la partie reste en échec : la session est relue avec les amis, en chargement jusque-là (le focus attend la lecture).
    if (me === null) {
      setMe(undefined)
      void readFriends()
    }
  }

  function retryFriends() {
    pickFocus.current = 'title'
    setFriendsFailed(false)
    void readFriends()
  }

  const ready = (list || listFailed) && (friends || friendsFailed)
  return (
    <div ref={root} data-ready={ready ? '' : undefined} className="space-y-6">
      <PageHeader ref={heading} title={entry.title} icon={entry.icon}>
        {list && (
          <HelpDialog>
            <BattleRules rules={list.rules} />
          </HelpDialog>
        )}
      </PageHeader>

      {/* Batailles à gauche, colonne de 372 px à droite dès 1180 px (M .lobby) ; dessous avant, dans l'ordre de la maquette au téléphone. */}
      <div className="grid items-start gap-6 min-[1180px]:grid-cols-[minmax(0,1fr)_372px]">
        <div className="min-w-0">
          {shown ? (
            <section className="card-frame panel space-y-3.5 max-md:px-3">
              <Tabs<Tab> label="Vues des batailles" tabs={TABS} value={tab} onChange={setTab}>
                <div ref={panel} className="pt-3.5">
                  <Battles battles={shown.list.battles} me={shown.me} tab={tab} questions={shown.list.rules.questions} onReceived={openReceived} />
                </div>
              </Tabs>
            </section>
          ) : listBad ? (
            <LoadError onRetry={retryBattles} text="Tes batailles n'ont pas pu être chargées." />
          ) : (
            <Loading label="Chargement des batailles" />
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-5">
          <section aria-labelledby={`${id}-quota`} className="card-frame panel">
            <div className="panel-h">
              <h2 id={`${id}-quota`}><Target />Défis du jour</h2>
              {quota && full && (
                <small className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <Clock aria-hidden="true" className="size-3.5 shrink-0" />
                  <span>{`Nouveaux défis à ${formatTime(quota.resets_at)}`}</span>
                </small>
              )}
            </div>
            {shown && quota && (
              <>
                {/* Un seul nœud de texte, lu d'un tenant ; le chiffre du jour en grand (::first-letter) tant qu'il n'a qu'un chiffre. */}
                <p className={`font-[family-name:var(--font-heading)] text-[15px] leading-none font-bold text-[var(--color-foreground)]/70 tabular-nums${quota.used < 10 ? ' first-letter:mr-1 first-letter:text-[40px] first-letter:font-extrabold first-letter:text-[var(--color-foreground)] max-md:first-letter:text-[34px]' : ''}`}>
                  {`${formatInt(quota.used)} / ${formatInt(quota.limit)} défis aujourd'hui`}
                </p>
                <div className="stock-segs mt-3" aria-hidden="true">
                  {Array.from({ length: quota.limit }, (_, i) => <span key={i} className={i < quota.used ? 'on' : undefined} />)}
                </div>
                <QuotaLeft quota={quota} id={`${id}-full`} className="mt-3 mb-3.5" />
              </>
            )}
            <button
              type="button"
              aria-haspopup="dialog"
              aria-disabled={full || undefined}
              aria-describedby={full ? `${id}-full` : undefined}
              onClick={openChallenge}
              className={`${lineBtn} w-full`}
            >
              <Swords aria-hidden="true" className="size-[18px] shrink-0" />
              Défier un ami
            </button>
            {/* Hors de la phrase ci-dessus, qui décrit « Défier un ami » : tout joueur sous le quota Pro. */}
            {list && quota && quota.limit < list.rules.quota_pro && (
              <button type="button" aria-haspopup="dialog" onClick={openShop} className={`${link} mt-1.5 gap-1 font-semibold`}>
                Voir l&apos;abonnement
                <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
              </button>
            )}
          </section>

          {list && (
            <section aria-labelledby={`${id}-rewards`} className="card-frame panel">
              <div className="panel-h">
                <h2 id={`${id}-rewards`}><Trophy />Récompenses</h2>
              </div>
              {/* Libellé à gauche, gains empilés à droite (M .gains), lus dans la config. */}
              <dl className="grid rounded-[14px] bg-[var(--color-surface-light)] px-3 py-1 text-sm">
                <div className="grid grid-cols-[72px_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5 py-2.5">
                  <dt className="text-[13px] text-[var(--color-foreground)]/70">Victoire</dt>
                  <dd><Amount n={list.rules.reward_win} plus /></dd>
                  <dd className="col-start-2 inline-flex items-center gap-1.5 font-[family-name:var(--font-heading)] font-bold">
                    <Castle aria-hidden="true" className="size-[18px] shrink-0 text-violet-300" />
                    {`+${formatInt(list.rules.guild_points_win)} points de guilde`}
                  </dd>
                </div>
                <div className="grid grid-cols-[72px_minmax(0,1fr)] items-center gap-x-3 border-t border-[var(--color-border)] py-2.5">
                  <dt className="text-[13px] text-[var(--color-foreground)]/70">Défaite</dt>
                  <dd><Amount n={list.rules.reward_loss} plus /></dd>
                </div>
              </dl>
            </section>
          )}
        </div>
      </div>

      {picking && (
        <ChallengeDialog
          onClose={() => setPicking(false)}
          titleRef={pickTitle}
          quota={quota}
          full={full}
          rules={list?.rules}
          friends={friends}
          friendsFailed={friendsFailed}
          onRetryFriends={retryFriends}
          openWith={openWith}
          chosen={chosen}
          onPick={setPick}
          busy={busy}
          error={error?.text}
          onSend={() => void challenge()}
        />
      )}
      {answering && (
        <ReceivedDialog
          battle={answering}
          rules={list?.rules}
          busy={busy}
          error={answerError?.text}
          onClose={() => setReceived(null)}
          onAnswer={(action) => void answer(answering, action)}
        />
      )}
    </div>
  )
}

// Contenu de l'onglet : En cours, la bataille où c'est à moi de jouer (la plus ancienne) mise en scène, puis les autres en lignes ;
// Terminées, les lignes avec leur issue. Le défi reçu ouvre son dialogue, les autres mènent à l'arène.
function Battles({ battles, me, tab, questions, onReceived }: {
  battles: Battle[]
  me: string
  tab: Tab
  questions: number
  onReceived: (b: Battle) => void
}) {
  const rows = battles.filter((b) => isOpen(b) === (tab === 'open'))
  const lead = tab === 'open'
    ? rows.filter((b) => myTurn(b, me)).sort((a, b) => Date.parse(a.updated_at) - Date.parse(b.updated_at))[0]
    : undefined
  const rest = rows.filter((b) => b !== lead)
  // card-frame gardé (contrat R§6.8, règle 1), son cadre effacé : le panneau encadre déjà.
  if (!rows.length) return <p tabIndex={-1} className="card-frame rounded-xl border-0 bg-transparent p-6 text-center text-sm outline-none">{EMPTY[tab]}</p>
  return (
    <div className="space-y-3">
      {lead && <Duel battle={lead} me={me} questions={questions} />}
      {rest.length > 0 && (
        <ul className="divide-y divide-[var(--color-border)]">
          {rest.map((b) => <Row key={b.id} battle={b} me={me} onReceived={onReceived} />)}
        </ul>
      )}
    </div>
  )
}

// Une ligne (M .list .row) : avatar (l'initiale : l'objet Battle n'a pas d'avatar), « Contre X », il y a…, échéance d'un défi, état.
// Le contrôle (lien ou bouton) est étiré sur toute la ligne ; l'avatar reste hors de son texte.
function Row({ battle: b, me, onReceived }: { battle: Battle; me: string; onReceived: (b: Battle) => void }) {
  const other = b.challenger_id === me ? b.opponent : b.challenger
  const state = battleLine(b, me)
  const end = ENDS[state as keyof typeof ENDS]
  const incoming = b.status === 'pending' && b.opponent_id === me
  const body = (
    <>
      <span className="min-w-0 flex-1 basis-40">
        <b className="block text-sm leading-tight font-semibold wrap-anywhere">{`Contre ${other.username}`}</b>
        <small className="mt-0.5 block text-[12.5px] text-[var(--color-foreground)]/70">
          <time dateTime={b.created_at}>{formatAgo(b.created_at)}</time>
        </small>
      </span>
      <span className="ml-auto flex max-w-full items-center gap-2 text-[13px]">
        {b.status === 'pending' && b.expires_at && (
          <span className="inline-flex shrink-0 items-center gap-1 font-[family-name:var(--font-heading)] font-bold">
            <Hourglass aria-hidden="true" className="size-3.5 text-amber-400" />
            <Countdown endAt={b.expires_at} />
          </span>
        )}
        {end ? (
          <Badge tone={end[0]}>
            {(() => { const Icon = end[1]; return <Icon aria-hidden="true" /> })()}
            {state}
          </Badge>
        ) : (
          <span className={`wrap-anywhere ${incoming || myTurn(b, me) ? 'font-semibold text-[var(--color-accent-light)]' : 'text-[var(--color-foreground)]/70'}`}>{state}</span>
        )}
        <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-[var(--color-foreground)]/60" />
      </span>
    </>
  )
  // card-frame de chaque bataille gardé sur son contrôle (a.card-frame vers l'arène, contrat R§6.8, règle 1), son cadre effacé : la
  // ligne se dessine comme M.
  const control = `card-frame ${stretched} flex min-h-11 min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 border-0 bg-transparent text-left`
  return (
    <li className="relative flex min-h-16 items-center gap-3 rounded-xl px-2 py-2.5 transition-colors hover:bg-[var(--color-surface-light)]">
      <Avatar url={null} name={other.username} size="md" />
      {incoming ? (
        <button type="button" data-row aria-haspopup="dialog" onClick={() => onReceived(b)} className={control}>{body}</button>
      ) : (
        <Link href={`/battle/${encodeURIComponent(b.id)}`} data-row className={control}>{body}</Link>
      )}
    </li>
  )
}

// Bataille où c'est à moi de jouer, mise en scène (M .duel) : badge, « Contre X », face-à-face, ce qui m'attend et l'action vers l'arène.
function Duel({ battle: b, me, questions }: { battle: Battle; me: string; questions: number }) {
  const id = useId()
  const other = (b.challenger_id === me ? b.opponent : b.challenger).username
  const state = battleLine(b, me)
  const g = b.game_state
  const pa = g?.phase === 'quiz' ? g.pendingAttack : null
  const card = pa ? g?.players[pa.attackerUserId]?.cards.find((c) => c.id === pa.attackCardId) : undefined
  const n = pa?.questions.length || questions
  return (
    // card-frame de la bataille gardé (contrat R§6.8, règle 1) : .duel, déclarée après, en dessine le cadre.
    <article aria-labelledby={id} className="card-frame duel">
      <div className="flex items-center gap-2.5">
        <Badge tone="solid">{state}</Badge>
        <h2 id={id} className="min-w-0 font-[family-name:var(--font-heading)] text-[15px] font-bold wrap-anywhere">{`Contre ${other}`}</h2>
        <time dateTime={b.created_at} className="ml-auto text-[12.5px] whitespace-nowrap text-[var(--color-foreground)]/60 max-md:hidden">{formatAgo(b.created_at)}</time>
      </div>
      <Versus battle={b} me={me} />
      <div className="flex items-center gap-[18px] border-t border-[var(--color-border)] pt-4 max-md:flex-col max-md:items-stretch max-md:gap-3 max-md:pt-3">
        <p className="min-w-0 flex-1 text-sm text-[var(--color-foreground)]/80 wrap-anywhere [&_b]:font-semibold [&_b]:text-[var(--color-foreground)]">
          {pa && card ? (
            <>
              {`${other} t'attaque avec `}<b>{pa.attackCardName}</b>{`\u00a0: ${formatInt(n)} questions sur son article. Chaque erreur te coûte `}
              <b className="whitespace-nowrap text-red-300">{`${card.atk % n ? 'environ ' : ''}${formatInt(Math.round(card.atk / n))}\u00a0PV`}</b>.
            </>
          ) : (
            `Choisis une carte pas encore utilisée\u00a0: ${other} répondra à ${formatInt(n)} questions sur son article.`
          )}
        </p>
        <Link href={`/battle/${encodeURIComponent(b.id)}`} data-row className={`${playSm} shrink-0 max-md:w-full`}>
          <Swords aria-hidden="true" className="size-5 shrink-0" />
          {pa ? 'Répondre' : 'Attaquer'}
        </Link>
      </div>
    </article>
  )
}
