import { Search } from 'lucide-react'
import type { FormEvent } from 'react'
import { fieldBox, fieldInput } from '@/components/ui/field'

// Recherche d'une boîte de choix (CardPicker, CatalogPicker) : loupe et texte indicatif, `q` lu par l'appelant à l'envoi, sur Entrée (un seul
// champ : soumission implicite). placeholder : jamais celui de la Collection, un sélecteur d'extension (règle 9).
export function SearchForm({ label, placeholder = label, onSubmit }: { label: string; placeholder?: string; onSubmit: (e: FormEvent<HTMLFormElement>) => void }) {
  return (
    <form role="search" onSubmit={onSubmit} className={fieldBox}>
      <Search aria-hidden="true" className="size-5 shrink-0 text-[var(--color-foreground)]/60" />
      <input type="search" name="q" aria-label={label} placeholder={placeholder} className={`${fieldInput} text-sm`} />
    </form>
  )
}
