import type { Metadata } from 'next'
import { AuthPage } from '@/components/auth/AuthLayout'
import { BackAside } from '../asides'
import { ForgotForm } from './forgot-form'

export const metadata: Metadata = { title: 'Mot de passe oublié' }

// Maquette mot-de-passe.html (défaut, --envoye) : le h1 change avec la vue, il est rendu par ForgotForm.
export default function ForgotPasswordPage() {
  return (
    <AuthPage aside={<BackAside />}>
      <ForgotForm />
    </AuthPage>
  )
}
