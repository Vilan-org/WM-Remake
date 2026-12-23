'use client'

import { ArrowRight, CalendarDays, MessageCircle, Users } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useEffectEvent, useId, useRef, useState, useSyncExternalStore, type Ref } from 'react'
import { Thread } from '@/components/dms/Thread'
import { BoardView, useGuildBoard } from '@/components/guild/GuildBoard'
import { GuildHelp } from '@/components/guild/GuildHelp'
import { GuildMembers, InvitePanel, readMembers, WeekPanel } from '@/components/guild/GuildMembers'
import { NoGuild } from '@/components/guild/NoGuild'
import { GuildRules, HelpRules, JoinRules } from '@/components/guild/rules'
import { isGuildState, isNoGuild, keepOnly, membersLabel, type Guild, type GuildBoardData, type GuildState, type Member, type MemberPage } from '@/components/guild/types'
import { PageHeader } from '@/components/shell/PageHeader'
import { navEntry } from '@/components/shell/nav'
import { Avatar } from '@/components/ui/Avatar'
import { ChefPill } from '@/components/ui/Badge'
import { danger, ghost, link } from '@/components/ui/button'
import { GuildCrest } from '@/components/ui/GuildCrest'
import { HelpDialog } from '@/components/ui/HelpDialog'
import { LoadError } from '@/components/ui/LoadError'
import { Loading } from '@/components/ui/Loading'
import { Modal } from '@/components/ui/Modal'
import { split, stack } from '@/components/ui/panel'
import { Online } from '@/components/ui/PlayerName'
import { Stat } from '@/components/ui/Podium'
import { SeasonBadge } from '@/components/ui/SeasonBadge'
import { Tabs } from '@/components/ui/Tabs'
import { toast } from '@/components/ui/toast'
import { api, apiOnce, writeError } from '@/lib/api'
import { formatInt, formatMonthYear, ordinal, profileHref } from '@/lib/format'
import { unreadStore } from '@/lib/notifications'

const entry = navEntry('/guild')
// « Chat » gardé (J4, V10) : l'onglet est l'accueil de la guilde (M guilde) ; « Classement » gardé (J8).
const TABS = [{ id: 'chat', label: 'Chat' }, { id: 'help', label: 'Entraide' }, { id: 'members', label: 'Membres' }, { id: 'board', label: 'Classement' }] as const
type Tab = (typeof TABS)[number]['id']

// /guild : sans guilde (invitations, création, guildes de la semaine) ou membre (héros, onglets). Relue à chaque affichage et à chaque
// version de la cloche (une invitation ou une exclusion y arrive) ; l'état vient de /api/guilds, l'identité du joueur de son adhésion. Le
// classement de la semaine est lu une fois pour la page (héros, saison de l'en-tête, onglet Classement, guildes de la semaine) ; la page
// est prête quand la guilde et lui sont lus (ou en échec).
export function GuildClient() {
  const id = useId()
  const [state, setState] = useState<GuildState | null>(null)
  const [failed, setFailed] = useState(false)
  const [tab, setTab] = useState<Tab>('chat')
  const [leaving, setLeaving] = useState(false)
  const [busy, setBusy] = useState(false)
  const [leaveError, setLeaveError] = useState<string | null>(null)
  // Demandes d'entraide des autres membres, à la dernière lecture de l'entraide (compteur de l'onglet, M .tab .n).
  const [wishes, setWishes] = useState<number | null>(null)
  const board = useGuildBoard()
  const stateRef = useRef<GuildState | null>(null)
  const inflight = useRef(false)
  const keys = useRef(new Map<string, string>())
  // Générations : une lecture partie avant la dernière appliquée est jetée.
  const gen = useRef(0)
  const applied = useRef(0)
  // Cible du focus après le rendu qui suit : le h1 (départ, « Réessayer ») ou le nom de la guilde (rejoint, créée, chef nommé).
  const focusTo = useRef<'h1' | 'h2' | null>(null)
  const h1 = useRef<HTMLHeadingElement>(null)
  const h2 = useRef<HTMLHeadingElement>(null)
  const root = useRef<HTMLDivElement>(null)

  const apply = (r: GuildState) => {
    const prev = stateRef.current
    if (prev?.guild && !r.guild) {
      toast('Tu ne fais plus partie de cette guilde.')
      // Le bouton qui avait le focus disparaît avec la vue membre : le h1 le reprend (l'effet [state] vérifie que le focus est sur body).
      focusTo.current ??= 'h1'
    }
    // Compteur de l'entraide d'une autre guilde (ou d'aucune) : jamais affiché pour celle-ci (J12), relu avec son entraide.
    if (r.guild?.id !== prev?.guild?.id) setWishes(null)
    if (!r.guild) {
      // Plus de guilde : la clé et la modale d'un départ incertain ne valent plus pour la prochaine adhésion.
      keys.current.delete('leave')
      setLeaving(false)
      setLeaveError(null)
    }
    stateRef.current = r
    setState(r)
    setFailed(false)
  }
  // Un échec garde l'état affiché ; sans état, il montre « Réessayer ».
  const read = (): Promise<void> => {
    const g = ++gen.current
    return api<unknown>('/api/guilds').catch(() => null).then((r) => {
      if (g < applied.current) return
      applied.current = g
      if (isGuildState(r)) apply(r)
      else setFailed(true)
    })
  }
  const version = useSyncExternalStore(unreadStore().subscribe, unreadStore().getVersion, () => 0)
  const onShow = useEffectEvent(() => void read())
  useEffect(() => onShow(), [version])
  // Le classement de la semaine marque ma guilde (« Ta guilde », rang et points du héros) : relu quand elle change (rejointe, créée,
  // quittée, exclusion), pas à la première lecture, partie avec lui.
  const guildId = state ? state.guild?.id ?? null : undefined
  const ranked = useRef(guildId)
  const onGuild = useEffectEvent(() => {
    if (ranked.current !== undefined && ranked.current !== guildId) board.retry()
    ranked.current = guildId
  })
  useEffect(() => onGuild(), [guildId])

  useEffect(() => {
    const t = focusTo.current
    const el = t === 'h1' ? h1.current : t === 'h2' ? h2.current : null
    if (!el) return
    focusTo.current = null
    // Un focus posé ailleurs (cloche, lien) n'est pas volé : seul body signale un contrôle disparu.
    if (document.activeElement === document.body) el.focus()
  }, [state])

  // État rendu par une écriture (guilde rejointe, créée, quittée) : il prime sur toute lecture partie avant.
  const joined = (s: GuildState) => {
    applied.current = ++gen.current
    apply(s)
  }
  const retry = () => {
    focusTo.current = 'h1'
    setFailed(false)
    void read()
  }

  const focusTab = () => root.current?.querySelector<HTMLElement>('[role=tab][aria-selected=true]')?.focus()
  // Lien vers un onglet (« Classement des guildes », « Toutes les demandes ») : l'onglet choisi et focalisé, comme au clavier.
  const openTab = (t: Tab) => {
    setTab(t)
    root.current?.querySelectorAll<HTMLElement>('[role=tab]')[TABS.findIndex((x) => x.id === t)]?.focus()
  }
  const member = state?.guild && state.membership ? { guild: state.guild, membership: state.membership } : null
  const isLeader = member?.membership.role === 'leader'
  const blocked = isLeader && state!.member_count > 1
  // Sa ligne du classement de la semaine (rang réel, même au-delà du top), quand elle est de sa guilde actuelle.
  const row = board.data?.mine
  const mine = member && row && row.guild_id === member.guild.id ? row : undefined

  async function leave() {
    if (inflight.current || blocked) return
    inflight.current = true
    setBusy(true)
    setLeaveError(null)
    keepOnly(keys.current, 'leave')
    try {
      await apiOnce(keys.current, 'leave', '/api/guilds/leave', { method: 'POST' })
      toast('Tu as quitté la guilde.')
      // État sans guilde posé tout de suite, les lectures parties avant jetées : une relecture qui échoue ou se perd ne ramène ni la vue
      // membre, ni « Tu ne fais plus partie… » (l'état d'avant n'a plus de guilde). La relecture suivante complète les invitations.
      focusTo.current = 'h1'
      const gone: GuildState = { guild: null, membership: null, member_count: 0, invites: state?.invites ?? [] }
      // stateRef d'abord : apply() ne voit pas un retrait subi, le toast « Tu as quitté… » suffit.
      stateRef.current = gone
      joined(gone)
      setLeaving(false)
      await read()
    } catch (e) {
      if (isNoGuild(e)) return void read()
      setLeaveError(writeError(e))
      void read()
    } finally {
      inflight.current = false
      setBusy(false)
    }
  }

  const note = !member ? '' : blocked ? 'Transmets d\'abord ton rôle de chef à un membre.'
    : state!.member_count <= 1 ? 'Tu es le dernier membre\u00a0: la guilde sera dissoute.' : 'Tu pourras revenir sur une nouvelle invitation.'
  const lost = () => void read()

  return (
    <div ref={root} data-ready={failed || (state && (board.data || board.failed)) ? '' : undefined} className="space-y-6 max-md:space-y-4">
      <PageHeader ref={h1} title={entry.title} icon={entry.icon}>
        {state && (
          <div className="flex flex-wrap items-center gap-2 max-md:contents">
            {member && board.data && <span className="max-md:order-last max-md:basis-full"><SeasonBadge season={board.data.season} endsAt={board.data.week_end} /></span>}
            {/* Aide de l'onglet Entraide (M guilde--entraide--aide), de la guilde, ou de l'adhésion sans guilde. */}
            <HelpDialog title={member && tab === 'help' ? 'L\'entraide' : undefined}>
              {!member ? <JoinRules /> : tab === 'help' ? <HelpRules /> : <GuildRules row={mine || undefined} />}
            </HelpDialog>
          </div>
        )}
      </PageHeader>

      {!state ? (
        failed ? <LoadError onRetry={retry} /> : <Loading label="Chargement de la guilde" />
      ) : !member ? (
        <NoGuild invites={state.invites} onState={(s) => { focusTo.current = 'h2'; joined(s) }} onRead={read} board={board} />
      ) : (
        <>
          <Hero
            guild={member.guild}
            count={state.member_count}
            me={isLeader}
            row={mine || undefined}
            titleRef={h2}
            onBoard={() => openTab('board')}
          />

          <Tabs<Tab> label="Vues de la guilde" tabs={TABS} value={tab} onChange={setTab} counts={{ help: wishes ?? undefined, members: state.member_count }}>
            {tab === 'chat' && (
              <div className={split}>
                <div className={stack}>
                  <section aria-labelledby={`${id}-chat`} className="card-frame panel">
                    <div className="panel-h">
                      <h2 id={`${id}-chat`}><MessageCircle />Chat de la guilde</h2>
                      {/* M guilde : « 7 en ligne » ; rien à zéro ni sans la clé (aucune donnée inventée). */}
                      {state.online_count ? <small><Online>{`${formatInt(state.online_count)} en ligne`}</Online></small> : null}
                    </div>
                    <Thread channel={{ kind: 'guild', leaderId: member.guild.leader_id }} me={member.membership.user_id} onSent={() => {}} onSettled={() => {}} onGone={lost} />
                  </section>
                  <GuildHelp brief me={member.membership.user_id} onLost={lost} onTab={focusTab} onAll={() => openTab('help')} onHome={(h) => setWishes(h.wishlists.length)} />
                </div>
                <div className={stack}>
                  {state.week_members && (
                    <WeekPanel rows={state.week_members} me={member.membership.user_id} count={state.member_count} onAll={() => openTab('members')} />
                  )}
                  <InvitePanel me={member.membership.user_id} onLost={lost} />
                </div>
              </div>
            )}
            {tab === 'help' && <GuildHelp me={member.membership.user_id} onLost={lost} onTab={focusTab} onHome={(h) => setWishes(h.wishlists.length)} />}
            {tab === 'members' && (
              <GuildMembers
                me={member.membership.user_id}
                isLeader={isLeader}
                count={state.member_count}
                onLost={lost}
                onChanged={lost}
                onHeading={() => h2.current?.focus()}
                onTab={focusTab}
                onLeave={() => setLeaving(true)}
              />
            )}
            {tab === 'board' && <BoardView board={board} onTab={focusTab} />}
          </Tabs>

          {leaving && (
            <Modal onClose={() => { if (!inflight.current) setLeaving(false) }} labelledBy={`${id}-leave`} className="card-frame relative w-full max-w-md animate-fade-in-up space-y-4 p-6">
              <h2 id={`${id}-leave`} className="text-xl font-bold wrap-anywhere">{`Quitter ${member.guild.name}\u202f?`}</h2>
              <p id={`${id}-leave-note`} className="text-sm">{note}</p>
              {leaveError && <p role="alert" className="text-sm font-medium text-red-400">{leaveError}</p>}
              <div className="flex flex-wrap justify-end gap-3">
                <button type="button" aria-disabled={busy || undefined} onClick={() => { if (!busy) setLeaving(false) }} className={ghost}>Annuler</button>
                <button
                  type="button"
                  aria-disabled={busy || blocked || undefined}
                  aria-describedby={blocked ? `${id}-leave-note` : undefined}
                  onClick={() => void leave()}
                  className={danger}
                >
                  Quitter
                </button>
              </div>
            </Modal>
          )}
        </>
      )}
    </div>
  )
}

// Chef de la guilde, quand ce n'est pas le joueur : la première ligne des membres (le chef d'abord), relue à chaque affichage et à chaque
// changement de chef ; une lecture en échec ne le dit pas (aucun nom affirmé).
function useChef(leaderId: string | null, skip: boolean): Member | null {
  const [chef, setChef] = useState<Member | null>(null)
  useEffect(() => {
    if (!leaderId || skip) return
    let ignore = false
    void api<MemberPage | null>('/api/guilds/members?limit=1').then(readMembers, () => null).then((m) => {
      if (!ignore) setChef(m?.members.find((x) => x.user_id === leaderId) ?? null)
    })
    return () => { ignore = true }
  }, [leaderId, skip])
  return chef?.user_id === leaderId ? chef : null
}

// Héros de la guilde (M .g-hero) : blason, nom (cible du focus), description, chef (son avatar, 2480), membres, date de création ; rang et
// points de la semaine quand la guilde est classée (row : sa ligne du classement, sinon rien) ; « Classement des guildes » mène à
// l'onglet. La présence (« 7 en ligne », Task 26) est dans l'en-tête du chat, comme M.
function Hero({ guild, count, me, row, titleRef, onBoard }: {
  guild: Guild; count: number; me: boolean; row?: GuildBoardData['entries'][number]; titleRef: Ref<HTMLHeadingElement>; onBoard: () => void
}) {
  const id = useId()
  const chef = useChef(guild.leader_id, me)
  const meta = 'inline-flex items-center gap-2 [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-[var(--color-foreground)]/60 max-md:[&>svg]:hidden'
  return (
    <section aria-labelledby={`${id}-t`} className="card-frame panel grid items-center gap-x-6 gap-y-4 md:px-[22px] md:py-5 min-[1180px]:grid-cols-[minmax(0,1fr)_auto] max-md:gap-y-2.5">
      <div className="flex min-w-0 items-start gap-[18px] max-md:grid max-md:grid-cols-[40px_minmax(0,1fr)] max-md:items-center max-md:gap-x-3 max-md:gap-y-2">
        {/* Blason de 72 px, 40 au téléphone (! : GuildCrest pose sa taille en style). */}
        <span className="grid max-md:[&>*]:size-10! max-md:[&>*]:rounded-[13px]! max-md:[&_svg]:size-5"><GuildCrest name={guild.name} size={72} mine /></span>
        <div className="min-w-0 max-md:contents">
          <h2 ref={titleRef} id={`${id}-t`} tabIndex={-1} className="font-[family-name:var(--font-heading)] text-[26px] leading-tight font-extrabold outline-none wrap-anywhere max-md:text-xl">{guild.name}</h2>
          {guild.description && (
            <p className="mt-1.5 max-w-[560px] text-sm leading-normal whitespace-pre-wrap text-[var(--color-foreground)]/80 wrap-anywhere max-md:col-span-2 max-md:mt-0 max-md:text-[13.5px]">{guild.description}</p>
          )}
          <p className="mt-3 flex flex-wrap items-center gap-x-[18px] gap-y-1 text-[13px] text-[var(--color-foreground)]/70 max-md:col-span-2 max-md:mt-0 max-md:gap-x-3">
            {(me || chef) && (
              <span className={meta}>
                {me ? <b className="font-semibold text-[var(--color-foreground)]">Toi</b> : (
                  <>
                    <Avatar url={chef!.avatar_url} name={chef!.username} size="xs" />
                    <Link href={profileHref(chef!.username)} className="inline-flex min-h-11 items-center font-semibold text-[var(--color-foreground)] wrap-anywhere hover:underline">{chef!.username}</Link>
                  </>
                )}
                <ChefPill />
              </span>
            )}
            <span className={meta}><Users aria-hidden="true" />{membersLabel(count)}</span>
            {/* Au téléphone, le mois seul (M .g-meta .court). */}
            <span className={meta}><CalendarDays aria-hidden="true" /><span><span className="max-md:hidden">créée en </span>{formatMonthYear(guild.created_at)}</span></span>
          </p>
        </div>
      </div>
      {row && (
        // Tuiles basses au téléphone (M .g-score au téléphone).
        <div className="grid grid-cols-2 gap-2.5 max-md:gap-2 max-md:[&>p]:gap-0.5 max-md:[&>p]:px-2.5 max-md:[&>p]:py-[7px] max-md:[&_b]:text-xl max-md:[&_small]:text-[11.5px] min-[1180px]:grid-cols-[repeat(2,minmax(128px,auto))]">
          <Stat accent n={ordinal(row.rank, 'f')} label="au classement" />
          <Stat n={formatInt(row.total_score)} label="points cette semaine" />
        </div>
      )}
      <div className="flex justify-end border-t border-[var(--color-border)] pt-1.5 min-[1180px]:col-span-2">
        <button type="button" onClick={onBoard} className={`${link} gap-1`}>
          Classement des guildes
          <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
        </button>
      </div>
    </section>
  )
}
