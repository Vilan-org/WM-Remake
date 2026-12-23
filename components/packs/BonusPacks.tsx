'use client'

import { Gift } from 'lucide-react'
import { useCallback, useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { HumanCheck } from '@/components/auth/HumanCheck'
import type { CardInPack } from '@/components/packs/PackOpening'
import { primary } from '@/components/ui/button'
import { LoadError } from '@/components/ui/LoadError'
import { api, ApiError, apiOnce, unsure, userMessage } from '@/lib/api'
import { cartes } from '@/lib/format'
import { unlockAudio } from '@/lib/sounds'

type Special = { id: string; name: string; description: string | null; size: number }
type Grace = { available: number; size: number | null; reason?: string | null }

const GRACE = '/api/packs/grace'
const SPECIAL = '/api/packs/special'
const UNSURE_TEXT = 'La récupération n\'a pas été confirmée\u00a0: le paquet a peut-être été reçu, ses cartes sont alors déjà dans ta collection. Réessaie pour le voir, il ne sera pas donné deux fois.'
const GRACE_NAME = 'Paquet offert par l\'équipe'
// Dotation « quest:<jour> » (wm.quest_bump, 2440) : le paquet bonus des trois objectifs du jour.
const QUEST_NAME = 'Paquet bonus des objectifs du jour'

// Paquets offerts en attente (S:80) : paquets spéciaux actifs et dotations de grâce. Masquée sans rien à récupérer.
// Chaque lecture échoue seule : ce qui a pu être lu reste réclamable.
// onCards : les cartes et le nom du paquet (sur-titre du récapitulatif). onRetried : un bouton focalisé a disparu (« Réessayer » réussi,
// paquet périmé retiré), le parent reprend le focus.
export function BonusPacks({ onCards, onRetried }: { onCards: (cards: CardInPack[], name: string) => void; onRetried: () => void }) {
  const id = useId()
  const [specials, setSpecials] = useState<Special[]>([])
  const [grace, setGrace] = useState<Grace | null>(null)
  const [failed, setFailed] = useState(false)
  // Intention en cours (clé du paquet) : une seule réclamation à la fois, garde synchrone pour le double clic.
  const [busy, setBusy] = useState<string | null>(null)
  const inflight = useRef(false)
  const [error, setError] = useState<string | null>(null)
  // Réclamation à relancer une fois la vérification anti-bot passée, et le message de l'API qui la demande.
  const [verify, setVerify] = useState<{ intent: string; path: string; name: string; body?: string; text: string } | null>(null)
  const keys = useRef(new Map<string, string>())
  const live = useRef(true)

  const read = useCallback(async () => {
    const [s, g] = await Promise.all([
      api<{ packs?: Special[] } | null>(SPECIAL).catch(() => null),
      api<Grace | null>(GRACE).catch(() => null),
    ])
    if (!live.current) return false
    const okS = !!s && Array.isArray(s.packs)
    const okG = !!g && typeof g.available === 'number'
    setFailed(!okS || !okG)
    if (okS) setSpecials(s.packs!)
    if (okG) setGrace(g)
    return okS && okG
  }, [])

  // Liste relue après un refus, une fois rendue : le dernier paquet a pu disparaître avec son bouton focalisé, le focus ne reste pas sur body.
  const relisted = useRef(false)
  const onList = useEffectEvent(() => {
    if (!relisted.current) return
    relisted.current = false
    if (document.activeElement === document.body) onRetried()
  })
  useEffect(() => onList(), [specials, grace])

  // Relue à chaque montage : PullsClient remonte la page au retour d'une révélation.
  useEffect(() => {
    live.current = true
    void read()
    return () => { live.current = false }
  }, [read])

  async function claim(intent: string, path: string, name: string, body?: string, token?: string) {
    if (inflight.current) return
    inflight.current = true
    // Avant tout await : iOS Safari ne débloque l'audio que dans le geste lui-même.
    unlockAudio()
    setBusy(intent)
    setError(null)
    // La vérification reste affichée pendant la relance qu'elle a permise (état paquets--verification), retirée à son issue.
    if (!token) setVerify(null)
    let sent = false
    try {
      if (token) await api('/api/human-check', { method: 'POST', idem: true, body: JSON.stringify({ token }) })
      sent = true
      const res = await apiOnce<{ cards: CardInPack[] } | null>(keys.current, intent, path, { method: 'POST', body })
      if (!res || !Array.isArray(res.cards)) throw new Error('réponse illisible')
      void read()
      onCards(res.cards, name)
    } catch (e) {
      const code = e instanceof ApiError ? (e.body as { code?: string } | null)?.code : undefined
      if (code === 'human_verification_required' && !token) setVerify({ intent, path, name, body, text: userMessage(e, 'Vérification anti-bot requise pour continuer.') })
      else setError(userMessage(e, sent && unsure(e) ? UNSURE_TEXT : 'Le paquet n\'a pas pu être récupéré, réessaie.'))
      // Introuvable ou déjà réclamé ailleurs : la liste est périmée.
      if (e instanceof ApiError && (e.status === 404 || e.status === 409)) {
        relisted.current = true
        void read()
      }
    } finally {
      inflight.current = false
      if (live.current) setBusy(null)
      if (token && live.current) setVerify(null)
    }
  }

  const hasGrace = !!grace && grace.available > 0 && grace.size !== null
  const graceName = grace?.reason?.startsWith('quest:') ? QUEST_NAME : GRACE_NAME
  const hasAny = specials.length > 0 || hasGrace
  const button = (label: string, run: () => void) => (
    <button type="button" aria-label={label} aria-disabled={busy !== null || undefined} onClick={run} className={`${primary} shrink-0`}>
      Récupérer
    </button>
  )

  return (
    <>
      {hasAny && (
        <section aria-labelledby={id} className="card-frame panel">
          <div className="panel-h">
            <h2 id={id}>
              <Gift aria-hidden="true" />
              Paquets offerts
            </h2>
          </div>
          <ul className="grid gap-2.5">
            {specials.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 rounded-[14px] bg-[var(--color-surface-light)] p-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold wrap-anywhere">{`${p.name}\u00a0: ${cartes(p.size)}`}</p>
                  {p.description && <p className="text-[13px] text-[var(--color-foreground)]/70 wrap-anywhere">{p.description}</p>}
                </div>
                {button(`Récupérer ${p.name}`, () => void claim(p.id, SPECIAL, p.name, JSON.stringify({ packId: p.id })))}
              </li>
            ))}
            {hasGrace && (
              <li className="flex items-center justify-between gap-3 rounded-[14px] bg-[var(--color-surface-light)] p-3">
                <p className="text-sm font-semibold">{`${graceName}\u00a0: ${cartes(grace.size!)}`}</p>
                {button(graceName === QUEST_NAME ? 'Récupérer le paquet bonus des objectifs du jour' : 'Récupérer le paquet offert',
                  () => void claim(GRACE, GRACE, graceName))}
              </li>
            )}
          </ul>
          <span role="status" className="sr-only">{busy ? 'Récupération du paquet…' : ''}</span>
        </section>
      )}
      {error && <p role="alert" className="text-center text-sm font-medium text-red-400">{error}</p>}
      {verify && <HumanCheck text={verify.text} onToken={(t) => { if (t) void claim(verify.intent, verify.path, verify.name, verify.body, t) }} />}
      {failed && <LoadError text="Tes paquets offerts n'ont pas pu être lus." onRetry={() => void read().then((ok) => { if (ok) onRetried() })} />}
    </>
  )
}
