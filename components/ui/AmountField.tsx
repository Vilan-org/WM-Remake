import type { ComponentProps } from 'react'
import { fieldBox, fieldInput } from '@/components/ui/field'
import { WCoin } from '@/components/ui/WCoin'

// Champ de montant en wikibidous (M .input-w) : pièce, nombre, unité « W ». type=number gardé (J6) ; nom par aria-label (le détail d'une
// enchère n'a aucun id, M3-2), le cadre est le label : un clic sur la pièce ou l'unité met le focus dans le champ. invalid : contour rouge
// et aria-invalid ; readOnly (rien à envoyer) : cadre estompé. w-0 et flex-1 (M .input-w input) : la largeur par défaut d'un input
// (20 caractères) ne compte pas dans la largeur minimale de la ligne, qui tient à 360 px. Mise et nouveau prix de l'enchère.
export function AmountField({ label, invalid, ...input }: Omit<ComponentProps<'input'>, 'type'> & { label: string; invalid?: boolean }) {
  return (
    <label className={`${fieldBox} flex-1 has-[[aria-invalid=true]]:border-red-400 has-[input:read-only]:opacity-50`}>
      <WCoin className="size-[22px] shrink-0 text-[var(--color-coin)]" />
      <input
        inputMode="numeric"
        min={1}
        step={1}
        required
        {...input}
        type="number"
        aria-label={label}
        aria-invalid={invalid || undefined}
        className={`${fieldInput} w-0 font-[family-name:var(--font-heading)] text-xl font-bold tabular-nums`}
      />
      <span aria-hidden="true" className="font-[family-name:var(--font-heading)] text-[15px] font-bold text-[var(--color-foreground)]/70">W</span>
    </label>
  )
}
