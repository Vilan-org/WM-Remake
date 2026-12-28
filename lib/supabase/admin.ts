import 'server-only'
import { createClient } from '@supabase/supabase-js'

const create = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
})
type Client = ReturnType<typeof create>
// Le type ne laisse de `auth` que l'API admin : une connexion ouverte sur ce client partagé remplacerait la clé secrète pour tout le monde.
type Admin = Omit<Client, 'auth'> & { auth: Pick<Client['auth'], 'admin'> }
let client: Admin | undefined

// Clé secrète (service_role) : seul rôle autorisé à exécuter wm.*. Jamais de session, donc rien d'un joueur : un seul client par processus,
// créé au premier appel. En créer un à chaque appel coûtait un quart du CPU de l'appel.
export const createAdminClient = (): Admin => (client ??= create())
