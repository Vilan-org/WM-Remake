'use client'

import { ArrowRight, Crown, LogOut, Send, TrendingUp, UserPlus, Users, UserX } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { Avatar } from '@/components/ui/Avatar'
import { ChefPill, SelfMark } from '@/components/ui/Badge'
import { danger, dangerLine, ghost, line, link, primary, quiet } from '@/components/ui/button'
import { DataTable, NUM_CELL, RANK_CELL, RANK_HEAD } from '@/components/ui/DataTable'
import { Loading } from '@/components/ui/Loading'
import { Modal } from '@/components/ui/Modal'
import { split, stack } from '@/components/ui/panel'
import { ProBadge } from '@/components/ui/ProBadge'
import { rule, RuleList } from '@/components/ui/RuleList'
import { ReadError } from '@/components/ui/Section'
import { toast } from '@/components/ui/toast'
import { api, apiOnce, UNSURE, unsure, userMessage } from '@/lib/api'
import { formatInt, formatShortDate, formatW, plural } from '@/lib/format'
import { acceptedFriends, type Friendship, type Player } from '@/lib/friends'
import { pts, ROW, rankClass } from './GuildBoard'
import { chefPowers, LEAVE } from './rules'
import { isNoGuild, keepOnly, membersLabel, type Member, type MemberPage, type WeekMember } from './types'

type Act = { kind: 'kick' | 'lead'; m: Member }

// Une page de GET /api/guilds/members lisible (onglet, modale d'invitation, chef du héros de /guild) ; sinon null.
export const readMembers = (r: MemberPage | null): MemberPage | null => (Array.isArray(r?.members) && typeof r.hasMore === 'boolean' ? r : null)
const fail = (e: unknown) => (unsure(e) ? UNSURE : userMessage(e, 'L\'action n\'a pas abouti.'))
// Le tableau se règle sur sa propre largeur (@container : une colonne au bureau étroit, deux dès 1 180 px, le téléphone) :
// - action de gestion d'une ligne (M .tbl .gerer) : icône et libellé sous 60rem, icône seule de 44 px dessous (libellé lu) ;
const manage = 'shrink-0 whitespace-nowrap @max-[60rem]:w-11 @max-[60rem]:justify-center @max-[60rem]:px-0'
// - colonnes des statistiques (victoires, W des enchères, karma) dès 40rem, 48rem avec la colonne « Gérer » du chef ; dessous,
//   victoires et W passent sous le pseudo.
const stat = (leader: boolean) => {
  const narrow = leader ? '@max-[48rem]:hidden' : '@max-[40rem]:hidden'
  return { headerClassName: `w-[92px] text-right ${narrow}`, cellClassName: `${NUM_CELL} ${narrow}` }
}
const wide = (leader: boolean) => (leader ? '@min-[48rem]:hidden' : '@min-[40rem]:hidden')
// Bilan de la semaine d'un membre (M .tbl .sub, « Cette semaine » : « 4 victoires · 160 W »).
const weekLine = (m: { wins: number; wb: number }) => `${formatInt(m.wins)} ${plural(m.wins, 'victoire')} · ${formatW(m.wb)}`

// Onglet « Membres » (M guilde--membres) : le tableau classé par points de la semaine (rang de wm.guild_week_members, égaux au même rang ;
// 50 par page, le chef d'abord côté serveur, les lignes lues rangées par points ; sans présence, Task 26) : avatar, PRO, victoires, W
// gagnés aux enchères, karma (dons faits) et points ; puis « Inviter un ami » et les rôles avec « Quitter la guilde » (onLeave : la modale
// de la page). Exclusion et transfert (chef seulement) confirmés en modale. isLeader : le rôle de l'adhésion lue par la page ; count : ses membres. onLost : un 404 « aucune guilde » (exclu
// entre-temps) ; onChanged : relire la guilde ; onHeading / onTab : cibles du focus.
export function GuildMembers({ me, isLeader, count, onLost, onChanged, onHeading, onTab, onLeave }: {
  me: string; isLeader: boolean; count: number; onLost: () => void; onChanged: () => void; onHeading: () => void; onTab: () => void; onLeave: () => void
}) {
  const id = useId()
  const [members, setMembers] = useState<Member[] | null>(null)
  const [hasMore, setHasMore] = useState(false)
  const [failed, setFailed] = useState(false)
  const [moreFailed, setMoreFailed] = useState(false)
  const [act, setAct] = useState<Act | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inflight = useRef(false)
  const keys = useRef(new Map<string, string>())
  const gen = useRef(0)
  // Lignes déjà lues côté serveur : le décalage de la page suivante, que l'exclusion d'un membre ne raccourcit pas.
  const offset = useRef(0)
  const list = useRef<HTMLDivElement>(null)
  // Cible du focus quand l'élément focalisé disparaît : rang de l'« Exclure » retiré, ou le titre de la guilde.
  const pending = useRef<number | 'heading' | 'tab' | null>(null)

  const load = (offset: number) => {
    const g = ++gen.current
    return api<MemberPage | null>(`/api/guilds/members?limit=50&offset=${offset}`).then(readMembers, (e) => {
      if (isNoGuild(e)) onLost()
      return null
    }).then((r) => (g === gen.current ? r : undefined))
  }
  function first() {
    void load(0).then((r) => {
      if (r === undefined) return
      if (r) {
        offset.current = r.members.length
        setMembers(r.members)
        setHasMore(r.hasMore)
      }
      setFailed(!r)
    })
  }
  function more() {
    setMoreFailed(false)
    void load(offset.current).then((r) => {
      if (r === undefined) return
      if (!r) return setMoreFailed(true)
      offset.current += r.members.length
      setMembers((m) => [...(m ?? []), ...r.members.filter((x) => !m?.some((y) => y.user_id === x.user_id))])
      setHasMore(r.hasMore)
    })
  }
  const onMount = useEffectEvent(first)
  useEffect(() => onMount(), [])
  function retry() {
    pending.current = 'tab'
    setFailed(false)
    first()
  }

  const refocus = useEffectEvent(() => {
    const p = pending.current
    if (p === null || (members === null && !failed)) return
    // Transfert : « Exclure » ne disparaît (le focus tombe sur body) qu'avec la relecture de la guilde, qui retire le rôle de chef.
    if (p === 'heading' && isLeader) return
    pending.current = null
    if (document.activeElement !== document.body) return
    if (p === 'tab') return onTab()
    const kicks = list.current?.querySelectorAll<HTMLElement>('[data-kick]')
    if (typeof p === 'number' && kicks?.length) return kicks[Math.min(p, kicks.length - 1)].focus()
    onHeading()
  })
  // isLeader : un « Nommer chef » réussi retire « Exclure » (le focus tombé sur body) quand la relecture de la guilde arrive.
  useEffect(() => refocus(), [members, failed, isLeader])

  // Lignes rangées par points (tri stable : à égalité, l'ordre du serveur) ; l'ordre du DOM, celui des « Exclure » (pending).
  const shown = members && [...members].sort((a, b) => a.rank - b.rank)
  const others = shown?.filter((m) => m.user_id !== me) ?? []
  const chef = members?.find((m) => m.role === 'leader')

  async function confirm() {
    if (!act || inflight.current) return
    const { kind, m } = act
    inflight.current = true
    setBusy(true)
    setError(null)
    keepOnly(keys.current, `${kind}:${m.user_id}`)
    try {
      await apiOnce(keys.current, `${kind}:${m.user_id}`, kind === 'kick' ? '/api/guilds/kick' : '/api/guilds/transfer-leadership',
        { method: 'POST', body: JSON.stringify({ user_id: m.user_id }) })
      toast(kind === 'kick' ? `${m.username} a été exclu de la guilde.` : `${m.username} est maintenant chef de la guilde.`)
      pending.current = kind === 'kick' ? Math.max(0, others.filter((o) => o.role !== 'leader').findIndex((o) => o.user_id === m.user_id)) : 'heading'
      setAct(null)
      setMembers((all) => (kind === 'kick'
        ? all?.filter((x) => x.user_id !== m.user_id)
        : all?.map((x): Member => ({ ...x, role: x.user_id === m.user_id ? 'leader' : 'member' })).sort((a, b) => +(b.role === 'leader') - +(a.role === 'leader'))) ?? null)
      onChanged()
    } catch (e) {
      if (isNoGuild(e)) return void onLost()
      setError(fail(e))
      first()
    } finally {
      inflight.current = false
      setBusy(false)
    }
  }
  const close = () => {
    if (inflight.current) return
    setAct(null)
    setError(null)
  }

  return (
    <div className={split}>
      <section aria-labelledby={`${id}-t`} className="card-frame panel">
        <div className="panel-h">
          <h2 id={`${id}-t`}><Users />Membres</h2>
          <small>{membersLabel(count)}<span className="max-md:hidden"> · classés par points de la semaine</span></small>
        </div>
        {shown ? (
          <div ref={list} className="@container space-y-3">
            <DataTable
              look="panel"
              caption="Membres de la guilde, classés par points de la semaine"
              rows={shown}
              rowKey={(m) => m.user_id}
              current={(m) => m.user_id === me}
              columns={[
                { key: 'rank', header: 'Rang', headerClassName: RANK_HEAD, cellClassName: RANK_CELL, cell: (m) => formatInt(m.rank) },
                {
                  key: 'member',
                  header: 'Membre',
                  cell: (m) => (
                    <span className="flex min-w-0 items-center gap-3">
                      <Avatar url={m.avatar_url} name={m.username} size="md" className="max-md:hidden" />
                      <span className="grid min-w-0">
                        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                          <Link id={`${id}-who-${m.user_id}`} href={`/profile/${encodeURIComponent(m.username)}`} className={`${link} min-w-0 font-semibold wrap-anywhere`}>{m.username}</Link>
                          {m.role === 'leader' && <ChefPill />}
                          {m.pro && <ProBadge />}
                          {m.user_id === me && <SelfMark label="Toi" />}
                        </span>
                        <small className="text-[12.5px] text-[var(--color-foreground)]/60">{`Membre depuis le ${formatShortDate(m.joined_at)}`}</small>
                        <small className={`text-[12.5px] text-[var(--color-foreground)]/60 ${wide(isLeader)}`}>{weekLine(m)}</small>
                      </span>
                    </span>
                  ),
                },
                { key: 'wins', header: 'Victoires', ...stat(isLeader), cell: (m) => formatInt(m.wins) },
                { key: 'wb', header: 'W enchères', ...stat(isLeader), cell: (m) => formatW(m.wb) },
                { key: 'karma', header: 'Karma', ...stat(isLeader), cell: (m) => formatInt(m.karma) },
                { key: 'points', header: 'Points', headerClassName: 'w-[76px] text-right md:w-24', cellClassName: `${NUM_CELL} font-extrabold`, cell: (m) => pts(m.points) },
                ...(isLeader ? [{
                  key: 'manage',
                  header: 'Gérer',
                  headerClassName: 'w-[108px] text-right @min-[60rem]:w-[290px]',
                  cellClassName: 'text-right',
                  cell: (m: Member) => m.user_id !== me && (
                    <span className="flex justify-end gap-1.5 max-md:gap-0.5">
                      <button type="button" aria-haspopup="dialog" aria-describedby={`${id}-who-${m.user_id}`} onClick={() => setAct({ kind: 'lead', m })} className={`${quiet} ${manage}`}>
                        <Crown aria-hidden="true" className="size-[18px] shrink-0 text-[var(--color-coin)]" />
                        <span className="@max-[60rem]:sr-only">Nommer chef</span>
                      </button>
                      <button type="button" data-kick="" aria-haspopup="dialog" aria-describedby={`${id}-who-${m.user_id}`} onClick={() => setAct({ kind: 'kick', m })} className={`${dangerLine} ${manage}`}>
                        <UserX aria-hidden="true" className="size-[18px] shrink-0" />
                        <span className="@max-[60rem]:sr-only">Exclure</span>
                      </button>
                    </span>
                  ),
                }] : []),
              ]}
            />
            {moreFailed && <ReadError onRetry={more}>Les membres n&apos;ont pas pu être chargés.</ReadError>}
            {hasMore && !moreFailed && <button type="button" onClick={more} className={ghost}>Charger la suite</button>}
          </div>
        ) : failed ? (
          <ReadError onRetry={retry}>Les membres n&apos;ont pas pu être chargés.</ReadError>
        ) : (
          <Loading label="Chargement des membres" />
        )}
      </section>

      <div className={stack}>
        <InvitePanel me={me} onLost={onLost} />
        <section aria-labelledby={`${id}-roles`} className="card-frame panel">
          <div className="panel-h">
            <h2 id={`${id}-roles`}><Crown />Rôles</h2>
          </div>
          <RuleList rules={[
            [Crown, 'coin', isLeader ? rule('Tu es chef.', chefPowers('Tu peux')) : rule(chef ? `${chef.username} est chef.` : 'Le chef.', chefPowers('Il peut'))],
            [LogOut, 'accent', rule('Partir.', LEAVE)],
          ]} />
          <button type="button" aria-haspopup="dialog" onClick={onLeave} className={`${dangerLine} mt-4 w-full`}>
            <LogOut aria-hidden="true" className="size-[18px] shrink-0" />
            Quitter la guilde
          </button>
        </section>
      </div>

      {act && (
        <Modal onClose={close} labelledBy={`${id}-act`} className="card-frame relative w-full max-w-md animate-fade-in-up space-y-4 p-6">
          <h2 id={`${id}-act`} className="text-xl font-bold wrap-anywhere">
            {act.kind === 'kick' ? `Exclure ${act.m.username} de la guilde\u202f?` : `Nommer ${act.m.username} chef de la guilde\u202f?`}
          </h2>
          <p className="text-sm">{act.kind === 'kick' ? 'Il ne pourra revenir que sur une nouvelle invitation.' : 'Tu deviendras simple membre.'}</p>
          {error && <p role="alert" className="text-sm font-medium text-red-400">{error}</p>}
          <div className="flex flex-wrap justify-end gap-3">
            <button type="button" aria-disabled={busy || undefined} onClick={close} className={ghost}>Annuler</button>
            <button type="button" aria-disabled={busy || undefined} onClick={() => void confirm()} className={act.kind === 'kick' ? danger : primary}>
              {act.kind === 'kick' ? 'Exclure' : 'Nommer chef'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}

// « Cette semaine » de l'accueil (M guilde : « points des membres ») : les cinq meilleurs de la semaine et sa propre ligne (week_members de
// GET /api/guilds, 2480), son rang, avatar, pseudo, « Chef », PRO, bilan et points ; la sienne hors des cinq premiers séparée (M : « … ») ;
// « Les N membres » ouvre l'onglet Membres (onAll). Sans point dans la guilde : la phrase seule.
export function WeekPanel({ rows, me, count, onAll }: { rows: WeekMember[]; me: string; count: number; onAll: () => void }) {
  const id = useId()
  return (
    <section aria-labelledby={`${id}-t`} className="card-frame panel">
      <div className="panel-h">
        <h2 id={`${id}-t`}><TrendingUp />Cette semaine</h2>
        <small>points des membres</small>
      </div>
      {rows.some((r) => r.points > 0) ? (
        <ol className="grid">
          {rows.map((r, i) => {
            const own = r.user_id === me
            return (
              <li
                key={r.user_id}
                aria-current={own || undefined}
                className={`${ROW} rounded-xl${own ? ' bg-[var(--color-accent)]/8' : ''}${i >= 5 ? ' mt-2 border-t border-dashed border-[var(--color-border)]' : ''}`}
              >
                <span className={rankClass(r.rank)}>{formatInt(r.rank)}</span>
                <Avatar url={r.avatar_url} name={r.username} size="md" />
                <span className="grid min-w-0 flex-1">
                  <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                    <Link href={`/profile/${encodeURIComponent(r.username)}`} className={`${link} min-w-0 font-semibold wrap-anywhere`}>{r.username}</Link>
                    {r.role === 'leader' && <ChefPill />}
                    {r.pro && <ProBadge />}
                    {own && <SelfMark label="Toi" />}
                  </span>
                  <small className="text-[12.5px] text-[var(--color-foreground)]/70">{weekLine(r)}</small>
                </span>
                <b className="shrink-0 font-[family-name:var(--font-heading)] text-sm font-extrabold tabular-nums">{pts(r.points)}</b>
              </li>
            )
          })}
        </ol>
      ) : (
        <p className="text-[13px] text-[var(--color-foreground)]/70">Aucun point cette semaine.</p>
      )}
      <button type="button" onClick={onAll} className={`${link} mt-1.5 gap-1`}>
        {count > 1 ? `Les ${membersLabel(count)}` : 'Les membres'}
        <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
      </button>
    </section>
  )
}

// « Inviter un ami » (M .panel « Inviter un ami ») : la règle, le bouton de la modale gardée (V10) et le chemin vers /friends. Accueil et
// onglet Membres de /guild.
export function InvitePanel({ me, onLost }: { me: string; onLost: () => void }) {
  const id = useId()
  const [open, setOpen] = useState(false)
  return (
    <section aria-labelledby={`${id}-t`} className="card-frame panel">
      <div className="panel-h">
        <h2 id={`${id}-t`}><UserPlus />Inviter un ami</h2>
      </div>
      <p className="text-[13px] text-[var(--color-foreground)]/70">Seuls tes amis peuvent être invités.</p>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className={`${line} mt-3.5 w-full`}>
        <Send aria-hidden="true" className="size-[18px] shrink-0" />
        Inviter un ami
      </button>
      <Link href="/friends" className={`${link} mt-1.5 gap-1`}>
        Ajouter un ami
        <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
      </Link>
      {open && <InviteDialog me={me} onClose={() => setOpen(false)} onLost={onLost} />}
    </section>
  )
}

// « Inviter un ami » : les amis acceptés qui ne sont pas dans la première page des membres (le chef d'abord), lus à l'ouverture.
function InviteDialog({ me, onClose, onLost }: { me: string; onClose: () => void; onLost: () => void }) {
  const id = useId()
  const [rows, setRows] = useState<Player[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [invited, setInvited] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inflight = useRef(false)
  const keys = useRef(new Map<string, string>())

  function read() {
    let lost = false
    void Promise.all([
      api<{ friendships: Friendship<Player>[] } | null>('/api/friends').catch(() => null),
      api<MemberPage | null>('/api/guilds/members').then(readMembers, (e) => {
        lost = isNoGuild(e)
        return null
      }),
    ]).then(([r, m]) => {
      if (lost) {
        onClose()
        return onLost()
      }
      if (!Array.isArray(r?.friendships) || !m) return setFailed(true)
      setRows(acceptedFriends(r.friendships, me).filter((f) => !m.members.some((x) => x.user_id === f.id)))
      setFailed(false)
    })
  }
  const onMount = useEffectEvent(read)
  useEffect(() => onMount(), [])

  async function send(f: Player) {
    if (inflight.current) return
    inflight.current = true
    setBusy(true)
    setError(null)
    try {
      await apiOnce(keys.current, `invite:${f.id}`, '/api/guilds/invite', { method: 'POST', body: JSON.stringify({ user_id: f.id }) })
      toast(`Invitation envoyée à ${f.username}.`)
      setInvited((l) => [...l, f.id])
    } catch (e) {
      if (isNoGuild(e)) {
        onClose()
        return void onLost()
      }
      setError(fail(e))
    } finally {
      inflight.current = false
      setBusy(false)
    }
  }

  return (
    <Modal onClose={onClose} labelledBy={`${id}-title`} className="card-frame relative w-full max-w-md max-h-[90vh] animate-fade-in-up space-y-4 overflow-y-auto p-6">
      <h2 id={`${id}-title`} className="text-xl font-bold">Inviter un ami</h2>
      {rows ? (
        rows.length ? (
          <ul className="divide-y divide-[var(--color-border)]">
            {rows.map((f) => {
              const who = `${id}-who-${f.id}`
              return (
                <li key={f.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1">
                  <span id={who} className="min-w-0 font-medium wrap-anywhere">{f.username}</span>
                  {invited.includes(f.id) ? (
                    <span className="text-sm text-[var(--color-foreground)]/70">Invité</span>
                  ) : (
                    <button type="button" aria-disabled={busy || undefined} aria-describedby={who} onClick={() => void send(f)} className={primary}>Inviter</button>
                  )}
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="text-sm">Aucun ami à inviter.</p>
        )
      ) : failed ? (
        <ReadError onRetry={() => { setFailed(false); read() }}>Tes amis n&apos;ont pas pu être chargés.</ReadError>
      ) : (
        <Loading label="Chargement des amis" />
      )}
      {error && <p role="alert" className="text-sm font-medium text-red-400">{error}</p>}
      <div className="flex justify-end">
        <button type="button" onClick={onClose} className={ghost}>Fermer</button>
      </div>
    </Modal>
  )
}
