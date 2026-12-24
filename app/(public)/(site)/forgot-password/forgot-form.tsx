'use client'

import { ArrowLeft, Lock, Pencil, RotateCcw, Send } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { AddressChip, AuthAlt, AuthHead } from '@/components/auth/AuthLayout'
import { Field, FormError } from '@/components/auth/Field'
import { Submit } from '@/components/auth/Submit'
import { useCaptcha } from '@/components/auth/Turnstile'
import { line, link, quiet } from '@/components/ui/button'
import { authErrorMessage } from '@/lib/auth'
import { createBrowserSupabase } from '@/lib/supabase/browser'

// Retour à la connexion, au pied de chaque vue (M .auth-alt).
export function BackToLogin() {
  return (
    <AuthAlt>
      <Link href="/login" className={`${link} gap-1.5`}>
        <ArrowLeft aria-hidden="true" className="size-4" />
        Retour à la connexion
      </Link>
    </AuthAlt>
  )
}

export function ForgotForm() {
  const captcha = useCaptcha()
  const [error, setError] = useState<string | null>(null)
  // Adresse du dernier envoi réussi et nombre d'envois : la vue « Lien envoyé » (M mot-de-passe--envoye) remplace le formulaire.
  const [sent, setSent] = useState<{ email: string; n: number } | null>(null)
  // Adresse rendue au formulaire par « Changer d'adresse » : un objet neuf à chaque appui, pour que l'effet du focus reparte.
  const [changed, setChanged] = useState<{ email: string } | null>(null)
  const [pending, setPending] = useState(false)
  const h1 = useRef<HTMLHeadingElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const off = !captcha.token || pending

  // Le bouton pressé disparaît avec sa vue : le focus va au titre « Lien envoyé », ou au champ de l'adresse à changer (règle 11).
  const first = sent?.n === 1
  useEffect(() => {
    if (first) h1.current?.focus()
    else if (changed) field.current?.focus()
  }, [first, changed])

  async function send(email: string) {
    if (off) return
    setPending(true)
    setError(null)
    // redirectTo ne sert qu'à un gabarit gardé en ConfirmationURL (lien PKCE, D:954) : recovery.html mène à /callback sans lui.
    const { error } = await createBrowserSupabase().auth.resetPasswordForEmail(email, {
      redirectTo: `${location.origin}/callback?next=/reset-password`,
      captchaToken: captcha.take(),
    })
    setPending(false)
    if (error) setError(authErrorMessage(error))
    else setSent((s) => ({ email, n: (s?.n ?? 0) + 1 }))
  }

  // Une adresse fautive se corrige : la vue « Lien envoyé » est gardée par Activity, quitter la page ne la rouvrirait pas.
  function change() {
    if (pending || !sent) return
    setChanged({ email: sent.email })
    setSent(null)
    setError(null)
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    void send(String(new FormData(e.currentTarget).get('email')))
  }

  // Une seule région de statut, à la même place dans les deux vues (React la garde) et présente dès le premier rendu : son texte est
  // annoncé ; elle garde la phrase de l'envoi.
  return (
    <>
      {sent ? (
        <AuthHead title="Lien envoyé" icon={Send} h1={h1} />
      ) : (
        <AuthHead title="Mot de passe oublié" icon={Lock}>{'Nous t\'enverrons un lien pour choisir un nouveau mot de passe.'}</AuthHead>
      )}
      <p role="status" className="text-sm leading-normal text-[var(--color-foreground)]/70 empty:-mt-[18px]">
        {sent && `${sent.n > 1 ? 'Nouveau lien envoyé. ' : ''}Si un compte existe pour cette adresse, un lien vient d'être envoyé.`}
      </p>
      {sent ? (
        <>
          <AddressChip email={sent.email} />
          <p className="text-sm leading-normal text-[var(--color-foreground)]/70">
            {'Il n\'est pas arrivé\u202f? Regarde dans les indésirables, ou demandes-en un autre.'}
          </p>
          {error && <FormError>{error}</FormError>}
          {/* Jeton de vérification neuf (take) : le contrôle reste monté dans cette vue. */}
          {captcha.widget}
          <button type="button" onClick={() => send(sent.email)} aria-disabled={off} className={`${line} w-full`}>
            <RotateCcw aria-hidden="true" className="size-[18px]" />
            Renvoyer le lien
          </button>
          <button type="button" onClick={change} aria-disabled={pending || undefined} className={`${quiet} justify-self-center`}>
            <Pencil aria-hidden="true" className="size-[18px]" />
            Changer d&apos;adresse
          </button>
        </>
      ) : (
        <form method="post" onSubmit={submit} className="grid gap-3.5">
          <Field id="email" ref={field} label="Adresse courriel" type="email" autoComplete="email" defaultValue={changed?.email} />
          {captcha.widget}
          {error && <FormError>{error}</FormError>}
          <Submit off={off} busy={pending}>Envoyer le lien</Submit>
        </form>
      )}
      <BackToLogin />
    </>
  )
}
