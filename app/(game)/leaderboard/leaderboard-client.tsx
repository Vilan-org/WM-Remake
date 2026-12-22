'use client'

import { BookOpen, Castle, Clock, Crown, Swords, User } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { GuildBoard } from '@/components/guild/GuildBoard'
import { guildScale, useGuildPoints } from '@/components/guild/rules'
import type { GuildBoardData } from '@/components/guild/types'
import { PageHeader } from '@/components/shell/PageHeader'
import { navEntry } from '@/components/shell/nav'
import { useShop } from '@/components/shop/ShopProvider'
import { Avatar } from '@/components/ui/Avatar'
import { SelfMark } from '@/components/ui/Badge'
import { line, link, pressed } from '@/components/ui/button'
import { DataTable, NUM_CELL, RANK_CELL, RANK_HEAD } from '@/components/ui/DataTable'
import { Empty } from '@/components/ui/Empty'
import { HelpDialog } from '@/components/ui/HelpDialog'
import { Loading } from '@/components/ui/Loading'
import { Place, Podium, Stat } from '@/components/ui/Podium'
import { ProBadge } from '@/components/ui/ProBadge'
import { rule, RuleList } from '@/components/ui/RuleList'
import { SeasonBadge } from '@/components/ui/SeasonBadge'
import { ReadError } from '@/components/ui/Section'
import { Tabs } from '@/components/ui/Tabs'
import { formatInt, ordinal, plural } from '@/lib/format'
import { readBoard, type PlayerBoard } from '@/lib/reads'
import { createBrowserSupabase } from '@/lib/supabase/browser'

const entry = navEntry('/leaderboard')
type Tab = 'players' | 'guilds'
const TABS: readonly { id: Tab; label: string }[] = [{ id: 'players', label: 'Joueurs' }, { id: 'guilds', label: 'Guildes' }]
// Critère : clé, bascule, en-tête de colonne, unité (au singulier).
const BOARDS = [['battles', 'Victoires', 'Victoires', 'victoire'], ['collection', 'Collection', 'Cartes', 'carte'], ['legendary', 'Légendaires', 'Légendaires', 'légendaire']] as const
const PERIODS = [['week', 'Cette semaine'], ['all', 'Depuis toujours']] as const
type Board = (typeof BOARDS)[number][0]
type Period = (typeof PERIODS)[number][0]

const profile = (u: string) => `/profile/${encodeURIComponent(u)}`

// /leaderboard : joueurs (critère × période, relus à chaque critère ; `me` est exact, les entrées peuvent être en cache) et guildes.
// Aucun poll. La réponse d'un critère quitté est jetée (génération). Au dessin de M (classement) : « Ta position », podium, table
// complète (rangs 1 à 100 : le podium les reprend, la table reste entière) ; « Ta position » d'abord dans le DOM (téléphone), à droite
// dès 1 180 px.
export function LeaderboardClient() {
  const id = useId()
  const [tab, setTab] = useState<Tab>('players')
  const [board, setBoard] = useState<Board>('battles')
  const [period, setPeriod] = useState<Period>('week')
  const [data, setData] = useState<PlayerBoard | null>(null)
  const [failed, setFailed] = useState(false)
  const [meId, setMeId] = useState<string | null>(null)
  // Saison des guildes, lue par GuildBoard : sa pastille va dans l'en-tête de la page (M).
  const [season, setSeason] = useState<GuildBoardData | null>(null)
  const nav = useShop().state?.nav
  const gen = useRef(0)
  const pending = useRef(false)
  const h1 = useRef<HTMLHeadingElement>(null)
  const caption = useRef<HTMLTableCaptionElement>(null)
  const root = useRef<HTMLDivElement>(null)

  const read = (b: Board, p: Period) => {
    const g = ++gen.current
    return readBoard(b, p).then((r) => {
      if (g !== gen.current) return
      setData(r)
      setFailed(!r)
    })
  }
  const onRead = useEffectEvent(() => {
    void read(board, period)
    void createBrowserSupabase().auth.getSession().then(({ data: s }) => setMeId(s.session?.user.id ?? null), () => setMeId(null))
  })
  useEffect(() => { if (tab === 'players') onRead() }, [tab, board, period])

  useEffect(() => {
    if (!pending.current || (!data && !failed)) return
    pending.current = false
    ;(caption.current ?? h1.current)?.focus()
  }, [data, failed])

  const choose = (b: Board, p: Period) => {
    setBoard(b)
    setPeriod(p)
    setData(null)
    setFailed(false)
  }
  const focusTab = () => root.current?.querySelector<HTMLElement>('[role=tab][aria-selected=true]')?.focus()
  const [, boardLabel, column, unitOne] = BOARDS.find((x) => x[0] === board)!
  const periodLabel = PERIODS.find((x) => x[0] === period)![1]
  const unit = (n: number) => plural(n, unitOne)

  return (
    <div ref={root} data-ready={tab === 'guilds' || data || failed ? '' : undefined} className="space-y-6 max-md:space-y-4">
      <PageHeader ref={h1} title={entry.title} icon={entry.icon}>
        <div className="flex flex-wrap items-center gap-2">
          {tab === 'guilds' && season && <SeasonBadge season={season.season} endsAt={season.week_end} />}
          <HelpDialog title={tab === 'guilds' ? 'Barème de la semaine' : undefined}>
            {tab === 'guilds' ? <GuildScale /> : <PlayerRules />}
          </HelpDialog>
        </div>
      </PageHeader>
      <Tabs<Tab> label="Vues du classement" tabs={TABS} value={tab} onChange={setTab}>
        <div className="space-y-4">
          {tab === 'guilds' ? <GuildBoard full onTab={focusTab} onData={setSeason} /> : (
            <>
              <div className="flex flex-wrap gap-x-6 gap-y-2">
                <div role="group" aria-label="Classer par" className="flex flex-wrap gap-2">
                  {BOARDS.map(([b, label]) => (
                    <button key={b} type="button" aria-pressed={board === b} onClick={() => choose(b, period)} className={`${line} ${pressed}`}>{label}</button>
                  ))}
                </div>
                <div role="group" aria-label="Période" className="flex flex-wrap gap-2">
                  {PERIODS.map(([p, label]) => (
                    <button key={p} type="button" aria-pressed={period === p} onClick={() => choose(board, p)} className={`${line} ${pressed}`}>{label}</button>
                  ))}
                </div>
              </div>
              {!data ? (
                failed ? (
                  <ReadError onRetry={() => { pending.current = true; setFailed(false); void read(board, period) }}>
                    Le classement n&apos;a pas pu être chargé.
                  </ReadError>
                ) : <Loading label="Chargement du classement" />
              ) : (
                <div className="grid items-start gap-5 max-md:gap-4 min-[1180px]:grid-cols-[minmax(0,1fr)_372px]">
                  <section aria-labelledby={`${id}-me`} className="card-frame panel min-[1180px]:col-start-2 min-[1180px]:row-start-1">
                    <div className="panel-h">
                      <h2 id={`${id}-me`}><User />Ta position</h2>
                    </div>
                    {/* Texte de l'app gardé (J4) sous la place en grand ; la valeur, avec son unité et sa période, en chiffre. */}
                    <Place portrait={nav && <Avatar url={nav.avatar_url} name={nav.username} size="ml" />} place={data.me ? ordinal(data.me.rank) : undefined}>
                      {data.me ? `Ton rang\u00a0: ${formatInt(data.me.rank)} (${formatInt(data.me.value)})` : 'Tu n\'es pas encore classé.'}
                    </Place>
                    {data.me && (
                      <div className="mt-3.5 grid grid-flow-col auto-cols-fr gap-2.5">
                        <Stat n={formatInt(data.me.value)} label={`${unit(data.me.value)} · ${periodLabel.toLowerCase()}`} />
                        {/* Défaites de la même période (O7, Task 23), au classement des victoires seulement. */}
                        {data.me.losses !== undefined && (
                          <Stat n={formatInt(data.me.losses)} label={`${plural(data.me.losses, 'défaite')} · ${periodLabel.toLowerCase()}`} />
                        )}
                      </div>
                    )}
                    <Link href="/battle" className={`${line} mt-3.5 w-full`}>
                      <Swords aria-hidden="true" className="size-[18px] shrink-0" />
                      Défier un ami
                    </Link>
                  </section>
                  {data.entries.length ? (
                    <>
                      <section aria-labelledby={`${id}-pod`} className="card-frame panel min-[1180px]:col-start-1 min-[1180px]:row-start-1">
                        <div className="panel-h max-md:flex-wrap max-md:gap-y-0.5">
                          <h2 id={`${id}-pod`}><Crown />Podium</h2>
                          <small className="max-md:basis-full">{`${boardLabel} · ${periodLabel}`}</small>
                        </div>
                        <Podium
                          steps={data.entries.slice(0, 3).map((e) => ({
                            id: e.user_id,
                            rank: e.rank,
                            name: e.username,
                            strong: formatInt(e.value),
                            small: unit(e.value),
                            portrait: <Avatar url={e.avatar_url} name={e.username} size="lg" />,
                            href: profile(e.username),
                          }))}
                        />
                      </section>
                      <div className="min-w-0 min-[1180px]:col-start-1">
                        <DataTable
                          look="list"
                          caption={`Classement des joueurs\u00a0: ${boardLabel}, ${periodLabel}`}
                          captionRef={caption}
                          rows={data.entries}
                          rowKey={(e) => e.user_id}
                          current={(e) => e.user_id === meId}
                          columns={[
                            { key: 'rank', header: 'Rang', headerClassName: RANK_HEAD, cellClassName: RANK_CELL, cell: (e) => formatInt(e.rank) },
                            {
                              key: 'player',
                              header: 'Joueur',
                              cell: (e) => (
                                <span className="flex min-w-0 items-center gap-3">
                                  <Avatar url={e.avatar_url} name={e.username} size="md" />
                                  {/* PRO et guilde d'un profil public (wm.player_tags, 2480). */}
                                  <span className="grid min-w-0">
                                    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                                      <Link href={profile(e.username)} className={`${link} min-w-0 wrap-anywhere`}>{e.username}</Link>
                                      {e.pro && <ProBadge />}
                                      {e.user_id === meId && <SelfMark label="Toi" />}
                                    </span>
                                    {e.guild && <small className="text-[12.5px] text-[var(--color-foreground)]/70 wrap-anywhere">{e.guild.name}</small>}
                                  </span>
                                </span>
                              ),
                            },
                            { key: 'value', header: column, headerClassName: 'w-24 text-right sm:w-28', cellClassName: `${NUM_CELL} font-extrabold`, cell: (e) => formatInt(e.value) },
                          ]}
                        />
                      </div>
                    </>
                  ) : (
                    <div className="card-frame min-[1180px]:col-start-1 min-[1180px]:row-start-1">
                      <Empty title="Personne n'est encore classé." />
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </Tabs>
    </div>
  )
}

// Aide des joueurs (M classement--aide) : les règles de l'app, plus riches que M (trois critères, deux périodes).
function PlayerRules() {
  const points = useGuildPoints()
  return (
    <RuleList rules={[
      [Swords, 'accent', rule('Les batailles font le classement.', '« Victoires » compte tes batailles gagnées.')],
      [BookOpen, 'accent', rule('Tes cartes aussi.', '« Collection » compte tes cartes, doubles compris\u202f; « Légendaires », tes cartes L.')],
      [Clock, 'accent', rule('Deux périodes.', '« Cette semaine » part du lundi à 0\u00a0h UTC\u202f; « Depuis toujours » compte tout.')],
      [Castle, 'accent', rule('Tes victoires comptent aussi pour ta guilde.', `${points} chacune au classement de la semaine.`)],
    ]} />
  )
}

// Barème des guildes (M classement--guildes--aide), partagé avec l'aide de /guild.
function GuildScale() {
  return <RuleList rules={guildScale(useGuildPoints())} />
}
