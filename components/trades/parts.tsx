import { ArrowLeftRight } from 'lucide-react'

// Flèches d'échange de l'original (lucide arrow-left-right, R§6.8) dans leur rond émeraude (M .swap), décoratives ; taille et icône
// posées par l'appelant. Face-à-face du détail, entre les côtés de la composition et dans son récapitulatif.
export function Swap({ className, icon }: { className: string; icon: string }) {
  return (
    <span aria-hidden="true" className={`grid place-items-center rounded-full bg-[var(--color-background)] text-[var(--color-accent-light)] shadow-[inset_0_0_0_2px_rgb(52_211_153/0.45),0_0_24px_-6px_rgb(52_211_153/0.5)] ${className}`}>
      <ArrowLeftRight className={icon} />
    </span>
  )
}
