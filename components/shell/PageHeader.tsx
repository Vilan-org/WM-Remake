import type { LucideIcon } from 'lucide-react'
import type { ReactNode, Ref } from 'react'

// En-tête de page d'origine (R§6.3) : classes du contrat, ne pas renommer. `children` : les actions, à droite.
// ref : le h1, que la page focalise (tabIndex -1) quand le contrôle focalisé disparaît. className : des classes en plus (marges du
// téléphone, sr-only du fil seul de /dms), jamais à la place de celles du contrat. plain : le titre en paragraphe, pour une page dont le h1
// est ailleurs (profil d'un autre : le pseudo, dans le héros) et qui garde la ligne d'en-tête de M.
export function PageHeader({ title, icon: Icon, children, ref, className = '', plain }: {
  title: string; icon: LucideIcon; children?: ReactNode; ref?: Ref<HTMLHeadingElement>; className?: string; plain?: boolean
}) {
  const look = 'text-2xl md:text-3xl font-bold inline-flex items-center gap-2 min-w-0 wrap-anywhere'
  const inner = (
    <>
      <Icon className="size-6 shrink-0 text-[var(--color-accent)]" />
      {title}
    </>
  )
  return (
    <div className={`flex flex-wrap items-start justify-between gap-4 animate-fade-in-up${className && ` ${className}`}`}>
      {/* flex-wrap : au téléphone, les actions passent dessous avant que le titre ne casse ; min-w-0 wrap-anywhere : un seul long mot
          (détail d'une enchère) passe à la ligne au lieu d'élargir la page. */}
      {plain ? (
        <p className={look}>{inner}</p>
      ) : (
        <h1 ref={ref} tabIndex={ref ? -1 : undefined} className={`${look}${ref ? ' outline-none' : ''}`}>{inner}</h1>
      )}
      {children}
    </div>
  )
}
