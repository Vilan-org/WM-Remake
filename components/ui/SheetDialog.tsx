'use client'

import { X, type LucideIcon } from 'lucide-react'
import { useId, type ReactNode, type Ref } from 'react'
import { iconBtn } from '@/components/ui/button'
import { Modal } from '@/components/ui/Modal'

// Boîte « jeu » (M .dlg.modal) : 680 px centrée au bureau, feuille du bas au téléphone ; en-tête (icône, titre, sous-titre, croix),
// corps qui défile seul, pied d'actions. L'aide (HelpDialog), le défi et le défi reçu de /battle ; l'analyse du marché et la carte en
// grand de l'enchère, sans pied (et la carte sans icône, comme M .ench-dlg). narrow : 460 px au bureau (M .dlg-retirer, retrait d'un ami) ;
// wide : 940 px (M .dlg-vitrine, les choix d'une carte : « Ma vitrine », avatar, demande à la guilde).
export function SheetDialog({ onClose, icon: Icon, title, sub, closeLabel, closeOff, titleRef, body, footer, narrow, wide, children }: {
  onClose: () => void
  icon?: LucideIcon
  title: string
  sub?: ReactNode
  // Jamais « Fermer » seul : c'est le sélecteur d'extension du bouton de la modale de carte (R§6.8).
  closeLabel: string
  // Croix inactive (aria-disabled) pendant une requête que la fermeture attend : l'appelant garde onClose.
  closeOff?: boolean
  // Le titre, focalisable (tabIndex -1) : la page y pose le focus quand le contrôle focalisé disparaît.
  titleRef?: Ref<HTMLHeadingElement>
  // Classes du contenu, dans le corps qui défile.
  body: string
  footer?: ReactNode
  narrow?: boolean
  wide?: boolean
  children: ReactNode
}) {
  const id = useId()
  return (
    <Modal
      onClose={onClose}
      labelledBy={id}
      placement="sheet"
      className={`card-frame relative flex w-full ${narrow ? 'max-w-[460px]' : wide ? 'max-w-[940px]' : 'max-w-[680px]'} max-h-[calc(100dvh-48px)] flex-col overflow-hidden animate-fade-in-up`}
    >
      <div className="flex shrink-0 items-center gap-2.5 border-b border-[var(--color-border)] py-3 pr-2.5 pl-5 max-md:pt-1.5 max-md:pr-2 max-md:pb-2.5 max-md:pl-[18px]">
        <h2 ref={titleRef} id={id} tabIndex={-1} className="inline-flex min-w-0 flex-1 items-center gap-2 text-xl font-bold outline-none wrap-anywhere">
          {Icon && <Icon className="size-[22px] shrink-0 text-[var(--color-accent)]" />}
          {title}
        </h2>
        {sub && <span className="text-[12.5px] whitespace-nowrap text-[var(--color-foreground)]/60">{sub}</span>}
        <button type="button" aria-label={closeLabel} aria-disabled={closeOff || undefined} onClick={onClose} className={`${iconBtn} shrink-0 transition-colors aria-disabled:cursor-progress`}>
          <X className="size-6" />
        </button>
      </div>
      {/* Seule partie qui défile ; focalisable pour défiler au clavier quand le contenu dépasse (feuille du téléphone). */}
      <div tabIndex={0} className={`min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-4 pb-5 max-md:px-4 max-md:pt-3.5 max-md:pb-[18px] focus-visible:-outline-offset-2 ${body}`}>
        {children}
      </div>
      {footer && (
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2.5 border-t border-[var(--color-border)] px-5 py-3.5 max-md:px-4">
          {footer}
        </div>
      )}
    </Modal>
  )
}
