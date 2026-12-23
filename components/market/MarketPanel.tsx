'use client'

import { useEffect, useState } from 'react'
import { useShop } from '@/components/shop/ShopProvider'
import { RarityTag } from '@/components/ui/Badge'
import { link } from '@/components/ui/button'
import { api, ApiError, userMessage } from '@/lib/api'
import { formatDateTime, formatInt, plural, wikibidous } from '@/lib/format'
import { RARITY, rarityOf, type RarityCode } from '@/lib/rarity'

export type Summary = Partial<Record<RarityCode, { average: number; count: number }>>
// Résumé du marché d'une carte (wm.card_sales_summary) : window, les dernières ventes de chaque rareté prises dans la moyenne (2460).
export type SalesSummary = { summary: Summary; window: number }

// « Marché · Rare : 12 wikibidous (2 ventes) », ou « aucune vente récente » : la fiche (MarketPanel) et la boîte de vente (SellBox).
export const marketLine = (label: string, s?: { average: number; count: number }) =>
  `Marché · ${label}\u00a0: ${s ? `${formatInt(s.average)} ${wikibidous(s.average)} (${formatInt(s.count)} ${plural(s.count, 'vente')})` : 'aucune vente récente'}`
// Échec des deux lectures : la fiche et la boîte de vente disent le premier.
export const NO_SUMMARY = 'Le résumé du marché n\'a pas pu être lu.'
const NO_SALES = 'Les ventes n\'ont pas pu être lues.'
type Sale = { id: string; rarity: RarityCode; is_shiny: boolean; final_price: number; settled_at: string }

const muted = 'text-sm text-[var(--color-foreground)]/70'

// Résumé pour tous, puis l'historique Pro ou le message du 403 (M3-19) ; null : lecture en cours, une chaîne : son échec.
export function MarketPanel({ cardId }: { cardId: string }) {
  const [summary, setSummary] = useState<SalesSummary | string | null>(null)
  const [sales, setSales] = useState<Sale[] | string | null>(null)
  // 403 pro_required : le message du serveur, puis le lien vers l'abonnement.
  const [locked, setLocked] = useState(false)
  const { openShop } = useShop()
  useEffect(() => {
    let live = true
    const path = `/api/marketplace/cards/${cardId}/sales`
    // Un 2xx illisible est une lecture en échec (règle 12).
    api<SalesSummary | null>(`${path}?scope=summary`).then(
      (r) => { if (live) setSummary(r?.summary ? r : NO_SUMMARY) },
      (e) => { if (live) setSummary(userMessage(e, NO_SUMMARY)) },
    )
    api<{ recent?: Sale[] } | null>(path).then(
      (r) => { if (live) setSales(Array.isArray(r?.recent) ? r.recent : NO_SALES) },
      (e) => {
        if (!live) return
        setLocked(e instanceof ApiError && (e.body as { code?: unknown } | null)?.code === 'pro_required')
        setSales(userMessage(e, NO_SALES))
      },
    )
    return () => { live = false }
  }, [cardId])

  const lines = summary && typeof summary !== 'string' ? RARITY.filter((r) => summary.summary[r.code]) : []
  return (
    <div className="space-y-4">
      {summary === null ? null : typeof summary === 'string' ? (
        <p className={muted}>{summary}</p>
      ) : lines.length ? (
        // Tableau par rareté (M .mk-rows) : une ligne par rareté vendue, sa pastille puis la phrase d'origine, gardée d'un bloc ; au-dessus, la
        // fenêtre de la moyenne lue du serveur (M carte--marche : « sur les 200 dernières ventes »).
        <div className="space-y-2">
          <p className={muted}>{`Moyenne des ${formatInt(summary.window)} dernières ventes de chaque rareté`}</p>
          <ul aria-label="Prix moyen par rareté" className="divide-y divide-[var(--color-border)] overflow-hidden rounded-xl bg-[var(--color-surface-light)] text-sm font-medium">
            {lines.map((r) => (
              <li key={r.code} className="flex items-center gap-3 px-3 py-2 tabular-nums">
                <span aria-hidden="true"><RarityTag code={r.code} /></span>
                <p>{marketLine(r.label, summary.summary[r.code])}</p>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className={muted}>Aucune vente récente.</p>
      )}
      <section className="space-y-2">
        <h3 className="text-xs font-bold tracking-wider text-[var(--color-foreground)]/60">VENTES RÉCENTES</h3>
        {sales === null ? null : typeof sales === 'string' ? (
          <>
            <p className={muted}>{sales}</p>
            {locked && <button type="button" onClick={openShop} className={link}>Voir l&apos;abonnement</button>}
          </>
        ) : sales.length ? (
          <ul aria-label="Ventes récentes" className="space-y-1 text-sm">
            {sales.map((s) => (
              <li key={s.id} className="tabular-nums">
                {`${rarityOf(s.rarity).label}${s.is_shiny ? ' · Brillante' : ''} · ${formatInt(s.final_price)} ${wikibidous(s.final_price)} · `}
                <time dateTime={s.settled_at}>{formatDateTime(s.settled_at)}</time>
              </li>
            ))}
          </ul>
        ) : (
          <p className={muted}>Aucune vente récente.</p>
        )}
      </section>
    </div>
  )
}
