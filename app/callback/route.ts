import type { NextRequest } from 'next/server'
import { safeNext } from '@/lib/gate'
import { createClient } from '@/lib/supabase/server'

// Lien d'e-mail. `token_hash` (recovery.html) : valable sur tout appareil, pour un mot de passe oublié seulement, vers /reset-password quel
// que soit `next`. `code` (PKCE) : s'échange contre la session grâce au vérificateur laissé en cookie par le navigateur.
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl
  const token_hash = searchParams.get('token_hash')
  const next = token_hash ? '/reset-password' : safeNext(searchParams.get('next'))
  const code = searchParams.get('code')
  const { auth } = await createClient()
  const session = token_hash
    ? searchParams.get('type') === 'recovery' && (await auth.verifyOtp({ type: 'recovery', token_hash }))
    : code && (await auth.exchangeCodeForSession(code))
  const failed = !session || !!session.error
  const target = failed ? (next === '/reset-password' ? '/reset-password?error=invalid' : '/login?error=invalid') : next
  // Location relative : request.url porte l'hôte de `next start` (localhost), pas celui qu'a ouvert le navigateur.
  return new Response(null, { status: 307, headers: { location: target } })
}
