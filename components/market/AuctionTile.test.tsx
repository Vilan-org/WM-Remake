import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'
import { AuctionRow, AuctionTile } from './AuctionTile'
import type { Auction } from './types'

// Sans DOM (R18) : on lit le HTML rendu, préférences simulées comme Card.test.tsx.
const prefs = vi.hoisted(() => ({ sounds: true, hideSensitive: true, ready: true }))
vi.mock('@/lib/prefs', () => ({ usePrefs: () => prefs }))

const ID = '0f1e2d3c-4b5a-4968-8778-695a4b3c2d1e'
const END = '2026-10-21T12:00:00.000Z'
const base: Auction = {
  id: ID, seller_id: 'a1', card_id: 'c1', user_card_id: 'k1', snapshot_rarity: 'UR', snapshot_atk: 12, snapshot_def: 34,
  snapshot_search_document: 'Chat', is_shiny: false, base_amount: 10, listing_base_amount: 10, base_repriced_at: null, current_bid: null,
  current_bidder_id: null, bids_count: 0, final_price: null, status: 'active', end_at: END, created_at: END, settled_at: null, winner_id: null,
  seller: { id: 'a1', username: 'Alice', avatar_url: null }, current_bidder: null,
  card: {
    id: 'c1', wikipedia_title: 'Chat', wikipedia_url: 'https://fr.wikipedia.org/wiki/Chat', rarity: 'C', category: 'Félin', image_url: null,
    hide_image: false, nsfw_image: false, atk: 1, def: 2, q_score: null, pageviews: 0,
  },
  effective_bid: 10, bid_count: 0, buyer_id: null, min_next_bid: 10,
}
const html = (a: Partial<Auction> = {}) => renderToStaticMarkup(<AuctionTile auction={{ ...base, ...a }} />)
const linkOf = (h: string) => h.match(new RegExp(`^<div id="marketplace-auction-${ID}"><a ([^>]*)>(.*)</a></div>$`))
// Texte rendu, balises retirées, apostrophe décodée.
const text = (h: string) => h.replace(/<[^>]*>/g, '').replaceAll('&#x27;', '\'')

describe('AuctionTile (DOM du contrat, R§6.8)', () => {
  test('div#marketplace-auction-<id>, premier enfant a.card-frame.block.p-3 vers /marketplace/<id>', () => {
    const [, attrs] = linkOf(html()) ?? []
    expect(attrs).toMatch(/\bclass="card-frame block p-3 /)
    expect(attrs).toContain(`href="/marketplace/${ID}"`)
  })

  test('« Mise de départ » sans mise ; « Mise actuelle » et 1 234 (espace fine) avec mise', () => {
    expect(html()).toContain('Mise de départ')
    expect(html()).not.toContain('Mise actuelle')
    const bid = html({ current_bid: 1234 })
    expect(bid).toContain('Mise actuelle')
    expect(bid).toContain('1\u202f234')
    expect(bid).not.toContain('Mise de départ')
  })

  test('compte à rebours en time[datetime] text-amber-600 tabular-nums ; « Vendu par » en p.truncate', () => {
    const h = html()
    expect(h).toContain('Durée')
    expect(h.toLowerCase()).toContain(`<time datetime="${END.toLowerCase()}" class="text-amber-600 tabular-nums">`)
    // « Vendu par » plus petit, sur la même ligne que le pseudo : aucune boîte de bloc dans le p.truncate, dont le texte (innerText compris,
    // e2e/selectors.spec.ts) reste « Vendu par Alice » ; l'initiale à côté, décorative.
    expect(h).toMatch(/<p class="truncate\b[^"]*"><span class="[^"]*">Vendu par <\/span>Alice<\/p>/)
    expect(h).not.toMatch(/<p class="truncate\b[^"]*"><span class="[^"]*\b(block|flex|grid)\b/)
    expect(h).toMatch(/<span aria-hidden="true" [^>]*>A<\/span><p class="truncate\b/)
  })

  test('avatar du vendeur (2460) : son image, décorative (alt vide), à la place de l\'initiale, le p.truncate du contrat juste après', () => {
    const h = html({ seller: { id: 'a1', username: 'Alice', avatar_url: 'https://upload.wikimedia.org/a.png' } })
    expect(h).toMatch(/<img src="https:\/\/upload\.wikimedia\.org\/a\.png" alt="" class="[^"]*"\/><p class="truncate\b/)
    expect(h).not.toMatch(/>A<\/span>/)
  })

  test('enchère qui n\'est plus active (retirée, end_at encore futur) : « Terminée », jamais un compte à rebours', () => {
    const future = new Date(Date.now() + 3_600_000).toISOString()
    expect(html({ status: 'cancelled', end_at: future })).toMatch(/<time [^>]*>Terminée<\/time>/)
    expect(html({ end_at: future })).toMatch(/<time [^>]*><\/time>/)
  })

  test('face figée (P30) : rareté du snapshot (UR), pas celle du catalogue (C)', () => {
    const h = html()
    expect(h).toMatch(/class="[^"]*\bglow-ur\b/)
    expect(h).not.toContain('glow-c')
    expect(h).toMatch(/text-xs font-bold z-30"[^>]*>UR<\/div>/)
  })

  test('✨ seulement si is_shiny ; « Possédée » seulement si owned ; aucun bouton dans le lien, owned compris', () => {
    expect(html()).not.toContain('✨')
    expect(html({ is_shiny: true })).toContain('✨')
    expect(html()).not.toContain('Possédée')
    const owned = html({ owned: true, is_shiny: true })
    expect(owned).toContain('Possédée')
    expect(linkOf(owned)?.[2]).not.toContain('<button')
  })

  test('vente terminée (« Historique », « Gagnées ») : son issue hors de la carte, lien du contrat gardé ; rien sur une enchère active', () => {
    expect(html({ status: 'settled_sold', current_bid: 20, final_price: 20 })).toContain('<p>Vendue pour 20 wikibidous</p>')
    expect(html({ status: 'settled_unsold' })).toMatch(/<p class="[^"]*">Invendue<\/p>/)
    const cancelled = html({ status: 'cancelled' })
    expect(cancelled).toMatch(/<p class="[^"]*">Retirée<\/p>/)
    // Le détail d'une vente retirée répond 404 (M3-16) : le lien reste celui du contrat.
    expect(linkOf(cancelled)?.[1]).toContain(`href="/marketplace/${ID}"`)
    expect(html()).not.toMatch(/Vendue pour|Invendue|Retirée/)
  })

  test('montant de 1 : « wikibidou » au singulier, lu par les lecteurs d\'écran comme dans l\'issue', () => {
    expect(html({ base_amount: 1 })).toContain('<span class="sr-only"> wikibidou</span>')
    expect(html({ status: 'settled_sold', current_bid: 1, final_price: 1 })).toContain('<p>Vendue pour 1 wikibidou</p>')
  })

  test('« Mes enchères » : l\'état de la tuile (P21), en ruban au-dessus de la carte (M .mk-flag) ; liseré de la tuile à sa teinte', () => {
    expect(html({ my_state: 'leading' })).toMatch(/<span class="ribbon tile-new [^"]*">.*En tête<\/span>/)
    expect(html({ my_state: 'leading' })).toMatch(/class="card-frame block p-3 [^"]*border-\[var\(--color-accent\)\]\/60/)
    expect(html({ my_state: 'outbid' })).toMatch(/<span class="ribbon tile-new [^"]*bg-red-400\b[^"]*">.*Surenchéri<\/span>/)
    expect(html({ my_state: 'outbid' })).toMatch(/class="card-frame block p-3 [^"]*border-red-400\/60/)
    expect(html({ my_state: 'won' })).toMatch(/<span class="ribbon tile-new [^"]*bg-green-400\b[^"]*">.*Gagnée<\/span>/)
    expect(html({ my_state: 'lost' })).toContain('Perdue')
    expect(html()).not.toMatch(/En tête|Surenchéri|Gagnée|Perdue|ribbon/)
  })

  test('« Ta mise : N » seulement avec my_last_bid (« Mes enchères »)', () => {
    expect(text(html({ my_state: 'leading', my_last_bid: 1234 }))).toContain('Ta mise\u00a0: 1\u202f234 wikibidous')
    expect(html()).not.toContain('Ta mise')
  })
})

const row = (a: Partial<Auction> = {}) => renderToStaticMarkup(<AuctionRow auction={{ ...base, ...a }} />)

describe('AuctionRow (historique et enchères terminées en lignes, M6c)', () => {
  test('div#marketplace-auction-<id> > a.card-frame vers /marketplace/<id> (R§6.8), cadre effacé ; ni tuile du contrat, ni compte à rebours, ni classe glow- (vignette)', () => {
    const h = row({ status: 'cancelled' })
    expect(h).toMatch(new RegExp(`^<div id="marketplace-auction-${ID}"><a class="card-frame border-0 bg-transparent [^>]*href="/marketplace/${ID}"`))
    expect(h).not.toContain('block p-3')
    expect(h).not.toContain('text-amber-600')
    expect(h).not.toContain('glow-')
    expect(h).toContain('role="img" aria-label="Chat, Ultra rare"')
  })

  test('vendue : « Vendue », prix final, « Achetée par » l\'acheteur · date', () => {
    const h = row({ status: 'settled_sold', current_bid: 1234, final_price: 1234, current_bidder: { username: 'Bob', avatar_url: null }, settled_at: END })
    expect(text(h)).toMatch(/Achetée par Bob · 21 oct\.Vendue1\u202f234 wikibidous$/)
    expect(h.toLowerCase()).toContain('<time datetime="2026-10-21t12:00:00.000z">21 oct.</time>')
  })

  test('invendue : sa phrase et la date ; retirée : « Retirée », revenue, sans date ni « Invendue »', () => {
    expect(text(row({ status: 'settled_unsold', settled_at: END }))).toContain('Personne n\'a misé\u00a0: revenue dans ta collection · 21 oct.Invendue')
    const cancelled = text(row({ status: 'cancelled' }))
    expect(cancelled).toContain('Revenue dans ta collectionRetirée')
    expect(cancelled).not.toContain('Invendue')
    expect(row({ status: 'cancelled' })).not.toContain('<time')
  })

  test('mes enchères terminées : « Gagnée » et le vendeur ; « Perdue », ma mise et le gagnant', () => {
    expect(text(row({ status: 'settled_sold', my_state: 'won', my_last_bid: 20, final_price: 20, settled_at: END })))
      .toMatch(/Vendu par Alice · 21 oct\.Gagnée20 wikibidous$/)
    expect(text(row({ status: 'settled_sold', my_state: 'lost', my_last_bid: 40, final_price: 48, current_bidder: { username: 'Zoé', avatar_url: null }, settled_at: END })))
      .toMatch(/Ta mise\u00a0: 40\u202fW · remportée par Zoé · 21 oct\.Perdue48 wikibidous$/)
  })
})
