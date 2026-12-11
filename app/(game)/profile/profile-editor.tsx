'use client'

import { ArrowRight, Calendar, Check, Eye, Globe, Layers, Lock, Medal, Pencil, Plus, Sparkles, TrendingUp, Trophy, X } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useEffectEvent, useId, useRef, useState, type ReactNode } from 'react'
import { AchievementRow, useAchievements } from '@/components/achievements/achievements'
import { Card } from '@/components/card/Card'
import type { OwnedItem } from '@/components/card/CardModal'
import { Aura } from '@/components/fx/Aura'
import { CardPicker } from '@/components/profile/CardPicker'
import { copyFace, type ShowcaseItem } from '@/components/profile/types'
import { useSectionWrites } from '@/components/profile/useSectionWrites'
import { SECTIONS } from '@/components/settings/sections'
import { PageHeader } from '@/components/shell/PageHeader'
import { navEntry } from '@/components/shell/nav'
import { useShop } from '@/components/shop/ShopProvider'
import { Avatar } from '@/components/ui/Avatar'
import { Badge, RarityTag } from '@/components/ui/Badge'
import { line, lineSm, link } from '@/components/ui/button'
import { Loading } from '@/components/ui/Loading'
import { subTitle, split } from '@/components/ui/panel'
import { Stat } from '@/components/ui/Podium'
import { ProBadge } from '@/components/ui/ProBadge'
import { ReadError, Section } from '@/components/ui/Section'
import { toast } from '@/components/ui/toast'
import { api } from '@/lib/api'
import { carteWord, formatInt, formatMonthYear, ordinal, plural } from '@/lib/format'
import { RARITY, rarityOf } from '@/lib/rarity'
import { ownRarityCounts, ownRow, readBoard, type PlayerBoard, type RarityCounts } from '@/lib/reads'

const entry = navEntry('/profile')
const LOAD_FAILED = 'Impossible de charger cette page.'
type Mine = { showcase: ShowcaseItem[] }
// Sa ligne profiles (ownRow) : le héros.
type Row = { username: string; bio: string | null; avatar_url: string | null; is_public: boolean; created_at: string }
type Stats = { cards: number; distinct: number; counts: RarityCounts }
// Chaque lecture : null en cours, false en échec ; relue en échec avec une valeur affichée, la valeur reste.
type Read<T> = T | null | false
const keep = <T,>(set: (f: (old: Read<T>) => Read<T>) => void) => (v: T | null) => set((old) => v ?? (old || false))

// Copies et cartes différentes (wm.collection_progress) et cartes différentes par rareté : un 2xx illisible est un échec (règle 12).
const readStats = (username: string): Promise<Stats | null> =>
  Promise.all([api<{ cards?: unknown; distinct?: unknown } | null>('/api/my-collection/progress'), ownRarityCounts(username)]).then(([p, counts]) =>
    (typeof p?.cards === 'number' && typeof p.distinct === 'number' && counts ? { cards: p.cards, distinct: p.distinct, counts } : null), () => null)

// /profile : la vue de son profil (M profil.html, E11, J16) : héros (avatar, pseudo, PRO, ligne de méta, bio, rang et « Voir le
// classement »), vitrine sur l'aura « vedette » (J15), statistiques de la collection, succès récents avec « Réclamer ». L'édition :
// /settings (« Modifier le profil ») et la modale « Ma vitrine » (CardPicker), une écriture par emplacement (useSectionWrites). h1
// « Profil » gardé (titre de navEntry). Chaque lecture a son échec et son « Réessayer » ; data-ready une fois toutes faites ; relu à
// chaque affichage (Activity compris). Aucun id fixe (useId).
export function ProfileEditor() {
  const id = useId()
  // Pseudo de la coquille (wm.nav_state), relu à chaque navigation : le lien vers sa page publique ; PRO de wm.shop_state.
  const { state, failed } = useShop()
  const name = !failed && state?.nav ? state.nav.username : null
  const pro = !failed && !!state && (state.me.is_pro || state.me.is_vip)
  const [row, setRow] = useState<Read<Row>>(null)
  const [rank, setRank] = useState<Read<PlayerBoard>>(null)
  const [stats, setStats] = useState<Read<Stats>>(null)
  const [statsTry, setStatsTry] = useState(0)
  const [slots, setSlots] = useState<Read<ShowcaseItem[]>>(null)
  // Modale « Ma vitrine » ouverte, et son emplacement choisi.
  const [picking, setPicking] = useState(false)
  const [sel, setSel] = useState(0)
  const w = useSectionWrites<'showcase'>()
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
  // 2xx sans `showcase` lisible (api() rend null) : une lecture en échec.
  const readSlots = () => {
    const g = w.bump('showcase')
    return api<Mine | null>('/api/showcase').then((r) => (Array.isArray(r?.showcase) ? r.showcase : null), () => null).then((s) => {
      if (g !== w.gen('showcase')) return
      if (s) w.forget('showcase')
      keep(setSlots)(s)
    })
  }
  const onShow = useEffectEvent(() => {
    void readRow()
    void readRank()
    void readSlots()
  })
  useEffect(() => onShow(), [])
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

  // État affiché, auquel s'attache l'alerte d'une écriture de la vitrine.
  const shown = () => (slots || []).map((s) => `${s.position}:${s.user_card_id}`).join()
  const write = (intent: string, init: RequestInit) => w.send<Mine>('showcase', intent, '/api/showcase', init, (r) => Array.isArray(r.showcase))
  // Depuis la modale : son échec y reste affiché (onPick lève) ; la modale reste ouverte, le focus sur la carte choisie.
  const putSlot = (position: number, userCardId: string) => w.guard('showcase', async () => {
    const r = await write(`showcase:${position}:${userCardId}`, { method: 'PUT', body: JSON.stringify({ position, user_card_id: userCardId }) })
    setSlots(r.showcase)
    toast('Vitrine mise à jour.')
  })
  // La croix disparaît avec la carte : le focus passe au bouton de son emplacement.
  const removeSlot = (position: number) => w.act('showcase', shown(), async () => {
    const r = await write(`unshowcase:${position}`, { method: 'DELETE', body: JSON.stringify({ position }) })
    setSlots(r.showcase)
    toast('Carte retirée de la vitrine.')
    w.refocusTo(() => slotList.current?.querySelector<HTMLElement>(`[data-slot="${position}"] button`))
  })
  const busy = !!w.busy.showcase
  const at = (position: number) => (slots || []).find((x) => x.position === position)
  // Ouverte sur le premier emplacement libre (M : « Choisis un emplacement, puis la carte »).
  const openPicker = () => {
    setSel([0, 1, 2, 3].find((p) => !at(p)) ?? 0)
    setPicking(true)
  }
  // Étiquette d'une copie posée dans la grille de la modale (M .vit-grid .tag) ; pleine sur l'emplacement choisi.
  const mark = (c: OwnedItem) => {
    const s = (slots || []).find((x) => x.user_card_id === c.id)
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
  const ready = row !== null && rank !== null && slots !== null && !!achReady && (row === false || stats !== null)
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
            <Link href={`/profile/${encodeURIComponent(name)}`} className={lineSm}>
              <Eye aria-hidden="true" className="size-[18px] shrink-0" />
              <span className="max-md:sr-only">Voir comme les autres</span>
            </Link>
          )}
          <Link href={`/settings#${SECTIONS.profile.id}`} className={line}>
            <Pencil aria-hidden="true" className="size-[18px] shrink-0" />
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
        <Hero id={id} row={row} pro={pro}>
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

      {/* Vitrine (M .vit) : fond plus sombre au centre, l'aura coupée au bord du panneau. */}
      <Section
        id={`${id}-showcase`}
        title={slots ? `Vitrine (${formatInt(slots.length)}/4)` : 'Vitrine'}
        icon={Sparkles}
        ref={head}
        className="overflow-hidden bg-[radial-gradient(70%_80%_at_50%_62%,#0d0f0e_30%,var(--color-surface)_90%)]"
        action={slots && (
          <button type="button" onClick={openPicker} className={line}>
            <Pencil aria-hidden="true" className="size-[18px] shrink-0" />
            Modifier la vitrine
          </button>
        )}
      >
        {slots === null ? (
          <Loading label="Chargement de la vitrine" />
        ) : slots === false ? (
          <ReadError onRetry={() => retry(head, () => setSlots(null), readSlots)}>{LOAD_FAILED}</ReadError>
        ) : (
          // Quatre vedettes dès que la rangée a leur place (M .vit-stage), deux par ligne sinon ; chaque emplacement est le conteneur de
          // sa carte (taille scene) et de son aura, posée derrière elle (Aura sans enfant : elle couvre l'emplacement).
          <div className="@container">
            <ol aria-label="Les 4 cartes de la vitrine" className="grid grid-cols-[repeat(2,minmax(0,196px))] justify-center gap-x-[34px] gap-y-[30px] pt-2 pb-1 md:pt-5 @min-[50rem]:grid-cols-[repeat(4,minmax(0,196px))] @min-[50rem]:gap-x-10 @min-[66rem]:gap-x-[60px]">
              {[0, 1, 2, 3].map((position) => {
                const s = at(position)
                return (
                  <li key={position} data-slot={position} className="relative isolate @container">
                    {s ? (
                      <>
                        <Aura rarity={rarityOf(s.user_card.snapshot_rarity).css} variant="vedette" />
                        <Card card={copyFace(s.user_card)} size="scene" count={s.user_card.count} isShiny={s.user_card.is_shiny} />
                      </>
                    ) : (
                      <p className="grid aspect-[196/286] place-content-center justify-items-center gap-1.5 rounded-2xl border-[1.5px] border-dashed border-[var(--color-foreground)]/40 p-3 text-center text-[13px] text-[var(--color-foreground)]/70">
                        <Plus aria-hidden="true" className="size-[26px]" />
                        Emplacement libre
                      </p>
                    )}
                  </li>
                )
              })}
            </ol>
          </div>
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
                {/* Paquets ouverts, batailles, ventes, échanges et enchères : compteurs à venir (Task 25, O10). */}
                <div className="grid grid-cols-2 gap-3">
                  <Stat n={formatInt(stats.cards)} label={carteWord(stats.cards)} />
                  <Stat n={formatInt(stats.distinct)} label={plural(stats.distinct, 'différente')} />
                </div>
                <div className="grid gap-2.5">
                  <p id={`${id}-rar`} className={`${subTitle} flex items-center gap-1.5 text-[var(--color-foreground)]/60`}>
                    <Layers aria-hidden="true" className="size-3.5 shrink-0 text-[var(--color-accent)]" />
                    Cartes différentes par rareté
                  </p>
                  {/* Pastilles de M (.chip.r-x) : liseré de la rareté ; trois par ligne au téléphone. */}
                  <ul aria-labelledby={`${id}-rar`} className="flex flex-wrap gap-2 max-md:grid max-md:grid-cols-3">
                    {RARITY.map((r) => (
                      <li
                        key={r.code}
                        className="inline-flex h-[34px] items-center gap-2 rounded-full border pr-3 pl-1.5"
                        style={{ borderColor: `color-mix(in oklab, var(--color-rarity-${r.css}) 45%, transparent)` }}
                      >
                        <RarityTag code={r.code} />{' '}
                        <b className="font-[family-name:var(--font-heading)] text-[13px] font-bold tabular-nums">{formatInt(stats.counts[r.code] ?? 0)}</b>
                        <span className="sr-only">{` ${r.label}s`}</span>
                      </li>
                    ))}
                  </ul>
                  <Link href="/collection" className={`${link} gap-1 justify-self-start`}>
                    Voir ma collection
                    <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
                  </Link>
                </div>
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

      {picking && slots && (
        <CardPicker
          mode="showcase"
          onPick={(cid) => putSlot(sel, cid)}
          onClose={() => setPicking(false)}
          mark={mark}
          head={
            <>
              <p className="text-sm text-[var(--color-foreground)]/70">Choisis un emplacement, puis la carte à y exposer. Ta vitrine s&apos;affiche en haut de ton profil.</p>
              {/* Emplacements (M .vit-slots) : bascule de l'emplacement choisi (aria-pressed, nom fixe, la carte en description) et croix. */}
              <ol ref={slotList} aria-label="Emplacements de la vitrine" className="grid grid-cols-[repeat(4,56px)] justify-around gap-3 pt-1 md:justify-start md:gap-8">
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
                            <span className="grid h-[78px] w-14 place-items-center rounded-[9px] border-[1.5px] border-dashed border-[var(--color-foreground)]/40 text-[var(--color-foreground)]/70">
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
                          onClick={() => void removeSlot(position)}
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
              {w.alert('showcase', shown())}
            </>
          }
        />
      )}
    </div>
  )
}

// En-tête du joueur (M .p-hero) : avatar (img, enfant direct du cadre : main .card-frame > img, R§6.8), pseudo (h2, qui nomme le bloc)
// et PRO, ligne de méta (« Membre depuis », visibilité vers les préférences de /settings), bio ou « Pas encore de bio. », et `children`
// (le rang) à droite ; au téléphone, la méta, la bio et le rang passent sous l'avatar et le pseudo.
function Hero({ id, row, pro, children }: { id: string; row: Row; pro: boolean; children: ReactNode }) {
  return (
    <section
      aria-labelledby={`${id}-name`}
      className="card-frame panel grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-3 max-md:p-4 md:grid-cols-[auto_minmax(0,1fr)_auto] md:gap-x-6 md:px-6 md:py-[22px]"
    >
      <Avatar url={row.avatar_url} name={row.username} size="xl" />
      <div className="min-w-0 max-md:contents">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
          <h2 id={`${id}-name`} className="min-w-0 font-[family-name:var(--font-heading)] text-2xl leading-[1.1] font-extrabold wrap-anywhere md:text-[30px]">
            {row.username}
          </h2>
          {pro && <ProBadge />}
        </div>
        <p className="flex flex-wrap items-center gap-x-[18px] text-[13.5px] text-[var(--color-foreground)]/70 max-md:col-span-full max-md:gap-x-3.5 max-md:text-[13px] md:mt-1.5">
          <span className="inline-flex items-center gap-1.5">
            <Calendar aria-hidden="true" className="size-4 shrink-0 text-[var(--color-foreground)]/60" />
            {`Membre depuis ${formatMonthYear(row.created_at)}`}
          </span>
          <Link href={`/settings#${SECTIONS.prefs.id}`} className="inline-flex min-h-11 items-center gap-1.5 hover:text-[var(--color-foreground)] hover:underline">
            {row.is_public
              ? <Globe aria-hidden="true" className="size-4 shrink-0 text-[var(--color-foreground)]/60" />
              : <Lock aria-hidden="true" className="size-4 shrink-0 text-[var(--color-foreground)]/60" />}
            {row.is_public ? 'Profil public' : 'Réservé à tes amis'}
          </Link>
        </p>
        <p className={`max-w-[64ch] text-[14.5px] leading-normal whitespace-pre-line wrap-anywhere max-md:col-span-full max-md:text-sm ${row.bio ? 'text-[var(--color-foreground)]/80' : 'text-[var(--color-foreground)]/70 italic'}`}>
          {row.bio || 'Pas encore de bio.'}
        </p>
      </div>
      <div className="min-w-0 max-md:col-span-full md:min-w-[236px] md:self-stretch md:content-center md:grid">{children}</div>
    </section>
  )
}
