import type { Metadata } from 'next'
import { Lock } from 'lucide-react'
import { AuthHead, AuthPage } from '@/components/auth/AuthLayout'
import { GateForm } from './gate-form'

// Seule page servie devant la porte : titre absolu, sans la marque (qui peut être celle d'origine). Hors du gabarit public (ni en-tête ni
// pied, qui portent la marque) : une carte seule (M .auth.seul).
export const metadata: Metadata = { title: { absolute: 'Démo privée' } }

export default function GatePage() {
  return (
    <AuthPage>
      <AuthHead title="Démo privée" icon={Lock} />
      <GateForm />
    </AuthPage>
  )
}
