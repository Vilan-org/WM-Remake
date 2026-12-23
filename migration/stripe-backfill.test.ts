import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import type Stripe from 'stripe'
import { describe, expect, it } from 'vitest'
import { subscriptionEvent } from '../contract/stripe-events.ts'
import { lisClients, stripeBackfill } from './stripe-backfill.ts'

const [U1, U2] = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222']
const abonnement = (id: string, uid: string, customer: string, status: Stripe.Subscription.Status = 'active') =>
  subscriptionEvent({ id, uid, status, type: 'updated', created: 0, periodEnd: 1, customer }).data.object as Stripe.Subscription
type Evenement = { id: string; type: string; livemode: boolean; created: number; data: { object: Stripe.Subscription } }

// Base simulée : les joueurs et leur Pro, recalculé à chaque événement reçu. Les règles de la vraie : contract/migration.test.ts.
function banc(joueurs: Record<string, boolean>, clients: Record<string, string> = {}) {
  const recus: Evenement[] = []
  const de = (uid: string) => recus.map((e) => e.data.object).filter((sub) => sub.metadata.uid === uid)
  const reprend = (abonnements: Stripe.Subscription[], blanc = false) => stripeBackfill({
    subscriptions: (async function* () { yield* abonnements })(), uidOf: (client) => clients[client] ?? null, blanc,
    isPro: async (uid) => joueurs[uid] ?? null, enCours: async (uid) => de(uid).map((sub) => sub.id),
    async apply(e) {
      recus.push(e as Evenement)
      const { uid } = (e as Evenement).data.object.metadata
      joueurs[uid] = de(uid).some(({ status }) => ['active', 'trialing'].includes(status))
      return true
    },
  })
  return { recus, reprend }
}

describe('stripeBackfill', () => {
  it('un événement customer.subscription.updated par abonnement, daté de la lecture ; joueur de metadata.uid, sinon du fichier', async () => {
    const { recus, reprend } = banc({ [U1]: false, [U2]: false }, { cus_1: U2, cus_2: U2, cus_3: U2 })
    const debut = Math.floor(Date.now() / 1000)
    expect(await reprend([abonnement('sub_1', U1, 'cus_1'), abonnement('sub_2', '', 'cus_2'), abonnement('sub_3', 'abc', 'cus_3')]))
      .toEqual({ appliques: 3, changentPro: [U1, U2], perdentPro: [], ailleurs: [], nonApparies: [] })
    expect(recus.map((e) => [e.type, e.livemode, e.data.object.id, e.data.object.customer, e.data.object.metadata.uid])).toEqual([
      ['customer.subscription.updated', false, 'sub_1', 'cus_1', U1],
      ['customer.subscription.updated', false, 'sub_2', 'cus_2', U2],
      ['customer.subscription.updated', false, 'sub_3', 'cus_3', U2],
    ])
    for (const { created } of recus) expect(created).toBeGreaterThanOrEqual(debut)
  })

  it('identifiants : les mêmes à la relance ; neufs si l\'abonnement a changé', async () => {
    const { recus, reprend } = banc({ [U1]: false })
    const avant = abonnement('sub_1', U1, 'cus_1')
    for (const sub of [avant, structuredClone(avant), { ...avant, status: 'past_due' as const }]) await reprend([sub])
    const ids = recus.map((e) => e.id)
    for (const id of ids) expect(id).toMatch(/^evt_reprise_[0-9a-f]{64}$/)
    expect(ids[1]).toBe(ids[0])
    expect(ids[2]).not.toBe(ids[0])
  })

  it('client inconnu, ou joueur absent de la base → nonApparies, une fois par client, rien d\'appliqué', async () => {
    const { recus, reprend } = banc({}, { cus_2: U2 })
    expect(await reprend([abonnement('sub_1', '', 'cus_1'), abonnement('sub_2', '', 'cus_1', 'canceled'), abonnement('sub_3', '', 'cus_2')]))
      .toEqual({ appliques: 0, changentPro: [], perdentPro: [], ailleurs: [], nonApparies: ['cus_1', 'cus_2'] })
    expect(recus).toEqual([])
  })

  it('à blanc : les mêmes changements annoncés, aucune écriture', async () => {
    const { recus, reprend } = banc({ [U1]: false, [U2]: true })
    const abonnements = [abonnement('sub_1', U1, 'cus_1', 'trialing'), abonnement('sub_2', U2, 'cus_2', 'past_due')]
    const annonce = { changentPro: [U1, U2], perdentPro: [U2], ailleurs: [], nonApparies: [] }
    expect(await reprend(abonnements, true)).toEqual({ appliques: 0, ...annonce })
    expect(recus).toEqual([])
    expect(await reprend(abonnements)).toEqual({ appliques: 2, ...annonce })
  })

  it('joueur Pro à deux abonnements : le bon passe d\'abord, sinon la base lui annoncerait la fin de son Pro', async () => {
    const { recus, reprend } = banc({ [U1]: true })
    expect((await reprend([abonnement('sub_vieux', U1, 'cus_1', 'canceled'), abonnement('sub_neuf', U1, 'cus_1')])).changentPro).toEqual([])
    expect(recus.map((e) => e.data.object.id)).toEqual(['sub_neuf', 'sub_vieux'])
  })
})

describe('lisClients', () => {
  it('une ligne client,uid par client, en-tête et fin de ligne Windows admis', () => {
    expect([...lisClients(`client,uid\r\ncus_1,${U1}\r\ncus_2,${U2}\r\n`)]).toEqual([['cus_1', U1], ['cus_2', U2]])
  })

  it('ligne illisible, ou client donné à deux joueurs → refus, avec son numéro', () => {
    expect(() => lisClients(`cus_1,${U1}\ncus_2;${U2}`)).toThrow('Ligne 2 : « cus_…,uuid » attendu.')
    expect(() => lisClients(`cus_1,${U1}\ncus_1,${U2}`)).toThrow('Ligne 2 : client déjà donné à un autre joueur.')
  })
})

describe('commande', () => {
  const lance = (cle: string, ...args: string[]) => spawnSync(process.execPath, [fileURLToPath(new URL('./stripe-backfill.ts', import.meta.url)), ...args],
    { encoding: 'utf8', env: { ...process.env, STRIPE_SECRET_KEY: cle } })

  it('clé hors test → refus, sans la recopier', () => {
    const { status, stdout, stderr } = lance('sk_live_fausse', '--blanc')
    expect([status, stdout]).toEqual([1, ''])
    expect(stderr).toContain('Clé refusée : seule une clé de test (sk_test_ ou rk_test_) est acceptée.')
    expect(stderr).not.toContain('sk_live_fausse')
  })

  it.each([[['--balnc'], '--balnc'], [['clients.csv', '—blanc'], 'Un seul fichier attendu.']])('option mal écrite (%j) → refus, jamais une vraie reprise', (args, dit) => {
    const { status, stderr } = lance('sk_test_fausse', ...args)
    expect(status).toBe(1)
    expect(stderr).toContain(dit)
  })
})
