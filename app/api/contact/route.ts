import { route } from '@/lib/route'
import { ContactBody } from '@/lib/schemas'

// Formulaire de contact de /settings (O10, R§7.1) : un message au staff (file de /admin), débit en SQL (wm.rate_take).
export const POST = route({
  fn: 'contact_send',
  input: ContactBody,
  idem: true,
  status: 201,
  args: (i) => ({ p_subject: i.subject, p_body: i.body }),
})
