import { useState } from 'react'
import { apiOnce } from '@/lib/api'
import { pushState, unsubscribePush } from '@/lib/push-browser'
import { createBrowserSupabase } from '@/lib/supabase/browser'

const SIGN_OUT_FAILED = 'La déconnexion a échoué, réessaie.'

// Clés d'idempotence du désabonnement (apiOnce) : un nouvel essai après un échec reprend la même.
const keys = new Map<string, string>()

// Déconnexion, de /settings et du menu d'avatar (J14). Appareil désabonné d'abord, puis sa ligne (B18, PF12) : deux étapes indépendantes,
// le DELETE part même si le désabonnement du navigateur échoue (navigateur partagé). Un échec ne bloque jamais la déconnexion : le renvoi
// de la section push rattachera l'appareil au joueur suivant. Rejette si Supabase refuse ; sinon chargement complet de /login.
export async function signOut(): Promise<void> {
  const { sub } = await pushState().catch(() => ({ sub: null }))
  if (sub?.endpoint) {
    await unsubscribePush().catch(() => null)
    await apiOnce(keys, `unsubscribe:${sub.endpoint}`, '/api/push/subscribe', { method: 'DELETE', body: JSON.stringify({ endpoint: sub.endpoint }) })
      .catch(() => {})
  }
  // 'local' : cet appareil seulement (« De cet appareil. ») ; par défaut, auth-js ferme toutes les sessions du compte.
  const { error } = await createBrowserSupabase().auth.signOut({ scope: 'local' })
  if (error) throw error
  // Chargement complet : les pages gardées en mémoire (Activity) ne survivent pas à la session.
  window.location.replace('/login')
}

// Bouton « Se déconnecter » (/settings, menu d'avatar) : une demande à la fois ; l'échec est un texte à poser à côté du bouton (FormError,
// role=alert), jamais un toast : sous le <dialog> modal du menu, la région des toasts est inerte et cachée par le voile. clear : l'échec
// déjà vu oublié (menu refermé sans demande en vol).
export function useSignOut() {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function run() {
    if (pending) return
    setPending(true)
    setError(null)
    try {
      await signOut()
    } catch {
      setPending(false)
      setError(SIGN_OUT_FAILED)
    }
  }
  return { pending, error, run, clear: () => setError(null) }
}
