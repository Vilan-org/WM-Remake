'use client'

import { Search } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { Card } from '@/components/card/Card'
import type { CatalogCard } from '@/components/card/CardModal'
import { ghost } from '@/components/ui/button'
import { control } from '@/components/ui/field'
import { Loading } from '@/components/ui/Loading'
import { SheetDialog } from '@/components/ui/SheetDialog'
import { api } from '@/lib/api'
import { frenchSpaces } from '@/lib/format'

const field = `${control} w-full py-2.5`

// Choix d'une carte du catalogue à demander à la guilde : recherche envoyée sur Entrée (2 caractères au moins, comme le catalogue), première
// page de /api/cards?q=… seulement. onPick lève le texte d'un refus ou d'une issue incertaine : la modale le montre et reste ouverte
// (modèle CardPicker).
export function CatalogPicker({ onPick, onClose, title = 'Choisir une carte à demander' }: { onPick: (cardId: string, title: string) => Promise<void>; onClose: () => void; title?: string }) {
  const [cards, setCards] = useState<CatalogCard[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Un choix à la fois, jusqu'à sa réponse : garde, et ni Échap, ni voile, ni « Annuler ».
  const [busy, setBusy] = useState(false)
  const inflight = useRef(false)
  // Génération : la réponse d'une recherche quittée est jetée.
  const gen = useRef(0)

  function search(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const q = String(new FormData(e.currentTarget).get('q') ?? '').trim()
    const g = ++gen.current
    setCards(null)
    if ([...q].length < 2) {
      setLoading(false)
      return setError('Tape au moins 2 caractères.')
    }
    setError(null)
    setLoading(true)
    void api<{ cards: CatalogCard[] } | null>(`/api/cards?${new URLSearchParams({ q })}`)
      .then((r) => (Array.isArray(r?.cards) ? r.cards : null), () => null)
      .then((r) => {
        if (g !== gen.current) return
        setLoading(false)
        if (r) setCards(r)
        else setError('La recherche n\'a pas abouti.')
      })
  }

  async function pick(c: CatalogCard) {
    if (inflight.current) return
    inflight.current = true
    setBusy(true)
    setError(null)
    try {
      // Réussi : l'appelant ferme la modale.
      await onPick(c.id, c.wikipedia_title)
    } catch (e) {
      // Texte d'un refus du serveur, mis en forme à l'affichage (V11).
      setError(frenchSpaces(e instanceof Error ? e.message : String(e)))
    } finally {
      inflight.current = false
      setBusy(false)
    }
  }

  const close = () => {
    if (!inflight.current) onClose()
  }

  return (
    <SheetDialog
      onClose={close}
      icon={Search}
      title={title}
      closeLabel="Fermer le choix de la carte"
      closeOff={busy}
      body="space-y-4"
      footer={<button type="button" aria-disabled={busy || undefined} onClick={close} className={ghost}>Annuler</button>}
      wide
    >
      <form role="search" onSubmit={search}>
        <input type="search" name="q" aria-label="Rechercher une carte" className={field} />
      </form>
      {error && <p role="alert" className="text-sm font-medium text-red-400">{error}</p>}
      {loading ? (
        <Loading label="Recherche en cours" />
      ) : cards ? (
        cards.length ? (
          <ul className="flex flex-wrap justify-center gap-3">
            {cards.map((c) => (
              <li key={c.id}>
                <Card card={c} size="grid" onClick={() => void pick(c)} clickOff={busy} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-[var(--color-foreground)]/70">Aucune carte trouvée.</p>
        )
      ) : null}
    </SheetDialog>
  )
}
