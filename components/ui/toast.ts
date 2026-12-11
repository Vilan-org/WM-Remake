import { apiOnce, UNSURE, unsure, userMessage } from '@/lib/api'

// Place des toasts : au-dessus de la barre basse au téléphone (M .toasts : 86 px), en bas de l'écran dès md, centrée sur la colonne à
// droite de la barre latérale (w-64). La région des toasts, et le message d'attente du retour de Checkout (ShopProvider).
export const TOAST_DOCK = 'pointer-events-none fixed inset-x-0 bottom-[calc(86px+env(safe-area-inset-bottom,0px))] z-[60] flex flex-col items-center gap-2 px-4 md:bottom-6 md:pl-64'
// Pastille sombre à bord accent (M .toast), pleine largeur au téléphone, 480 px au plus dès md.
export const TOAST = 'card-frame motion-safe:animate-fade-in-up px-4 py-3 text-sm font-medium w-full rounded-[14px] border-[var(--color-accent)]/40 bg-[var(--color-surface-light)] shadow-[0_18px_40px_-16px_rgb(0_0_0/0.9)] md:w-max md:max-w-[480px]'

// Message bref hors de React : il survit à la modale qui l'émet (défausse). Région role=status, donc aria-live polite.
export function toast(message: string, ms = 4000) {
  let region = document.getElementById('wm-toasts')
  if (!region) {
    region = document.createElement('div')
    region.id = 'wm-toasts'
    region.setAttribute('role', 'status')
    region.className = TOAST_DOCK
    document.body.append(region)
  }
  const el = document.createElement('p')
  el.className = TOAST
  el.textContent = message
  // Une région vide d'abord, le texte ensuite : certains lecteurs d'écran ignorent une région déjà remplie.
  const target = region
  setTimeout(() => target.append(el), 50)
  setTimeout(() => el.remove(), ms + 50)
}

// Échec d'une écriture dit en toast : le refus du serveur, ou l'issue incertaine (réseau, ≥ 500), sinon le repli.
export const toastFailure = (e: unknown, fallback = 'L\'action n\'a pas abouti.'): void => toast(userMessage(e, unsure(e) ? UNSURE : fallback))

// Écriture idempotente dite en toast (/friends, profil, fil de /dms) : son message (fixe, ou tiré de la réponse), l'issue incertaine sur un
// 2xx illisible (apiOnce rend null et garde la clé : la relance rejoue), ou son échec.
export async function toastWrite<T>(keys: Map<string, string>, intent: string, path: string, init: RequestInit,
  done: string | ((r: T) => string)): Promise<void> {
  try {
    const r = await apiOnce<T | null>(keys, intent, path, init)
    toast(r === null ? UNSURE : typeof done === 'string' ? done : done(r))
  } catch (e) {
    toastFailure(e)
  }
}
