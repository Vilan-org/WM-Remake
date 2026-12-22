'use client'

import { Bell, BellOff, Smartphone } from 'lucide-react'
import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { SwitchRow } from '@/components/settings/PrefRow'
import { SECTIONS } from '@/components/settings/sections'
import { navEntry } from '@/components/shell/nav'
import { Badge } from '@/components/ui/Badge'
import { line } from '@/components/ui/button'
import { pic, subTitle } from '@/components/ui/panel'
import { fieldHint } from '@/components/ui/field'
import { Loading } from '@/components/ui/Loading'
import { ReadError, Section } from '@/components/ui/Section'
import { api, apiOnce, UNSURE, unsure, userMessage } from '@/lib/api'
import { brand } from '@/lib/brand'
import { PUSH_FAMILIES } from '@/lib/notification-view'
import { pushState, subscribePush, unsubscribePush } from '@/lib/push-browser'

type Device = Awaited<ReturnType<typeof pushState>>['state']
type Prefs = { push_types: string[]; vapid_public: string | null }
type View = Prefs & { device: Device }

const PREFS = '/api/settings/notifications' as const
const SUBSCRIBE = '/api/push/subscribe' as const
const FAILED = 'L\'activation a échoué, réessaie.'
const NOT_DONE = 'L\'action n\'a pas abouti.'
// Icône de chaque famille : celle de sa page dans la navigation.
const ICON = {
  Messages: navEntry('/dms').icon, Échanges: navEntry('/trades').icon, Amis: navEntry('/friends').icon, Marché: navEntry('/marketplace').icon,
  Batailles: navEntry('/battle').icon, Succès: navEntry('/achievements').icon, Guilde: navEntry('/guild').icon,
}

// État de l'appareil, en role="status" et jamais en alerte : sans stub, la CI (chromium-headless-shell) voit « bloquées ».
const deviceText = (v: View) =>
  v.device === 'unsupported' ? 'Ton navigateur ne gère pas les notifications push.'
  : v.device === 'denied' ? 'Les notifications sont bloquées pour ce site\u00a0: autorise-les dans les réglages de ton navigateur.'
  : !v.vapid_public ? 'Les notifications push ne sont pas disponibles pour l\'instant.'
  : v.device === 'on' ? 'Notifications activées sur cet appareil.' : ''
// Pastille d'état de l'encart (M .push .badge), le même état en un mot.
const deviceBadge = (v: View) =>
  v.device === 'on' && v.vapid_public ? <Badge tone="accent">Activées</Badge>
  : v.device === 'denied' ? <Badge tone="alert">Bloquées</Badge>
  : v.device === 'unsupported' || !v.vapid_public ? <Badge tone="neutral">Indisponibles</Badge>
  : <Badge tone="neutral">Désactivées</Badge>
// État affiché auquel s'attache une alerte : elle tombe quand il change.
const shownAt = (v: View) => `${v.device}|${v.push_types.join()}`
// 2xx sans `push_types` lisible (api() rend null pour un corps illisible) : une lecture en échec.
const readPrefs = () => api<Prefs | null>(PREFS).then(
  (r) => (r && Array.isArray(r.push_types) ? { push_types: r.push_types, vapid_public: r.vapid_public ?? null } : null),
  () => null,
)

// « Notifications » de /settings (M4b-13, B17, B18) : familles en opt-in, valables pour tous les appareils, et abonnement de cet appareil.
export function PushSection() {
  const id = useId()
  // null : en lecture ; false : lecture en échec.
  const [view, setView] = useState<View | null | false>(null)
  // Liste affichée pendant l'enregistrement d'une famille.
  const [sending, setSending] = useState<string[] | null>(null)
  const [failure, setFailure] = useState<{ text: string; at: string } | null>(null)
  // Une lecture ou une écriture à la fois (ni course ni clé d'une autre en vol) : aria-disabled et garde, jamais disabled.
  const [busy, setBusy] = useState(false)
  const inflight = useRef(false)
  // Clés apiOnce par ressource (les familles, la ligne de l'appareil), comme les sections de /profile.
  const keys = useRef({ [PREFS]: new Map<string, string>(), [SUBSCRIBE]: new Map<string, string>() })

  async function guard(fn: () => Promise<void>) {
    if (inflight.current) return
    inflight.current = true
    setBusy(true)
    try {
      await fn()
    } finally {
      inflight.current = false
      setBusy(false)
    }
  }
  const show = (v: View, text: string | null) => {
    setView(v)
    if (text) setFailure({ text, at: shownAt(v) })
  }

  // Seule la clé de cette intention vaut encore pour sa ressource : une autre, gardée, rejouerait sa réponse stockée (X perdu, Y perdu,
  // puis X). Un 2xx illisible, ou sans sa clé, est une issue incertaine.
  async function write<T>(intent: string, path: typeof PREFS | typeof SUBSCRIBE, method: string, body: object, valid: (r: T) => boolean): Promise<void> {
    const kept = keys.current[path]
    for (const k of kept.keys()) if (k !== intent) kept.delete(k)
    const r = await apiOnce<T | null>(kept, intent, path, { method, body: JSON.stringify(body) })
    if (!r || !valid(r)) throw new Error('Réponse illisible')
  }
  // Ligne de l'appareil, upsert par endpoint ; aucune préférence écrite.
  const send = (sub: PushSubscriptionJSON) => write<{ ok: boolean }>(`subscribe:${sub.endpoint}`, SUBSCRIBE, 'POST', sub, (r) => r.ok === true)

  // Préférences, état de l'appareil, puis renvoi de son abonnement (B18) : un navigateur partagé passe au joueur connecté, une ligne
  // perdue ou évincée revient. « activées » n'est dit qu'après la réponse.
  const read = () => guard(async () => {
    const prefs = await readPrefs()
    if (!prefs) return setView(false)
    // État relu : une relance est une nouvelle intention, qu'une clé gardée rejouerait avec une réponse ancienne.
    Object.values(keys.current).forEach((k) => k.clear())
    const { state, sub } = await pushState().catch(() => ({ state: 'unsupported' as const, sub: null }))
    const failed = prefs.vapid_public && sub ? await send(sub).then(() => false, () => true) : false
    show({ ...prefs, device: failed ? 'off' : state }, failed ? FAILED : null)
  })
  // À chaque affichage (Activity compris), jamais après « Activer », qui vient d'envoyer l'abonnement.
  const onShow = useEffectEvent(() => void read())
  useEffect(() => onShow(), [])

  // « Réessayer » disparaît avec l'erreur : le focus attend sur le titre.
  function retry() {
    document.getElementById(SECTIONS.notifications.id)?.focus()
    setFailure(null)
    setView(null)
    void read()
  }

  // Toute la liste, triée. Refus : la case revient comme avant. Issue incertaine : la clé reste (apiOnce), et la case prend la valeur relue.
  const toggle = (types: readonly string[], on: boolean) => guard(async () => {
    if (!view) return
    const before = view.push_types
    const next = (on ? [...new Set([...before, ...types])] : before.filter((t) => !types.includes(t))).sort()
    setSending(next)
    setFailure(null)
    let now: string[] | undefined
    let text: string | null = null
    try {
      await write<Prefs>(JSON.stringify(next), PREFS, 'POST', { push_types: next }, (r) => Array.isArray(r.push_types))
      now = next
    } catch (e) {
      text = unsure(e) ? UNSURE : userMessage(e, NOT_DONE)
      if (unsure(e)) now = (await readPrefs())?.push_types
    }
    setSending(null)
    show({ ...view, push_types: now ?? before }, text)
  })

  // Échec du navigateur : connu, rien n'est parti. « Bloquer » à l'invite : l'état bloqué, sans bouton ; le focus attend sur le titre. Issue
  // du serveur inconnue : le texte du B12 (PF3).
  const activate = () => guard(async () => {
    if (!view || !view.vapid_public || !view.push_types.length) return
    setFailure(null)
    let sub: PushSubscriptionJSON | null = null
    let text: string | null = null
    try {
      sub = await subscribePush(view.vapid_public)
      if (!sub) {
        document.getElementById(SECTIONS.notifications.id)?.focus()
        return show({ ...view, device: 'denied' }, null)
      }
      await send(sub)
    } catch (e) {
      text = sub && unsure(e) ? UNSURE : FAILED
    }
    show({ ...view, device: text ? 'off' : 'on' }, text)
  })

  // Navigateur désabonné d'abord, puis sa ligne (B18) : un DELETE perdu ne laisse qu'une ligne morte, effacée au premier 410.
  const deactivate = () => guard(async () => {
    if (!view) return
    setFailure(null)
    let endpoint: string | null | undefined
    let text: string | null = null
    try {
      endpoint = await unsubscribePush()
      if (endpoint) await write<{ ok: boolean }>(`unsubscribe:${endpoint}`, SUBSCRIBE, 'DELETE', { endpoint }, (r) => r.ok === true)
    } catch (e) {
      text = endpoint !== undefined && unsure(e) ? UNSURE : NOT_DONE
    }
    show({ ...view, device: endpoint === undefined ? view.device : 'off' }, text)
  })

  const list = view ? sending ?? view.push_types : []
  // Sans famille, « Activer » attend (B17) ; un seul bouton, renommé : le focus le suit d'un état à l'autre.
  const empty = !!view && view.device === 'off' && !view.push_types.length
  return (
    <Section {...SECTIONS.notifications} ready={view !== null}>
      {view === null ? (
        <Loading label="Chargement des notifications push" />
      ) : view === false ? (
        <ReadError onRetry={retry}>Tes notifications n&apos;ont pas pu être chargées.</ReadError>
      ) : (
        <>
          {/* Encart de l'appareil (M .push) : son état, le consentement, « Activer » ou « Désactiver ». */}
          <div className="grid items-center gap-3.5 rounded-[14px] bg-[var(--color-surface-light)] p-4 max-md:p-3.5 md:grid-cols-[auto_minmax(0,1fr)_auto]">
            <span aria-hidden="true" className={`${pic} bg-[var(--color-surface)] text-[var(--color-accent-light)] max-md:hidden`}>
              <Smartphone className="size-5" />
            </span>
            <div className="min-w-0 space-y-1">
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px] leading-snug font-semibold">Notifications sur cet appareil{deviceBadge(view)}</p>
              <p className="text-[13px] leading-snug text-[var(--color-foreground)]/70">
                {`Une alerte même quand ${brand.name} est fermé. Ton navigateur te demandera ton accord, et tu pourras les couper ici à tout moment.`}
              </p>
              <p role="status" className="text-sm empty:absolute">{deviceText(view)}</p>
            </div>
            {view.vapid_public && (view.device === 'on' || view.device === 'off') && (
              <button
                type="button"
                aria-disabled={busy || empty || undefined}
                aria-describedby={empty ? `${id}-first` : undefined}
                onClick={() => void (view.device === 'on' ? deactivate() : activate())}
                className={line}
              >
                {view.device === 'on' ? <BellOff aria-hidden="true" className="size-[18px] shrink-0" /> : <Bell aria-hidden="true" className="size-[18px] shrink-0" />}
                {view.device === 'on' ? 'Désactiver sur cet appareil' : 'Activer sur cet appareil'}
              </button>
            )}
          </div>
          {empty && view.vapid_public && <p id={`${id}-first`} className={fieldHint}>Coche d&apos;abord au moins une famille.</p>}
          {failure?.at === shownAt(view) && <p role="alert" className="text-sm font-medium text-red-400">{failure.text}</p>}
          <div>
            <p id={`${id}-topics`} className={`${subTitle} text-[var(--color-foreground)]/60`}>Me prévenir pour</p>
            <ul aria-labelledby={`${id}-topics`} className="divide-y divide-[var(--color-border)]">
              {PUSH_FAMILIES.map(({ label, types }) => (
                <li key={label}>
                  <SwitchRow
                    icon={ICON[label]}
                    label={label}
                    checked={types.every((t) => list.includes(t))}
                    aria-disabled={busy || undefined}
                    onChange={(e) => void toggle(types, e.target.checked)}
                  />
                </li>
              ))}
            </ul>
            <p className={fieldHint}>Ces choix valent pour tous tes appareils.</p>
          </div>
        </>
      )}
    </Section>
  )
}
