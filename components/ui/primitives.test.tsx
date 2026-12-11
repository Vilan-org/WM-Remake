import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { Amount } from './Amount'
import { Badge } from './Badge'
import { Countdown } from './Countdown'
import { Inbox } from 'lucide-react'
import { Empty, EmptyIcon } from './Empty'
import { GuildCrest } from './GuildCrest'
import { HelpDialog } from './HelpDialog'
import { Modal } from './Modal'
import { rule } from './RuleList'
import { TabLinks, Tabs } from './Tabs'
import { keyIndex } from './tabs'

// Sans DOM (comme Bell.test.tsx) : on lit le HTML rendu. Texte d'un fragment, balises retirées, entités décodées.
const text = (html: string) => html.replace(/<[^>]*>/g, '').replaceAll('&#x27;', '\'').replaceAll('&amp;', '&')
const tags = (html: string, name: string) => html.match(new RegExp(`<${name}\\b[^>]*>`, 'g')) ?? []

const TABS = [{ id: 'browse', label: 'Parcourir' }, { id: 'mine', label: 'Mes ventes' }] as const
const MARKET = 'border-b-2 border-amber-500 text-amber-600'

describe('Tabs', () => {
  const html = renderToStaticMarkup(
    <Tabs label="Vues du marché" tabs={TABS} value="mine" onChange={() => {}} counts={{ mine: 2 }} classNameActive={MARKET}>
      <p>contenu</p>
    </Tabs>,
  )
  const [browse = '', mine = ''] = tags(html, 'button')

  test('tablist nommé, un role=tab par onglet, aria-selected sur le choisi seul, tabindex itinérant', () => {
    expect(tags(html, 'div')[0]).toMatch(/role="tablist"/)
    expect(tags(html, 'div')[0]).toContain('aria-label="Vues du marché"')
    for (const b of [browse, mine]) expect(b).toContain('role="tab"')
    expect(browse).toContain('aria-selected="false"')
    expect(browse).toContain('tabindex="-1"')
    expect(mine).toContain('aria-selected="true"')
    expect(mine).toContain('tabindex="0"')
  })

  test('panneau relié à l\'onglet choisi, ids tirés de useId', () => {
    const panel = tags(html, 'div').find((d) => d.includes('role="tabpanel"')) ?? ''
    const tabId = mine.match(/id="([^"]+)"/)?.[1]
    expect(tabId).toMatch(/-tab-mine$/)
    expect(panel).toContain(`aria-labelledby="${tabId}"`)
    expect(mine).toContain(`aria-controls="${panel.match(/id="([^"]+)"/)?.[1]}"`)
    expect(html).toContain('<p>contenu</p>')
  })

  test('compteur en span dans l\'onglet, nom « Mes ventes 2 » ; aucun compteur sans compte', () => {
    expect(text(html.slice(html.indexOf(mine), html.indexOf('</button>', html.indexOf(mine))))).toBe('Mes ventes 2')
    expect(html).toMatch(/Mes ventes <span [^>]*>2<\/span><\/button>/)
    expect(text(html.slice(html.indexOf(browse), html.indexOf('</button>', html.indexOf(browse))))).toBe('Parcourir')
  })

  test('compteur en alerte (« Reçues » des échanges) : pastille rouge et texte lu après le nombre, au-dessus de 0 seulement', () => {
    const h = renderToStaticMarkup(
      <Tabs label="Vues" tabs={TABS} value="browse" onChange={() => {}} counts={{ browse: 0, mine: 3 }} alert={{ browse: 'à traiter', mine: 'à traiter' }}>x</Tabs>,
    )
    const [b = '', m = ''] = h.split('</button>')
    expect(text(m)).toBe('Mes ventes 3 à traiter')
    expect(m).toMatch(/<span class="[^"]*\bbg-red-600 text-white\b[^"]*">3<\/span><span class="sr-only"> à traiter<\/span>$/)
    expect(text(b)).toBe('Parcourir 0')
    expect(b).not.toContain('bg-red-600')
    expect(b).not.toContain('sr-only')
  })

  test('compteur en texte tout fait (« 2 / 5 » des ventes du marché) : rendu tel quel, jamais en alerte', () => {
    const h = renderToStaticMarkup(
      <Tabs label="Vues" tabs={TABS} value="browse" onChange={() => {}} counts={{ mine: '2\u202f/\u202f5' }} alert={{ mine: 'à traiter' }}>x</Tabs>,
    )
    const m = h.split('</button>')[1]
    expect(text(m)).toBe('Mes ventes 2\u202f/\u202f5')
    expect(m).not.toContain('bg-red-600')
    expect(m).not.toContain('sr-only')
  })

  test('classes actives transmises à l\'onglet choisi seul ; défaut : accent des échanges', () => {
    expect(mine).toContain(MARKET)
    expect(browse).not.toContain('border-amber-500')
    const def = tags(renderToStaticMarkup(<Tabs label="Vues" tabs={TABS} value="browse" onChange={() => {}}>x</Tabs>), 'button')[0]
    expect(def).toContain('border-b-2 border-[var(--color-accent)] text-[var(--color-accent)]')
  })

  test('TabLinks : même onglet en liens, aria-current="page" sur le courant seul', () => {
    const links = tags(renderToStaticMarkup(
      <TabLinks label="Vues" links={[{ href: '/a', label: 'A' }, { href: '/b', label: 'B' }]} current="/b" />,
    ), 'a')
    expect(links[0]).not.toContain('aria-current')
    expect(links[1]).toContain('aria-current="page"')
    expect(links[1]).toContain('border-b-2 border-[var(--color-accent)] text-[var(--color-accent)]')
  })
})

test('keyIndex : précédent et suivant en boucle, Début, Fin ; flèches haut et bas pour un menu ; autre touche ignorée', () => {
  expect([keyIndex('ArrowRight', 2, 3), keyIndex('ArrowLeft', 0, 3), keyIndex('Home', 2, 3), keyIndex('End', 0, 3)]).toEqual([0, 2, 0, 2])
  expect(keyIndex('ArrowDown', 0, 3)).toBeUndefined()
  const menu = ['ArrowUp', 'ArrowDown'] as const
  expect([keyIndex('ArrowDown', 2, 3, menu), keyIndex('ArrowUp', 0, 3, menu), keyIndex('ArrowRight', 0, 3, menu)]).toEqual([0, 2, undefined])
  // Focus hors de la liste (rang -1) : Bas mène au premier élément, Haut au dernier.
  expect([keyIndex('ArrowDown', -1, 3, menu), keyIndex('ArrowUp', -1, 3, menu)]).toEqual([0, 2])
})

test('Amount : pièce, nombre à la française, « wikibidou » au singulier, « wikibidous » au pluriel (texte masqué)', () => {
  expect(text(renderToStaticMarkup(<Amount n={1} />))).toBe('1 wikibidou')
  expect(text(renderToStaticMarkup(<Amount n={2} />))).toBe('2 wikibidous')
  expect(text(renderToStaticMarkup(<Amount n={12480} size="lg" />))).toBe('12\u202f480 wikibidous')
  expect(renderToStaticMarkup(<Amount n={2} />)).toMatch(/<svg [^>]*aria-hidden="true"/)
  // Unité en un seul nœud de texte (pas de commentaire de séparation au rendu serveur) : lue d'un bloc, comme le solde.
  expect(renderToStaticMarkup(<Amount n={1} />)).toContain('<span class="sr-only"> wikibidou</span>')
})

test('rule : le titre puis la phrase après une espace ; une virgule ou une ponctuation à espace insécable s\'y colle', () => {
  const t = (title: string, rest: string) => text(renderToStaticMarkup(<>{rule(title, rest)}</>))
  expect(t('Contre-offre.', 'C\'est une nouvelle offre.')).toBe('Contre-offre. C\'est une nouvelle offre.')
  expect(t('Entre amis', ', jusqu\'à 5 cartes.')).toBe('Entre amis, jusqu\'à 5 cartes.')
  expect(t('L\'entraide', '\u00a0: demande une carte.')).toBe('L\'entraide\u00a0: demande une carte.')
})

test('Empty : titre dans un p focalisable (tabindex=-1), texte et action', () => {
  const html = renderToStaticMarkup(<Empty title="Aucun échange" action={<button type="button">Proposer</button>}>Propose une carte.</Empty>)
  expect(tags(html, 'p')[0]).toContain('tabindex="-1"')
  expect(text(html)).toBe('Aucun échangePropose une carte.Proposer')
})

test('EmptyIcon : visuel décoratif de l\'état vide (M .empty-ic), caché aux lecteurs d\'écran', () => {
  const html = renderToStaticMarkup(<EmptyIcon icon={Inbox} />)
  expect(tags(html, 'span')[0]).toContain('aria-hidden="true"')
  expect(html).toMatch(/<svg [^>]*class="[^"]*\blucide-inbox\b/)
  expect(text(html)).toBe('')
})

test('Badge : une teinte par ton, texte gardé', () => {
  const tones = ['accent', 'gold', 'alert', 'neutral', 'pro'] as const
  const classes = tones.map((t) => tags(renderToStaticMarkup(<Badge tone={t}>En tête</Badge>), 'span')[0])
  expect(new Set(classes).size).toBe(tones.length)
  expect(classes[4]).toContain('bg-violet-500/20 text-violet-300')
})

test('Badge : les autres attributs vont au span (« Réclamé le … » : cible du focus après une réclamation)', () => {
  const html = renderToStaticMarkup(<Badge tone="accent" data-claimed="x" tabIndex={-1} aria-hidden="true">Réclamé</Badge>)
  expect(html).toMatch(/^<span data-claimed="x" tabindex="-1" aria-hidden="true" class="inline-flex /)
})

// Rendu serveur (instantané du store) : « Terminée » si over, sinon le temps restant vide (l'heure n'existe qu'au client).
test('Countdown : « lead » dit avant le temps restant, tu une fois l\'échéance passée (« Terminée » se lit seul, jamais « fin dans Terminée »)', () => {
  expect(text(renderToStaticMarkup(<Countdown endAt="2026-01-01T00:00:00Z" over lead="fin dans" />))).toBe('Terminée')
  expect(text(renderToStaticMarkup(<Countdown endAt="2099-01-01T00:00:00Z" lead="fin dans" />))).toBe('fin dans ')
  expect(text(renderToStaticMarkup(<Countdown endAt="2026-01-01T00:00:00Z" over />))).toBe('Terminée')
})

test('GuildCrest : décoratif, même fond pour un même nom, émeraude pour sa guilde', () => {
  const crest = (name: string, mine = false) => tags(renderToStaticMarkup(<GuildCrest name={name} mine={mine} />), 'span')[0]
  expect(crest('Les Rivaux')).toContain('aria-hidden="true"')
  expect(crest('Les Rivaux')).toBe(crest('Les Rivaux'))
  expect(crest('Les Rivaux')).not.toBe(crest('Notre Guilde'))
  expect(crest('Les Rivaux', true)).toContain('var(--color-accent')
})

describe('HelpDialog', () => {
  const trigger = (html: string) => html.slice(0, html.indexOf('</button>'))
  test.each([[undefined], ['Avant de répondre']])('titre %s : le déclencheur s\'appelle exactement « Comment ça marche ? » (U+202F)', (title) => {
    const html = renderToStaticMarkup(<HelpDialog title={title}>règles</HelpDialog>)
    expect(text(trigger(html))).toBe('Comment ça marche\u202f?')
    expect(trigger(html)).toMatch(/<svg [^>]*aria-hidden="true"/)
    expect(trigger(html)).toContain('aria-haspopup="dialog"')
  })
})

describe('Modal', () => {
  const render = (placement?: 'center' | 'sheet') =>
    renderToStaticMarkup(<Modal onClose={() => {}} label="Test" placement={placement} className="card-frame p-6"><p>x</p></Modal>)
  test('placement="sheet" : poignée sheet-grip masquée aux lecteurs d\'écran, feuille du bas sous md', () => {
    const html = render('sheet')
    expect(html).toMatch(/<div class="sheet-grip" aria-hidden="true"><\/div>/)
    expect(tags(html, 'div')[1]).toContain('max-md:rounded-t-[22px]')
    expect(tags(html, 'div')[1]).toContain('max-md:max-h-[88dvh]')
  })
  test('défaut (center) : rendu inchangé, sans poignée', () => {
    const html = render()
    expect(html).not.toContain('sheet-grip')
    expect(tags(html, 'div')[0]).toBe('<div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">')
    expect(tags(html, 'div')[1]).toBe('<div role="dialog" aria-modal="true" aria-label="Test" tabindex="-1" class="card-frame p-6 outline-none">')
  })
})
