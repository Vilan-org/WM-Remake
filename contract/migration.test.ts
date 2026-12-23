// Pièces de la bascule qui parlent à une app et à une base en marche : migration/smoke.ts et migration/stripe-backfill.ts.
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import type Stripe from 'stripe'
import { describe, expect, inject, it } from 'vitest'
import { smoke } from '../migration/smoke.ts'
import { base, stripeBackfill } from '../migration/stripe-backfill.ts'
import { GATE, PUBLISHABLE_KEY, SECRET_KEY } from './harness.ts'
import { befriend } from './spec/friends.ts'
import { subscriptionEvent } from './stripe-events.ts'
import { makeUser, psql } from './users.ts'

const env = inject('contract')
const { databaseUrl, supabaseUrl } = env.backend
const sql = (requete: string, vars: Record<string, string> = {}) => psql(databaseUrl, requete, vars)
const chemin = (relatif: string) => fileURLToPath(new URL(relatif, import.meta.url))
const invariants = () => sql('select wm.check_invariants()')

const acces = { app: env.plain, supabase: supabaseUrl, secretKey: SECRET_KEY, publishableKey: PUBLISHABLE_KEY }
// Deux comptes de fumée, comme le RUNBOOK les demande : amis, B a un wikibidou. Adresses de tests.make_user.
function comptes(): { a: string; b: string } {
  const a = makeUser(databaseUrl).uid
  const b = makeUser(databaseUrl, { balance: 1 }).uid
  befriend(env, a, b)
  return { a: `${a}@test.local`, b: `${b}@test.local` }
}
const ETAPES = ['santé', 'connexion de A', 'connexion de B', 'ouverture', 'première enchère', 'seconde enchère', 'mise', 'retrait', 'échange créé',
  'échange accepté', 'défausse', 'refus Pro', 'clé de notifications']
const jouees = (etapes: Awaited<ReturnType<typeof smoke>>) => etapes.map((e) => [e.nom, e.ok || e.detail])
const TOUTES = ETAPES.map((nom) => [nom, true])

const lance = (vars: Record<string, string>) => spawnSync(process.execPath, [chemin('../migration/smoke.ts')], {
  encoding: 'utf8',
  env: { ...process.env, APP_URL: env.plain, NEXT_PUBLIC_SUPABASE_URL: supabaseUrl, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE_KEY,
    SUPABASE_SECRET_KEY: SECRET_KEY, ...vars },
})

describe('smoke', () => {
  it('toutes les étapes dans l\'ordre ; en base : une enchère misée, une retirée, un échange accepté, une défausse ; invariants tenus', async () => {
    const { a, b } = comptes()
    expect(jouees(await smoke({ ...acces, a, b }))).toEqual(TOUTES)
    const [uidA, uidB] = [a, b].map((adresse) => adresse.split('@')[0])
    expect(sql(`select string_agg(status || ' ' || bids_count || ' ' || coalesce(current_bidder_id::text, '-'), ', ' order by status)
      from public.auctions where seller_id = :'a'`, { a: uidA })).toBe(`active 1 ${uidB}, cancelled 0 -`)
    expect(sql(`select status || ' ' || recipient_id from public.trades where initiator_id = :'a'`, { a: uidA })).toBe(`accepted ${uidB}`)
    // Cinq cartes tirées : une au séquestre, une chez B, une défaussée (un wikibidou), deux restent.
    expect(sql(`select (select sum(count) from public.user_cards where user_id = :'a'), (select sum(count) from public.user_cards where user_id = :'b'),
      (select wikibidous_balance from public.profiles where id = :'a')`, { a: uidA, b: uidB })).toBe('2|1|1')
    expect(invariants()).toBe('[]')
  })

  it('sous gel (freeze.sql) : les mêmes étapes, toutes bonnes, sans aucun droit du navigateur', async () => {
    const freeze = `set client_min_messages = warning;\n${readFileSync(chemin('../migration/freeze.sql'), 'utf8')}`
    const droit = () => sql(`select has_function_privilege('authenticated', 'public.sync_profile_packs(uuid)', 'execute')`)
    const noms = comptes()
    try {
      sql(freeze, { mode: 'on' })
      expect(droit()).toBe('f')
      expect(jouees(await smoke({ ...acces, ...noms }))).toEqual(TOUTES)
    } finally {
      sql(freeze, { mode: 'off' })
    }
    expect(droit()).toBe('t')
    expect(invariants()).toBe('[]')
  })

  it('en ligne de commande, à travers la porte de la démo : sortie 0, une ligne par étape, ni clé ni adresse imprimée', () => {
    const { a, b } = comptes()
    const { status, stdout, stderr } = lance({ APP_URL: env.gated, DEMO_GATE_PASSWORD: GATE.password, GATE_COOKIE_SECRET: GATE.secret, SMOKE_A: a, SMOKE_B: b })
    expect([status, stderr]).toEqual([0, ''])
    expect(stdout.trim().split('\n').map((ligne) => ligne.split(' : ')[0])).toEqual(ETAPES.map((nom) => `ok ${nom}`))
    for (const secret of [SECRET_KEY, a, b]) expect(stdout).not.toContain(secret)
  })

  it('compte B inconnu : arrêt à sa connexion, sortie 1, et aucun compte créé à cette adresse', () => {
    const { a } = comptes()
    const b = `${randomUUID()}@test.local`
    const { status, stdout } = lance({ SMOKE_A: a, SMOKE_B: b })
    expect(status).toBe(1)
    expect(stdout.trim().split('\n')).toEqual(['ok santé', 'ok connexion de A', expect.stringMatching(/^ÉCHEC connexion de B : 404 .*user_not_found/)])
    expect(sql(`select count(*) from auth.users where email = :'b'`, { b })).toBe('0')
  })

  it('clé illisible : arrêt à la connexion, la clé absente du détail', async () => {
    const etapes = await smoke({ ...acces, ...comptes(), secretKey: 'sb_secret_\nfausse' })
    expect(etapes.map((e) => e.ok)).toEqual([true, false])
    expect(etapes[1].detail).toContain('is an invalid header value')
    expect(etapes[1].detail).not.toContain('fausse')
  })

  it('nom de cookie suivi d\'un retour chariot (fichier de variables Windows) : refus avant toute requête, aucune session imprimée', () => {
    const { a, b } = comptes()
    const { status, stdout, stderr } = lance({ SMOKE_A: a, SMOKE_B: b, NEXT_PUBLIC_AUTH_COOKIE_NAME: 'sb-app-auth-token\r' })
    expect([status, stdout]).toEqual([1, ''])
    expect(stderr).toContain('NEXT_PUBLIC_AUTH_COOKIE_NAME')
  })

  it('autre nom de cookie que celui de l\'app : la session n\'est pas vue, arrêt à la première écriture', async () => {
    const etapes = await smoke({ ...acces, ...comptes(), cookieName: 'autre' })
    expect(jouees(etapes).slice(2)).toEqual([['connexion de B', true], ['ouverture', expect.stringMatching(/^401 \{"code":"unauthorized"/)]])
  })

  // En dernier : PostgREST perd ses connexions, puis les retrouve.
  it('base éteinte pour PostgREST : arrêt à la santé, rien d\'autre n\'est joué', async () => {
    try {
      sql(`alter role authenticator nologin; select pg_terminate_backend(pid) from pg_stat_activity where usename = 'authenticator'`)
      expect(jouees(await smoke({ ...acces, a: 'a@test.local', b: 'b@test.local' }))).toEqual([['santé', expect.stringMatching(/^50[03] \{"/)]])
    } finally {
      sql('alter role authenticator login')
      while (!(await fetch(`${env.plain}/api/health`)).ok) await sleep(200)
    }
  }, 60_000)
})

describe('stripeBackfill contre wm.stripe_apply', () => {
  const periodEnd = Math.floor(Date.now() / 1000) + 86_400
  const abonnement = (uid: string, status: Stripe.Subscription.Status, customer: string) =>
    subscriptionEvent({ id: `sub_reprise_${randomUUID().slice(0, 8)}`, uid, status, type: 'updated', created: 0, periodEnd, customer })
      .data.object as Stripe.Subscription
  async function* flux(...abonnements: Stripe.Subscription[]) { yield* abonnements }
  const notifications = (uid: string) => sql(`select string_agg(type::text, ',') from public.notifications where user_id = :'uid'`, { uid })

  it('à blanc rien n\'est écrit ; appliqué, is_pro et wm.subscriptions suivent ; une relance ne change rien ; invariants tenus', async () => {
    const [abonne, resilie, fidele] = [{}, { pro: true }, { pro: true }].map((o) => makeUser(databaseUrl, o).uid)
    const [c1, c2, c3] = [abonne, resilie, fidele].map((uid) => `cus_${uid.slice(0, 8)}`)
    // Le premier client n'est relié que par le fichier ; le troisième a repris un abonnement après en avoir résilié un.
    const abonnements = [abonnement('', 'active', c1), abonnement(resilie, 'canceled', c2), abonnement(fidele, 'canceled', c3),
      abonnement(fidele, 'trialing', c3)]
    const reprend = (blanc: boolean) => stripeBackfill({
      subscriptions: flux(...abonnements), uidOf: (client) => (client === c1 ? abonne : null), ...base(supabaseUrl, SECRET_KEY), blanc,
    })
    const etat = () => sql(`select p.id, p.is_pro, (select string_agg(concat_ws(' ', s.status, s.customer_id,
        extract(epoch from s.current_period_end)::bigint), ', ' order by s.status) from wm.subscriptions s where s.user_id = p.id)
      from public.profiles p where p.id = any (string_to_array(:'uids', ',')::uuid[]) order by array_position(string_to_array(:'uids', ','), p.id::text)`,
    { uids: [abonne, resilie, fidele].join(',') }).split('\n')

    const annonce = { changentPro: [abonne, resilie], perdentPro: [resilie], ailleurs: [], nonApparies: [] }
    expect(await reprend(true)).toEqual({ appliques: 0, ...annonce })
    expect(etat()).toEqual([`${abonne}|f|`, `${resilie}|t|`, `${fidele}|t|`])

    expect(await reprend(false)).toEqual({ appliques: 4, ...annonce })
    const fait = [`${abonne}|t|active ${c1} ${periodEnd}`, `${resilie}|f|canceled ${c2} ${periodEnd}`,
      `${fidele}|t|canceled ${c3} ${periodEnd}, trialing ${c3} ${periodEnd}`]
    expect(etat()).toEqual(fait)

    expect(await reprend(false)).toEqual({ appliques: 0, changentPro: [], perdentPro: [], ailleurs: [], nonApparies: [] })
    expect(etat()).toEqual(fait)
    expect([abonne, resilie, fidele].map(notifications)).toEqual(['pro_started', 'pro_ended', ''])
    expect(invariants()).toBe('[]')
  })

  it('fichier corrigé après une reprise : l\'abonnement reste au premier joueur, et c\'est dit à chaque relance jusqu\'à sa correction en base', async () => {
    const [faux, bon] = [0, 1].map(() => makeUser(databaseUrl).uid)
    const abonnements = [abonnement('', 'active', `cus_${faux.slice(0, 8)}`)]
    const [{ id }] = abonnements
    const reprend = (uid: string) => stripeBackfill({ subscriptions: flux(...abonnements), uidOf: () => uid, ...base(supabaseUrl, SECRET_KEY), blanc: false })
    const etat = () => sql(`select s.user_id, (select is_pro from public.profiles where id = :'faux'), (select is_pro from public.profiles where id = :'bon')
      from wm.subscriptions s where s.id = :'id'`, { id, faux, bon })
    const rien = { appliques: 0, changentPro: [], perdentPro: [], ailleurs: [], nonApparies: [] }

    expect(await reprend(faux)).toEqual({ ...rien, appliques: 1, changentPro: [faux] })
    expect(await reprend(bon)).toEqual({ ...rien, appliques: 1, ailleurs: [id] })
    expect(await reprend(bon)).toEqual({ ...rien, ailleurs: [id] })
    expect(etat()).toBe(`${faux}|t|f`)

    sql(`begin;
      update wm.subscriptions set user_id = :'bon' where id = :'id';
      update wm.stripe_customers set user_id = :'bon' where user_id = :'faux';
      update public.profiles set is_pro = (id = :'bon') where id in (:'faux', :'bon');
      commit;`, { id, faux, bon })
    expect(await reprend(bon)).toEqual(rien)
    expect(etat()).toBe(`${bon}|f|t`)
    expect(invariants()).toBe('[]')
  })

  it('deux clients Stripe : le joueur est lié à celui de l\'abonnement impayé, pas à celui d\'une tentative expirée plus récente', async () => {
    const { uid } = makeUser(databaseUrl)
    const [impaye, expire] = ['impaye', 'expire'].map((nom) => `cus_${nom}_${uid.slice(0, 8)}`)
    await stripeBackfill({ subscriptions: flux(abonnement(uid, 'incomplete_expired', expire), abonnement(uid, 'past_due', impaye)), uidOf: () => null,
      ...base(supabaseUrl, SECRET_KEY), blanc: false })
    expect(sql(`select customer_id from wm.stripe_customers where user_id = :'uid'`, { uid })).toBe(impaye)
  })

  it('joueur absent de la base : client non apparié ; un événement que la base ne relie à personne est une erreur, pas un silence', async () => {
    const notre = base(supabaseUrl, SECRET_KEY)
    const absent = randomUUID()
    expect(await stripeBackfill({ subscriptions: flux(abonnement(absent, 'active', 'cus_absent')), uidOf: () => null, ...notre, blanc: false }))
      .toEqual({ appliques: 0, changentPro: [], perdentPro: [], ailleurs: [], nonApparies: ['cus_absent'] })
    const evenement = subscriptionEvent({ id: 'sub_absent', uid: absent, status: 'active', type: 'updated', created: 1, periodEnd })
    await expect(notre.apply(evenement)).rejects.toThrow('stripe_apply : unresolved')
  })
})
