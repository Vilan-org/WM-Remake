import type { ReactNode, Ref } from 'react'

// État vide (M .empty) : une phrase en titre, un texte, une action. Le titre est un p focalisable (tabIndex -1) : la page y pose
// le focus quand la dernière ligne disparaît (règle 11 : jamais sur body) ; ref le lui donne.
export function Empty({ title, children, action, ref }: { title: string; children?: ReactNode; action?: ReactNode; ref?: Ref<HTMLParagraphElement> }) {
  return (
    <div className="grid justify-items-center gap-2.5 px-5 py-10 text-center">
      <p ref={ref} tabIndex={-1} className="font-[family-name:var(--font-heading)] text-lg leading-tight font-bold outline-none">{title}</p>
      {children && <div className="max-w-[380px] text-sm text-[var(--color-foreground)]/70">{children}</div>}
      {action && <div className="mt-1.5 flex flex-wrap justify-center gap-2.5">{action}</div>}
    </div>
  )
}
