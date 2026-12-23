'use client'

import { Check, EyeOff, Ghost, Globe, Info, Lock, LogOut, Mail, Pencil, Volume2, Wind, type LucideIcon } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useEffectEvent, useId, useRef, useState, type FormEvent } from 'react'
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
import { line, lineIcon, linkAccent } from '@/components/ui/button'
import { Loading } from '@/components/ui/Loading'
import { Notice } from '@/components/ui/Notice'
import { subTitle } from '@/components/ui/panel'
import { ReadError, Section } from '@/components/ui/Section'
import { ACTIVE, IDLE, ROW, TAB } from '@/components/ui/Tabs'
import { api, unsure, writeError } from '@/lib/api'
import { authErrorMessage } from '@/lib/auth'
import { setPrefs } from '@/lib/prefs'
import { useRevealAlert } from '@/lib/reveal'
import { useSignOut } from '@/lib/sign-out'
import { createBrowserSupabase } from '@/lib/supabase/browser'
import { ok, save } from './form'
import { ProfileSection } from './profile-section'
import { PushSection } from './push-section'

type Prefs = { sounds: boolean; hide_sensitive: boolean; is_public: boolean; reduce_motion: boolean; hide_presence: boolean }
type Key = keyof Prefs

// Dans l'ordre de la maquette (M parametres.html) ; libellés et aides de l'app (J4). « Profil public » : la seule case de la visibilité.
// « Masquer ma présence » (V9, absente de M) : à côté d'elle.
const TOGGLES: [Key, string, string, LucideIcon][] = [
  ['hide_sensitive', 'Masquer les images sensibles', 'Une image signalée comme sensible laisse place à l\'emblème du jeu.', EyeOff],
  ['is_public', 'Profil public', 'Décochée, seuls tes amis voient ta bio, ta vitrine et ta collection.', Globe],
  // O8 : la présence n'est montrée qu'aux amis et, quand le profil est public, aux membres de sa guilde ; cochée, à personne.
  ['hide_presence', 'Masquer ma présence', 'Tes amis et ta guilde ne voient plus si tu es en ligne, ni quand tu es passé.', Ghost],
  ['sounds', 'Sons', 'Ouverture des paquets et révélation des cartes.', Volume2],
  // O10 : appliquée à tout le jeu par la classe reduce-motion de html (lib/prefs.ts), en plus de la préférence de l'appareil.
  ['reduce_motion', 'Réduire les animations', 'Cartes et révélations sans mouvement, en plus du réglage de ton appareil.', Wind],
]
const PREF_FAILED = 'Ta préférence n\'a pas pu être enregistrée.'

// Adresse du compte relue chez GoTrue (getUser : auth.users, l'adresse confirmée, et la nouvelle en attente de ses liens) : le bloc
// « Compte ». La session locale garde l'ancienne adresse jusqu'à son renouvellement.
type Account = { email: string; verified: boolean; pending: string | null }

const LIST = Object.values(SECTIONS)

// /settings (R§2.2 « Général », E11, M parametres.html) : sommaire, puis profil, compte, notifications, préférences, abonnement, contact,
// déconnexion et compte. Page jamais capturée (D§8.5) : chaque section a ses états de chargement, d'échec avec « Réessayer » et
// d'enregistrement ; une section en échec ne bloque pas les autres.
export function SettingsClient() {
  // Pseudo lu par la section « Profil » : la confirmation de la suppression du compte.
  const [name, setName] = useState<string | null>(null)
  // undefined : en lecture ; null : compte sans adresse ; false : lecture en échec (GoTrue injoignable ou réponse illisible).
  const [account, setAccount] = useState<Account | null | false>()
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
    createBrowserSupabase().auth.getUser().then(({ data: { user }, error }) => {
      setAccount(error ? false : user?.email ? { email: user.email, verified: !!user.email_confirmed_at, pending: user.new_email ?? null } : null)
    }, () => setAccount(false))
  }
  const loadPrefs = () => {
    const g = prefsGen.current
    api<Prefs | null>('/api/settings/preferences').catch(() => null).then((p) => {
      if (g !== prefsGen.current) return
      // Un 2xx illisible est une lecture en échec (règle 12).
      if (typeof p?.sounds !== 'boolean') return setPrefsView(false)
      confirmed.current = p
      setPrefs({ sounds: p.sounds, hideSensitive: p.hide_sensitive, reduceMotion: p.reduce_motion })
      setPrefsView(p)
    })
  }

  // Ancre de l'adresse (lien de /profile, adresse directe) : les sections du dessus grandissent à leur lecture, après le défilement vers
  // elle. Sa section est ramenée à chaque changement de hauteur, jusqu'au premier geste du joueur (settled : l'ancre déjà laissée).
  const hash = useHash()
  const column = useRef<HTMLDivElement>(null)
  const settled = useRef('')
  useEffect(() => {
    const target = document.getElementById(hash.slice(1))
    if (!target || !column.current || settled.current === hash) return
    const grown = new ResizeObserver(() => target.scrollIntoView())
    grown.observe(column.current)
    const gestures = new AbortController()
    const stop = () => {
      settled.current = hash
      grown.disconnect()
      gestures.abort()
    }
    for (const type of ['keydown', 'pointerdown', 'wheel']) window.addEventListener(type, stop, { passive: true, signal: gestures.signal })
    return () => {
      grown.disconnect()
      gestures.abort()
    }
  }, [hash])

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
    setPrefs({ sounds: confirmed.current.sounds, hideSensitive: confirmed.current.hide_sensitive, reduceMotion: confirmed.current.reduce_motion })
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
      setPrefError(writeError(e, PREF_FAILED))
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
      <div ref={column} className="grid max-w-[892px] gap-5 max-md:gap-4 [&>*]:min-w-0">
        {/* Lien de changement d'adresse refusé par GoTrue (expiré, ou déjà ouvert) : il ramène ici avec #error=… */}
        {new URLSearchParams(hash.slice(1)).has('error') && (
          <Notice kind="sale">
            <b>Lien invalide ou expiré.</b>{' Ton adresse actuelle est dans «\u00a0Compte\u00a0»\u00a0: si elle n\'a pas changé, demande un nouveau lien avec «\u00a0Modifier\u00a0».'}
          </Notice>
        )}
        <ProfileSection onName={setName} />

        <Section {...SECTIONS.account} ready={account !== undefined}>
          <div className="divide-y divide-[var(--color-border)]">
            {account === false && (
              <ReadError onRetry={() => {
                document.getElementById(SECTIONS.account.id)?.focus()
                setAccount(undefined)
                loadAccount()
              }}>Ton adresse courriel n&apos;a pas pu être chargée.</ReadError>
            )}
            {account && (
              // « Modifier » (O10), replié comme « Changer » : la nouvelle adresse ne remplace l'actuelle qu'à l'ouverture de ses liens.
              <details>
                <PrefRow
                  as="summary"
                  icon={Mail}
                  title={<>Adresse courriel{account.verified && <Badge tone="accent"><Check aria-hidden="true" />Vérifiée</Badge>}</>}
                  hint={(
                    <>
                      <span className="block wrap-anywhere">{account.email}</span>
                      {account.pending && <span className="block wrap-anywhere">{`En attente de confirmation\u00a0: ${account.pending}`}</span>}
                    </>
                  )}
                  wide
                >
                  <span className={line}>
                    <Pencil aria-hidden="true" className="size-4 shrink-0" />
                    Modifier
                  </span>
                </PrefRow>
                <div className="pb-4 md:pl-[54px]">
                  <EmailForm onSent={loadAccount} />
                </div>
              </details>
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

        <Contact />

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
  // Au téléphone, la rangée défile seule : l'onglet courant au milieu, jamais coupé au bord.
  const row = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const view = row.current!.getBoundingClientRect()
    const cur = row.current!.querySelector('[aria-current]')!.getBoundingClientRect()
    row.current!.scrollLeft += cur.left + cur.width / 2 - (view.left + view.width / 2)
  }, [here])
  return (
    <nav aria-label="Sections des paramètres" className="min-w-0 lg:sticky lg:top-6">
      <p className={`${subTitle} mb-2 px-3 text-[var(--color-foreground)]/60 max-lg:hidden`}>Général</p>
      <div ref={row} className={`${ROW} lg:grid lg:gap-0.5 lg:overflow-visible lg:border-b-0`}>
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

const EMAIL_FAILED = 'Le changement d\'adresse n\'a pas pu être demandé.'

// Nouvelle adresse (POST /api/account/email, O10) : GoTrue envoie les liens de confirmation ; l'adresse affichée ne change qu'à leur
// ouverture (relue par onSent : la nouvelle s'affiche « en attente »).
function EmailForm({ onSent }: { onSent: () => void }) {
  const id = useId()
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState('')
  const [pending, setPending] = useState(false)
  const hydrated = useHydrated()

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (pending) return
    const form = e.currentTarget
    const email = String(new FormData(form).get(id)).trim()
    setError(null)
    setDone('')
    setPending(true)
    try {
      await api('/api/account/email', { method: 'POST', body: JSON.stringify({ email }) })
      form.reset()
      setDone(`Lien envoyé à ${email}\u00a0: ouvre-le, ainsi que celui reçu à ton adresse actuelle, pour confirmer le changement.`)
      onSent()
    } catch (err) {
      setError(writeError(err, EMAIL_FAILED))
    }
    setPending(false)
  }

  return (
    <form method="post" onSubmit={submit} className="flex flex-col gap-4 md:max-w-md">
      <Field id={id} label="Nouvelle adresse courriel" type="email" autoComplete="email" maxLength={254} error={error} />
      <button type="submit" disabled={!hydrated} aria-disabled={pending} className={save}>Envoyer le lien de confirmation</button>
      <p role="status" className={ok}>{done}</p>
    </form>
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
          <LogOut aria-hidden="true" className={lineIcon} />
          Se déconnecter
        </button>
      </PrefRow>
      {error && <div ref={alert} className="pb-3"><FormError>{error}</FormError></div>}
    </div>
  )
}
