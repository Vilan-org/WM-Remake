import { deleteAccountCall } from '@/lib/admin-auth'
import { route } from '@/lib/route'
import { AccountDelete } from '@/lib/schemas'

// Suppression immédiate du compte (G1) : transaction, résiliation Stripe (stripe_pending si elle échoue, G10), puis suppression douce
// GoTrue (auth_pending si elle échoue). push : la partie en cours est finie, l'adversaire a gagné (battle_won).
export const POST = route({
  fn: 'account_delete',
  input: AccountDelete,
  idem: true,
  push: true,
  args: (i) => ({ p_username: i.username }),
  call: deleteAccountCall,
})
