import { route } from '@/lib/route'

// Objectifs du jour (M6c, Task 20) : jour compté dans le fuseau du joueur (x-wiki-calendar-tz), comme le Paquet PRO du jour.
export const GET = route({ fn: 'quest_state', args: (_, { tz }) => ({ p_tz: tz }) })
