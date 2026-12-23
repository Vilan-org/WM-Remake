import type { Metadata } from 'next'
import { AuthPage } from '@/components/auth/AuthLayout'
import { BackAside } from '../asides'
import { ResetForm } from './reset-form'

export const metadata: Metadata = { title: 'Nouveau mot de passe' }

// Maquette mot-de-passe--nouveau et --expire : le h1 change avec l'état du lien, il est rendu par ResetForm.
export default function ResetPasswordPage() {
  return (
    <AuthPage aside={<BackAside />}>
      <ResetForm />
    </AuthPage>
  )
}
