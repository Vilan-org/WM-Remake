'use client'

import { ArrowRight, Layers } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { Card, type CardFace } from '@/components/card/Card'
import { MINI_FILL } from '@/components/card/sizes'
import { link } from '@/components/ui/button'
import { ReadError } from '@/components/ui/Section'
import { api } from '@/lib/api'
import { formatAgo, formatInt, plural } from '@/lib/format'
import { rarityTally } from '@/lib/rarity'

// Carte du dernier paquet (wm.last_pack, 2420) : telle que tirée, image et drapeaux actuels de la carte.
type Drawn = CardFace & { card_id: string; is_shiny: boolean; is_new: boolean }
type Last = { opened_at: string | null; cards: Drawn[] }

// Un 2xx illisible est un échec (règle 12) : cartes sans titre ou sans rareté, date absente d'un paquet.
const readable = (r: Last | null): r is Last =>
  !!r && Array.isArray(r.cards) && r.cards.every((c) => typeof c?.wikipedia_title === 'string' && typeof c.rarity === 'string')
  && (!r.cards.length || !Number.isNaN(Date.parse(r.opened_at ?? '')))

// « Ton dernier paquet » (M paquets.html .lastpack, O3) : quand, ses cartes en vignettes dans l'ordre de la révélation, « Nouvelle », bilan
// par rareté et « Voir dans la collection ». Relu à chaque montage : PullsClient remonte la vue de repos au retour d'une révélation.
// Aucun paquet encore : rien. Lecture en échec ou 2xx illisible : le message et « Réessayer » ; onRetried : « Réessayer » a disparu avec
// le message, le parent reprend le focus (comme BonusPacks), pour la seule lecture demandée par le clic : la relecture d'un retour sur la
// page (Activity garde retry, recrée l'effet) ne le déplace pas.
export function LastPack({ onRetried }: { onRetried: () => void }) {
  const id = useId()
  const [last, setLast] = useState<Last | null>(null)
  const [failed, setFailed] = useState(false)
  // Lectures demandées par « Réessayer » (0 : celle du montage).
  const [retry, setRetry] = useState(0)
  // « Réessayer » cliqué, pas encore servi : pris par la lecture suivante, perdu avec elle si la page est quittée avant la réponse.
  const asked = useRef(false)
  const retried = useEffectEvent(onRetried)

  useEffect(() => {
    let live = true
    const clicked = asked.current
    asked.current = false
    api<Last | null>('/api/packs/last').catch(() => null).then((r) => {
      if (!live) return
      const ok = readable(r)
      setFailed(!ok)
      if (ok) setLast(r)
      // « Réessayer » réussi : le bouton est parti avec le message.
      if (ok && clicked) retried()
    })
    return () => { live = false }
  }, [retry])

  const cards = last?.cards ?? []
  if (!failed && !cards.length) return null
  const tally = rarityTally(cards.map((c) => c.rarity))
  return (
    <section aria-labelledby={id} data-ready="" className="card-frame panel">
      <div className="panel-h">
        <h2 id={id}>
          <Layers aria-hidden="true" />
          Ton dernier paquet
        </h2>
        {!failed && <small>{formatAgo(last!.opened_at!)}</small>}
      </div>
      {failed ? (
        <ReadError onRetry={() => { asked.current = true; setRetry((n) => n + 1) }}>Ton dernier paquet n&apos;a pas pu être lu.</ReadError>
      ) : (
        <>
          {/* Cinq vignettes par rangée (M grid-template-columns: repeat(5, 1fr)), un paquet Pro de 15 sur trois rangées. */}
          <ul className="grid grid-cols-5 gap-2 pt-1 pb-2">
            {cards.map((c, k) => (
              <li key={k} className="relative">
                <div className={MINI_FILL}>
                  <Card card={c} size="mini" />
                </div>
                {c.is_new && <span className="ribbon tile-new top-auto -bottom-[7px] z-[1] px-[5px] py-0 shadow-[0_0_0_2px_var(--color-surface)]">Nouvelle</span>}
              </li>
            ))}
          </ul>
          <div className="mt-3.5 flex flex-wrap items-center justify-between gap-x-2 text-[13px] text-[var(--color-foreground)]/70">
            <p>
              <span aria-hidden="true">{tally.map((r) => `${formatInt(r.n)} ${r.code}`).join(' · ')}</span>
              <span className="sr-only">{tally.map((r) => `${formatInt(r.n)} ${plural(r.n, r.label.toLowerCase())}`).join(', ')}</span>
            </p>
            <Link href="/collection" className={`${link} gap-1`}>
              Voir dans la collection
              <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
            </Link>
          </div>
        </>
      )}
    </section>
  )
}
