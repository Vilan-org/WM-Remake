'use client'

import { Lock, TriangleAlert } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useState, type FormEvent } from 'react'
import { AuthHead } from '@/components/auth/AuthLayout'
import { Field, FormError } from '@/components/auth/Field'
import { Submit, useHydrated } from '@/components/auth/Submit'
import { playBlock } from '@/components/ui/button'
import { authErrorMessage, usernameNote } from '@/lib/auth'
import { ownRow } from '@/lib/reads'
import { createBrowserSupabase } from '@/lib/supabase/browser'
import { BackToLogin } from '../forgot-password/forgot-form'

const has = (param: string) => new URLSearchParams(location.search).has(param)

export function ResetForm() {
  const [state, setState] = useState<'loading' | 'invalid' | 'ready'>('loading')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  // Adresse tout juste confirmée (CHOOSE_PASSWORD) : le compte n'a plus de mot de passe (2520), ou celui dont la réponse s'est perdue.
  const confirmed = useHydrated() && has('confirmed')
  const [name, setName] = useState<string>()

  // Session posée par /callback ou par la confirmation ; ?error vient d'un échange de code refusé. Lus après l'hydratation : la page reste
  // statique.
  useEffect(() => {
    const failed = has('error')
    void createBrowserSupabase().auth.getSession().then(async ({ data }) => {
      if (failed || !data.session) return setState('invalid')
      setName((await ownRow<{ username: string }>('username'))?.username)
      setState('ready')
    })
  }, [])

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (pending) return
    setPending(true)
    setError(null)
    const { error } = await createBrowserSupabase().auth.updateUser({ password: String(new FormData(e.currentTarget).get('password')) })
    // Chargement complet (voir LoginForm) : ni préchargement fait sans session ni page gardée d'une autre session.
    // same_password après une confirmation : il était enregistré, sa réponse seule s'était perdue.
    if (!error || (confirmed && error.code === 'same_password')) return window.location.replace('/pulls')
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
        {confirmed
          ? 'Ton adresse est confirmée. Choisis le mot de passe de ton compte\u00a0: sans lui, tu ne pourras pas te reconnecter.'
          : 'Choisis le nouveau mot de passe de ton compte. Il remplace l\'ancien dès que tu l\'enregistres.'}
      </AuthHead>
      {name && <p className="text-sm leading-normal wrap-anywhere text-[var(--color-foreground)]/70">{usernameNote(name)}</p>}
      {/* Lecture de la session en cours : la place du formulaire, pour que rien ne saute. */}
      {state === 'loading' ? (
        <div aria-hidden="true" className="min-h-[196px]" />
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
