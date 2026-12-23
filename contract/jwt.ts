import { createPrivateKey, generateKeyPairSync, sign, type JsonWebKey as NodeJwk } from 'node:crypto'

// kid fixe : getClaims() (auth-js) cherche la clé du JWKS par kid, PostgREST aussi.
const KID = 'wm-test-es256'

export function generateKeys(): { privateJwk: JsonWebKey; publicJwk: JsonWebKey } {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const meta = { kid: KID, alg: 'ES256', use: 'sig' }
  // GOTRUE_JWT_KEYS exige key_ops : la clé privée signe (et vérifie), la publique du JWKS vérifie seulement.
  return {
    privateJwk: { ...privateKey.export({ format: 'jwk' }), ...meta, key_ops: ['sign', 'verify'] },
    publicJwk: { ...publicKey.export({ format: 'jwk' }), ...meta, key_ops: ['verify'] },
  }
}

const b64url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')

export function signJwt(privateJwk: JsonWebKey, claims: Record<string, unknown>): string {
  const input = `${b64url({ alg: 'ES256', typ: 'JWT', kid: KID })}.${b64url(claims)}`
  const key = createPrivateKey({ key: privateJwk as NodeJwk, format: 'jwk' }) // JsonWebKey du DOM sans signature d'index
  return `${input}.${sign('sha256', Buffer.from(input), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`
}

// Cookie de session @supabase/ssr : `sb-<1er label de l'hôte>-auth-token` sauf nom donné, valeur `base64-` + base64url(JSON).
export const cookieOf = (supabaseUrl: string, session: object, name = `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`) =>
  ({ name, value: `base64-${b64url(session)}` })

export function sessionCookie(supabaseUrl: string, accessToken: string, uid: string): { name: string; value: string } {
  const { exp } = JSON.parse(Buffer.from(accessToken.split('.')[1], 'base64url').toString()) as { exp: number }
  return cookieOf(supabaseUrl, {
    access_token: accessToken,
    refresh_token: 'contract-refresh-token', // inconnu de GoTrue : jamais rafraîchi tant qu'expires_at reste loin
    expires_at: exp,
    expires_in: exp - Math.floor(Date.now() / 1000),
    token_type: 'bearer',
    // Comme la session que GoTrue rend à la connexion : l'adresse de tests.make_user, confirmée (bloc « Compte » de /settings).
    user: { id: uid, email: `${uid}@test.local`, email_confirmed_at: new Date().toISOString() },
  })
}
