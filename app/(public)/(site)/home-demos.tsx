import { ArrowLeftRight, Check, Gift, Hourglass, Medal, MessageCircle, Star, Trophy, X, type LucideIcon } from 'lucide-react'
import type { CSSProperties, ReactNode } from 'react'
import { CardView } from '@/components/card/Card'
import type { CatalogCard } from '@/components/card/CardModal'
import { Avatar } from '@/components/ui/Avatar'
import { Badge } from '@/components/ui/Badge'
import { Bar, Gauge } from '@/components/ui/Bar'
import { claim, dangerLine, line, okLine, quiet } from '@/components/ui/button'
import { GuildCrest } from '@/components/ui/GuildCrest'
import { WCoin } from '@/components/ui/WCoin'
import { formatInt, formatW, frenchSpaces } from '@/lib/format'
import type { PublicRules } from '@/lib/public-rules'
import type { Showcase } from '@/lib/catalog-cache'
import { Shown } from './scenes'

// Démonstrations de l'accueil (M accueil.html, sections Collection, Troc, Bataille, Guildes, Progresser) : des écrans du jeu en petit,
// décor inerte (aria-hidden et inert chez l'appelant), avec de vraies cartes du catalogue ; joueurs et guilde inventés, aux noms neutres
// (jamais ceux de la démo de l'original ni de M).
type Cards = Showcase['byRarity'] | null
const at = (c: Cards, code: keyof Showcase['byRarity'], i = 0): CatalogCard | undefined => c?.[code][i]

// Cadre d'une démonstration (M .panel.feat-v).
export function Demo({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div aria-hidden="true" inert className={`card-frame min-w-0 rounded-3xl p-[22px] shadow-[0_30px_60px_-30px_rgb(0_0_0/0.8)] max-md:rounded-[20px] max-md:p-3.5 ${className}`}>
      {children}
    </div>
  )
}

// Étiquette de couleur (M .etq) : teinte --t.
function Tag({ name, hue, on, sm }: { name: string; hue: string; on?: boolean; sm?: boolean }) {
  return (
    <span
      style={{ '--t': hue } as CSSProperties}
      className={`inline-flex items-center rounded-full font-semibold whitespace-nowrap text-[color-mix(in_oklab,var(--t)_62%,white)] ${sm ? 'h-6 px-2 text-[11.5px]' : 'h-8 px-3 text-[13px]'} ${
        on ? 'bg-[color-mix(in_oklab,var(--t)_26%,transparent)] shadow-[inset_0_0_0_1.5px_var(--t)]' : 'bg-[color-mix(in_oklab,var(--t)_13%,transparent)] shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--t)_38%,transparent)]'
      }`}
    >
      {`#${name}`}
    </span>
  )
}
const SCI = '#60a5fa'
const HIS = '#fbbf24'
const ECH = '#34d399'

export function CollectionDemo({ cards }: { cards: Cards }) {
  const rows: [CatalogCard | undefined, { starred?: boolean; count?: number }, [string, string][], boolean][] = [
    [at(cards, 'R'), { starred: true }, [['Histoire', HIS], ['À échanger', ECH]], false],
    [at(cards, 'PC'), { count: 2 }, [['Histoire', HIS], ['Sciences', SCI]], false],
    [at(cards, 'SR'), { starred: true }, [['Sciences', SCI]], true],
  ]
  return (
    <Demo>
      <div className="mb-5 flex flex-wrap items-center gap-2 max-md:mb-3.5 max-md:gap-1.5">
        <Tag name="Sciences" hue={SCI} />
        <Tag name="Histoire" hue={HIS} on />
        <Tag name="À échanger" hue={ECH} />
        <span className="ml-auto inline-flex h-[34px] items-center gap-1.5 rounded-full border border-[var(--color-border)] px-3 text-[13px] font-semibold max-md:ml-0">
          <Star className="size-4 text-amber-200" />
          Favoris
        </span>
      </div>
      <ul className="grid grid-cols-3 gap-[18px] max-md:grid-cols-2 max-md:gap-3">
        {rows.map(([card, extra, tags, faded], i) => (
          <li key={i} className={`grid content-start gap-2.5 ${faded ? 'opacity-40 max-md:hidden' : ''}`}>
            <div className="@container">
              {card ? <CardView card={card} size="scene" owned hideSensitive={false} {...extra} /> : <Shown card={null} />}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {tags.map(([name, hue]) => <Tag key={name} name={name} hue={hue} sm />)}
            </div>
          </li>
        ))}
      </ul>
    </Demo>
  )
}

// Un côté de l'offre (M .cote) : son titre, ses cartes, ses wikibidous.
function Side({ title, card, w, mine }: { title: string; card: CatalogCard | undefined; w?: number; mine?: boolean }) {
  return (
    <div className={`flex min-w-0 flex-col gap-3 rounded-2xl p-3.5 max-md:p-3 ${mine ? 'bg-[var(--color-surface-light)]' : 'bg-[var(--color-accent)]/5 shadow-[inset_0_0_0_1px_rgb(52_211_153/0.28)]'}`}>
      <h4 className="text-[11.5px] leading-4 font-semibold tracking-[0.07em] text-[var(--color-foreground)]/70 uppercase">{title}</h4>
      <div className="flex flex-1 items-center justify-center gap-3.5">
        <Shown card={card} className="w-[124px]" />
        {w && (
          <div className="grid justify-items-center gap-1.5">
            <span className="grid size-12 place-items-center rounded-[14px] bg-[var(--color-coin)]/12">
              <WCoin className="size-7 text-amber-300" />
            </span>
            <b className="font-[family-name:var(--font-heading)] text-lg font-extrabold">{`+${formatW(w)}`}</b>
          </div>
        )}
      </div>
    </div>
  )
}

export function TradeDemo({ cards }: { cards: Cards }) {
  return (
    <Demo>
      <div className="mb-4 flex items-center gap-3">
        <Avatar url={null} name="Lynx" size="md" />
        <div>
          <h3 className="text-[17px] leading-tight font-bold">De Lynx</h3>
          <p className="mt-1 flex items-center gap-2 text-[12.5px] text-[var(--color-foreground)]/60">
            <Badge tone="gold">
              <Hourglass />
              En attente
            </Badge>
            il y a 25 min
          </p>
        </div>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_44px_minmax(0,1fr)] items-stretch gap-3 max-md:grid-cols-1 max-md:gap-2">
        <Side title="Lynx offre" card={at(cards, 'R', 1)} w={40} />
        <div className="grid place-items-center">
          <span className="grid size-11 place-items-center rounded-full bg-[var(--color-background)] text-[var(--color-accent-light)] shadow-[inset_0_0_0_1px_var(--color-border)] max-md:rotate-90">
            <ArrowLeftRight className="size-5" />
          </span>
        </div>
        <Side title="En échange de" card={at(cards, 'SR', 1)} mine />
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2.5 border-t border-[var(--color-border)] pt-4">
        <span className={okLine}><Check className="size-4" />Accepter</span>
        <span className={dangerLine}><X className="size-4" />Refuser</span>
        <span className={line}><ArrowLeftRight className="size-4" />Contre-offre</span>
        <span className={`${quiet} md:ml-auto`}><MessageCircle className="size-4" />Message</span>
      </div>
    </Demo>
  )
}

// Un camp du face-à-face (M .bt-cote) : joueur, trois cartes, PV de départ (somme des DEF).
function Camp({ name, deck, right }: { name: string; deck: (CatalogCard | undefined)[]; right?: boolean }) {
  const pv = deck.reduce((n, c) => n + (c?.def ?? 0), 0)
  return (
    <div className={`grid min-w-0 gap-2.5 ${right ? 'md:justify-items-end' : ''}`}>
      <div className={`flex items-center gap-2.5 font-[family-name:var(--font-heading)] text-[15px] font-bold ${right ? 'md:flex-row-reverse' : ''}`}>
        <Avatar url={null} name={name} size="xs" />
        {name}
      </div>
      <div className="flex gap-1.5">
        {deck.map((c, i) => <Shown key={i} card={c} className="w-16" />)}
      </div>
      {pv > 0 && (
        <div className="flex w-full items-center gap-2">
          <Bar p={1} className="h-2 flex-1" />
          <span className="text-xs font-semibold whitespace-nowrap text-[var(--color-foreground)]/70 tabular-nums">{`${formatInt(pv)}\u202fPV`}</span>
        </div>
      )}
    </div>
  )
}

export function BattleDemo({ cards }: { cards: Cards }) {
  const mine = [at(cards, 'UR'), at(cards, 'R', 2), at(cards, 'C')]
  const theirs = [at(cards, 'L'), at(cards, 'PC', 1), at(cards, 'SR', 2)]
  const attack = theirs[0]
  const options = [attack, mine[0], mine[1], theirs[1]].filter((c): c is CatalogCard => !!c)
  return (
    <Demo>
      <div className="grid grid-cols-[minmax(0,1fr)_44px_minmax(0,1fr)] items-center gap-3.5 max-md:grid-cols-1 max-md:gap-2">
        <Camp name="Mésange" deck={mine} />
        <span className="grid size-11 place-items-center justify-self-center rounded-full bg-[var(--color-background)] font-[family-name:var(--font-heading)] text-sm font-extrabold text-[var(--color-foreground)]/80 shadow-[inset_0_0_0_1px_var(--color-border)] max-md:size-9 max-md:text-xs">
          VS
        </span>
        <Camp name="Lynx" deck={theirs} right />
      </div>
      {attack && (
        <div className="mt-[18px] border-t border-[var(--color-border)] pt-4">
          <div className="flex items-center gap-3 text-sm leading-snug text-[var(--color-foreground)]/80">
            <span className="shrink-0">
              <CardView card={attack} size="mini" hideSensitive={false} />
            </span>
            <span>
              <b className="font-semibold text-[var(--color-foreground)]">Lynx</b> attaque avec{' '}
              <b className="font-semibold text-[var(--color-foreground)]">{attack.wikipedia_title}</b>
              {attack.atk != null && `, ${formatInt(attack.atk)}\u202fATK.`}
              <small className="block font-[family-name:var(--font-heading)] text-[13px] font-bold text-red-300">Chaque erreur te coûte des PV</small>
            </span>
          </div>
          <h3 className="mt-3.5 text-xl leading-tight font-extrabold max-md:text-lg">
            <small className="mb-1 block text-[12.5px] font-semibold text-[var(--color-foreground)]/60">Question 1</small>
            {'Quel article cette carte illustre-t-elle\u202f?'}
          </h3>
          <ul className="mt-3 grid grid-cols-2 gap-2 max-sm:grid-cols-1">
            {options.map((c, i) => (
              <li key={c.id} className="flex min-h-11 items-center gap-2.5 rounded-xl bg-[var(--color-surface-light)] px-2.5 py-1.5 text-sm font-semibold wrap-anywhere shadow-[inset_0_0_0_1px_var(--color-border)]">
                <span className="grid size-[26px] shrink-0 place-items-center rounded-lg font-[family-name:var(--font-heading)] text-xs font-extrabold text-[var(--color-foreground)]/70 shadow-[inset_0_0_0_1px_rgb(242_244_243/0.4)]">
                  {'ABCD'[i]}
                </span>
                {c.wikipedia_title}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Demo>
  )
}

export function GuildDemo({ cards }: { cards: Cards }) {
  const asked = at(cards, 'UR', 1)
  const title = asked?.wikipedia_title ?? 'cette carte'
  const bubble = (name: string, text: string) => (
    <li className="flex items-end gap-2">
      <Avatar url={null} name={name} size="xs" />
      <div className="max-w-[85%] rounded-2xl rounded-bl-md bg-[var(--color-surface-light)] px-3 py-2 text-sm leading-snug">
        <b className="block text-[12.5px] text-[var(--color-accent-light)]">{name}</b>
        <p className="wrap-anywhere">{text}</p>
      </div>
    </li>
  )
  return (
    <Demo>
      <div className="flex items-center gap-3.5">
        <GuildCrest name="Les Bibliophiles" size={56} />
        <div className="min-w-0 flex-1">
          <h3 className="text-[22px] leading-tight font-extrabold max-md:text-[19px]">Les Bibliophiles</h3>
          <p className="mt-0.5 text-[13px] text-[var(--color-foreground)]/60">12 membres</p>
        </div>
      </div>
      <ol className="mt-[18px] grid gap-2.5 border-t border-[var(--color-border)] pt-[18px]">
        {bubble('Mésange', `Quelqu'un a ${title} en double\u202f? Je viens de la demander en entraide.`)}
        {bubble('Corail', 'Oui, j\'en ai trois\u202f! Je te la donne.')}
      </ol>
      <div className="mt-3.5 flex items-center gap-3 rounded-2xl border border-dashed border-[var(--color-accent)]/45 bg-[var(--color-accent)]/5 py-3 pr-3 pl-3.5">
        {asked && (
          <span className="shrink-0">
            <CardView card={asked} size="mini" hideSensitive={false} />
          </span>
        )}
        <p className="min-w-0 flex-1 text-sm leading-snug wrap-anywhere">
          <b>{`Mésange demande ${title}`}</b>
          <small className="block text-[12.5px] text-[var(--color-foreground)]/60">Entraide de la guilde</small>
        </p>
        <span className={claim}>
          <Gift className="size-4" />
          Donner
        </span>
      </div>
    </Demo>
  )
}

// Panneau de la section Progresser (M .prog-cols .panel).
function Panel({ icon: Icon, title, note, children }: { icon: LucideIcon; title: string; note: string; children: ReactNode }) {
  return (
    <section className="card-frame panel pb-2.5 max-md:px-3.5 max-md:pb-1.5">
      <div className="panel-h">
        <h3 className="inline-flex items-center gap-2 text-[17px] leading-tight font-bold">
          <Icon className="size-5 text-[var(--color-accent)]" />
          {title}
        </h3>
        <small>{note}</small>
      </div>
      <ul className="grid">{children}</ul>
    </section>
  )
}
const ROW = 'flex min-h-14 items-center gap-3 border-t border-[var(--color-border)] py-2.5 first:border-t-0'

// Trois succès du jeu (first_l, wins_5, cards_250 : titre, but, gain et seuil lus par wm.public_rules, typographie à l'affichage, V11) et un
// classement d'exemple ; sans la lecture, le classement seul.
export function ProgressDemo({ demo }: { demo: PublicRules['demo'] | null }) {
  const { first_l: l, wins_5: w, cards_250: c } = demo ?? {}
  const success: [PublicRules['demo']['wins_5'] | undefined, ReactNode, number?][] = [
    [l, <Badge key="b" tone="accent"><Check />Réclamé</Badge>],
    [w, <span key="c" className={claim}>Réclamer<WCoin className="size-4 text-amber-300" />{w && formatInt(w.reward)}</span>],
    [c, <span key="w" className="inline-flex items-center gap-1 text-sm font-bold"><WCoin className="size-4 text-amber-300" />{c && formatInt(c.reward)}</span>,
      c && Math.round(c.threshold * 0.73)], // jauge d'exemple : 183 sur 250
  ]
  const board: [string, number, number][] = [['Ardoise', 212, 9860], ['Corail', 198, 9415], ['Lynx', 187, 8990]]
  return (
    <div aria-hidden="true" inert className="grid gap-5 md:grid-cols-2 max-md:gap-3.5">
      {demo && <Panel icon={Trophy} title="Succès" note="récompenses en wikibidous">
        {success.map(([a, right, done]) => a && (
          <li key={a.title} className={ROW}>
            <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${done ? 'bg-[var(--color-surface-light)] text-[var(--color-foreground)]/60' : 'bg-[var(--color-coin)]/12 text-[var(--color-coin)]'}`}>
              <Trophy className="size-5" />
            </span>
            <span className="min-w-0 flex-1">
              <b className="block text-sm">{frenchSpaces(a.title)}</b>
              <small className="block text-[12.5px] text-[var(--color-foreground)]/60">{frenchSpaces(a.description)}</small>
              {done && <Gauge n={done} of={a.threshold} className="mt-1.5 max-w-60" />}
            </span>
            {right}
          </li>
        ))}
      </Panel>}
      <Panel icon={Medal} title="Classement" note="joueurs et guildes">
        {board.map(([name, wins, pts], i) => (
          <li key={name} className={ROW}>
            <span className={`w-5 text-center font-[family-name:var(--font-heading)] font-extrabold ${i ? '' : 'text-[var(--color-coin)]'}`}>{i + 1}</span>
            <Avatar url={null} name={name} size="md" />
            <span className="min-w-0 flex-1">
              <b className="block text-sm">{name}</b>
              <small className="block text-[12.5px] text-[var(--color-foreground)]/60">{`${wins} victoires`}</small>
            </span>
            <span className="font-[family-name:var(--font-heading)] text-sm font-bold whitespace-nowrap tabular-nums">{`${formatInt(pts)}\u202fpts`}</span>
          </li>
        ))}
        <li className={ROW}>
          <span className="w-5" />
          <GuildCrest name="Les Bibliophiles" size={38} />
          <span className="min-w-0 flex-1">
            <b className="block text-sm">Les Bibliophiles</b>
            <small className="block text-[12.5px] text-[var(--color-foreground)]/60">1re guilde de la semaine</small>
          </span>
          <span className="font-[family-name:var(--font-heading)] text-sm font-bold whitespace-nowrap tabular-nums">{`${formatInt(21300)}\u202fpts`}</span>
        </li>
      </Panel>
    </div>
  )
}
