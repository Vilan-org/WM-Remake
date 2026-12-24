// Reprise des abonnements Stripe dans notre base, après la bascule : un événement par abonnement, appliqué par wm.stripe_apply comme ceux du webhook.
//   node migration/stripe-backfill.ts [clients.csv] [--blanc]
// avec STRIPE_SECRET_KEY, NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SECRET_KEY dans l'environnement.
// --blanc : n'écrit rien, liste les joueurs dont le Pro changerait. À lire d'abord : un Pro donné sans abonnement en cours y est dit perdu, car
// wm.stripe_apply le retire à qui a un ancien abonnement.
// clients.csv : une ligne « client,uid » par client Stripe, fournie par l'exploitant ; sert quand l'abonnement ne porte pas metadata.uid.
// À vérifier avant la reprise : un abonnement que notre base connaît y garde son joueur, et une ligne corrigée ensuite ne le déplace pas.
// --blanc ne le voit pas ; la reprise nomme alors l'abonnement et sort en 1, sauf s'il est terminé : le joueur se corrige en base.
// Limites : clé de test seulement, et wm.stripe_apply ignore tout objet livemode (D:104). Après « degel », avant de pointer le domaine : elle
// répond 503 en maintenance, et un abonné pas encore repris pourrait s'abonner une seconde fois.
// Interrompue, elle se relance ; les joueurs dont le Pro a changé avant l'arrêt ne sont alors nommés que par la liste --blanc d'avant : la garder.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { createClient } from '@supabase/supabase-js'
import Stripe from 'stripe'
import { z } from 'zod'
import { liveSubscription } from '../lib/shop.ts'
import { STRIPE_API_VERSION, assertTestKey, errorLine } from '../scripts/stripe-clock.mjs'

// Ce que wm.stripe_uid (2310) reconnaît, casse comprise.
const UID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'

export async function stripeBackfill(o: {
  subscriptions: AsyncIterable<Stripe.Subscription>; uidOf(customer: string): string | null
  apply(event: object): Promise<boolean> // faux : déjà reçu, ou plus vieux que ce que la base sait
  isPro(uid: string): Promise<boolean | null> // null : aucun profil
  enCours(uid: string): Promise<string[]> // ses abonnements non terminés, selon notre base
  blanc: boolean
}): Promise<{ appliques: number; changentPro: string[]; perdentPro: string[]; ailleurs: string[]; nonApparies: string[] }> {
  // Daté d'avant la lecture : un événement du webhook né pendant ou après elle l'emporte, un plus vieux est périmé.
  const created = Math.floor(Date.now() / 1000)
  const avant = new Map<string, boolean | null>()
  const apres = new Map<string, boolean | null>()
  const nonApparies = new Set<string>()
  const evenements: { sub: Stripe.Subscription; uid: string; pro: boolean; evenement: object }[] = []
  for await (const sub of o.subscriptions) {
    const customer = typeof sub.customer === 'string' ? sub.customer : sub.customer.id
    const uid = new RegExp(`^${UID}$`).test(sub.metadata.uid) ? sub.metadata.uid : o.uidOf(customer)
    if (uid && !avant.has(uid)) avant.set(uid, await o.isPro(uid))
    if (!uid || avant.get(uid) === null) {
      nonApparies.add(customer)
      continue
    }
    const pro = sub.status === 'active' || sub.status === 'trialing'
    apres.set(uid, pro || apres.get(uid) === true)
    const object = { ...sub, customer, metadata: { ...sub.metadata, uid } }
    // Identifiant tiré du contenu : rejoué, wm.stripe_events l'écarte ; changé chez Stripe, il passe.
    const id = `evt_reprise_${createHash('sha256').update(JSON.stringify(object)).digest('hex')}`
    evenements.push({ sub, uid, pro, evenement: { id, type: 'customer.subscription.updated', created, livemode: sub.livemode, data: { object } } })
  }
  let appliques = 0
  const ailleurs: string[] = []
  if (!o.blanc) {
    // Les bons d'abord, puis les impayés : is_pro est recalculé à chacun, un ancien passé avant annoncerait au joueur une fin de Pro ; et le premier
    // client passé reste celui de son portail.
    const rang = ({ pro, sub }: (typeof evenements)[number]) => Number(pro) + Number(liveSubscription(sub))
    for (const { sub, uid, evenement } of evenements.sort((x, y) => rang(y) - rang(x))) {
      if (await o.apply(evenement)) appliques++
      // wm.stripe_apply ne dit pas à qui est l'abonnement : relu, sinon un Pro resté au mauvais joueur passerait pour donné.
      if (liveSubscription(sub) && !(await o.enCours(uid)).includes(sub.id)) ailleurs.push(sub.id)
    }
    for (const uid of apres.keys()) apres.set(uid, await o.isPro(uid))
  }
  const changentPro = [...apres.keys()].filter((uid) => avant.get(uid) !== apres.get(uid))
  return { appliques, changentPro, perdentPro: changentPro.filter((uid) => avant.get(uid)), ailleurs, nonApparies: [...nonApparies] }
}

export function lisClients(texte: string): Map<string, string> {
  const clients = new Map<string, string>()
  for (const [i, ligne] of texte.split(/\r?\n/).entries()) {
    if (ligne === '' || (i === 0 && ligne === 'client,uid')) continue
    const [, client, uid] = new RegExp(`^(cus_\\w+),(${UID})$`).exec(ligne) ?? []
    if (!client) throw new Error(`Ligne ${i + 1} : « cus_…,uuid » attendu.`)
    if (clients.has(client) && clients.get(client) !== uid) throw new Error(`Ligne ${i + 1} : client déjà donné à un autre joueur.`)
    clients.set(client, uid)
  }
  return clients
}

// Notre base, par la clé de service.
export function base(url: string, secretKey: string): Pick<Parameters<typeof stripeBackfill>[0], 'apply' | 'isPro' | 'enCours'> {
  const client = createClient(url, secretKey)
  const wm = client.schema('wm')
  return {
    async apply(p_event) {
      const { data } = await wm.rpc('stripe_apply', { p_event }).throwOnError()
      if (['ignored', 'unresolved'].includes(data.outcome)) throw new Error(`stripe_apply : ${data.outcome}`)
      return data.outcome === 'applied'
    },
    async isPro(uid) {
      const { data } = await client.from('profiles').select('is_pro').eq('id', uid).maybeSingle().throwOnError()
      return data && data.is_pro
    },
    async enCours(p_user_id) {
      return (await wm.rpc('stripe_cancel_targets', { p_user_id }).throwOnError()).data.subscription_ids
    },
  }
}

if (import.meta.main) {
  try {
    const { positionals: [fichier, ...trop], values: { blanc } } = parseArgs({ allowPositionals: true, options: { blanc: { type: 'boolean', default: false } } })
    if (trop.length) throw new Error('Un seul fichier attendu.')
    const stripe = new Stripe(assertTestKey(process.env.STRIPE_SECRET_KEY), { apiVersion: STRIPE_API_VERSION })
    const env = z.object({ NEXT_PUBLIC_SUPABASE_URL: z.url(), SUPABASE_SECRET_KEY: z.string().min(1) }).parse(process.env)
    const clients = lisClients(fichier ? readFileSync(fichier, 'utf8') : '')
    const { appliques, changentPro, perdentPro, ailleurs, nonApparies } = await stripeBackfill({
      // Les résiliés aussi : une résiliation arrivée pendant la fenêtre peut n'avoir trouvé aucun joueur.
      subscriptions: stripe.subscriptions.list({ status: 'all', limit: 100 }), uidOf: (client) => clients.get(client) ?? null,
      ...base(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY), blanc,
    })
    console.log(blanc ? 'À blanc, rien n\'est écrit' : `Abonnements repris : ${appliques}`)
    const liste = (titre: string, ids: string[]) => [`${titre} : ${ids.length}`, ...ids].join('\n  ')
    console.log(liste('Pro changé pour', changentPro))
    console.log(liste('dont Pro perdu', perdentPro))
    console.log(liste('Clients sans joueur', nonApparies))
    if (ailleurs.length) {
      console.error(liste('Abonnements restés à un autre joueur (ou terminés pendant la reprise : relance)', ailleurs))
      process.exitCode = 1
    }
  } catch (e) {
    console.error(errorLine(e))
    process.exitCode = 1
  }
}
