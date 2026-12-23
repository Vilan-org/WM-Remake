import { Crown } from 'lucide-react'
import Link from 'next/link'
import type { CSSProperties, ReactNode } from 'react'
import { formatInt, ordinal } from '@/lib/format'

// Une marche : rang servi (égalités : deux « 2e »), portrait décoratif, nom, chiffre fort et sous-texte ; href : la marche est un lien ;
// badge : posé sur le portrait (« Ta guilde »).
export type Step = { id: string; rank: number; name: string; strong: string; small: string; portrait: ReactNode; href?: string; badge?: ReactNode }

// Teinte de la marche par rang (M .marche : or, argent, cuivre) ; colonne par ordre d'arrivée, le premier au centre (M : 2, 1, 3).
const TINT: Record<number, string> = { 1: 'var(--color-coin)', 2: '#cbd5e1', 3: '#e3a46b' }
const SLOT = ['col-start-2', 'col-start-1', 'col-start-3']
// Portrait de 96 px cerclé de la teinte, 72 au téléphone (! : le blason pose sa taille en style).
const PORTRAIT = 'grid [&>*]:shadow-[0_0_0_3px_var(--color-surface),0_0_0_6px_var(--m)] max-md:[&>*]:size-[72px]! max-md:[&>*]:text-[28px] max-md:[&_svg]:size-9'
const STEP = 'row-span-2 grid min-w-0 grid-rows-subgrid rounded-xl'

// Podium (M .podium) des joueurs et des guildes : les trois premiers, dans l'ordre du DOM (lecture, Tab) et placés 2-1-3 à l'écran ;
// socles de 54 et 34 px ; noms et chiffres alignés sous les socles par une sous-grille. Chaque marche se lit « 1er : Alice 5 victoires »
// (g : « 1re » d'une guilde).
export function Podium({ steps, g = 'm' }: { steps: Step[]; g?: 'm' | 'f' }) {
  return (
    <ol className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)_minmax(0,1fr)] grid-rows-[auto_auto] gap-x-2.5 px-1 pt-[26px] max-md:gap-x-2 max-md:pt-6">
      {steps.slice(0, 3).map((s, i) => {
        const body = (
          <>
            <span aria-hidden="true" className="grid justify-items-center self-end">
              <span className="relative mb-3.5">
                {s.rank === 1 && <Crown className="absolute -top-8 left-1/2 size-[22px] -translate-x-1/2 fill-[var(--color-coin)]/25 text-[var(--color-coin)]" />}
                <span className={PORTRAIT}>{s.portrait}</span>
                {s.badge && <span className="absolute -top-3 left-1/2 -translate-x-1/2">{s.badge}</span>}
              </span>
              <span className={`grid w-full place-items-center rounded-t-[10px] border-t-[3px] border-(--m) bg-[var(--color-surface-light)] font-[family-name:var(--font-heading)] font-extrabold text-(--m) ${i === 0 ? 'h-[54px] text-2xl' : 'h-[34px] text-xl'}`}>
                {formatInt(s.rank)}
              </span>
            </span>
            <span className="grid min-w-0 content-start justify-items-center gap-px pt-2.5 text-center">
              <span className="sr-only">{`${ordinal(s.rank, g)}\u00a0: `}</span>
              <b className="line-clamp-2 max-w-full font-[family-name:var(--font-heading)] text-[15px] leading-tight font-bold wrap-anywhere group-hover:underline max-md:text-[13.5px]">{s.name}</b>
              <span className="font-[family-name:var(--font-heading)] text-base font-extrabold tabular-nums max-md:text-[15px]">{s.strong}</span>
              <small className="text-[12.5px] text-[var(--color-foreground)]/70 max-md:text-xs">{s.small}</small>
            </span>
          </>
        )
        return (
          <li key={s.id} className={`row-[1/span_2] grid min-w-0 grid-rows-subgrid ${SLOT[i]}`} style={{ '--m': TINT[s.rank] } as CSSProperties}>
            {s.href ? <Link href={s.href} className={`${STEP} group`}>{body}</Link> : <div className={STEP}>{body}</div>}
          </li>
        )
      })}
    </ol>
  )
}

// En-tête d'un panneau « Ta position » ou « Ta guilde » (M .pos) : portrait, place en grand, une ligne dessous.
export function Place({ portrait, place, children }: { portrait?: ReactNode; place?: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3.5">
      {portrait}
      <div className="min-w-0">
        {place && <p className="big font-[family-name:var(--font-heading)]">{place}</p>}
        <p className="mt-1.5 text-[13px] text-[var(--color-foreground)]/70 wrap-anywhere">{children}</p>
      </div>
    </div>
  )
}

// Chiffre d'un panneau (M .stat) : le nombre en grand, son libellé dessous, sur surface claire ; accent : la tuile du rang (M .stat.rang,
// héros de /guild), voile et liseré émeraude.
export function Stat({ n, label, accent = false }: { n: string; label: string; accent?: boolean }) {
  return (
    <p className={`grid gap-1 rounded-[14px] p-3.5 ${accent ? 'bg-[var(--color-accent)]/8 shadow-[inset_0_0_0_1px_rgb(52_211_153/0.3)]' : 'bg-[var(--color-surface-light)]'}`}>
      <b className="stat font-[family-name:var(--font-heading)] text-[22px]">{n}</b>
      <small className="text-[12.5px] text-[var(--color-foreground)]/70">{label}</small>
    </p>
  )
}
