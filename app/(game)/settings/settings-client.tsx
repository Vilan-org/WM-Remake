'use client'

import { Check, EyeOff, Globe, Info, Lock, LogOut, Mail, Pencil, Volume2, type LucideIcon } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useEffectEvent, useRef, useState, type FormEvent } from 'react'
import { Field, FormError } from '@/components/auth/Field'
import { useHydrated } from '@/components/auth/Submit'
import { Contact } from '@/components/settings/Contact'
import { DataExport } from '@/components/settings/DataExport'
import { DeleteAccount } from '@/components/settings/DeleteAccount'
import { PrefRow, SwitchRow } from '@/components/settings/PrefRow'
import { SECTIONS } from '@/components/settings/sections'
import { Subscription } from '@/components/settings/Subscription'
import { AnchorLink, useHash } from '@/components/ui/AnchorLink'
import { Badge } from '@/components/ui/Badge'
import { line, linkAccent } from '@/components/ui/button'
import { Loading } from '@/components/ui/Loading'
import { subTitle } from '@/components/ui/panel'
import { ReadError, Section } from '@/components/ui/Section'
import { ACTIVE, IDLE, ROW, TAB } from '@/components/ui/Tabs'
import { api, UNSURE, unsure, userMessage } from '@/lib/api'
import { authErrorMessage } from '@/lib/auth'
import { setPrefs } from '@/lib/prefs'
import { useRevealAlert } from '@/lib/reveal'
import { useSignOut } from '@/lib/sign-out'
import { createBrowserSupabase } from '@/lib/supabase/browser'
import { ok, save } from './form'
import { ProfileSection } from './profile-section'
import { PushSection } from './push-section'

type Prefs = { sounds: boolean; hide_sensitive: boolean; is_public: boolean }
type Key = keyof Prefs

// Dans l'ordre de la maquette (M parametres.html) ; libellés et aides de l'app (J4). « Profil public » : la seule case de la visibilité.
const TOGGLES: [Key, string, string, LucideIcon][] = [
  ['hide_sensitive', 'Masquer les images sensibles', 'Une image signalée comme sensible laisse place à l\'emblème du jeu.', EyeOff],
  ['is_public', 'Profil public', 'Décochée, seuls tes amis voient ta bio, ta vitrine et ta collection.', Globe],
  ['sounds', 'Sons', 'Ouverture des paquets et révélation des cartes.', Volume2],
]
const PREF_FAILED = 'Ta préférence n\'a pas pu être enregistrée.'

// Adresse de la session (lecture locale de son cookie, sans réseau) : le bloc « Compte ».
type Account = { email: string; verified: boolean }

const LIST = Object.values(SECTIONS)

// /settings (R§2.2 « Général », E11, M parametres.html) : sommaire, puis profil, compte, notifications, préférences, abonnement, contact,
// déconnexion et compte. Page jamais capturée (D§8.5) : chaque section a ses états de chargement, d'échec avec « Réessayer » et
// d'enregistrement ; une section en échec ne bloque pas les autres. contact : l'adresse de l'éditeur (lib/legal.ts, lue au serveur).
export function SettingsClient({ contact }: { contact: string }) {
  // Pseudo lu par la section « Profil » : la confirmation de la suppression du compte.
  const [name, setName] = useState<string | null>(null)
  // undefined : en lecture ; null : sans adresse (session sans courriel, ou lecture en échec : rien à montrer).
  const [account, setAccount] = useState<Account | null>()
  // null : en lecture ; false : lecture en échec.
  const [prefs, setPrefsView] = useState<Prefs | null | false>(null)
  const [prefError, setPrefError] = useState<string | null>(null)
  const [prefSaved, setPrefSaved] = useState('')
  const saving = useRef(new Set<Key>())
  // Valeurs confirmées par le serveur, qui seules partent vers le cache des cartes et des sons (setPrefs).
  const confirmed = useRef<Prefs | null>(null)
  // Une relecture partie avant un enregistrement n'écrase pas sa valeur.
  const prefsGen = useRef(0)

  const loadAccount = () => {
    createBrowserSupabase().auth.getSession().then(({ data }) => {
      const user = data.session?.user
      setAccount(user?.email ? { email: user.email, verified: !!user.email_confirmed_at } : null)
    }, () => setAccount(null))
  }
  const loadPrefs = () => {
    const g = prefsGen.current
    api<Prefs>('/api/settings/preferences').then(
      (p) => {
        if (g !== prefsGen.current) return
        confirmed.current = p
        setPrefs({ sounds: p.sounds, hideSensitive: p.hide_sensitive })
        setPrefsView(p)
      },
      () => { if (g === prefsGen.current) setPrefsView(false) },
    )
  }

  // À chaque affichage (Activity compris) : relu, sans repasser par le chargement.
  const onShow = useEffectEvent(() => {
    loadAccount()
    loadPrefs()
  })
  useEffect(() => {
    onShow()
  }, [])

  // Seule la clé k : la réponse d'un autre interrupteur, partie avant, n'écrase pas une valeur plus fraîche.
  const settle = (k: Key, v: boolean) => {
    confirmed.current = { ...(confirmed.current as Prefs), [k]: v }
    setPrefs({ sounds: confirmed.current.sounds, hideSensitive: confirmed.current.hide_sensitive })
  }

  // Refus : le message du serveur, ou valeur que le serveur n'a pas retenue : le message connu. Issue inconnue (réseau, ≥ 500, 2xx
  // illisible) : le texte du B12 et la valeur relue.
  async function toggle(k: Key) {
    if (!prefs || !confirmed.current || saving.current.has(k)) return
    saving.current.add(k)
    prefsGen.current++
    const next = !prefs[k]
    setPrefsView((p) => p && { ...p, [k]: next })
    setPrefError(null)
    setPrefSaved('')
    try {
      const r = await api<Prefs | null>('/api/settings/preferences', { method: 'POST', body: JSON.stringify({ [k]: next }) })
      if (typeof r?.[k] !== 'boolean') throw new Error('Réponse illisible')
      settle(k, r[k])
      if (r[k] === next) setPrefSaved('Préférence enregistrée.')
      else setPrefError(PREF_FAILED)
    } catch (e) {
      if (unsure(e)) {
        const p = await api<Prefs | null>('/api/settings/preferences').catch(() => null)
        if (typeof p?.[k] === 'boolean') settle(k, p[k])
      }
      setPrefError(userMessage(e, unsure(e) ? UNSURE : PREF_FAILED))
    }
    const now = confirmed.current[k]
    setPrefsView((p) => p && { ...p, [k]: now })
    // Une relecture partie pendant l'enregistrement est plus vieille que lui : elle ne s'appliquera pas.
    prefsGen.current++
    saving.current.delete(k)
  }

  return (
    <div className="grid items-start gap-6 max-lg:gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
      <Sommaire />
      <div className="grid max-w-[880px] gap-5 max-md:gap-4 [&>*]:min-w-0">
        <ProfileSection onName={setName} />

        <Section {...SECTIONS.account} ready={account !== undefined}>
          <div className="divide-y divide-[var(--color-border)]">
            {account && (
              <PrefRow
                icon={Mail}
                title={<>Adresse courriel{account.verified && <Badge tone="accent"><Check aria-hidden="true" />Vérifiée</Badge>}</>}
                hint={<span className="wrap-anywhere">{account.email}</span>}
              />
            )}
            {/* Replié sous « Changer » (M) : <details>, qui s'ouvre aussi sans JavaScript. */}
            <details>
              <PrefRow as="summary" icon={Lock} title="Mot de passe" hint="Pour te connecter avec ton adresse courriel." wide>
                <span className={line}>
                  <Pencil aria-hidden="true" className="size-4 shrink-0" />
                  Changer
                </span>
              </PrefRow>
              <div className="pb-4 md:pl-[54px]">
                <PasswordForm />
              </div>
            </details>
          </div>
          <p className="flex gap-2 text-[13px] leading-relaxed text-[var(--color-foreground)]/70">
            <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--color-foreground)]/60" />
            <span>
              Un seul compte par personne, réservé aux 18 ans et plus. Voir les{' '}
              <Link href="/terms#inscription" className={linkAccent}>Conditions d&apos;utilisation</Link> et les{' '}
              <Link href="/rules#un-compte" className={linkAccent}>Règles de la communauté</Link>.
            </span>
          </p>
        </Section>

        <PushSection />

        <Section {...SECTIONS.prefs}>
          {prefs === null ? (
            <Loading label="Chargement des préférences" />
          ) : prefs === false ? (
            <ReadError onRetry={() => {
              document.getElementById(SECTIONS.prefs.id)?.focus()
              setPrefsView(null)
              loadPrefs()
            }}>Tes préférences n&apos;ont pas pu être chargées.</ReadError>
          ) : (
            <>
              <ul className="divide-y divide-[var(--color-border)]">
                {TOGGLES.map(([k, label, text, icon]) => (
                  <li key={k}>
                    <SwitchRow icon={icon} label={label} hint={text} name={k} checked={prefs[k]} onChange={() => void toggle(k)} />
                  </li>
                ))}
              </ul>
              {prefError && <FormError>{prefError}</FormError>}
            </>
          )}
          <p role="status" className={ok}>{prefSaved}</p>
        </Section>

        <Subscription />

        <Contact to={contact} />

        <Section {...SECTIONS.session}>
          <div className="divide-y divide-[var(--color-border)]">
            <SignOut />
            <DataExport />
          </div>
          {name !== null && <DeleteAccount username={name} />}
        </Section>
      </div>
    </div>
  )
}

// Sommaire (M .set-nav) : onglets soulignés qui défilent seuls sous lg, liste collée à gauche dès lg ; la section courante en aria-current :
// l'ancre de l'adresse (clic, lien « Modifier le profil », historique), la première sinon.
function Sommaire() {
  const hash = useHash()
  const here = LIST.find((s) => `#${s.id}` === hash)?.id ?? LIST[0].id
  return (
    <nav aria-label="Sections des paramètres" className="min-w-0 lg:sticky lg:top-6">
      <p className={`${subTitle} mb-2 px-3 text-[var(--color-foreground)]/60 max-lg:hidden`}>Général</p>
      <div className={`${ROW} lg:grid lg:gap-0.5 lg:overflow-visible lg:border-b-0`}>
        {LIST.map(({ id, title, icon: Icon }) => (
          <AnchorLink
            key={id}
            href={`#${id}`}
            aria-current={id === here ? 'true' : undefined}
            className={`${TAB} ${id === here ? `${ACTIVE} lg:bg-[var(--color-accent)]/10` : `${IDLE} lg:hover:bg-[var(--color-surface-light)]`} lg:rounded-xl lg:border-b-0 lg:px-3 lg:font-medium lg:focus-visible:outline-offset-0`}
          >
            <Icon aria-hidden="true" className="size-[18px] shrink-0 max-lg:hidden" />
            {title}
          </AnchorLink>
        ))}
      </div>
    </nav>
  )
}

function PasswordForm() {
  const [mismatch, setMismatch] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState('')
  const [pending, setPending] = useState(false)
  const hydrated = useHydrated()

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (pending) return
    const form = e.currentTarget
    const f = new FormData(form)
    const password = String(f.get('settings-password'))
    setError(null)
    setDone('')
    if (password !== String(f.get('settings-password-confirm'))) return setMismatch('Les deux mots de passe ne correspondent pas.')
    setMismatch(null)
    setPending(true)
    const { error } = await createBrowserSupabase().auth.updateUser({ password })
    setPending(false)
    if (error) return setError(authErrorMessage(error))
    form.reset()
    setDone('Mot de passe modifié.')
  }

  return (
    // Prérendu dans le HTML statique : bouton disabled tant que React n'a pas hydraté (Entrée ne soumet rien), et method="post" en ceinture.
    <form method="post" onSubmit={submit} className="flex flex-col gap-4 md:max-w-md">
      <Field id="settings-password" label="Nouveau mot de passe" type="password" autoComplete="new-password" minLength={6} />
      <Field
        id="settings-password-confirm"
        label="Confirme le nouveau mot de passe"
        type="password"
        autoComplete="new-password"
        minLength={6}
        error={mismatch}
        onChange={() => setMismatch(null)}
      />
      {error && <FormError>{error}</FormError>}
      <button type="submit" disabled={!hydrated} aria-disabled={pending} className={save}>Changer le mot de passe</button>
      <p role="status" className={ok}>{done}</p>
    </form>
  )
}

// « Se déconnecter » (lib/sign-out.ts, partagé avec le menu d'avatar) : son échec ramené à l'écran quand main a défilé jusqu'au bouton.
function SignOut() {
  const { pending, error, run } = useSignOut()
  const alert = useRevealAlert<HTMLDivElement>(error)
  return (
    <div>
      <PrefRow icon={LogOut} title="Se déconnecter" hint="De cet appareil." wide>
        <button type="button" aria-disabled={pending || undefined} onClick={() => void run()} className={line}>
          <LogOut aria-hidden="true" className="size-[18px] shrink-0" />
          Se déconnecter
        </button>
      </PrefRow>
      {error && <div ref={alert} className="pb-3"><FormError>{error}</FormError></div>}
    </div>
  )
}
