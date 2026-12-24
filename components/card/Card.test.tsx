import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { PackArt } from '@/components/packs/PackArt'
import { brand } from '@/lib/brand'
import { Card, showsImage, type CardFace } from './Card'
import { CardBack } from './CardBack'

// Sans DOM (R18) : on lit le HTML rendu. Les préférences sont pilotées par le test.
const prefs = vi.hoisted(() => ({ sounds: true, hideSensitive: true, ready: true }))
vi.mock('@/lib/prefs', () => ({ usePrefs: () => prefs }))
beforeEach(() => { prefs.hideSensitive = true })

const THUMB = 'https://upload.wikimedia.org/wikipedia/commons/thumb/b/b6/Felis_catus.jpg/330px-Felis_catus.jpg'
const chat: CardFace = {
  wikipedia_title: 'Chat', rarity: 'L', category: 'Espèce de mammifère carnivore', atk: 9876, def: 6974, image_url: THUMB,
}
const html = (el: React.ReactElement) => renderToStaticMarkup(el).replaceAll('&#x27;', "'").replaceAll('&amp;', '&')
const rootClasses = (h: string) => h.match(/^<(?:div|span) class="([^"]*)"/)?.[1].split(' ') ?? []
const textOf = (h: string) => h.replace(/<[^>]+>/g, '')
const h3Text = (h: string) => textOf(h.match(/<h3[^>]*>(.*?)<\/h3>/)?.[1] ?? '')

describe('Card (DOM de R§6.4)', () => {
  test('racine glow-{x} avec ses classes ; voile legendary-shimmer-sheen pour une L seulement', () => {
    const l = html(<Card card={chat} />)
    expect(rootClasses(l)).toEqual(expect.arrayContaining([
      'w-72', 'h-[420px]', 'glow-l', 'relative', 'rounded-2xl', 'overflow-hidden', 'cursor-pointer', 'hover:z-10',
      'transition-all', 'duration-300', 'hover:scale-105',
    ]))
    expect(l).toContain('<div class="absolute inset-0 z-40 overflow-hidden pointer-events-none"><div class="legendary-shimmer-sheen" aria-hidden="true"></div></div>')
    const c = html(<Card card={{ ...chat, rarity: 'C' }} size="grid" />)
    expect(rootClasses(c)).toEqual(expect.arrayContaining(['w-[clamp(8.4rem,43vw,10rem)]', 'h-[clamp(11.8rem,60vw,14rem)]', 'glow-c']))
    expect(c).not.toContain('legendary-shimmer-sheen')
  })

  test('enfants dans l\'ordre : fond, dégradé, zone image 45 %, badge, zone texte, voile', () => {
    const l = html(<Card card={chat} owned />)
    const at = [
      'rarity-bg-l', 'bg-gradient-to-b from-black/10 via-transparent to-transparent pointer-events-none z-10',
      'absolute top-0 left-0 right-0 h-[45%] z-20 bg-black/20', 'absolute top-2 left-2 px-2 py-0.5 rounded-md text-xs font-bold z-30',
      'absolute top-2 right-2 z-30 flex flex-col items-end gap-1', 'absolute top-[45%] left-0 right-0 bottom-0 flex min-h-0 flex-col p-3 z-20',
      'legendary-shimmer-sheen',
    ].map((s) => l.indexOf(s))
    expect(at.every((i) => i > 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
  })

  test('badge de rareté : couleur, encre et lueur d\'origine', () => {
    expect(html(<Card card={chat} />)).toContain(
      'style="background-color:var(--color-rarity-l);color:rgb(13,17,23);box-shadow:0 0 10px var(--color-rarity-l)99">L</div>')
  })

  test('image Wikimedia : <img loading=lazy decoding=async alt=titre crossorigin=anonymous>', () => {
    const img = html(<Card card={{ ...chat, rarity: 'UR' }} />).match(/<img [^>]*>/)?.[0] ?? ''
    for (const attr of [`src="${THUMB}"`, 'alt="Chat"', 'crossorigin="anonymous"', 'loading="lazy"', 'decoding="async"', 'object-cover'])
      expect(img).toContain(attr)
  })

  test('hide_image → emblème de notre marque, aucune image Wikimedia', () => {
    const h = html(<Card card={{ ...chat, hide_image: true }} />)
    expect(h).toContain(`role="img" aria-label="${brand.name}"`)
    expect(h).not.toContain('upload.wikimedia.org')
    expect(h).not.toContain('<img')
  })

  test('sans image_url → emblème', () => {
    expect(html(<Card card={{ ...chat, image_url: null }} />)).toContain(`aria-label="${brand.name}"`)
  })

  test('nsfw_image : emblème si hideSensitive, image sinon', () => {
    const nsfw = { ...chat, nsfw_image: true }
    expect(html(<Card card={nsfw} />)).not.toContain('upload.wikimedia.org')
    prefs.hideSensitive = false
    expect(html(<Card card={nsfw} />)).toContain(`src="${THUMB}"`)
  })

  test('showsImage (règle partagée avec la modale) : sans image, masquée, sensible sous la préférence ou non', () => {
    expect(showsImage({ image_url: null }, false)).toBe(false)
    expect(showsImage({ image_url: THUMB, hide_image: true }, false)).toBe(false)
    expect(showsImage({ image_url: THUMB, nsfw_image: true }, true)).toBe(false)
    expect(showsImage({ image_url: THUMB, nsfw_image: true }, false)).toBe(true)
  })

  test('favori (copies possédées) : « Ajouter aux favoris », puis « Retirer des favoris » une fois coché', () => {
    expect(html(<Card card={chat} />)).not.toContain('favoris')
    expect(html(<Card card={chat} owned onToggleStar={() => {}} />)).toContain('<button type="button" aria-label="Ajouter aux favoris"')
    expect(html(<Card card={chat} owned starred onToggleStar={() => {}} />)).toContain('<button type="button" aria-label="Retirer des favoris"')
  })

  test('stats : épées et bouclier, nombres en formatInt', () => {
    const h = html(<Card card={chat} />)
    expect(h).toContain('class="flex w-full items-center justify-between border-t border-black/20 pt-1 py-1')
    // svg.lucide-* + span.font-bold : frères directs (une extension lit nextElementSibling).
    expect(h).toMatch(/<svg [^>]*class="lucide lucide-swords [^"]*text-red-800"[^>]*>(?:(?!<\/svg>).)*<\/svg><span class="font-bold text-black\/90[^"]*">9\u202f876<\/span>/)
    expect(h).toMatch(/<svg [^>]*class="lucide lucide-shield [^"]*text-blue-800"[^>]*>(?:(?!<\/svg>).)*<\/svg><span class="font-bold text-black\/90[^"]*">6\u202f974<\/span>/)
  })

  test('sélecteur d\'extension div[class*="glow-"] h3 : le titre, en police des titres', () => {
    for (const el of [<Card key="a" card={chat} />, <Card key="b" card={chat} onClick={() => {}} />]) {
      const h = html(el)
      expect(rootClasses(h).some((c) => c.includes('glow-'))).toBe(true)
      expect(h3Text(h)).toBe('Chat')
      expect(h).toMatch(/<h3 class="[^"]*line-clamp-2 text-black[^"]*" style="font-family:var\(--font-heading\)">/)
    }
  })

  test('bouton du h3 : aria-disabled seulement avec clickOff (choix en cours), le clic gardé par le parent', () => {
    expect(html(<Card card={chat} onClick={() => {}} />)).toContain('<button type="button" aria-label="Chat" class="absolute inset-0 outline-none">')
    expect(html(<Card card={chat} onClick={() => {}} clickOff />))
      .toContain('<button type="button" aria-label="Chat" aria-disabled="true" class="absolute inset-0 outline-none">')
  })

  test('p de description et div.mt-auto ; count > 1 affiche « x3 » ; ami possède', () => {
    const h = html(<Card card={chat} owned count={3} friendOwner="alice" />)
    expect(h).toContain('>Espèce de mammifère carnivore</p>')
    expect(h).toMatch(/<div class="mt-auto[^"]*">[\s\S]*alice/)
    expect(textOf(h)).toContain('x3')
    expect(textOf(html(<Card card={chat} owned count={1} />))).not.toContain('x1')
  })

  test('pastille « ami possède » : lien vers le profil au pseudo encodé, nom « Profil de … », boîte de 44 px même pour 3 caractères', () => {
    const link = (h: string) => h.match(/<a ([^>]*)>(.*?)<\/a>/) ?? ['', '', '']
    const [, attrs, inner] = link(html(<Card card={chat} friendOwner="Élise Ü" />))
    expect(attrs).toContain('href="/profile/%C3%89lise%20%C3%9C"')
    expect(attrs).toContain('aria-label="Profil de Élise Ü"')
    expect(inner).toMatch(/^<span class="[^"]*rounded-full bg-sky-300\/65[^"]*">/)
    expect(textOf(inner)).toBe('Élise Ü')
    const [, ili] = link(html(<Card card={chat} friendOwner="ili" />))
    expect(ili).toContain('href="/profile/ili"')
    expect(ili.match(/class="([^"]*)"/)?.[1].split(' ')).toEqual(
      expect.arrayContaining(['relative', 'z-10', 'inline-flex', 'min-h-11', 'min-w-11', 'max-w-full', 'items-end', '-mt-7']))
  })
})

describe('Card : tailles mini et vedette, liseré, reflet, « Brillante » (M6c)', () => {
  const LAST = /<div class="card-line [^"]*"[^>]*><\/div>(<div class="card-sheen [^"]*" aria-hidden="true"><\/div>)?<\/div>$/

  test('liseré puis reflet : derniers enfants, après le voile L ; reflet pour SR, UR et L seulement', () => {
    for (const r of ['C', 'PC', 'R', 'SR', 'UR', 'L'] as const) {
      const h = html(<Card card={{ ...chat, rarity: r }} size="grid" owned />)
      expect(h, r).toMatch(LAST)
      expect(h.includes('card-sheen'), r).toBe(['SR', 'UR', 'L'].includes(r))
    }
    const l = html(<Card card={chat} />)
    expect(l.indexOf('legendary-shimmer-sheen')).toBeLessThan(l.indexOf('card-line'))
    expect(l).toMatch(/<div class="card-line pointer-events-none absolute inset-\[3px\] rounded-\[13px\] border-\[1\.5px\] z-\[25\]" aria-hidden="true"/)
    expect(l).toContain('style="border-color:color-mix(in srgb, var(--color-rarity-l-dark) 42%, transparent)"')
  })

  test('« Brillante » : un point nommé qui garde le glyphe ✨ en sr-only', () => {
    expect(html(<Card card={chat} />)).not.toContain('✨')
    const h = html(<Card card={chat} isShiny />)
    // Classes d'origine du ✨ gardées en tête (règle 1 : on ajoute, on ne retire pas).
    expect(h).toMatch(/<span class="text-sm leading-none drop-shadow-\[0_1px_2px_rgb\(0_0_0\/0\.6\)\] [^"]*" role="img" aria-label="Brillante" title="Brillante"><svg [^>]*class="lucide lucide-sparkles[^"]*" aria-hidden="true">.*?<\/svg><span class="sr-only">✨<\/span><\/span>/)
  })

  test('signet du catalogue : bouton bascule en dernier enfant, après le liseré ; absent sans onToggleWish', () => {
    expect(html(<Card card={chat} size="grid" onClick={() => {}} />)).not.toContain('liste de souhaits')
    const off = html(<Card card={chat} size="grid" onClick={() => {}} onToggleWish={() => {}} />)
    // Hors des boîtes du contrat (div.absolute.top-2.right-2 du favori) : la carte reste sans enveloppe dans la grille (R§6.8).
    expect(off).toMatch(/<div class="card-line [^"]*"[^>]*><\/div><div class="card-sheen [^"]*" aria-hidden="true"><\/div><button type="button" aria-label="Chat dans ta liste de souhaits" aria-pressed="false" title="Liste de souhaits" class="absolute top-0 right-0 z-30 grid size-11 [^"]*"><span class="grid size-7 [^"]*"><svg [^>]*class="lucide lucide-bookmark[^"]*" aria-hidden="true">.*?<\/svg><\/span><\/button><\/div>$/)
    expect(off).not.toContain('top-2 right-2')
    const on = html(<Card card={chat} size="grid" wished wishOff onToggleWish={() => {}} />)
    expect(on).toContain('aria-pressed="true" aria-disabled="true"')
  })

  test('vedette : 196 × 286, rendu complet du contrat (glow, h3, enfants dans l\'ordre)', () => {
    const h = html(<Card card={chat} size="vedette" onClick={() => {}} />)
    expect(rootClasses(h)).toEqual(expect.arrayContaining(['w-[196px]', 'h-[286px]', 'glow-l', 'relative', 'rounded-2xl', 'overflow-hidden']))
    expect(h3Text(h)).toBe('Chat')
    expect(h).toMatch(LAST)
  })

  test('recap : une seule carte, grille par défaut et vedette par requête de conteneur, rendu complet du contrat', () => {
    const h = html(<Card card={chat} size="recap" />)
    expect(rootClasses(h)).toEqual(expect.arrayContaining([
      'w-[clamp(8.4rem,43vw,10rem)]', 'h-[clamp(11.8rem,60vw,14rem)]', '@min-[66.25rem]:w-[196px]', '@min-[66.25rem]:h-[286px]', 'glow-l',
    ]))
    expect(h.match(/class="[^"]*glow-/g)).toHaveLength(1)
    expect(h3Text(h)).toBe('Chat')
    expect(h).not.toContain('<button')
  })

  test('scene : largeur du conteneur aux proportions de la vedette ; stats inconnues en « — », jamais 0 ; rendu complet du contrat', () => {
    const h = html(<Card card={{ wikipedia_title: 'Chat', rarity: 'SR', image_url: null }} size="scene" />)
    expect(rootClasses(h)).toEqual(expect.arrayContaining(['w-full', 'aspect-[196/286]', 'glow-sr']))
    expect(h3Text(h)).toBe('Chat')
    expect(h).toMatch(/<span class="sr-only">ATK inconnue<\/span><svg .*?<\/svg><span class="font-bold[^"]*" aria-hidden="true">—<\/span>/)
    expect(h).toMatch(/<span class="sr-only">DEF inconnue<\/span><svg .*?<\/svg><span class="font-bold[^"]*" aria-hidden="true">—<\/span>/)
    expect(h).toMatch(LAST)
    expect(html(<Card card={{ ...chat, atk: 0 }} size="scene" />)).toMatch(/ATK<\/span><svg .*?<\/svg><span class="font-bold[^"]*">0<\/span>/)
  })

  test('mini : role=img « titre, Rareté » (et « Brillante »), aucun h3 ni glow-, un seul rayon, liseré de rareté, ni favori ni stats ; des span seulement', () => {
    const h = html(<Card card={chat} size="mini" owned starred onToggleStar={() => {}} count={3} isShiny onClick={() => {}} />)
    // Contenu phrasé (MDN, button) : la vignette se pose dans le bouton d'une offre d'échange.
    expect(h).toMatch(/^<span class="[^"]*\bblock\b[^"]*" role="img" aria-label="Chat, Légendaire, Brillante"/)
    expect(h).toContain('lucide-sparkles')
    const plain = html(<Card card={chat} size="mini" />)
    expect(plain).toContain('aria-label="Chat, Légendaire"')
    expect(plain).not.toContain('lucide-sparkles')
    expect(h).not.toMatch(/<div\b/)
    expect(html(<Card card={{ ...chat, image_url: null }} size="mini" />)).not.toMatch(/<div\b/)
    const root = rootClasses(h)
    expect(root).toEqual(expect.arrayContaining(['w-14', 'h-[78px]', 'relative', 'overflow-hidden', 'rounded-[9px]', 'border']))
    expect(root.filter((c) => c.startsWith('rounded-'))).toEqual(['rounded-[9px]'])
    expect(h).not.toMatch(/class="[^"]*glow-/)
    expect(h).not.toContain('<h3')
    expect(h).not.toContain('<button')
    expect(h).not.toContain('lucide-swords')
    expect(h).toContain('border-color:var(--color-rarity-l)')
    expect(h).toMatch(/<img [^>]*alt=""[^>]*crossorigin="anonymous"/)
    expect(html(<Card card={{ ...chat, nsfw_image: true }} size="mini" />)).toContain(`aria-label="${brand.name}"`)
  })
})

describe('Dos de carte et paquet (marque configurée, aucun monogramme)', () => {
  test('CardBack : role=img « Carte encore cachée », préfixe et reste de la marque, toutes les tailles', () => {
    for (const size of ['mini', 'grid', 'vedette', 'lg'] as const) {
      const h = html(<CardBack size={size} />)
      expect(h, size).toMatch(/^<div class="[^"]*" role="img" aria-label="Carte encore cachée"/)
      expect(textOf(h), size).toBe(`${brand.prefix ?? ''}${brand.rest}`)
    }
    expect(rootClasses(html(<CardBack size="mini" />))).toEqual(expect.arrayContaining(['w-14', 'h-[78px]', 'rounded-[9px]']))
    expect(rootClasses(html(<CardBack size="vedette" />))).toEqual(expect.arrayContaining(['w-[196px]', 'h-[286px]', 'rounded-2xl']))
  })

  test('PackArt : SVG caché aux lecteurs, marque configurée, aucun nombre de cartes en dur, ids propres à chaque paquet', () => {
    const h = html(<PackArt />)
    expect(h).toMatch(/^<svg [^>]*aria-hidden="true"/)
    expect(textOf(h)).toBe(`${brand.prefix ?? ''}${brand.rest}`)
    // Safari ne l'étend pas au tspan du préfixe : « Wiki » se décale de « Cartes ».
    expect(h).not.toContain('dominant-baseline')
    const ids = html(<><PackArt /><PackArt size="sm" /></>).match(/<clipPath id="([^"]+)"/g) ?? []
    expect(new Set(ids).size).toBe(2)
  })
})
