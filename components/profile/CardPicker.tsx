'use client'

import { useEffect, useEffectEvent, useId, useRef, useState, type FormEvent } from 'react'
import { Card, showsImage } from '@/components/card/Card'
import { faceOf, type OwnedItem } from '@/components/card/CardModal'
import { useOwnedCards } from '@/components/card/useOwnedCards'
import { ghost } from '@/components/ui/button'
import { LoadError } from '@/components/ui/LoadError'
import { Loading } from '@/components/ui/Loading'
import { Modal } from '@/components/ui/Modal'

// Champ du sélecteur et du choix des cartes d'une bataille (DeckSlots).
export const field = 'min-h-11 w-full rounded-xl border border-[var(--color-foreground)]/40 bg-[var(--color-surface-light)] px-3 py-2.5 text-sm'

// Choix d'une de ses copies (/profile), lues par pages de 50 (useOwnedCards). Avatar : une copie sans image utilisable (M4b-6) reste
// visible, sans clic, légendée « Sans image » ; la vitrine prend toute copie (C17). onPick reçoit aussi la copie, et lève le texte d'un
// refus ou d'une issue incertaine : la modale le montre et reste ouverte.
export function CardPicker({ mode, onPick, onClose }: {
  mode: 'avatar' | 'showcase'
  onPick: (userCardId: string, item: OwnedItem) => Promise<void>
  onClose: () => void
}) {
  const id = useId()
  const title = useRef<HTMLHeadingElement>(null)
  const cards = useRef<HTMLUListElement>(null)
  // Après « Charger la suite », la première copie arrivée (son bouton), sinon le titre.
  const { list, failed, loading, error, setError, read, more, apply, retry, next } = useOwnedCards({}, { list: cards, target: 'h3 > button', fallback: title })
  // Un choix à la fois, jusqu'à sa réponse : garde, et ni Échap, ni voile, ni « Annuler ».
  const [busy, setBusy] = useState(false)
  const inflight = useRef(false)

  // Lue à l'ouverture et à chaque affichage (Activity compris), sous le filtre appliqué.
  const onShow = useEffectEvent(() => read(0))
  useEffect(() => onShow(), [])

  function filter(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    apply({ q: String(new FormData(e.currentTarget).get('q') ?? '').trim() })
  }

  async function pick(c: OwnedItem) {
    if (inflight.current) return
    inflight.current = true
    setBusy(true)
    setError(null)
    try {
      // Réussi : l'appelant ferme la modale.
      await onPick(c.id, c)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      inflight.current = false
      setBusy(false)
    }
  }

  const close = () => {
    if (!inflight.current) onClose()
  }

  const heading = { avatar: 'Choisir ton avatar', showcase: 'Choisir une carte pour la vitrine' }[mode]
  return (
    <Modal onClose={close} labelledBy={`${id}-title`} className="card-frame relative w-full max-w-3xl animate-fade-in-up space-y-4 p-6 max-h-[90vh] overflow-y-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 ref={title} id={`${id}-title`} tabIndex={-1} className="text-xl font-bold outline-none">{heading}</h2>
        <button type="button" aria-disabled={busy || undefined} onClick={close} className={ghost}>Annuler</button>
      </div>
      {/* Envoi sur Entrée (un seul champ : soumission implicite). */}
      <form role="search" onSubmit={filter}>
        <input type="search" name="q" aria-label="Filtrer mes cartes" className={field} />
      </form>
      {error && <p role="alert" className="text-sm font-medium text-red-400">{error}</p>}
      {failed ? (
        // « Réessayer » disparaît pendant la relecture : le focus passe au titre, jamais sur body.
        <LoadError onRetry={() => {
          title.current?.focus()
          retry()
        }} />
      ) : !list ? (
        <Loading label="Chargement de la collection" />
      ) : list.items.length ? (
        <>
          <ul ref={cards} className="flex flex-wrap justify-center gap-3">
            {list.items.map((c) => {
              const usable = mode !== 'avatar' || showsImage(c.card, true)
              return (
                <li key={c.id} className="flex flex-col items-center gap-1">
                  <Card card={faceOf(c)} size="grid" count={c.count} isShiny={c.is_shiny} onClick={usable ? () => void pick(c) : undefined} clickOff={busy} />
                  {!usable && <p className="text-xs text-[var(--color-foreground)]/70">Sans image</p>}
                </li>
              )
            })}
          </ul>
          {more && (
            <button type="button" aria-disabled={loading || undefined} onClick={() => next(list.items.length)} className={`${ghost} justify-center`}>
              Charger la suite
            </button>
          )}
        </>
      ) : (
        <p className="text-sm text-[var(--color-foreground)]/70">Aucune carte.</p>
      )}
    </Modal>
  )
}
