import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'

// Sessions déjà vérifiées : empreinte de l'en-tête Cookie → joueur, et l'heure à partir de laquelle il faut revérifier. Chaque requête l'est deux
// fois (proxy.ts, puis la route), pour un cinquième du CPU d'une lecture et un tiers d'un 429 ; les mêmes octets portent la même signature et la
// même échéance. Une minute : c'est le retard ajouté aux dix minutes de supabase-js pour refuser un jeton dont la clé de signature vient d'être
// retirée. Le bannissement et la suppression ne passent pas par ici (lib/access.ts, wm.actor : relus en base à chaque requête).
// globalThis : proxy.ts et les routes ont chacun leur copie de ce module dans le même processus.
type Player = { auth: Pick<SupabaseClient['auth'], 'getClaims'> }
type Verified = Map<string, { uid: string; until: number }>
const shared = globalThis as typeof globalThis & { wmVerified?: Verified }
export const verified: Verified = (shared.wmVerified ??= new Map())
const KEEP_MS = 60_000
const REFRESH_MS = 90_000 // EXPIRY_MARGIN_MS de supabase-js : plus près de l'échéance, il renouvelle la session, il faut donc l'appeler
const MAX = 10_000 // environ 2 Mo ; au-delà, le plus ancien sort

// uid vérifié (JWKS) de la session du cookie, null sans session. `client` crée le client du joueur, dont setAll appelle `changed`.
export async function sessionUid(cookie: string | null, client: (changed: () => void) => Player | Promise<Player>): Promise<string | null> {
  const key = createHash('sha256').update(cookie ?? '').digest('base64')
  const known = verified.get(key)
  if (known && Date.now() < known.until) return known.uid
  // Session renouvelée ou effacée : la réponse vaut pour le nouveau cookie, pas pour celui-ci.
  let same = true
  const { data } = await (await client(() => { same = false })).auth.getClaims()
  if (!data) return null
  const { sub, exp } = data.claims
  const now = Date.now(), until = Math.min(now + KEEP_MS, exp * 1000 - REFRESH_MS)
  if (cookie && same && until > now) {
    verified.delete(key) // remis en queue
    if (verified.size >= MAX) verified.delete(verified.keys().next().value!)
    verified.set(key, { uid: sub, until })
  }
  return sub
}
