import type { BattleList } from '@/components/battle/types'
import { toast, toastFailure } from '@/components/ui/toast'
import { api, ApiError, apiOnce, calendarTz } from './api'

// Batailles du joueur, avec son quota de défis et les règles (lobby, arène, aides du classement), dans le fuseau du navigateur : sans
// l'en-tête, le quota suivrait Paris. À chaque appelant de tenir un 2xx illisible pour un échec.
export const readBattleList = () => api<BattleList | null>('/api/battles', { headers: calendarTz() })

// « Défier » un ami (lobby, profil, C17) : une Idempotency-Key par ami, gardée tant que l'issue est inconnue (apiOnce), le quota suivant le
// fuseau du navigateur. Une bataille déjà ouverte avec lui (409 + battle_id) n'est pas un échec : on y mène. Un 2xx au corps illisible ou
// sans id lève une Error simple, que unsure() tient pour incertaine.
export async function challengeFriend(keys: Map<string, string>, opponentId: string): Promise<{ id: string; existing: boolean }> {
  let r: { id?: unknown } | null
  try {
    r = await apiOnce<{ id?: unknown } | null>(keys, `challenge:${opponentId}`, '/api/battles', {
      method: 'POST',
      body: JSON.stringify({ opponent_id: opponentId }),
      headers: calendarTz(),
    })
  } catch (e) {
    const id = e instanceof ApiError && e.status === 409 ? (e.body as { battle_id?: unknown } | null)?.battle_id : undefined
    if (typeof id === 'string') return { id, existing: true }
    throw e
  }
  if (typeof r?.id !== 'string') throw new Error('Réponse du défi illisible')
  return { id: r.id, existing: false }
}

// Suite d'un défi abouti (lobby, profil, PF19) : l'arène seulement si la page est encore affichée (une réponse tardive n'emmène pas
// ailleurs un joueur parti entre-temps), et toujours le toast.
export function afterChallenge(router: { push: (href: string) => void }, res: { id: string; existing: boolean }, username: string,
  onScreen: boolean): void {
  if (onScreen) router.push(`/battle/${res.id}`)
  toast(res.existing ? `Une bataille est déjà en cours avec ${username}.` : `Défi envoyé à ${username}.`)
}

// « Défier » dit en toast (menu d'un ami de /friends, en-tête d'un fil de /dms) : la suite d'un défi abouti, la page lue après la réponse
// (onScreen), ou son refus ou son issue incertaine.
export async function challengeToast(router: { push: (href: string) => void }, keys: Map<string, string>, p: { id: string; username: string },
  onScreen: { current: boolean }): Promise<void> {
  try {
    afterChallenge(router, await challengeFriend(keys, p.id), p.username, onScreen.current)
  } catch (e) {
    toastFailure(e, 'Le défi n\'a pas abouti.')
  }
}
