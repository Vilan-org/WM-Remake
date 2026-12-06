import { route } from '@/lib/route'

// Visite de /collection (M6c) : remet à zéro le compteur de la coquille et fixe le début des « Nouvelles ».
export const POST = route({ fn: 'collection_seen', idem: true })
