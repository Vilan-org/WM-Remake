import { api } from '@/lib/api'

// Une vérification des succès par 5 min et par onglet (J12), que l'appel vienne de la coquille ou de /achievements ; le serveur limite
// aussi (achievements.check_interval_s). Au niveau du module : l'horloge survit à Activity, un rechargement repart de zéro.
const CHECK_EVERY_MS = 5 * 60_000
let lastCheck = 0
let last: Promise<number | null> | null = null

// Succès débloqués par le dernier envoi, null sur un échec (429 compris : rien ne s'affiche, aucun nouvel essai avant 5 min). Dans la
// fenêtre, la même promesse sans nouvel envoi : chaque appelant connaît `unlocked`.
export function checkAchievements(): Promise<number | null> {
  if (last && Date.now() - lastCheck < CHECK_EVERY_MS) return last
  lastCheck = Date.now()
  last = api<{ unlocked?: number } | null>('/api/achievements/check', { method: 'POST', body: JSON.stringify({ event: 'achievements_sync' }) })
    .then((r) => (typeof r?.unlocked === 'number' ? r.unlocked : null), () => null)
  return last
}
