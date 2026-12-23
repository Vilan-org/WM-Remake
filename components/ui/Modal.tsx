'use client'

import { useEffect, useEffectEvent, useLayoutEffect, useRef, type FocusEvent, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]'

// Modales ouvertes, la plus récente en dernier : seule celle-ci prend Échap et Tab (une confirmation ouverte sur une autre modale).
const open: HTMLElement[] = []

// Feuille du bas sous md (M .ovl .dlg) : pleine largeur, 88 % de la hauteur, coins hauts de 22 px. La zone sûre du bas passe par
// une bordure transparente (le fond du panneau la remplit, 0 px hors encoche) : elle s'ajoute au padding de l'appelant au lieu de le remplacer.
const SHEET = 'max-md:w-full max-md:max-w-none max-md:max-h-[88dvh] max-md:rounded-t-[22px] max-md:rounded-b-none max-md:border-b-transparent max-md:border-b-[length:env(safe-area-inset-bottom,0px)]'
// Panneau ancré dès md (M .pop) : position mesurée (--pop-x, --pop-y), flèche .modal-anchor::before (globals.css). Sous md, la
// feuille ; les variables restent posées mais rien ne les lit. Le panneau ne défile pas lui-même (la flèche serait coupée) : son corps défile.
const ANCHORED = 'modal-anchor md:fixed md:left-(--pop-x) md:top-(--pop-y) md:w-[400px] md:max-w-none md:max-h-[calc(100dvh-96px)]'

// Nom de la boîte : labelledBy (id d'un titre), ou label quand la page n'a aucun id d'élément (détail d'une enchère, M3-2).
// placement : 'center' (défaut, rendu d'origine), 'sheet' (feuille du bas au téléphone, centrée dès md), 'anchor-bell' (feuille au
// téléphone, panneau de 400 px sous son ancre dès md : la cloche).
type Props = { onClose: () => void; labelledBy?: string; label?: string; className: string; children: ReactNode } & (
  | { placement?: 'center' | 'sheet'; anchor?: never }
  | { placement: 'anchor-bell'; anchor: RefObject<HTMLElement | null> }
)

// Portail div.fixed.inset-0 de l'original (R§6.3), mais en role="dialog" avec piège de focus et Échap (D§8.6).
// Le panneau (className) est l'élément dialog : c'est lui qui porte card-frame dans la modale de carte.
export function Modal({ onClose, labelledBy, label, className, children, placement = 'center', anchor }: Props) {
  const panel = useRef<HTMLDivElement>(null)
  const downOnBackdrop = useRef(false)
  // Une fois par montage : réaffichée par Activity, la modale ne prend pas pour ouvreur le lien de navigation cliqué entre-temps.
  const opener = useRef<HTMLElement | null>(null)

  // Sur document : Échap et Tab marchent même si le focus est tombé sur body. Un enfant garde Échap par preventDefault (liste d'étiquettes ouverte).
  const onKeyDown = useEffectEvent((e: KeyboardEvent) => {
    const root = panel.current
    if (e.defaultPrevented || !root || open.at(-1) !== root) return
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
      return
    }
    if (e.key !== 'Tab') return
    // Tabulables seulement : un bouton en tabindex=-1 (onglet inactif, option de liste) en bout de liste laisserait filer Tab.
    const items = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.tabIndex >= 0)
    const [first, last] = [items[0], items[items.length - 1]]
    const active = document.activeElement
    const edge = e.shiftKey ? active === first || active === root : active === last
    if (!first || edge || !root.contains(active)) {
      e.preventDefault()
      ;((e.shiftKey ? last : first) ?? root).focus()
    }
  })

  // Focus sur le panneau à l'ouverture, rendu à l'élément d'origine à la fermeture.
  useEffect(() => {
    opener.current ??= document.activeElement as HTMLElement | null
    panel.current?.focus()
    const mine = panel.current
    if (mine) open.push(mine)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      const i = mine ? open.indexOf(mine) : -1
      if (i >= 0) open.splice(i, 1)
      document.removeEventListener('keydown', onKeyDown)
      opener.current?.focus()
    }
  }, [])

  // Port de placerPanneau() (M/jeu.js) : sous l'ancre, à 12 px au moins des bords, flèche au milieu de l'ancre ; au montage et au redimensionnement.
  useLayoutEffect(() => {
    if (!anchor) return
    const place = () => {
      const el = panel.current
      if (!el || !anchor.current) return
      const r = anchor.current.getBoundingClientRect()
      const left = Math.max(12, Math.min(r.left, innerWidth - el.offsetWidth - 12))
      el.style.setProperty('--pop-x', `${left}px`)
      el.style.setProperty('--pop-y', `${r.bottom + 10}px`)
      el.style.setProperty('--fleche', `${Math.round(r.left + r.width / 2 - left)}px`)
    }
    place()
    addEventListener('resize', place)
    return () => removeEventListener('resize', place)
  }, [anchor])

  // Bouton désactivé ou retiré sous le focus : le navigateur le pose sur body ; on le ramène dans la modale.
  // Le focus parti vers une autre fenêtre reste sur l'élément (activeElement inchangé) : rien à faire alors.
  const onBlur = (e: FocusEvent) => {
    if (e.relatedTarget) return
    setTimeout(() => {
      if (document.activeElement === document.body) panel.current?.focus()
    })
  }

  const overlay = (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm${placement === 'center' ? '' : ' max-md:items-end max-md:p-0'}${anchor ? ' md:bg-black/50' : ''}`}
      // Un glisser commencé dans le panneau (sélection de texte) et relâché sur le voile ne ferme pas.
      onMouseDown={(e) => { downOnBackdrop.current = e.target === e.currentTarget }}
      onClick={(e) => { if (downOnBackdrop.current && e.target === e.currentTarget) onClose() }}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-label={label}
        tabIndex={-1}
        onBlur={onBlur}
        className={`${className} outline-none${placement === 'center' ? '' : ` ${SHEET}`}${anchor ? ` ${ANCHORED}` : ''}`}
      >
        {placement !== 'center' && <div className="sheet-grip" aria-hidden="true" />}
        {children}
      </div>
    </div>
  )
  // shortcut: rendu en place sans document (tests renderToStaticMarkup) ; une modale ouverte dès le rendu serveur divergerait à l'hydratation, l'ouvrir après montage.
  return typeof document === 'undefined' ? overlay : createPortal(overlay, document.body)
}
