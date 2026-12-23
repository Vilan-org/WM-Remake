import { hex } from './hex'

// Version des CGU acceptée à l'inscription, lue par le trigger wm.handle_new_user.
export const TERMS_VERSION = '2026-11-02'

// Refus du trigger d'inscription : GoTrue relaie le message de wm.raise_err, sauf appelé avec X-Supabase-Api-Version (supabase-js).
const KNOWN = new Set([
  'Pseudo invalide (3 à 24 caractères)',
  'Ce pseudo est réservé',
  'Ce pseudo est déjà pris',
  'Confirme avoir au moins 18 ans et accepte les conditions.',
])

// Codes d'erreur GoTrue des parcours d'authentification ; Map et non objet : pas de clé héritée (`constructor`).
const BY_CODE = new Map([
  ['email_not_confirmed', 'Confirme d\'abord ton adresse\u00a0: saisis le code reçu par courriel.'],
  ['invalid_credentials', 'Adresse courriel ou mot de passe incorrect.'],
  ['otp_expired', 'Code invalide ou expiré.'],
  ['weak_password', 'Mot de passe trop faible.'],
  ['same_password', 'Choisis un mot de passe différent de l\'ancien.'],
  // Changement d'adresse (POST /api/account/email, O10).
  ['email_exists', 'Cette adresse courriel est déjà utilisée.'],
  ['email_address_invalid', 'Adresse courriel invalide.'],
  // Aussi le plafond horaire du projet (SMTP personnalisé) : pas « dans une minute ».
  ['over_email_send_rate_limit', 'Trop d\'e-mails envoyés, réessaie un peu plus tard.'],
  // Projet hébergé : clés Turnstile dépareillées ou jeton déjà servi ; SMTP pas encore configuré (l'expéditeur intégré ne sert que l'organisation).
  ['captcha_failed', 'La vérification anti-bot a échoué, réessaie.'],
  ['email_address_not_authorized', 'L\'envoi d\'e-mails n\'est pas encore configuré, réessaie plus tard.'],
  // Plafond par IP du projet hébergé (/token, /signup, /verify) : toute une salle derrière un même NAT l'atteint ensemble.
  ['over_request_rate_limit', 'Trop de tentatives depuis ce réseau, réessaie dans quelques minutes.'],
  // Compte suspendu ou banni (inféré) : GoTrue refuse le jeton, le code est celui de la route de sanction.
  ['user_banned', 'Ce compte est suspendu. Contacte l\'équipe par l\'adresse indiquée dans la politique de confidentialité.'],
])

// sessionStorage et non l'URL (/verify-email?email=…) : l'adresse resterait dans les journaux de requêtes et l'historique.
export const VERIFY_EMAIL_KEY = 'wm.verifyEmail'

// Choix du mot de passe juste après la confirmation d'une adresse (2520 : elle vide celui posé avant elle), quand le formulaire ne le tient
// pas (/verify-email) ou que son enregistrement n'a pas abouti. Le mot de passe, lui, n'est jamais dans l'adresse.
export const CHOOSE_PASSWORD = '/reset-password?confirmed'
// Retour du lien de confirmation (inscription, renvoi) : notre courriel ne porte que le code, mais un modèle à lien (celui de GoTrue, s'il ne
// lit pas le nôtre) confirme aussi, mot de passe vidé.
export const confirmRedirect = (): string => `${location.origin}/callback?next=${encodeURIComponent(CHOOSE_PASSWORD)}`

export function authErrorMessage(err: { message?: string; code?: string } | null): string {
  if (err?.message && KNOWN.has(err.message)) return err.message
  return BY_CODE.get(err?.code ?? '') ?? 'Une erreur est survenue, réessaie.'
}

// Pseudo du compte et où le changer : une inscription déjà en attente pour l'adresse a pu en porter un autre que celui saisi (Task 27b).
// Sans pseudo (lecture en cours, ou en échec) : la place où il se voit.
export const usernameNote = (username: unknown): string => username
  ? `Ton pseudo est ${String(username)}\u00a0: tu peux le changer dans les paramètres.`
  : 'Ton pseudo se vérifie et se change dans les paramètres.'

// Vérification préalable (inscription, paramètres) : message de refus du pseudo (réservé, pris, invalide), ou null s'il est libre.
export async function usernameProblem(u: string): Promise<string | null> {
  const body = (await (await fetch(`/api/username-available?u=${encodeURIComponent(u)}`)).json()) as { available?: boolean; error?: string }
  return body.available === false ? body.error ?? null : null
}

// « Changer d'adresse » (Task 27) : l'inscription garde l'id du compte et 32 octets aléatoires ; GoTrue n'en reçoit que l'empreinte SHA-256
// (release_hash des métadonnées, rendue à qui réinscrit la même adresse), que POST /api/signup/release compare. crypto.subtle n'existe qu'en
// contexte sécurisé (HTTPS, localhost) : ailleurs, aucune clé, et le pseudo reste tenu par l'inscription en attente.
export async function releaseKey(): Promise<{ key: string; hash: string } | null> {
  if (!crypto.subtle) return null
  const key = hex(crypto.getRandomValues(new Uint8Array(32)))
  return { key, hash: hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))) }
}
