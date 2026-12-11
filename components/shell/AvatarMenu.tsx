'use client'

import { ChevronRight, LogOut, Menu, Settings, ShoppingBag, User, X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { createPortal } from 'react-dom'
import { useShop } from '@/components/shop/ShopProvider'
import { FormError } from '@/components/auth/Field'
import { Amount } from '@/components/ui/Amount'
import { Avatar } from '@/components/ui/Avatar'
import { ghost, iconBtn, line, stretched } from '@/components/ui/button'
import { ProBadge } from '@/components/ui/ProBadge'
import { wikibidous } from '@/lib/format'
import { useRevealAlert } from '@/lib/reveal'
import { isPro } from '@/lib/shop'
import { useSignOut } from '@/lib/sign-out'
import { MORE_NAV, NAV_GROUPS } from './nav'
import { useNavCount } from './NavCount'
import { NavLink } from './NavLink'
import { NavGroup } from './Sidebar'

// Familles du menu (E4) : les pages des familles absentes de la barre basse (Jouer y est en entier).
const MORE = new Set(MORE_NAV.map((e) => e.href))
const GROUPS = NAV_GROUPS.map((g) => ({ label: g.label, hrefs: g.hrefs.filter((h) => MORE.has(h)) })).filter((g) => g.hrefs.length)

// Avatar de l'en-tête du téléphone (M .avatar-btn) : ouvre le menu du reste de l'appli. Pastille si un compteur du menu n'est pas nul,
// ses parts dites par aria-describedby (jamais d'id vers un texte absent).
export function AvatarMenu() {
  const { state, failed, openShop } = useShop()
  const parts = [useNavCount('/achievements'), useNavCount('/dms'), useNavCount('/friends')].filter((c) => c !== null)
  const said = useId()
  const button = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  // « Boutique » : ouverte après la fermeture du menu, une fois le focus rendu au bouton (l'ouvreur que mémorise sa Modal).
  const wantShop = useRef(false)
  // Ici, toujours monté, et non dans la feuille : un échec arrivé feuille fermée y est dit à la réouverture, et une demande en vol y reste bloquée.
  const out = useSignOut()
  const me = !failed && state?.nav ? state.nav : null
  return (
    <>
      <button
        ref={button}
        type="button"
        aria-haspopup="dialog"
        aria-label="Menu"
        aria-describedby={parts.length ? said : undefined}
        onClick={() => setOpen(true)}
        className="avatar-btn relative grid size-11 shrink-0 place-items-center rounded-xl transition-colors hover:bg-[var(--color-surface-light)]"
      >
        {me ? <Avatar url={me.avatar_url} name={me.username} size="xs" /> : <User className="size-6" />}
        <span aria-hidden="true" className="avatar-more absolute right-px bottom-[3px] grid size-[18px] place-items-center rounded-full bg-[var(--color-foreground)] text-[var(--color-background)] ring-2 ring-[var(--color-surface)]">
          <Menu className="size-[11px]" strokeWidth={3} />
        </span>
        {parts.length > 0 && (
          <span aria-hidden="true" className="avatar-dot absolute top-1.5 right-1.5 size-2.5 rounded-full bg-[var(--color-accent)] ring-2 ring-[var(--color-surface)]" />
        )}
      </button>
      {parts.length > 0 && <span id={said} className="sr-only">{parts.map((c) => c.said).join(', ')}</span>}
      {open && createPortal(
        <Sheet
          onClosed={() => {
            setOpen(false)
            // Un échec déjà vu n'est plus redit à la réouverture ; arrivé feuille fermée (demande en vol), il l'attend.
            if (!out.pending) out.clear()
            // Safari et Firefox macOS ne focalisent pas un bouton cliqué : le focus rendu par le navigateur irait sur body.
            button.current?.focus()
            if (wantShop.current) {
              wantShop.current = false
              openShop()
            }
          }}
          onShop={() => { wantShop.current = true }}
          out={out}
        />,
        document.body,
      )}
    </>
  )
}

// <dialog> natif ouvert par showModal() (repris de la feuille « Plus ») : role dialog, reste de la page inerte, Échap ferme.
function Sheet({ onClosed, onShop, out }: { onClosed: () => void; onShop: () => void; out: ReturnType<typeof useSignOut> }) {
  const { state, failed } = useShop()
  const sheet = useRef<HTMLDialogElement>(null)
  const title = useId()
  const { pending, error, run: leave } = out
  useEffect(() => {
    const d = sheet.current
    if (d && !d.open) d.showModal()
  }, [])
  // L'échec s'ajoute sous la dernière rangée : la feuille défile dès que la fenêtre fait moins de 780 px (téléphone, barres du navigateur).
  const alert = useRevealAlert(error)
  const close = () => sheet.current?.close()
  // Clic sur le voile (cible = le dialog lui-même) ou sur un lien (navigation client, la coquille reste montée).
  const closeOnClick = (e: MouseEvent<HTMLDialogElement>) => {
    if (e.target === e.currentTarget || (e.target as Element).closest('a')) e.currentTarget.close()
  }
  // Le dialog modal rend la page inerte mais laisse Tab filer vers le navigateur : on boucle sur la feuille.
  const trapTab = (e: KeyboardEvent<HTMLDialogElement>) => {
    if (e.key !== 'Tab') return
    const items = e.currentTarget.querySelectorAll<HTMLElement>('a, button')
    const [first, last] = [items[0], items[items.length - 1]]
    if (document.activeElement === (e.shiftKey ? first : last)) {
      e.preventDefault()
      ;(e.shiftKey ? last : first).focus()
    }
  }
  const me = !failed && state?.nav ? state : null
  return (
    <dialog
      ref={sheet}
      aria-modal="true"
      aria-labelledby={title}
      onClick={closeOnClick}
      onKeyDown={trapTab}
      // L'événement close part après coup (tâche) : le focus et la boutique attendent qu'il arrive.
      onClose={onClosed}
      className="mx-0 mt-auto mb-0 flex max-h-[88dvh] w-full max-w-full flex-col rounded-t-[22px] border-t border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-foreground)] backdrop:bg-black/70 backdrop:backdrop-blur-sm motion-safe:animate-fade-in-up"
    >
      <div className="sheet-grip" aria-hidden="true" />
      <div className="flex shrink-0 items-center gap-2.5 border-b border-[var(--color-border)] pt-1.5 pr-2 pb-2.5 pl-[18px]">
        <h2 id={title} className="inline-flex flex-1 items-center gap-2 text-[19px] leading-tight font-bold">
          <Menu className="size-[22px] shrink-0 text-[var(--color-accent)]" />
          Menu
        </h2>
        <button
          type="button"
          // Pas « Fermer » seul : c'est le sélecteur d'extension du bouton de la modale de carte (R§6.8).
          aria-label="Fermer le menu"
          onClick={close}
          className={`${iconBtn} shrink-0 transition-colors`}
        >
          <X className="size-6" />
        </button>
      </div>
      <div className="grid min-h-0 grid-cols-1 gap-2 overflow-y-auto overscroll-contain px-3 pt-2.5 pb-[calc(14px+env(safe-area-inset-bottom,0px))]">
        <div className="relative flex items-center gap-3 rounded-[14px] py-1.5 pr-2 pl-1.5 transition-colors has-[a:hover]:bg-[var(--color-surface-light)] has-[[aria-current=page]]:bg-[var(--color-accent)]/10">
          {me && <Avatar url={me.nav.avatar_url} name={me.nav.username} size="sm" />}
          <div className="min-w-0 flex-1">
            {me && (
              <p className="flex min-w-0 items-center gap-1.5">
                <span className="min-w-0 font-[family-name:var(--font-heading)] text-[17px] leading-tight font-bold wrap-anywhere">{me.nav.username}</span>
                {isPro(me.me) && <span className="inline-flex sm:hidden"><ProBadge /></span>}
              </p>
            )}
            <NavLink href="/profile" className={`rounded-xl text-[13px] font-semibold text-[var(--color-accent-light)] aria-[current=page]:bg-transparent ${stretched}`}>
              Voir mon profil
            </NavLink>
          </div>
          <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-[var(--color-foreground)]/70" />
        </div>
        <div className="flex items-center gap-2.5 rounded-[14px] bg-[var(--color-surface-light)] py-2 pr-2 pl-3">
          <p className="grid min-w-0 flex-1">
            {state && !failed ? (
              <>
                <Amount n={state.me.balance} />
                <span aria-hidden="true" className="text-xs text-[var(--color-foreground)]/70">{wikibidous(state.me.balance)}</span>
              </>
            ) : (
              <span>
                <span aria-hidden="true">—</span>
                <span className="sr-only">Solde indisponible</span>
              </span>
            )}
          </p>
          <button type="button" aria-haspopup="dialog" onClick={() => { onShop(); close() }} className={`${line} shrink-0 bg-[var(--color-surface)]`}>
            <ShoppingBag className="size-[18px] shrink-0" />
            Boutique
          </button>
        </div>
        <nav aria-label="Autres pages">
          {GROUPS.map((g) => <NavGroup key={g.label} {...g} />)}
        </nav>
        <div className="mt-1 grid grid-cols-2 gap-2 border-t border-[var(--color-border)] pt-2.5">
          <NavLink href="/settings" className={line}>
            <Settings className="size-[18px] shrink-0" />
            Paramètres
          </NavLink>
          <button type="button" aria-disabled={pending || undefined} onClick={() => void leave()} className={`${ghost} justify-center gap-2 border-transparent`}>
            <LogOut className="size-[18px] shrink-0" />
            Se déconnecter
          </button>
        </div>
        {error && <FormError ref={alert}>{error}</FormError>}
      </div>
    </dialog>
  )
}
