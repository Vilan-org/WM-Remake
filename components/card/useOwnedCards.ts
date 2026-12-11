import { useEffect, useRef, useState, type RefObject } from 'react'
import type { OwnedItem } from '@/components/card/CardModal'
import { LOAD_FAILED } from '@/components/ui/LoadError'
import { api } from '@/lib/api'

const PAGE = 50
export type OwnedList = { page: number; items: OwnedItem[]; total: number }
// Après « Charger la suite » : la liste rendue (une copie par enfant), le contrôle à focaliser dans un enfant, le repli (titre).
type Focus = { list: RefObject<HTMLElement | null>; target: string; fallback: RefObject<HTMLElement | null> }

// Mes copies, lues par pages de 50 dans /api/my-collection sous un filtre (q, sort) : sélecteur de carte (CardPicker) et choix des cartes
// d'une bataille (DeckSlots). Page 0 : la liste remplacée ; suivante : ajoutée, sans reprendre une copie déjà listée (pages par décalage).
// Échec ou 2xx sans `collection` (corps illisible : api() rend null) : page 0, `failed` (l'appelant montre « Réessayer ») ; suivante, les
// pages lues restent et `error` le dit. Génération : la réponse d'un filtre ou d'une page quittés est jetée.
export function useOwnedCards(initial: Record<string, string>, focus: Focus) {
  const [list, setList] = useState<OwnedList | null>(null)
  const [failed, setFailed] = useState(false)
  // « Charger la suite » en cours.
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const gen = useRef(0)
  // Filtre appliqué : relu par « Réessayer », « Charger la suite » et chaque affichage, même quand sa lecture a échoué.
  const filter = useRef(initial)
  // Rang du premier enfant attendu de « Charger la suite » : sur la dernière page, le bouton disparaît sous le focus, qui va à lui.
  const refocus = useRef<number | null>(null)
  // L'objet `focus` est neuf à chaque rendu de l'appelant : l'effet dépend de ses champs (des refs et une chaîne, stables).
  const { list: parent, target, fallback } = focus

  const read = (page: number) => {
    const g = ++gen.current
    void api<{ collection: OwnedItem[]; total: number } | null>(`/api/my-collection?${new URLSearchParams({ ...filter.current, page: String(page) })}`)
      .then((r) => (Array.isArray(r?.collection) ? r : null), () => null)
      .then((r) => {
        if (g !== gen.current) return
        setLoading(false)
        if (!r && page) return setError(LOAD_FAILED)
        setFailed(!r)
        if (r) setList((l) => ({ page, total: r.total, items: page && l ? [...l.items, ...r.collection.filter((c) => !l.items.some((x) => x.id === c.id))] : r.collection }))
      })
  }

  useEffect(() => {
    const i = refocus.current
    if (i === null || loading) return
    refocus.current = null
    const a = document.activeElement
    if (a !== document.body && !a?.matches('[role="dialog"]')) return
    const next = [...(parent.current?.children ?? [])].slice(i).map((li) => li.querySelector<HTMLElement>(target)).find(Boolean)
    ;(next ?? fallback.current)?.focus()
  }, [list, loading, parent, target, fallback])

  return {
    list, failed, loading, error, setError, read,
    more: !!list && (list.page + 1) * PAGE < list.total,
    // Nouveau filtre (valeurs vides retirées) : la liste vidée, relue depuis la page 0.
    apply(next: Record<string, string>) {
      filter.current = Object.fromEntries(Object.entries(next).filter(([, v]) => v))
      setList(null)
      setError(null)
      read(0)
    },
    retry() {
      setFailed(false)
      setError(null)
      read(0)
    },
    // Page suivante ; `rank` : le nombre d'enfants rendus avant elle. Rien pendant une lecture.
    next(rank: number) {
      if (loading || !list) return
      setLoading(true)
      setError(null)
      refocus.current = rank
      read(list.page + 1)
    },
  }
}
