'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Turnstile } from '@/components/auth/Turnstile'
import type { Summary } from '@/components/market/MarketPanel'
import type { MineLists } from '@/components/market/types'
import { ghost, primary } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { api, ApiError, apiOnce, unsure, userMessage } from '@/lib/api'
import { formatInt, formatTime, wikibidous } from '@/lib/format'
import { rarityOf } from '@/lib/rarity'
import { faceOf, type OwnedItem } from './CardModal'

// Durées de wm.config auction_durations (M3-24), en minutes.
const DURATIONS = [[10, '10 min'], [30, '30 min'], [60, '1 h'], [180, '3 h'], [360, '6 h'], [720, '12 h']] as const

// Réponse perdue ou 5xx : la vente a pu partir ; relancée telle quelle, elle garde sa clé et le serveur rejoue sa réponse (apiOnce).
const UNSURE = 'La mise aux enchères n\'a pas été confirmée\u00a0: la carte est peut-être déjà en vente. Relance-la telle quelle pour le savoir.'

type Sale = { base: number; duration: number }
// GET /api/marketplace/mine (wm.market_mine) : ventes en cours et plafond du joueur (gratuit ou Pro).
type Mine = Pick<MineLists, 'sellingCount' | 'maxConcurrentAuctions'>

// Le serveur rejoue par (joueur, clé) sans lire le corps : une clé par corps entier et par taille de la pile (escrow_put garde l'id de la pile).
// Hors du composant : après une issue inconnue, la relance à l'identique rejoue la réponse même si la boîte ou la modale a été fermée.
const keys = new Map<string, string>()

type Props = {
  copy: OwnedItem
  onListed: () => void
  // « Annuler » : la modale replie la boîte et rend le focus à « Mettre aux enchères ».
  onCancel: () => void
  // Issue inconnue : la copie est peut-être partie au séquestre, la grille se relit (comme la défausse).
  onUnsure?: () => void
  // Requête en cours : la modale garde la boîte ouverte, pour que son issue reste affichée.
  onBusy?: (busy: boolean) => void
}

// Boîte de vente de la modale (M3-24) : un formulaire, donc Entrée envoie ; vérification anti-bot comme /pulls (pulls-client.tsx:103-142).
export function SellBox({ copy, onListed, onCancel, onUnsure, onBusy }: Props) {
  const router = useRouter()
  const face = faceOf(copy)
  const label = rarityOf(face.rarity).label
  const [base, setBase] = useState('10')
  const [duration, setDuration] = useState(60)
  // Ouverture de la boîte : la fin prévue en part (« vers »), le rendu reste pur.
  const [openedAt] = useState(Date.now)
  const [market, setMarket] = useState<string | null>(null)
  const [mine, setMine] = useState<Mine | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Vente à relancer une fois la vérification anti-bot passée.
  const [verify, setVerify] = useState<Sale | null>(null)
  const inflight = useRef(false)
  // Vente finie après la fermeture de la modale : issue en toast, et aucune navigation loin de là où le joueur est allé (comme la défausse).
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  // Prix du marché de la rareté figée de la copie (P21).
  useEffect(() => {
    let live = true
    api<{ summary: Summary }>(`/api/marketplace/cards/${copy.card_id}/sales?scope=summary`).then(
      (r) => {
        const s = r.summary[face.rarity]
        if (live) setMarket(`Marché · ${label}\u00a0: ${s ? `${formatInt(s.average)} ${wikibidous(s.average)}` : 'aucune vente récente'}`)
      },
      (e) => { if (live) setMarket(userMessage(e, 'Le résumé du marché n\'a pas pu être lu.')) },
    )
    return () => { live = false }
  }, [copy.card_id, face.rarity, label])

  // Rappel des ventes en cours ; une lecture en échec ou illisible n'affiche rien (la vente refusée au plafond le dira).
  useEffect(() => {
    let live = true
    api<Mine | null>('/api/marketplace/mine').then(
      (r) => { if (live && typeof r?.sellingCount === 'number' && typeof r.maxConcurrentAuctions === 'number') setMine(r) },
      () => {},
    )
    return () => { live = false }
  }, [])

  async function send({ base, duration }: Sale, token?: string) {
    if (inflight.current) return
    inflight.current = true
    setBusy(true)
    onBusy?.(true)
    setError(null)
    setVerify(null)
    // Échec de /api/human-check : la vente n'est pas partie.
    let sent = false
    try {
      if (token) await api('/api/human-check', { method: 'POST', idem: true, body: JSON.stringify({ token }) })
      sent = true
      const { id } = await apiOnce<{ id: string }>(keys, `sell:${copy.id}:${copy.count ?? 1}:${base}:${duration}`, '/api/marketplace', {
        method: 'POST',
        body: JSON.stringify({ card_id: copy.id, base_amount: base, duration_minutes: duration }),
      })
      toast(`${face.wikipedia_title} a bien été mise aux enchères pour ${formatInt(base)} ${wikibidous(base)}`)
      onListed()
      if (mounted.current) router.push(`/marketplace/${id}`)
    } catch (e) {
      const body = (e instanceof ApiError ? e.body : null) as { code?: string } | null
      // Une seule relance après la vérification : un second refus s'affiche, sans boucle.
      if (body?.code === 'human_verification_required' && !token) setVerify({ base, duration })
      const maybe = sent && unsure(e)
      const message = userMessage(e, maybe ? UNSURE : 'La carte n\'a pas pu être mise aux enchères.')
      // Toujours dans la boîte : cachée par Activity (effets nettoyés), elle est encore là au retour ; démontée, setError est sans effet.
      setError(message)
      if (!mounted.current) toast(message)
      if (maybe) onUnsure?.()
    } finally {
      inflight.current = false
      setBusy(false)
      onBusy?.(false)
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    void send({ base: Number(base), duration })
  }

  return (
    <form onSubmit={submit} className="card-frame space-y-3 p-4">
      <label className="block space-y-1 text-sm font-medium">
        <span>Mise de départ</span>
        {/* La boîte s'ouvre au clic de « Mettre aux enchères » : le focus va à son premier champ. */}
        <input
          type="number"
          inputMode="numeric"
          min={1}
          max={2147483647}
          step={1}
          required
          autoFocus
          aria-label="Mise de départ"
          value={base}
          onChange={(e) => setBase(e.target.value)}
          className="block min-h-11 w-32 min-w-0 rounded-xl border border-[var(--color-foreground)]/40 bg-[var(--color-surface-light)] px-3 text-sm tabular-nums"
        />
      </label>
      <fieldset>
        <legend className="mb-1 text-sm font-medium">Durée</legend>
        <div className="grid grid-cols-3 gap-2">
          {DURATIONS.map(([m, text]) => (
            <button
              key={m}
              type="button"
              aria-pressed={duration === m}
              onClick={() => setDuration(m)}
              className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl px-3 text-sm font-medium transition-colors ${duration === m ? 'bg-[var(--color-accent)] text-[var(--color-accent-foreground)] hover:bg-[var(--color-accent-light)]' : 'border border-[var(--color-foreground)]/40 hover:bg-[var(--color-surface-light)]'}`}
            >
              {text}
            </button>
          ))}
        </div>
        {/* Heure de fin à l'ouverture de la boîte, d'où « vers » ; durée de l'anti-snipe chiffrée à la Task 18 (O3). */}
        <p className="mt-2 text-xs text-[var(--color-foreground)]/70">
          Fin prévue vers {formatTime(new Date(openedAt + duration * 60_000).toISOString())}. Une mise dans les dernières secondes repousse la fin.
        </p>
      </fieldset>
      {market && <p className="rounded-xl bg-[var(--color-surface-light)] px-3 py-2 text-sm font-medium">{market}</p>}
      {mine && (
        <div className="flex items-center gap-3 text-xs font-semibold tabular-nums">
          <span aria-hidden="true" className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--color-surface-light)]">
            <span className="block h-full rounded-full bg-[var(--color-accent)]" style={{ width: `${Math.min(100, (mine.sellingCount / Math.max(1, mine.maxConcurrentAuctions)) * 100)}%` }} />
          </span>
          {formatInt(mine.sellingCount)} / {formatInt(mine.maxConcurrentAuctions)} ventes en cours
        </div>
      )}
      <div className="flex flex-wrap justify-end gap-3">
        {/* aria-disabled et une garde pendant la requête, jamais disabled (le focus tomberait sur body, D§7.0) : la boîte reste ouverte
            jusqu'à l'issue de la vente (navigation, vérification anti-bot, refus). */}
        <button type="button" aria-disabled={busy || undefined} onClick={() => { if (!busy) onCancel() }} className={`${ghost} justify-center`}>Annuler</button>
        <button type="submit" aria-disabled={busy || undefined} className={`${primary} flex-1 justify-center sm:flex-none`}>
          Lancer l&apos;enchère
        </button>
      </div>
      {error && <p role="alert" className="text-sm font-medium text-red-400">{error}</p>}
      {verify && <Turnstile onToken={(t) => { if (t) void send(verify, t) }} />}
    </form>
  )
}
