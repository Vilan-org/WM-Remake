import type { LucideIcon } from 'lucide-react'
import { useId, type ComponentProps, type ReactNode } from 'react'
import { pic } from '@/components/ui/panel'
import { switchBox } from '@/components/ui/field'

// Ligne de réglage de /settings (M .pref) : pastille d'icône (cachée au téléphone), intitulé et aide, puis sa commande à droite ; wide :
// une commande bordée qui passe dessous, en pleine largeur, au téléphone. as : la ligne entière est le libellé de son interrupteur
// (label) ou le bouton d'un repli (summary) ; son contenu n'est donc que du phrasé. heading : l'intitulé est un h3, ancré à cet id.
// tone : teinte de la pastille (zone de suppression).
export function PrefRow({ as: Row = 'div', icon: Icon, title, hint, heading, tone, wide, children }: {
  as?: 'div' | 'label' | 'summary'
  icon: LucideIcon
  title: ReactNode
  hint?: ReactNode
  heading?: string
  tone?: string
  wide?: boolean
  children?: ReactNode
}) {
  const Title = heading ? 'h3' : 'span'
  return (
    <Row className={`flex min-h-16 items-center gap-3.5 py-3 max-md:flex-wrap ${Row === 'div' ? '' : 'cursor-pointer'} ${Row === 'summary' ? 'list-none [&::-webkit-details-marker]:hidden' : ''}`}>
      <span aria-hidden="true" className={`${pic} max-md:hidden ${tone ?? 'bg-[var(--color-surface-light)] text-[var(--color-foreground)]/80'}`}>
        <Icon className="size-[19px]" />
      </span>
      <span className="block min-w-0 flex-1">
        <Title id={heading} className="flex flex-wrap items-center gap-x-2 gap-y-1 font-[family-name:var(--font-body)] text-[14.5px] leading-snug font-semibold">
          {title}
        </Title>
        {hint && <span className="mt-0.5 block text-[13px] leading-snug text-[var(--color-foreground)]/70">{hint}</span>}
      </span>
      {children && <span className={`flex shrink-0 items-center gap-2.5 ${wide ? 'max-md:w-full max-md:[&>*]:flex-1' : ''}`}>{children}</span>}
    </Row>
  )
}

// Interrupteur dans sa ligne (M label.pref) : toute la ligne le coche ; nommé par son seul intitulé (aria-labelledby), décrit par l'aide.
export function SwitchRow({ icon, label, hint, ...input }: { icon: LucideIcon; label: string; hint?: string } & Omit<ComponentProps<'input'>, 'type' | 'className'>) {
  const id = useId()
  return (
    <PrefRow as="label" icon={icon} title={<span id={`${id}-l`}>{label}</span>} hint={hint && <span id={`${id}-h`}>{hint}</span>}>
      <input type="checkbox" aria-labelledby={`${id}-l`} aria-describedby={hint ? `${id}-h` : undefined} className={switchBox} {...input} />
    </PrefRow>
  )
}
