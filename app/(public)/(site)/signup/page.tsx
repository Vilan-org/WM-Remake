import type { Metadata } from 'next'
import { Suspense } from 'react'
import { AuthPage } from '@/components/auth/AuthLayout'
import { FanAside, FanAsideView } from '../asides'
import { SignupForm } from './signup-form'

// « Inscription — {marque} » par le gabarit de titre du layout racine.
export const metadata: Metadata = { title: 'Inscription' }

// Maquette inscription.html : étapes, carte et aparté en éventail (cartes réelles, lues à la requête sous Suspense). Le h1 change avec
// l'étape : il est rendu par SignupForm.
export default function SignupPage() {
  return (
    <AuthPage
      aside={
        <Suspense fallback={<FanAsideView s={null} r={null} />}>
          <FanAside />
        </Suspense>
      }
    >
      <SignupForm />
    </AuthPage>
  )
}
