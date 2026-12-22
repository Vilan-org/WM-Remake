import { z } from 'zod'
import { route } from '@/lib/route'
import { createAdminClient } from '@/lib/supabase/admin'

const flag = z.boolean().optional()
// Préférences de wm.set_pref (la signature de set_prefs ne change pas) : « Réduire les animations » (O10), « Masquer ma présence » (O8).
const SOLO = ['reduce_motion', 'hide_presence'] as const

export const GET = route({ fn: 'get_prefs' })
// null : champ absent, inchangé (coalesce dans wm.set_prefs). Une clé de SOLO seule dans le corps (le cas de /settings, une case à la
// fois) : une seule écriture, jamais deux transactions dont la seconde échouerait.
export const POST = route({
  fn: 'set_prefs',
  input: z.object({ sounds: flag, hide_sensitive: flag, is_public: flag, reduce_motion: flag, hide_presence: flag })
    .refine((i) => Object.keys(i).length === 1 || SOLO.every((k) => i[k] === undefined), 'reduce_motion et hide_presence s\'envoient seuls'),
  args: (i) => {
    const key = SOLO.find((k) => i[k] !== undefined)
    return key ? { p_key: key, p_value: i[key] } : { p_sounds: i.sounds ?? null, p_hide_sensitive: i.hide_sensitive ?? null, p_is_public: i.is_public ?? null }
  },
  call: async (args) => {
    const wm = createAdminClient().schema('wm')
    return 'p_key' in args ? wm.rpc('set_pref', args) : wm.rpc('set_prefs', args)
  },
})
