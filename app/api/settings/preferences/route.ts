import { z } from 'zod'
import { route } from '@/lib/route'
import { createAdminClient } from '@/lib/supabase/admin'

const flag = z.boolean().optional()

export const GET = route({ fn: 'get_prefs' })
// null : champ absent, inchangé (coalesce dans wm.set_prefs). reduce_motion (O10) : wm.set_pref, la signature de set_prefs ne change pas ;
// seul dans le corps (le cas de /settings, une case à la fois) : une seule écriture, jamais deux transactions dont la seconde échouerait.
export const POST = route({
  fn: 'set_prefs',
  input: z.object({ sounds: flag, hide_sensitive: flag, is_public: flag, reduce_motion: flag })
    .refine((i) => i.reduce_motion === undefined || Object.keys(i).length === 1, 'reduce_motion s\'envoie seul'),
  args: (i) => ({ p_sounds: i.sounds ?? null, p_hide_sensitive: i.hide_sensitive ?? null, p_is_public: i.is_public ?? null,
    p_reduce_motion: i.reduce_motion ?? null }),
  call: async ({ p_reduce_motion, ...args }) => {
    const wm = createAdminClient().schema('wm')
    return p_reduce_motion === null ? wm.rpc('set_prefs', args)
      : wm.rpc('set_pref', { p_uid: args.p_uid, p_key: 'reduce_motion', p_value: p_reduce_motion })
  },
})
