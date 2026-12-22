import type { NextRequest } from 'next/server'
import { authErrorMessage } from '@/lib/auth'
import { INTERNAL, route, rpcFail } from '@/lib/route'
import { EmailChange } from '@/lib/schemas'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'

// « Modifier » l'adresse courriel du bloc « Compte » de /settings (O10) : la demande comptée par wm.email_change_take (rate_limits), puis
// demandée à GoTrue avec la session du cookie. GoTrue envoie les liens de confirmation (à la nouvelle adresse, et à l'actuelle tant que
// « Secure email change » garde son réglage d'origine) et ne change l'adresse qu'à leur ouverture : rien n'est écrit chez nous, aucune adresse
// ne part ailleurs ni dans le journal. Un refus de GoTrue (adresse prise, invalide, débit des e-mails) garde son statut ; le reste : 500.
// Chaque lien ramène sur /settings de la page qui a demandé (en-tête Origin, envoyé par le navigateur avec tout POST ; request.url porte
// l'hôte de `next start`, localhost) : le changement est fait chez GoTrue à l'ouverture du lien, /settings relit l'adresse. Pas /callback,
// qui enverrait sur /login le premier lien, rendu sans code. Sans Origin, ou hors des Redirect URLs de GoTrue : SITE_URL.
export const POST = (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => route({
  fn: 'email_change_take',
  input: EmailChange,
  args: (i) => ({ p_email: i.email }),
  call: async (args) => {
    const taken = await createAdminClient().schema('wm').rpc('email_change_take', args)
    if (taken.error) return taken
    const { error } = await (await createClient()).auth.updateUser({ email: String(args.p_email) },
      { emailRedirectTo: req.headers.has('origin') ? `${req.headers.get('origin')}/settings` : undefined })
    if (!error) return { data: { ok: true }, error: null }
    // Refus de GoTrue : son statut et le message de lib/auth.ts.
    return error.status && error.status >= 400 && error.status < 500 ? rpcFail(error.status, authErrorMessage(error)) : rpcFail(500, INTERNAL)
  },
})(req, ctx)
