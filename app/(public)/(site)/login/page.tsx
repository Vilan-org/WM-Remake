import type { Metadata } from 'next'
import { Suspense } from 'react'
import { AuthHead, AuthPage } from '@/components/auth/AuthLayout'
import { PackAside } from '../asides'
import { CallbackError, LoginForm } from './login-form'

// « Connexion — {marque} » par le gabarit de titre du layout racine.
export const metadata: Metadata = { title: 'Connexion' }

// Maquette connexion.html : carte et aparté « Tes paquets t'attendent » (recharge et réserve lues par wm.public_rules).
export default function LoginPage() {
  return (
    <AuthPage socle aside={<PackAside />}>
      <AuthHead title="Connexion">Retrouve ta collection et les paquets qui se sont rechargés.</AuthHead>
      <Suspense>
        <CallbackError />
      </Suspense>
      <LoginForm />
    </AuthPage>
  )
}
