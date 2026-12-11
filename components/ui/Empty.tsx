import type { ComponentType, ReactNode, Ref } from 'react'

// État vide (M .empty) : une phrase en titre, un texte, une action. Le titre est un p focalisable (tabIndex -1) : la page y pose
// le focus quand la dernière ligne disparaît (règle 11 : jamais sur body) ; ref le lui donne. art : un visuel décoratif au-dessus
// du titre (M .empty-ic, .fan) ; large : l'état vide d'une page entière (M .col-empty), actions empilées sur toute la largeur au téléphone.
// h1 : le titre est le h1 de la page (« Joueur introuvable » de /profile/[username]), focalisable de même ; ce ref à la place de ref.
export function Empty({ title, children, action, ref, h1, art, large }: {
  title: string
  children?: ReactNode
  action?: ReactNode
  ref?: Ref<HTMLParagraphElement>
  h1?: Ref<HTMLHeadingElement>
  art?: ReactNode
  large?: boolean
}) {
  const look = `font-[family-name:var(--font-heading)] leading-tight font-bold outline-none ${large ? 'text-[21px] sm:text-2xl' : 'text-lg'}`
  return (
    <div className={`grid justify-items-center text-center ${large ? 'gap-3 px-4 py-8 sm:px-6 sm:pt-12 sm:pb-14' : 'gap-2.5 px-5 py-10'}`}>
      {art}
      {h1 ? <h1 ref={h1} tabIndex={-1} className={look}>{title}</h1> : <p ref={ref} tabIndex={-1} className={look}>{title}</p>}
      {children && <div className={`text-[var(--color-foreground)]/70 ${large ? 'max-w-[430px] text-sm sm:text-[15px]' : 'max-w-[380px] text-sm'}`}>{children}</div>}
      {action && <div className={large ? 'mt-3.5 flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row sm:justify-center sm:gap-3.5' : 'mt-1.5 flex flex-wrap justify-center gap-2.5'}>{action}</div>}
    </div>
  )
}

// Pastille d'icône d'un état vide (M .empty-ic), à passer en art : accent à 10 %, liseré à 25 %. Décorative. Aussi celle d'un état des pages
// d'accès (M .auth-ic) ; danger : en rouge (M .auth-ic.no, lien expiré).
export function EmptyIcon({ icon: Icon, danger }: { icon: ComponentType<{ className?: string }>; danger?: boolean }) {
  return (
    <span aria-hidden="true" className={`grid size-16 place-items-center rounded-[20px] inset-ring ${danger ? 'bg-red-400/10 text-red-400 inset-ring-red-400/30' : 'bg-[var(--color-accent)]/10 text-[var(--color-accent-light)] inset-ring-[var(--color-accent)]/25'}`}>
      <Icon className="size-[30px]" />
    </span>
  )
}
