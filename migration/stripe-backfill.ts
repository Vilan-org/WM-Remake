// Reprise des abonnements Stripe dans notre base, après la bascule : un événement par abonnement, appliqué par wm.stripe_apply comme ceux du webhook.
//   node migration/stripe-backfill.ts [clients.csv] [--blanc]
// avec STRIPE_SECRET_KEY, NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SECRET_KEY dans l'environnement.
// --blanc : n'écrit rien, liste les joueurs dont le Pro changerait. À lire d'abord : un Pro donné sans abonnement en cours y figure, car
// wm.stripe_apply le retire à qui a un ancien abonnement.
// clients.csv : une ligne « client,uid » par client Stripe, fournie par l'exploitant ; sert quand l'abonnement ne porte pas metadata.uid.
// Limites : clé de test seulement, et wm.stripe_apply ignore tout objet livemode (D:104). Après « degel » : elle répond 503 en maintenance.
// Interrompue, elle se relance.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { createClient } from '@supabase/supabase-js'
import Stripe from 'stripe'
import { z } from 'zod'
import { STRIPE_API_VERSION, assertTestKey, errorLine } from '../scripts/stripe-clock.mjs'

// Ce que wm.stripe_uid (2310) reconnaît, casse comprise.
const UID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'

export async function stripeBackfill(o: {
  subscriptions: AsyncIterable<Stripe.Subscription>; uidOf(customer: string): string | null
  apply(event: object): Promise<void>; isPro(uid: string): Promise<boolean | null>; blanc: boolean // isPro : null, aucun profil
}): Promise<{ appliques: number; changentPro: string[]; nonApparies: string[] }> {
  // Daté d'avant la lecture : un événement du webhook né pendant ou après elle l'emporte, un plus vieux est périmé.
  const created = Math.floor(Date.now() / 1000)
  const avant = new Map<string, boolean | null>()
  const apres = new Map<string, boolean>()
  const nonApparies = new Set<string>()
  const evenements: { pro: boolean; evenement: object }[] = []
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
    // Identifiant tiré du contenu : rejoué, wm.stripe_events l'écarte ; changé chez Stripe ou rendu à un autre joueur, il passe.
    const id = `evt_reprise_${createHash('sha256').update(JSON.stringify(object)).digest('hex')}`
    evenements.push({ pro, evenement: { id, type: 'customer.subscription.updated', created, livemode: sub.livemode, data: { object } } })
  }
  const changentPro = [...apres.keys()].filter((uid) => avant.get(uid) !== apres.get(uid))
  if (!o.blanc) {
    // Les bons d'abord : is_pro est recalculé à chacun, un ancien passé avant annoncerait au joueur une fin de Pro.
    for (const { evenement } of evenements.sort((x, y) => Number(y.pro) - Number(x.pro))) await o.apply(evenement)
  }
  return { appliques: o.blanc ? 0 : evenements.length, changentPro, nonApparies: [...nonApparies] }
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
export function base(url: string, secretKey: string): Pick<Parameters<typeof stripeBackfill>[0], 'apply' | 'isPro'> {
  const client = createClient(url, secretKey)
  return {
    async apply(p_event) {
      const { data } = await client.schema('wm').rpc('stripe_apply', { p_event }).throwOnError()
      if (['ignored', 'unresolved'].includes(data.outcome)) throw new Error(`stripe_apply : ${data.outcome}`)
    },
    async isPro(uid) {
      const { data } = await client.from('profiles').select('is_pro').eq('id', uid).maybeSingle().throwOnError()
      return data && data.is_pro
    },
  }
}

if (import.meta.main) {
  try {
    const { positionals: [fichier], values: { blanc } } = parseArgs({ allowPositionals: true, options: { blanc: { type: 'boolean', default: false } } })
    const stripe = new Stripe(assertTestKey(process.env.STRIPE_SECRET_KEY), { apiVersion: STRIPE_API_VERSION })
    const env = z.object({ NEXT_PUBLIC_SUPABASE_URL: z.url(), SUPABASE_SECRET_KEY: z.string().min(1) }).parse(process.env)
    const clients = lisClients(fichier ? readFileSync(fichier, 'utf8') : '')
    const { appliques, changentPro, nonApparies } = await stripeBackfill({
      // Les résiliés aussi : une résiliation arrivée pendant la fenêtre peut n'avoir trouvé aucun joueur.
      subscriptions: stripe.subscriptions.list({ status: 'all', limit: 100 }), uidOf: (client) => clients.get(client) ?? null,
      ...base(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY), blanc,
    })
    console.log(blanc ? 'À blanc, rien n\'est écrit' : `Abonnements repris : ${appliques}`)
    for (const [titre, ids] of [['Pro changé pour', changentPro], ['Clients sans joueur', nonApparies]] as const) {
      console.log([`${titre} : ${ids.length}`, ...ids].join('\n  '))
    }
  } catch (e) {
    console.error(errorLine(e))
    process.exitCode = 1
  }
}
