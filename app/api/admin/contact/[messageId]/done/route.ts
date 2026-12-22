import { route } from '@/lib/route'
import { AdminReason, MessageParams } from '@/lib/schemas'

// « Marquer comme traité » d'un message de contact (file du tableau de bord, O10) : motif et audit en SQL.
export const POST = route({
  fn: 'admin_contact_done',
  params: MessageParams,
  input: AdminReason,
  idem: true,
  args: (i, { params }) => ({ p_message_id: params.messageId, p_reason: i.reason }),
})
