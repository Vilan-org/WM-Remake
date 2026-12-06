import { route } from '@/lib/route'
import { CollectionPage } from '@/lib/schemas'

// « Nouvelles » (M6c) : copies obtenues depuis l'avant-dernière visite, même forme que /api/my-collection.
export const GET = route({ fn: 'my_collection_new', input: CollectionPage, args: (i) => ({ p_page: i.page, p_limit: i.limit }) })
