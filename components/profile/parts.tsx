import { Calendar, Castle, Layers, Plus, Trophy, type LucideIcon } from 'lucide-react'
import Link from 'next/link'
import { useId, type ReactNode, type Ref } from 'react'
import { Medal } from '@/components/achievements/achievements'
import { Card, copyFace } from '@/components/card/Card'
import type { CatalogCard } from '@/components/card/CardModal'
import { Aura } from '@/components/fx/Aura'
import type { RecentAchievement, ShowcaseItem } from '@/components/profile/types'
import { Avatar } from '@/components/ui/Avatar'
import { RarityCount } from '@/components/ui/Badge'
import { subTitle } from '@/components/ui/panel'
import { Stat } from '@/components/ui/Podium'
import { carteWord, formatAgo, formatInt, formatMonthYear, frenchSpaces, plural } from '@/lib/format'
import type { PlayerTags } from '@/lib/friends'
import { RARITY, rarityOf } from '@/lib/rarity'
import type { ProfileStats, RarityCounts } from '@/lib/reads'

// Morceaux de la vue d'un profil (M profil.html), le sien (/profile) et celui d'un autre (/profile/[username]).

// Icône d'un élément de la ligne de méta du héros (M .p-meta .ic).
export const metaIcon = 'size-4 shrink-0 text-[var(--color-foreground)]/60'

// Lien de la ligne de méta de son propre profil (visibilité vers /settings, sa guilde vers /guild) : 44 px de haut.
export const metaLink = 'inline-flex min-h-11 items-center gap-1.5 hover:text-[var(--color-foreground)] hover:underline'

// Élément de la ligne de méta (M .p-meta > span) : son icône, puis son texte.
export function MetaItem({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <Icon aria-hidden="true" className={metaIcon} />
      {children}
    </span>
  )
}

// Guilde du joueur dans la ligne de méta (M .p-meta : son nom, « Sans guilde » sinon) ; rien quand le serveur ne la montre pas (profil
// privé lu par un tiers, wm.player_tags, 2480). own : la sienne, en lien vers /guild.
export function GuildMeta({ guild, own }: { guild: PlayerTags['guild']; own?: boolean }) {
  if (guild === undefined) return null
  if (!guild) return <MetaItem icon={Castle}>Sans guilde</MetaItem>
  return own ? (
    <Link href="/guild" className={`${metaLink} min-w-0`}>
      <Castle aria-hidden="true" className={metaIcon} />
      <span className="min-w-0 wrap-anywhere">{guild.name}</span>
    </Link>
  ) : (
    <MetaItem icon={Castle}><span className="min-w-0 wrap-anywhere">{guild.name}</span></MetaItem>
  )
}

// Pseudo du héros : text-2xl md:text-3xl du h1 de PageHeader (R§6.3 ; leading-[1.1] passe devant la hauteur de ligne de text-*), en
// extra-gras de M (et non font-bold).
const NAME = 'min-w-0 font-[family-name:var(--font-heading)] text-2xl leading-[1.1] font-extrabold wrap-anywhere md:text-3xl'

// En-tête du joueur (M .p-hero) : avatar (img, enfant direct du cadre : main .card-frame > img, R§6.8), pseudo (titre qui nomme le bloc)
// et ses pastilles, ligne de méta (« Membre depuis » si `since`, puis `meta`), bio ou « Pas encore de bio. » (aucune ligne si bio est
// undefined : profil privé), et `children` (rang ou actions) à droite ; au téléphone, la méta, la bio et `children` passent sous l'avatar et
// le pseudo. h1 : le pseudo est le h1 de la page (profil d'un autre), focalisable (tabIndex -1) ; sans lui, un h2 (/profile, h1 « Profil »).
export function Hero({ id, name, avatar, h1, badges, since, meta, bio, children }: {
  id: string
  name: string
  avatar: string | null
  h1?: Ref<HTMLHeadingElement>
  badges?: ReactNode
  since?: string
  meta?: ReactNode
  bio?: string | null
  children?: ReactNode
}) {
  return (
    <section
      aria-labelledby={id}
      className="card-frame panel grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-3 max-md:p-4 md:grid-cols-[auto_minmax(0,1fr)_auto] md:gap-x-6 md:px-6 md:py-[22px]"
    >
      <Avatar url={avatar} name={name} size="xl" />
      <div className="min-w-0 max-md:contents">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
          {h1 ? <h1 ref={h1} id={id} tabIndex={-1} className={`${NAME} outline-none`}>{name}</h1> : <h2 id={id} className={NAME}>{name}</h2>}
          {badges}
        </div>
        <p className="flex flex-wrap items-center gap-x-[18px] text-[13.5px] text-[var(--color-foreground)]/70 max-md:col-span-full max-md:gap-x-3.5 max-md:text-[13px] md:mt-1.5">
          {since && <MetaItem icon={Calendar}>{`Membre depuis ${formatMonthYear(since)}`}</MetaItem>}
          {meta}
        </p>
        {bio !== undefined && (
          <p className={`max-w-[64ch] text-[14.5px] leading-normal whitespace-pre-line wrap-anywhere max-md:col-span-full max-md:text-sm ${bio ? 'text-[var(--color-foreground)]/80' : 'text-[var(--color-foreground)]/70 italic'}`}>
            {bio || 'Pas encore de bio.'}
          </p>
        )}
      </div>
      {children && <div className="min-w-0 max-md:col-span-full md:min-w-[236px] md:self-stretch md:content-center md:grid">{children}</div>}
    </section>
  )
}

// Fond du panneau de la vitrine (M .vit), classes de sa Section : plus sombre au centre, l'aura coupée au bord du panneau.
export const SHOWCASE_PANEL = 'overflow-hidden bg-[radial-gradient(70%_80%_at_50%_62%,#0d0f0e_30%,var(--color-surface)_90%)]'

// Les 4 emplacements de la vitrine (M .vit-stage) : quatre vedettes dès que la rangée a leur place, deux par ligne sinon ; chaque
// emplacement est le conteneur de sa carte (taille scene) et de son aura, posée derrière elle (Aura sans enfant : elle couvre
// l'emplacement). Emplacement vide : « Emplacement libre », écrit dans sa vitrine (own), lu seulement dans celle d'un autre (M n'y écrit
// rien). onOpen : la carte ouvre sa fiche (CardModal de l'appelant).
export function ShowcaseStage({ slots, own, onOpen }: { slots: ShowcaseItem[]; own?: boolean; onOpen?: (card: CatalogCard) => void }) {
  return (
    <div className="@container">
      <ol aria-label="Les 4 cartes de la vitrine" className="grid grid-cols-[repeat(2,minmax(0,196px))] justify-center gap-x-[34px] gap-y-[30px] pt-2 pb-1 md:pt-5 @min-[50rem]:grid-cols-[repeat(4,minmax(0,196px))] @min-[50rem]:gap-x-10 @min-[66rem]:gap-x-[60px]">
        {[0, 1, 2, 3].map((position) => {
          const s = slots.find((x) => x.position === position)
          return (
            <li key={position} data-slot={position} className="relative isolate @container">
              {s ? (
                <>
                  <Aura rarity={rarityOf(s.user_card.snapshot_rarity).css} variant="vedette" />
                  <Card card={copyFace(s.user_card)} size="scene" count={s.user_card.count} isShiny={s.user_card.is_shiny}
                    onClick={onOpen && (() => onOpen(s.user_card.card))} />
                </>
              ) : (
                <p className="grid aspect-[196/286] place-content-center justify-items-center gap-1.5 rounded-2xl border-[1.5px] border-dashed border-[var(--color-foreground)]/40 p-3 text-center text-[13px] text-[var(--color-foreground)]/70">
                  {own && <Plus aria-hidden="true" className="size-[26px]" />}
                  <span className={own ? undefined : 'sr-only'}>Emplacement libre</span>
                </p>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}

// Cartes différentes par rareté en pastilles (M .p-rar .chips), trois par ligne au téléphone. Nommée par `labelledBy` (l'intertitre qui la
// précède), sinon « Cartes par rareté » (nom du contrat du profil d'un autre : e2e/profile.spec.ts, A/compte.md §3).
export function RarityList({ counts, labelledBy }: { counts: RarityCounts; labelledBy?: string }) {
  return (
    <ul aria-labelledby={labelledBy} aria-label={labelledBy ? undefined : 'Cartes par rareté'} className="flex flex-wrap gap-2 max-md:grid max-md:grid-cols-3">
      {RARITY.map((r) => <RarityCount key={r.code} code={r.code} n={counts[r.code] ?? 0} />)}
    </ul>
  )
}

// Bloc des raretés des statistiques (M .p-rar) : l'intertitre, les pastilles, puis `children` (« Voir ma collection »). La liste est nommée
// par l'intertitre (/profile), ou « Cartes par rareté » si `contract` (profil d'un autre).
export function RarityStats({ counts, contract, children }: { counts: RarityCounts; contract?: boolean; children?: ReactNode }) {
  const id = useId()
  return (
    <div className="grid gap-2.5">
      <p id={id} className={`${subTitle} flex items-center gap-1.5 text-[var(--color-foreground)]/60`}>
        <Layers aria-hidden="true" className="size-3.5 shrink-0 text-[var(--color-accent)]" />
        Cartes différentes par rareté
      </p>
      <RarityList counts={counts} labelledBy={contract ? undefined : id} />
      {children}
    </div>
  )
}

// « 3 paquets ouverts », « 1 bataille gagnée » : nom et participe accordés au nombre.
const two = (n: number, noun: string, part: string) => `${plural(n, noun)} ${plural(n, part)}`

// Compteurs d'un profil (wm.profile_get, O10 ; M .p-stats) : cartes, différentes, paquets ouverts et batailles gagnées sur jouées en tuiles,
// puis ventes, échanges et enchères remportées ; le sien (/profile) et celui d'un autre.
export function StatTiles({ stats }: { stats: ProfileStats }) {
  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat n={formatInt(stats.cards)} label={carteWord(stats.cards)} />
        <Stat n={formatInt(stats.distinct)} label={plural(stats.distinct, 'différente')} />
        <Stat n={formatInt(stats.packs_opened)} label={two(stats.packs_opened, 'paquet', 'ouvert')} />
        <Stat n={`${formatInt(stats.battles_won)} / ${formatInt(stats.battles_played)}`} label={two(stats.battles_won, 'bataille', 'gagnée')} />
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Stat n={formatInt(stats.sales)} label={plural(stats.sales, 'vente')} />
        <Stat n={formatInt(stats.trades)} label={plural(stats.trades, 'échange')} />
        <Stat n={formatInt(stats.auctions_won)} label={two(stats.auctions_won, 'enchère', 'remportée')} />
      </div>
    </>
  )
}

// Succès récents d'un autre joueur (M .p-succes, profil d'un ami) : les quatre derniers atteints, la médaille faite (Medal de /achievements),
// le titre et la description du catalogue (typographie à l'affichage, V11) et leur date ; sans réclamation, ce ne sont pas les siens.
export function RecentAchievements({ list }: { list: RecentAchievement[] }) {
  if (!list.length) return <p className="text-sm text-[var(--color-foreground)]/70">Aucun succès pour l&apos;instant.</p>
  return (
    <ul className="divide-y divide-[var(--color-border)]">
      {list.map((a) => (
        <li key={a.id} className="grid grid-cols-[40px_minmax(0,1fr)] items-center gap-x-3 py-2.5">
          <Medal icon={Trophy} look="done" compact />
          <div className="min-w-0">
            <p className="text-sm leading-tight font-bold wrap-anywhere">{frenchSpaces(a.title)}</p>
            <p className="mt-0.5 text-[12.5px] text-[var(--color-foreground)]/70 wrap-anywhere">
              {frenchSpaces(a.description)} · <time dateTime={a.unlocked_at}>{formatAgo(a.unlocked_at)}</time>
            </p>
          </div>
        </li>
      ))}
    </ul>
  )
}
