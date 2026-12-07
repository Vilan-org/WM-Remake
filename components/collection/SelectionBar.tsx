'use client'

import { CheckCheck, Tag, Trash2, X } from 'lucide-react'
import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { createTag } from '@/components/card/TagPicker'
import { danger as dangerBase, ghost as ghostBase } from '@/components/ui/button'
import { Modal } from '@/components/ui/Modal'
import { toast } from '@/components/ui/toast'
import { WCoin } from '@/components/ui/WCoin'
import { ApiError, apiOnce, unsure, userMessage } from '@/lib/api'
import { formatInt } from '@/lib/format'
import { createBrowserSupabase } from '@/lib/supabase/browser'
import type { TagCount } from './CollectionToolbar'

type Props = {
  ids: string[]
  // Grille en relecture ou en échec : ses copies sont celles de la requête d'avant, rien ne s'y applique.
  loading: boolean
  onSelectAll: () => void
  tags: TagCount[]
  tagsFailed: boolean
  // Étiquettes posées ou retirées : la page relit la grille et les nombres de copies.
  onTagged: () => void
  // Défausse finie (même en partie) : la page ne garde sélectionnées que `keep` (lots sans verdict) et relit grille, étiquettes et solde.
  onDiscarded: (keep: string[]) => void
}

type Action = 'apply' | 'remove' | 'discard'

// 0 et 1 au singulier, comme le veut le français.
const n = (count: number, one: string, many: string) => `${formatInt(count)} ${count > 1 ? many : one}`
const chunks = <T,>(xs: T[], size: number) => Array.from({ length: Math.ceil(xs.length / size) }, (_, i) => xs.slice(i * size, (i + 1) * size))

const ghost = `${ghostBase} gap-1.5`
const primary = 'inline-flex min-h-11 items-center rounded-xl bg-[var(--color-accent)] px-4 text-sm font-semibold text-[var(--color-accent-foreground)] transition-colors hover:bg-[var(--color-accent-light)] aria-disabled:cursor-not-allowed aria-disabled:opacity-80'
// Étiquettes au téléphone : seconde rangée, moitié de largeur chacune, sans icône (M .selbar .sel-acts).
const tagAction = 'justify-center max-sm:order-1 max-sm:flex-1 max-sm:px-2'
const field = 'w-full min-h-11 rounded-xl border border-[var(--color-foreground)]/40 bg-[var(--color-surface-light)] px-3 text-sm'
// Irréversible : rouge plein, distinct d'« Annuler » (texte blanc ≥ 4,5:1 au repos, au survol et en cours, lib/contrast.test.ts).
const danger = `${dangerBase} gap-1.5`
const tagsError = <p role="alert" className="text-sm text-red-400">Tes étiquettes n&apos;ont pas pu être chargées.</p>
const BULK_UNSURE = 'La défausse n\'a pas été confirmée\u00a0: une partie a peut-être eu lieu. Ton solde et ta collection se mettent à jour.'

// Multi-sélection (R§2.2) : étiquette appliquée ou retirée en direct par PostgREST (lots de 100, R§3.3), défausse en masse par lots de 50.
export function SelectionBar({ ids, loading, onSelectAll, tags, tagsFailed, onTagged, onDiscarded }: Props) {
  const id = useId()
  const [action, setAction] = useState<Action | null>(null)
  const [name, setName] = useState('')
  const [tagId, setTagId] = useState('')
  // Jamais disabled sur le bouton pressé (le focus tomberait sur body) : aria-disabled et une garde.
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [blank, setBlank] = useState(false)
  // Une Idempotency-Key par lot (ses copies), gardée tant que son issue est inconnue (apiOnce).
  const keys = useRef(new Map<string, string>())
  // Sélection laissée par la dernière défausse (onDiscarded(keep)) : ses clés ne valent que pour elle, toute autre est une nouvelle intention.
  const kept = useRef<string[] | null>(null)
  const none = ids.length === 0
  const off = none || loading
  const noTags = tagsFailed || !tags.length

  const open = (a: Action) => {
    if (off) return
    setError(null)
    setBlank(false)
    setAction(a)
  }

  // maybe : message d'un échec sans verdict du serveur (réseau, 5xx), quand l'action a pu avoir lieu.
  async function run(work: () => Promise<void>, failure: string, maybe = failure) {
    if (busy) return
    setBusy(true)
    try {
      await work()
    } catch (e) {
      setError(userMessage(e, unsure(e) ? maybe : failure))
    } finally {
      setBusy(false)
      setAction(null)
    }
  }

  const apply = () => {
    // Que des espaces : la modale reste ouverte et le dit.
    if (!name.trim()) {
      setBlank(true)
      return Promise.resolve()
    }
    return applyNamed()
  }
  const applyNamed = () => run(async () => {
    const label = name.trim()
    const sb = createBrowserSupabase()
    try {
      const tag = tags.find((t) => t.name.toLowerCase() === label.toLowerCase()) ?? await createTag(label)
      for (const part of chunks(ids, 100)) {
        const { error } = await sb.from('user_card_tags')
          .upsert(part.map((c) => ({ user_card_id: c, tag_id: tag.id })), { onConflict: 'user_card_id,tag_id', ignoreDuplicates: true })
        if (error) throw error
      }
      toast(`Étiquette « ${tag.name} » appliquée à ${n(ids.length, 'carte', 'cartes')}`)
    } finally {
      setName('')
      onTagged()
    }
  }, 'L\'étiquette n\'a pas pu être appliquée à toutes les cartes.')

  const remove = () => run(async () => {
    const tag = tags.find((t) => t.id === tagId)
    if (!tag) return
    const sb = createBrowserSupabase()
    try {
      for (const part of chunks(ids, 100)) {
        const { error } = await sb.from('user_card_tags').delete().eq('tag_id', tag.id).in('user_card_id', part)
        if (error) throw error
      }
      toast(`Étiquette « ${tag.name} » retirée`)
    } finally {
      onTagged()
    }
  }, 'L\'étiquette n\'a pas pu être retirée de toutes les cartes.')

  const discard = () => run(async () => {
    // Même référence que keep : la relance de la sélection laissée ; sinon (même contenu resélectionné compris) les clés gardées ne servent plus.
    if (ids !== kept.current) keys.current.clear()
    let done = 0
    let failed = 0
    // Copies des lots qui ont reçu un verdict du serveur ; keep : celles qui restent sélectionnées pour la relance.
    let answered = 0
    let keep: string[] = []
    try {
      for (const part of chunks(ids, 50)) {
        const r = await apiOnce<{ discarded_count: number; failed?: unknown[] }>(keys.current, part.join(), '/api/user-cards/bulk-discard', {
          method: 'POST', body: JSON.stringify({ card_ids: part }),
        })
        // Réponse lue d'abord : un corps illisible (null) échoue ici, et ce lot reste dans keep.
        done += r.discarded_count
        failed += r.failed?.length ?? 0
        answered += part.length
      }
      if (failed) setError(`${n(failed, 'carte n\'a', 'cartes n\'ont')} pas pu être défaussée${failed > 1 ? 's' : ''}.`)
    } catch (e) {
      // Lot sans verdict : lui et les suivants restent sélectionnés ; relancé, ce lot garde sa clé et le serveur rejoue sa réponse.
      // 429 (M ?etat=ralentir) : rien de ce lot n'a eu lieu ; toast de l'app, lui et les suivants restent sélectionnés pour réessayer.
      const slow = e instanceof ApiError && e.status === 429
      if (slow || unsure(e)) keep = ids.slice(answered)
      if (!slow) throw e
      const msg = userMessage(e, 'Le site demande de ralentir').replace(/\.$/, '')
      toast(done ? `${msg}.` : `${msg}. Rien n'a été défaussé\u00a0: réessaie dans un instant.`)
    } finally {
      if (done) toast(`${n(done, 'carte défaussée', 'cartes défaussées')}\u00a0: +${n(done, 'wikibidou', 'wikibidous')}`)
      kept.current = keep
      onDiscarded(keep)
    }
  }, 'La défausse s\'est arrêtée en cours de route.', BULK_UNSURE)

  const submit = (e: FormEvent, go: () => Promise<void>, off = false) => {
    e.preventDefault()
    if (!off) void go()
  }

  return (
    // Collée en bas de la zone de défilement, après la grille (M .selbar) : reste sous la main en parcourant les cartes. data-selbar : les
    // toasts passent au-dessus (app/globals.css). Au téléphone, deux rangées comme M : compte, « Tout sélectionner » en icône, « Défausser » ;
    // puis les deux actions d'étiquette.
    <div data-selbar className="sticky bottom-4 z-30 mx-auto w-full max-w-5xl space-y-2">
      <div className="card-frame flex flex-wrap items-center gap-2 border-[var(--color-accent)]/45 bg-[var(--color-surface-light)] p-2.5 shadow-[0_18px_40px_-12px_rgb(0_0_0/0.95)] sm:gap-3 sm:p-3">
        <p aria-live="polite" className="flex-1 text-sm font-medium tabular-nums sm:flex-none">
          {none ? 'Aucune carte sélectionnée' : n(ids.length, 'carte sélectionnée', 'cartes sélectionnées')}
        </p>
        <button type="button" title="Tout sélectionner" aria-disabled={loading} onClick={() => { if (!loading) onSelectAll() }} className={`${ghost} justify-center max-sm:w-11 max-sm:px-0`}>
          <CheckCheck aria-hidden="true" className="size-4" />
          <span className="max-sm:sr-only">Tout sélectionner</span>
        </button>
        <button type="button" aria-disabled={off} onClick={() => open('apply')} className={`${ghost} ${tagAction} sm:ml-auto`}>
          <Tag aria-hidden="true" className="size-4 max-sm:hidden" />
          Appliquer une étiquette
        </button>
        <button type="button" aria-disabled={off} onClick={() => open('remove')} className={`${ghost} ${tagAction}`}>
          <X aria-hidden="true" className="size-4 max-sm:hidden" />
          Retirer l&apos;étiquette
        </button>
        {/* Le gain en pastille, hors du nom du bouton. */}
        <button type="button" aria-disabled={off} onClick={() => open('discard')} className={`${ghost} justify-center`}>
          <Trash2 aria-hidden="true" className="size-4" />
          Défausser
          {!none && <span aria-hidden="true" className="rounded-full bg-amber-300/15 px-1.5 text-xs font-bold text-[var(--color-coin)]">+{formatInt(ids.length)}{'\u202f'}W</span>}
        </button>
      </div>
      {error && <p role="alert" className="text-sm font-medium text-red-400">{error}</p>}

      {action === 'apply' && (
        <Dialog id={id} title="Appliquer une étiquette" onClose={() => setAction(null)}>
          <form onSubmit={(e) => submit(e, apply)} className="space-y-4">
            <p className="text-sm text-[var(--color-foreground)]/70">À {n(ids.length, 'carte sélectionnée', 'cartes sélectionnées')}.</p>
            <div className="space-y-1.5">
              <label htmlFor={`${id}-name`} className="text-sm font-medium">Étiquette</label>
              <input
                id={`${id}-name`}
                list={`${id}-tags`}
                required
                maxLength={48}
                value={name}
                aria-invalid={blank}
                aria-describedby={blank ? `${id}-blank` : undefined}
                onChange={(e) => {
                  setName(e.target.value)
                  setBlank(false)
                }}
                className={field}
              />
              <datalist id={`${id}-tags`}>{tags.map((t) => <option key={t.id} value={t.name} />)}</datalist>
              {blank && <p id={`${id}-blank`} role="alert" className="text-sm text-red-400">Le nom de l&apos;étiquette ne peut pas être vide.</p>}
            </div>
            {tagsFailed && tagsError}
            <Actions off={busy} onCancel={() => setAction(null)}>Appliquer</Actions>
          </form>
        </Dialog>
      )}

      {action === 'remove' && (
        <Dialog id={id} title="Retirer l'étiquette" onClose={() => setAction(null)}>
          <form onSubmit={(e) => submit(e, remove, noTags)} className="space-y-4">
            <p className="text-sm text-[var(--color-foreground)]/70">Des {n(ids.length, 'carte sélectionnée', 'cartes sélectionnées')}.</p>
            {tagsFailed ? tagsError : tags.length ? (
              <div className="space-y-1.5">
                <label htmlFor={`${id}-tag`} className="text-sm font-medium">Étiquette</label>
                <select id={`${id}-tag`} required value={tagId} onChange={(e) => setTagId(e.target.value)} className={field}>
                  <option value="">Choisir une étiquette</option>
                  {tags.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </div>
            ) : (
              <p className="text-sm">Tu n&apos;as encore aucune étiquette.</p>
            )}
            {/* Aucune étiquette à retirer (ou illisibles) : « Retirer » ne fermerait la modale sur rien. */}
            <Actions off={busy || noTags} onCancel={() => setAction(null)}>Retirer</Actions>
          </form>
        </Dialog>
      )}

      {action === 'discard' && (
        <Dialog id={id} title={`Défausser ${n(ids.length, 'carte', 'cartes')}\u202f?`} onClose={() => setAction(null)}>
          <p className="text-sm">Tu gagneras {n(ids.length, 'wikibidou', 'wikibidous')}. Action irréversible.</p>
          <div className="flex flex-wrap justify-end gap-3">
            <button type="button" onClick={() => setAction(null)} className={ghost}>Annuler</button>
            <button type="button" aria-disabled={busy} onClick={() => void discard()} className={danger}>
              Défausser
              <WCoin />
              <span aria-hidden="true" className="rounded-full bg-black/25 px-1.5 text-xs">+{formatInt(ids.length)}{'\u202f'}W</span>
            </button>
          </div>
        </Dialog>
      )}
    </div>
  )
}

function Dialog({ id, title, onClose, children }: { id: string; title: string; onClose: () => void; children: ReactNode }) {
  return (
    <Modal onClose={onClose} labelledBy={`${id}-title`} className="card-frame relative w-full max-w-md animate-fade-in-up space-y-4 p-6">
      <h2 id={`${id}-title`} className="text-xl font-bold">{title}</h2>
      {children}
    </Modal>
  )
}

function Actions({ off, onCancel, children }: { off: boolean; onCancel: () => void; children: ReactNode }) {
  return (
    <div className="flex flex-wrap justify-end gap-3">
      <button type="button" onClick={onCancel} className={ghost}>Annuler</button>
      <button type="submit" aria-disabled={off} className={primary}>{children}</button>
    </div>
  )
}
