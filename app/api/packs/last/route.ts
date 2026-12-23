import { route } from '@/lib/route'

// « Ton dernier paquet » de /pulls (M6c, Task 18) : date et cartes du dernier paquet ouvert.
export const GET = route({ fn: 'last_pack' })
