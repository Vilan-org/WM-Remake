import { route } from '@/lib/route'

// Barres de /achievements (M6c, Task 23, O7) : valeur et seuil de chaque succès, la valeur bornée au seuil (wm.achievements_progress, 2470).
export const GET = route({ fn: 'achievements_progress' })
