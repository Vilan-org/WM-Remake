'use client'

import { ArrowRight, Check, Eye, Globe, Lock, Medal, Pencil, Plus, Sparkles, TrendingUp, Trophy, X } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState } from 'react'
import { AchievementRow, useAchievements } from '@/components/achievements/achievements'
import { Card, copyFace } from '@/components/card/Card'
import type { OwnedItem } from '@/components/card/CardModal'
import { SIZES } from '@/components/card/sizes'
import { isGuildState, type Guild } from '@/components/guild/types'
import { CardPicker } from '@/components/profile/CardPicker'
import { GuildMeta, Hero, metaIcon, metaLink, RarityStats, SHOWCASE_PANEL, ShowcaseStage, StatTiles } from '@/components/profile/parts'
import type { ShowcaseItem } from '@/components/profile/types'
import { useSectionWrites } from '@/components/profile/useSectionWrites'
import { SECTIONS } from '@/components/settings/sections'
import { PageHeader } from '@/components/shell/PageHeader'
import { navEntry } from '@/components/shell/nav'
import { useShop } from '@/components/shop/ShopProvider'
import { Badge } from '@/components/ui/Badge'
import { line, lineIcon, lineSm, link, playSm, quiet } from '@/components/ui/button'
import { LOAD_FAILED } from '@/components/ui/LoadError'
import { Loading } from '@/components/ui/Loading'
import { split } from '@/components/ui/panel'
import { ProBadge } from '@/components/ui/ProBadge'
import { ReadError, Section } from '@/components/ui/Section'
import { toast } from '@/components/ui/toast'
import { api } from '@/lib/api'
import { formatInt, ordinal, profileHref } from '@/lib/format'
import { useOnScreen } from '@/lib/on-screen'
import { ownRarityCounts, ownRow, profileApi, profileStatsOf, readBoard, type PlayerBoard, type ProfileStats, type RarityCounts } from '@/lib/reads'
import { isPro } from '@/lib/shop'

const entry = navEntry('/profile')
type Mine = { showcase: ShowcaseItem[] }
// Sa ligne profiles (ownRow) : le héros.
type Row = { username: string; bio: string | null; avatar_url: string | null; is_public: boolean; created_at: string }
type Stats = { stats: ProfileStats; counts: RarityCounts }
// Chaque lecture : null en cours, false en échec ; relue en échec avec une valeur affichée, la valeur reste.
type Read<T> = T | null | false
const keep = <T,>(set: (f: (old: Read<T>) => Read<T>) => void) => (v: T | null) => set((old) => v ?? (old || false))

// Compteurs du profil (wm.profile_get, O10) et cartes différentes par rareté : un 2xx illisible est un échec (règle 12).
const readStats = (username: string): Promise<Stats | null> => Promise.all([
  api<{ stats?: unknown } | null>(profileApi(username)).then((r) => profileStatsOf(r?.stats), () => null),
  ownRarityCounts(username),
]).then(([stats, counts]) => (stats && counts ? { stats, counts } : null))

// /profile : la vue de son profil (M profil.html, E11, J16) : héros (avatar, pseudo, PRO, ligne de méta, bio, rang et « Voir le
// classement »), vitrine sur l'aura « vedette » (J15), statistiques de la collection, succès récents avec « Réclamer ». L'édition :
// /settings (« Modifier le profil ») et la modale « Ma vitrine » (CardPicker), un brouillon enregistré en une écriture. h1
// « Profil » gardé (titre de navEntry). Chaque lecture a son échec et son « Réessayer » ; data-ready une fois toutes faites ; relu à
// chaque affichage (Activity compris). Aucun id fixe (useId).
export function ProfileEditor() {
  const id = useId()
  // Pseudo de la coquille (wm.nav_state), relu à chaque navigation : le lien vers sa page publique ; PRO de wm.shop_state.
  const { state, failed } = useShop()
  const name = !failed && state?.nav ? state.nav.username : null
  const pro = !failed && !!state && isPro(state.me)
  const [row, setRow] = useState<Read<Row>>(null)
  const [rank, setRank] = useState<Read<PlayerBoard>>(null)
  const [stats, setStats] = useState<Read<Stats>>(null)
  const [statsTry, setStatsTry] = useState(0)
  const [slots, setSlots] = useState<Read<ShowcaseItem[]>>(null)
  // Sa guilde (GET /api/guilds) : son nom dans la ligne de méta, « Sans guilde » sinon ; en échec, rien (aucune donnée inventée).
  const [guild, setGuild] = useState<Read<{ guild: Guild | null }>>(null)
  // Modale « Ma vitrine » : son brouillon (null : fermée) et l'emplacement choisi.
  const [draft, setDraft] = useState<ShowcaseItem[] | null>(null)
  const [sel, setSel] = useState(0)
  const w = useSectionWrites<'showcase'>()
  const onScreen = useOnScreen()
  const root = useRef<HTMLDivElement>(null)
  // Titres : les cibles du focus de leur « Réessayer ».
  const h1 = useRef<HTMLHeadingElement>(null)
  const head = useRef<HTMLHeadingElement>(null)
  const statsHead = useRef<HTMLHeadingElement>(null)
  const achHead = useRef<HTMLHeadingElement>(null)
  const slotList = useRef<HTMLOListElement>(null)
  const ach = useAchievements({ root, head: achHead })

  const readRow = () => ownRow<Row>('username, bio, avatar_url, is_public, created_at').then(keep(setRow))
  // Le classement que « Voir le classement » ouvre par défaut : victoires de la semaine.
  const readRank = () => readBoard('battles', 'week').then(keep(setRank))
  const readGuild = () => api<unknown>('/api/guilds').then((r) => (isGuildState(r) ? { guild: r.guild } : null), () => null).then(keep(setGuild))
  // 2xx sans `showcase` lisible (api() rend null) : une lecture en échec. Rend la vitrine lue, null en échec, undefined si une lecture plus
  // récente (ou la page quittée) l'a remplacée.
  const readSlots = () => {
    const g = w.bump('showcase')
    return api<Mine | null>('/api/showcase').then((r) => (Array.isArray(r?.showcase) ? r.showcase : null), () => null).then((s) => {
      if (g !== w.gen('showcase')) return
      if (s) w.forget('showcase')
      keep(setSlots)(s)
      return s
    })
  }
  const onShow = useEffectEvent(() => {
    void readRow()
    void readRank()
    void readSlots()
    void readGuild()
  })
  useEffect(() => onShow(), [])
  // Page quittée (Activity la garde) : « Ma vitrine » se ferme, et une ouverture qui attend sa relecture ne s'ouvre pas dans la page cachée.
  const onHide = useEffectEvent(() => {
    w.bump('showcase')
    setDraft(null)
  })
  useLayoutEffect(() => () => onHide(), [])
  // Les statistiques suivent le pseudo lu (cartes par rareté de wm.profile_collection) ; relues à chaque affichage et sur « Réessayer ».
  const username = row ? row.username : null
  useEffect(() => {
    if (!username) return
    let live = true
    void readStats(username).then((s) => { if (live) keep(setStats)(s) })
    return () => { live = false }
  }, [username, statsTry])

  // « Réessayer » disparaît pendant la relecture : le focus attend sur le titre de son bloc (le h1 pour le héros), jamais sur body.
  const retry = (title: { current: HTMLElement | null }, clear: () => void, read: () => unknown) => {
    title.current?.focus()
    clear()
    void read()
  }

  // Le brouillon en clair : l'intention de l'enregistrement et l'état auquel s'attache son échec (il tombe au premier changement).
  const keyOf = (d: ShowcaseItem[]) => d.map((s) => `${s.position}:${s.user_card_id}`).join()
  const shown = keyOf(draft || [])
  const at = (position: number) => (draft || []).find((x) => x.position === position)
  const busy = !!w.busy.showcase
  // Ouverte sur le premier emplacement libre (M : « Choisis un emplacement, puis la carte »), une fois la vitrine relue : l'enregistrement
  // la remplace entière, un brouillon parti d'une lecture ancienne effacerait une carte posée ailleurs ou garderait une carte partie.
  const openPicker = () => w.guard('showcase', async () => {
    const s = await readSlots()
    if (s === null) toast('Ta vitrine n\'a pas pu être lue. Réessaie.')
    if (!s) return
    // L'échec d'un enregistrement de la modale fermée ne la suit pas à la réouverture.
    w.fail('showcase', null)
    setSel([0, 1, 2, 3].find((p) => !s.some((x) => x.position === p)) ?? 0)
    setDraft(s)
  })
  // Une copie déjà posée ailleurs change d'emplacement (une copie, un emplacement : wm.showcase_set_all).
  const place = (c: OwnedItem) => setDraft((d) => d && [
    ...d.filter((x) => x.position !== sel && x.user_card_id !== c.id),
    { position: sel, user_card_id: c.id, user_card: { id: c.id, card: c.card, count: c.count ?? 1, is_shiny: c.is_shiny, snapshot_rarity: c.snapshot_rarity ?? c.card.rarity } },
  ])
  // La croix disparaît avec la carte : le focus passe au bouton de son emplacement.
  const removeSlot = (position: number) => {
    setDraft((d) => d && d.filter((x) => x.position !== position))
    w.refocusTo(() => slotList.current?.querySelector<HTMLElement>(`[data-slot="${position}"] button`))
  }
  // La vitrine entière en une écriture (POST) ; en échec, la modale reste avec son brouillon, sans les cartes que la vitrine relue a
  // perdues entre-temps (échangées, vendues) : l'alerte les nomme, l'essai suivant passe.
  const save = (d: ShowcaseItem[]) => w.guard('showcase', async () => {
    w.fail('showcase', null)
    try {
      const r = await w.send<Mine>('showcase', `showcase:${shown}`, '/api/showcase',
        { method: 'POST', body: JSON.stringify({ slots: d.map(({ position, user_card_id }) => ({ position, user_card_id })) }) }, (x) => Array.isArray(x.showcase))
      setSlots(r.showcase)
      setDraft(null)
      toast('Vitrine mise à jour.')
    } catch (e) {
      const now = await readSlots()
      const has = (list: ShowcaseItem[], x: ShowcaseItem) => list.some((y) => y.user_card_id === x.user_card_id)
      const gone = now ? d.filter((x) => has(slots || [], x) && !has(now, x)) : []
      const rest = d.filter((x) => !gone.includes(x))
      setDraft((open) => open && rest)
      const text = gone.length
        ? `Plus dans ta vitrine\u00a0: ${gone.map((x) => x.user_card.card.wikipedia_title).join(', ')}. Vérifie, puis enregistre à nouveau.`
        : (e as Error).message
      w.fail('showcase', text, keyOf(rest))
      // Page quittée entre-temps : la modale s'est fermée avec son alerte.
      if (!onScreen.current) toast(`Ta vitrine\u00a0: ${text}`)
    }
  })
  // Étiquette d'une copie posée dans la grille de la modale (M .vit-grid .tag) ; pleine sur l'emplacement choisi.
  const mark = (c: OwnedItem) => {
    const s = (draft || []).find((x) => x.user_card_id === c.id)
    return s && (
      <span className="absolute -top-2.5 left-1/2 z-40 -translate-x-1/2 rounded-full shadow-[0_0_0_3px_var(--color-surface)]">
        <Badge tone={s.position === sel ? 'solid' : 'neutral'}>
          {s.position === sel && <Check aria-hidden="true" />}
          <span className="max-md:sr-only">Emplacement </span>
          {s.position + 1}
        </Badge>
      </span>
    )
  }

  const achReady = (ach.list && ach.mine) || ach.failed
  const ready = row !== null && rank !== null && slots !== null && guild !== null && !!achReady && (row === false || stats !== null)
  // Succès récents (M .p-succes) : ceux à réclamer, puis les réclamés du plus récent, quatre au plus.
  const mine = ach.mine
  const claimed = ach.list && mine ? ach.list.filter((a) => mine.get(a.id)) : []
  const recent = ach.list && mine ? [
    ...ach.list.filter((a) => mine.get(a.id) === null),
    ...claimed.toSorted((a, b) => Date.parse(mine.get(b.id)!) - Date.parse(mine.get(a.id)!)),
  ].slice(0, 4) : []

  return (
    <div ref={root} data-ready={ready ? '' : undefined} className="space-y-6 max-md:space-y-4">
      <PageHeader ref={h1} title={entry.title} icon={entry.icon}>
        <div className="flex flex-wrap gap-3">
          {name && (
            // Icône seule au téléphone : « Modifier le profil » tient sur la même ligne (M n'a que lui).
            <Link href={profileHref(name)} className={lineSm}>
              <Eye aria-hidden="true" className={lineIcon} />
              <span className="max-md:sr-only">Voir comme les autres</span>
            </Link>
          )}
          <Link href={`/settings#${SECTIONS.profile.id}`} className={line}>
            <Pencil aria-hidden="true" className={lineIcon} />
            Modifier le profil
          </Link>
        </div>
      </PageHeader>

      {row === null ? (
        <Loading label="Chargement du profil" />
      ) : row === false ? (
        <div className="card-frame panel">
          <ReadError onRetry={() => retry(h1, () => setRow(null), readRow)}>{LOAD_FAILED}</ReadError>
        </div>
      ) : (
        <Hero
          id={`${id}-name`}
          name={row.username}
          avatar={row.avatar_url}
          badges={pro && <ProBadge />}
          since={row.created_at}
          meta={
            <>
              {/* Sa guilde, vers /guild ; puis la visibilité, vers les préférences de /settings. */}
              <GuildMeta guild={guild ? guild.guild : undefined} own />
              <Link href={`/settings#${SECTIONS.prefs.id}`} className={metaLink}>
                {row.is_public ? <Globe aria-hidden="true" className={metaIcon} /> : <Lock aria-hidden="true" className={metaIcon} />}
                {row.is_public ? 'Profil public' : 'Réservé à tes amis'}
              </Link>
            </>
          }
          bio={row.bio}
        >
          {/* Rang (M .p-rang) : sous le héros au téléphone, le lien à droite du chiffre. */}
          <div className="grid gap-2 rounded-2xl bg-[var(--color-surface-light)] p-3.5 max-md:grid-cols-[minmax(0,1fr)_auto] max-md:items-center max-md:gap-x-3 max-md:gap-y-0.5 max-md:py-2.5 max-md:pr-2.5">
            {rank === null ? (
              <Loading label="Chargement du classement" />
            ) : rank === false ? (
              <ReadError onRetry={() => retry(h1, () => setRank(null), readRank)}>{LOAD_FAILED}</ReadError>
            ) : rank.me ? (
              <>
                <p className="inline-flex items-center gap-2.5 font-[family-name:var(--font-heading)] text-[22px] leading-tight font-extrabold tabular-nums md:text-[28px]">
                  <Medal aria-hidden="true" className="size-5 shrink-0 text-[var(--color-accent-light)] md:size-6" />
                  {ordinal(rank.me.rank)}
                </p>
                <small className="text-[12.5px] text-[var(--color-foreground)]/70">au classement des joueurs</small>
              </>
            ) : (
              <p className="text-[13px] text-[var(--color-foreground)]/70">Tu n&apos;es pas encore classé.</p>
            )}
            <Link href="/leaderboard" className={`${line} bg-[var(--color-surface)] max-md:col-start-2 max-md:row-span-2 max-md:row-start-1`}>
              Voir le classement
            </Link>
          </div>
        </Hero>
      )}

      <Section
        id={`${id}-showcase`}
        title={slots ? `Vitrine (${formatInt(slots.length)}/4)` : 'Vitrine'}
        icon={Sparkles}
        ref={head}
        className={SHOWCASE_PANEL}
        action={slots && (
          <button type="button" aria-disabled={busy || undefined} onClick={() => void openPicker()} className={line}>
            <Pencil aria-hidden="true" className={lineIcon} />
            Modifier la vitrine
          </button>
        )}
      >
        {slots === null ? (
          <Loading label="Chargement de la vitrine" />
        ) : slots === false ? (
          <ReadError onRetry={() => retry(head, () => setSlots(null), readSlots)}>{LOAD_FAILED}</ReadError>
        ) : (
          <ShowcaseStage slots={slots} own />
        )}
      </Section>

      <div className={split}>
        {row !== false && (
          <Section id={`${id}-stats`} title="Statistiques" icon={TrendingUp} ref={statsHead}>
            {stats === null ? (
              <Loading label="Chargement des statistiques" />
            ) : stats === false ? (
              <ReadError onRetry={() => retry(statsHead, () => setStats(null), () => setStatsTry((n) => n + 1))}>{LOAD_FAILED}</ReadError>
            ) : (
              <>
                <StatTiles stats={stats.stats} />
                <RarityStats counts={stats.counts}>
                  <Link href="/collection" className={`${link} gap-1 justify-self-start`}>
                    Voir ma collection
                    <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
                  </Link>
                </RarityStats>
              </>
            )}
          </Section>
        )}

        <Section
          id={`${id}-ach`}
          title="Succès récents"
          icon={Trophy}
          ref={achHead}
          action={ach.list && mine && <small className="shrink-0 whitespace-nowrap">{`${formatInt(claimed.length)} / ${formatInt(ach.list.length)} réclamés`}</small>}
        >
          {!ach.list || !mine ? (
            ach.failed ? <ReadError onRetry={ach.retry}>{LOAD_FAILED}</ReadError> : <Loading label="Chargement des succès" />
          ) : (
            <>
              {recent.length ? (
                <ul className="[&>li+li]:border-t">
                  {recent.map((a) => (
                    <AchievementRow key={a.id} a={a} state={ach.stateOf(a)} alert={ach.alerts[a.id]?.text} busy={ach.busy}
                      onClaim={() => void ach.claim(a)} titleId={`${id}-a-${a.id}`} compact />
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-[var(--color-foreground)]/70">Aucun succès pour l&apos;instant.</p>
              )}
              <div className="flex justify-end">
                <Link href="/achievements" className={`${link} gap-1`}>
                  Tous les succès
                  <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
                </Link>
              </div>
            </>
          )}
        </Section>
      </div>

      {draft && (
        <CardPicker
          mode="showcase"
          onPick={(_, c) => place(c)}
          onClose={() => { if (!busy) setDraft(null) }}
          off={busy}
          mark={mark}
          footer={
            <>
              <div className="w-full empty:hidden">{w.alert('showcase', shown)}</div>
              <button type="button" aria-disabled={busy || undefined} onClick={() => { if (!busy) setDraft(null) }} className={quiet}>Annuler</button>
              <button type="button" aria-disabled={busy || undefined} onClick={() => void save(draft)} className={`${playSm} max-sm:flex-1`}>
                <Check aria-hidden="true" className="size-5 shrink-0" />
                Enregistrer la vitrine
              </button>
            </>
          }
          head={
            <>
              <p className="text-sm text-[var(--color-foreground)]/70">Choisis un emplacement, puis la carte à y exposer. Ta vitrine s&apos;affiche en haut de ton profil.</p>
              {/* Emplacements (M .vit-slots) : bascule de l'emplacement choisi (aria-pressed, nom fixe, la carte en description) et croix. */}
              <ol ref={slotList} aria-label="Emplacements de la vitrine" className="grid grid-cols-[repeat(4,56px)] justify-around gap-3 pt-1 md:justify-start md:gap-12">
                {[0, 1, 2, 3].map((position) => {
                  const s = at(position)
                  const title = s?.user_card.card.wikipedia_title
                  const desc = `${id}-slot-${position}`
                  return (
                    <li key={position} data-slot={position} className="relative">
                      <button
                        type="button"
                        aria-pressed={sel === position}
                        aria-describedby={s ? desc : undefined}
                        aria-disabled={busy || undefined}
                        onClick={() => { if (!busy) setSel(position) }}
                        className="group grid justify-items-center gap-1.5 rounded-[9px] aria-disabled:cursor-progress"
                      >
                        {/* La carte en description (titre) : la vignette reste muette dans le nom. */}
                        <span aria-hidden="true" className="block rounded-[9px] outline-offset-[3px] group-aria-pressed:outline-[3px] group-aria-pressed:outline-[var(--color-accent)]">
                          {s ? (
                            <Card card={copyFace(s.user_card)} size="mini" />
                          ) : (
                            <span className={`grid ${SIZES.mini.root} place-items-center border-[1.5px] border-dashed border-[var(--color-foreground)]/40 text-[var(--color-foreground)]/70`}>
                              <Plus className="size-5" />
                            </span>
                          )}
                        </span>
                        <span className="-mx-4 text-xs font-semibold whitespace-nowrap text-[var(--color-foreground)]/70 group-aria-pressed:font-bold group-aria-pressed:text-[var(--color-accent-light)]">
                          <span className="max-md:sr-only">Emplacement </span>
                          {position + 1}
                        </span>
                      </button>
                      {s && <span id={desc} className="sr-only">{title}</span>}
                      {s && (
                        <button
                          type="button"
                          aria-label={`Retirer ${title} de l'emplacement ${position + 1}`}
                          aria-disabled={busy || undefined}
                          onClick={() => { if (!busy) removeSlot(position) }}
                          className="absolute -top-3 -right-3 z-10 grid size-11 place-items-center rounded-full aria-disabled:cursor-progress"
                        >
                          <span className="grid size-[26px] place-items-center rounded-full bg-[var(--color-foreground)] text-[var(--color-background)] shadow-[0_0_0_2px_var(--color-surface)]">
                            <X aria-hidden="true" className="size-3.5" strokeWidth={3} />
                          </span>
                        </button>
                      )}
                    </li>
                  )
                })}
              </ol>
              {/* Carte posée ou emplacement choisi, dits : le focus, lui, reste sur la carte. */}
              <p role="status" className="sr-only">{`Emplacement ${sel + 1}\u00a0: ${at(sel)?.user_card.card.wikipedia_title ?? 'libre'}`}</p>
            </>
          }
        />
      )}
    </div>
  )
}
