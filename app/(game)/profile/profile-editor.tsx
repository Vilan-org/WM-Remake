'use client'

import { Plus } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { Card, SIZES } from '@/components/card/Card'
import { CardPicker } from '@/components/profile/CardPicker'
import { copyFace, type ShowcaseItem } from '@/components/profile/types'
import { useSectionWrites } from '@/components/profile/useSectionWrites'
import { SECTIONS } from '@/components/settings/sections'
import { PageHeader } from '@/components/shell/PageHeader'
import { navEntry } from '@/components/shell/nav'
import { useShop } from '@/components/shop/ShopProvider'
import { ghost } from '@/components/ui/button'
import { Loading } from '@/components/ui/Loading'
import { ReadError, Section } from '@/components/ui/Section'
import { toast } from '@/components/ui/toast'
import { api } from '@/lib/api'
import { formatInt } from '@/lib/format'

const entry = navEntry('/profile')
type Mine = { showcase: ShowcaseItem[] }

// /profile (M4b-24) : la vitrine de son profil, avec son chargement, son échec, ses générations et sa garde (useSectionWrites). Avatar,
// bio et visibilité s'éditent dans /settings (E11, Task 16a du M6c : « Modifier le profil ») ; la Task 16b fait de /profile la vue de
// son profil. Aucun id fixe (useId) ; relu à chaque affichage (Activity compris).
export function ProfileEditor() {
  const id = useId()
  // Pseudo de la coquille (wm.nav_state), relu à chaque navigation : le lien vers sa page publique.
  const { state, failed } = useShop()
  const name = !failed && state?.nav ? state.nav.username : null
  // null : en lecture ; false : lecture en échec.
  const [slots, setSlots] = useState<ShowcaseItem[] | null | false>(null)
  // Emplacement en cours de choix.
  const [picker, setPicker] = useState<number | null>(null)
  const w = useSectionWrites<'showcase'>()
  // Titre de la section : la cible du focus de son « Réessayer ».
  const head = useRef<HTMLHeadingElement>(null)
  const root = useRef<HTMLDivElement>(null)

  // 2xx sans `showcase` lisible (api() rend null) : une lecture en échec.
  const readSlots = () => {
    const g = w.bump('showcase')
    return api<Mine | null>('/api/showcase').then((r) => (Array.isArray(r?.showcase) ? r.showcase : null), () => null).then((s) => {
      if (g !== w.gen('showcase')) return
      if (s) w.forget('showcase')
      setSlots((old) => s ?? (old || false))
    })
  }
  const onShow = useEffectEvent(() => void readSlots())
  useEffect(() => onShow(), [])

  // État affiché, auquel s'attache l'alerte.
  const shown = () => (slots || []).map((s) => `${s.position}:${s.user_card_id}`).join()
  const write = (intent: string, init: RequestInit) => w.send<Mine>('showcase', intent, '/api/showcase', init, (r) => Array.isArray(r.showcase))
  // Le bouton du même emplacement (son premier) : « Changer » après un ajout, l'ajout après « Retirer ».
  const slotButton = (position: number) => () => root.current?.querySelector<HTMLElement>(`[data-slot="${position}"] button`)
  // Depuis le sélecteur : son échec y reste affiché (onPick lève).
  const putSlot = (position: number, userCardId: string) => w.guard('showcase', async () => {
    const r = await write(`showcase:${position}:${userCardId}`, { method: 'PUT', body: JSON.stringify({ position, user_card_id: userCardId }) })
    setSlots(r.showcase)
    toast('Vitrine mise à jour.')
    // L'ajout disparaît avec le sélecteur.
    w.refocusTo(slotButton(position))
    setPicker(null)
  })
  const removeSlot = (position: number) => w.act('showcase', shown(), async () => {
    const r = await write(`unshowcase:${position}`, { method: 'DELETE', body: JSON.stringify({ position }) })
    setSlots(r.showcase)
    toast('Carte retirée de la vitrine.')
    w.refocusTo(slotButton(position))
  })

  // « Réessayer » disparaît pendant la relecture : le focus attend sur le titre.
  const retry = () => {
    head.current?.focus()
    setSlots(null)
    void readSlots()
  }
  const busy = w.busy.showcase

  return (
    <div ref={root} data-ready={slots !== null ? '' : undefined} className="space-y-6">
      <PageHeader title={entry.title} icon={entry.icon}>
        <div className="flex flex-wrap gap-3">
          {name && <Link href={`/profile/${encodeURIComponent(name)}`} className={ghost}>Voir comme les autres</Link>}
          <Link href={`/settings#${SECTIONS.profile.id}`} className={ghost}>Modifier le profil</Link>
        </div>
      </PageHeader>
      <div className="max-w-3xl">
        <Section id={`${id}-showcase`} title={slots ? `Vitrine (${formatInt(slots.length)}/4)` : 'Vitrine'} ref={head}>
          {slots === null ? (
            <Loading label="Chargement de la vitrine" />
          ) : slots === false ? (
            <ReadError onRetry={retry}>Impossible de charger cette page.</ReadError>
          ) : (
            <>
              <ul className="flex flex-wrap justify-center gap-3 sm:gap-[22px]">
                {[0, 1, 2, 3].map((position) => {
                  const s = slots.find((x) => x.position === position)
                  const desc = `${id}-slot-${position}`
                  return (
                    <li key={position} data-slot={position} className="flex flex-col items-center gap-2">
                      {s ? (
                        <>
                          <Card card={copyFace(s.user_card)} size="grid" count={s.user_card.count} isShiny={s.user_card.is_shiny} />
                          <span id={desc} className="sr-only">{s.user_card.card.wikipedia_title}</span>
                          <div className="flex flex-wrap justify-center gap-2">
                            <button type="button" aria-describedby={desc} aria-disabled={busy || undefined}
                              onClick={() => { if (!busy) setPicker(position) }} className={ghost}>Changer</button>
                            <button type="button" aria-describedby={desc} aria-disabled={busy || undefined}
                              onClick={() => void removeSlot(position)} className={ghost}>Retirer</button>
                          </div>
                        </>
                      ) : (
                        <button
                          type="button"
                          aria-disabled={busy || undefined}
                          onClick={() => { if (!busy) setPicker(position) }}
                          className={`${SIZES.grid.root} inline-flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[var(--color-foreground)]/40 p-3 text-center text-sm font-medium transition-colors hover:bg-[var(--color-surface-light)]`}
                        >
                          <Plus aria-hidden="true" className="size-6 text-[var(--color-accent)]" />
                          {`Ajouter une carte à l'emplacement ${position + 1}`}
                        </button>
                      )}
                    </li>
                  )
                })}
              </ul>
              {w.alert('showcase', shown())}
            </>
          )}
        </Section>
      </div>

      {picker !== null && <CardPicker mode="showcase" onPick={(cid) => putSlot(picker, cid)} onClose={() => setPicker(null)} />}
    </div>
  )
}
