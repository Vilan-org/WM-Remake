import type { Metadata } from 'next'
import { Mail } from 'lucide-react'
import { Suspense } from 'react'
import { AuthHead, AuthPage } from '@/components/auth/AuthLayout'
import { brand } from '@/lib/brand'
import { FanAside, FanAsideView } from '../asides'
import { VerifyEmail } from './verify-email'

export const metadata: Metadata = { title: 'Vérifier l\'e-mail' }

// Vue « Vérifie ta boîte » (M inscription--verifier, --verifier-sans-adresse) : le courriel porte un code, pas de lien à suivre.
export default function VerifyEmailPage() {
  return (
    <AuthPage
      aside={
        <Suspense fallback={<FanAsideView s={null} r={null} />}>
          <FanAside />
        </Suspense>
      }
    >
      <AuthHead title={'Vérifier l\'e-mail'} icon={Mail}>{`Confirme ton adresse e-mail pour activer ton compte ${brand.name}.`}</AuthHead>
      <VerifyEmail />
    </AuthPage>
  )
}
