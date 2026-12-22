import { route } from '@/lib/route'
import { ShowcaseAll, ShowcaseBody, ShowcasePosition } from '@/lib/schemas'

export const GET = route({ fn: 'my_showcase' })

export const PUT = route({
  fn: 'showcase_put',
  input: ShowcaseBody,
  idem: true,
  args: (i) => ({ p_position: i.position, p_user_card_id: i.user_card_id }),
})

// Position lue dans le corps JSON du DELETE (R§3.7).
export const DELETE = route({ fn: 'showcase_delete', input: ShowcasePosition, idem: true, args: (i) => ({ p_position: i.position }) })

// La vitrine entière en une écriture (wm.showcase_set_all, O10) : les emplacements absents sont vidés ; réponse de PUT.
export const POST = route({ fn: 'showcase_set_all', input: ShowcaseAll, idem: true, args: (i) => ({ p_slots: i.slots }) })
