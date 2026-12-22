import { authErrorMessage } from '@/lib/auth'
import { INTERNAL, route, type RpcResult } from '@/lib/route'
import { EmailChange } from '@/lib/schemas'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'

// Refus de GoTrue rendu comme un refus de wm.raise_err (détail JSON d'un P0001, lu par toHttpError) : son statut et le message de lib/auth.ts.
const refusal = (status: number, message: string): RpcResult =>
  ({ data: null, error: { code: 'P0001', details: JSON.stringify({ status, error: message, message }) } })

// « Modifier » l'adresse courriel du bloc « Compte » de /settings (O10) : la demande comptée par wm.email_change_take (rate_limits), puis
// demandée à GoTrue avec la session du cookie. GoTrue envoie les liens de confirmation (à la nouvelle adresse, et à l'actuelle tant que
// « Secure email change » garde son réglage d'origine) et ne change l'adresse qu'à leur ouverture : rien n'est écrit chez nous, aucune adresse
// ne part ailleurs ni dans le journal. Un refus de GoTrue (adresse prise, invalide, débit des e-mails) garde son statut ; le reste : 500.
export const POST = route({
  fn: 'email_change_take',
  input: EmailChange,
  args: (i) => ({ p_email: i.email }),
  call: async ({ p_email, ...args }) => {
    const taken = await createAdminClient().schema('wm').rpc('email_change_take', args)
    if (taken.error) return taken
    const { error } = await (await createClient()).auth.updateUser({ email: String(p_email) })
    if (!error) return { data: { ok: true }, error: null }
    return error.status && error.status >= 400 && error.status < 500 ? refusal(error.status, authErrorMessage(error)) : refusal(500, INTERNAL)
  },
})
