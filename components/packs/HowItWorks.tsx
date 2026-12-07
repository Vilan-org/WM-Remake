'use client'

import { Layers, Puzzle, Sparkles, Timer, type LucideIcon } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Card } from '@/components/card/Card'
import type { CatalogCard } from '@/components/card/CardModal'
import { SIZES } from '@/components/card/sizes'
import { Aura } from '@/components/fx/Aura'
import { useShop } from '@/components/shop/ShopProvider'
import { Badge, RarityTag } from '@/components/ui/Badge'
import { HelpDialog } from '@/components/ui/HelpDialog'
import { Loading } from '@/components/ui/Loading'
import { api } from '@/lib/api'
import { every, formatInt } from '@/lib/format'
import { RARITY, threshold } from '@/lib/rarity'

const RULES_FAILED = 'Les règles n\'ont pas pu être lues.'
// De C à L, de gauche à droite (M ecran-paquets.js:22-25).
const SCALE = [...RARITY].reverse()
// Notes « Nouvelle » et « Membres Pro » sous les tuiles.
const NOTE = 'flex items-start gap-2.5 rounded-[14px] border border-[var(--color-border)] px-3.5 py-3 text-[13.5px] leading-snug'

function Tile({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: ReactNode }) {
  return (
    <li className="grid content-start gap-2.5 rounded-[14px] bg-[var(--color-surface-light)] p-3.5 max-sm:grid-cols-[40px_1fr] max-sm:items-center max-sm:p-3">
      <span aria-hidden="true" className="grid size-10 place-items-center rounded-xl bg-[var(--color-accent)]/10 text-[var(--color-accent-light)]">
        <Icon className="size-5" />
      </span>
      <span>
        <b className="block font-[family-name:var(--font-heading)] text-[15px] leading-tight text-[var(--color-foreground)]">{title}</b>
        <small className="mt-1 block text-[13px] leading-snug text-[var(--color-foreground)]/70">{children}</small>
      </span>
    </li>
  )
}

// Une vraie carte du catalogue par palier (la première de /api/cards?rarity=…), relue à chaque ouverture de l'aide. null : en cours ;
// une carte null : palier sans carte au catalogue (emplacement neutre), ce n'est pas un échec de lecture.
function useScaleCards() {
  const [cards, setCards] = useState<(CatalogCard | null)[] | 'error' | null>(null)
  useEffect(() => {
    let live = true
    Promise.all(SCALE.map((r) => api<{ cards?: CatalogCard[] } | null>(`/api/cards?rarity=${r.code}`))).then(
      (pages) => {
        // Un 2xx illisible (null, cards absent ou pas un tableau) est un échec ; une liste vide, un palier sans carte.
        const first = pages.map((p) => (Array.isArray(p?.cards) ? (p.cards[0] ?? null) : undefined))
        if (live) setCards(first.includes(undefined) ? 'error' : (first as (CatalogCard | null)[]))
      },
      () => { if (live) setCards('error') },
    )
    return () => { live = false }
  }, [])
  return cards
}

// Modale « Comment ça marche ? » de /pulls (R§2.2, M paquets--aide) : règles des paquets en tuiles, échelle des raretés illustrée.
export function HowItWorks() {
  return (
    <HelpDialog>
      <Rules />
    </HelpDialog>
  )
}

// Contenu de la modale, monté à son ouverture seulement : les cartes de l'échelle ne sont lues qu'à ce moment.
function Rules() {
  // Périodes, tailles et réserve viennent de wm.config par la boutique (S:84) ; rien en dur.
  const { state, failed } = useShop()
  const cards = useScaleCards()
  return (
    <>
      <section className="space-y-3">
        <h3 className="text-base font-bold text-[var(--color-foreground)]">Les paquets</h3>
        {state ? (
          <>
            <ul className="grid gap-2.5 sm:grid-cols-3">
              <Tile icon={Layers} title="Révélation">
                {`Un paquet contient ${formatInt(state.rules.pack_size)} cartes, révélées une à une\u00a0: la meilleure arrive en dernier.`}
              </Tile>
              <Tile icon={Timer} title="Recharge">
                {`Tu gagnes un paquet ${every(state.rules.pack_period_s.free)} (${every(state.rules.pack_period_s.pro)} avec Pro), même hors ligne.`}
              </Tile>
              <Tile icon={Puzzle} title="Réserve">
                {`Ta réserve monte jusqu'à ${formatInt(state.me.pack_cap)} paquets\u00a0: une fois pleine, elle ne se remplit plus, alors passe les ouvrir.`}
              </Tile>
            </ul>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <p className={NOTE}>
                <span aria-hidden="true"><Badge tone="solid">Nouvelle</Badge></span>
                <span>
                  {'Le badge « Nouvelle » marque ta première copie d\'une carte. Une Légendaire peut aussi sortir « Brillante »\u00a0: c\'est très rare.'}
                </span>
              </p>
              <p className={NOTE}>
                <Sparkles aria-hidden="true" className="mt-px size-[18px] shrink-0 text-violet-300" />
                <span>{`Membres Pro\u00a0: un paquet de ${formatInt(state.rules.pro_daily_size)} cartes chaque jour, sans aucune commune.`}</span>
              </p>
            </div>
          </>
        ) : failed ? (
          <p>{RULES_FAILED}</p>
        ) : (
          <Loading label="Chargement des règles…" />
        )}
      </section>
      <section className="space-y-3">
        <h3 className="text-base font-bold text-[var(--color-foreground)]">La rareté</h3>
        <p>Elle dépend du nombre de vues par mois de l&apos;article sur Wikipédia, robots exclus.</p>
        <ol
          aria-busy={cards === null}
          data-ready={cards === null ? undefined : ''}
          className="grid grid-cols-6 gap-2 rounded-2xl bg-[var(--color-surface-light)] px-1.5 pt-3.5 pb-3 max-sm:grid-cols-3 max-sm:gap-y-4"
        >
          {SCALE.map((r, k) => {
            const t = threshold(r.code)
            const card = Array.isArray(cards) ? cards[k] : null
            return (
              <li key={r.code} className="grid justify-items-center gap-1.5 text-center">
                {cards !== 'error' && (
                  <div className="mb-1">
                    {card ? (
                      <Aura rarity={r.css} variant="vitrine">
                        <Card card={card} size="mini" />
                      </Aura>
                    ) : (
                      <div aria-hidden="true" className={`${SIZES.mini.root} bg-[var(--color-surface)]`} />
                    )}
                  </div>
                )}
                <span className="font-[family-name:var(--font-heading)] text-[12.5px] leading-tight font-bold" style={{ color: `var(--color-rarity-${r.css})` }}>
                  {r.label}
                </span>
                <b className="font-[family-name:var(--font-heading)] text-[13.5px] leading-tight whitespace-nowrap text-[var(--color-foreground)] tabular-nums">
                  <RarityTag code={r.code} /> {`${t.below ? '<' : '≥'} ${formatInt(t.views)}`}
                </b>
                <small className="-mt-1 text-[11.5px] text-[var(--color-foreground)]/60">vues</small>
              </li>
            )
          })}
        </ol>
        {cards === 'error' && <p>{RULES_FAILED}</p>}
      </section>
    </>
  )
}
