'use client'

import { ArrowDownWideNarrow, Bell, Bookmark, CircleDashed, Globe, Info, Search, X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Card } from '@/components/card/Card'
import { CardModal, type CatalogCard } from '@/components/card/CardModal'
import { useShop } from '@/components/shop/ShopProvider'
import { RarityTag } from '@/components/ui/Badge'
import { iconBtn, line, pressed } from '@/components/ui/button'
import { EmptyIcon } from '@/components/ui/Empty'
import { fieldBox, fieldInput } from '@/components/ui/field'
import { Loading } from '@/components/ui/Loading'
import { Notice } from '@/components/ui/Notice'
import { PageOf, Pagination } from '@/components/ui/Pagination'
import { RarityChips } from '@/components/ui/RarityChips'
import { toast } from '@/components/ui/toast'
import { api } from '@/lib/api'
import { carteWord, formatInt } from '@/lib/format'
import { RARITY, type RarityCode } from '@/lib/rarity'
import { saveWished, WISH_FAILED } from '@/lib/wishlist'

const LIMIT = 50

// Réponse de wm.cards_page (R§3.4) : total null et pas de rarityCounts pendant une recherche ou « Pas encore à moi » ; friendOwners par id de
// carte (M4b-21) ; wishlistCardIds : les cartes de la page dans ma liste de souhaits (overlay, 1520).
type CardsPage = {
  cards: CatalogCard[]; total: number | null; rarityCounts?: Partial<Record<RarityCode, number>>; searchHasMore?: boolean
  friendOwners: Record<string, { id: string; username: string }[]>
  wishlistCardIds?: string[]
}
type Query = { q?: string; rarity?: RarityCode[]; wishlist?: boolean; missing?: boolean }
type Counts = Partial<Record<RarityCode, number>>

// « n à toi » : cartes différentes possédées par rareté (rarityCounts de ma collection, 1300) ; un 2xx sans nombres est un échec (règle 12).
const readMine = (username: string): Promise<Counts | null> =>
  api<{ rarityCounts?: unknown } | null>(`/api/profile/${encodeURIComponent(username)}/collection?page=0&stats=1`).then((r) => {
    const c = r?.rarityCounts
    return c && typeof c === 'object' && Object.values(c).every((n) => typeof n === 'number') ? c as Counts : null
  }, () => null)

// Catalogue complet (R§2.2, M toutes-les-cartes) : bandeau des totaux avec « n à toi », recherche serveur, raretés, liste de souhaits,
// « Pas encore à moi », signet par carte, 50 cartes par page.
// shortcut: état en mémoire et non dans l'adresse ; un rechargement revient à la première page — le passer en ?page/q/rarity/wishlist si on le demande.
export function GlobalClient() {
  const id = useId()
  const { state: shop, failed: shopFailed } = useShop()
  const me = shop?.nav.username
  const [page, setPage] = useState(0)
  const [q, setQ] = useState('')
  const [text, setText] = useState('')
  const [tooShort, setTooShort] = useState(false)
  const [rarity, setRarity] = useState<RarityCode[]>([])
  const [wishlist, setWishlist] = useState(false)
  const [missing, setMissing] = useState(false)
  const [reload, setReload] = useState(0)
  const sp = new URLSearchParams({ page: String(page), sort: 'rarity' })
  if (q) sp.set('q', q)
  for (const r of rarity) sp.append('rarity', r)
  if (wishlist) sp.set('wishlist', '1')
  if (missing) sp.set('missing', '1')
  const query = sp.toString()
  const key = `${query}#${reload}`

  const [data, setData] = useState<(CardsPage & { key: string; page: number }) | null>(null)
  const [failedKey, setFailedKey] = useState<string | null>(null)
  const [open, setOpen] = useState<CatalogCard | null>(null)
  // undefined : lecture en cours ; null : en échec, aucun « à toi » (jamais un 0 inventé).
  const [mine, setMine] = useState<Counts | null | undefined>(undefined)
  // Signets en cours d'écriture : aria-disabled et garde (règle 10).
  const [saving, setSaving] = useState<string[]>([])
  // La modale a changé la liste de souhaits affichée : relecture à sa fermeture.
  const dirty = useRef(false)
  // Rang à refocaliser si le focus tombe sur body (tuile, panneau ou bouton retirés par la relecture) ; null : rien d'attendu.
  const refocus = useRef<number | null>(null)
  const field = useRef<HTMLInputElement>(null)
  const results = useRef<HTMLDivElement>(null)
  const grid = useRef<HTMLDivElement>(null)
  const empty = useRef<HTMLDivElement>(null)
  const retry = useRef<HTMLButtonElement>(null)

  const items = data?.cards ?? []
  const wished = data?.wishlistCardIds ?? []
  const failed = failedKey === key
  // stale : la grille affichée n'est pas celle de la requête courante (relecture en cours ou en échec).
  const stale = data?.key !== key
  const filtered = !!(q || rarity.length || missing)

  // Page vidée (dernier souhait d'une page retiré) : la dernière page qui existe ; toujours en recul, donc fini.
  if (data && !stale && !data.cards.length && page > 0) {
    setPage(Math.min(page - 1, data.total === null ? page - 1 : Math.max(0, Math.ceil(data.total / LIMIT) - 1)))
  }

  useEffect(() => {
    let live = true
    api<CardsPage>(`/api/cards?${query}`)
      .then((r) => { if (live) setData({ ...r, key, page }) })
      .catch(() => { if (live) setFailedKey(key) })
    // Nouvelle requête : l'échec d'avant s'efface.
    return () => {
      live = false
      setFailedKey(null)
    }
  }, [key, query, page])

  // Relue à chaque affichage (Activity), une fois le pseudo connu de la boutique.
  useEffect(() => {
    if (!me) return
    let live = true
    void readMine(me).then((c) => { if (live) setMine(c) })
    return () => { live = false }
  }, [me])

  useEffect(() => {
    if (!failed && stale) return
    const i = refocus.current
    refocus.current = null
    const active = document.activeElement
    if (i === null || (active && active !== document.body && active !== results.current)) return
    const tiles = grid.current?.querySelectorAll<HTMLElement>('h3 > button')
    ;(failed ? retry.current : tiles?.length ? tiles[Math.min(i, tiles.length - 1)] : empty.current)?.focus()
  }, [failed, stale, data, open]) // open : fermer la modale sur une grille déjà relue rend aussi le focus.

  // Tout changement de requête repart de la première page.
  function change(next: Query) {
    refocus.current = 0
    setPage(0)
    if (next.q !== undefined) setQ(next.q)
    if (next.rarity) setRarity(next.rarity)
    if (next.wishlist !== undefined) setWishlist(next.wishlist)
    if (next.missing !== undefined) setMissing(next.missing)
  }

  // Bouton d'un panneau qui disparaît avec lui : le focus attend sur la zone des résultats, jamais sur body.
  const fromPanel = (fn: () => void) => {
    results.current?.focus()
    fn()
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    const v = text.trim()
    if (!v) return
    // Seuil du serveur (wm.cards_page) en caractères, pas en unités UTF-16.
    if ([...v].length < 2) return setTooShort(true)
    change({ q: v })
  }

  function onText(v: string) {
    setText(v)
    setTooShort(false)
    // Champ vidé : retour au catalogue entier.
    if (!v.trim() && q) change({ q: '' })
  }

  // « Effacer la recherche » (M) disparaît avec le texte : le focus va au champ.
  function clearSearch() {
    onText('')
    field.current?.focus()
  }

  function clearFilters() {
    setText('')
    setTooShort(false)
    change({ q: '', rarity: [], missing: false })
  }

  // Le signet suit la liste de souhaits (signet ou fiche) sans relire la page.
  function markWished(cardId: string, on: boolean) {
    setData((d) => d && { ...d, wishlistCardIds: on ? [...(d.wishlistCardIds ?? []), cardId] : (d.wishlistCardIds ?? []).filter((x) => x !== cardId) })
  }

  async function toggleWish(c: CatalogCard) {
    if (saving.includes(c.id)) return
    const on = !wished.includes(c.id)
    setSaving((s) => [...s, c.id])
    const ok = await saveWished(c.id, on)
    setSaving((s) => s.filter((x) => x !== c.id))
    if (!ok) return toast(WISH_FAILED)
    markWished(c.id, on)
    // Vue liste : relue, la carte retirée sort ; le focus va au même rang (ou à l'état vide), jamais sur body.
    if (wishlist) {
      refocus.current = Math.max(0, items.findIndex((x) => x.id === c.id))
      setReload((r) => r + 1)
    }
  }

  function closeModal() {
    // Grille périmée : la place de la carte dans la grille de la requête est inconnue, le focus ira à la première.
    refocus.current = stale ? 0 : Math.max(0, items.findIndex((c) => c.id === open?.id))
    if (dirty.current) {
      dirty.current = false
      setReload((r) => r + 1)
    }
    setOpen(null)
  }

  return (
    <>
      {data && !failed && (data.total === null ? (
        // Bandeau d'information au gabarit des totaux (M .recherche-active).
        <div className="card-frame panel flex items-center gap-3.5 max-md:px-3.5 max-md:py-3">
          <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--color-accent)]/10 text-[var(--color-accent-light)]">
            <Info className="size-5" />
          </span>
          {/* Liste blanche (V11, filet) : texte exact, d'un seul nœud, espace normale avant « : ». */}
          <p className="text-sm text-[var(--color-foreground)]/80">Recherche active : pas de décompte par rareté ni de total exact</p>
        </div>
      ) : (
        // Totaux (M .tot, gabarit du bandeau de la Collection) : le total, puis les six raretés avec « n à toi » ; sur une ligne dès 1 440 px.
        <div className="card-frame panel grid items-center gap-x-7 gap-y-3 max-md:px-3.5 max-md:py-3 min-[90rem]:grid-cols-[auto_minmax(0,1fr)]">
          <p className={`flex flex-wrap items-baseline gap-x-2 min-[90rem]:block ${data.rarityCounts ? 'border-b border-[var(--color-border)] pb-3 min-[90rem]:border-r min-[90rem]:border-b-0 min-[90rem]:pr-7 min-[90rem]:pb-0' : ''}`}>
            <b className="big min-[90rem]:block">{formatInt(data.total)}</b>{' '}
            <span className="text-sm text-[var(--color-foreground)]/70 min-[90rem]:mt-2 min-[90rem]:block">
              {`${carteWord(data.total)} ${data.rarityCounts ? 'au total' : 'dans ta liste de souhaits'}`}
            </span>
          </p>
          {data.rarityCounts && (
            // Au téléphone, une rangée qui défile (M) ; trois par ligne jusqu'à 1 180 px, puis six. relative : les noms en sr-only (absolus)
            // restent dans la rangée, sinon la page défilerait en largeur.
            <ul
              aria-label="Cartes par rareté"
              data-ready={mine !== undefined || shopFailed ? '' : undefined}
              className="relative flex min-w-0 overflow-x-auto max-md:mask-r-from-85% md:grid md:grid-cols-3 md:gap-y-3 min-[73.75rem]:grid-cols-[repeat(6,auto)] min-[73.75rem]:justify-between"
            >
              {RARITY.map((r) => (
                <li
                  key={r.code}
                  className="grid shrink-0 grid-cols-[auto_auto] items-center gap-x-1.5 gap-y-0.5 border-l border-[var(--color-border)] px-3 first:border-l-0 first:pl-0 md:grid-cols-1 md:items-start md:justify-items-start md:gap-y-1.5 md:px-3.5 md:max-[73.75rem]:border-l-0 md:max-[73.75rem]:px-0"
                >
                  <span className="flex items-center gap-1.5 text-[12.5px] whitespace-nowrap text-[var(--color-foreground)]/70">
                    <span aria-hidden="true"><RarityTag code={r.code} /></span>{' '}
                    <span className="max-md:sr-only">{`${r.label}s`}</span>
                  </span>{' '}
                  <b className="font-[family-name:var(--font-heading)] text-[17px] leading-none font-extrabold tabular-nums md:text-xl">
                    {formatInt(data.rarityCounts?.[r.code] ?? 0)}
                  </b>
                  {mine && (
                    <>
                      {' '}
                      <small className="col-start-2 text-[11.5px] whitespace-nowrap text-[var(--color-foreground)]/70 md:col-start-1 md:text-xs">
                        <span className="font-semibold text-[var(--color-accent-light)]">{formatInt(mine[r.code] ?? 0)}</span> à toi
                      </small>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}

      <div className="space-y-3">
        <div className="flex gap-2.5">
          <form role="search" onSubmit={submit} className="flex min-w-0 flex-1 gap-2.5">
            <div className={`${fieldBox} flex-1`}>
              <Search aria-hidden="true" className="size-5 shrink-0 text-[var(--color-foreground)]/60" />
              <input
                ref={field}
                type="search"
                aria-label="Rechercher une carte"
                placeholder="Rechercher une carte…"
                value={text}
                onChange={(e) => onText(e.target.value)}
                aria-invalid={tooShort || undefined}
                aria-describedby={tooShort ? `${id}-search-error` : undefined}
                // La croix du navigateur (WebKit, Blink) laisse la place à « Effacer la recherche ».
                className={`${fieldInput} text-sm [&::-webkit-search-cancel-button]:appearance-none`}
              />
              {text && (
                <button type="button" aria-label="Effacer la recherche" onClick={clearSearch} className={`${iconBtn} -mr-2 shrink-0 text-[var(--color-foreground)]/70`}>
                  <X className="size-[18px]" />
                </button>
              )}
            </div>
            {/* aria-disabled et une garde (submit) : jamais disabled sous le focus. Au téléphone, l'icône seule (nom gardé). */}
            <button type="submit" aria-disabled={!text.trim()} className={`${line} shrink-0 max-md:w-11 max-md:px-0`}>
              <Search aria-hidden="true" className="size-5 md:hidden" />
              <span className="max-md:sr-only">Rechercher</span>
            </button>
          </form>
          {/* Un seul tri côté serveur (sort=rarity, R§3.4) : la liste le montre sans en promettre d'autre. Au téléphone, l'icône seule
              (M .tool-btn), la liste posée dessus, transparente, bord compris (44 px). */}
          <label className={`${fieldBox} relative shrink-0 max-md:w-11 max-md:justify-center max-md:px-0 md:w-44`}>
            <ArrowDownWideNarrow aria-hidden="true" className="size-[18px] shrink-0 text-[var(--color-foreground)]/70" />
            <select aria-label="Trier les cartes" className={`${fieldInput} text-sm max-md:absolute max-md:-inset-px max-md:h-auto max-md:opacity-0`}>
              <option value="rarity">Rareté</option>
            </select>
          </label>
        </div>
        {tooShort && <p id={`${id}-search-error`} role="alert" className="text-sm font-medium text-red-400">La recherche demande au moins 2 caractères</p>}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          {/* Au téléphone, une rangée qui défile, bascules en tête (M .filtres-g) ; dès md, raretés puis bascules. */}
          <div className="relative flex min-w-0 items-center gap-2 max-md:w-full max-md:overflow-x-auto max-md:mask-r-from-85% md:flex-wrap">
            <div className="shrink-0">
              <RarityChips value={rarity} onChange={(v) => change({ rarity: v })} />
            </div>
            <span aria-hidden="true" className="mx-1 h-[26px] w-px shrink-0 bg-[var(--color-border)] max-md:-order-1" />
            <button type="button" aria-pressed={wishlist} onClick={() => change({ wishlist: !wishlist })} className={`${line} ${pressed} shrink-0 max-md:-order-2`}>
              <Bookmark className="size-[18px] shrink-0" />
              Liste de souhaits
            </button>
            <button type="button" aria-pressed={missing} onClick={() => change({ missing: !missing })} className={`${line} ${pressed} shrink-0 max-md:-order-2`}>
              <CircleDashed aria-hidden="true" className="size-[18px] shrink-0" />
              Pas encore à moi
            </button>
          </div>
          {/* Page de la grille affichée ; sans total (recherche) ou au téléphone (M), la pagination du bas seule. */}
          {data && !failed && data.total !== null && data.total > LIMIT && (
            <div className="ml-auto max-md:hidden">
              <PageOf page={data.page} total={Math.ceil(data.total / LIMIT)} />
            </div>
          )}
        </div>
      </div>

      {wishlist && (
        <Notice kind="info" icon={Bell}>Tu es prévenu quand une carte de ta liste est mise en vente.</Notice>
      )}

      <div ref={results} tabIndex={-1} className="space-y-6 outline-none">
        {failed ? (
          <div className="card-frame mx-auto flex max-w-md flex-col items-center gap-3 p-6 text-center">
            <p role="alert" className="text-sm">Les cartes n&apos;ont pas pu être chargées.</p>
            <div className="flex flex-wrap justify-center gap-3">
              <button
                ref={retry}
                type="button"
                onClick={() => fromPanel(() => {
                  refocus.current = 0
                  setReload((r) => r + 1)
                })}
                className={line}
              >
                Réessayer
              </button>
              {filtered && <button type="button" onClick={() => fromPanel(clearFilters)} className={line}>Effacer les filtres</button>}
            </div>
          </div>
        ) : !data || (stale && !items.length) ? (
          // Grille vide et périmée : l'état vide d'avant ne vaut plus pour la requête en cours.
          <Loading label="Chargement des cartes" />
        ) : items.length === 0 ? (
          <div ref={empty} tabIndex={-1} className="card-frame flex flex-col items-center gap-3 px-6 py-10 text-center outline-none">
            {missing ? (
              // M toutes-les-cartes--manquantes, sans nombre (aucun total pendant « Pas encore à moi »).
              <>
                <EmptyIcon icon={CircleDashed} />
                <p className="text-lg font-semibold">Pas de carte à montrer ici</p>
                <p className="text-sm text-[var(--color-foreground)]/70">
                  {q || rarity.length || wishlist ? 'Aucune carte qui te manque ne correspond à ces filtres.' : 'Il ne te manque aucune carte.'}
                </p>
                <button type="button" onClick={() => fromPanel(() => change({ missing: false }))} className={line}>
                  <Globe aria-hidden="true" className="size-[18px] shrink-0" />
                  Voir les cartes
                </button>
              </>
            ) : filtered ? (
              <>
                <EmptyIcon icon={Search} />
                <p className="font-semibold">Aucune carte ne correspond à ces filtres.</p>
                <button type="button" onClick={() => fromPanel(clearFilters)} className={line}>Effacer les filtres</button>
              </>
            ) : wishlist ? (
              <>
                <EmptyIcon icon={Bookmark} />
                <p className="text-lg font-semibold">Ta liste de souhaits est vide</p>
                <p className="text-sm text-[var(--color-foreground)]/70">Ouvre une carte du catalogue et ajoute-la à ta liste de souhaits.</p>
                <button type="button" onClick={() => fromPanel(() => change({ wishlist: false }))} className={line}>Voir tout le catalogue</button>
              </>
            ) : (
              <p className="font-semibold">Le catalogue est vide pour l&apos;instant.</p>
            )}
          </div>
        ) : (
          <>
            {/* Cartes en enfants directs, sans enveloppe (R§6.8) : le signet est le dernier enfant de chaque carte. */}
            <div ref={grid} aria-busy={stale} className="flex flex-wrap justify-center gap-3 sm:gap-[22px] md:gap-[26px]">
              {items.map((c) => (
                <Card
                  key={c.id}
                  card={c}
                  size="grid"
                  friendOwner={data?.friendOwners[c.id]?.[0]?.username}
                  onClick={() => setOpen(c)}
                  wished={wished.includes(c.id)}
                  onToggleWish={() => void toggleWish(c)}
                  wishOff={saving.includes(c.id)}
                />
              ))}
            </div>
            <Pagination
              page={page}
              totalPages={data.total === null ? null : Math.ceil(data.total / LIMIT)}
              // « Précédent » pressé : la pagination reste montée pendant la relecture (le bouton garde le focus) ; pas d'apparition
              // pour une recherche d'une seule page relue.
              more={(stale && page < data.page) || data.searchHasMore}
              onPage={(p) => {
                refocus.current = 0
                setPage(p)
                document.querySelector('main')?.scrollTo({ top: 0 })
              }}
            />
          </>
        )}
      </div>

      {open && (
        <CardModal
          item={open}
          onClose={closeModal}
          onChanged={(c) => {
            if (c.wishlisted === undefined) return
            markWished(open.id, c.wishlisted)
            if (wishlist) dirty.current = true
          }}
        />
      )}
    </>
  )
}
