'use client'

import { Clock, Layers, Library, Sparkles, Star, Trophy, type LucideIcon } from 'lucide-react'
import { useEffect, useId, useRef, useState, type CSSProperties } from 'react'
import { Card } from '@/components/card/Card'
import { faceOf, type OwnedItem } from '@/components/card/CardModal'
import { ReadError } from '@/components/ui/Section'
import { api } from '@/lib/api'
import { formatAgo, formatInt, frenchSpaces } from '@/lib/format'
import { rarityOf, type RarityCode } from '@/lib/rarity'

// GET /api/my-collection/progress (wm.collection_progress, 2410) : copies, cartes différentes, les six succès de collection les plus proches.
type Next = { achievement_id: string; title: string; metric: string; rarity: RarityCode | null; value: number; threshold: number }
type Progress = { cards: number; distinct: number; next: Next[] }
type Read = { progress: Progress; last: OwnedItem[] }

// Icône d'un succès sans rareté (métriques de wm.achievement_rules, 2050) ; le trophée pour une métrique inconnue.
const ICONS: Record<string, LucideIcon> = { cards_total: Layers, distinct_cards: Library, shiny_copies: Sparkles, showcase_full: Star }

// Copie arrivée depuis la visite d'avant (new_since de POST /api/my-collection/seen) : null, première visite, tout est nouveau ;
// undefined, visite pas encore enregistrée (ou en échec), rien n'est marqué. Même règle que wm.my_collection_new.
export const arrivedSince = (since: number | null | undefined, iso: string | undefined): boolean =>
  since !== undefined && !!iso && (since === null || Date.parse(iso) > since)

type Props = {
  // Relu à chaque relecture de la grille (défausse, vente, étiquettes) : les totaux suivent.
  version: number
  since: number | null | undefined
}

// Bandeau bilan de la Collection (M .progress, V6) : totaux, anneaux vers les six succès les plus proches, cinq dernières copies.
// Les deux lectures vont ensemble : une seule en échec (ou un 2xx illisible) et le bandeau le dit, la grille reste.
export function CollectionProgress({ version, since }: Props) {
  const id = useId()
  const [data, setData] = useState<Read | null>(null)
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const root = useRef<HTMLElement>(null)
  // « Réessayer » disparaît avec l'échec : le focus passe au bandeau, jamais sur body.
  const refocus = useRef(false)

  useEffect(() => {
    let live = true
    Promise.all([api<Progress | null>('/api/my-collection/progress'), api<{ collection?: OwnedItem[] } | null>('/api/my-collection?sort=obtained_at&limit=5&page=0')])
      .then(([p, l]) => {
        if (!live) return
        // Chaque copie avec sa date d'obtention : « Dernières obtenues · il y a … » la met en forme.
        const ok = typeof p?.cards === 'number' && typeof p.distinct === 'number' && Array.isArray(p.next) && Array.isArray(l?.collection)
          && l.collection.every((c) => !Number.isNaN(Date.parse(c.obtained_at ?? '')))
        if (ok) setData({ progress: p, last: l.collection! })
        setFailed(!ok)
      }, () => { if (live) setFailed(true) })
    return () => { live = false }
  }, [version, retry])

  useEffect(() => {
    if (!refocus.current || failed || !data) return
    refocus.current = false
    if (!document.activeElement || document.activeElement === document.body) root.current?.focus()
  }, [data, failed])

  const p = data?.progress
  const last = data?.last ?? []
  return (
    <section
      ref={root}
      tabIndex={-1}
      aria-labelledby={`${id}-t`}
      data-ready={data || failed ? '' : undefined}
      className="card-frame panel grid items-center gap-x-7 gap-y-3 outline-none max-md:px-3.5 max-md:py-3 md:grid-cols-[auto_minmax(0,1fr)] min-[73.75rem]:grid-cols-[auto_minmax(0,1fr)_auto]"
    >
      <h2 id={`${id}-t`} className="sr-only">Ta progression</h2>
      {failed ? (
        <div className="md:col-span-full">
          <ReadError
            onRetry={() => {
              refocus.current = true
              setRetry((r) => r + 1)
            }}
          >
            Progression indisponible.
          </ReadError>
        </div>
      ) : p ? (
        <>
          <div className="flex flex-wrap items-baseline gap-x-2 md:block md:border-r md:border-[var(--color-border)] md:pr-7">
            <p className="big">
              {formatInt(p.cards)}{' '}
              <small className="text-sm font-semibold text-[var(--color-foreground)]/80 md:text-base">{p.cards > 1 ? 'cartes' : 'carte'}</small>
            </p>
            <p className="text-sm text-[var(--color-foreground)]/70 md:mt-2">
              <span aria-hidden="true" className="md:hidden">· </span>
              {formatInt(p.distinct)} différente{p.distinct > 1 ? 's' : ''}
            </p>
          </div>
          {p.next.length > 0 && (
            <div className="min-w-0 border-t border-[var(--color-border)] pt-3 md:border-t-0 md:pt-0">
              <p className="eyebrow mb-3 max-md:hidden"><Trophy aria-hidden="true" />Vers le prochain succès</p>
              <ul className="flex flex-wrap justify-between gap-x-1 gap-y-3 md:justify-start md:gap-x-6">
                {p.next.map((a) => <Ring key={a.achievement_id} a={a} />)}
              </ul>
            </div>
          )}
          {last.length > 0 && (
            <div className="max-md:hidden md:col-span-full md:border-t md:border-[var(--color-border)] md:pt-4 min-[73.75rem]:col-span-1 min-[73.75rem]:border-t-0 min-[73.75rem]:border-l min-[73.75rem]:pt-0 min-[73.75rem]:pl-7">
              <p className="eyebrow mb-3">
                <Clock aria-hidden="true" />
                Dernières obtenues
                <span className="font-medium tracking-normal normal-case">· {formatAgo(last[0].obtained_at!)}</span>
              </p>
              <ul className="flex gap-2">
                {last.map((c) => (
                  <li key={c.id} className="relative">
                    <Card card={faceOf(c)} size="mini" />
                    {arrivedSince(since, c.obtained_at) && (
                      <>
                        <span aria-hidden="true" className="absolute -top-1 -right-1 size-[11px] rounded-full bg-[var(--color-accent)] ring-2 ring-[var(--color-surface)]" />
                        <span className="sr-only">Nouvelle</span>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      ) : null}
    </section>
  )
}

// Un anneau : la teinte de la rareté pour un succès de rareté (son code au centre), l'accent sinon (une icône) ; le nom au survol et lu.
function Ring({ a }: { a: Next }) {
  const name = frenchSpaces(a.title)
  const Icon = ICONS[a.metric] ?? Trophy
  const style = { '--p': a.value / a.threshold, '--rc': a.rarity ? `var(--color-rarity-${rarityOf(a.rarity).css})` : 'var(--color-accent)' } as CSSProperties
  return (
    <li title={name} className="flex flex-col items-center gap-1.5">
      <span aria-hidden="true" className="dial" style={style}>
        {a.rarity ? (
          <b className="font-[family-name:var(--font-heading)] text-xs font-extrabold text-(--rc) md:text-sm">{a.rarity}</b>
        ) : (
          <Icon className="size-4 text-(--rc) md:size-5" />
        )}
      </span>
      <small aria-hidden="true" className="font-[family-name:var(--font-heading)] text-[11px] font-bold text-[var(--color-foreground)]/80 tabular-nums md:text-xs">
        {formatInt(a.value)} / {formatInt(a.threshold)}
      </small>
      <span className="sr-only">{`${name}\u00a0: ${formatInt(a.value)} sur ${formatInt(a.threshold)}`}</span>
    </li>
  )
}
