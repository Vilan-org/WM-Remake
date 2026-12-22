'use client'

import { ArrowRight, Castle, Check, Mail, Plus, X } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { navEntry } from '@/components/shell/nav'
import { Avatar } from '@/components/ui/Avatar'
import { dangerLine, link, okLine, playSmOff } from '@/components/ui/button'
import { Empty } from '@/components/ui/Empty'
import { control, fieldHint } from '@/components/ui/field'
import { GuildCrest } from '@/components/ui/GuildCrest'
import { Loading } from '@/components/ui/Loading'
import { split, stack } from '@/components/ui/panel'
import { ReadError } from '@/components/ui/Section'
import { apiOnce, UNSURE, unsure, userMessage } from '@/lib/api'
import { formatAgo, formatInt, ordinal } from '@/lib/format'
import { BOARD_FAILED, EMPTY, GuildName, pts, rankClass, ROW, type Board } from './GuildBoard'
import { isGuildState, keepOnly, membersLabel, type GuildInvite, type GuildState } from './types'

const field = `${control} w-full py-2 read-only:opacity-80`
const counter = 'text-xs font-medium text-[var(--color-foreground)]/60 tabular-nums'
const Medal = navEntry('/leaderboard').icon

// Vue sans guilde (M guilde--sans-guilde) : invitations reçues (Rejoindre, Refuser ; avatar de l'invitant, membres et rang de la semaine
// de la guilde, 2480), formulaire de création, et les guildes de la semaine (board : le classement lu par la page). Une écriture à la fois
// (aria-disabled, jamais disabled) ; une issue incertaine garde sa clé (apiOnce) et relit la guilde (onRead). Un succès rend l'état tel
// quel (onState).
export function NoGuild({ invites, onState, onRead, board }: {
  invites: GuildInvite[]; onState: (s: GuildState) => void; onRead: () => Promise<void>; board: Board
}) {
  const id = useId()
  const keys = useRef(new Map<string, string>())
  const inflight = useRef(false)
  const [busy, setBusy] = useState(false)
  const [rowError, setRowError] = useState<{ guild: string; text: string } | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const list = useRef<HTMLUListElement>(null)
  const empty = useRef<HTMLParagraphElement>(null)
  // Rang de l'invitation refusée : le focus passe à « Rejoindre » de celle qui prend sa place, sinon à l'état vide.
  const refocus = useRef<number | null>(null)

  useEffect(() => {
    const i = refocus.current
    if (i === null) return
    refocus.current = null
    if (document.activeElement !== document.body) return
    const joins = list.current?.querySelectorAll<HTMLElement>('[data-join]')
    ;(joins?.[Math.min(i, joins.length - 1)] ?? empty.current)?.focus()
  }, [invites])

  async function write(intent: string, path: string, init: RequestInit, onFail: (text: string) => void, after?: () => void) {
    if (inflight.current) return
    inflight.current = true
    setBusy(true)
    setRowError(null)
    setFormError(null)
    keepOnly(keys.current, intent)
    try {
      const r = await apiOnce<unknown>(keys.current, intent, path, init)
      if (isGuildState(r)) onState(r)
      else await onRead()
      after?.()
    } catch (e) {
      onFail(unsure(e) ? UNSURE : userMessage(e, 'L\'action n\'a pas abouti.'))
      void onRead()
    } finally {
      inflight.current = false
      setBusy(false)
    }
  }

  const join = (g: GuildInvite) => write(`join:${g.guild_id}`, '/api/guilds/join', { method: 'POST', body: JSON.stringify({ guild_id: g.guild_id }) },
    (text) => setRowError({ guild: g.guild_id, text }))
  const decline = (g: GuildInvite, i: number) => write(`decline:${g.guild_id}`, `/api/guilds/invites/${g.guild_id}`, { method: 'DELETE' },
    (text) => setRowError({ guild: g.guild_id, text }), () => { refocus.current = i })

  function create(e: FormEvent) {
    e.preventDefault()
    const n = name.trim()
    if (!n) return
    const d = description.trim()
    // La clé suit le texte envoyé : un texte modifié après une issue incertaine est une autre intention.
    void write(`create:${n}\n${d}`, '/api/guilds', { method: 'POST', body: JSON.stringify({ name: n, ...(d && { description: d }) }) }, setFormError)
  }

  return (
    <div className={split}>
      <div className={stack}>
        <section aria-labelledby={`${id}-invites`} className="card-frame panel">
          <div className="panel-h">
            <h2 id={`${id}-invites`}><Mail />Invitations</h2>
            {invites.length > 0 && <small>{`${formatInt(invites.length)} en attente`}</small>}
          </div>
          {/* Paragraphe de l'app gardé (J4), absent de M. */}
          <div className="mb-3.5 space-y-0.5 text-sm">
            <p className="font-semibold">Tu n&apos;as pas encore de guilde.</p>
            <p className="text-[var(--color-foreground)]/70">Pour en rejoindre une, demande à un ami membre de t&apos;inviter.</p>
          </div>
          {invites.length ? (
            <ul ref={list} className="grid gap-2.5">
              {invites.map((g, i) => {
                const who = `${id}-guild-${g.guild_id}`
                return (
                  <li key={g.guild_id} className="flex flex-wrap items-center gap-3.5 rounded-2xl bg-[var(--color-surface-light)] p-3.5 max-md:p-3">
                    <GuildCrest name={g.guild_name} size={56} />
                    <div className="grid min-w-0 flex-1 gap-0.5 text-[13px] text-[var(--color-foreground)]/70">
                      <p id={who} className="font-[family-name:var(--font-heading)] text-base leading-tight font-bold text-[var(--color-foreground)] wrap-anywhere">{g.guild_name}</p>
                      <p className="flex min-w-0 items-center gap-1.5">
                        <Avatar url={g.inviter_avatar_url} name={g.inviter_username} size="xs" />
                        <span className="min-w-0 wrap-anywhere">{`Invitation de ${g.inviter_username} · `}<time dateTime={g.created_at}>{formatAgo(g.created_at)}</time></span>
                      </p>
                      {/* Le rang, si la guilde a marqué cette semaine (sinon rien : aucune donnée inventée). */}
                      <p>{membersLabel(g.member_count)}{g.rank !== null && ` · ${ordinal(g.rank, 'f')} cette semaine`}</p>
                    </div>
                    <div className="flex gap-2 max-md:w-full max-md:[&>*]:flex-1">
                      <button type="button" data-join="" aria-disabled={busy || undefined} aria-describedby={who} onClick={() => void join(g)} className={okLine}>
                        <Check aria-hidden="true" className="size-[18px] shrink-0" />
                        Rejoindre
                      </button>
                      <button type="button" aria-disabled={busy || undefined} aria-describedby={who} onClick={() => void decline(g, i)} className={dangerLine}>
                        <X aria-hidden="true" className="size-[18px] shrink-0" />
                        Refuser
                      </button>
                    </div>
                    {rowError?.guild === g.guild_id && <p role="alert" className="w-full text-sm font-medium text-red-400">{rowError.text}</p>}
                  </li>
                )
              })}
            </ul>
          ) : (
            <p ref={empty} tabIndex={-1} className="text-sm outline-none">Aucune invitation.</p>
          )}
        </section>

        <section aria-labelledby={`${id}-create`} className="card-frame panel">
          <div className="panel-h">
            <h2 id={`${id}-create`}><Plus />Créer une guilde</h2>
            <small>tu en seras le chef</small>
          </div>
          <form onSubmit={create} className="grid gap-3.5">
            <div className="grid gap-1.5">
              <div className="flex items-baseline justify-between gap-3">
                <label htmlFor={`${id}-name`} className="text-sm font-semibold">Nom de la guilde</label>
                <span id={`${id}-name-n`} className={counter}>{`${name.length} / 40`}</span>
              </div>
              <input id={`${id}-name`} value={name} maxLength={40} readOnly={busy} autoComplete="off" placeholder={'Par exemple\u00a0: Les Bibliophiles'} aria-describedby={`${id}-name-n`} onChange={(e) => setName(e.target.value)} className={field} />
            </div>
            <div className="grid gap-1.5">
              <div className="flex items-baseline justify-between gap-3">
                <label htmlFor={`${id}-desc`} className="text-sm font-semibold">Description (facultatif)</label>
                <span id={`${id}-desc-n`} className={counter}>{`${description.length} / 280`}</span>
              </div>
              <textarea id={`${id}-desc`} value={description} maxLength={280} rows={3} readOnly={busy} placeholder="Ce qui réunit ta guilde, quand ses membres jouent…" aria-describedby={`${id}-desc-n`} onChange={(e) => setDescription(e.target.value)} className={`${field} min-h-[88px]`} />
            </div>
            <p className={fieldHint}>{'Ensuite, invite tes amis\u00a0: une invitation ne peut aller qu\'à un ami.'}</p>
            <div className="flex justify-end">
              <button type="submit" aria-disabled={busy || !name.trim() || undefined} className={`${playSmOff} max-md:w-full`}>
                <Castle aria-hidden="true" className="size-5 shrink-0" />
                Créer la guilde
              </button>
            </div>
            {formError && <p role="alert" className="text-sm font-medium text-red-400">{formError}</p>}
          </form>
        </section>
      </div>

      <WeekGuilds board={board} />
    </div>
  )
}

// Guildes de la semaine (M .panel.cl) : les cinq premières du classement lu par la page, « Tout le classement » vers /leaderboard. Sans
// classement, « Réessayer » ; le focus va ensuite au titre du panneau.
function WeekGuilds({ board: { data, failed, retry } }: { board: Board }) {
  const id = useId()
  const title = useRef<HTMLHeadingElement>(null)
  const pending = useRef(false)
  useEffect(() => {
    if (!pending.current || (!data && !failed)) return
    pending.current = false
    if (document.activeElement === document.body) title.current?.focus()
  }, [data, failed])

  return (
    <section aria-labelledby={`${id}-t`} className="card-frame panel">
      <div className="panel-h">
        <h2 ref={title} id={`${id}-t`} tabIndex={-1} className="outline-none"><Medal />Guildes de la semaine</h2>
        {data && <small>{data.season}</small>}
      </div>
      {data ? (
        data.entries.length ? (
          <ol className="divide-y divide-[var(--color-border)]">
            {data.entries.slice(0, 5).map((e) => (
              <li key={e.guild_id} className={ROW}>
                <span className={rankClass(e.rank)}>{formatInt(e.rank)}</span>
                <span className="min-w-0 flex-1"><GuildName e={e} own={e.guild_id === data.user_guild_id} /></span>
                <span className="font-[family-name:var(--font-heading)] text-sm font-bold whitespace-nowrap tabular-nums">{pts(e.total_score)}</span>
              </li>
            ))}
          </ol>
        ) : <Empty title={EMPTY} />
      ) : failed ? (
        <ReadError onRetry={() => { pending.current = true; retry() }}>{BOARD_FAILED}</ReadError>
      ) : (
        <Loading label="Chargement du classement" />
      )}
      <Link href="/leaderboard" className={`${link} mt-1.5 gap-1`}>
        Tout le classement
        <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
      </Link>
    </section>
  )
}
