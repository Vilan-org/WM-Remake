import type { LucideIcon } from 'lucide-react'
import { useId, type ReactNode, type Ref } from 'react'
import { FormError } from '@/components/auth/Field'
import { ghost } from '@/components/ui/button'

// Section d'une page de réglages (/settings, /profile), nommée par son titre : panneau « jeu » (M .panel, .panel-h) au titre précédé de son
// icône, `action` à droite (lien ou aide). Le titre est focalisable (tabIndex -1) : il prend le focus quand « Réessayer » disparaît ; ancre
// du sommaire de /settings, il s'arrête sous le haut de la zone qui défile avec la marge du panneau (scroll-mt). ref : le titre, pour une
// page sans id fixe (ids de useId). ready : data-ready, une fois la section lue. className : des classes en plus (fond et débord de la
// vitrine de /profile).
export function Section({ id, title, icon: Icon, action, ref, ready, className = '', children }: {
  id: string
  title: string
  icon?: LucideIcon
  action?: ReactNode
  ref?: Ref<HTMLHeadingElement>
  ready?: boolean
  className?: string
  children: ReactNode
}) {
  return (
    <section aria-labelledby={id} data-ready={ready ? '' : undefined} className={`card-frame panel space-y-4 max-md:px-3.5 max-md:py-4${className && ` ${className}`}`}>
      <div className="panel-h flex-wrap">
        <h2 ref={ref} id={id} tabIndex={-1} className="scroll-mt-10 outline-none">{Icon && <Icon />}{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

// Lecture d'une section en échec : le message en alerte et « Réessayer », décrit par lui (deux « Réessayer » d'une page se distinguent).
export function ReadError({ onRetry, children }: { onRetry: () => void; children: string }) {
  const id = useId()
  return (
    <div className="flex flex-wrap items-center gap-3">
      <FormError id={id}>{children}</FormError>
      <button type="button" onClick={onRetry} aria-describedby={id} className={`${ghost} justify-center gap-2 self-start`}>Réessayer</button>
    </div>
  )
}
