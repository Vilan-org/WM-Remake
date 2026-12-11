'use client'

import { Eye, EyeOff } from 'lucide-react'
import { useId, useState, type ComponentProps, type ReactNode, type Ref } from 'react'
import { control, fieldBox, fieldHint, fieldInput, fieldLabel } from '@/components/ui/field'

// Champ requis, nommé comme son id ; l'erreur éventuelle est annoncée et reliée au champ, comme l'aide (hint, id dérivé par useId).
// aside : un lien sur la ligne du libellé (« Mot de passe oublié ? », M .field-row). reveal : bouton « Afficher le mot de passe » de 44 px
// dans le cadre (M .pw-eye) ; nom fixe, état dans aria-pressed, le focus reste dessus. Champ refusé (aria-invalid) : cadre rouge (M .err-on).
export function Field({ id, label, error, hint, aside, reveal, ...input }: {
  id: string
  label: string
  error?: string | null
  hint?: string
  aside?: ReactNode
  reveal?: boolean
} & ComponentProps<'input'>) {
  const hintId = useId()
  const [shown, setShown] = useState(false)
  const described = [hint && hintId, error && `${id}-error`].filter(Boolean).join(' ') || undefined
  const field = (
    <input
      id={id}
      name={id}
      required
      aria-invalid={error ? true : undefined}
      aria-describedby={described}
      className={reveal ? `${fieldInput} text-sm` : `${control} h-[46px] aria-[invalid=true]:border-red-400 max-md:h-12`}
      {...input}
      type={reveal && shown ? 'text' : input.type}
    />
  )
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <label htmlFor={id} className={fieldLabel}>
          {label}
        </label>
        {aside}
      </div>
      {reveal ? (
        <div className={`${fieldBox} has-[[aria-invalid=true]]:border-red-400 max-md:h-12`}>
          {field}
          <button
            type="button"
            aria-label="Afficher le mot de passe"
            aria-pressed={shown}
            onClick={() => setShown((s) => !s)}
            className="-mr-2.5 grid size-11 shrink-0 place-items-center rounded-[10px] text-[var(--color-foreground)]/70 hover:bg-[var(--color-surface)] hover:text-[var(--color-foreground)] focus-visible:-outline-offset-2"
          >
            {shown ? <EyeOff aria-hidden="true" className="size-[19px]" /> : <Eye aria-hidden="true" className="size-[19px]" />}
          </button>
        </div>
      ) : (
        field
      )}
      {hint && <p id={hintId} className={fieldHint}>{hint}</p>}
      {error && <FormError id={`${id}-error`}>{error}</FormError>}
    </div>
  )
}

// ref : l'alerte, que l'appelant ramène à l'écran (useRevealAlert, lib/reveal.ts).
export function FormError({ id, ref, children }: { id?: string; ref?: Ref<HTMLParagraphElement>; children: string }) {
  return (
    <p ref={ref} id={id} role="alert" className="text-sm text-red-300">
      {children}
    </p>
  )
}
