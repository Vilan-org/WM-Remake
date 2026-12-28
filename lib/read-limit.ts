// Import circulaire avec lib/route.ts, sans danger : fail n'est utilisé qu'à l'appel (comme lib/access.ts).
import { fail, type HttpError } from '@/lib/route'

// Limite de débit des lectures (D:349, D §9.2), par joueur : `burst` lectures d'avance, puis une toutes les `every` ms.
// shortcut: par instance, un robot réparti sur N instances a N fois la limite ; règle WAF par IP quand le plan le permet.
// Réserves au-dessus de ce que l'interface demande au plus fort (mesuré au M8) : 47 au marché (cinq fenêtres sur des enchères dans leurs
// deux dernières minutes), 78 ailleurs (dix onglets de /pulls ouverts d'un coup).
const MARKET = { burst: 60, every: 500 } // /api/marketplace* : 120 par minute
const OTHER = { burst: 150, every: 100 } // tout autre chemin : 600 par minute

// Seau (joueur et sorte de lecture) → instant où sa réserve sera de nouveau entière ; absent : entière. Rangés par dernière lecture admise.
export const fullAt = new Map<string, number>()

// Null si la lecture passe. Date.now et non performance.now, qui s'arrête quand l'instance est gelée entre deux requêtes.
export function readLimited(uid: string, pathname: string, now = Date.now()): HttpError | null {
  // Oubliés : les seaux redevenus pleins, et ceux d'avant un recul de l'horloge (au-delà de la plus longue réserve, celle du marché).
  // Un seau de tête encore entamé retient les suivants 30 s au plus (burst × every).
  for (const [k, t] of fullAt) {
    if (t > now && t <= now + MARKET.burst * MARKET.every) break
    fullAt.delete(k)
  }
  const market = pathname.startsWith('/api/marketplace')
  const { burst, every } = market ? MARKET : OTHER
  const key = `${uid} ${market}`
  const full = fullAt.get(key) ?? 0
  // Plus loin que la réserve entière : l'horloge du serveur a reculé, le seau repart plein au lieu de bloquer le joueur d'autant.
  const next = Math.max(full > now + burst * every ? 0 : full, now) + every
  const wait = next - now - burst * every
  if (wait > 0) {
    const retryAfter = Math.ceil(wait / 1000)
    const { status, body } = fail(429, 'Le site demande de ralentir')
    return { status, body: { ...body, retry_after: retryAfter }, retryAfter }
  }
  fullAt.delete(key) // remis en queue
  fullAt.set(key, next)
  return null
}
