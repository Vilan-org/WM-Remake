'use client'

import { ArrowRight, CalendarDays, Castle, Crown, TrendingUp } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { Badge, SelfMark } from '@/components/ui/Badge'
import { line, link } from '@/components/ui/button'
import { DataTable, NUM_CELL, RANK_CELL, RANK_HEAD, RANK_TEXT } from '@/components/ui/DataTable'
import { Empty } from '@/components/ui/Empty'
import { GuildCrest } from '@/components/ui/GuildCrest'
import { Loading } from '@/components/ui/Loading'
import { Place, Podium, Stat } from '@/components/ui/Podium'
import { ReadError } from '@/components/ui/Section'
import { api } from '@/lib/api'
import { formatInt, formatW, formatWeek, ordinal, plural } from '@/lib/format'
import { membersLabel, type GuildBoardData } from './types'

const MAX_TIMEOUT = 2_147_483_647
const MIN_WAIT = 5_000
const readable = (r: GuildBoardData | null): GuildBoardData | null => {
  const m = r?.mine
  return Array.isArray(r?.entries) && typeof r.week_end === 'string' && typeof r.season === 'string'
    && (m === null || (!!m && [m.rank, m.my_score, m.my_wins, m.my_wb].every((n) => typeof n === 'number') && 'ahead' in m)) ? r : null
}
const hide = 'hidden sm:table-cell'
export const pts = (n: number) => `${formatInt(n)}\u202fpts`
export const EMPTY = 'Aucune guilde classée cette semaine.'
// Ligne d'un classement en liste (M .cl .row) et son rang, le 1er en pièce (M .rank.or) : guildes de la semaine sans guilde, entraide.
export const ROW = 'flex min-h-14 items-center gap-3 px-1 py-2'
export const rankClass = (rank: number) => `w-7 shrink-0 ${RANK_TEXT} ${rank === 1 ? 'text-[var(--color-coin)]' : 'text-[var(--color-foreground)]/70'}`
export const BOARD_FAILED = 'Le classement n\'a pas pu être chargé.'
type Entry = GuildBoardData['entries'][number]

// Lecture du classement des guildes de la semaine, partagée par /guild (héros, saison de l'en-tête, onglet, guildes de la semaine sans
// guilde) et /leaderboard. Relu après reset_in_ms, au plus une fois par 5 s : à la bascule du lundi le serveur peut encore rendre 0 (G11).
// Un échec garde le classement lu et réessaie dans 5 s ; sans classement, `failed` et `retry`.
export type Board = { data: GuildBoardData | null; failed: boolean; retry: () => void }
export function useGuildBoard(onData?: (d: GuildBoardData) => void): Board {
  const [data, setData] = useState<GuildBoardData | null>(null)
  const [failed, setFailed] = useState(false)
  // Prochaine relecture ; un objet neuf à chaque lecture finie (même délai : le minuteur repart).
  const [next, setNext] = useState<{ ms: number } | null>(null)
  const shown = useRef(false)
  const gen = useRef(0)

  const read = () => {
    const g = ++gen.current
    return api<GuildBoardData | null>('/api/guilds/leaderboard').then(readable, () => null).then((r) => {
      if (g !== gen.current) return
      if (r) {
        shown.current = true
        setData(r)
        onData?.(r)
      }
      setFailed(!r)
      if (r || shown.current) setNext({ ms: Math.min(Math.max(r?.reset_in_ms ?? 0, MIN_WAIT), MAX_TIMEOUT) })
    })
  }
  const onMount = useEffectEvent(() => void read())
  useEffect(() => onMount(), [])
  const onTimer = useEffectEvent(() => void read())
  useEffect(() => {
    if (!next) return
    const t = setTimeout(onTimer, next.ms)
    return () => clearTimeout(t)
  }, [next])

  return { data, failed, retry: () => { setFailed(false); void read() } }
}

// Classement des guildes de la semaine, lu ici : /leaderboard en entier (`full` : podium, table, « Ta guilde » ; la saison va dans
// l'en-tête de la page par onData).
export function GuildBoard({ onTab, full = false, onData }: { onTab?: () => void; full?: boolean; onData?: (d: GuildBoardData) => void } = {}) {
  return <BoardView board={useGuildBoard(onData)} onTab={onTab} full={full} />
}

// Le classement lu par l'appelant : table seule (onglet de /guild, la saison dans l'en-tête de la page), ou entier (`full`). Table
// partagée (M .list : blason, membres en sous-titre, « Ta guilde » sur sa ligne, ajoutée en dernière ligne avec son rang quand elle est
// au-delà du top). Sans classement, « Réessayer » (onTab : le focus y retourne, quand la page a un onglet).
export function BoardView({ board: { data, failed, retry }, onTab, full = false }: { board: Board; onTab?: () => void; full?: boolean }) {
  const id = useId()
  const pending = useRef(false)

  useEffect(() => {
    if (!pending.current || (!data && !failed)) return
    pending.current = false
    if (document.activeElement === document.body) onTab?.()
  }, [data, failed, onTab])

  if (!data) {
    return failed ? (
      <ReadError onRetry={() => {
        pending.current = true
        retry()
      }}>
        {BOARD_FAILED}
      </ReadError>
    ) : (
      <Loading label="Chargement du classement" />
    )
  }
  const { entries, season, week_start: start, week_end: end, user_guild_id: mine, mine: row } = data
  // Sa ligne au-delà du top, en fin de table ; pas une guilde qui vient d'y entrer (entries vient du cache, 60 s ; mine est frais).
  const beyond = row && !entries.some((e) => e.guild_id === row.guild_id) && row.rank >= (entries.at(-1)?.rank ?? 0)
  const table = (
    <DataTable
      look="list"
      caption={`Classement des guildes, saison ${season}`}
      rows={beyond ? [...entries, row] : entries}
      rowKey={(e) => e.guild_id}
      current={(e) => e.guild_id === mine}
      columns={[
        { key: 'rank', header: 'Rang', headerClassName: RANK_HEAD, cellClassName: RANK_CELL, cell: (e) => formatInt(e.rank) },
        { key: 'guild', header: 'Guilde', cell: (e) => <GuildName e={e} own={e.guild_id === mine} /> },
        { key: 'battles', header: 'Batailles', headerClassName: `${hide} w-24 text-right`, cellClassName: `${hide} ${NUM_CELL} font-semibold text-[var(--color-foreground)]/80`, cell: (e) => formatInt(e.score_battles) },
        { key: 'wb', header: 'Enchères', headerClassName: `${hide} w-24 text-right`, cellClassName: `${hide} ${NUM_CELL} font-semibold text-[var(--color-foreground)]/80`, cell: (e) => formatInt(e.score_wb) },
        { key: 'total', header: 'Total', headerClassName: 'w-20 text-right sm:w-24', cellClassName: `${NUM_CELL} font-extrabold`, cell: (e) => formatInt(e.total_score) },
      ]}
    />
  )
  const empty = <div className="card-frame"><Empty title={EMPTY} /></div>

  if (!full) return entries.length ? table : empty

  // Ta guilde (rang réel, « ta part ») et celle de devant, lues hors cache, même au-delà du top.
  return (
    <div className="grid items-start gap-5 max-md:gap-4 min-[1180px]:grid-cols-[minmax(0,1fr)_372px]">
      <section aria-labelledby={`${id}-mine`} className="card-frame panel min-[1180px]:col-start-2 min-[1180px]:row-start-1">
        <div className="panel-h">
          <h2 id={`${id}-mine`}><Castle />Ta guilde</h2>
          {mine && (
            <Link href="/guild" className={`${link} -my-1.5 gap-1`}>
              Voir<span className="sr-only"> ta guilde</span>
              <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
            </Link>
          )}
        </div>
        {!mine ? (
          <>
            <p className="text-sm text-[var(--color-foreground)]/80">Tu n&apos;as pas encore de guilde.</p>
            <Link href="/guild" className={`${line} mt-3.5 w-full`}>Rejoindre ou créer une guilde</Link>
          </>
        ) : !row ? (
          // Sans point cette semaine : non classée.
          <p className="text-sm text-[var(--color-foreground)]/80">Ta guilde n&apos;est pas dans ce classement cette semaine.</p>
        ) : (
          <>
            <Place portrait={<GuildCrest name={row.guild_name} size={56} mine />} place={ordinal(row.rank, 'f')}>{row.guild_name}</Place>
            <div className="mt-3.5 grid grid-cols-2 gap-2.5">
              <Stat n={formatInt(row.total_score)} label="points de la guilde" />
              <Stat n={formatInt(row.my_score)} label="ta part" />
            </div>
            <p className="mt-3 flex gap-2 text-[13px] text-[var(--color-foreground)]/70">
              <TrendingUp aria-hidden="true" className="mt-px size-4 shrink-0 text-[var(--color-accent)]" />
              <span className="min-w-0 wrap-anywhere">
                {`Ta part\u00a0: ${formatInt(row.my_wins)} ${plural(row.my_wins, 'victoire')} et ${formatW(row.my_wb)} ${plural(row.my_wb, 'gagné')} aux enchères. `}
                {row.ahead ? (
                  // Passer, c'est dépasser : à l'écart exact, les deux guildes seraient à égalité (points entiers).
                  <>Il manque <b className="font-semibold text-[var(--color-foreground)]">{pts(row.ahead.total_score - row.total_score + 1)}</b> pour passer {row.ahead.guild_name}.</>
                ) : 'Ta guilde mène la semaine.'}
              </span>
            </p>
          </>
        )}
      </section>
      {entries.length ? (
        <>
          <section aria-labelledby={`${id}-pod`} className="card-frame panel min-[1180px]:col-start-1 min-[1180px]:row-start-1">
            <div className="panel-h max-md:flex-wrap max-md:gap-y-0.5">
              <h2 id={`${id}-pod`}><Crown />Podium de la semaine</h2>
              <small className="inline-flex items-center gap-1.5 max-md:basis-full">
                <CalendarDays aria-hidden="true" className="size-3.5 shrink-0" />
                {formatWeek(start, end)}
              </small>
            </div>
            <Podium
              g="f"
              steps={entries.slice(0, 3).map((e) => ({
                id: e.guild_id,
                rank: e.rank,
                name: e.guild_name,
                strong: pts(e.total_score),
                small: membersLabel(e.member_count),
                portrait: <GuildCrest name={e.guild_name} size={96} mine={e.guild_id === mine} />,
                // Seule sa guilde mène quelque part (M) : la fiche d'une autre guilde n'existe pas.
                href: e.guild_id === mine ? '/guild' : undefined,
                badge: e.guild_id === mine ? <Badge tone="solid">Ta guilde</Badge> : undefined,
              }))}
            />
          </section>
          <div className="min-w-0 min-[1180px]:col-start-1">{table}</div>
        </>
      ) : (
        <div className="min-[1180px]:col-start-1 min-[1180px]:row-start-1">{empty}</div>
      )}
    </div>
  )
}

// Nom d'une guilde dans la table et dans les guildes de la semaine sans guilde : blason, nom (texte libre), membres en sous-titre ; la
// sienne : « Ta guilde » à l'œil, « (ta guilde) » à l'oreille.
export function GuildName({ e, own }: { e: Entry; own: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      <GuildCrest name={e.guild_name} size={36} mine={own} />
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
          <b className="font-semibold wrap-anywhere">{e.guild_name}</b>
          {own && <SelfMark label="Ta guilde" />}
        </span>
        <small className="block text-[12.5px] text-[var(--color-foreground)]/70">{membersLabel(e.member_count)}</small>
      </span>
    </span>
  )
}
