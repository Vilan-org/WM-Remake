'use client'

import { Lock, TriangleAlert } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useState, type FormEvent } from 'react'
import { AuthHead } from '@/components/auth/AuthLayout'
import { Field, FormError } from '@/components/auth/Field'
import { Submit } from '@/components/auth/Submit'
import { playBlock } from '@/components/ui/button'
import { authErrorMessage } from '@/lib/auth'
import { createBrowserSupabase } from '@/lib/supabase/browser'
import { BackToLogin } from '../forgot-password/forgot-form'

export function ResetForm() {
  const [state, setState] = useState<'loading' | 'invalid' | 'ready'>('loading')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  // Session posée par /callback ; ?error vient d'un échange de code refusé. Lus après l'hydratation : la page reste statique.
  useEffect(() => {
    const failed = new URLSearchParams(location.search).has('error')
    void createBrowserSupabase().auth.getSession().then(({ data }) => setState(failed || !data.session ? 'invalid' : 'ready'))
  }, [])

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (pending) return
    setPending(true)
    setError(null)
    const { error } = await createBrowserSupabase().auth.updateUser({ password: String(new FormData(e.currentTarget).get('password')) })
    // Chargement complet (voir LoginForm) : ni préchargement fait sans session ni page gardée d'une autre session.
    if (!error) return window.location.replace('/pulls')
    setPending(false)
    setError(authErrorMessage(error))
  }

  // Lien refusé (M mot-de-passe--expire) : le titre dit l'état ; l'alerte n'en garde que le texte (a11y READY, e2e/auth.spec.ts), la phrase
  // d'aide reste hors d'elle.
  if (state === 'invalid') {
    return (
      <>
        <AuthHead title={<span role="alert">Lien invalide ou expiré</span>} icon={TriangleAlert} danger>
          Ce lien ne permet plus de choisir un nouveau mot de passe. Demandes-en un autre avec ton adresse courriel.
        </AuthHead>
        <Link href="/forgot-password" className={playBlock}>
          Demander un nouveau lien
        </Link>
        <BackToLogin />
      </>
    )
  }
  return (
    <>
      <AuthHead title="Nouveau mot de passe" icon={Lock}>
        {'Choisis le nouveau mot de passe de ton compte. Il remplace l\'ancien dès que tu l\'enregistres.'}
      </AuthHead>
      {/* Lecture de la session en cours : la place du formulaire, pour que rien ne saute. */}
      {state === 'loading' ? (
        <div aria-hidden="true" className="min-h-[136px]" />
      ) : (
        <form method="post" onSubmit={submit} className="grid gap-3.5">
          <Field id="password" label="Nouveau mot de passe" type="password" autoComplete="new-password" minLength={6} reveal />
          {error && <FormError>{error}</FormError>}
          <Submit off={pending}>Enregistrer le mot de passe</Submit>
        </form>
      )}
      <BackToLogin />
    </>
  )
}
