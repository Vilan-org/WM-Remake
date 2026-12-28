import 'server-only'
import { createClient } from '@supabase/supabase-js'

const create = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
})
let client: ReturnType<typeof create> | undefined

// Clé secrète (service_role) : seul rôle autorisé à exécuter wm.*. Jamais de session, donc rien d'un joueur dans ce client : un seul par
// processus, créé au premier appel. En créer un à chaque appel coûtait un quart du CPU de l'appel.
export const createAdminClient = () => (client ??= create())
