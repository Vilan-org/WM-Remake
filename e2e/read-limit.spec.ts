import { randomUUID } from 'node:crypto'
import type { Locator, Page } from '@playwright/test'
import {
  befriend, expect, giveCopies, makeCard, makeGuild, makePlayer, proposeTrade, say, sellCopy, sql, test, tradeAction,
} from './fixtures'

// Limite de débit des lectures (lib/read-limit.ts, M8). Les écrans relus par lib/poll.ts : un 429 laisse l'affichage en place, et la lecture
// reprend seule, sans geste du joueur. L'interface n'atteint pas la limite ; une extension de navigateur, qui partage la réserve, le peut.
type User = { uid: string; username: string }
type Screen = { path: string; every: number; shown: Locator; change: () => unknown; after: Locator }

const trash = { uids: [] as string[], cards: [] as string[] }
test.afterEach(() => {
  sql(`delete from public.guilds where leader_id = any(string_to_array(:'uids', ',')::uuid[]);
delete from auth.users where id = any(string_to_array(:'uids', ',')::uuid[]);
delete from public.cards where id = any(string_to_array(:'cards', ',')::uuid[])`, { uids: trash.uids.join(','), cards: trash.cards.join(',') })
  trash.uids = []
  trash.cards = []
})

const main = (page: Page) => page.locator('main').filter({ visible: true })
const text = (page: Page, t: string | RegExp) => main(page).getByText(t)
const auction = (seller: User, t: string) => {
  const card = makeCard(t)
  trash.cards.push(card)
  return { card, id: sellCopy(seller, card) }
}
const battle = (a: User, b: User) => sql(`select wm.battle_create(:'a', :'b') ->> 'id'`, { a: a.uid, b: b.uid })

const SCREENS: Record<string, (page: Page, me: User, friend: User, third: User) => Screen> = {
  'le marché': (page, _me, friend, third) => {
    const t = `Zz limite e2e ${randomUUID().slice(-12)}`
    const { card } = auction(friend, t)
    const by = (u: User) => text(page, `Vendu par ${u.username}`)
    return { path: '/marketplace', every: 15_000, shown: by(friend), change: () => sellCopy(third, card), after: by(third) }
  },
  'une enchère': (page, _me, friend, third) => {
    const t = `Zz limite e2e ${randomUUID().slice(-12)}`
    const { id } = auction(friend, t)
    return {
      path: `/marketplace/${id}`, every: 10_000, shown: main(page).getByRole('spinbutton', { name: 'Montant de la mise' }),
      change: () => sql(`select from wm.place_bid(:'u', :'id', 77) \\g /dev/null`, { u: third.uid, id }), after: text(page, /^Mise actuelle/),
    }
  },
  'les échanges': (page, me, friend, third) => {
    befriend(me, third)
    proposeTrade(friend, me, giveCopies(friend, 'C', 1))
    return {
      path: '/trades', every: 20_000, shown: text(page, friend.username).first(),
      change: () => proposeTrade(third, me, giveCopies(third, 'C', 1)), after: page.getByRole('tabpanel').getByText(third.username).first(),
    }
  },
  'un échange': (page, me, friend) => {
    const id = proposeTrade(friend, me, giveCopies(friend, 'C', 1))
    return {
      path: `/trades/${id}`, every: 20_000, shown: text(page, 'En attente').first(), change: () => tradeAction(friend, id, 'cancel'),
      after: text(page, /^Annulé$/).first(),
    }
  },
  'les batailles': (page, me, friend, third) => {
    befriend(me, third)
    battle(friend, me)
    const panel = page.getByRole('tabpanel')
    return {
      path: '/battle', every: 15_000, shown: panel.getByText(friend.username).first(), change: () => battle(third, me),
      after: panel.getByText(third.username).first(),
    }
  },
  'une arène': (page, me, friend) => {
    const id = battle(me, friend)
    return {
      path: `/battle/${id}`, every: 3_000, shown: text(page, `En attente de la réponse de ${friend.username}.`),
      change: () => sql(`select from wm.battle_action(:'u', :'id', 'accept')`, { u: friend.uid, id }), after: text(page, /deck/i).first(),
    }
  },
  'un fil privé': (page, me, friend) => {
    say(friend, me, 'Avant la limite')
    return {
      path: `/dms?with=${friend.uid}`, every: 5_000, shown: main(page).getByRole('log').getByText('Avant la limite'),
      change: () => say(friend, me, 'Pendant la limite'), after: main(page).getByRole('log').getByText('Pendant la limite'),
    }
  },
  'le chat de guilde': (page, me, friend) => {
    const g = makeGuild(me)
    const post = (c: string) => sql(`insert into public.guild_chat_messages (guild_id, user_id, content) values (:'g', :'u', :'c')`, { g, u: friend.uid, c })
    post('Avant la limite')
    const log = main(page).getByRole('log')
    return {
      path: '/guild', every: 5_000, shown: log.getByText('Avant la limite'), change: () => post('Pendant la limite'),
      after: log.getByText('Pendant la limite'),
    }
  },
}

for (const [name, screen] of Object.entries(SCREENS)) {
  test(`429 sur toutes les lectures, ${name} : l'affichage reste, puis la relecture reprend seule`, async ({ page, login }) => {
    const me = await login({ balance: 1000, humanVerified: true })
    const [friend, third] = [1, 2].map(() => makePlayer({ balance: 1000, humanVerified: true }))
    trash.uids.push(me.uid, friend.uid, third.uid)
    if (name !== 'le chat de guilde') befriend(me, friend)
    const { path, every, shown, change, after } = screen(page, me, friend, third)
    await page.clock.install()
    // Rouvert au besoin : le marché sert une liste gardée 3 s au plus, elle peut dater d'avant l'enchère.
    await expect(async () => {
      await page.goto(path)
      await expect(shown).toBeVisible()
    }).toPass({ timeout: 20_000 })
    await expect(after).toHaveCount(0)

    let refused = 0
    const reads = (u: URL) => u.pathname.startsWith('/api/')
    const slow = 'Le site demande de ralentir'
    await page.route(reads, (r) => {
      if (r.request().method() !== 'GET') return r.fallback()
      refused++
      return r.fulfill({ status: 429, headers: { 'Retry-After': '1' }, json: { error: slow, message: slow, retry_after: 1 } })
    })
    change()
    // L'horloge avance jusqu'à la relecture : une lecture encore en vol n'a pas armé la suivante (lib/poll.ts).
    const reread = (seen: () => number | Promise<number>) => expect.poll(async () => {
      await page.clock.runFor(every)
      return seen()
    }, { timeout: 10_000 })
    for (const n of [1, 2]) await reread(() => refused).toBeGreaterThanOrEqual(n)
    await expect(shown).toBeVisible()
    await expect(after).toHaveCount(0)
    await expect(main(page).getByRole('alert')).toHaveCount(0)
    await expect(main(page).getByRole('button', { name: 'Réessayer' })).toHaveCount(0)

    // La limite passée : le polling seul (aucun retour d'onglet, aucun clic). Répété : le marché sert une liste gardée 3 s au plus.
    await page.unroute(reads)
    await reread(() => after.count()).toBeGreaterThan(0)
  })
}
