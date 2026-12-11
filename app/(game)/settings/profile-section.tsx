'use client'

import { ArrowRight, ImageIcon } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useEffectEvent, useId, useRef, useState, type FormEvent } from 'react'
import { Field } from '@/components/auth/Field'
import { useHydrated } from '@/components/auth/Submit'
import { CardPicker } from '@/components/profile/CardPicker'
import type { ProfileView } from '@/components/profile/types'
import { useSectionWrites } from '@/components/profile/useSectionWrites'
import { SECTIONS } from '@/components/settings/sections'
import { Avatar } from '@/components/ui/Avatar'
import { line, link, quiet } from '@/components/ui/button'
import { control, fieldHint } from '@/components/ui/field'
import { Loading } from '@/components/ui/Loading'
import { ReadError, Section } from '@/components/ui/Section'
import { toast } from '@/components/ui/toast'
import { api, ApiError, userMessage } from '@/lib/api'
import { usernameProblem } from '@/lib/auth'
import { formatInt } from '@/lib/format'
import { createBrowserSupabase } from '@/lib/supabase/browser'
import { ok, save } from './form'

// Sa ligne profiles, lue en direct sous RLS (modèle de /profile, Task 12).
type Row = { id: string; username: string; bio: string | null; avatar_url: string | null }
type Part = 'avatar' | 'bio'
const FIELD = { avatar: 'avatar_url', bio: 'bio' } as const satisfies Record<Part, keyof Row>
const label = 'text-sm font-medium'

const dateFr = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long' })
const nextChange = (iso: unknown) => (typeof iso === 'string' ? ` Prochain changement possible le ${dateFr.format(new Date(iso))}.` : '')

// « Profil » de /settings (E11, M parametres.html) : avatar (sélecteur de carte), pseudo et bio, ces deux-là venus de /profile (M4b-24) avec
// leurs écritures par section (useSectionWrites). La ligne est relue à chaque affichage (Activity compris) ; onName : le pseudo lu ou
// enregistré (confirmation de la suppression du compte).
export function ProfileSection({ onName }: { onName: (username: string) => void }) {
  const id = useId()
  // null : en lecture ; false : lecture en échec.
  const [row, setRow] = useState<Row | null | false>(null)
  // Bio en cours de saisie ; null : celle de la ligne.
  const [draft, setDraft] = useState<string | null>(null)
  const [saved, setSaved] = useState('')
  const [picking, setPicking] = useState(false)
  const w = useSectionWrites<Part>()
  const changeAvatar = useRef<HTMLButtonElement>(null)

  // Ligne absente ou en erreur : une lecture en échec. Relue avec une ligne affichée, l'échec la laisse telle quelle.
  const readRow = () => {
    const g = { avatar: w.bump('avatar'), bio: w.bump('bio') }
    const sb = createBrowserSupabase()
    return sb.auth.getSession()
      .then(({ data: auth }) => sb.from('profiles').select('id, username, bio, avatar_url').eq('id', auth.session?.user.id ?? '').maybeSingle())
      .then(({ data, error }) => (error || !data ? null : (data as Row)), () => null)
      .then((r) => {
        const fresh = { avatar: g.avatar === w.gen('avatar'), bio: g.bio === w.gen('bio') }
        if (!fresh.avatar && !fresh.bio) return
        if (r) {
          (['avatar', 'bio'] as const).forEach((p) => { if (fresh[p]) w.forget(p) })
          onName(r.username)
        }
        setRow((old) => (!r ? old || false : !old ? r : {
          ...r,
          avatar_url: fresh.avatar ? r.avatar_url : old.avatar_url,
          bio: fresh.bio ? r.bio : old.bio,
        }))
      })
  }
  const onShow = useEffectEvent(() => void readRow())
  useEffect(() => onShow(), [])

  // État affiché d'une partie, auquel s'attache son alerte.
  const shown = (p: Part) => (row ? String(row[FIELD[p]]) : '')
  // username lu en clair dans sa ligne : encodé dans l'URL de l'API (pseudo hérité).
  const patch = (p: Part, intent: string, body: object) =>
    w.send<ProfileView>(p, intent, `/api/profile/${encodeURIComponent((row as Row).username)}`, { method: 'PATCH', body: JSON.stringify(body) },
      (r) => !!r.profile)
  const apply = (p: Part, r: ProfileView) => setRow((old) => old && { ...old, [FIELD[p]]: r.profile[FIELD[p]] ?? null })

  // Depuis le sélecteur : son échec y reste affiché (onPick lève).
  const pickAvatar = (userCardId: string) => w.guard('avatar', async () => {
    w.fail('avatar', null)
    apply('avatar', await patch('avatar', `avatar:${userCardId}`, { avatar_user_card_id: userCardId }))
    toast('Avatar changé.')
    // Démonté, le sélecteur rend le focus à « Changer l'avatar ».
    setPicking(false)
  })
  const removeAvatar = () => w.act('avatar', shown('avatar'), async () => {
    apply('avatar', await patch('avatar', 'avatar:null', { avatar_user_card_id: null }))
    toast('Avatar retiré.')
    w.refocusTo(() => changeAvatar.current)
  })

  const bio = row ? draft ?? row.bio ?? '' : ''
  const bioOff = !!w.busy.bio || !row || bio === (row.bio ?? '')
  function saveBio(e: FormEvent) {
    e.preventDefault()
    if (bioOff) return
    // Toujours une chaîne, jamais null (ruling Task 8 → 12) : vidée, le SQL la range en null.
    void w.act('bio', shown('bio'), async () => {
      apply('bio', await patch('bio', `bio:${bio}`, { bio }))
      setDraft(null)
      setSaved('Profil enregistré.')
    })
  }

  // « Réessayer » disparaît pendant la relecture : le focus attend sur le titre.
  const retry = () => {
    document.getElementById(SECTIONS.profile.id)?.focus()
    setRow(null)
    void readRow()
  }

  return (
    <Section
      {...SECTIONS.profile}
      ready={row !== null}
      action={row && (
        <Link href={`/profile/${encodeURIComponent(row.username)}`} className={`${link} gap-1.5`}>
          Voir comme les autres
          <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
      )}
    >
      {row === null ? (
        <Loading label="Chargement du profil" />
      ) : row === false ? (
        <ReadError onRetry={retry}>Ton profil n&apos;a pas pu être chargé.</ReadError>
      ) : (
        <>
          {/* Avatar (M .av-choix) : l'image d'une carte, choisie dans le sélecteur, ou l'initiale (« Retirer l'avatar »). Boutons sous l'avatar
              et son aide au téléphone, à côté dès md. */}
          <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-3 border-b border-[var(--color-border)] pb-[18px] md:gap-x-5">
            <Avatar url={row.avatar_url} name={row.username} size="ml" className="md:row-span-2 md:size-[72px] md:text-[30px]" />
            <div>
              <p className={label}>Avatar</p>
              <p className={fieldHint}>L&apos;image d&apos;une de tes cartes illustrées, ou ton initiale.</p>
            </div>
            <div className="flex flex-wrap gap-2 max-md:col-span-2">
              <button ref={changeAvatar} type="button" aria-haspopup="dialog" aria-disabled={w.busy.avatar || undefined}
                onClick={() => { if (!w.busy.avatar) setPicking(true) }} className={line}>
                <ImageIcon aria-hidden="true" className="size-[18px] shrink-0" />
                Changer l&apos;avatar
              </button>
              {row.avatar_url && (
                <button type="button" aria-disabled={w.busy.avatar || undefined} onClick={() => void removeAvatar()} className={quiet}>
                  Retirer l&apos;avatar
                </button>
              )}
            </div>
            <div className="col-span-2 empty:hidden md:col-span-1 md:col-start-2">{w.alert('avatar', shown('avatar'))}</div>
          </div>

          <UsernameForm current={row.username} onSaved={(u) => {
            setRow((old) => old && { ...old, username: u })
            onName(u)
          }} />

          <form onSubmit={saveBio} className="flex flex-col gap-3">
            <div className="space-y-2">
              <div className="flex items-baseline justify-between gap-3">
                <label htmlFor={`${id}-bio`} className={label}>À propos</label>
                {/* value.length : unités UTF-16, plus strict que les caractères comptés par le serveur, jamais plus large. */}
                <p id={`${id}-bio-count`} className="text-xs tabular-nums text-[var(--color-foreground)]/70">{`${formatInt(bio.length)} / 280`}</p>
              </div>
              <textarea
                id={`${id}-bio`}
                aria-describedby={`${id}-bio-count`}
                value={bio}
                maxLength={280}
                rows={3}
                readOnly={w.busy.bio}
                onChange={(e) => {
                  setDraft(e.target.value)
                  setSaved('')
                  w.fail('bio', null)
                }}
                className={`${control} block w-full py-2.5`}
              />
            </div>
            {w.alert('bio', shown('bio'))}
            <button type="submit" aria-disabled={bioOff || undefined} className={save}>Enregistrer</button>
            <p role="status" className={ok}>{saved}</p>
          </form>
        </>
      )}
      {picking && <CardPicker mode="avatar" onPick={pickAvatar} onClose={() => setPicking(false)} />}
    </Section>
  )
}

function UsernameForm({ current, onSaved }: { current: string; onSaved: (username: string) => void }) {
  const [value, setValue] = useState(current)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState('')
  const [pending, setPending] = useState(false)
  // Génération : une pré-vérification qui revient après une frappe ou un envoi est périmée.
  const gen = useRef(0)
  const hydrated = useHydrated()
  const off = pending || !value || value === current

  // Pré-vérification au départ du champ, comme l'inscription. Sautée quand seule la casse de son propre pseudo change :
  // la route anonyme ne sait pas exclure l'appelant et le dirait « déjà pris » ; le serveur tranche à l'envoi.
  function onBlur() {
    const u = value
    if (!u || u.toLowerCase() === current.toLowerCase()) return
    const g = ++gen.current
    // Réseau en échec : l'enregistrement vérifie de toute façon.
    // Un pseudo libre n'efface rien : la frappe efface déjà, et un refus du serveur (409) doit rester.
    void usernameProblem(u).catch(() => null).then((problem) => { if (problem && g === gen.current) setError(problem) })
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (off) return
    gen.current++
    setPending(true)
    setError(null)
    setDone('')
    try {
      const r = await api<{ username: string; next_change_at: string }>('/api/settings/username', {
        method: 'POST',
        body: JSON.stringify({ username: value }),
      })
      onSaved(r.username)
      setDone(`Pseudo modifié.${nextChange(r.next_change_at)}`)
    } catch (err) {
      // Trop tôt : la date du prochain changement possible suit le message (409 username_change_too_soon).
      const at = err instanceof ApiError ? (err.body as { next_change_at?: unknown } | null)?.next_change_at : null
      setError(userMessage(err, 'Ton pseudo n\'a pas pu être modifié.') + nextChange(at))
    }
    setPending(false)
  }

  return (
    // noValidate : le serveur dit pourquoi un pseudo est refusé, en français (« Pseudo invalide (3 à 24 caractères) »).
    // method="post" en ceinture : même envoyé nativement, rien ne part dans l'adresse.
    <form method="post" onSubmit={submit} noValidate className="flex flex-col gap-3 md:max-w-md">
      <Field
        id="settings-username"
        label="Pseudo"
        autoComplete="username"
        maxLength={24}
        value={value}
        error={error}
        aria-describedby={error ? 'settings-username-error settings-username-hint' : 'settings-username-hint'}
        onChange={(e) => {
          setValue(e.target.value)
          setError(null)
          setDone('')
          gen.current++
        }}
        onBlur={onBlur}
      />
      <p id="settings-username-hint" className={fieldHint}>{'3 à 24 caractères : lettres, chiffres, « _ », « . » ou « - ». Un changement tous les 30 jours.'}</p>
      {/* disabled jusqu'à l'hydratation seulement (aucun focus possible avant) ; ensuite aria-disabled et la garde de submit. */}
      <button type="submit" disabled={!hydrated} aria-disabled={off} className={save}>Enregistrer le pseudo</button>
      <p role="status" className={ok}>{done}</p>
    </form>
  )
}
