'use client'

import { Bookmark, BookmarkCheck, Gavel, Shield, Swords, TriangleAlert, X, type LucideIcon } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { MarketPanel } from '@/components/market/MarketPanel'
import { Gain } from '@/components/ui/Badge'
import { Modal } from '@/components/ui/Modal'
import { ProBadge } from '@/components/ui/ProBadge'
import { toast } from '@/components/ui/toast'
import { WCoin } from '@/components/ui/WCoin'
import { tabKey } from '@/components/ui/tabs'
import { danger, ghost, iconBtn } from '@/components/ui/button'
import { api, apiOnce, unsure, UNSURE, userMessage } from '@/lib/api'
import { formatInt } from '@/lib/format'
import { usePrefs } from '@/lib/prefs'
import { rarityOf, type RarityCode } from '@/lib/rarity'
import { createBrowserSupabase } from '@/lib/supabase/browser'
import { readWished, saveWished } from '@/lib/wishlist'
import { Card, showsImage, type CardFace } from './Card'
import { ImageCredit, type Credit } from './ImageCredit'
import { SellBox } from './SellBox'
import { TagPicker, type Tag } from './TagPicker'

// Carte du catalogue (wm.cards_page, rest/v1/cards) ; q_score et pageviews manquent dans une copie de collection.
export type CatalogCard = CardFace & {
  id: string
  wikipedia_url: string
  summary?: string | null
  q_score?: number | null
  pageviews?: number | null
}

// Copie possédée (Item de wm.my_collection).
export type OwnedItem = {
  id: string
  card_id: string
  card: CatalogCard
  snapshot_title?: string
  snapshot_rarity?: RarityCode
  snapshot_category?: string | null
  snapshot_atk?: number
  snapshot_def?: number
  is_shiny: boolean
  starred: boolean
  count?: number
  // Date d'obtention (marque « Nouvelle », dernières obtenues de la Collection).
  obtained_at?: string
  tags: Tag[]
}

export type CardChange = { starred?: boolean; tags?: Tag[]; wishlisted?: boolean }

// Une copie s'affiche avec son snapshot (C11) : rareté, titre et stats figés au tirage.
export const faceOf = (i: OwnedItem): CardFace => ({
  ...i.card,
  wikipedia_title: i.snapshot_title ?? i.card.wikipedia_title,
  rarity: i.snapshot_rarity ?? i.card.rarity,
  category: i.snapshot_category ?? i.card.category,
  atk: i.snapshot_atk ?? i.card.atk,
  def: i.snapshot_def ?? i.card.def,
})

// Réponse perdue ou 5xx : la défausse a pu avoir lieu ; relancée, elle garde sa clé et le serveur rejoue sa réponse.
const DISCARD_UNSURE = 'La défausse n\'a pas été confirmée\u00a0: la carte a peut-être été défaussée. Ton solde et ta collection se mettent à jour.'

type Props = {
  item: OwnedItem | CatalogCard
  onClose: () => void
  // balance null : issue inconnue, solde à relire. closed : la modale était déjà fermée, la grille se relit tout de suite.
  onDiscarded?: (balance: number | null, closed: boolean) => void
  onChanged?: (change: CardChange) => void
  // Copie mise aux enchères, juste avant la navigation vers son enchère (P20) ; onUnsure : issue inconnue, la grille se relit.
  onListed?: () => void
  onUnsure?: () => void
}

type Meta = Pick<CatalogCard, 'summary' | 'q_score' | 'pageviews'>
const TABS = ['details', 'market'] as const

// Modale de carte (R§6.5). Copie possédée : étiquettes, favori, mise aux enchères et défausse ; catalogue : liste de souhaits.
export function CardModal({ item, onClose, onDiscarded, onChanged, onListed, onUnsure }: Props) {
  const owned = 'card' in item ? item : null
  const card = owned ? owned.card : (item as CatalogCard)
  // Masquée d'office par le dernier signalement (10e signaleur) : la modale montre l'emblème sans attendre la grille.
  const [hiddenNow, setHiddenNow] = useState<string | null>(null)
  const hidden = hiddenNow === card.id
  const face = { ...(owned ? faceOf(owned) : card), ...(hidden && { hide_image: true }) }
  const r = rarityOf(face.rarity)
  const id = useId()
  const [tab, setTab] = useState<(typeof TABS)[number]>('details')
  const [starred, setStarred] = useState(owned?.starred ?? false)
  const [tags, setTags] = useState(owned?.tags ?? [])
  const [meta, setMeta] = useState<Meta>({ summary: card.summary, q_score: card.q_score, pageviews: card.pageviews })
  const [wished, setWished] = useState<boolean | null>(null)
  const [selling, setSelling] = useState(false)
  // Vente en cours : la boîte reste ouverte jusqu'à son issue.
  const [listing, setListing] = useState(false)
  // Jamais disabled sur un bouton qu'on vient de presser : le navigateur poserait le focus sur body (aria-disabled et garde à la place).
  const [busy, setBusy] = useState(false)
  // Défausse en confirmation (V7) : le panneau remplace le pied ; back : « Défausser » reprend le focus à son retour (Annuler, refus).
  const [confirming, setConfirming] = useState(false)
  const [back, setBack] = useState(false)
  const starring = useRef(false)
  // Une Idempotency-Key par copie défaussée, gardée tant que l'issue est inconnue (apiOnce).
  const keys = useRef(new Map<string, string>())
  // Défausse finie après la fermeture (ou sous Activity) : pas d'onClose (il fermerait la modale ouverte depuis), et l'issue passe aussi en toast.
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const [error, setError] = useState<string | null>(null)
  const needMeta = card.q_score === undefined || card.pageviews === undefined
  const isOwned = !!owned
  const imageShown = showsImage(hidden ? { ...card, hide_image: true } : card, usePrefs().hideSensitive)
  const canReport = !!card.image_url && !card.hide_image && !hidden
  // Crédit rangé avec sa carte : une modale réutilisée pour une autre carte n'affiche jamais celui de la précédente.
  const [credit, setCredit] = useState<(Credit & { card_id: string }) | null>(null)

  // À l'ouverture : la méta absente d'une copie (comme l'original, qui lit cards?id=eq.), l'état de la liste de souhaits d'une carte du catalogue.
  useEffect(() => {
    const sb = createBrowserSupabase()
    let live = true
    if (needMeta) {
      void sb.from('cards').select('summary,q_score,pageviews').eq('id', card.id).maybeSingle()
        .then(({ data }) => { if (live && data) setMeta(data as Meta) })
    }
    if (!isOwned) {
      // Lecture en échec : dit, et l'état reste inconnu (« Ajouter » reste sûr, un doublon revient en 23505).
      void readWished(card.id).then((w) => {
        if (!live) return
        if (w === null) setError('Ta liste de souhaits n\'a pas pu être lue.')
        else setWished(w)
      })
    }
    return () => { live = false }
  }, [card.id, needMeta, isOwned])

  useEffect(() => {
    if (!imageShown) return
    let live = true
    // 404 (carte sans média) ou erreur : aucune ligne.
    api<Credit | null>(`/api/cards/${card.id}/credits`).then((c) => { if (live && c) setCredit({ ...c, card_id: card.id }) }, () => {})
    return () => { live = false }
  }, [card.id, imageShown])

  // Signalement d'image (D:638) : l'état est lu à l'ouverture ; une lecture en échec laisse le bouton actif, non pressé.
  const [reported, setReported] = useState(false)
  const [reportReady, setReportReady] = useState(false)
  const [reportError, setReportError] = useState<string | null>(null)
  const reportBusy = useRef(false)
  const closeRef = useRef<HTMLButtonElement>(null)
  const sellRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!canReport) return
    let live = true
    api<{ reported: boolean }>(`/api/cards/${card.id}/image-report`)
      .then((r) => { if (live) setReported(r.reported === true) }, () => {})
      .finally(() => { if (live) setReportReady(true) })
    return () => { live = false }
  }, [card.id, canReport])

  async function toggleReport() {
    if (!reportReady || reportBusy.current) return
    reportBusy.current = true
    setReportError(null)
    const next = !reported
    try {
      const r = await apiOnce<{ reported: boolean; hidden: boolean } | null>(keys.current, `image-report:${card.id}:${next}`, `/api/cards/${card.id}/image-report`, { method: next ? 'POST' : 'DELETE' })
      if (!r) throw new Error('illisible')
      setReported(r.reported)
      toast(r.reported ? 'Image signalée. L\'équipe va la vérifier.' : 'Signalement retiré.')
      if (r.hidden) {
        setHiddenNow(card.id)
        // Le bouton disparaît : le focus passe à « Fermer » plutôt que de tomber sur body.
        closeRef.current?.focus()
      }
    } catch (e) {
      setReportError(unsure(e) ? UNSURE : userMessage(e, UNSURE))
    }
    reportBusy.current = false
  }

  async function toggleStar() {
    // Un PATCH à la fois : un double clic laisserait l'écran et la base en désaccord.
    if (!owned || starring.current) return
    starring.current = true
    const next = !starred
    setStarred(next)
    // select('id') : une ligne que la RLS écarte n'est pas modifiée et ne revient pas, ce n'est pas un succès.
    const { data: rows, error } = await createBrowserSupabase().from('user_cards').update({ starred: next }).eq('id', owned.id).select('id')
    starring.current = false
    if (error || !rows?.length) {
      setStarred(!next)
      setError('Le favori n\'a pas pu être enregistré.')
    } else onChanged?.({ starred: next })
  }

  async function toggleWish() {
    if (busy) return
    setBusy(true)
    setError(null)
    const ok = await saveWished(card.id, !wished)
    setBusy(false)
    if (!ok) return setError('La liste de souhaits n\'a pas pu être mise à jour.')
    setWished(!wished)
    onChanged?.({ wishlisted: !wished })
  }

  async function discard() {
    if (!owned || busy) return
    setBusy(true)
    setError(null)
    try {
      // Clé née au clic confirmé, gardée tant que l'issue est inconnue : le panneau reste ouvert et sa relance la rejoue.
      const { balance } = await apiOnce<{ balance: number }>(keys.current, owned.id, `/api/user-cards/${owned.id}/discard`, { method: 'POST' })
      toast('Carte défaussée\u00a0: +1 wikibidou')
      onDiscarded?.(balance, !mounted.current)
      if (mounted.current) return onClose()
    } catch (e) {
      const message = userMessage(e, unsure(e) ? DISCARD_UNSURE : 'La carte n\'a pas pu être défaussée.')
      if (unsure(e)) onDiscarded?.(null, !mounted.current)
      else {
        // Refus connu : le panneau se ferme, « Défausser » reprend le focus et l'alerte dit pourquoi.
        setConfirming(false)
        setBack(true)
      }
      // Toujours dans la modale : cachée par Activity (effets nettoyés), elle revient avec son alerte ; démontée, setError est sans effet.
      setError(message)
      if (!mounted.current) toast(message)
    }
    // Aussi démontée : une page cachée par Activity garde son état, et la modale réaffichée ne doit pas rester bloquée.
    setBusy(false)
  }

  const tabProps = (t: typeof tab) => ({
    id: `${id}-tab-${t}`,
    type: 'button' as const,
    role: 'tab',
    'aria-selected': tab === t,
    'aria-controls': `${id}-panel`,
    tabIndex: tab === t ? 0 : -1,
    onClick: () => setTab(t),
    onKeyDown: (e: KeyboardEvent) => tabKey(e, TABS, tab, id, setTab),
    className: `inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold transition-colors ${tab === t ? 'bg-[var(--color-accent)] text-[var(--color-accent-foreground)]' : 'hover:bg-[var(--color-surface)]'}`,
  })

  return (
    <Modal
      onClose={onClose}
      labelledBy={`${id}-title`}
      // Feuille plein écran au téléphone (M .dlg-carte) : le panneau couvre le voile (fixed dans son bloc conteneur, le voile, qui a un backdrop-filter).
      className="card-frame relative w-full animate-fade-in-up p-6 pt-14 sm:pt-6 max-w-2xl max-h-[90vh] overflow-y-auto md:max-w-[55rem] max-sm:fixed max-sm:inset-0 max-sm:max-h-none max-sm:rounded-none max-sm:border-0 max-sm:px-4"
    >
      <button
        type="button"
        aria-label="Fermer"
        ref={closeRef}
        onClick={onClose}
        className={`${iconBtn} absolute top-3 right-3 transition-colors`}
      >
        <X className="size-6" />
      </button>
      <div className="flex flex-col md:flex-row gap-6">
        <div className="flex-shrink-0 flex justify-center">
          <Card
            card={face}
            owned={!!owned}
            starred={starred}
            onToggleStar={owned ? () => void toggleStar() : undefined}
            count={owned?.count}
            isShiny={owned?.is_shiny}
            excerpt={meta.summary}
          />
        </div>
        <div className="flex-1 flex flex-col min-w-0 md:pr-2 gap-4">
          <div className="md:pr-10">
            <h2 id={`${id}-title`} className="text-xl font-bold" style={{ fontFamily: 'var(--font-heading)' }}>
              {face.wikipedia_title}
            </h2>
            <p className="text-sm font-semibold" style={{ color: `var(--color-rarity-${r.css})` }}>
              {r.label}
              {owned?.is_shiny && ' · Brillante'}
            </p>
          </div>
          <div role="tablist" aria-label="Vue de la carte" className="flex gap-1 rounded-xl bg-[var(--color-surface-light)] p-1">
            <button {...tabProps('details')}>Détails</button>
            <button {...tabProps('market')}>
              Marché
              <ProBadge active={tab === 'market'} />
            </button>
          </div>
          <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${tab}`} className="flex flex-col gap-4">
            {tab === 'market' ? (
              <MarketPanel cardId={card.id} />
            ) : (
              <>
                {face.category && <p className="text-sm text-[var(--color-foreground)]/70">{face.category}</p>}
                {owned ? (
                  <section aria-labelledby={`${id}-tags`} className="space-y-2">
                    <h3 id={`${id}-tags`} className="text-xs font-bold tracking-wider text-[var(--color-foreground)]/60">ÉTIQUETTES</h3>
                    <TagPicker
                      userCardId={owned.id}
                      tags={tags}
                      onChange={(t) => {
                        setTags(t)
                        onChanged?.({ tags: t })
                      }}
                    />
                  </section>
                ) : (
                  // État encore inconnu = absent : un ajout en double revient en 23505, traité comme réussi.
                  <button
                    type="button"
                    aria-disabled={busy}
                    onClick={() => void toggleWish()}
                    className={`inline-flex min-h-11 items-center justify-center gap-2 self-start rounded-xl px-4 text-sm font-medium transition-colors aria-disabled:cursor-not-allowed aria-disabled:opacity-45 ${wished ? 'border border-[var(--color-foreground)]/40 hover:bg-[var(--color-surface-light)]' : 'bg-[var(--color-accent)]/10 text-[var(--color-accent)] hover:bg-[var(--color-accent)]/15'}`}
                  >
                    {wished ? <BookmarkCheck className="size-4 text-[var(--color-accent)]" /> : <Bookmark className="size-4" />}
                    {wished ? 'Retirer de ma liste de souhaits' : 'Ajouter à ma liste de souhaits'}
                  </button>
                )}
                {/* Sous-libellés de M (ct-stats) ; « de l'article » tombe au téléphone (M .ct-long). */}
                <div className="grid grid-cols-2 gap-3">
                  <Stat label="ATK" sub="longueur" icon={Swords} tone="text-red-400">{formatInt(face.atk ?? 0)}</Stat>
                  <Stat label="DEF" sub="qualité" icon={Shield} tone="text-blue-400">{formatInt(face.def ?? 0)}</Stat>
                </div>
                {/* Bloc méta : /60 et non le /30 d'origine (règle du plancher, docs/DESIGN.md). */}
                <div className="space-y-1 text-xs text-[var(--color-foreground)]/60">
                  {/* Q-Score avec un point comme l'original (R19) : les extensions le lisent. Les trois en rangée (M .ct-meta). */}
                  <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm font-semibold text-[var(--color-foreground)]/80 tabular-nums">
                    {meta.q_score != null && <p>{`Q-Score\u00a0: ${Number(meta.q_score).toFixed(2)}`}</p>}
                    {owned && <p>{`Exemplaires\u00a0: ${formatInt(owned.count ?? 1)}`}</p>}
                    {meta.pageviews != null && <p>{`Vues (30j)\u00a0: ${formatInt(meta.pageviews)}`}</p>}
                  </div>
                  <p className="pt-1">
                    <a
                      href={card.wikipedia_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 items-center font-medium text-[var(--color-accent-light)] underline-offset-2 hover:underline"
                    >
                      Voir l&apos;article sur Wikipédia →
                    </a>
                  </p>
                  <p>{'Texte de l\'article\u00a0: CC BY-SA 4.0 — crédits sur la page Wikipédia.'}</p>
                  {imageShown && credit?.card_id === card.id && <ImageCredit credit={credit} />}
                </div>
                {canReport && (
                  <div className="border-t border-[var(--color-border)] pt-3">
                    <button
                      type="button"
                      aria-pressed={reported}
                      aria-disabled={!reportReady}
                      onClick={() => void toggleReport()}
                      className={`${ghost} ${reported ? 'bg-[var(--color-surface-light)]' : ''}`}
                    >
                      Signaler l&apos;image
                    </button>
                    {reportError && <p role="alert" className="mt-2 text-sm text-red-400 wrap-anywhere">{reportError}</p>}
                  </div>
                )}
              </>
            )}
          </div>
          {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
          {owned && selling && (
            <SellBox
              copy={owned}
              onListed={() => onListed?.()}
              // « Annuler » disparaît avec la boîte (jamais pendant la vente : SellBox le garde) : le focus revient à son bouton.
              onCancel={() => {
                setSelling(false)
                sellRef.current?.focus()
              }}
              onUnsure={onUnsure}
              onBusy={setListing}
            />
          )}
          {owned && confirming && (
            // Confirmation dans la modale (V7, patron du recyclage en masse, SelectionBar.tsx) : pas de second dialogue, un seul « Défausser » à la fois.
            <div
              key="confirm"
              role="group"
              aria-labelledby={`${id}-discard`}
              className="mt-auto flex flex-wrap items-center gap-3 rounded-xl border border-red-400/45 bg-red-400/[0.07] p-3"
            >
              <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl bg-red-400/15 text-red-300">
                <TriangleAlert className="size-5" />
              </span>
              <div className="min-w-0 flex-1 basis-56">
                <p id={`${id}-discard`} className="font-bold">Défausser {face.wikipedia_title}{'\u202f'}?</p>
                <p className="text-sm text-[var(--color-foreground)]/80">Tu gagneras 1 wikibidou. Action irréversible.</p>
              </div>
              <div className="flex gap-3 max-sm:w-full">
                <button
                  type="button"
                  autoFocus
                  aria-disabled={busy}
                  onClick={() => {
                    if (busy) return
                    setConfirming(false)
                    setBack(true)
                  }}
                  className={`${ghost} justify-center max-sm:flex-1`}
                >
                  Annuler
                </button>
                <button type="button" aria-disabled={busy} onClick={() => void discard()} className={`${danger} justify-center gap-1.5 max-sm:flex-1`}>
                  Défausser
                  <WCoin />
                  <Gain n={1} onDanger />
                </button>
              </div>
            </div>
          )}
          {owned && !confirming && (
            <div key="actions" className="mt-auto flex flex-wrap gap-3 border-t border-[var(--color-border)] pt-4">
              <button
                ref={sellRef}
                type="button"
                aria-expanded={selling}
                aria-disabled={listing || undefined}
                onClick={() => { if (!listing) setSelling(!selling) }}
                className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-medium transition-colors bg-[var(--color-accent)]/10 text-[var(--color-accent)] hover:bg-[var(--color-accent)]/15 aria-disabled:cursor-not-allowed aria-disabled:opacity-45"
              >
                <Gavel className="size-4" />
                Mettre aux enchères
              </button>
              <button
                type="button"
                // Revenu d'une confirmation (Annuler, refus) : il reprend le focus du bouton qui disparaît.
                autoFocus={back}
                // Vente en cours : sa boîte reste ouverte jusqu'à son issue. Sinon la confirmation la replie : un seul « Annuler » à la fois.
                aria-disabled={busy || listing || undefined}
                onClick={() => {
                  if (busy || listing) return
                  setSelling(false)
                  setConfirming(true)
                }}
                className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-[var(--color-foreground)]/40 px-4 text-sm font-medium transition-colors hover:bg-[var(--color-surface-light)] aria-disabled:cursor-not-allowed aria-disabled:opacity-45"
              >
                Défausser
                <WCoin />
                +1
              </button>
            </div>
          )}
        </div>
      </div>
    </Modal>
  )
}

function Stat({ label, sub, icon: Icon, tone, children }: { label: string; sub: string; icon: LucideIcon; tone: string; children: ReactNode }) {
  return (
    <div className="card-frame flex items-center gap-3 p-3">
      <Icon aria-hidden="true" className={`size-6 shrink-0 ${tone}`} />
      <div className="min-w-0">
        <p className="text-xs font-medium text-[var(--color-foreground)]/60">{label}</p>
        <p className={`text-2xl font-bold tabular-nums ${tone}`}>{children}</p>
        <p className="text-xs text-[var(--color-foreground)]/70">{sub}<span className="max-sm:hidden"> de l&apos;article</span></p>
      </div>
    </div>
  )
}
