'use client'

import type { User } from '@supabase/supabase-js'
import { ArrowRight, Check, MailCheck } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useRef, useState, type FocusEvent, type FormEvent } from 'react'
import { AddressChip, AuthAlt, AuthHead } from '@/components/auth/AuthLayout'
import { Field } from '@/components/auth/Field'
import { OtpForm } from '@/components/auth/OtpForm'
import { Submit } from '@/components/auth/Submit'
import { useCaptcha } from '@/components/auth/Turnstile'
import { SECTIONS } from '@/components/settings/sections'
import { line, link, linkAccent, playBlock } from '@/components/ui/button'
import { Notice } from '@/components/ui/Notice'
import { api, unsure, userMessage } from '@/lib/api'
import { CHOOSE_PASSWORD, TERMS_VERSION, authErrorMessage, releaseKey, usernameNote, usernameProblem } from '@/lib/auth'
import { createBrowserSupabase } from '@/lib/supabase/browser'

// supabase-js envoie X-Supabase-Api-Version : GoTrue masque alors le refus du trigger sous ce message (500, sans code côté client).
const MASKED_TRIGGER = 'Database error saving new user'

// Libération de l'inscription en attente refusée, ou faite sans la suppression GoTrue (auth_pending : l'ancien compte vit encore, et la
// même adresse le ferait rendre par GoTrue) ; réponse perdue ou 5xx sans code : elle a peut-être eu lieu. La relance est sûre (released
// reste vrai tant que GoTrue n'a pas fini, puis faux).
const RELEASE_FAILED = 'Ton inscription en attente n\'a pas pu être annulée, réessaie.'
const RELEASE_UNSURE = 'L\'annulation de ton inscription en attente n\'a pas été confirmée\u00a0: elle a peut-être eu lieu. Réessaie, rien ne sera fait deux fois.'

// Adresse confirmée, mais mot de passe du formulaire non enregistré (refusé, ou réponse perdue), ou pseudo saisi sans verdict du serveur.
const PASSWORD_LEFT = 'L\'enregistrement de ton mot de passe n\'a pas été confirmé. Choisis-le maintenant\u00a0: sans lui, tu ne pourras pas te reconnecter.'
const USERNAME_UNSURE = 'Le pseudo que tu as saisi n\'est peut-être pas celui de ton compte\u00a0: vérifie-le dans les paramètres.'

// Case de 22 px, toute la ligne cliquable sur 44 px au moins (M .check).
const checkbox = '-mx-3 flex min-h-11 cursor-pointer items-start gap-3 rounded-xl px-3 py-2.5 text-[13.5px] leading-[1.45] text-[var(--color-foreground)]/80 hover:bg-[var(--color-surface-light)]'
const box = 'mt-px size-[22px] shrink-0 accent-[var(--color-accent)]'

// Étapes de l'inscription (M ol.steps) : le compte, puis le code ; aria-current sur l'étape en cours, une coche sur l'étape faite.
function Steps({ at }: { at: 1 | 2 }) {
  return (
    <ol aria-label={'Étapes de l\'inscription'} className="flex flex-wrap items-center gap-2 text-[12.5px] font-semibold text-[var(--color-foreground)]/60">
      {['Ton compte', 'Code reçu par courriel'].map((label, i) => {
        const n = i + 1
        const cur = n === at
        return (
          <li
            key={label}
            aria-current={cur ? 'step' : undefined}
            className={`inline-flex items-center gap-[7px] ${i ? 'before:mr-px before:h-[1.5px] before:w-[22px] before:bg-[var(--color-border)] before:content-[\'\']' : ''} ${cur ? 'text-[var(--color-foreground)]' : ''}`}
          >
            <span
              aria-hidden="true"
              className={`grid size-[22px] place-items-center rounded-full font-[family-name:var(--font-heading)] text-[11.5px] font-extrabold ${
                cur ? 'bg-[var(--color-accent)] text-[var(--color-accent-foreground)]' : n < at ? 'bg-[var(--color-accent)]/16 text-[var(--color-accent-light)]' : 'bg-[var(--color-surface-light)] text-[var(--color-foreground)]/70'
              }`}
            >
              {n < at ? <Check className="size-[13px]" strokeWidth={3} /> : n}
            </span>
            {label}
          </li>
        )
      })}
    </ol>
  )
}

export function SignupForm() {
  const captcha = useCaptcha()
  const [usernameError, setUsernameError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  // Valeurs envoyées : l'étape du code les lit ; « Changer d'adresse » (changed) les rend au formulaire, sauf le mot de passe, gardé en
  // mémoire seulement pour être enregistré une fois l'adresse confirmée.
  const [sent, setSent] = useState<{ username: string; email: string; password: string } | null>(null)
  // Ce qui reste à faire une fois l'adresse confirmée ; null : rien, ou pas encore confirmée.
  const [left, setLeft] = useState<{ password: boolean; username: string | null } | null>(null)
  // Inscription en attente créée par ce formulaire (id GoTrue et clé, Task 27) : le prochain envoi la libère d'abord, pseudo compris.
  // null sans clé (hors contexte sécurisé) : le pseudo reste tenu par elle, l'avis demande d'en choisir un autre.
  const [held, setHeld] = useState<{ id: string; key: string } | null>(null)
  const [step, setStep] = useState<1 | 2>(1)
  const [changed, setChanged] = useState(false)
  const check = useRef<ReturnType<typeof setTimeout>>(undefined)
  const h1 = useRef<HTMLHeadingElement>(null)
  const emailField = useRef<HTMLInputElement>(null)
  const off = !captcha.token || pending || !!usernameError

  // À chaque changement d'étape, le bouton qui l'a demandée disparaît : le focus va au titre de l'étape du code ou d'« Adresse confirmée »,
  // au champ de l'adresse au retour (jamais sur body, règle 11).
  useEffect(() => {
    if (step === 2) h1.current?.focus()
    else if (changed) emailField.current?.focus()
  }, [step, changed, left])

  // Vérification préalable du pseudo ; la réponse d'une ancienne valeur, ou d'un formulaire déjà parti à l'étape du code, est ignorée.
  function checkUsername(e: FocusEvent<HTMLInputElement>) {
    const input = e.currentTarget
    const u = input.value
    clearTimeout(check.current)
    // Le pseudo de l'inscription en attente est pris par elle, jusqu'à sa libération au prochain envoi.
    if (!u || (held && u.toLowerCase() === sent?.username.toLowerCase())) return
    check.current = setTimeout(async () => {
      // Réseau en échec : le trigger d'inscription vérifie de toute façon.
      const problem = await usernameProblem(u).catch(() => null)
      if (input.isConnected && input.value === u) setUsernameError(problem)
    }, 300)
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (off) return
    const f = new FormData(e.currentTarget)
    const [username, address, password] = ['username', 'email', 'password'].map((k) => String(f.get(k)))
    setPending(true)
    setError(null)
    if (held) {
      // Corps illisible (null) : issue incertaine, comme une réponse perdue.
      const body = JSON.stringify({ user_id: held.id, key: held.key })
      const problem = await api<{ auth_pending?: boolean } | null>('/api/signup/release', { method: 'POST', body })
        .then((r) => (!r ? RELEASE_UNSURE : r.auth_pending ? RELEASE_FAILED : null), (err: unknown) => userMessage(err, unsure(err) ? RELEASE_UNSURE : RELEASE_FAILED))
      if (problem) {
        setPending(false)
        return setError(problem)
      }
    }
    const release = await releaseKey()
    const { data, error } = await createBrowserSupabase().auth.signUp({
      email: address,
      password,
      options: {
        data: { username, age_confirmed: true, terms_version: TERMS_VERSION, ...(release && { release_hash: release.hash }) },
        captchaToken: captcha.take(),
        // Notre courriel ne porte que le code ; un modèle à lien (celui de GoTrue, s'il ne lit pas le nôtre) confirme aussi, mot de passe vidé.
        emailRedirectTo: `${location.origin}/callback?next=${encodeURIComponent(CHOOSE_PASSWORD)}`,
      },
    })
    if (!error) {
      setPending(false)
      // Adresse déjà en attente (autre onglet, rechargement) : GoTrue rend ce compte-là, métadonnées comprises ; tenu si l'empreinte est la nôtre.
      setHeld(release && data.user?.user_metadata.release_hash === release.hash ? { id: data.user.id, key: release.key } : null)
      setSent({ username, email: address, password })
      // Vérification partie avant l'envoi et revenue pendant : « déjà pris » par ce compte-ci, « Changer d'adresse » en resterait bloqué.
      setUsernameError(null)
      return setStep(2)
    }
    // Refus masqué du trigger : le consentement étant garanti par le formulaire, seul le pseudo peut en être la cause.
    const problem = error.message === MASKED_TRIGGER ? await usernameProblem(username).catch(() => null) : null
    setPending(false)
    if (problem) setUsernameError(problem)
    else setError(authErrorMessage(error))
  }

  // Adresse prouvée : seuls le mot de passe et le pseudo saisis ici valent. La confirmation a vidé tout mot de passe posé avant elle (2520) ;
  // GoTrue a pu rendre une inscription déjà en attente pour l'adresse, avec un autre pseudo. Rien n'en est dit avant la confirmation.
  async function verified(user: User | null) {
    if (!sent) return
    const { error } = await createBrowserSupabase().auth.updateUser({ password: sent.password })
    const current: unknown = user?.user_metadata.username
    const problem = current === sent.username ? null : await api<object | null>('/api/settings/username', { method: 'POST', body: JSON.stringify({ username: sent.username }) })
      .then((r) => (r ? null : USERNAME_UNSURE), (err: unknown) =>
        unsure(err) ? USERNAME_UNSURE : `${userMessage(err, 'Ce pseudo est refusé').replace(/\.$/, '')}. ${usernameNote(current)}`)
    // Chargement complet (voir LoginForm) : un /pulls préchargé sans session rendrait /login depuis le cache du routeur.
    if (!error && !problem) return window.location.replace('/pulls')
    setLeft({ password: !!error, username: problem })
  }

  const back = (
    <AuthAlt>
      {'Déjà un compte\u202f?'}
      <Link href="/login" className={`${link} gap-1`}>
        Se connecter
        <ArrowRight aria-hidden="true" className="size-4" />
      </Link>
    </AuthAlt>
  )

  if (left) {
    return (
      <>
        <AuthHead title="Adresse confirmée" icon={MailCheck} h1={h1}>Ton compte est activé.</AuthHead>
        {left.password && <Notice kind="sale">{PASSWORD_LEFT}</Notice>}
        {left.username && <Notice kind="sale">{left.username}</Notice>}
        {left.password ? (
          <Link href={CHOOSE_PASSWORD} className={playBlock}>Choisir mon mot de passe</Link>
        ) : (
          <>
            {/* Chargements complets, comme après toute connexion : aucune page gardée d'une autre session. */}
            <a href="/pulls" className={playBlock}>Continuer</a>
            <a href={`/settings#${SECTIONS.profile.id}`} className={line}>Changer de pseudo</a>
          </>
        )}
      </>
    )
  }

  if (step === 2 && sent) {
    return (
      <>
        <Steps at={2} />
        <AuthHead title="Saisis le code" h1={h1}>
          {'On a envoyé un code à l\'adresse ci-dessous. Saisis-le pour activer ton compte.'}
        </AuthHead>
        <AddressChip email={sent.email} />
        <OtpForm
          email={sent.email}
          onVerified={verified}
          onChangeEmail={() => {
            setChanged(true)
            setStep(1)
          }}
        />
        {back}
      </>
    )
  }

  return (
    <>
      <Steps at={1} />
      <AuthHead title="Inscription">{'Collectionne des cartes Wikipédia, ouvre des paquets et affronte tes amis\u202f!'}</AuthHead>
      {/* Retour de l'étape du code sans clé : le compte en attente garde son pseudo. */}
      {changed && !held && <Notice kind="info">{'Ton pseudo reste réservé par l\'inscription en attente\u00a0: choisis-en un autre avec ta nouvelle adresse.'}</Notice>}
      <form id="signup-form" method="post" onSubmit={submit} className="avec-socle grid gap-3.5">
        <Field
          id="username"
          label="Pseudo"
          autoComplete="username"
          minLength={3}
          maxLength={24}
          hint={'3 à 24 caractères. C\'est le nom que voient les autres joueurs.'}
          defaultValue={held ? sent?.username : undefined}
          error={usernameError}
          onBlur={checkUsername}
          onChange={() => setUsernameError(null)}
        />
        <Field id="email" ref={emailField} label="Adresse courriel" type="email" autoComplete="email" defaultValue={sent?.email} />
        <Field id="password" label="Mot de passe" type="password" autoComplete="new-password" minLength={6} reveal />
        <div className="grid gap-1">
          <label className={checkbox}>
            <input type="checkbox" name="age" required className={box} />
            <span>Je confirme avoir au moins 18 ans et je comprends que les cartes proviennent de Wikipédia et peuvent inclure du contenu sensible.</span>
          </label>
          <label className={checkbox}>
            <input type="checkbox" name="terms" required className={box} />
            <span>
              J&apos;accepte les <Link href="/terms" className={linkAccent}>Conditions d&apos;utilisation</Link> et les{' '}
              <Link href="/rules" className={linkAccent}>Règles de la communauté</Link>.
            </span>
          </label>
        </div>
        {captcha.widget}
        {error && <Notice kind="sale">{error}</Notice>}
        <Submit off={off} busy={pending}>Créer mon compte</Submit>
      </form>
      {back}
    </>
  )
}
