import type { RpcResult } from '@/lib/route'
import { cancelSubscriptionsFor } from '@/lib/stripe'
import { createAdminClient } from '@/lib/supabase/admin'

// État GoTrue attendu d'un compte (wm.auth_state, G12).
export type AuthState = { user_id: string; deleted: boolean; forever: boolean; ban_until: string | null }

// Durée Go : en secondes restantes, GoTrue ne tient plus le compte banni après ends_at.
export function banDuration(s: AuthState, now: number): string {
  if (s.forever) return '876000h'
  if (s.ban_until) return `${Math.max(1, Math.ceil((Date.parse(s.ban_until) - now) / 1000))}s`
  return 'none'
}

const syncFailed = () => console.error(JSON.stringify({ auth: 'sync_failed' }))

// Bannissement, levée ou suppression douce ; un échec rend false, jamais une exception (G12).
export async function applyAuthState(s: AuthState): Promise<boolean> {
  try {
    const admin = createAdminClient().auth.admin
    const { error } = s.deleted
      ? await admin.deleteUser(s.user_id, true)
      : await admin.updateUserById(s.user_id, { ban_duration: banDuration(s, Date.now()) })
    if (!error || (s.deleted && error.status === 404)) return true
  } catch {}
  syncFailed()
  return false
}

// Enveloppe `call` de route() : la RPC, puis l'état GoTrue relu (une réponse rejouée porte l'état d'alors, G4) et appliqué.
// La transaction a abouti : un échec GoTrue ne change que auth_synced.
export function withAuthSync(fn: string): (args: Record<string, unknown>) => Promise<RpcResult> {
  // shortcut: deux membres du staff sur le même joueur au même instant peuvent laisser GoTrue en décalage (le dernier appel GoTrue l'emporte),
  // réparé par POST auth-sync ; passer à un verrou consultatif sur user_id si cela devient gênant.
  return async (args) => {
    const db = createAdminClient().schema('wm')
    const res = await db.rpc(fn, args)
    const data = res.data as { auth?: { user_id: string } } | null
    if (res.error || !data?.auth) return res
    let synced = false
    try {
      const fresh = await db.rpc('auth_state', { p_user_id: data.auth.user_id })
      const state = fresh.data as AuthState | null
      if (fresh.error || !state) syncFailed()
      else {
        synced = await applyAuthState(state)
        if (synced && state.deleted && (await db.rpc('account_auth_done', { p_uid: state.user_id })).error) {
          synced = false
          syncFailed()
        }
      }
    } catch {
      syncFailed()
    }
    return { data: { ...data, auth_synced: synced }, error: null }
  }
}

// Résiliation Stripe au mieux (G10) : une exception compte comme un échec, jamais propagée ; le drapeau stripe_pending reste vrai.
const cancelStripe = (userId: string): Promise<boolean> => cancelSubscriptionsFor(userId).catch(() => false)

// Enveloppe `call` de « Résilier » (POST /api/admin/users/[userId]/stripe-cancel) : la RPC (audit), puis la résiliation des abonnements
// relus à l'appel (une réponse rejouée résilie encore ce qui reste) ; stripe_synced faux tant que quelque chose reste en attente.
export function withStripeCancel(fn: string): (args: Record<string, unknown>) => Promise<RpcResult> {
  return async (args) => {
    const res = await createAdminClient().schema('wm').rpc(fn, args)
    const data = res.data as { stripe?: { user_id: string } } | null
    if (res.error || !data?.stripe) return res
    return { data: { ...data, stripe_synced: await cancelStripe(data.stripe.user_id) }, error: null }
  }
}

// Suppression douce GoTrue d'un compte déjà supprimé en SQL (pierre tombale de wm.account_delete), puis account_auth_done (G1, G12) ;
// false si l'une échoue : auth_done_at reste nul, rattrapé par POST auth-sync.
async function authDelete(uid: string): Promise<boolean> {
  let ok = await applyAuthState({ user_id: uid, deleted: true, forever: false, ban_until: null })
  if (ok) {
    try {
      ok = !(await createAdminClient().schema('wm').rpc('account_auth_done', { p_uid: uid })).error
    } catch {
      ok = false
    }
    if (!ok) syncFailed()
  }
  return ok
}

// Enveloppe `call` de POST /api/settings/delete-account : la transaction, la résiliation Stripe (G10, avant GoTrue ; un échec laisse
// stripe_pending vrai, « Résilier » au tableau de bord), puis la suppression douce GoTrue (G1) ; un échec GoTrue laisse auth_done_at
// nul (auth_pending: true), rattrapé par POST auth-sync.
export async function deleteAccountCall(args: Record<string, unknown>): Promise<RpcResult> {
  const res = await createAdminClient().schema('wm').rpc('account_delete', args)
  if (res.error) return res
  const stripeOk = await cancelStripe(String(args.p_uid))
  const ok = await authDelete(String(args.p_uid))
  return { data: { ...(res.data as object), auth_pending: !ok, stripe_pending: !stripeOk }, error: null }
}

// Enveloppe `call` de POST /api/signup/release (« Changer d'adresse », Task 27) : la libération SQL (wm.signup_release, pierre tombale),
// puis la suppression douce GoTrue ; sans Stripe (un compte jamais confirmé n'a jamais eu de session, donc aucun abonnement). L'id du
// compte reste ici : le client reçoit released et, après une libération, auth_pending (le pseudo est libre même si GoTrue a échoué).
export async function signupReleaseCall(args: Record<string, unknown>): Promise<RpcResult> {
  const res = await createAdminClient().schema('wm').rpc('signup_release', args)
  const uid = (res.data as { user_id?: unknown } | null)?.user_id
  if (res.error || typeof uid !== 'string') return res.error ? res : { data: { released: false }, error: null }
  return { data: { released: true, auth_pending: !(await authDelete(uid)) }, error: null }
}
