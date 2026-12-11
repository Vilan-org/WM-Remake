import { accentFill, offFill } from '@/components/ui/button'

// Bouton d'enregistrement de /settings (pseudo, bio, mot de passe), inactif en aria-disabled quand rien n'est à faire. Jamais disabled sur un
// bouton qui peut garder le focus : aria-disabled et une garde (le navigateur poserait le focus sur body).
export const save = `inline-flex min-h-11 items-center justify-center self-start rounded-xl ${accentFill} px-4 text-sm font-semibold ${offFill} disabled:cursor-wait`
// Enregistrement réussi (role=status) ; vide, hors du flux (aucun écart de pile), gardé dans l'arbre d'accessibilité.
export const ok = 'text-sm font-medium text-[var(--color-accent-light)] empty:absolute'
