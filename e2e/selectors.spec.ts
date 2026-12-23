import { randomUUID } from 'node:crypto'
import {
  balance, befriend, expect, giveCopies, hydrated, imageCopy, makeCard, makePlayer, MIN_TARGET, noSideScroll, proposeTrade, sellCopy, sql, test,
  tradeAction,
} from './fixtures'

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

const sides = (els: Element[]) => els.map((e) => Math.min(e.getBoundingClientRect().width, e.getBoundingClientRect().height))
// En-tête de la coquille (app/(game)/layout.tsx:18) : un <header> d'en-tête de page dans main (maquettes) n'est pas visé.
const SHELL_HEADER = 'header:not(main header)'
// Raretés [code, suffixe css] dans l'ordre d'affichage L…C, figées ici (components/ui/RarityChips.test.tsx:11-12, lib/rarity.ts:2-9) :
// un réordonnancement de lib/rarity.ts fait rougir le filet.
const RARITIES = [['L', 'l'], ['UR', 'ur'], ['SR', 'sr'], ['R', 'r'], ['PC', 'pc'], ['C', 'c']] as const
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
    // e2e/shell.spec.ts:38-40 (R§6.3) : c'est main qui défile, pas body.
    await expect(page.locator('body > div.flex.h-dvh')).toHaveCount(1)
    await expect(page.locator('nav[aria-label="Navigation principale"].hidden.w-64.md\\:flex')).toBeVisible()
    await expect(page.locator('body > div.flex.h-dvh main.min-h-0.flex-1.overflow-y-auto')).toBeVisible()
    // Compte brut, sans filtre (e2e/admin.spec.ts:53, règle 2).
    await expect(page.locator('nav.hidden a')).toHaveCount(13)
    const links = await page.locator('nav.hidden a').evaluateAll((as) =>
      as.map((a) => [a.getAttribute('href'), a.querySelector('svg')?.classList[1], a.textContent?.replace(/\s+/g, ' ').trim()].join(' ')))
    expect(links.sort()).toEqual(NAV.map(([href, icon, label]) => `${href} lucide-${icon} ${label}`).sort())
    // e2e/shell.spec.ts:31, :37.
    const current = page.locator('nav.hidden a[aria-current="page"]')
    await expect(current).toHaveAttribute('href', '/pulls')
    await expect(current).toContainClass('bg-[var(--color-accent)]/10 text-[var(--color-accent)]')
    // Logo : une seule occurrence dans le DOM (e2e/shell.spec.ts:42).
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
    // « Fermer » nu : seulement dans la modale de carte (règle 3 ; e2e/shell.spec.ts:117).
    await expect(page.locator('[aria-label="Fermer"]')).toHaveCount(0)
  })
})

test.describe('coquille téléphone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('390 px : barre basse et cibles de 44 px ; 360 px : aucun défilement horizontal', async ({ page, login }) => {
    kept(await login())
    await page.goto('/pulls')
    // e2e/shell.spec.ts:81-83.
    await expect(page.locator('nav[aria-label="Navigation principale"].md\\:hidden.order-last')).toContainClass('pb-[calc(6px+env(safe-area-inset-bottom,0px))]')
    // Solde lu (texte final) : les cibles ont leur taille définitive (e2e/pulls.spec.ts:631).
    await expect(balance(page)).toHaveText(/wikibidou/)
    // e2e/shell.spec.ts:88-91 (D§8.6), cibles visibles seulement.
    const targets = page.locator(`${SHELL_HEADER} a, ${SHELL_HEADER} button, nav.order-last a, nav.order-last button`).filter({ visible: true })
    const all = await targets.evaluateAll(sides)
    expect(all.length).toBeGreaterThan(0)
    expect(Math.min(...all)).toBeGreaterThanOrEqual(MIN_TARGET)
    await page.setViewportSize({ width: 360, height: 800 })
    // Page et main (e2e/marketplace.spec.ts:103), plus l'en-tête de la coquille (règle 13 du plan).
    await noSideScroll(page, SHELL_HEADER)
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

  test('/collection, une copie de chaque rareté : racine, enfants dans l\'ordre, badge, stats, voile L, bouton du titre dans h3', async ({ page, login }) => {
    const me = kept(await login())
    for (const [code] of RARITIES) giveCopies(me, code)
    await page.goto('/collection')
    // Tuiles de la grille (e2e/collection.spec.ts:16-17).
    const tiles = page.locator(`${GRID} > div.relative.isolate.group`)
    await expect(tiles).toHaveCount(RARITIES.length)
    for (const [code, css] of RARITIES) {
      const card = tiles.locator(`> div.glow-${css}`)
      await expect(card, code).toHaveCount(1)
      await expect(card).toContainClass(ROOT)
      const kids = await card.evaluate((el) => [...el.children].map((c) => [...c.classList]))
      children(css).forEach((cls, i) => expect(kids[i], `${code}, enfant ${i + 1}`).toEqual(expect.arrayContaining(cls)))
      // Badge : texte et style inline d'origine (Card.test.tsx:45-48 ; sérialisé sans espace au rendu serveur, avec au rendu client).
      const badge = card.locator(':scope > div.absolute.top-2.left-2')
      await expect(badge).toHaveText(code)
      await expect(badge).toHaveAttribute('style', new RegExp(`^background-color: ?var\\(--color-rarity-${css}\\); ?color: ?rgb\\(13, ?17, ?23\\); ?`
        + `box-shadow: ?0 0 10px var\\(--color-rarity-${css}\\)99;?$`))
      // Stats : svg.lucide-* puis span.font-bold en frère direct, lu par nextElementSibling (Card.test.tsx:87-92).
      for (const [icon, color] of [['swords', 'text-red-800'], ['shield', 'text-blue-800']])
        await expect(card.locator(`svg.lucide-${icon}.${color} + span.font-bold`), `${code}, ${icon}`).toHaveText(/^\d[\d\u202f]*$/)
      // Voile .legendary-shimmer-sheen pour une L seulement (Card.test.tsx:27, :30).
      await expect(card.locator(':scope > div.absolute.inset-0.z-40 > div.legendary-shimmer-sheen[aria-hidden="true"]'), code)
        .toHaveCount(code === 'L' ? 1 : 0)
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
    // e2e/a11y.spec.ts:355-363, par les aides partagées (e2e/fixtures.ts : makeCard, sellCopy).
    const seller = player({ humanVerified: true })
    const t = `Zz filet e2e ${randomUUID().slice(-12)}`
    const card = makeCard(t, 'SR')
    trash.cards.push(card)
    const id = sellCopy(seller, card, 100)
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
    // Texte rendu, tel que le lit une extension (innerText, sans normalisation des espaces ni des sauts de ligne).
    expect(await tile.locator('a p.truncate').innerText()).toBe(`Vendu par ${seller.username}`)
  })

  test('id #marketplace-auction-<id> unique dans tout le document, page gardée par Activity comprise : Parcourir, « Mes ventes », /collection, retour', async ({ page, login }) => {
    const me = kept(await login({ humanVerified: true }))
    const t = `Zz filet e2e ${randomUUID().slice(-12)}`
    const card = makeCard(t, 'SR')
    trash.cards.push(card)
    // Sans filtre de visibilité : une extension lit aussi les tuiles d'une page cachée.
    const tile = page.locator(`[id="marketplace-auction-${sellCopy(me, card, 100)}"]`)
    const shown = tile.filter({ visible: true })
    await page.goto('/marketplace')
    await page.getByRole('searchbox', { name: 'Rechercher une enchère' }).fill(t)
    await page.getByRole('searchbox', { name: 'Rechercher une enchère' }).press('Enter')
    await expect(shown).toHaveCount(1)
    await expect(tile).toHaveCount(1)
    await page.getByRole('tab', { name: /^Mes ventes/ }).click()
    await expect(page.getByRole('tab', { name: /^Mes ventes/ })).toHaveAttribute('aria-selected', 'true')
    await expect(shown).toHaveCount(1)
    await expect(tile).toHaveCount(1)
    const nav = page.locator('nav.hidden a[href="/collection"]')
    await hydrated(nav)
    await nav.click()
    await expect(page).toHaveURL('/collection')
    // Cachée mais présente : la page du marché est bien gardée, pas rechargée.
    await expect(shown).toHaveCount(0)
    await expect(tile).toHaveCount(1)
    await page.locator('nav.hidden a[href="/marketplace"]').click()
    await expect(page).toHaveURL('/marketplace')
    await expect(shown).toHaveCount(1)
    await expect(tile).toHaveCount(1)
  })

  test('offres d\'échange : bouton nommé avec time[datetime], flèche, puces de rareté, couleur de chaque statut ; onglet actif', async ({ page, login }) => {
    const me = kept(await login({ balance: 1000 }))
    const other = player({ balance: 1000 })
    befriend(me, other)
    const mine = giveCopies(me, 'PC', 3)
    const theirs = giveCopies(other, 'C', 4)
    // wm.create_trade et wm.trade_action (e2e/fixtures.ts, partagées avec e2e/trades.spec.ts ; contre-offre : trades.spec.ts:381-382).
    proposeTrade(other, me, [theirs[0]])
    tradeAction(me, proposeTrade(other, me, [theirs[1]]), 'decline')
    tradeAction(me, proposeTrade(me, other, [mine[0]]), 'cancel')
    tradeAction(me, proposeTrade(other, me, [theirs[2]]), 'accept')
    const parent = proposeTrade(other, me, [theirs[3], mine[1]])
    proposeTrade(me, other, [mine[1], theirs[3]], { parent })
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
    const [src, shown] = sql(`select k.image_url, k.wikipedia_title from public.user_cards uc join public.cards k on k.id = uc.card_id
where uc.id = :'copy'`, { copy }).split('|')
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
    // e2e/social-journey.spec.ts:137-139 : l'avatar, seul enfant img d'un cadre du profil (components/ui/Avatar.tsx), et la vitrine.
    await page.goto(`/profile/${encodeURIComponent(owner.username)}`)
    await page.locator('main [data-ready]').waitFor()
    await expect(page.locator('main .card-frame > img')).toHaveAttribute('src', src)
    await expect(page.getByRole('tab', { name: 'Vitrine' })).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('tabpanel').getByRole('button', { name: shown, exact: true })).toBeVisible()
  })

  test('sans session : ids de /signup et de /login', async ({ page }) => {
    // e2e/auth.spec.ts:39-42 ; app/(public)/(site)/login/login-form.tsx.
    await page.goto('/signup')
    for (const id of ['#username', '#email', '#password']) await expect(page.locator(`form#signup-form ${id}`)).toHaveCount(1)
    await page.goto('/login')
    for (const id of ['#email', '#password']) await expect(page.locator(id)).toHaveCount(1)
  })

  test('accueil sans session : tapis .wm-belt-card, un seul h1, logo vers /pulls sans h1', async ({ page }) => {
    // Tapis de cartes de l'original (A/contraintes.md:101), absent avant la Task 17 ; logo public (R§6.2) : a[href=/pulls], sans h1.
    await page.goto('/')
    await expect(page.locator('.wm-belt-card').first()).toBeAttached()
    await expect(page.locator('h1')).toHaveCount(1)
    await expect(page.getByRole('banner').locator('a[href="/pulls"]')).toHaveCount(1)
    await expect(page.getByRole('banner').locator('a[href="/pulls"] h1')).toHaveCount(0)
  })
})

test.describe('grilles et bandeaux', () => {
  test('/global-collection : 50 cartes sans enveloppe, h3 partout, bandeau, pastille ami, souhaits, pastilles de rareté, recherche active', async ({ page, login }) => {
    const me = kept(await login())
    // Un ami possède la première carte de la page 0 (e2e/global-collection.spec.ts:93-96), copie posée par wm.grant_copy (1200_wm_packs.sql:78).
    const friend = player()
    befriend(me, friend)
    sql(`select from wm.grant_copy(:'uid', (wm.cards_page_shared() -> 'cards' -> 0 ->> 'id')::uuid, false)`, { uid: friend.uid })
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
    await expect(chips).toHaveText(RARITIES.map(([code]) => code))
    for (const [i, [, css]] of RARITIES.entries()) await expect(chips.nth(i)).toHaveAttribute('style', new RegExp(`background-color: ?var\\(--color-rarity-${css}\\)30`))
    await chips.first().click()
    await expect(chips.first()).not.toContainClass('opacity-80')
    await expect(chips.nth(1)).toContainClass('opacity-80')
    // Recherche : texte exact, espace normale avant « : » (liste blanche V11 ; e2e/global-collection.spec.ts:57-60). Une regex lit le texte
    // brut, une chaîne le texte aux espaces normalisées (U+00A0 compris) : seule la regex rougit si la typographie V11 s'y applique.
    await page.getByRole('searchbox', { name: 'Rechercher une carte' }).fill('0002')
    await page.getByRole('searchbox', { name: 'Rechercher une carte' }).press('Enter')
    await expect(page.getByText(/^Recherche active : pas de décompte par rareté ni de total exact$/)).toBeVisible()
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
