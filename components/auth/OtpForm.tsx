'use client'

import { Pencil, RotateCcw, Send } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { authErrorMessage } from '@/lib/auth'
import { createBrowserSupabase } from '@/lib/supabase/browser'
import { line, quiet } from '@/components/ui/button'
import { controlFrame } from '@/components/ui/field'
import { Field, FormError } from './Field'
import { Submit } from './Submit'
import { useCaptcha } from './Turnstile'

// Code à 6 chiffres de la config Auth ; le champ en accepte 6 à 12 (R§2.1), en gros chiffres espacés (M .otp).
// mailButton : « Renvoyer le courriel » de la vue « Vérifie ta boîte » (M inscription--verifier), le même renvoi que « Renvoyer le code ».
// onChangeEmail : « Changer d'adresse » de l'étape du code (retour à l'étape 1, M inscription--code).
export function OtpForm({ email, onVerified, mailButton, onChangeEmail }: {
  email: string
  onVerified: () => void
  mailButton?: boolean
  onChangeEmail?: () => void
}) {
  const captcha = useCaptcha() // GoTrue protège aussi /resend
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  const [pending, setPending] = useState(false)

  async function verify(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (pending) return
    const token = String(new FormData(e.currentTarget).get('otp'))
    setPending(true)
    setError(null)
    const { error } = await createBrowserSupabase().auth.verifyOtp({ email, token, type: 'signup' })
    if (!error) return onVerified()
    setPending(false)
    setError(authErrorMessage(error))
  }

  async function resend() {
    if (pending || !captcha.token) return
    setPending(true)
    setError(null)
    setSent(false)
    const { error } = await createBrowserSupabase().auth.resend({ type: 'signup', email, options: { captchaToken: captcha.take() } })
    setPending(false)
    if (error) setError(authErrorMessage(error))
    else setSent(true)
  }

  const resendOff = pending || !captcha.token
  return (
    <form method="post" onSubmit={verify} className="grid gap-3.5">
      <Field
        id="signup-otp-code"
        name="otp"
        label="Code de vérification"
        hint="Le code figure dans le courriel."
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="\d{6,12}"
        maxLength={12}
        // Cadre de control en gros chiffres ; w-full : la largeur propre d'un champ en 26 px (20 caractères) dépasserait un écran de 360 px.
        className={`${controlFrame} h-[60px] w-full min-w-0 pl-[0.3em] text-center font-[family-name:var(--font-heading)] text-[26px] font-bold tracking-[0.3em] tabular-nums`}
      />
      {error && <FormError>{error}</FormError>}
      <Submit off={pending}>Valider le code</Submit>
      {mailButton && (
        <button type="button" onClick={resend} aria-disabled={resendOff} className={`${line} w-full`}>
          <Send aria-hidden="true" className="size-[18px]" />
          Renvoyer le courriel
        </button>
      )}
      <div className="flex flex-wrap justify-center gap-x-2 gap-y-1">
        <button type="button" onClick={resend} aria-disabled={resendOff} className={quiet}>
          <RotateCcw aria-hidden="true" className="size-[18px]" />
          Renvoyer le code
        </button>
        {onChangeEmail && (
          <button type="button" onClick={onChangeEmail} className={quiet}>
            <Pencil aria-hidden="true" className="size-[18px]" />
            Changer d&apos;adresse
          </button>
        )}
      </div>
      {captcha.widget}
      <p role="status" className="text-center text-sm text-[var(--color-foreground)]/70">
        {sent && 'Nouveau code envoyé.'}
      </p>
    </form>
  )
}
