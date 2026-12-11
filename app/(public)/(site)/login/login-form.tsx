'use client'

import { ArrowRight } from 'lucide-react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useId, useState, type FormEvent } from 'react'
import { AuthAlt } from '@/components/auth/AuthLayout'
import { Field } from '@/components/auth/Field'
import { Submit } from '@/components/auth/Submit'
import { useCaptcha } from '@/components/auth/Turnstile'
import { link } from '@/components/ui/button'
import { fieldHint } from '@/components/ui/field'
import { Notice } from '@/components/ui/Notice'
import { VERIFY_EMAIL_KEY, authErrorMessage } from '@/lib/auth'
import { safeNext } from '@/lib/gate'
import { createBrowserSupabase } from '@/lib/supabase/browser'

export function LoginForm() {
  const router = useRouter()
  const captcha = useCaptcha()
  const errId = useId()
  const [error, setError] = useState<{ text: string; credentials: boolean } | null>(null)
  const [pending, setPending] = useState(false)
  const off = !captcha.token || pending
  // Identifiants refusés (M connexion--erreur) : les deux champs signalés, décrits par l'alerte ; le focus reste sur « Se connecter ».
  const bad = error?.credentials ? { 'aria-invalid': true, 'aria-describedby': errId } : {}

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (off) return
    const f = new FormData(e.currentTarget)
    const email = String(f.get('email'))
    setPending(true)
    setError(null)
    const { error } = await createBrowserSupabase().auth.signInWithPassword({
      email,
      password: String(f.get('password')),
      options: { captchaToken: captcha.take() },
    })
    // Chargement complet et non router.replace : le routeur garderait un préchargement fait sans session (/pulls redirigé
    // vers /login) et les pages gardées en mémoire (Activity, préférences) d'une autre session. `next` lu dans l'adresse
    // au moment de l'envoi : la page reste statique, sans Suspense.
    if (!error) return window.location.replace(safeNext(new URLSearchParams(location.search).get('next')))
    setPending(false)
    if (error.code === 'email_not_confirmed') {
      sessionStorage.setItem(VERIFY_EMAIL_KEY, email)
      return router.push('/verify-email')
    }
    setError({ text: authErrorMessage(error), credentials: error.code === 'invalid_credentials' })
  }

  return (
    <>
      <form method="post" onSubmit={submit} className="grid gap-3.5">
        {error && (
          <div id={errId}>
            <Notice kind="sale">{error.text}</Notice>
          </div>
        )}
        {/* Aide de M (connexion--erreur), hors de l'alerte : son texte reste le seul message. */}
        {error?.credentials && <p className={`-mt-2 ${fieldHint}`}>Vérifie tes informations, ou choisis un nouveau mot de passe.</p>}
        <Field id="email" label="Adresse courriel" type="email" autoComplete="email" {...bad} />
        <Field
          id="password"
          label="Mot de passe"
          type="password"
          autoComplete="current-password"
          reveal
          aside={<Link href="/forgot-password" className={link}>{'Mot de passe oublié\u202f?'}</Link>}
          {...bad}
        />
        {captcha.widget}
        <Submit off={off} busy={pending}>Se connecter</Submit>
      </form>
      <AuthAlt>
        {'Pas encore de compte\u202f?'}
        <Link href="/signup" className={`${link} gap-1`}>
          Créer un compte
          <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
      </AuthAlt>
    </>
  )
}

// ?error=invalid : lien d'e-mail refusé par /callback. Rendu au client sous Suspense, le formulaire reste statique.
export function CallbackError() {
  return useSearchParams().has('error') ? <Notice kind="sale">Lien invalide ou expiré</Notice> : null
}
