import { signupReleaseCall } from '@/lib/admin-auth'
import { route } from '@/lib/route'
import { SignupRelease } from '@/lib/schemas'

// Sans session : « Changer d'adresse » de l'inscription libère le compte jamais confirmé que ce formulaire a créé (sa clé le prouve), pseudo
// compris, avant la nouvelle inscription (Task 27, O11) ; { released }, et auth_pending après une libération.
export const POST = route({
  fn: 'signup_release',
  auth: false,
  input: SignupRelease,
  args: (i) => ({ p_user_id: i.user_id, p_key: i.key }),
  call: signupReleaseCall,
})
