import { connection } from 'next/server'
import { cache } from 'react'

// Lecture serveur faite à la requête (connection : jamais au build ni au prérendu, où la base n'est pas là), une seule fois par requête
// (cache de React : le layout et la page qui la demandent tous deux la partagent).
export const perRequest = <T>(read: () => Promise<T>) => cache(async () => {
  await connection()
  return read()
})
