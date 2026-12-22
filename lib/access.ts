// Import circulaire avec lib/route.ts, sans danger : chacun n'utilise l'autre qu'à l'appel (aucun code de haut niveau à ajouter ici).
import { toHttpError, type HttpError } from '@/lib/route'
import { createAdminClient } from '@/lib/supabase/admin'

// G4 : 401 compte supprimé, 403 suspension ou bannissement actifs ; null si la lecture est permise. wm.access_seen (2500, O8) : le
// contrôle de wm.access_check, puis la présence du joueur relevée (au plus une fois toutes les 5 min), dans le même appel.
export async function accessDenied(uid: string): Promise<HttpError | null> {
  const { error } = await createAdminClient().schema('wm').rpc('access_seen', { p_uid: uid })
  return error ? toHttpError(error) : null
}
