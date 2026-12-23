'use client'

import { Sparkles } from 'lucide-react'
import { useEffect, useEffectEvent, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Card, showsImage } from '@/components/card/Card'
import { faceOf, type OwnedItem } from '@/components/card/CardModal'
import { useOwnedCards } from '@/components/card/useOwnedCards'
import { ghost } from '@/components/ui/button'
import { LoadError } from '@/components/ui/LoadError'
import { Loading } from '@/components/ui/Loading'
import { Modal } from '@/components/ui/Modal'
import { SheetDialog } from '@/components/ui/SheetDialog'
import { frenchSpaces } from '@/lib/format'

// Champ du sélecteur et du choix des cartes d'une bataille (DeckSlots).
export const field = 'min-h-11 w-full rounded-xl border border-[var(--color-foreground)]/40 bg-[var(--color-surface-light)] px-3 py-2.5 text-sm'

// Choix d'une de ses copies, lues par pages de 50 (useOwnedCards). Avatar (/settings, « Choisir ton avatar ») : une copie sans image
// utilisable (M4b-6) reste visible, sans clic, légendée « Sans image ». Vitrine : la modale « Ma vitrine » de /profile (M profil--vitrine,
// SheetDialog de 940 px), toute copie se choisit (C17) ; `head` (les emplacements) passe au-dessus de la recherche, `mark` étiquette une
// copie déjà posée, `footer` porte l'enregistrement du brouillon et `off` le dit en cours (choix et fermeture attendent). onPick reçoit
// aussi la copie, et lève le texte d'un refus ou d'une issue incertaine : la modale le montre et reste ouverte. L'avatar choisi ferme la
// modale (l'appelant) ; la vitrine reste ouverte, un emplacement après l'autre.
export function CardPicker({ mode, onPick, onClose, head, mark, footer, off }: {
  mode: 'avatar' | 'showcase'
  onPick: (userCardId: string, item: OwnedItem) => Promise<void> | void
  onClose: () => void
  head?: ReactNode
  mark?: (item: OwnedItem) => ReactNode
  footer?: ReactNode
  off?: boolean
}) {
  const id = useId()
  const title = useRef<HTMLHeadingElement>(null)
  const cards = useRef<HTMLUListElement>(null)
  // Après « Charger la suite », la première copie arrivée (son bouton), sinon le titre.
  const { list, failed, loading, error, setError, read, more, apply, retry, next } = useOwnedCards({}, { list: cards, target: 'h3 > button', fallback: title })
  // Un choix à la fois, jusqu'à sa réponse : garde, et ni Échap, ni voile, ni fermeture.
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
    if (inflight.current || off) return
    inflight.current = true
    setBusy(true)
    setError(null)
    try {
      await onPick(c.id, c)
    } catch (e) {
      // Message du serveur mis en forme à l'affichage (V11), comme userMessage.
      setError(frenchSpaces(e instanceof Error ? e.message : String(e)))
    } finally {
      inflight.current = false
      setBusy(false)
    }
  }

  const close = () => {
    if (!inflight.current && !off) onClose()
  }

  const body = (
    <>
      {head}
      {/* Envoi sur Entrée (un seul champ : soumission implicite). Sans placeholder : celui de la Collection est un sélecteur (règle 9). */}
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
          {/* Étiquette d'une copie posée : 10 px au-dessus de la carte (M .vit-grid .tag), d'où la marge du haut. */}
          <ul ref={cards} className={`flex flex-wrap justify-center gap-3${mark ? ' gap-y-[22px] pt-2.5' : ''}`}>
            {list.items.map((c) => {
              const usable = mode !== 'avatar' || showsImage(c.card, true)
              return (
                <li key={c.id} className="relative flex flex-col items-center gap-1">
                  <Card card={faceOf(c)} size="grid" count={c.count} isShiny={c.is_shiny} onClick={usable ? () => void pick(c) : undefined} clickOff={busy || off} />
                  {!usable && <p className="text-xs text-[var(--color-foreground)]/70">Sans image</p>}
                  {mark?.(c)}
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
    </>
  )

  return mode === 'showcase' ? (
    <SheetDialog onClose={close} icon={Sparkles} title="Ma vitrine" sub="4 emplacements" closeLabel="Fermer la vitrine" closeOff={off} titleRef={title} body="space-y-4" footer={footer} wide>
      {body}
    </SheetDialog>
  ) : (
    <Modal onClose={close} labelledBy={`${id}-title`} className="card-frame relative w-full max-w-3xl animate-fade-in-up space-y-4 p-6 max-h-[90vh] overflow-y-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 ref={title} id={`${id}-title`} tabIndex={-1} className="text-xl font-bold outline-none">Choisir ton avatar</h2>
        <button type="button" aria-disabled={busy || undefined} onClick={close} className={ghost}>Annuler</button>
      </div>
      {body}
    </Modal>
  )
}
