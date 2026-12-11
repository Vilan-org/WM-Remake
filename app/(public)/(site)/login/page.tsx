import type { Metadata } from 'next'
import { Layers, Timer } from 'lucide-react'
import { Suspense } from 'react'
import { AuthAside, AuthHead, AuthPage } from '@/components/auth/AuthLayout'
import { rule } from '@/components/ui/RuleList'
import { PackScene } from '../scenes'
import { CallbackError, LoginForm } from './login-form'

// « Connexion — {marque} » par le gabarit de titre du layout racine.
export const metadata: Metadata = { title: 'Connexion' }

// Maquette connexion.html : carte et aparté « Tes paquets t'attendent ». Ses chiffres (période, réserve, taille) viennent de wm.config,
// sans lecture publique avant la Task 27 : variante sans donnée.
export default function LoginPage() {
  return (
    <AuthPage
      socle
      aside={
        <AuthAside
          title={'Tes paquets t\'attendent'}
          scene={<PackScene />}
          facts={[
            [Timer, 'soft', rule('Un paquet gratuit se recharge régulièrement', ', même quand tu n\'es pas là.')],
            [Layers, 'soft', rule('Ta réserve les garde', 'jusqu\'à ce que tu viennes les ouvrir.')],
          ]}
        />
      }
    >
      <AuthHead title="Connexion">Retrouve ta collection et les paquets qui se sont rechargés.</AuthHead>
      <Suspense>
        <CallbackError />
      </Suspense>
      <LoginForm />
    </AuthPage>
  )
}
