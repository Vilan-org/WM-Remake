import {
  ArrowRight, BookOpen, Bookmark, Castle, ChevronDown, Eye, Gavel, Gift, Handshake, Layers, Medal, Puzzle, RotateCcw, Shield, Star, Swords,
  Tag, Timer, Trophy, type LucideIcon,
} from 'lucide-react'
import Link from 'next/link'
import type { CSSProperties, ReactNode } from 'react'
import { DURATIONS } from '@/components/market/types'
import { MAX_CARDS, MAX_WB } from '@/components/trades/types'
import { RarityTag } from '@/components/ui/Badge'
import { link, play, quiet } from '@/components/ui/button'
import { pubIn } from '@/components/ui/panel'
import { rule, RuleList, type Rule } from '@/components/ui/RuleList'
import { WCoin } from '@/components/ui/WCoin'
import type { Showcase } from '@/lib/catalog-cache'
import { formatHm, formatInt, formatW, plural } from '@/lib/format'
import { recharge, type PublicRules } from '@/lib/public-rules'
import { MIN_VIEWS, RARITY, threshold } from '@/lib/rarity'
import { Belt } from './belt'
import { BattleDemo, CollectionDemo, GuildDemo, ProgressDemo, TradeDemo } from './home-demos'
import { HeroScene, PackScene, rules, Shown, showcase, WithData } from './scenes'

// Accueil public (M accueil.html) : héros, tapis de cartes, échelle des raretés, sections du jeu, appel final et, au téléphone, barre
// d'appel collée en bas. Aucune lecture authentifiée : les cartes viennent de la page partagée du catalogue (showcase), lue à la requête
// sous Suspense (le reste est statique) ; sans elle, des dos de carte et aucun chiffre. Règles chiffrées (taille, période et réserve des
// paquets, quota de défis, dons, nombre de succès et succès de la démonstration) : wm.public_rules, lue de même (rules, Task 27) ; sans
// elle, les phrases sans leur nombre. Les plafonds d'échange et les durées d'enchère sont les constantes de l'app (MAX_CARDS, MAX_WB,
// DURATIONS), les seuils ceux de MIN_VIEWS.

// Une partie qui montre des cartes, ou des règles chiffrées.
const WithCards = ({ view }: { view: (s: Showcase | null, ready: boolean) => ReactNode }) => <WithData load={showcase} view={view} />
const WithRules = ({ view }: { view: (r: PublicRules | null) => ReactNode }) => <WithData load={rules} view={view} />

// En-tête de section (M .sec-h) : surtitre à icône, h2, phrase.
function SecHead({ icon: Icon, eyebrow, title, center, children }: { icon: LucideIcon; eyebrow: string; title: string; center?: boolean; children: ReactNode }) {
  return (
    <header className={`mb-9 grid max-w-[640px] gap-3 max-md:mb-[22px] max-md:gap-2.5 ${center ? 'mx-auto justify-items-center text-center' : ''}`}>
      <p className="eyebrow">
        <Icon aria-hidden="true" />
        {eyebrow}
      </p>
      <h2 className="text-[38px] leading-[1.1] font-extrabold tracking-[-0.015em] text-balance max-md:text-[28px]">{title}</h2>
      <p className="text-base leading-[1.55] text-pretty text-[var(--color-foreground)]/70 max-md:text-[15px]">{children}</p>
    </header>
  )
}

// Section « fonction » (M .feat) : le texte d'un côté, la démonstration de l'autre ; inv : le texte à droite au bureau. Ses fonctions
// (M .feat-li) : RuleList en 38 px, ton soft.
function Feature({ inv, head, items, demo }: { inv?: boolean; head: ReactNode; items: Rule[]; demo: ReactNode }) {
  return (
    <section className="py-16 max-md:py-10">
      <div className={`${pubIn} grid items-center gap-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.12fr)] max-lg:gap-6`}>
        <div className={inv ? 'lg:order-2' : ''}>
          {head}
          <RuleList rules={items} size={38} className="gap-3.5 text-[15px] leading-[1.45] text-[var(--color-foreground)]/70 max-md:text-[14.5px]" />
        </div>
        {demo}
      </div>
    </section>
  )
}

// Les six raretés de C à L (M .ladder) : une marche par palier, son seuil (MIN_VIEWS), une vraie carte et ses vues du mois. Au téléphone,
// les marches défilent en largeur : la liste est focalisable (tabIndex 0, son nom par aria-label) pour défiler au clavier (WCAG 2.1.1),
// anneau de focus en dedans (main coupe ce qui dépasse en largeur).
function Ladder({ s }: { s: Showcase | null }) {
  return (
    <ol
      aria-label="Les six raretés, de la plus commune à la plus rare"
      tabIndex={0}
      className="focus-visible:-outline-offset-2 grid grid-cols-6 items-end gap-3.5 rounded-t-3xl border-b-2 border-[var(--color-border)] bg-[radial-gradient(70%_90%_at_85%_100%,rgb(255_225_68/0.07),transparent_70%)] px-6 pt-7 max-md:-mx-4 max-md:auto-cols-[136px] max-md:grid-flow-col max-md:grid-cols-none max-md:gap-2.5 max-md:snap-x max-md:snap-mandatory max-md:overflow-x-auto max-md:rounded-none max-md:px-4 max-md:pt-3.5 max-md:[scrollbar-width:none]"
    >
      {[...RARITY].reverse().map((r, i) => {
        const card = s?.byRarity[r.code][0]
        const t = threshold(r.code)
        return (
          <li key={r.code} className="flex min-w-0 snap-start flex-col items-center gap-3.5" style={{ '--i': i, '--rc': `var(--color-rarity-${r.css})` } as CSSProperties}>
            <Shown card={card} className="w-[min(100%,160px)]" />
            <div className="ld-step">
              <p className="flex items-center gap-1.5 font-[family-name:var(--font-heading)] text-sm leading-tight font-bold whitespace-nowrap text-[var(--rc)] max-md:gap-1 max-md:text-[12.5px]">
                <RarityTag code={r.code} />
                {r.label}
              </p>
              <p className="font-[family-name:var(--font-heading)] text-[15px] leading-tight font-bold max-md:text-[13px]">
                {t.below ? `moins de ${formatInt(t.views)} vues` : `dès ${formatInt(t.views)} vues`}
              </p>
              {card?.pageviews != null && (
                <p className="text-[12.5px] text-[var(--color-foreground)]/70 max-md:text-[11.5px]">{`celle-ci\u00a0: ${formatInt(card.pageviews)} vues`}</p>
              )}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

// Tapis (M .belt) : seize cartes, les raretés mêlées (L, UR, SR, R, PC, C, puis la suivante de chacune), la rangée doublée pour boucler.
function BeltView({ s, ready }: { s: Showcase | null; ready: boolean }) {
  const picked = Array.from({ length: 16 }, (_, k) => s?.byRarity[RARITY[k % 6].code][Math.floor(k / 6)])
  const row = (
    <ul className="belt-row">
      {picked.map((c, k) => (
        <li key={k} className="wm-belt-card @container">
          <Shown card={c} />
        </li>
      ))}
    </ul>
  )
  return (
    <Belt ready={ready}>
      <div className="belt" aria-hidden="true" inert>
        <div className="belt-track">
          {row}
          {row}
        </div>
      </div>
    </Belt>
  )
}

const FACT = 'border-l border-[var(--color-border)] px-[26px] py-0.5 first:border-l-0 first:pl-0 max-md:flex max-md:items-baseline max-md:gap-2.5 max-md:border-0 max-md:p-0'
const FACT_N = 'block font-[family-name:var(--font-heading)] text-[26px] leading-[1.1] font-extrabold tabular-nums max-md:flex-[0_0_108px] max-md:text-xl'
const FACT_T = 'text-[13px] text-[var(--color-foreground)]/60 max-md:text-sm'

export default function HomePage() {
  return (
    <>
      <main className="flex-1 overflow-x-clip">
        <section className="relative isolate before:pointer-events-none before:absolute before:inset-[-72px_0_0] before:-z-10 before:bg-[radial-gradient(40%_40%_at_76%_74%,rgb(52_211_153/0.1),transparent_70%),radial-gradient(30%_42%_at_75%_30%,rgb(250_153_49/0.06),transparent_70%)] before:content-['']">
          <div className={`${pubIn} grid grid-cols-[minmax(0,1fr)] items-end gap-x-10 pt-9 pb-3 lg:grid-cols-[minmax(0,1fr)_520px] lg:[grid-template-areas:'t_v'_'f_v'] max-lg:[grid-template-areas:'t'_'f'_'v'] max-md:pt-[22px] max-md:pb-1`}>
            <div className="self-end [grid-area:t]">
              <p className="eyebrow mb-4 max-md:mb-3">
                <Puzzle aria-hidden="true" />
                Jeu de cartes à collectionner · en français
              </p>
              <h1 className="max-w-[620px] text-[62px] leading-[1.02] font-extrabold tracking-[-0.02em] text-balance max-md:text-[38px] max-md:leading-[1.04]">
                Chaque article de Wikipédia est <span className="text-[var(--color-accent)]">une carte.</span>
              </h1>
              <p className="mt-5 max-w-[560px] text-xl leading-[1.4] font-semibold max-md:mt-3.5 max-md:text-[17px]">
                {'Collectionne des cartes Wikipédia, ouvre des paquets et affronte tes amis\u202f!'}
              </p>
              <WithCards view={(s) => {
                const l = s?.byRarity.L[0]
                return l?.pageviews != null && (
                  <p className="mt-2.5 max-w-[540px] text-base leading-normal text-[var(--color-foreground)]/70 max-md:text-[15px]">
                    {`Sa rareté vient de ses vues\u00a0: consultée ${formatInt(l.pageviews)} fois le mois dernier, ${l.wikipedia_title} est `}
                    <b className="font-bold text-[var(--color-rarity-l)]">Légendaire</b>.
                  </p>
                )
              }} />
              <div className="mt-[30px] flex flex-wrap items-center gap-x-4 gap-y-3.5 max-md:mt-2.5">
                <Link href="/signup" className={`${play} max-md:hidden`}>Créer un compte</Link>
                <a href="#rarete" className={`${quiet} text-[15px] max-md:-ml-3`}>
                  {'Comment ça marche\u202f?'}
                  <ChevronDown aria-hidden="true" className="size-4" />
                </a>
              </div>
            </div>
            <div aria-hidden="true" inert className="[grid-area:v] max-lg:flex max-lg:justify-center max-md:mt-1 max-md:h-[334px] max-md:overflow-clip">
              <WithCards view={(s) => <HeroScene cards={s && [s.byRarity.UR[0], s.byRarity.SR[0], s.byRarity.L[0]]} />} />
            </div>
            <ul aria-label="Le jeu en chiffres" className="mt-9 flex flex-wrap gap-y-3 self-start [grid-area:f] max-md:mt-3.5 max-md:grid max-md:gap-0.5">
              <WithCards view={(s) => s && (
                <li className={FACT}>
                  <b className={FACT_N}>{formatInt(s.total)}</b>
                  <span className={FACT_T}>cartes, une par article</span>
                </li>
              )} />
              {/* M : taille et période des paquets ; une lecture en échec, les raretés ; en chargement, rien. */}
              <WithData load={rules} view={(r, ready) => (r ? [
                [formatInt(r.config.pack_size), 'cartes par paquet'],
                [formatHm(r.config.pack_period_s.free * 1000), 'pour un paquet gratuit'],
              ] : ready ? [
                [formatInt(RARITY.length), 'raretés, selon les vues'],
                [formatInt(MIN_VIEWS.L), 'vues par mois pour une Légendaire'],
              ] : []).map(([n, text]) => (
                <li key={text} className={FACT}>
                  <b className={FACT_N}>{n}</b>
                  <span className={FACT_T}>{text}</span>
                </li>
              ))} />
            </ul>
          </div>
        </section>

        <WithCards view={(s, ready) => <BeltView s={s} ready={ready} />} />

        <section id="rarete" className="scroll-mt-20 py-16 max-md:py-10">
          <div className={pubIn}>
            <SecHead icon={Eye} eyebrow="Rareté" title="Sa fréquentation fixe sa rareté">
              Plus un article est consulté sur Wikipédia en français, plus sa carte est rare. On compte ses vues du mois écoulé, de la
              Commune à la Légendaire.
            </SecHead>
            <WithCards view={(s) => <Ladder s={s} />} />
            {/* Notes de l'échelle (M .ld-notes) : RuleList en 38 px, chaque règle dans son cadre (variante * de Tailwind). */}
            <RuleList
              size={38}
              className="mt-6 gap-3.5 text-sm leading-[1.45] text-[var(--color-foreground)]/70 md:grid-cols-3 max-md:mt-[18px] max-md:gap-2.5 *:rounded-2xl *:border *:border-[var(--color-border)] *:bg-[var(--color-surface)] *:px-4 *:py-3.5"
              rules={[
                [Swords, 'atk', rule('Sa longueur fixe son attaque.', 'Plus l\'article est long, plus la carte frappe fort.')],
                [Shield, 'def', rule('Sa qualité fixe sa défense.', 'Un article soigné donne une carte solide.')],
                [RotateCcw, 'soft', rule('Les vues sont recomptées', '\u00a0: une carte peut changer de rareté. Ton exemplaire garde celle qu\'il avait en sortant du paquet.')],
              ]}
            />
          </div>
        </section>

        <Feature
          head={<SecHead icon={BookOpen} eyebrow="Collection" title={'Étiquettes et favoris\u00a0: range à ta façon'}>Des milliers de cartes, et chacune se retrouve en un instant.</SecHead>}
          items={[
            [Tag, 'soft', rule('Des étiquettes de couleur', 'sur tes exemplaires\u00a0: Sciences, Histoire, À échanger…')],
            [Star, 'soft', rule('Tes favoris', 'd\'un geste, sur chaque carte.')],
            [Bookmark, 'soft', rule('Une liste de souhaits', '\u00a0: tu es prévenu quand une carte voulue est mise en vente.')],
          ]}
          demo={<WithCards view={(s) => <CollectionDemo cards={s?.byRarity ?? null} />} />}
        />
        <Feature
          inv
          head={<SecHead icon={Handshake} eyebrow="Troc" title="Échange avec tes amis">Propose un échange à un ami, avec des cartes et des wikibidous de chaque côté. Il accepte, refuse, ou te répond par message.</SecHead>}
          items={[
            [Handshake, 'soft', rule('Entre amis', `, jusqu'à ${formatInt(MAX_CARDS)}\u00a0cartes et ${formatW(MAX_WB)} de chaque côté.`)],
            [Gavel, 'soft', rule('Au Marché', `, mets une carte aux enchères, de ${DURATIONS[0][1]} à ${DURATIONS[DURATIONS.length - 1][1]}.`)],
            [WCoin, 'soft', rule('Un doublon de trop\u202f?', 'Défausse-le contre 1 wikibidou.')],
          ]}
          demo={<WithCards view={(s) => <TradeDemo cards={s?.byRarity ?? null} />} />}
        />
        <Feature
          head={<SecHead icon={Swords} eyebrow="Bataille" title="Défie tes amis en bataille-quiz">Tes cartes se battent avec leurs statistiques, et toi avec ce que tu sais de leurs articles.</SecHead>}
          items={[
            [Layers, 'soft', rule('3 cartes chacun.', 'Tes PV sont la somme de leurs DEF.')],
            [BookOpen, 'soft', rule('Un QCM sur l\'article', 'de la carte qui t\'attaque. Dégâts\u00a0: ATK × mauvaises réponses ÷ nombre de questions.')],
            [Timer, 'soft', <WithRules key="q" view={(r) => {
              const q = r?.config.battle.quota_free
              return rule(q ? `${formatInt(q)} ${plural(q, 'défi')} par jour` : 'Des défis chaque jour', ', à lancer contre un ami.')
            }} />],
          ]}
          demo={<WithCards view={(s) => <BattleDemo cards={s?.byRarity ?? null} />} />}
        />
        <Feature
          inv
          head={<SecHead icon={Castle} eyebrow="Guildes" title="Rejoins une guilde">Un chat, de l&apos;entraide entre membres et un classement des guildes qui repart chaque lundi.</SecHead>}
          items={[
            [Gift, 'soft', <WithRules key="d" view={(r) => {
              const d = r?.config.guild.donations_per_day
              return rule('L\'entraide', `\u00a0: demande une carte, un membre te la donne${d ? `, jusqu'à ${formatInt(d)} ${plural(d, 'don')} par jour` : ''}.`)
            }} />],
            [Medal, 'soft', rule('Le classement de la semaine', '\u00a0: tes batailles gagnées font monter ta guilde.')],
          ]}
          demo={<WithCards view={(s) => <GuildDemo cards={s?.byRarity ?? null} />} />}
        />

        <section className="py-16 max-md:py-10">
          <div className={pubIn}>
            <SecHead icon={Trophy} eyebrow="Progresser" title="Succès et classements" center>
              <WithRules view={(r) => `${r ? formatInt(r.achievements) : 'Des'} succès à décrocher, un classement des joueurs et celui des guildes, chaque semaine.`} />
            </SecHead>
            <WithRules view={(r) => <ProgressDemo demo={r?.demo ?? null} />} />
          </div>
        </section>

        <section className="pt-4 pb-20 max-md:pt-2 max-md:pb-8">
          <div className={pubIn}>
            <div className="pack-stage grid items-center gap-12 rounded-2xl py-9 pr-14 pl-10 md:grid-cols-[340px_minmax(0,1fr)] max-md:gap-0 max-md:px-[18px] max-md:pt-2 max-md:pb-6">
              <div aria-hidden="true" className="max-md:flex max-md:h-[220px] max-md:justify-center max-md:overflow-clip">
                <PackScene className="scene-cta" />
              </div>
              <div className="grid justify-items-start gap-3.5">
                <h2 className="text-[40px] leading-[1.08] font-extrabold tracking-[-0.015em] text-balance max-md:text-[28px]">{'Ton premier paquet t\'attend'}</h2>
                <p className="max-w-[520px] text-base leading-[1.55] text-[var(--color-foreground)]/70 max-md:text-[15px]">
                  <WithRules view={(r) => `Crée ton compte et ouvre tes premières cartes. Ensuite, un paquet gratuit se recharge ${recharge(r)}${
                    r ? `, jusqu'à ${formatInt(r.config.pack_cap_default)} en réserve` : ''}, même quand tu n'es pas là.`} />
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-x-[22px] gap-y-3 max-md:mt-0">
                  <Link href="/signup" className={`${play} max-md:hidden`}>Créer un compte</Link>
                  <Link href="/login" className={`${link} gap-1 text-[15px]`}>
                    J&apos;ai déjà un compte
                    <ArrowRight aria-hidden="true" className="size-4" />
                  </Link>
                </div>
                <small className="text-[13px] text-[var(--color-foreground)]/60">Réservé aux 18 ans et plus.</small>
              </div>
            </div>
          </div>
        </section>
      </main>
      {/* Téléphone : l'appel reste à portée du pouce (M .acc-bbar) ; le gabarit réserve sa hauteur sous la page (app/globals.css). */}
      <div className="acc-bbar fixed inset-x-0 bottom-0 z-[60] border-t border-[var(--color-border)] bg-[var(--color-surface)]/96 px-4 pt-2.5 pb-[calc(10px+env(safe-area-inset-bottom,0px))] backdrop-blur-[10px] md:hidden">
        <Link href="/signup" className={`${play} w-full`}>Créer un compte</Link>
      </div>
    </>
  )
}
