'use client'

import { ArrowRight, LogIn, UserPlus } from 'lucide-react'
import Link from 'next/link'
import { useSyncExternalStore } from 'react'
import { AddressChip, AuthAlt } from '@/components/auth/AuthLayout'
import { OtpForm } from '@/components/auth/OtpForm'
import { link, line } from '@/components/ui/button'
import { CHOOSE_PASSWORD, VERIFY_EMAIL_KEY } from '@/lib/auth'

const noop = () => () => {}
const TEXT = 'text-sm leading-normal text-[var(--color-foreground)]/70'

export function VerifyEmail() {
  // Posée par /login (compte non confirmé). undefined au rendu serveur et à l'hydratation : rien d'envoyable dans le HTML statique ;
  // une place de la hauteur du formulaire, pour que rien ne saute.
  const email = useSyncExternalStore(noop, () => sessionStorage.getItem(VERIFY_EMAIL_KEY), () => undefined)
  if (email === undefined) return <div aria-hidden="true" className="min-h-[360px]" />
  if (!email) {
    return (
      <>
        <p className={TEXT}>On ne retrouve pas l&apos;adresse à vérifier. Connecte-toi pour recevoir un nouveau code, ou crée ton compte.</p>
        <div className="grid gap-2.5 md:grid-cols-2">
          <Link href="/login" className={line}>
            <LogIn aria-hidden="true" className="size-[18px]" />
            Se connecter
          </Link>
          <Link href="/signup" className={line}>
            <UserPlus aria-hidden="true" className="size-[18px]" />
            Créer un compte
          </Link>
        </div>
      </>
    )
  }
  return (
    <>
      <AddressChip email={email} />
      <p className={TEXT}>{'Saisis le code du courriel qu\'on vient de t\'envoyer. Il n\'est pas arrivé\u202f? Regarde dans les indésirables, ou demandes-en un autre.'}</p>
      {/* Une autre adresse (page réaffichée par Activity) : formulaire neuf, sans le code, l'erreur ni le « Nouveau code envoyé » de l'ancienne. */}
      <OtpForm
        key={email}
        email={email}
        mailButton
        onVerified={() => {
          sessionStorage.removeItem(VERIFY_EMAIL_KEY)
          // Aucun mot de passe en mémoire ici : le joueur choisit le sien. Chargement complet (voir LoginForm).
          window.location.replace(CHOOSE_PASSWORD)
        }}
      />
      <AuthAlt>
        {'Ce n\'est pas ton adresse\u202f?'}
        <Link href="/signup" className={`${link} gap-1`}>
          Changer d&apos;adresse
          <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
      </AuthAlt>
    </>
  )
}
