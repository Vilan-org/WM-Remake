'use client'

import { Check, Hourglass, Shield } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useEffectEvent, useId, useRef, useState, type FormEvent } from 'react'
import { Card } from '@/components/card/Card'
import { faceOf, type OwnedItem } from '@/components/card/CardModal'
import { PickBox } from '@/components/card/PickBox'
import { SIZES } from '@/components/card/sizes'
import { useOwnedCards } from '@/components/card/useOwnedCards'
import { SORTS } from '@/components/collection/CollectionToolbar'
import { ghost, link, playSm, playSmOff } from '@/components/ui/button'
import { control } from '@/components/ui/field'
import { LoadError } from '@/components/ui/LoadError'
import { Loading } from '@/components/ui/Loading'
import { formatInt } from '@/lib/format'
import { hint } from './ArenaParts'

// Tris du choix des cartes (M .tri) : DEF d'abord (les PV), puis ATK et Rareté, valeurs de /api/my-collection.
const DECK_SORTS = SORTS.filter(([v]) => v === 'def' || v === 'atk' || v === 'rarity').reverse()
const field = `${control} w-full py-2.5`
const def = (c: OwnedItem) => faceOf(c).def ?? 0

// Choix des 3 cartes (D:528, M5a-11), au dessin « jeu » (M bataille--deck) : une case par carte de ma collection (deux copies, une case),
// recherche (Entrée) et tri lus par le serveur, pages de 50 (useOwnedCards) ; au pied, collé en bas, les cartes cochées, les PV du deck en
// direct (somme des DEF) et « Valider mon deck ». Aucune requête d'écriture avant lui ; état local : le poll de l'arène ne le touche pas.
// Trois cochées : les autres cases s'éteignent (aria-disabled, garde), décrites par la raison.
export function DeckSlots({ against, busy, onSubmit }: { against: string; busy: boolean; onSubmit: (copies: string[]) => void }) {
  const id = useId()
  const title = useRef<HTMLHeadingElement>(null)
  const query = useRef<HTMLInputElement>(null)
  const grid = useRef<HTMLUListElement>(null)
  // Après « Charger la suite », la case de la première carte arrivée, sinon le titre.
  const { list, failed, loading, error, read, more, apply, retry, next } = useOwnedCards({ sort: 'def' }, { list: grid, target: 'input[type=checkbox]', fallback: title })
  const [sort, setSort] = useState('def')
  // Copies retenues, dans l'ordre des coches (l'ordre du deck envoyé).
  const [picked, setPicked] = useState<OwnedItem[]>([])

  // Lue à l'affichage (Activity compris), sous le filtre appliqué.
  const onShow = useEffectEvent(() => read(0))
  useEffect(() => onShow(), [])

  const search = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    apply({ q: String(new FormData(e.currentTarget).get('q') ?? '').trim(), sort })
  }
  const resort = (v: string) => {
    setSort(v)
    apply({ q: query.current?.value.trim() ?? '', sort: v })
  }

  // Une case par carte : la première copie listée la porte (les pages arrivent par copie).
  const shown = list?.items.filter((c, i, a) => a.findIndex((x) => x.card_id === c.card_id) === i) ?? []
  const full = picked.length >= 3
  const off = busy || !full
  const hp = picked.reduce((sum, c) => sum + def(c), 0)
  const toggle = (c: OwnedItem) => setPicked((p) => (p.some((x) => x.card_id === c.card_id) ? p.filter((x) => x.card_id !== c.card_id) : p.length < 3 ? [...p, c] : p))

  return (
    <section aria-labelledby={`${id}-title`} className="grid gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 ref={title} id={`${id}-title`} tabIndex={-1} className="font-[family-name:var(--font-heading)] text-lg font-bold outline-none">Choisis tes 3 cartes</h3>
        <p className={hint}>3 cartes différentes · tes PV = la somme de leurs DEF</p>
      </div>
      {/* Grille : le tri prend sa largeur, le champ le reste (w-full de `field` dans une piste auto). */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
        {/* Envoi sur Entrée (un seul champ : soumission implicite). Pas le texte de la recherche de la Collection (règle 9). */}
        <form role="search" onSubmit={search}>
          <input ref={query} type="search" name="q" data-first="" aria-label="Filtrer mes cartes" placeholder="Filtrer mes cartes" className={`${field} placeholder:text-[var(--color-foreground)]/60`} />
        </form>
        <select aria-label="Trier par" value={sort} onChange={(e) => resort(e.target.value)} className={field}>
          {DECK_SORTS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </select>
      </div>
      {error && <p role="alert" className="text-sm font-medium text-red-400">{error}</p>}
      {failed ? (
        // « Réessayer » disparaît pendant la relecture : le focus passe au titre, jamais sur body.
        <LoadError onRetry={() => {
          title.current?.focus()
          retry()
        }} />
      ) : !list ? (
        <Loading label="Chargement de la collection" />
      ) : shown.length ? (
        <>
          <ul ref={grid} className="isolate flex flex-wrap justify-center gap-3 [&_input]:scroll-mb-64">
            {shown.map((c) => {
              const checked = picked.some((x) => x.card_id === c.card_id)
              const lock = full && !checked
              return (
                <li key={c.card_id} className="relative">
                  <Card card={faceOf(c)} size="grid" count={c.count} isShiny={c.is_shiny} />
                  <PickBox label={faceOf(c).wikipedia_title} checked={checked} off={busy || lock} dim={lock}
                    describedBy={lock ? `${id}-full` : undefined} onToggle={() => toggle(c)} />
                </li>
              )
            })}
          </ul>
          {more && (
            <button type="button" aria-disabled={loading || undefined} onClick={() => next(shown.length)} className={`${ghost} justify-center`}>
              Charger la suite
            </button>
          )}
        </>
      ) : (
        <p className={hint}>Aucune carte.</p>
      )}
      <p id={`${id}-full`} hidden>{'Tu as tes 3 cartes\u00a0: décoche-en une pour en changer.'}</p>
      {/* Pied collé en bas de la zone qui défile (M .tray, .dock) : les cartes retenues, les PV en direct, la validation ; dans le cadre de
          l'arène, dont il reprend la marge au téléphone (max-sm). */}
      <div className="dock grid gap-3 max-sm:-mx-3 max-sm:px-3">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <ul aria-label="Cartes retenues" className="flex gap-2">
            {[0, 1, 2].map((n) => (
              <li key={n}>
                {picked[n] ? <Card card={faceOf(picked[n])} size="mini" /> : <span aria-hidden="true" className={`block ${SIZES.mini.root} border-2 border-dashed border-[var(--color-foreground)]/30`} />}
                {!picked[n] && <span className="sr-only">Libre</span>}
              </li>
            ))}
          </ul>
          <div className="grid min-w-0 gap-0.5">
            <p aria-live="polite" className="grid">
              <span className="eyebrow">PV de ton deck<span className="sr-only">{'\u00a0:'}</span></span>
              <b className="stat flex items-center gap-1.5 font-[family-name:var(--font-heading)]">
                <Shield aria-hidden="true" className="size-5 text-blue-300" />{` ${formatInt(hp)}`}
              </b>
            </p>
            {picked.length > 1 && <p className={`${hint} tabular-nums`}>{picked.map((c) => formatInt(def(c))).join(' + ')}</p>}
          </div>
          <button
            type="button"
            aria-disabled={off || undefined}
            // Inactif : sa raison (moins de 3 cartes).
            aria-describedby={full ? undefined : `${id}-need`}
            onClick={() => { if (!off) onSubmit(picked.map((c) => c.id)) }}
            className={`${full ? playSm : playSmOff} ml-auto max-sm:w-full`}
          >
            <Check aria-hidden="true" className="size-5 shrink-0" />
            Valider mon deck
          </button>
        </div>
        {full ? (
          <p className={`flex gap-2 ${hint}`}>
            <Hourglass aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-amber-400" />
            {`Après validation\u00a0: en attente de ${against}, puis la bataille commence.`}
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-x-3">
            <p id={`${id}-need`} className={hint}>Il te faut 3 cartes différentes de ta collection.</p>
            <Link href="/pulls" className={link}>Ouvrir des paquets</Link>
          </div>
        )}
      </div>
    </section>
  )
}
