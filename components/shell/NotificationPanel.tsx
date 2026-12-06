'use client'

import { Bell as BellIcon, Bookmark, Castle, Check, CheckCheck, Gavel, Handshake, Swords, Trophy, UserPlus, X, type LucideIcon } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { Card } from '@/components/card/Card'
import { TONES } from '@/components/ui/Badge'
import { ghost, ghostSm, iconBtn } from '@/components/ui/button'
import { Loading } from '@/components/ui/Loading'
import { Modal } from '@/components/ui/Modal'
import { toast } from '@/components/ui/toast'
import { api, UNSURE, unsure, userMessage } from '@/lib/api'
import { formatAgo, formatInt } from '@/lib/format'
import { notificationView, unreadStore, type Notification } from '@/lib/notifications'
import { RARITY, type RarityCode } from '@/lib/rarity'

// Icône et teinte par famille de type (M .notif-ic .t-*), repli : la cloche.
const KINDS: [prefix: string, icon: LucideIcon, tone: string][] = [
  ['auction_', Gavel, 'bg-amber-400/15 text-amber-400'],
  ['trade_', Handshake, TONES.accent],
  ['battle_', Swords, TONES.alert],
  ['wishlist_', Bookmark, 'bg-blue-300/15 text-blue-300'],
  ['achievement_', Trophy, TONES.gold],
  ['friend_', UserPlus, TONES.pro],
  ['guild_', Castle, TONES.pro],
]
const kindOf = (type: string) => KINDS.find(([prefix]) => type.startsWith(prefix)) ?? ['', BellIcon, TONES.neutral] as const

// Vignette de la carte (enchère, souhait) seulement quand la notification porte sa rareté et son titre (notification_data riche : Task 25).
function cardOf({ type, data }: Notification) {
  if (!/^(auction|wishlist)_/.test(type) || !RARITY.some((r) => r.code === data.rarity)) return null
  const title = data.card_title ?? data.wikipedia_title
  if (typeof title !== 'string') return null
  return {
    wikipedia_title: title, rarity: data.rarity as RarityCode, image_url: typeof data.image_url === 'string' ? data.image_url : null,
    hide_image: data.hide_image === true, nsfw_image: data.nsfw_image === true,
  }
}

// Panneau de la cloche (M4-13) : les 50 dernières, lues à l'ouverture ; marquage d'une ligne ou de toutes, puis relecture du badge.
// Ancré sous la cloche dès md (M .pop, anchor = son span), feuille du bas au téléphone ; le corps défile, pas le panneau.
export function NotificationPanel({ onClose, anchor }: { onClose: () => void; anchor: RefObject<HTMLElement | null> }) {
  const store = unreadStore()
  const unread = useSyncExternalStore(store.subscribe, store.get, () => 0)
  const [list, setList] = useState<Notification[] | null>(null)
  const [failed, setFailed] = useState(false)
  // Une écriture à la fois : aria-disabled et garde, jamais disabled.
  const [busy, setBusy] = useState(false)
  const inflight = useRef(false)
  const rows = useRef<HTMLUListElement>(null)
  const all = useRef<HTMLButtonElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  // Rang de la ligne dont le « Marquer comme lu » vient de disparaître sous le focus.
  const refocus = useRef<number | null>(null)

  // 2xx au corps illisible (api() rend null) : une lecture en échec, jamais le chargement sans fin.
  const load = () => api<{ notifications: Notification[] } | null>('/api/notifications')
    .then((r) => (Array.isArray(r?.notifications) ? setList(r.notifications) : setFailed(true)), () => setFailed(true))
  const onOpen = useEffectEvent(load)
  useEffect(() => void onOpen(), [])

  // Juste après le rendu qui retire le bouton, le focus tombé sur body va au « Marquer comme lu » suivant, sinon à « Tout marquer comme
  // lu ». Rien si le joueur a mis le focus ailleurs pendant la requête.
  useLayoutEffect(() => {
    const i = refocus.current
    refocus.current = null
    if (i === null || document.activeElement !== document.body) return
    const next = [...(rows.current?.children ?? [])].slice(i + 1).map((li) => li.querySelector('button')).find(Boolean)
    ;(next ?? all.current)?.focus()
  }, [list])

  // ids absent : tout lire.
  async function mark(ids?: string[], row?: number) {
    if (inflight.current) return
    inflight.current = true
    setBusy(true)
    try {
      await api('/api/notifications', { method: 'PATCH', body: JSON.stringify(ids ? { ids } : {}), idem: true })
      refocus.current = row ?? null
      setList((l) => l && l.map((n) => (!ids || ids.includes(n.id) ? { ...n, read: true } : n)))
      // Badge relu avant de rendre la main (refresh ne rejette jamais) : sinon un second Entrée sur « Tout marquer comme lu », lu avec
      // l'ancien compte, renverrait un PATCH {} sous une clé neuve.
      await store.refresh()
    } catch (e) {
      toast(userMessage(e, unsure(e) ? UNSURE : 'L\'action n\'a pas abouti.'))
    } finally {
      inflight.current = false
      setBusy(false)
    }
  }

  // Voulu, même sous « Aucune notification. » : « Tout marquer comme lu » suit aussi le badge, pour effacer les non-lues au-delà des 50 affichées.
  const none = !unread && !list?.some((n) => !n.read)
  // Non lues parmi les 50 affichées ; « Tout est lu » seulement si le badge le dit aussi.
  const shown = list?.filter((n) => !n.read).length ?? 0
  const sub = !list ? null : none ? 'Tout est lu' : shown ? `${formatInt(shown)} non lue${shown > 1 ? 's' : ''}` : null
  return (
    <Modal
      onClose={onClose}
      label="Notifications"
      placement="anchor-bell"
      anchor={anchor}
      className="card-frame relative flex w-full max-w-md animate-fade-in-up flex-col max-h-[90vh]"
    >
      <div className="flex shrink-0 items-center gap-2.5 border-b border-[var(--color-border)] py-2.5 pr-2.5 pl-5 max-md:pt-1.5">
        <h2 ref={title} tabIndex={-1} className="inline-flex min-w-0 flex-1 items-center gap-2 text-[19px] leading-tight font-bold outline-none">
          <BellIcon className="size-[22px] shrink-0 text-[var(--color-accent)]" />
          Notifications
        </h2>
        {sub && <small className="text-[12.5px] whitespace-nowrap text-[var(--color-foreground)]/70">{sub}</small>}
        <button type="button" aria-label="Fermer les notifications" onClick={onClose} className={`${iconBtn} shrink-0 transition-colors`}>
          <X className="size-6" />
        </button>
      </div>
      {failed ? (
        <div className="flex flex-col items-center gap-3 px-5 py-8 text-center">
          <p role="alert" className="text-sm">Impossible de charger cette page.</p>
          <button
            type="button"
            // « Réessayer » disparaît pendant la relecture : le focus passe au titre, jamais sur body.
            onClick={() => {
              title.current?.focus()
              setFailed(false)
              void load()
            }}
            className={ghost}
          >
            Réessayer
          </button>
        </div>
      ) : !list ? (
        <Loading label="Chargement des notifications" />
      ) : (
        <>
          <div className="flex shrink-0 justify-end px-3 pt-1.5">
            <button
              ref={all}
              type="button"
              aria-disabled={none || busy || undefined}
              onClick={() => { if (!none) void mark() }}
              className={`${ghostSm} gap-1.5`}
            >
              <CheckCheck className="size-4 shrink-0" />
              Tout marquer comme lu
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pt-1 pb-2.5">
            {list.length === 0 ? (
              <p className="py-6 text-center text-sm">Aucune notification.</p>
            ) : (
              <ul ref={rows} aria-label="Notifications récentes" className="grid gap-0.5">
                {list.map((n, i) => {
                  const { text, href } = notificationView(n)
                  const [, Icon, tone] = kindOf(n.type)
                  const card = cardOf(n)
                  const unreadRow = n.read ? '' : 'bg-[var(--color-accent)]/7 ring-1 ring-inset ring-[var(--color-accent)]/22'
                  const weight = n.read ? 'font-medium' : 'font-semibold'
                  return (
                    <li key={n.id} className={`flex items-center gap-3 rounded-[14px] px-2.5 py-2 ${unreadRow}`}>
                      <span className={`relative grid size-[38px] shrink-0 place-items-center self-start rounded-xl mt-1 ${tone}`}>
                        <Icon className="size-[19px]" />
                        {!n.read && <span aria-hidden="true" className="absolute -top-[3px] -right-[3px] size-2.5 rounded-full bg-[var(--color-accent)] ring-2 ring-[var(--color-surface)]" />}
                      </span>
                      <div className="grid min-w-0 flex-1 text-sm">
                        {href ? (
                          <Link href={href} onNavigate={onClose} className={`flex min-h-11 items-center underline-offset-2 hover:underline ${weight}`}>
                            {text}
                          </Link>
                        ) : (
                          <p className={`py-1 ${weight}`}>{text}</p>
                        )}
                        <p className="-mt-1 text-xs tabular-nums">
                          <time dateTime={n.created_at} className={n.read ? 'text-[var(--color-foreground)]/70' : 'font-semibold text-[var(--color-accent-light)]'}>
                            {formatAgo(n.created_at)}
                          </time>
                          {!n.read && <span className="sr-only"> · non lue</span>}
                        </p>
                      </div>
                      {card && <span className="shrink-0"><Card card={card} size="mini" /></span>}
                      {!n.read && (
                        // Icône seule (M .pop : aucune action par ligne) : le texte garde la largeur, le nom reste « Marquer comme lu ».
                        <button
                          type="button"
                          aria-label="Marquer comme lu"
                          title="Marquer comme lu"
                          aria-disabled={busy || undefined}
                          onClick={() => void mark([n.id], i)}
                          className={`${iconBtn} shrink-0 text-[var(--color-foreground)]/70 transition-colors hover:text-[var(--color-foreground)] aria-disabled:cursor-not-allowed aria-disabled:opacity-60`}
                        >
                          <Check className="size-5" />
                        </button>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </>
      )}
    </Modal>
  )
}
