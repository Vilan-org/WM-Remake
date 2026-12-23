import { cacheLife, cacheTag } from 'next/cache'
import { z } from 'zod'
import { every } from '@/lib/format'
import { busy, sharedRpc } from '@/lib/market-cache'
import type { RpcResult } from '@/lib/route'

// Règles chiffrées des pages publiques (wm.public_rules, Task 27, O11), les mêmes pour tous : relues au plus toutes les heures ; un code
// occupé n'est gardé qu'une seconde (profil auction), comme les lectures partagées du marché.
async function sharedRules(): Promise<RpcResult> {
  'use cache: remote'
  cacheTag('config')
  const out = await sharedRpc('public_rules', {})
  if (busy(out)) cacheLife('auction')
  else cacheLife('hours')
  return out
}

const n = z.number().int().positive()
const Demo = z.object({ title: z.string(), description: z.string(), reward: n, threshold: n })
const Rules = z.object({
  config: z.object({
    pack_size: n,
    pack_period_s: z.object({ free: n }),
    pack_cap_default: n,
    battle: z.object({ quota_free: n }),
    guild: z.object({ donations_per_day: n }),
  }),
  achievements: n,
  // Une ligne absente (code de succès renommé) ne retire que la démonstration « Succès », pas les autres nombres.
  demo: z.object({ first_l: Demo, wins_5: Demo, cards_250: Demo }).nullable().catch(null),
})
export type PublicRules = z.infer<typeof Rules>
export type DemoRule = z.infer<typeof Demo>

// null : lecture en échec ou corps illisible ; les pages gardent alors leurs phrases sans chiffre (jamais un « 0 » ni une erreur 500).
export async function publicRules(): Promise<PublicRules | null> {
  try {
    const parsed = Rules.safeParse((await sharedRules()).data)
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

// Recharge d'un paquet gratuit : « toutes les 10 minutes », sinon « régulièrement » (accueil, apartés de l'inscription et de la connexion).
export const recharge = (r: PublicRules | null): string => (r ? every(r.config.pack_period_s.free) : 'régulièrement')
