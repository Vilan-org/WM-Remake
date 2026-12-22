import { z } from 'zod'
import { route } from '@/lib/route'
import { createAdminClient } from '@/lib/supabase/admin'

const flag = z.boolean().optional()

export const GET = route({ fn: 'get_prefs' })
// null : champ absent, inchangé (coalesce dans wm.set_prefs). reduce_motion (O10) : wm.set_pref, la signature de set_prefs ne change pas ;
// seule dans le corps (le cas de /settings, une case à la fois), une seule écriture.
export const POST = route({
  fn: 'set_prefs',
  input: z.object({ sounds: flag, hide_sensitive: flag, is_public: flag, reduce_motion: flag }),
  args: (i) => ({ p_sounds: i.sounds ?? null, p_hide_sensitive: i.hide_sensitive ?? null, p_is_public: i.is_public ?? null,
    p_reduce_motion: i.reduce_motion ?? null }),
  call: async ({ p_reduce_motion, ...args }) => {
    const wm = createAdminClient().schema('wm')
    if (p_reduce_motion === null) return wm.rpc('set_prefs', args)
    const r = await wm.rpc('set_pref', { p_uid: args.p_uid, p_key: 'reduce_motion', p_value: p_reduce_motion })
    return r.error || [args.p_sounds, args.p_hide_sensitive, args.p_is_public].every((v) => v === null) ? r : wm.rpc('set_prefs', args)
  },
})
