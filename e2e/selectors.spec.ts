import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { RARITY } from '../lib/rarity.ts'
import { befriend, expect, giveCopies, imageCopy, makePlayer, sql, test } from './fixtures'

// Filet du contrat DOM (M6c, Task 1) : ce que lisent les extensions tierces des joueurs (R§6.3, R§6.4, R§6.5, R§6.8, D§8.5), vert sur
// f183c66 avant toute refonte et rejoué après chaque tâche. Chaque valeur est recopiée d'un test ou d'un porteur existant (fichier:ligne
// en commentaire). Les formes que la refonte change exprès (ordre des liens E1, boutons de la révélation E19) sont lues par ensemble ou
// par leur nom seulement ; une classe en plus ou un enfant ajouté en fin passe, une classe retirée ou un nœud déplacé non.

// Les workers partagent la base du banc : chaque test a ses joueurs et ses cartes, supprimés à la fin (auth.users d'abord : copies,
// échanges, enchères, amitiés, étiquettes et vitrine suivent en cascade ; la carte ensuite, clé sans cascade).
const trash = { uids: [] as string[], cards: [] as string[] }
test.afterEach(() => {
  sql(`delete from auth.users where id = any(string_to_array(:'uids', ',')::uuid[]);
delete from public.cards where id = any(string_to_array(:'cards', ',')::uuid[])`, { uids: trash.uids.splice(0).join(','), cards: trash.cards.splice(0).join(',') })
})
type User = ReturnType<typeof makePlayer>
const player = (opts?: Parameters<typeof makePlayer>[0]): User => {
  const u = makePlayer(opts)
  trash.uids.push(u.uid)
  return u
}
const kept = (u: User): User => (trash.uids.push(u.uid), u)

// Cible tactile de 44 px à 0,01 près (e2e/battle.spec.ts:8-9).
const MIN_TARGET = 44 - 0.01
const sides = (els: Element[]) => els.map((e) => Math.min(e.getBoundingClientRect().width, e.getBoundingClientRect().height))
// Aucun défilement horizontal, ni de la page ni de main (e2e/marketplace.spec.ts:104-106), ni de l'en-tête (règle 13 du plan).
async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  for (const el of ['main', 'header']) expect(await page.locator(el).evaluate((e) => e.scrollWidth <= e.clientWidth), el).toBe(true)
}
const PLACEHOLDER = 'input[placeholder="Rechercher par titre ou catégorie..."]'
// Grille R§2.2 (collection-client.tsx:337, global-client.tsx:239, market-client.tsx:250).
const GRID = 'main div.flex.flex-wrap.justify-center.gap-3'

test.describe('coquille', () => {
  // [href, icône lucide, libellé] : e2e/shell.spec.ts:4-18 (components/shell/nav.ts). Comparés par ensemble : l'ordre change en E1.
  const NAV = [
    ['/pulls', 'puzzle', 'Paquets'], ['/collection', 'book-open', 'Collection'], ['/trades', 'handshake', 'Échanges'],
    ['/marketplace', 'gavel', 'Marché'], ['/profile', 'user', 'Profil'], ['/global-collection', 'globe', 'Toutes les cartes'],
    ['/guild', 'castle', 'Guilde'], ['/friends', 'users', 'Amis'], ['/dms', 'message-circle', 'Messages'], ['/battle', 'swords', 'Bataille'],
    ['/achievements', 'trophy', 'Succès'], ['/leaderboard', 'medal', 'Classement'], ['/settings', 'settings', 'Paramètres'],
  ] as const
  test.use({ viewport: { width: 1280, height: 800 } })

  test('bureau, /pulls : racine, barre latérale de 13 liens, main, logo, cloche, solde, pied dans main', async ({ page, login }) => {
    kept(await login())
    await page.goto('/pulls')
    // e2e/shell.spec.ts:32-34 (R§6.3) : c'est main qui défile, pas body.
    await expect(page.locator('body > div.flex.h-dvh')).toHaveCount(1)
    await expect(page.locator('nav[aria-label="Navigation principale"].hidden.w-64.md\\:flex')).toBeVisible()
    await expect(page.locator('body > div.flex.h-dvh main.min-h-0.flex-1.overflow-y-auto')).toBeVisible()
    // Compte brut, sans filtre (e2e/admin.spec.ts:53, règle 2).
    await expect(page.locator('nav.hidden a')).toHaveCount(13)
    const links = await page.locator('nav.hidden a').evaluateAll((as) =>
      as.map((a) => [a.getAttribute('href'), a.querySelector('svg')?.classList[1], a.textContent?.replace(/\s+/g, ' ').trim()].join(' ')))
    expect(links.sort()).toEqual(NAV.map(([href, icon, label]) => `${href} lucide-${icon} ${label}`).sort())
    // e2e/shell.spec.ts:25, :31.
    const current = page.locator('nav.hidden a[aria-current="page"]')
    await expect(current).toHaveAttribute('href', '/pulls')
    await expect(current).toContainClass('bg-[var(--color-accent)]/10 text-[var(--color-accent)]')
    // Logo : une seule occurrence dans le DOM (e2e/shell.spec.ts:36).
    await expect(page.locator('a[href="/pulls"] > h1')).toHaveCount(1)
    // Cloche unique, classes préfixées (components/shell/Bell.test.tsx:10, e2e/a11y.spec.ts:201-202).
    const bell = page.locator('button[type="button"][aria-label="Notifications"]')
    await expect(bell).toHaveCount(1)
    await expect(bell).toHaveAttribute('class', /^relative p-2 rounded-xl /)
    // Solde : un seul visible par largeur (J1 ; components/shell/Balance.tsx, e2e/pulls.spec.ts:631).
    await expect(page.locator('button[type="button"][aria-haspopup="dialog"][title="Ouvrir la boutique"]').filter({ visible: true })).toHaveCount(1)
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr')
    // Pied de page dans main, jamais dans un nav (e2e/credits.spec.ts:21-27).
    for (const href of ['/credits', '/terms', '/rules', '/privacy']) await expect(page.locator(`main footer a[href="${href}"]`)).toHaveCount(1)
    await expect(page.locator('nav a[href="/credits"]')).toHaveCount(0)
    // « Fermer » nu : seulement dans la modale de carte (règle 3 ; e2e/shell.spec.ts:77).
    await expect(page.locator('[aria-label="Fermer"]')).toHaveCount(0)
  })
})

test.describe('coquille téléphone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('390 px : barre basse et cibles de 44 px ; 360 px : aucun défilement horizontal', async ({ page, login }) => {
    kept(await login())
    await page.goto('/pulls')
    // e2e/shell.spec.ts:41-43.
    await expect(page.locator('nav[aria-label="Navigation principale"].md\\:hidden.order-last')).toContainClass('pb-[calc(6px+env(safe-area-inset-bottom,0px))]')
    // Solde lu (texte final) : les cibles ont leur taille définitive (e2e/pulls.spec.ts:631).
    await expect(page.locator('button[title="Ouvrir la boutique"]').filter({ visible: true })).toHaveText(/wikibidou/)
    // e2e/shell.spec.ts:47-50 (D§8.6), cibles visibles seulement.
    const targets = page.locator('header a, header button, nav.order-last a, nav.order-last button').filter({ visible: true })
    const all = await targets.evaluateAll(sides)
    expect(all.length).toBeGreaterThan(0)
    expect(Math.min(...all)).toBeGreaterThanOrEqual(MIN_TARGET)
    await page.setViewportSize({ width: 360, height: 800 })
    await noSideScroll(page)
  })
})

test.describe('carte', () => {
  // Racine et enfants de components/card/Card.tsx (Card.test.tsx:21-44) : taille grille, puis l'ordre fond, dégradé, zone image, badge,
  // favori (copie possédée), zone texte, voile L. Préfixe : un enfant ajouté en fin (Task 4) passe.
  const ROOT = 'w-[clamp(8.4rem,43vw,10rem)] h-[clamp(11.8rem,60vw,14rem)] relative rounded-2xl overflow-hidden cursor-pointer hover:z-10 '
    + 'transition-all duration-300 hover:scale-105 motion-reduce:hover:scale-100'
  const children = (css: string) => [
    `absolute inset-0 rarity-bg-${css}`,
    'absolute inset-0 bg-gradient-to-b from-black/10 via-transparent to-transparent pointer-events-none z-10',
    'absolute top-0 left-0 right-0 h-[45%] z-20 bg-black/20',
    'absolute top-2 left-2 px-2 py-0.5 rounded-md text-xs font-bold z-30',
    'absolute top-2 right-2 z-30 flex flex-col items-end gap-1',
    'absolute top-[45%] left-0 right-0 bottom-0 flex min-h-0 flex-col p-3 z-20',
    ...(css === 'l' ? ['absolute inset-0 z-40 overflow-hidden pointer-events-none'] : []),
  ].map((s) => s.split(' '))

  test('/collection, une copie de chaque rareté : racine, enfants dans l\'ordre, bouton du titre dans h3', async ({ page, login }) => {
    const me = kept(await login())
    for (const r of RARITY) giveCopies(me, r.code)
    await page.goto('/collection')
    // Tuiles de la grille (e2e/collection.spec.ts:16-17).
    const tiles = page.locator(`${GRID} > div.relative.isolate.group`)
    await expect(tiles).toHaveCount(RARITY.length)
    for (const r of RARITY) {
      const card = tiles.locator(`> div.glow-${r.css}`)
      await expect(card, r.code).toHaveCount(1)
      await expect(card).toContainClass(ROOT)
      const kids = await card.evaluate((el) => [...el.children].map((c) => [...c.classList]))
      children(r.css).forEach((cls, i) => expect(kids[i], `${r.code}, enfant ${i + 1}`).toEqual(expect.arrayContaining(cls)))
      // h3 > button[aria-label=titre] (Card.test.tsx:105-107).
      const title = (await card.locator('h3').textContent())!
      await expect(card.locator('h3').getByRole('button', { name: title, exact: true })).toHaveCount(1)
    }
  })
})

test.describe('modale de carte', () => {
  test('role=dialog aria-modal, « Vue de la carte », un seul « Fermer », favori, étiquettes, mise de départ, « Défausser »', async ({ page, login }) => {
    const me = kept(await login())
    const [copy] = giveCopies(me, 'R')
    // Une étiquette posée (R§6.8 : « Retirer l'étiquette X », components/card/TagPicker.tsx:123).
    sql(`with t as (insert into public.tags (user_id, name) values (:'uid', 'filet') returning id)
insert into public.user_card_tags (user_card_id, tag_id) select :'copy', id from t`, { uid: me.uid, copy })
    await page.goto('/collection')
    const card = page.locator(`${GRID} div[class*="glow-"]`)
    const title = (await card.locator('h3').textContent())!
    await card.locator('h3').getByRole('button', { name: title, exact: true }).click()
    // components/card/CardModal.tsx:241-277 (R§6.5).
    const dialog = page.getByRole('dialog', { name: title })
    await expect(dialog).toHaveAttribute('aria-modal', 'true')
    await expect(dialog.locator('[role=tablist][aria-label="Vue de la carte"]')).toHaveCount(1)
    await expect(dialog.locator('[aria-label="Fermer"]')).toHaveCount(1)
    await expect(page.locator('[aria-label="Fermer"]')).toHaveCount(1)
    // Chaînes de R§6.8 (liste blanche V11) : favori, étiquettes (TagPicker.tsx:123, :145).
    await expect(dialog.locator('button[aria-label="Ajouter aux favoris"], button[aria-label="Retirer des favoris"]')).toHaveCount(1)
    await expect(dialog.locator('[aria-label="Retirer l\'étiquette filet"]')).toHaveCount(1)
    await expect(dialog.locator('input[placeholder="Ajouter une étiquette…"]')).toHaveCount(1)
    // e2e/collection.spec.ts:162 : le nom porte aussi « +1 ».
    await expect(dialog.getByRole('button', { name: /^Défausser/ })).toBeVisible()
    await dialog.getByRole('button', { name: 'Mettre aux enchères' }).click()
    // components/card/SellBox.tsx:121.
    await expect(dialog.locator('input[aria-label="Mise de départ"]')).toBeVisible()
  })
})

test.describe('révélation', () => {
  test('/pulls : barre de 10, Pro du jour, scène, compteur et annonce, commandes nommées, récapitulatif', async ({ page, login }) => {
    // Non Pro : un tirage Pro hors de e2e/pulls.spec.ts tomberait sur sa surcharge des poids (pulls.spec.ts:19-21).
    kept(await login({ humanVerified: true }))
    await page.goto('/pulls')
    // e2e/pulls.spec.ts:54, :57.
    await expect(page.locator('[data-stock-bar] > *')).toHaveCount(10)
    await expect(page.getByRole('region', { name: 'Paquet PRO du jour' })).toBeVisible()
    await page.getByRole('button', { name: 'Ouvrir', exact: true }).click()
    // Compteur visible, texte exact (e2e/pulls.spec.ts:7-8 ; R§6.8).
    const counter = (n: number) => page.getByText(`Carte ${n} / 5`, { exact: true })
    await expect(counter(1)).toBeVisible()
    await expect(page.locator('div.animate-card-flip.relative.touch-none.cursor-grab')).toBeVisible()
    // Annonce aria-live (components/packs/PackOpening.tsx:230, e2e/pulls.spec.ts:86) : espace normale avant « : » (liste blanche V11).
    await expect(page.locator('main [aria-live="polite"]').filter({ hasText: /^Carte 1 \/ 5 : .+, / })).toHaveCount(1)
    // Par leur nom seulement : les boutons changent de forme à l'E19 (V10).
    for (const name of ['Carte précédente', 'Carte suivante', 'Aller à la carte 1']) await expect(page.getByRole('button', { name, exact: true })).toHaveCount(1)
    for (let n = 2; n <= 5; n++) {
      await page.getByRole('button', { name: 'Carte suivante', exact: true }).click()
      await expect(counter(n)).toBeVisible()
    }
    await page.getByRole('button', { name: 'Continuer', exact: true }).click()
    // e2e/pulls.spec.ts:89-93.
    const recap = page.getByRole('region', { name: 'Récapitulatif' })
    await expect(recap.locator('div[class*="glow-"]')).toHaveCount(5)
    await expect(recap.getByRole('button', { name: 'Retour aux paquets' })).toBeVisible()
  })
})

test.describe('R§6.8', () => {
  test('vente posée par sql : tuile #marketplace-auction-<id> de la grille, échéance et vendeur ; onglet actif', async ({ page, login }) => {
    kept(await login())
    // e2e/a11y.spec.ts:355-363.
    const seller = player({ humanVerified: true })
    const t = `Zz filet e2e ${randomUUID().slice(-12)}`
    const card = sql(`insert into public.cards (wikipedia_title, wikipedia_url, rarity, atk, def, category, summary)
values (:'t', 'https://fr.wikipedia.org/wiki/' || replace(:'t', ' ', '_'), 'SR', 100, 100, 'Essai', 'Résumé') returning id`, { t })
    trash.cards.push(card)
    const id = sql(`select from wm.grant_copy(:'s', :'card', false) \\g /dev/null
select wm.create_auction(:'s', :'card', 100, 60) ->> 'id'`, { s: seller.uid, card })
    await page.goto('/marketplace')
    // Onglet actif du marché (e2e/marketplace.spec.ts:11).
    await expect(page.locator('main [role=tab][aria-selected="true"]')).toContainClass('border-b-2 border-amber-500 text-amber-600')
    await page.getByRole('searchbox', { name: 'Rechercher une enchère' }).fill(t)
    await page.getByRole('searchbox', { name: 'Rechercher une enchère' }).press('Enter')
    // e2e/marketplace.spec.ts:137-139, components/market/AuctionTile.tsx:33 ; grille sans enveloppe (market-client.tsx:250).
    const tile = page.locator(`${GRID} > div[id="marketplace-auction-${id}"]`).filter({ visible: true })
    await expect(tile).toHaveCount(1)
    await expect(tile.locator(':scope > a.card-frame.block.p-3')).toHaveAttribute('href', `/marketplace/${id}`)
    await expect(tile.locator('a time[datetime].text-amber-600.tabular-nums')).toHaveCount(1)
    await expect(tile.locator('a p.truncate')).toHaveText(`Vendu par ${seller.username}`)
  })

  test('offres d\'échange : bouton nommé avec time[datetime], flèche, puces de rareté, couleur de chaque statut ; onglet actif', async ({ page, login }) => {
    const me = kept(await login({ balance: 1000 }))
    const other = player({ balance: 1000 })
    befriend(me, other)
    const mine = giveCopies(me, 'PC', 3)
    const theirs = giveCopies(other, 'C', 4)
    // wm.create_trade et wm.trade_action, comme e2e/trades.spec.ts:29-36 (contre-offre : :389-391).
    const propose = (from: User, to: User, copies: string[], parent = '') =>
      sql(`select wm.create_trade(:'a', :'b', (select jsonb_agg(jsonb_build_object('user_card_id', id, 'card_id', card_id, 'offered_by', user_id) order by id)
from public.user_cards where id = any(string_to_array(:'copies', ',')::uuid[])), 0, 0, nullif(:'parent', '')::uuid) ->> 'id'`,
      { a: from.uid, b: to.uid, copies: copies.join(','), parent })
    const act = (by: User, trade: string, action: string) => sql(`select wm.trade_action(:'u', :'t', :'a')`, { u: by.uid, t: trade, a: action })
    propose(other, me, [theirs[0]])
    act(me, propose(other, me, [theirs[1]]), 'decline')
    act(me, propose(me, other, [mine[0]]), 'cancel')
    act(me, propose(other, me, [theirs[2]]), 'accept')
    const parent = propose(other, me, [theirs[3], mine[1]])
    propose(me, other, [mine[1], theirs[3]], parent)
    await page.goto('/trades')
    await page.locator('main [data-ready]').waitFor()
    // Onglet actif des échanges (e2e/trades.spec.ts:76, :85).
    const panel = page.getByRole('tabpanel')
    await expect(page.locator('main [role=tab][aria-selected="true"]')).toContainClass('border-b-2 border-[var(--color-accent)] text-[var(--color-accent)]')
    // Offre reçue (« Reçues ») : components/trades/TradeCard.tsx:33-38, e2e/trades.spec.ts:89-100.
    const offer = panel.locator('button[aria-label="Voir le détail de l\'échange"]')
    await expect(offer).toHaveCount(1)
    await expect(offer.locator('time[datetime]')).toHaveCount(1)
    await expect(offer.locator('svg.lucide-arrow-left-right')).toHaveCount(1)
    await expect(offer.locator('.text-amber-600')).toHaveText('· En attente')
    // Puce span[title] au fond inline de sa rareté (components/trades/ItemChips.tsx:13).
    await expect(offer.locator('span[title]')).toHaveAttribute('style', /background-color: ?var\(--color-rarity-c\)22/)
    // Couleur de chaque statut (components/trades/TradeCard.test.tsx:30-31, e2e/trades.spec.ts:128-129, :144).
    await page.getByRole('tab', { name: 'Historique' }).click()
    await expect(panel.locator('button[aria-label="Voir le détail de l\'échange"]')).toHaveCount(4)
    for (const [cls, text] of [['.text-red-400', 'Refusé'], ['.text-green-400', 'Accepté'], ['.text-sky-400', 'Contre-offre'],
      ['.text-\\[var\\(--color-foreground\\)\\]\\/60', 'Annulé']]) await expect(panel.locator(cls)).toHaveText(`· ${text}`)
  })

  test('placeholder de recherche sur /collection seulement ; #friend-list-search ; « Sons » ; vitrine et avatar d\'un profil', async ({ page, login }) => {
    const me = kept(await login())
    giveCopies(me, 'C')
    const owner = player()
    befriend(me, owner)
    // Vitrine et avatar posés par sql (e2e/profile.spec.ts:36-37, :1009-1010).
    const copy = imageCopy(owner)
    sql(`insert into public.showcase (user_id, position, user_card_id) values (:'uid', 0, :'copy');
update public.profiles p set avatar_user_card_id = uc.id, avatar_url = k.image_url
from public.user_cards uc join public.cards k on k.id = uc.card_id where uc.id = :'copy' and p.id = :'uid'`, { uid: owner.uid, copy })
    // Un placeholder seulement sur /collection (règle 9 ; components/collection/CollectionToolbar.tsx:37). Chaque page attend sa lecture.
    await page.goto('/collection')
    await expect(page.locator(`${GRID} div[class*="glow-"]`)).toHaveCount(1)
    await expect(page.locator(PLACEHOLDER)).toHaveCount(1)
    for (const [path, ready] of [['/global-collection', `${GRID} > div[class*="glow-"] >> nth=49`], ['/battle', 'main [data-ready]'],
      [`/trades/new?with=${owner.uid}`, 'main [data-ready]'], ['/marketplace', 'main [role=tablist]'], ['/profile', 'main [data-ready]']]) {
      await page.goto(path)
      await page.locator(ready).first().waitFor()
      await expect(page.locator(PLACEHOLDER), path).toHaveCount(0)
    }
    // e2e/friends.spec.ts:80.
    await page.goto('/friends')
    await page.locator('main [data-ready]').waitFor()
    await expect(page.locator('#friend-list-search')).toHaveCount(1)
    // e2e/a11y.spec.ts:36, :650.
    await page.goto('/settings')
    await expect(page.locator('input[name="sounds"]')).toBeVisible()
    // e2e/social-journey.spec.ts:137 (avatar dans le cadre du profil, components/ui/Avatar.tsx).
    await page.goto(`/profile/${encodeURIComponent(owner.username)}`)
    await page.locator('main [data-ready]').waitFor()
    await expect(page.locator('main .card-frame > img').first()).toBeVisible()
  })

  test('sans session : ids de /signup et de /login', async ({ page }) => {
    // e2e/auth.spec.ts:39-42 ; app/(public)/login/login-form.tsx:46-47.
    await page.goto('/signup')
    for (const id of ['#username', '#email', '#password']) await expect(page.locator(`form#signup-form ${id}`)).toHaveCount(1)
    await page.goto('/login')
    for (const id of ['#email', '#password']) await expect(page.locator(id)).toHaveCount(1)
  })
})

test.describe('grilles et bandeaux', () => {
  test('/global-collection : 50 cartes sans enveloppe, h3 partout, bandeau, pastille ami, souhaits, pastilles de rareté, recherche active', async ({ page, login }) => {
    const me = kept(await login())
    // Un ami possède la première carte de la page 0 (e2e/global-collection.spec.ts:93-96).
    const friend = player()
    befriend(me, friend)
    sql(`insert into public.user_cards (user_id, card_id, snapshot_title, snapshot_rarity, snapshot_category, snapshot_atk, snapshot_def)
select :'uid', id, wikipedia_title, rarity, category, atk, def from public.cards where id = (wm.cards_page_shared() -> 'cards' -> 0 ->> 'id')::uuid`,
    { uid: friend.uid })
    await page.goto('/global-collection')
    // e2e/global-collection.spec.ts:9-11, :35-40 : cartes en enfants directs de la grille, sans tuile ni favori.
    const cards = page.locator(`${GRID} > div[class*="glow-"]`)
    await expect(cards).toHaveCount(50)
    await expect(page.locator(`${GRID} div.relative.isolate.group`)).toHaveCount(0)
    await expect(page.locator(`${GRID} div.absolute.top-2.right-2`)).toHaveCount(0)
    // div[class*="glow-"] porte toujours un h3 (R§6.4, docs/rea-recap.md:714).
    expect(await page.locator('div[class*="glow-"]:not(:has(h3))').count()).toBe(0)
    // Bandeau (e2e/global-collection.spec.ts:31-32) ; pastille ami (:102) ; bascule « Liste de souhaits » (:133-135).
    await expect(page.locator('main .card-frame').filter({ hasText: 'cartes au total' })).toBeVisible()
    await expect(cards.first().locator('span.rounded-full.bg-sky-300\\/65')).toHaveText(friend.username)
    await expect(page.getByRole('button', { name: 'Liste de souhaits', exact: true }).locator('svg')).toContainClass('lucide-bookmark')
    // Pastilles de rareté : ordre L…C, fond inline « …30 » (sérialisé sans espace au rendu serveur, avec au rendu client), les autres à 80 % dès qu'une est choisie (components/ui/RarityChips.test.tsx:9-21).
    const chips = page.locator('[role=group][aria-label="Filtrer par rareté"] button')
    await expect(chips).toHaveText(RARITY.map((r) => r.code))
    for (const [i, r] of RARITY.entries()) await expect(chips.nth(i)).toHaveAttribute('style', new RegExp(`background-color: ?var\\(--color-rarity-${r.css}\\)30`))
    await chips.first().click()
    await expect(chips.first()).not.toContainClass('opacity-80')
    await expect(chips.nth(1)).toContainClass('opacity-80')
    // Recherche : texte exact (liste blanche V11 ; e2e/global-collection.spec.ts:57-60).
    await page.getByRole('searchbox', { name: 'Rechercher une carte' }).fill('0002')
    await page.getByRole('searchbox', { name: 'Rechercher une carte' }).press('Enter')
    await expect(page.getByText('Recherche active : pas de décompte par rareté ni de total exact', { exact: true })).toBeVisible()
  })

  test('/collection : chaque enfant de la grille est une tuile qui porte sa carte ; « Trier les cartes »', async ({ page, login }) => {
    const me = kept(await login())
    giveCopies(me, 'C', 3)
    await page.goto('/collection')
    // collection-client.tsx:337, :342 ; e2e/collection.spec.ts:16-17, :68.
    await expect(page.locator(`${GRID} > *`)).toHaveCount(3)
    await expect(page.locator(`${GRID} > div.relative.isolate.group:has(> div[class*="glow-"])`)).toHaveCount(3)
    await expect(page.locator('select[aria-label="Trier les cartes"]')).toHaveCount(1)
  })

  test('404 : titre de document « Page introuvable », sans la marque', async ({ page, login }) => {
    kept(await login())
    await page.goto('/route-inexistante')
    // contract/spec/gate.ts:64 ; e2e/admin.spec.ts:24.
    await expect(page).toHaveTitle('Page introuvable')
    await expect(page.getByRole('heading', { name: 'Page introuvable' })).toBeVisible()
  })
})
