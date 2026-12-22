import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { TradeCard } from './TradeCard'
import type { Trade, TradeItem, TradeStatus } from './types'

// Sans DOM (R18) : on lit le HTML rendu. Horloge figée 2 h après la création : la date se lit « il y a 2 h ».
const A = 'a1a1a1a1-0000-4000-8000-000000000001'
const B = 'b2b2b2b2-0000-4000-8000-000000000002'
const AT = '2026-09-20T12:00:00Z'
// Préférences pilotées par le test (« Masquer les images sensibles »), comme dans Card.test.tsx.
const prefs = vi.hoisted(() => ({ sounds: true, hideSensitive: true, ready: true }))
vi.mock('@/lib/prefs', () => ({ usePrefs: () => prefs }))
beforeEach(() => {
  prefs.hideSensitive = true
  vi.useFakeTimers()
  vi.setSystemTime(Date.parse(AT) + 2 * 3_600_000)
})
afterEach(() => vi.useRealTimers())
const item = (offered_by: string, title: string, rarity: TradeItem['snapshot_rarity']): TradeItem => ({
  offered_by, card_id: `c-${title}`, user_card_id: `u-${title}`, snapshot_rarity: rarity, is_shiny: false,
  card: { id: `c-${title}`, wikipedia_title: title, image_url: null, rarity, category: null, atk: 10, def: 10, hide_image: false, nsfw_image: false },
})
const base: Trade = {
  id: '0f1e2d3c-4b5a-4968-8778-695a4b3c2d1e', status: 'pending', initiator_id: A, recipient_id: B, initiator_wikibidous: 300,
  recipient_wikibidous: 0, parent_trade_id: null, created_at: AT, updated_at: AT, accepted_at: null, completed_at: null, closed_at: null,
  expires_at: '2026-09-27T12:00:00Z', initiator: { id: A, username: 'Alice', avatar_url: null }, recipient: { id: B, username: 'Bob', avatar_url: null },
  items: [item(A, 'Théorème de Pythagore', 'SR'), item(B, 'Électricité statique', 'C')], counter_trade_id: null,
}
// Vue de Bob (destinataire) par défaut.
const html = (t: Partial<Trade> = {}, me = B) =>
  renderToStaticMarkup(<TradeCard trade={{ ...base, ...t }} me={me} onOpen={() => {}} onAct={() => {}} busy={false} />)
const text = (h: string) => h.replace(/<[^>]*>/g, '')
// Ce qui suit le bouton de l'offre : les actions, voisines du bouton (R§6.8 : `div.card-frame.p-4 > button` garde son contenu).
const after = (h: string) => h.slice(h.indexOf('</button>') + '</button>'.length)
const inside = (h: string) => h.slice(h.indexOf('<button'), h.indexOf('</button>'))

describe('TradeCard (DOM du contrat, R§6.8)', () => {
  test('racine div.card-frame.p-4, premier enfant button[aria-label="Voir le détail de l\'échange"]', () => {
    expect(html()).toMatch(/^<div class="card-frame p-4[ "][^>]*><button [^>]*\baria-label="Voir le détail de l&#x27;échange"/)
  })

  test('« De Alice » et le statut (P17) dans son élément coloré, « · » gardé, pastille à icône', () => {
    expect(html()).toContain('De Alice')
    const cases: [TradeStatus, string, string, string][] = [
      ['accepted', 'Accepté', 'text-green-400', 'lucide-check'], ['declined', 'Refusé', 'text-red-400', 'lucide-x'],
      ['countered', 'Contre-offre', 'text-sky-400', 'lucide-arrow-right-left'], ['pending', 'En attente', 'text-amber-600', 'lucide-hourglass'],
      ['cancelled', 'Annulé', 'text-[var(--color-foreground)]/60', 'lucide-undo'], ['expired', 'Expiré', 'text-[var(--color-foreground)]/60', 'lucide-clock'],
    ]
    for (const [status, label, cls, icon] of cases) {
      // L'icône décorative d'abord, puis le texte « · Statut » : un seul élément porte la couleur et ce texte.
      const m = inside(html({ status })).match(new RegExp(`<[a-z]+ class="([^"]*)">(<svg [^>]*>.*?</svg>)· ${label}<`))
      expect(m?.[1].split(' '), status).toContain(cls)
      expect(m?.[2], status).toContain(icon)
      expect(m?.[2], status).toContain('aria-hidden="true"')
    }
  })

  test('aria-describedby vers un span.sr-only « De Alice · En attente · il y a 2 h », date relative', () => {
    const h = html()
    const id = h.match(/<button [^>]*aria-describedby="([^"]+)"/)?.[1]
    expect(id).toBeTruthy()
    expect(h).toContain(`<span id="${id}" class="sr-only">De Alice · En attente · il y a 2\u00a0h</span>`)
  })

  test('date relative en time[datetime], datetime inchangé', () => {
    // React rend « dateTime » ; un nom d'attribut HTML ne tient pas compte de la casse (le navigateur lit datetime).
    expect(html().replace('<time dateTime=', '<time datetime=')).toContain(`<time datetime="${AT}">il y a 2\u00a0h</time>`)
  })

  test('colonnes « Alice offre » et « En échange de », séparées par un seul svg.lucide-arrow-left-right', () => {
    const h = html()
    expect(h).toContain('Alice offre')
    expect(h).toContain('En échange de')
    expect(h.match(/class="[^"]*\blucide-arrow-left-right\b/g)).toHaveLength(1)
    expect(h.indexOf('Alice offre')).toBeLessThan(h.indexOf('lucide-arrow-left-right'))
    expect(h.indexOf('lucide-arrow-left-right')).toBeLessThan(h.indexOf('En échange de'))
  })

  test('puces (P15) : span[title] au fond var(--color-rarity-<r>)22, titre tronqué à 20 caractères, un seul span[title] par élément', () => {
    const h = html()
    expect(h).toMatch(/<span title="Théorème de Pythagore" style="background-color:var\(--color-rarity-sr\)22"[^>]*>SR · Théorème de Pythagor…<\/span>/)
    // 20 caractères tout juste : sans « … ».
    expect(h).toMatch(/<span title="Électricité statique" style="background-color:var\(--color-rarity-c\)22"[^>]*>C · Électricité statique<\/span>/)
    expect(h.match(/<span title=/g)).toHaveLength(2)
  })

  test('mini-carte par élément (role=img « titre, Rareté ») à l\'image de la carte (O5), sauf une image masquée par la modération', () => {
    const shown = { ...base.items[0], card: { ...base.items[0].card, image_url: 'https://upload.wikimedia.org/x.jpg' } }
    const hidden = { ...base.items[1], card: { ...base.items[1].card, image_url: 'https://upload.wikimedia.org/y.jpg', hide_image: true } }
    const h = html({ items: [shown, hidden] })
    expect(h).toContain('role="img" aria-label="Théorème de Pythagore, Super rare"')
    expect(h).toContain('role="img" aria-label="Électricité statique, Commune"')
    expect(h.match(/<img [^>]*src="[^"]*"/g)).toEqual([expect.stringContaining('src="https://upload.wikimedia.org/x.jpg"')])
    // Phrasé seulement dans le bouton (MDN, button) : la vignette est faite de span.
    expect(inside(h)).not.toMatch(/<div\b/)
  })

  test('vignette d\'une image sensible (O5) : masquée sous « Masquer les images sensibles », montrée sinon', () => {
    const nsfw = { ...base.items[0], card: { ...base.items[0].card, image_url: 'https://upload.wikimedia.org/x.jpg', nsfw_image: true } }
    expect(html({ items: [nsfw] })).not.toContain('<img')
    prefs.hideSensitive = false
    expect(html({ items: [nsfw] })).toContain('src="https://upload.wikimedia.org/x.jpg"')
  })

  test('avatar de l\'initiateur à côté de « De Alice » (O5), décoratif ; l\'initiale sans image', () => {
    expect(html({ initiator: { ...base.initiator, avatar_url: 'https://upload.wikimedia.org/a.png' } }))
      .toMatch(/<img src="https:\/\/upload.wikimedia.org\/a.png" alt=""/)
    expect(html()).not.toContain('<img')
  })

  test('wikibidous dans la colonne de leur côté, seulement au-dessus de 0', () => {
    const [mine, theirs] = text(html()).split('En échange de')
    expect(mine).toContain('300 wikibidous')
    expect(theirs).not.toContain('wikibidou')
    const both = text(html({ initiator_wikibidous: 0, recipient_wikibidous: 1234 })).split('En échange de')
    expect(both[0]).not.toContain('wikibidou')
    expect(both[1]).toContain('1\u202f234 wikibidous')
  })

  test('sens pour le joueur : « tu reçois » et « tu donnes » en attente, « tu as reçu » et « tu as donné » une fois accepté, rien sinon', () => {
    const [left, right] = text(inside(html())).split('En échange de')
    expect(left).toContain('tu reçois')
    expect(right).toContain('tu donnes')
    const [l2, r2] = text(inside(html({}, A))).split('En échange de')
    expect(l2).toContain('tu donnes')
    expect(r2).toContain('tu reçois')
    const [l3, r3] = text(inside(html({ status: 'accepted' }))).split('En échange de')
    expect(l3).toContain('tu as reçu')
    expect(r3).toContain('tu as donné')
    for (const status of ['declined', 'cancelled', 'expired', 'countered'] as const) expect(text(html({ status }))).not.toMatch(/tu (reçois|donnes|as )/)
  })
})

describe('TradeCard : actions en ligne, voisines du bouton', () => {
  const buttons = (h: string) => [...after(h).matchAll(/<button [^>]*>(.*?)<\/button>/g)].map((m) => text(m[1]))
  const links = (h: string) => [...after(h).matchAll(/<a [^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/g)].map((m) => [m[1].replaceAll('&amp;', '&'), text(m[2])])

  test('reçue en attente : Accepter, Refuser, Contre-offre (vers la composition préremplie), « Message à Alice »', () => {
    const h = html()
    expect(buttons(h)).toEqual(['Accepter', 'Refuser'])
    expect(links(h)).toEqual([[`/trades/new?with=${A}&parent=${base.id}`, 'Contre-offre'], [`/dms?with=${A}`, 'Message à Alice']])
    // Chaque action se distingue des autres offres par la même description que le bouton de l'offre.
    const id = h.match(/<button [^>]*aria-describedby="([^"]+)"/)?.[1]
    expect(after(h).match(/aria-describedby="([^"]+)"/g)).toHaveLength(4)
    for (const d of after(h).match(/aria-describedby="([^"]+)"/g) ?? []) expect(d).toBe(`aria-describedby="${id}"`)
    // Au téléphone, « à Alice » reste lu (sr-only) tant que l'offre attend (M .offre-f .qui).
    expect(after(h)).toMatch(/<span>Message<span class="max-md:sr-only"> à Alice<\/span><\/span><\/a>/)
  })

  test('envoyée en attente : Annuler, « Message à Bob » ; terminée : « Message à … » seul, toujours lisible', () => {
    const sent = html({}, A)
    expect(buttons(sent)).toEqual(['Annuler'])
    expect(links(sent)).toEqual([[`/dms?with=${B}`, 'Message à Bob']])
    for (const status of ['accepted', 'declined', 'cancelled', 'expired', 'countered'] as const) {
      const h = html({ status })
      expect(buttons(h), status).toEqual([])
      expect(links(h), status).toEqual([[`/dms?with=${A}`, 'Message à Alice']])
      expect(after(h), status).not.toContain('sr-only')
    }
  })

  test('une action en cours : aria-disabled sur les boutons, jamais disabled', () => {
    const h = renderToStaticMarkup(<TradeCard trade={base} me={B} onOpen={() => {}} onAct={() => {}} busy />)
    expect(after(h).match(/<button [^>]*aria-disabled="true"/g)).toHaveLength(2)
    expect(h).not.toMatch(/<button [^>]*\bdisabled=""/)
  })
})
